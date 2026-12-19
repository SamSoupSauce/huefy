#!/usr/bin/env node

import { realpathSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadLocalEnv } from "./load-local-env.mjs";
import { formatSmokeFailure } from "./supabase-live-smoke-diagnostics.mjs";

loadLocalEnv();

// Static OG pages are publicly served from the deploy artifact until the next
// deploy, so they must only ever describe immutable content. Every Supabase
// `public.themes` row is mutable/deletable community content (user-owned rows,
// token-deletable anonymous rows, and orphaned rows left by
// `owner_user_id ... on delete set null`), and anon clients cannot even see
// `owner_user_id` / `delete_token_hash`. So this builder never reads Supabase:
// it pre-renders only the curated catalog shipped in source code, and every
// other `/og/theme/:id` falls through to `fallback.html` (see vercel.json).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATALOG_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const isValidStaticThemeId = (id) => UUID_RE.test(id) || CATALOG_SLUG_RE.test(id);

const renderFallbackSvg = ({ label, title, subtitle, bg, accentA, accentB, ink, muted }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${label}">
  <rect width="1200" height="630" fill="${bg}"/>
  <circle cx="315" cy="315" r="164" fill="${accentA}" opacity="0.78"/>
  <circle cx="515" cy="315" r="164" fill="${accentB}" opacity="0.72"/>
  <text x="720" y="300" fill="${ink}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="64" font-weight="700">${title}</text>
  <text x="724" y="368" fill="${muted}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="30">${subtitle}</text>
</svg>`;

const FIXTURE_THEME = {
  id: "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21",
  metadata: {
    title: "Fixture Theme by @huefy - Huefy",
    description: "Offline static OG fixture for local smoke testing.",
  },
  svg: renderFallbackSvg({
    label: "Huefy fixture theme",
    title: "Huefy",
    subtitle: "Static OG fixture",
    bg: "#101014",
    accentA: "#22d3ee",
    accentB: "#f97316",
    ink: "#f5f2ea",
    muted: "#b9b6ad",
  }),
};

const CURATED_CATALOG_THEMES = [
  {
    id: "slate-studio",
    metadata: {
      title: "Slate Studio by @huefy - Huefy",
      description: "Precision OKLCH dark titanium editor theme from the Huefy catalog.",
    },
    svg: renderFallbackSvg({
      label: "Slate Studio theme preview",
      title: "Slate Studio",
      subtitle: "Huefy OKLCH Dark",
      bg: "#121418",
      accentA: "#81c1e6",
      accentB: "#c8a9c5",
      ink: "#dde1e7",
      muted: "#8c969c",
    }),
  },
  {
    id: "mineral-paper",
    metadata: {
      title: "Mineral Paper by @huefy - Huefy",
      description: "Crisp light mineral editor theme from the Huefy catalog.",
    },
    svg: renderFallbackSvg({
      label: "Mineral Paper theme preview",
      title: "Mineral Paper",
      subtitle: "Huefy Mineral Paper",
      bg: "#f4f8fc",
      accentA: "#00585e",
      accentB: "#3f4c8f",
      ink: "#151e28",
      muted: "#5d6567",
    }),
  },
  {
    id: "titanium-ice",
    metadata: {
      title: "Titanium Ice by @huefy - Huefy",
      description: "Ultra-deep OLED ice editor theme from the Huefy catalog.",
    },
    svg: renderFallbackSvg({
      label: "Titanium Ice theme preview",
      title: "Titanium Ice",
      subtitle: "Huefy OKLCH Ice",
      bg: "#08090c",
      accentA: "#00d9d1",
      accentB: "#f3a6ff",
      ink: "#edf0f5",
      muted: "#859097",
    }),
  },
];

// Explicit allowlist: the only ids that may ever get a pre-rendered page.
export const CURATED_STATIC_THEME_IDS = Object.freeze(
  CURATED_CATALOG_THEMES.map((theme) => theme.id),
);
const CURATED_STATIC_THEME_ID_SET = new Set(CURATED_STATIC_THEME_IDS);

export const isCuratedStaticThemeId = (id) =>
  typeof id === "string" && CURATED_STATIC_THEME_ID_SET.has(id);

// Defensive final gate before anything is written to the public output dir.
// The offline fixture card is only permitted in explicit --fixture-sample mode.
export const selectPublishableCards = (cards, { fixtureSample = false } = {}) =>
  cards.filter(
    (card) => isCuratedStaticThemeId(card?.id) || (fixtureSample && card?.id === FIXTURE_THEME.id),
  );

const GENERATED_CARD_FILES = new Set(["index.html", "image.svg"]);

// Remove previously generated per-theme dirs that are not part of this build so
// a persistent out dir never keeps serving stale (e.g. deleted) themes. Only
// dirs that look exactly like our own output (valid theme id name, containing
// nothing but index.html/image.svg) are removed; anything else is left alone.
export const pruneStaleThemeDirs = async (outDir, keepIds) => {
  const keep = new Set(keepIds);
  let entries;
  try {
    entries = await readdir(outDir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
  const removed = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || keep.has(entry.name) || !isValidStaticThemeId(entry.name)) {
      continue;
    }
    const dir = path.join(outDir, entry.name);
    const children = await readdir(dir, { withFileTypes: true });
    if (!children.every((child) => child.isFile() && GENERATED_CARD_FILES.has(child.name))) {
      continue;
    }
    await rm(dir, { recursive: true, force: true });
    removed.push(entry.name);
  }
  return removed;
};

export const renderStaticThemeOgFallbackHtml = (siteUrl) => {
  const root = appBaseUrl(siteUrl);
  const themesUrl = escapeHtml(new URL("themes", root).toString());
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Huefy Theme</title>
  <script>
    (function () {
      var m = /^\\/og\\/theme\\/([^/?#]+)\\/?$/.exec(window.location.pathname);
      if (m && m[1]) {
        try {
          var id = decodeURIComponent(m[1]);
          window.location.replace("/theme/" + encodeURIComponent(id));
          return;
        } catch (e) {}
      }
      window.location.replace("/themes");
    })();
  </script>
</head>
<body style="margin:0;background:#08080b;color:#f5f2ea;font-family:ui-sans-serif,system-ui,sans-serif">
  <main style="min-height:100vh;display:grid;place-items:center;padding:32px">
    <noscript><a href="${themesUrl}" style="color:inherit;text-decoration:none">Open Huefy</a></noscript>
  </main>
</body>
</html>`;
};

export const isDirectEntry = (metaUrl, argv1 = process.argv[1]) => {
  if (!argv1) return false;
  try {
    const metaPath = fileURLToPath(metaUrl);
    try {
      return realpathSync(metaPath) === realpathSync(argv1);
    } catch {
      return (
        path.resolve(metaPath) === path.resolve(argv1) ||
        metaUrl === pathToFileURL(path.resolve(argv1)).href
      );
    }
  } catch {
    return false;
  }
};

export const parseArgs = (argv) => {
  const options = {
    outDir: "dist/og/theme",
    limit: 60,
    siteUrl: process.env.HUEFY_SITE_URL || "https://huefy.local",
    fixtureSample: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out-dir") options.outDir = argv[++i] ?? options.outDir;
    if (arg === "--limit") {
      const value = Number.parseInt(argv[++i] ?? "", 10);
      options.limit = Number.isFinite(value) ? Math.max(1, Math.min(value, 500)) : options.limit;
    }
    if (arg === "--site-url") options.siteUrl = argv[++i] ?? options.siteUrl;
    if (arg === "--fixture-sample") options.fixtureSample = true;
  }

  return options;
};

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const withSearch = (baseUrl, params) => {
  const url = new URL(baseUrl);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url;
};

const appBaseUrl = (siteUrl) => {
  const root = new URL(siteUrl);
  root.search = "";
  root.hash = "";
  if (!root.pathname.endsWith("/")) {
    const lastSegment = root.pathname.split("/").pop() ?? "";
    root.pathname = /\.[a-z0-9]+$/i.test(lastSegment)
      ? root.pathname.replace(/[^/]*$/, "")
      : `${root.pathname}/`;
  }
  return root;
};

export const staticThemePaths = (id, siteUrl) => {
  if (!isValidStaticThemeId(id)) throw new Error(`invalid theme id: ${id}`);
  const root = appBaseUrl(siteUrl);
  const appUrl = new URL(`theme/${id}`, root);

  const htmlUrl = new URL(`og/theme/${id}/`, root);
  const imageUrl = new URL(`og/theme/${id}/image.svg`, root);

  return {
    appUrl: appUrl.toString(),
    htmlUrl: htmlUrl.toString(),
    imageUrl: imageUrl.toString(),
    relativeDir: id,
  };
};

export const renderStaticThemeOgHtml = ({ metadata, appUrl, imageUrl }) => {
  const title = escapeHtml(metadata.title);
  const description = escapeHtml(metadata.description);
  const canonical = escapeHtml(appUrl);
  const image = escapeHtml(imageUrl);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Huefy" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:image" content="${image}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:type" content="image/svg+xml" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${image}" />
  <meta http-equiv="refresh" content="0;url=${canonical}" />
</head>
<body style="margin:0;background:#08080b;color:#f5f2ea;font-family:ui-sans-serif,system-ui,sans-serif">
  <main style="min-height:100vh;display:grid;place-items:center;padding:32px">
    <a href="${canonical}" style="color:inherit;text-decoration:none">${title}</a>
  </main>
</body>
</html>`;
};

const writeThemeCard = async ({ outDir, siteUrl, id, metadata, svg }) => {
  if (!svg.includes('width="1200" height="630"')) {
    throw new Error(`theme-og image for ${id} is not 1200x630`);
  }
  const paths = staticThemePaths(id, siteUrl);
  const dir = path.join(outDir, paths.relativeDir);
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, "index.html"),
    renderStaticThemeOgHtml({
      metadata,
      appUrl: paths.appUrl,
      imageUrl: paths.imageUrl,
    }),
    "utf8",
  );
  await writeFile(path.join(dir, "image.svg"), svg, "utf8");
  return {
    id,
    title: metadata.title,
    url: paths.htmlUrl,
    appUrl: paths.appUrl,
    imageUrl: paths.imageUrl,
  };
};

export const buildStaticThemeOgPages = async (options) => {
  // Always validate siteUrl upfront so real configuration errors fail non-zero.
  appBaseUrl(options.siteUrl);

  const fixtureSample = Boolean(options.fixtureSample);
  const source = fixtureSample ? "fixture" : "curated";
  const limit = Math.max(1, options.limit ?? CURATED_CATALOG_THEMES.length);
  const candidates = fixtureSample
    ? [FIXTURE_THEME]
    : CURATED_CATALOG_THEMES.slice(0, Math.min(limit, CURATED_CATALOG_THEMES.length));
  const cards = selectPublishableCards(candidates, { fixtureSample });

  await mkdir(options.outDir, { recursive: true });
  await pruneStaleThemeDirs(
    options.outDir,
    cards.map((card) => card.id),
  );

  const manifest = [];
  for (const card of cards) {
    manifest.push(
      await writeThemeCard({
        outDir: options.outDir,
        siteUrl: options.siteUrl,
        id: card.id,
        metadata: card.metadata,
        svg: card.svg,
      }),
    );
  }

  await writeFile(
    path.join(options.outDir, "fallback.html"),
    renderStaticThemeOgFallbackHtml(options.siteUrl),
    "utf8",
  );
  await writeFile(
    path.join(options.outDir, "manifest.json"),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        source,
        themes: manifest,
      },
      null,
      2,
    ),
    "utf8",
  );
  return manifest;
};

if (isDirectEntry(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  buildStaticThemeOgPages(options)
    .then((manifest) => {
      console.log(
        JSON.stringify(
          {
            staticThemeOg: "PASS",
            outDir: options.outDir,
            siteUrl: options.siteUrl,
            count: manifest.length,
          },
          null,
          2,
        ),
      );
    })
    .catch((error) => {
      console.error(
        formatSmokeFailure({
          label: "static-theme-og",
          error,
          context: {
            outDir: options.outDir,
            siteUrl: options.siteUrl,
          },
        }),
      );
      process.exit(1);
    });
}
