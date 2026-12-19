-- Huefy feed backend hardening + cursor pagination.
-- Prepared for Supabase free tier: no SDK, no service role, no live aggregate
-- jobs. Public reads go through one cheap RPC over denormalized counters.

create extension if not exists "pgcrypto";

create table if not exists public.themes (
  id            uuid primary key default gen_random_uuid(),
  handle        text not null,
  name          text not null,
  recipe        jsonb not null,
  owner_user_id uuid references auth.users(id) on delete set null,
  parent_id     uuid references public.themes(id) on delete set null,
  install_count integer not null default 0,
  like_count    integer not null default 0,
  created_at    timestamptz not null default now()
);

alter table public.themes
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'themes_handle_length'
      and conrelid = 'public.themes'::regclass
  ) then
    alter table public.themes add constraint themes_handle_length
      check (char_length(handle) between 1 and 64) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'themes_name_length'
      and conrelid = 'public.themes'::regclass
  ) then
    alter table public.themes add constraint themes_name_length
      check (char_length(name) between 1 and 96) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'themes_recipe_size'
      and conrelid = 'public.themes'::regclass
  ) then
    alter table public.themes add constraint themes_recipe_size
      check (pg_column_size(recipe) <= 4096) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'themes_recipe_shape'
      and conrelid = 'public.themes'::regclass
  ) then
    alter table public.themes add constraint themes_recipe_shape
      check (
        case
          when (recipe->>'schema') = '1'
            and (recipe->>'mood') in ('safe', 'bold')
            and coalesce(recipe->>'hue', '') ~ '^[0-9]+$'
            and coalesce(recipe->>'seed', '') ~ '^[0-9]+$'
          then
            (recipe->>'hue')::integer between 0 and 360
            and (recipe->>'seed')::numeric between 0 and 4294967295
          else false
        end
      ) not valid;
  end if;
end $$;

create index if not exists themes_created_at_idx on public.themes (created_at desc);
create index if not exists themes_like_count_idx on public.themes (like_count desc);
create index if not exists themes_parent_idx on public.themes (parent_id);
create index if not exists themes_handle_created_at_idx
  on public.themes (handle, created_at desc, id desc);
create index if not exists themes_owner_created_at_idx
  on public.themes (owner_user_id, created_at desc, id desc);
drop index if exists public.themes_popular_cursor_idx;
create index if not exists themes_popular_cursor_idx
  on public.themes (like_count desc, created_at desc, id desc);
create index if not exists themes_trending_cursor_idx
  on public.themes (((like_count::bigint * 2)) desc, created_at desc, id desc);
create index if not exists themes_recipe_mood_idx on public.themes ((lower(recipe->>'mood')));
create index if not exists themes_recipe_hue_idx on public.themes (((recipe->>'hue')::integer))
  where coalesce(recipe->>'hue', '') ~ '^[0-9]+$';

alter table public.themes enable row level security;

drop policy if exists "themes readable by anyone" on public.themes;

drop policy if exists "anyone can publish (mvp)" on public.themes;
drop policy if exists "authenticated can publish" on public.themes;

revoke all on table public.themes from public;
revoke all on table public.themes from anon, authenticated;

drop function if exists public.publish_theme(text, jsonb, uuid);
create function public.publish_theme(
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
  set search_path = pg_catalog, public
as $$
declare
  actor uuid := auth.uid();
  claims jsonb := auth.jwt();
  metadata jsonb := coalesce(claims->'user_metadata', claims->'raw_user_meta_data', '{}'::jsonb);
  resolved_handle text;
  normalized_name text := left(nullif(trim(coalesce(theme_name, theme_recipe->>'name', '')), ''), 96);
  normalized_mood text := lower(coalesce(theme_recipe->>'mood', 'safe'));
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

  if (
    select count(*)
    from public.themes
    where themes.owner_user_id = actor
      and themes.created_at >= now() - interval '1 hour'
  ) >= 30 then
    raise exception 'publish rate limit exceeded';
  end if;

  select themes.handle
    into resolved_handle
  from public.themes
  where themes.owner_user_id = actor
  order by themes.created_at asc, themes.id asc
  limit 1;

  if resolved_handle is null then
    resolved_handle := lower(regexp_replace(
      coalesce(
        nullif(metadata->>'user_name', ''),
        nullif(metadata->>'preferred_username', ''),
        nullif(split_part(coalesce(claims->>'email', ''), '@', 1), ''),
        left(actor::text, 8)
      ),
      '[^a-zA-Z0-9._-]+',
      '',
      'g'
    ));
    resolved_handle := left(nullif(resolved_handle, ''), 64);
  end if;
  if resolved_handle is null then
    resolved_handle := left(actor::text, 8);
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

create table if not exists public.theme_likes (
  theme_id   uuid not null references public.themes(id) on delete cascade,
  user_id    uuid default auth.uid() references auth.users(id) on delete cascade,
  actor_kind text not null check (actor_kind in ('auth', 'anon')),
  actor_hash text not null,
  created_at timestamptz not null default now(),
  primary key (theme_id, actor_kind, actor_hash)
);

alter table public.theme_likes add column if not exists actor_kind text;
alter table public.theme_likes add column if not exists actor_hash text;
alter table public.theme_likes drop constraint if exists theme_likes_pkey;
alter table public.theme_likes alter column user_id drop not null;
update public.theme_likes
set
  actor_kind = coalesce(actor_kind, case when user_id is null then 'anon' else 'auth' end),
  actor_hash = coalesce(
    nullif(actor_hash, ''),
    user_id::text,
    encode(digest('huefy-like:migrated:' || theme_id::text, 'sha256'), 'hex')
  )
where actor_kind is null
  or actor_hash is null
  or actor_hash = '';
alter table public.theme_likes alter column actor_kind set not null;
alter table public.theme_likes alter column actor_hash set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'theme_likes_actor_kind'
      and conrelid = 'public.theme_likes'::regclass
  ) then
    alter table public.theme_likes add constraint theme_likes_actor_kind
      check (actor_kind in ('auth', 'anon')) not valid;
  end if;
end $$;
alter table public.theme_likes add primary key (theme_id, actor_kind, actor_hash);

create index if not exists theme_likes_user_created_at_idx
  on public.theme_likes (user_id, created_at desc);
create index if not exists theme_likes_actor_created_at_idx
  on public.theme_likes (actor_kind, actor_hash, created_at desc);

alter table public.theme_likes enable row level security;

do $$
declare
  policy_record record;
begin
  for policy_record in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'theme_likes'
  loop
    execute format('drop policy if exists %I on public.theme_likes', policy_record.policyname);
  end loop;
end $$;

drop policy if exists "own likes readable" on public.theme_likes;
create policy "own likes readable"
  on public.theme_likes for select to authenticated
  using (actor_kind = 'auth' and actor_hash = auth.uid()::text);

drop policy if exists "insert own like" on public.theme_likes;
drop policy if exists "delete own like" on public.theme_likes;

revoke all on table public.theme_likes from public;
revoke all on table public.theme_likes from anon, authenticated;
grant select on table public.theme_likes to authenticated;

create or replace function public.sync_like_count() returns trigger
  language plpgsql security definer
  set search_path = pg_catalog, public
as $$
begin
  if (tg_op = 'INSERT') then
    update public.themes set like_count = like_count + 1 where id = new.theme_id;
    return new;
  elsif (tg_op = 'DELETE') then
    update public.themes set like_count = greatest(like_count - 1, 0) where id = old.theme_id;
    return old;
  end if;
  return null;
end $$;

revoke all on function public.sync_like_count() from public;
revoke all on function public.sync_like_count() from anon, authenticated;

drop trigger if exists trg_sync_like_count on public.theme_likes;
create trigger trg_sync_like_count
  after insert or delete on public.theme_likes
  for each row execute function public.sync_like_count();

drop function if exists public.toggle_theme_like(uuid, boolean);
drop function if exists public.toggle_theme_like(uuid, boolean, text);
create function public.toggle_theme_like(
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

create table if not exists public.theme_installs (
  theme_id   uuid not null references public.themes(id) on delete cascade,
  session_id text not null,
  created_at timestamptz not null default now(),
  primary key (theme_id, session_id)
);

create index if not exists theme_installs_created_at_idx
  on public.theme_installs (created_at desc);
create index if not exists theme_installs_session_created_at_idx
  on public.theme_installs (session_id, created_at desc);
create index if not exists theme_installs_theme_created_at_idx
  on public.theme_installs (theme_id, created_at desc);

alter table public.theme_installs enable row level security;

do $$
declare
  policy_record record;
begin
  for policy_record in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'theme_installs'
  loop
    execute format('drop policy if exists %I on public.theme_installs', policy_record.policyname);
  end loop;
end $$;

revoke all on table public.theme_installs from public;
revoke all on table public.theme_installs from anon, authenticated;

drop function if exists public.increment_install(uuid);
drop function if exists public.increment_install(uuid, text);
create function public.increment_install(theme uuid, session_id text default null) returns void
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
end
$$;

revoke all on function public.increment_install(uuid, text) from public;
revoke all on function public.increment_install(uuid, text) from anon, authenticated;
grant execute on function public.increment_install(uuid, text) to anon, authenticated;

drop function if exists public.feed_ranked(text, integer);
drop function if exists public.feed_ranked(text, integer, bigint, timestamptz, uuid, text, integer, integer, text);
drop function if exists public.feed_ranked(text, integer, bigint, timestamptz, uuid, text, integer, integer, boolean, text);
create function public.feed_ranked(
  feed_sort text default 'Trending',
  result_limit integer default 30,
  cursor_score bigint default null,
  cursor_created_at timestamptz default null,
  cursor_id uuid default null,
  mood_filter text default null,
  hue_min integer default null,
  hue_max integer default null,
  hue_wrap boolean default false,
  search_query text default null
)
returns table (
  id uuid,
  handle text,
  name text,
  recipe jsonb,
  parent_id uuid,
  install_count integer,
  like_count integer,
  created_at timestamptz,
  rank_score bigint,
  total_count bigint
)
  language sql
  security definer
  set search_path = pg_catalog, public
as $$
  with ranked as (
    select
      themes.id,
      themes.handle,
      themes.name,
      themes.recipe,
      themes.parent_id,
      themes.install_count,
      themes.like_count,
      themes.created_at,
      case lower(coalesce(feed_sort, 'trending'))
        when 'popular' then themes.like_count::bigint
        when 'trending' then
          themes.like_count::bigint * 2
        else 0::bigint
      end as rank_score
    from public.themes
    where
      (mood_filter is null or lower(coalesce(themes.recipe->>'mood', '')) = lower(mood_filter))
      and (
        (hue_min is null and hue_max is null)
        or (
          coalesce(themes.recipe->>'hue', '') ~ '^[0-9]+$'
          and (
            case
              when coalesce(hue_wrap, false)
                and hue_min is not null
                and hue_max is not null
                and greatest(0, hue_min) > least(360, hue_max)
              then
                (themes.recipe->>'hue')::integer >= greatest(0, hue_min)
                or (themes.recipe->>'hue')::integer <= least(360, hue_max)
              else
                (hue_min is null or (themes.recipe->>'hue')::integer >= greatest(0, hue_min))
                and (hue_max is null or (themes.recipe->>'hue')::integer <= least(360, hue_max))
            end
          )
        )
      )
      and (
        nullif(trim(coalesce(search_query, '')), '') is null
        or themes.name ilike '%' || left(trim(search_query), 80) || '%'
        or themes.handle ilike '%' || left(trim(search_query), 80) || '%'
      )
  ),
  filtered_total as (
    select count(*)::bigint as total_count from ranked
  )
  select
    ranked.id,
    ranked.handle,
    ranked.name,
    ranked.recipe,
    ranked.parent_id,
    ranked.install_count,
    ranked.like_count,
    ranked.created_at,
    ranked.rank_score,
    filtered_total.total_count
  from ranked
  cross join filtered_total
  where
    cursor_id is null
    or (
      lower(coalesce(feed_sort, 'trending')) = 'recent'
      and (
        ranked.created_at < cursor_created_at
        or (ranked.created_at = cursor_created_at and ranked.id < cursor_id)
      )
    )
    or (
      lower(coalesce(feed_sort, 'trending')) <> 'recent'
      and (
        ranked.rank_score < cursor_score
        or (ranked.rank_score = cursor_score and ranked.created_at < cursor_created_at)
        or (ranked.rank_score = cursor_score and ranked.created_at = cursor_created_at and ranked.id < cursor_id)
      )
    )
  order by
    case when lower(coalesce(feed_sort, 'trending')) = 'recent' then ranked.created_at end desc nulls last,
    case when lower(coalesce(feed_sort, 'trending')) <> 'recent' then ranked.rank_score end desc nulls last,
    ranked.created_at desc,
    ranked.id desc
  limit greatest(1, least(coalesce(result_limit, 30), 61));
$$;

revoke all on function public.feed_ranked(text, integer, bigint, timestamptz, uuid, text, integer, integer, boolean, text) from public;
revoke all on function public.feed_ranked(text, integer, bigint, timestamptz, uuid, text, integer, integer, boolean, text) from anon, authenticated;
grant execute on function public.feed_ranked(text, integer, bigint, timestamptz, uuid, text, integer, integer, boolean, text)
  to anon, authenticated;

drop function if exists public.theme_detail(uuid);
create function public.theme_detail(theme uuid)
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
  where themes.id = theme
  limit 1;
$$;

revoke all on function public.theme_detail(uuid) from public;
revoke all on function public.theme_detail(uuid) from anon, authenticated;
grant execute on function public.theme_detail(uuid) to anon, authenticated;

drop function if exists public.themes_by_handle(text, integer);
create function public.themes_by_handle(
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
  where themes.handle = left(coalesce(profile_handle, ''), 64)
  order by themes.created_at desc, themes.id desc
  limit greatest(1, least(coalesce(result_limit, 120), 120));
$$;

revoke all on function public.themes_by_handle(text, integer) from public;
revoke all on function public.themes_by_handle(text, integer) from anon, authenticated;
grant execute on function public.themes_by_handle(text, integer) to anon, authenticated;
