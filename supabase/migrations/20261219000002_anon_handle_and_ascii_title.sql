-- Huefy anonymous publish handle support & strict English-only ASCII theme titles
-- 1) Drop the previous 6-arg and 7-arg public.publish_theme_anon overloads so only the
--    7-arg signature exists cleanly.
-- 2) Tighten theme title validation in public.publish_theme_anon to normalized English-only
--    ASCII (2-32 chars, letters/digits/space/./+/-, at least one ASCII letter, no URL/@).
-- 3) Add optional p_handle (default 'community') with format validation, reserved handle
--    denylist (22023), and verified/curated handle collision protection (23505).
-- 4) Preserve all rate limits, 48h pruning, recipe validation, stale-parent fallback, and
--    service_role-only execute grants.
-- 5) Serialize with one deterministic, deadlock-free advisory xact lock order shared by
--    publish_theme_anon and publish_theme:
--      huefy:anon_pub:global -> huefy:handle:<handle> -> huefy:anon_pub:sub:<hash>
--      -> huefy:anon_pub:ip:<hash>
--    The global lock is taken before the 24h global cap is counted so concurrent
--    requests from different IPs/subnets can never exceed 250 publishes per day, and the
--    handle lock is taken before any handle ownership/collision check so concurrent
--    authenticated and anonymous publishes can never bind one handle to two owners.
-- 6) Redefine public.publish_theme(text, jsonb, uuid) so authenticated publishes enforce
--    the exact same English-only ASCII title rule (22023) and the same reserved-handle /
--    handle-format / collision rules, holding huefy:handle:<resolved_handle>.

drop function if exists public.publish_theme_anon(text, jsonb, uuid, text, text, text);
drop function if exists public.publish_theme_anon(text, jsonb, uuid, text, text, text, text);
create or replace function public.publish_theme_anon(
  theme_name text,
  theme_recipe jsonb,
  parent uuid default null,
  p_ip_hash text default null,
  p_subnet_hash text default null,
  p_delete_token_hash text default null,
  p_handle text default 'community'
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
  v_handle text;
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

  normalized_name := trim(regexp_replace(trim(coalesce(theme_name, theme_recipe->>'name', '')), '\s+', ' ', 'g'));
  if not coalesce(
    char_length(normalized_name) between 2 and 32
      and normalized_name ~ '^[A-Za-z0-9 .+-]+$'
      and normalized_name ~ '[A-Za-z]'
      and normalized_name !~* '(https?://|www\.|@)',
    false
  ) then
    raise exception 'invalid theme name'
      using errcode = '22023';
  end if;

  v_handle := lower(trim(coalesce(nullif(trim(coalesce(p_handle, '')), ''), 'community')));
  if v_handle <> 'community' then
    if not coalesce(
      char_length(v_handle) between 2 and 24
        and v_handle ~ '^[a-z0-9][a-z0-9._-]{0,22}[a-z0-9]$'
        and v_handle !~ '\.\.',
      false
    ) then
      raise exception 'invalid handle'
        using errcode = '22023';
    end if;

    if v_handle in (
      'admin', 'administrator', 'root', 'support', 'staff', 'mod', 'moderator',
      'official', 'huefy', 'system', 'security', 'help', 'privacy', 'anonymous',
      'anon', 'studio', 'themes', 'feed', 'vscode', 'github', 'vercel', 'supabase'
    ) then
      raise exception 'reserved handle'
        using errcode = '22023';
    end if;
  end if;

  -- Deterministic lock order (deadlock-free, shared with publish_theme):
  --   1) global -> 2) handle -> 3) subnet -> 4) ip.
  -- 1) Global lock BEFORE counting the 24h global cap so concurrent requests from
  --    different IPs/subnets can never exceed the daily global limit.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:anon_pub:global', 0)
  );
  -- 2) Handle lock BEFORE the ownership/collision check and insert so a concurrent
  --    publish_theme binding the same handle can never race this insert.
  if v_handle <> 'community' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('huefy:handle:' || v_handle, 0)
    );
  end if;
  -- 3) Subnet lock, then 4) IP lock for the per-subnet and per-IP caps.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:anon_pub:sub:' || v_subnet_hash, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:anon_pub:ip:' || v_ip_hash, 0)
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

  -- Runs while holding huefy:handle:<v_handle>. A handle bound to a verified account
  -- (creator_handles), owned by an account (owner_user_id is not null), or held by a
  -- curated/seeded row (owner_user_id is null and delete_token_hash is null) can never
  -- be published under anonymously.
  if v_handle <> 'community' then
    if exists (
      select 1 from public.creator_handles ch where lower(ch.handle) = v_handle
    ) or exists (
      select 1 from public.themes t
      where lower(t.handle) = v_handle
        and (t.owner_user_id is not null or t.delete_token_hash is null)
    ) then
      raise exception 'handle already reserved'
        using errcode = '23505';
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
    values (v_handle, normalized_name, normalized_recipe, null, resolved_parent, v_delete_token_hash)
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

revoke all on function public.publish_theme_anon(text, jsonb, uuid, text, text, text, text) from public;
revoke all on function public.publish_theme_anon(text, jsonb, uuid, text, text, text, text) from anon, authenticated;
grant execute on function public.publish_theme_anon(text, jsonb, uuid, text, text, text, text) to service_role;

-- Authenticated publish parity with publish_theme_anon:
-- * exact same normalized English-only ASCII title rule (22023, no 'Untitled' fallback);
-- * provider-derived handles use the same reserved-handle denylist and start/end/'..'
--   format rules (falling back to 'u-<hash>' because the user does not choose the handle);
-- * every handle binding/collision check and insert runs while holding
--   huefy:handle:<handle>, the same lock publish_theme_anon takes, so an authenticated and
--   an anonymous publish can never bind one handle to two owners.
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
  normalized_name text;
  normalized_mood text := lower(coalesce(theme_recipe->>'mood', 'safe'));
  normalized_appearance text := lower(coalesce(theme_recipe->>'appearance', 'dark'));
  normalized_hue integer;
  normalized_seed numeric;
  normalized_overrides jsonb := '{}'::jsonb;
  raw_override_count integer := 0;
  valid_override_count integer := 0;
  normalized_recipe jsonb;
  resolved_parent uuid;
begin
  if actor is null then
    raise exception 'publish_theme requires authentication';
  end if;

  if theme_recipe is null or jsonb_typeof(theme_recipe) <> 'object' then
    raise exception 'invalid theme recipe'
      using errcode = '22023';
  end if;

  normalized_name := trim(regexp_replace(trim(coalesce(theme_name, theme_recipe->>'name', '')), '\s+', ' ', 'g'));
  if not coalesce(
    char_length(normalized_name) between 2 and 32
      and normalized_name ~ '^[A-Za-z0-9 .+-]+$'
      and normalized_name ~ '[A-Za-z]'
      and normalized_name !~* '(https?://|www\.|@)',
    false
  ) then
    raise exception 'invalid theme name'
      using errcode = '22023';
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
    base_handle := left(regexp_replace(base_handle, '^[^a-z0-9]+', ''), 64);
    base_handle := nullif(regexp_replace(base_handle, '[^a-z0-9]+$', ''), '');

    suffix_hash := substr(
      encode(digest(actor::text || ':' || verified_provider || ':' || verified_provider_subject, 'sha256'), 'hex'),
      1,
      8
    );

    -- Same handle format and reserved-handle denylist as publish_theme_anon (plus the
    -- shared anonymous 'community' handle); provider-verified handles may be up to 64 chars.
    if base_handle is null
      or not coalesce(
        char_length(base_handle) between 2 and 64
          and base_handle ~ '^[a-z0-9][a-z0-9._-]*[a-z0-9]$'
          and base_handle !~ '\.\.',
        false
      )
      or base_handle in (
        'community',
        'admin', 'administrator', 'root', 'support', 'staff', 'mod', 'moderator',
        'official', 'huefy', 'system', 'security', 'help', 'privacy', 'anonymous',
        'anon', 'studio', 'themes', 'feed', 'vscode', 'github', 'vercel', 'supabase'
      )
    then
      base_handle := 'u-' || suffix_hash;
    end if;

    candidate_handle := base_handle;

    loop
      -- Same huefy:handle:<handle> lock publish_theme_anon holds for its collision check.
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('huefy:handle:' || candidate_handle, 0)
      );

      -- Any row under this handle not owned by the actor (anonymous, curated/seeded, or
      -- another account) or an existing verified binding forces a suffixed handle.
      exit when not exists (
        select 1 from public.creator_handles ch where lower(ch.handle) = candidate_handle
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

  -- Hold the resolved handle lock for the insert as well (re-entrant when just bound).
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('huefy:handle:' || resolved_handle, 0)
  );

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

  -- Same stale-parent fallback as publish_theme_anon (parents can now be deleted).
  resolved_parent := parent;
  if resolved_parent is not null and not exists (
    select 1 from public.themes t where t.id = resolved_parent
  ) then
    resolved_parent := null;
  end if;

  return query
    insert into public.themes (handle, name, recipe, owner_user_id, parent_id)
    values (resolved_handle, normalized_name, normalized_recipe, actor, resolved_parent)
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

revoke all on function public.publish_theme(text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.publish_theme(text, jsonb, uuid) to authenticated;
