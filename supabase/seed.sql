-- Local development seed only (never apply to production).
-- Loaded automatically by `supabase db reset` via supabase/config.toml.
-- Inserts 48 deterministic ThemeRecipe rows with RFC-4122 v4-formatted UUIDs
-- and sample counters so filters, ranking, and cursor pagination can be tested locally.

with generated as (
  select
    n,
    md5('huefy-feed-seed-' || n::text) as hash,
    (array[
      'Ash', 'Binary', 'Cinder', 'Drift', 'Echo', 'Frost', 'Glow', 'Harbor', 'Ion', 'Juno',
      'Kite', 'Lumen', 'Mica', 'Nova', 'Obsidian', 'Prism', 'Quartz', 'Rune', 'Signal', 'Tide'
    ])[1 + ((n - 1) % 20)] as adjective,
    (array[
      'Console', 'Syntax', 'Module', 'Kernel', 'Stack', 'Prompt', 'Palette', 'Scope', 'Ledger', 'Runtime',
      'Branch', 'Matrix', 'Orbit', 'Trace', 'Vector', 'Cache', 'Commit', 'Resolver', 'Package', 'Lambda'
    ])[1 + (((n - 1) / 20) % 20)] as noun
  from generate_series(1, 48) as series(n)
),
rows as (
  select
    (substr(hash, 1, 8) || '-' ||
     substr(hash, 9, 4) || '-' ||
     '4' || substr(hash, 14, 3) || '-' ||
     substr('89ab', 1 + ((strpos('0123456789abcdef', substr(hash, 17, 1)) - 1) % 4), 1) ||
     substr(hash, 18, 3) || '-' ||
     substr(hash, 21, 12))::uuid as id,
    format('sample.%s', lpad(((n - 1) % 48)::text, 2, '0')) as handle,
    format('%s %s %s', adjective, noun, lpad(n::text, 3, '0')) as name,
    ((n * 37 + 156) % 361)::integer as hue,
    case when n % 3 = 0 then 'bold' else 'safe' end as mood,
    case when n % 4 = 0 then 'light' else 'dark' end as appearance,
    ((n::bigint * 1103515245 + 12345) % 4294967295)::bigint as seed,
    (24 + ((n * 7919) % 4200))::integer as like_count,
    (8 + ((n * 3571) % 2400))::integer as install_count,
    now() - make_interval(mins => n * 11) as created_at
  from generated
)
insert into public.themes (
  id,
  handle,
  name,
  recipe,
  like_count,
  install_count,
  created_at
)
select
  id,
  handle,
  name,
  jsonb_build_object(
    'schema', 1,
    'name', name,
    'hue', hue,
    'mood', mood,
    'appearance', appearance,
    'seed', seed
  ),
  like_count,
  install_count,
  created_at
from rows
on conflict (id) do update set
  handle = excluded.handle,
  name = excluded.name,
  recipe = excluded.recipe;
