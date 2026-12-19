-- Preserve ThemeRecipe.appearance in the backend-owned publish path.
-- Keep this as a follow-up migration for deployments upgraded from 20260531000001.

alter table public.themes drop constraint if exists themes_recipe_shape;
alter table public.themes add constraint themes_recipe_shape
  check (
    case
      when (recipe->>'schema') = '1'
        and (recipe->>'mood') in ('safe', 'bold')
        and (not (recipe ? 'appearance') or (recipe->>'appearance') in ('dark', 'light'))
        and coalesce(recipe->>'hue', '') ~ '^[0-9]+$'
        and coalesce(recipe->>'seed', '') ~ '^[0-9]+$'
      then
        (recipe->>'hue')::integer between 0 and 360
        and (recipe->>'seed')::numeric between 0 and 4294967295
      else false
    end
  ) not valid;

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
  set search_path = pg_catalog, public
as $$
declare
  actor uuid := auth.uid();
  claims jsonb := auth.jwt();
  metadata jsonb := coalesce(claims->'user_metadata', claims->'raw_user_meta_data', '{}'::jsonb);
  resolved_handle text;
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
