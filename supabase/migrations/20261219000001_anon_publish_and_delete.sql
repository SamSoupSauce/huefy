-- Huefy anonymous community publish & token-guarded delete
-- 1) Add nullable public.themes.delete_token_hash with SHA-256 hex format check.
-- 2) Add private public.anon_publish_events table (RLS enabled, no public/anon/authenticated
--    grants) and supporting indexes for per-IP, per-subnet, and global rate limits.
-- 3) Reserve 'community', 'anonymous', 'anon', 'huefy' handles in public.publish_theme
--    so future v2 OAuth accounts can never claim the shared anonymous handle.
-- 4) Add service_role-only public.publish_theme_anon with ordered 2-level advisory locks,
--    per-IP/subnet/global rate limits (42901), opportunistic 48h pruning, strict name/recipe
--    validation (22023), and stale-parent fallback.
-- 5) Add service_role-only public.delete_theme_anon with per-IP advisory lock,
--    hourly delete attempt rate limit (42901), constant-time 32-byte XOR comparison,
--    and strictly single-row token-matched deletion.

alter table public.themes
  add column if not exists delete_token_hash text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'themes_delete_token_hash_format'
      and conrelid = 'public.themes'::regclass
  ) then
    alter table public.themes add constraint themes_delete_token_hash_format
      check (delete_token_hash is null or delete_token_hash ~ '^[0-9a-f]{64}$') not valid;
  end if;
end $$;

create table if not exists public.anon_publish_events (
  id          bigint generated always as identity primary key,
  action      text not null default 'publish' check (action in ('publish', 'delete')),
  ip_hash     text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  subnet_hash text not null check (subnet_hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default now()
);

create index if not exists anon_publish_events_ip_action_created_idx
  on public.anon_publish_events (action, ip_hash, created_at desc);
create index if not exists anon_publish_events_subnet_action_created_idx
  on public.anon_publish_events (action, subnet_hash, created_at desc);
create index if not exists anon_publish_events_created_idx
  on public.anon_publish_events (created_at desc);

alter table public.anon_publish_events enable row level security;

do $$
declare
  policy_record record;
begin
  for policy_record in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'anon_publish_events'
  loop
    execute format('drop policy if exists %I on public.anon_publish_events', policy_record.policyname);
  end loop;
end $$;

revoke all on table public.anon_publish_events from public, anon, authenticated;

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

    if base_handle is null or base_handle in ('community', 'anonymous', 'anon', 'huefy') then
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

drop function if exists public.publish_theme_anon(text, jsonb, uuid, text, text, text);
create or replace function public.publish_theme_anon(
  theme_name text,
  theme_recipe jsonb,
  parent uuid default null,
  p_ip_hash text default null,
  p_subnet_hash text default null,
  p_delete_token_hash text default null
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
  v_ip_hash text := lower(trim(coalesce(p_ip_hash, '')));
  v_subnet_hash text := lower(trim(coalesce(p_subnet_hash, '')));
  v_delete_token_hash text := lower(trim(coalesce(p_delete_token_hash, '')));
  normalized_name text;
  normalized_mood text;
  normalized_appearance text;
  normalized_hue_num numeric;
  normalized_hue integer;
  normalized_seed numeric;
  normalized_overrides jsonb := '{}'::jsonb;
  raw_override_count integer := 0;
  valid_override_count integer := 0;
  normalized_recipe jsonb;
  resolved_parent uuid;
begin
  if v_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid ip_hash'
      using errcode = '22023';
  end if;
  if v_subnet_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid subnet_hash'
      using errcode = '22023';
  end if;
  if v_delete_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid delete_token_hash'
      using errcode = '22023';
  end if;

  if theme_recipe is null or jsonb_typeof(theme_recipe) <> 'object' then
    raise exception 'invalid theme recipe'
      using errcode = '22023';
  end if;

  normalized_name := trim(coalesce(theme_name, theme_recipe->>'name', ''));
  if not coalesce(
    char_length(normalized_name) between 2 and 32
      and normalized_name !~ '[\x00-\x1F\x7F]'
      and normalized_name !~* '(https?://|www\.|@)',
    false
  ) then
    raise exception 'invalid theme name'
      using errcode = '22023';
  end if;

  -- Acquire IP lock before subnet lock (consistent 2-level DAG, deadlock-free)
  -- to serialize per-IP, per-subnet, and global anonymous publish rate limits.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:anon_pub:ip:' || v_ip_hash, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:anon_pub:sub:' || v_subnet_hash, 0)
  );

  if (
    select count(*)
    from public.anon_publish_events ape
    where ape.action = 'publish'
      and ape.ip_hash = v_ip_hash
      and ape.created_at >= now() - interval '1 hour'
  ) >= 5 then
    raise exception 'publish rate limit exceeded'
      using errcode = '42901';
  end if;

  if (
    select count(*)
    from public.anon_publish_events ape
    where ape.action = 'publish'
      and ape.ip_hash = v_ip_hash
      and ape.created_at >= now() - interval '24 hours'
  ) >= 15 then
    raise exception 'publish rate limit exceeded'
      using errcode = '42901';
  end if;

  if (
    select count(*)
    from public.anon_publish_events ape
    where ape.action = 'publish'
      and ape.subnet_hash = v_subnet_hash
      and ape.created_at >= now() - interval '1 hour'
  ) >= 8 then
    raise exception 'publish rate limit exceeded'
      using errcode = '42901';
  end if;

  if (
    select count(*)
    from public.anon_publish_events ape
    where ape.action = 'publish'
      and ape.created_at >= now() - interval '24 hours'
  ) >= 250 then
    raise exception 'publish rate limit exceeded'
      using errcode = '42901';
  end if;

  if pg_column_size(theme_recipe) > 4096 then
    raise exception 'theme recipe is too large'
      using errcode = '22023';
  end if;
  if coalesce(theme_recipe->>'schema', '') <> '1' then
    raise exception 'unsupported theme recipe schema'
      using errcode = '22023';
  end if;
  normalized_mood := lower(coalesce(theme_recipe->>'mood', 'safe'));
  if normalized_mood not in ('safe', 'bold') then
    raise exception 'unsupported theme mood'
      using errcode = '22023';
  end if;
  normalized_appearance := lower(coalesce(theme_recipe->>'appearance', 'dark'));
  if normalized_appearance not in ('dark', 'light') then
    raise exception 'unsupported theme appearance'
      using errcode = '22023';
  end if;
  if coalesce(theme_recipe->>'hue', '') !~ '^[0-9]+$' then
    raise exception 'invalid hue'
      using errcode = '22023';
  end if;
  normalized_hue_num := (theme_recipe->>'hue')::numeric;
  if normalized_hue_num < 0 or normalized_hue_num > 360 then
    raise exception 'invalid hue'
      using errcode = '22023';
  end if;
  normalized_hue := normalized_hue_num::integer;
  if coalesce(theme_recipe->>'seed', '') !~ '^[0-9]+$' then
    raise exception 'invalid seed'
      using errcode = '22023';
  end if;
  normalized_seed := (theme_recipe->>'seed')::numeric;
  if normalized_seed < 0 or normalized_seed > 4294967295 then
    raise exception 'invalid seed'
      using errcode = '22023';
  end if;

  if theme_recipe ? 'overrides' then
    if jsonb_typeof(theme_recipe->'overrides') <> 'object' then
      raise exception 'invalid overrides'
        using errcode = '22023';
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
      raise exception 'invalid overrides'
        using errcode = '22023';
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

  resolved_parent := parent;
  if resolved_parent is not null and not exists (
    select 1 from public.themes t where t.id = resolved_parent
  ) then
    resolved_parent := null;
  end if;

  insert into public.anon_publish_events (action, ip_hash, subnet_hash)
  values ('publish', v_ip_hash, v_subnet_hash);

  delete from public.anon_publish_events ape_del
  where ape_del.id in (
    select ape_old.id
    from public.anon_publish_events ape_old
    where ape_old.created_at < now() - interval '48 hours'
    limit 100
  );

  return query
    insert into public.themes (handle, name, recipe, owner_user_id, parent_id, delete_token_hash)
    values ('community', normalized_name, normalized_recipe, null, resolved_parent, v_delete_token_hash)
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

revoke all on function public.publish_theme_anon(text, jsonb, uuid, text, text, text) from public;
revoke all on function public.publish_theme_anon(text, jsonb, uuid, text, text, text) from anon, authenticated;
grant execute on function public.publish_theme_anon(text, jsonb, uuid, text, text, text) to service_role;

drop function if exists public.delete_theme_anon(uuid, text, text);
create or replace function public.delete_theme_anon(
  target_theme_id uuid,
  provided_hash text,
  p_ip_hash text
)
returns table (
  status text
)
  language plpgsql
  security definer
  set search_path = pg_catalog, public, extensions
as $$
declare
  v_provided_hash text := lower(trim(coalesce(provided_hash, '')));
  v_ip_hash text := lower(trim(coalesce(p_ip_hash, '')));
  stored_hash text;
  v_stored_bytes bytea;
  v_provided_bytes bytea;
  v_diff integer := 0;
  i integer;
begin
  if target_theme_id is null then
    raise exception 'invalid target_theme_id'
      using errcode = '22023';
  end if;
  if v_provided_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid provided_hash'
      using errcode = '22023';
  end if;
  if v_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid ip_hash'
      using errcode = '22023';
  end if;

  -- Serialize per-IP hourly delete attempt caps.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:anon_del:ip:' || v_ip_hash, 0)
  );

  if (
    select count(*)
    from public.anon_publish_events ape
    where ape.action = 'delete'
      and ape.ip_hash = v_ip_hash
      and ape.created_at >= now() - interval '1 hour'
  ) >= 30 then
    raise exception 'delete rate limit exceeded'
      using errcode = '42901';
  end if;

  insert into public.anon_publish_events (action, ip_hash, subnet_hash)
  values ('delete', v_ip_hash, v_ip_hash);

  select t.delete_token_hash
    into stored_hash
  from public.themes t
  where t.id = target_theme_id;

  if not found then
    return query select 'not_found'::text;
    return;
  end if;

  if stored_hash is null or stored_hash !~ '^[0-9a-f]{64}$' then
    return query select 'forbidden'::text;
    return;
  end if;

  v_stored_bytes := decode(stored_hash, 'hex');
  v_provided_bytes := decode(v_provided_hash, 'hex');
  v_diff := 0;
  for i in 0..31 loop
    v_diff := v_diff | (get_byte(v_stored_bytes, i) # get_byte(v_provided_bytes, i));
  end loop;
  if v_diff <> 0 then
    return query select 'forbidden'::text;
    return;
  end if;

  delete from public.themes where id = target_theme_id and delete_token_hash = stored_hash;
  if not found then
    return query select 'not_found'::text;
    return;
  end if;

  return query select 'deleted'::text;
end $$;

revoke all on function public.delete_theme_anon(uuid, text, text) from public;
revoke all on function public.delete_theme_anon(uuid, text, text) from anon, authenticated;
grant execute on function public.delete_theme_anon(uuid, text, text) to service_role;
