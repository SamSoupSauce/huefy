import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  escapeXml,
  fetchJsonWithTimeout,
  isUuidThemeId,
  listCuratedCatalogIds,
  normalizeIsoTimestamp,
  resolvePublicSupabaseConfig,
  resolveSiteUrl,
  type PublicApiRequest,
  type PublicApiResponse,
} from "./_lib/themeLookup.js";

export type ThemeSitemapHandlerDeps = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  pageSize?: number;
  maxThemes?: number;
};

type SitemapEntry = {
  id: string;
  lastmod: string | null;
};

type FeedCursor = {
  rankScore: number;
  createdAt: string;
  id: string;
};

const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_MAX_THEMES = 500;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const renderThemeSitemapXml = (
  entries: readonly SitemapEntry[],
  siteUrl: string,
): string => {
  const lines = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
  ];

  for (const entry of entries) {
    const loc = escapeXml(`${siteUrl}/theme/${encodeURIComponent(entry.id)}`);
    if (entry.lastmod) {
      lines.push(`  <url><loc>${loc}</loc><lastmod>${escapeXml(entry.lastmod)}</lastmod></url>`);
    } else {
      lines.push(`  <url><loc>${loc}</loc></url>`);
    }
  }

  lines.push(`</urlset>`);
  return `${lines.join("\n")}\n`;
};

const sendXml = (
  res: PublicApiResponse,
  xml: string,
  cacheControl: string,
  headOnly: boolean,
): void => {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (headOnly) {
    res.end();
    return;
  }
  res.end(xml);
};

export const createThemeSitemapHandler = ({
  env = process.env,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
  pageSize = DEFAULT_PAGE_SIZE,
  maxThemes = DEFAULT_MAX_THEMES,
}: ThemeSitemapHandlerDeps = {}) => {
  const boundedPageSize = Math.max(1, Math.min(Math.trunc(pageSize), 60));
  const boundedMaxThemes = Math.max(1, Math.min(Math.trunc(maxThemes), 500));
  const maxPages = Math.ceil(boundedMaxThemes / boundedPageSize);

  return async function handleThemeSitemap(
    req: PublicApiRequest,
    res: PublicApiResponse,
  ): Promise<void> {
    const method = (req.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      res.statusCode = 405;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ error: "method_not_allowed" }));
      return;
    }

    const headOnly = method === "HEAD";
    const siteUrl = resolveSiteUrl(env);
    const supabase = resolvePublicSupabaseConfig(env);

    if (!supabase) {
      const catalogEntries: SitemapEntry[] = listCuratedCatalogIds()
        .slice(0, boundedMaxThemes)
        .map((id) => ({ id, lastmod: null }));
      sendXml(res, renderThemeSitemapXml(catalogEntries, siteUrl), "no-store", headOnly);
      return;
    }

    const entries: SitemapEntry[] = [];
    const seenIds = new Set<string>();
    let cursor: FeedCursor | null = null;
    let degraded = false;

    for (let page = 0; page < maxPages && entries.length < boundedMaxThemes; page += 1) {
      const result = await fetchJsonWithTimeout(
        `${supabase.url}/rest/v1/rpc/feed_ranked`,
        {
          method: "POST",
          headers: {
            apikey: supabase.anonKey,
            Authorization: `Bearer ${supabase.anonKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            feed_sort: "Recent",
            result_limit: boundedPageSize,
            cursor_score: cursor ? cursor.rankScore : null,
            cursor_created_at: cursor ? cursor.createdAt : null,
            cursor_id: cursor ? cursor.id : null,
            mood_filter: null,
            hue_min: null,
            hue_max: null,
            hue_wrap: false,
            search_query: null,
          }),
        },
        fetchImpl,
        timeoutMs,
      );

      if (!result.ok || !Array.isArray(result.data)) {
        degraded = true;
        break;
      }

      const rows = result.data;
      if (rows.length === 0) {
        break;
      }

      let addedThisPage = 0;
      let lastCursorCandidate: FeedCursor | null = null;

      for (const rawRow of rows) {
        if (!isPlainObject(rawRow)) continue;
        const id = typeof rawRow.id === "string" ? rawRow.id.trim() : "";
        if (!isUuidThemeId(id)) continue;

        const createdAtRaw = typeof rawRow.created_at === "string" ? rawRow.created_at.trim() : "";
        const lastmod = normalizeIsoTimestamp(createdAtRaw);
        const numericRank = Number(rawRow.rank_score);
        const rankScore = Number.isFinite(numericRank) ? Math.trunc(numericRank) : 0;

        if (createdAtRaw) {
          lastCursorCandidate = { rankScore, createdAt: createdAtRaw, id };
        }

        const dedupeKey = id.toLowerCase();
        if (seenIds.has(dedupeKey)) continue;
        seenIds.add(dedupeKey);

        entries.push({ id, lastmod });
        addedThisPage += 1;

        if (entries.length >= boundedMaxThemes) {
          break;
        }
      }

      if (rows.length < boundedPageSize || addedThisPage === 0 || !lastCursorCandidate) {
        break;
      }

      if (
        cursor &&
        cursor.id.toLowerCase() === lastCursorCandidate.id.toLowerCase() &&
        cursor.createdAt === lastCursorCandidate.createdAt
      ) {
        break;
      }

      cursor = lastCursorCandidate;
    }

    const xml = renderThemeSitemapXml(entries, siteUrl);
    const cacheControl = degraded ? "no-store" : "public, s-maxage=300, stale-while-revalidate=600";
    sendXml(res, xml, cacheControl, headOnly);
  };
};

const defaultHandler = createThemeSitemapHandler();

export default defaultHandler;
