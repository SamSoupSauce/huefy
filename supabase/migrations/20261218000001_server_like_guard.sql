-- Huefy server-guarded anonymous likes & split authenticated/service_role RPCs
-- 1) Drop legacy 2-arg and 3-arg toggle_theme_like overloads (no anon direct calls).
-- 2) Normalize theme_likes.actor_kind from ('auth', 'anon') to ('user', 'anon')
--    and update the authenticated own-row RLS read policy accordingly.
-- 3) Add public.toggle_theme_like(target_theme_id uuid, liked boolean) for authenticated only.
-- 4) Add public.toggle_theme_like_anon(target_theme_id uuid, liked boolean, ip_hash text)
--    for service_role only (called exclusively by /api/like with server-side IP HMAC).
-- 5) Enforce deadlock-free transactional advisory locks + 30/hr per-actor & 150/hr per-theme
--    caps (errcode = '42901') on liked = true, while never rate-limiting unlikes.

do $$
declare
  constraint_record record;
begin
  for constraint_record in
    select conname
    from pg_constraint
    where conrelid = 'public.theme_likes'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%actor_kind%'
  loop
    execute format('alter table public.theme_likes drop constraint if exists %I', constraint_record.conname);
  end loop;
end $$;

delete from public.theme_likes old_row
where old_row.actor_kind = 'auth'
  and exists (
    select 1
    from public.theme_likes new_row
    where new_row.theme_id = old_row.theme_id
      and new_row.actor_kind = 'user'
      and new_row.actor_hash = old_row.actor_hash
  );

update public.theme_likes
set actor_kind = 'user'
where actor_kind = 'auth';

alter table public.theme_likes add constraint theme_likes_actor_kind
  check (actor_kind in ('user', 'anon'));

create index if not exists theme_likes_theme_created_at_idx
  on public.theme_likes (theme_id, created_at desc);

drop policy if exists "own likes readable" on public.theme_likes;
create policy "own likes readable"
  on public.theme_likes for select to authenticated
  using (actor_kind = 'user' and actor_hash = auth.uid()::text);

drop function if exists public.toggle_theme_like(uuid, boolean);
drop function if exists public.toggle_theme_like(uuid, boolean, text);
drop function if exists public.toggle_theme_like_anon(uuid, boolean, text);

create or replace function public.toggle_theme_like(
  target_theme_id uuid,
  liked boolean
)
returns table (
  is_liked boolean,
  like_count integer
)
  language plpgsql security definer
  set search_path = pg_catalog, public, extensions
as $$
declare
  actor uuid := auth.uid();
  resolved_actor_kind constant text := 'user';
  resolved_actor_hash text;
begin
  if actor is null then
    raise exception 'toggle_theme_like requires authentication'
      using errcode = '42501';
  end if;
  resolved_actor_hash := actor::text;

  if not exists (select 1 from public.themes where id = target_theme_id) then
    return;
  end if;

  if coalesce(liked, false) then
    -- Acquire actor lock before theme lock (consistent 2-level DAG, deadlock-free)
    -- to serialize per-actor (30/hr) and per-theme (150/hr) hourly like caps.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('huefy:like:actor:' || resolved_actor_kind || ':' || resolved_actor_hash, 0)
    );
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('huefy:like:theme:' || target_theme_id::text, 0)
    );

    if not exists (
      select 1
      from public.theme_likes tl
      where tl.theme_id = target_theme_id
        and tl.actor_kind = resolved_actor_kind
        and tl.actor_hash = resolved_actor_hash
    ) then
      if (
        select count(*)
        from public.theme_likes tl
        where tl.actor_kind = resolved_actor_kind
          and tl.actor_hash = resolved_actor_hash
          and tl.created_at >= now() - interval '1 hour'
      ) >= 30 then
        raise exception 'like rate limit exceeded'
          using errcode = '42901';
      end if;

      if (
        select count(*)
        from public.theme_likes tl
        where tl.theme_id = target_theme_id
          and tl.created_at >= now() - interval '1 hour'
      ) >= 150 then
        raise exception 'theme like rate limit exceeded'
          using errcode = '42901';
      end if;

      insert into public.theme_likes (theme_id, user_id, actor_kind, actor_hash)
      values (target_theme_id, actor, resolved_actor_kind, resolved_actor_hash)
      on conflict do nothing;
    end if;
  else
    delete from public.theme_likes tl
    where tl.theme_id = target_theme_id
      and tl.actor_kind = resolved_actor_kind
      and tl.actor_hash = resolved_actor_hash;
  end if;

  return query
    select
      exists (
        select 1
        from public.theme_likes tl
        where tl.theme_id = target_theme_id
          and tl.actor_kind = resolved_actor_kind
          and tl.actor_hash = resolved_actor_hash
      ) as is_liked,
      t.like_count
    from public.themes t
    where t.id = target_theme_id;
end $$;

revoke all on function public.toggle_theme_like(uuid, boolean) from public;
revoke all on function public.toggle_theme_like(uuid, boolean) from anon, authenticated;
grant execute on function public.toggle_theme_like(uuid, boolean) to authenticated;

create or replace function public.toggle_theme_like_anon(
  target_theme_id uuid,
  liked boolean,
  ip_hash text
)
returns table (
  is_liked boolean,
  like_count integer
)
  language plpgsql security definer
  set search_path = pg_catalog, public, extensions
as $$
declare
  resolved_actor_kind constant text := 'anon';
  resolved_actor_hash text := lower(trim(coalesce(ip_hash, '')));
begin
  if resolved_actor_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid ip_hash'
      using errcode = '22023';
  end if;

  if not exists (select 1 from public.themes where id = target_theme_id) then
    return;
  end if;

  if coalesce(liked, false) then
    -- Acquire actor lock before theme lock (consistent 2-level DAG, deadlock-free)
    -- to serialize per-actor (30/hr) and per-theme (150/hr) hourly like caps.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('huefy:like:actor:' || resolved_actor_kind || ':' || resolved_actor_hash, 0)
    );
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('huefy:like:theme:' || target_theme_id::text, 0)
    );

    if not exists (
      select 1
      from public.theme_likes tl
      where tl.theme_id = target_theme_id
        and tl.actor_kind = resolved_actor_kind
        and tl.actor_hash = resolved_actor_hash
    ) then
      if (
        select count(*)
        from public.theme_likes tl
        where tl.actor_kind = resolved_actor_kind
          and tl.actor_hash = resolved_actor_hash
          and tl.created_at >= now() - interval '1 hour'
      ) >= 30 then
        raise exception 'like rate limit exceeded'
          using errcode = '42901';
      end if;

      if (
        select count(*)
        from public.theme_likes tl
        where tl.theme_id = target_theme_id
          and tl.created_at >= now() - interval '1 hour'
      ) >= 150 then
        raise exception 'theme like rate limit exceeded'
          using errcode = '42901';
      end if;

      insert into public.theme_likes (theme_id, user_id, actor_kind, actor_hash)
      values (target_theme_id, null, resolved_actor_kind, resolved_actor_hash)
      on conflict do nothing;
    end if;
  else
    delete from public.theme_likes tl
    where tl.theme_id = target_theme_id
      and tl.actor_kind = resolved_actor_kind
      and tl.actor_hash = resolved_actor_hash;
  end if;

  return query
    select
      exists (
        select 1
        from public.theme_likes tl
        where tl.theme_id = target_theme_id
          and tl.actor_kind = resolved_actor_kind
          and tl.actor_hash = resolved_actor_hash
      ) as is_liked,
      t.like_count
    from public.themes t
    where t.id = target_theme_id;
end $$;

revoke all on function public.toggle_theme_like_anon(uuid, boolean, text) from public;
revoke all on function public.toggle_theme_like_anon(uuid, boolean, text) from anon, authenticated;
grant execute on function public.toggle_theme_like_anon(uuid, boolean, text) to service_role;
