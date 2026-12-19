-- Bind unique public handles to server-verified provider identity
-- and serialize RPC quota checks to eliminate TOCTOU rate-limit races.

create table if not exists public.creator_handles (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  handle           text not null unique,
  provider         text not null default 'github',
  provider_subject text not null,
  created_at       timestamptz not null default now(),
  constraint creator_handles_handle_length check (char_length(handle) between 1 and 64),
  constraint creator_handles_handle_format check (handle ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  constraint creator_handles_provider_subject_unique unique (provider, provider_subject)
);

alter table public.creator_handles enable row level security;

do $$
declare
  policy_record record;
begin
  for policy_record in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'creator_handles'
  loop
    execute format('drop policy if exists %I on public.creator_handles', policy_record.policyname);
  end loop;
end $$;

revoke all on table public.creator_handles from public;
revoke all on table public.creator_handles from anon, authenticated;

-- Backfill existing owned rows into public.creator_handles using ONLY
-- server-verified OAuth provider identities (never user-editable metadata or
-- synthetic legacy identities). Unresolved legacy rows are preserved in
-- public.themes without binding an unverified handle.
do $$
declare
  owner_rec record;
  base_handle text;
  candidate_handle text;
  suffix_hash text;
  attempt integer;
  v_provider text;
  v_subject text;
  v_username text;
  has_identities boolean := to_regclass('auth.identities') is not null;
begin
  for owner_rec in
    select distinct on (t.owner_user_id)
      t.owner_user_id
    from public.themes t
    where t.owner_user_id is not null
    order by t.owner_user_id, t.created_at asc, t.id asc
  loop
    if exists (select 1 from public.creator_handles ch where ch.user_id = owner_rec.owner_user_id) then
      continue;
    end if;

    v_provider := null;
    v_subject := null;
    v_username := null;

    if has_identities then
      execute $q$
        select
          i.provider,
          nullif(trim(coalesce(i.provider_id, i.identity_data->>'provider_id', i.identity_data->>'sub', '')), ''),
          coalesce(
            nullif(trim(i.identity_data->>'user_name'), ''),
            nullif(trim(i.identity_data->>'preferred_username'), '')
          )
        from auth.identities i
        where i.user_id = $1
          and i.provider <> 'email'
        order by case when i.provider = 'github' then 0 else 1 end, i.created_at asc
        limit 1
      $q$
      into v_provider, v_subject, v_username
      using owner_rec.owner_user_id;
    end if;

    if v_provider is null or v_subject is null then
      select
        nullif(trim(coalesce(u.raw_app_meta_data->>'provider', '')), ''),
        nullif(trim(coalesce(u.raw_app_meta_data->>'provider_id', u.raw_app_meta_data->>'provider_subject', '')), ''),
        coalesce(
          nullif(trim(u.raw_app_meta_data->>'provider_username'), ''),
          nullif(trim(u.raw_app_meta_data->>'user_name'), ''),
          nullif(trim(u.raw_app_meta_data->>'preferred_username'), '')
        )
      into v_provider, v_subject, v_username
      from auth.users u
      where u.id = owner_rec.owner_user_id;
    end if;

    -- Do not synthesize a legacy identity when no verified provider identity exists;
    -- preserve the historical public.themes rows untouched without claiming a handle.
    if v_provider is null or v_provider = '' or v_provider = 'email' or v_subject is null or v_subject = '' then
      continue;
    end if;

    base_handle := lower(regexp_replace(coalesce(v_username, ''), '[^a-zA-Z0-9._-]+', '', 'g'));
    base_handle := regexp_replace(base_handle, '^[^a-z0-9]+', '');
    base_handle := left(nullif(base_handle, ''), 64);
    suffix_hash := substr(pg_catalog.md5(owner_rec.owner_user_id::text || ':' || v_provider || ':' || v_subject), 1, 8);
    if base_handle is null then
      base_handle := 'u-' || suffix_hash;
    end if;

    candidate_handle := base_handle;
    attempt := 0;

    while exists (
      select 1 from public.creator_handles ch where ch.handle = candidate_handle
    ) or exists (
      select 1 from public.themes t
      where lower(t.handle) = candidate_handle
        and t.owner_user_id is null
    ) loop
      attempt := attempt + 1;
      if attempt = 1 then
        candidate_handle := left(base_handle, 55) || '-' || suffix_hash;
      else
        candidate_handle := left(base_handle, 50) || '-' || suffix_hash || '-' || attempt::text;
      end if;
    end loop;

    insert into public.creator_handles (user_id, handle, provider, provider_subject)
    values (owner_rec.owner_user_id, candidate_handle, v_provider, v_subject)
    on conflict (user_id) do nothing;

    -- Reconcile existing rows owned by this verified account to its verified handle.
    update public.themes
    set handle = candidate_handle
    where owner_user_id = owner_rec.owner_user_id
      and handle <> candidate_handle;
  end loop;
end $$;

create or replace function public.publish_theme(
  theme_name text,
  theme_recipe jsonb,
  parent uuid default null
)
returns table (
  id uuid,
  handle text,
  name text,
  recipe jsonb,
  parent_id uuid,
  install_count integer,
  like_count integer,
  created_at timestamptz
)
  language plpgsql
  security definer
  set search_path = pg_catalog, public, extensions
as $$
declare
  actor uuid := auth.uid();
  claims jsonb := auth.jwt();
  app_meta jsonb := '{}'::jsonb;
  resolved_handle text;
  verified_provider text;
  verified_provider_subject text;
  verified_username text;
  base_handle text;
  candidate_handle text;
  suffix_hash text;
  attempt integer := 0;
  normalized_name text := left(nullif(trim(coalesce(theme_name, theme_recipe->>'name', '')), ''), 96);
  normalized_mood text := lower(coalesce(theme_recipe->>'mood', 'safe'));
  normalized_appearance text := lower(coalesce(theme_recipe->>'appearance', 'dark'));
  normalized_hue integer;
  normalized_seed numeric;
  normalized_overrides jsonb := '{}'::jsonb;
  raw_override_count integer := 0;
  valid_override_count integer := 0;
  normalized_recipe jsonb;
begin
  if actor is null then
    raise exception 'publish_theme requires authentication';
  end if;

  -- Serialize publish quota checks and first-time handle binding per actor.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:publish:' || actor::text, 0)
  );

  if (
    select count(*)
    from public.themes
    where themes.owner_user_id = actor
      and themes.created_at >= now() - interval '1 hour'
  ) >= 30 then
    raise exception 'publish rate limit exceeded';
  end if;

  select ch.handle
    into resolved_handle
  from public.creator_handles ch
  where ch.user_id = actor;

  if resolved_handle is null then
    -- Resolve server-verified OAuth provider identity only (never user_metadata).
    if to_regclass('auth.identities') is not null then
      execute $q$
        select
          i.provider,
          nullif(trim(coalesce(i.provider_id, i.identity_data->>'provider_id', i.identity_data->>'sub', '')), ''),
          coalesce(
            nullif(trim(i.identity_data->>'user_name'), ''),
            nullif(trim(i.identity_data->>'preferred_username'), '')
          )
        from auth.identities i
        where i.user_id = $1
          and i.provider <> 'email'
        order by case when i.provider = 'github' then 0 else 1 end, i.created_at asc
        limit 1
      $q$
      into verified_provider, verified_provider_subject, verified_username
      using actor;
    end if;

    if verified_provider is null or verified_provider_subject is null then
      select coalesce(u.raw_app_meta_data, '{}'::jsonb)
        into app_meta
      from auth.users u
      where u.id = actor;

      app_meta := coalesce(app_meta, '{}'::jsonb) || coalesce(claims->'app_metadata', '{}'::jsonb);
      verified_provider := nullif(trim(coalesce(app_meta->>'provider', '')), '');
      verified_provider_subject := nullif(trim(coalesce(
        app_meta->>'provider_id',
        app_meta->>'provider_subject',
        ''
      )), '');
      verified_username := coalesce(
        nullif(trim(app_meta->>'provider_username'), ''),
        nullif(trim(app_meta->>'user_name'), ''),
        nullif(trim(app_meta->>'preferred_username'), '')
      );
    end if;

    if verified_provider is null
      or verified_provider = 'email'
      or verified_provider_subject is null
    then
      raise exception 'verified provider identity required to publish';
    end if;

    base_handle := lower(regexp_replace(
      coalesce(verified_username, ''),
      '[^a-zA-Z0-9._-]+',
      '',
      'g'
    ));
    base_handle := regexp_replace(base_handle, '^[^a-z0-9]+', '');
    base_handle := left(nullif(base_handle, ''), 64);

    suffix_hash := substr(
      encode(digest(actor::text || ':' || verified_provider || ':' || verified_provider_subject, 'sha256'), 'hex'),
      1,
      8
    );

    if base_handle is null then
      base_handle := 'u-' || suffix_hash;
    end if;

    candidate_handle := base_handle;

    loop
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('huefy:handle:' || candidate_handle, 0)
      );

      exit when not exists (
        select 1 from public.creator_handles ch where ch.handle = candidate_handle
      ) and not exists (
        select 1 from public.themes t
        where lower(t.handle) = candidate_handle
          and t.owner_user_id is distinct from actor
      );

      attempt := attempt + 1;
      if attempt = 1 then
        candidate_handle := left(base_handle, 55) || '-' || suffix_hash;
      else
        candidate_handle := left(base_handle, 50) || '-' || suffix_hash || '-' || attempt::text;
      end if;
    end loop;

    insert into public.creator_handles (user_id, handle, provider, provider_subject)
    values (actor, candidate_handle, verified_provider, verified_provider_subject);

    resolved_handle := candidate_handle;
  end if;

  if normalized_name is null then
    normalized_name := 'Untitled';
  end if;

  if pg_column_size(theme_recipe) > 4096 then
    raise exception 'theme recipe is too large';
  end if;
  if coalesce(theme_recipe->>'schema', '') <> '1' then
    raise exception 'unsupported theme recipe schema';
  end if;
  if normalized_mood not in ('safe', 'bold') then
    raise exception 'unsupported theme mood';
  end if;
  if normalized_appearance not in ('dark', 'light') then
    raise exception 'unsupported theme appearance';
  end if;
  if coalesce(theme_recipe->>'hue', '') !~ '^[0-9]+$' then
    raise exception 'invalid hue';
  end if;
  normalized_hue := (theme_recipe->>'hue')::integer;
  if normalized_hue < 0 or normalized_hue > 360 then
    raise exception 'invalid hue';
  end if;
  if coalesce(theme_recipe->>'seed', '') !~ '^[0-9]+$' then
    raise exception 'invalid seed';
  end if;
  normalized_seed := (theme_recipe->>'seed')::numeric;
  if normalized_seed < 0 or normalized_seed > 4294967295 then
    raise exception 'invalid seed';
  end if;

  if theme_recipe ? 'overrides' then
    if jsonb_typeof(theme_recipe->'overrides') <> 'object' then
      raise exception 'invalid overrides';
    end if;

    select count(*)::integer
      into raw_override_count
    from jsonb_each(theme_recipe->'overrides');

    select
      count(*)::integer,
      coalesce(jsonb_object_agg(key, value #>> '{}'), '{}'::jsonb)
      into valid_override_count, normalized_overrides
    from jsonb_each(theme_recipe->'overrides')
    where key = any(array[
      'background', 'foreground', 'selection', 'activeLine',
      'keyword', 'string', 'number', 'comment', 'type',
      'function', 'variable', 'operator', 'property', 'error'
    ])
      and jsonb_typeof(value) = 'string'
      and (value #>> '{}') ~ '^#[0-9a-fA-F]{6}$';

    if raw_override_count <> valid_override_count then
      raise exception 'invalid overrides';
    end if;
  end if;

  normalized_recipe := jsonb_build_object(
    'schema', 1,
    'name', normalized_name,
    'hue', normalized_hue,
    'mood', normalized_mood,
    'appearance', normalized_appearance,
    'seed', normalized_seed
  ) || case
    when normalized_overrides = '{}'::jsonb then '{}'::jsonb
    else jsonb_build_object('overrides', normalized_overrides)
  end;

  return query
    insert into public.themes (handle, name, recipe, owner_user_id, parent_id)
    values (resolved_handle, normalized_name, normalized_recipe, actor, parent)
    returning
      themes.id,
      themes.handle,
      themes.name,
      themes.recipe,
      themes.parent_id,
      themes.install_count,
      themes.like_count,
      themes.created_at;
end $$;

revoke all on function public.publish_theme(text, jsonb, uuid) from public;
revoke all on function public.publish_theme(text, jsonb, uuid) from anon, authenticated;
grant execute on function public.publish_theme(text, jsonb, uuid) to authenticated;

create or replace function public.toggle_theme_like(
  theme uuid,
  liked boolean,
  session_id text default null
) returns void
  language plpgsql security definer
  set search_path = pg_catalog, public, extensions
as $$
declare
  actor uuid := auth.uid();
  normalized_session text := nullif(left(coalesce(session_id, ''), 128), '');
  resolved_anonymous_actor_hash text;
  resolved_actor_kind text;
  resolved_actor_hash text;
begin
  if normalized_session is not null and char_length(normalized_session) >= 8 then
    resolved_anonymous_actor_hash := encode(digest('huefy-like:' || normalized_session, 'sha256'), 'hex');
  end if;

  if actor is not null then
    resolved_actor_kind := 'auth';
    resolved_actor_hash := actor::text;
  else
    if resolved_anonymous_actor_hash is null then
      raise exception 'session_id is required for anonymous likes';
    end if;
    resolved_actor_kind := 'anon';
    resolved_actor_hash := resolved_anonymous_actor_hash;
  end if;

  if not exists (select 1 from public.themes where id = theme) then
    return;
  end if;

  if coalesce(liked, false) then
    -- Serialize per-actor hourly like quota checks.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('huefy:like:' || resolved_actor_kind || ':' || resolved_actor_hash, 0)
    );

    if (
      select count(*)
      from public.theme_likes
      where theme_likes.actor_kind = resolved_actor_kind
        and theme_likes.actor_hash = resolved_actor_hash
        and theme_likes.created_at >= now() - interval '1 hour'
    ) >= 120 then
      raise exception 'like rate limit exceeded';
    end if;

    insert into public.theme_likes (theme_id, user_id, actor_kind, actor_hash)
    values (theme, actor, resolved_actor_kind, resolved_actor_hash)
    on conflict do nothing;

    if resolved_actor_kind = 'auth' and resolved_anonymous_actor_hash is not null then
      delete from public.theme_likes
      where theme_likes.theme_id = theme
        and theme_likes.actor_kind = 'anon'
        and theme_likes.actor_hash = resolved_anonymous_actor_hash;
    end if;
  else
    delete from public.theme_likes
    where theme_likes.theme_id = theme
      and theme_likes.actor_kind = resolved_actor_kind
      and theme_likes.actor_hash = resolved_actor_hash;

    if resolved_actor_kind = 'auth' and resolved_anonymous_actor_hash is not null then
      delete from public.theme_likes
      where theme_likes.theme_id = theme
        and theme_likes.actor_kind = 'anon'
        and theme_likes.actor_hash = resolved_anonymous_actor_hash;
    end if;
  end if;
end $$;

revoke all on function public.toggle_theme_like(uuid, boolean, text) from public;
revoke all on function public.toggle_theme_like(uuid, boolean, text) from anon, authenticated;
grant execute on function public.toggle_theme_like(uuid, boolean, text) to anon, authenticated;

create or replace function public.increment_install(theme uuid, session_id text default null) returns void
  language plpgsql security definer
  set search_path = pg_catalog, public, extensions
as $$
declare
  normalized_session text := nullif(left(coalesce(session_id, ''), 128), '');
begin
  if not exists (select 1 from public.themes where id = theme) then
    return;
  end if;

  if normalized_session is null then
    return;
  end if;
  normalized_session := encode(digest('huefy-install:' || normalized_session, 'sha256'), 'hex');

  -- Acquire session lock before theme lock (consistent 2-level DAG, deadlock-free)
  -- to serialize hourly per-session (60) and per-theme (300) caps.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:install:session:' || normalized_session, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:install:theme:' || theme::text, 0)
  );

  if (
    select count(*)
    from public.theme_installs
    where theme_installs.session_id = normalized_session
      and theme_installs.created_at >= now() - interval '1 hour'
  ) >= 60 then
    return;
  end if;

  if (
    select count(*)
    from public.theme_installs
    where theme_installs.theme_id = theme
      and theme_installs.created_at >= now() - interval '1 hour'
  ) >= 300 then
    return;
  end if;

  insert into public.theme_installs (theme_id, session_id)
  values (theme, normalized_session)
  on conflict do nothing;

  if not found then
    return;
  end if;

  update public.themes set install_count = install_count + 1 where id = theme;
end $$;

revoke all on function public.increment_install(uuid, text) from public;
revoke all on function public.increment_install(uuid, text) from anon, authenticated;
grant execute on function public.increment_install(uuid, text) to anon, authenticated;

create or replace function public.themes_by_handle(
  profile_handle text,
  result_limit integer default 120
)
returns table (
  id uuid,
  handle text,
  name text,
  recipe jsonb,
  parent_id uuid,
  install_count integer,
  like_count integer,
  created_at timestamptz
)
  language sql
  security definer
  set search_path = pg_catalog, public
as $$
  with target as (
    select lower(left(trim(coalesce(profile_handle, '')), 64)) as normalized_handle
  ),
  verified_owner as (
    select ch.user_id
    from public.creator_handles ch
    join target on ch.handle = target.normalized_handle
    limit 1
  )
  select
    themes.id,
    themes.handle,
    themes.name,
    themes.recipe,
    themes.parent_id,
    themes.install_count,
    themes.like_count,
    themes.created_at
  from public.themes
  join target on themes.handle = target.normalized_handle
  where (
    exists (select 1 from verified_owner)
    and themes.owner_user_id = (select user_id from verified_owner)
  ) or (
    not exists (select 1 from verified_owner)
    and themes.owner_user_id is null
  )
  order by themes.created_at desc, themes.id desc
  limit greatest(1, least(coalesce(result_limit, 120), 120));
$$;

revoke all on function public.themes_by_handle(text, integer) from public;
revoke all on function public.themes_by_handle(text, integer) from anon, authenticated;
grant execute on function public.themes_by_handle(text, integer) to anon, authenticated;
