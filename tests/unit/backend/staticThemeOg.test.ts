import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  CURATED_STATIC_THEME_IDS,
  buildStaticThemeOgPages,
  isCuratedStaticThemeId,
  isDirectEntry,
  parseArgs,
  renderStaticThemeOgHtml,
  selectPublishableCards,
  staticThemePaths,
} from "../../../scripts/build-static-theme-og.mjs";

const themeId = "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21";
const postgresUuidText = "ecd294c5-d5f2-4948-7ead-1574186a5dd6";
const userOwnedThemeId = "11111111-1111-4111-8111-111111111111";
const anonymousThemeId = "22222222-2222-4222-8222-222222222222";
const orphanedThemeId = "33333333-3333-4333-8333-333333333333";

describe("static theme OG builder", () => {
  it("derives static HTML, app, and image URLs from a public site URL", () => {
    const paths = staticThemePaths(themeId, "https://huefy.example/app/");

    expect(paths.appUrl).toBe(`https://huefy.example/app/theme/${themeId}`);
    expect(paths.htmlUrl).toBe(`https://huefy.example/app/og/theme/${themeId}/`);
    expect(paths.imageUrl).toBe(`https://huefy.example/app/og/theme/${themeId}/image.svg`);
  });

  it("accepts PostgreSQL uuid text that is not an RFC variant uuid", () => {
    const paths = staticThemePaths(postgresUuidText, "https://huefy.example/");

    expect(paths.appUrl).toBe(`https://huefy.example/theme/${postgresUuidText}`);
    expect(paths.imageUrl).toBe(`https://huefy.example/og/theme/${postgresUuidText}/image.svg`);
  });

  it("renders a crawler-readable static HTML card", () => {
    const html = renderStaticThemeOgHtml({
      metadata: {
        title: "Coral <Pulse> by @huefy - Huefy",
        description: "A theme with <unsafe> text.",
      },
      appUrl: `https://huefy.example/theme/${themeId}`,
      imageUrl: `https://huefy.example/og/theme/${themeId}/image.svg`,
    });

    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain("Coral &lt;Pulse&gt;");
    expect(html).not.toContain("Coral <Pulse>");
  });

  it("clamps build limits and accepts explicit output options", () => {
    const options = parseArgs([
      "--limit",
      "1000",
      "--out-dir",
      "dist/custom-og",
      "--site-url",
      "https://huefy.example",
      "--fixture-sample",
    ]);

    expect(options.limit).toBe(500);
    expect(options.outDir).toBe("dist/custom-og");
    expect(options.siteUrl).toBe("https://huefy.example");
    expect(options.fixtureSample).toBe(true);
  });

  it("only allowlists immutable curated catalog ids, never Supabase theme uuids", () => {
    expect(CURATED_STATIC_THEME_IDS).toEqual(["slate-studio", "mineral-paper", "titanium-ice"]);
    for (const id of CURATED_STATIC_THEME_IDS) {
      expect(isCuratedStaticThemeId(id)).toBe(true);
    }
    expect(isCuratedStaticThemeId(userOwnedThemeId)).toBe(false);
    expect(isCuratedStaticThemeId(anonymousThemeId)).toBe(false);
    expect(isCuratedStaticThemeId(orphanedThemeId)).toBe(false);
    expect(isCuratedStaticThemeId(themeId)).toBe(false);
    expect(isCuratedStaticThemeId(undefined)).toBe(false);

    const card = (id: string) => ({ id, metadata: { title: id, description: id }, svg: "" });
    const mixed = [
      card(userOwnedThemeId),
      card("slate-studio"),
      card(anonymousThemeId),
      card(orphanedThemeId),
      card("mineral-paper"),
      card("community"),
    ];
    expect(selectPublishableCards(mixed).map((entry) => entry.id)).toEqual([
      "slate-studio",
      "mineral-paper",
    ]);
    // The offline fixture uuid is only publishable in explicit fixture mode.
    expect(selectPublishableCards([card(themeId)])).toEqual([]);
    expect(selectPublishableCards([card(themeId)], { fixtureSample: true })).toHaveLength(1);
  });

  it("never reads Supabase and excludes user-owned and anonymous community themes even when live env is set", async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "huefy-static-og-curated-"));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify([
            { id: userOwnedThemeId, handle: "dana", name: "Owned Theme", rank_score: 9 },
            { id: anonymousThemeId, handle: "community", name: "Anon Theme", rank_score: 8 },
            { id: orphanedThemeId, handle: "gone", name: "Orphan Theme", rank_score: 7 },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    try {
      const manifest = await buildStaticThemeOgPages({
        outDir,
        limit: 60,
        siteUrl: "https://huefy.tech",
        supabaseUrl: "https://supabase.example",
        supabaseAnonKey: "anon-key",
        functionUrl: "https://functions.example/theme-og",
        fixtureSample: false,
      });

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(manifest.map((entry) => entry.id)).toEqual([
        "slate-studio",
        "mineral-paper",
        "titanium-ice",
      ]);
      const written = JSON.parse(readFileSync(path.join(outDir, "manifest.json"), "utf8"));
      expect(written.source).toBe("curated");
      expect(written.themes.map((entry: { id: string }) => entry.id)).toEqual(
        CURATED_STATIC_THEME_IDS,
      );
      const serialized = JSON.stringify(written);
      for (const excluded of [userOwnedThemeId, anonymousThemeId, orphanedThemeId]) {
        expect(serialized).not.toContain(excluded);
        expect(existsSync(path.join(outDir, excluded))).toBe(false);
      }
      expect(serialized).not.toContain("Owned Theme");
      expect(serialized).not.toContain("Anon Theme");
      expect(readdirSync(outDir).sort()).toEqual(
        [...CURATED_STATIC_THEME_IDS, "fallback.html", "manifest.json"].sort(),
      );
      for (const entry of written.themes) {
        expect(readFileSync(path.join(outDir, entry.id, "image.svg"), "utf8")).toContain(
          'width="1200" height="630"',
        );
      }
      const fallbackHtml = readFileSync(path.join(outDir, "fallback.html"), "utf8");
      expect(fallbackHtml).toContain('window.location.replace("/theme/"');
      expect(fallbackHtml).toContain('window.location.replace("/themes")');
      expect(fallbackHtml).not.toContain('"/feed"');
    } finally {
      fetchSpy.mockRestore();
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("respects --limit within the curated catalog", async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "huefy-static-og-limit-"));
    try {
      const manifest = await buildStaticThemeOgPages({
        outDir,
        limit: 1,
        siteUrl: "https://huefy.tech",
        fixtureSample: false,
      });
      expect(manifest.map((entry) => entry.id)).toEqual(["slate-studio"]);
      expect(existsSync(path.join(outDir, "mineral-paper"))).toBe(false);
      expect(existsSync(path.join(outDir, "fallback.html"))).toBe(true);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("prunes stale previously generated theme dirs on rebuild but keeps unrelated files", async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "huefy-static-og-prune-"));
    try {
      // Simulate a previous build that published a now-deleted community theme.
      const staleDir = path.join(outDir, anonymousThemeId);
      mkdirSync(staleDir, { recursive: true });
      writeFileSync(
        path.join(staleDir, "index.html"),
        "<title>Deleted Anon Theme by @community</title>",
      );
      writeFileSync(path.join(staleDir, "image.svg"), "<svg/>");
      const staleSlugDir = path.join(outDir, "old-catalog-slug");
      mkdirSync(staleSlugDir, { recursive: true });
      writeFileSync(path.join(staleSlugDir, "index.html"), "old");
      // Directories that do not look like generated cards must be preserved.
      const foreignDir = path.join(outDir, userOwnedThemeId);
      mkdirSync(foreignDir, { recursive: true });
      writeFileSync(path.join(foreignDir, "notes.txt"), "not generated by the OG builder");
      writeFileSync(path.join(outDir, "README.txt"), "keep me");

      const manifest = await buildStaticThemeOgPages({
        outDir,
        limit: 3,
        siteUrl: "https://huefy.tech",
        fixtureSample: false,
      });

      expect(manifest.map((entry) => entry.id)).toEqual(CURATED_STATIC_THEME_IDS);
      expect(existsSync(staleDir)).toBe(false);
      expect(existsSync(staleSlugDir)).toBe(false);
      expect(existsSync(path.join(foreignDir, "notes.txt"))).toBe(true);
      expect(readFileSync(path.join(outDir, "README.txt"), "utf8")).toBe("keep me");
      expect(readFileSync(path.join(outDir, "manifest.json"), "utf8")).not.toContain(
        anonymousThemeId,
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("builds a fixture static OG page without live Supabase", async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "huefy-static-og-fixture-"));
    try {
      const manifest = await buildStaticThemeOgPages({
        outDir,
        limit: 3,
        siteUrl: "https://huefy.tech/",
        fixtureSample: true,
      });

      expect(manifest).toHaveLength(1);
      expect(manifest[0]?.appUrl).toBe(`https://huefy.tech/theme/${themeId}`);
      expect(readFileSync(path.join(outDir, themeId, "index.html"), "utf8")).toContain(
        `https://huefy.tech/theme/${themeId}`,
      );
      expect(readFileSync(path.join(outDir, themeId, "image.svg"), "utf8")).toContain(
        'width="1200" height="630"',
      );
      expect(JSON.parse(readFileSync(path.join(outDir, "manifest.json"), "utf8")).source).toBe(
        "fixture",
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("always fails on invalid siteUrl", async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "huefy-static-og-invalid-"));
    try {
      await expect(
        buildStaticThemeOgPages({
          outDir,
          limit: 3,
          siteUrl: "not-a-valid-url",
          fixtureSample: false,
        }),
      ).rejects.toThrow();
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("matches direct-entry paths containing spaces via canonical file URL", () => {
    const spacedPath = path.resolve("/tmp/huefy space dir/scripts/build-static-theme-og.mjs");
    const expectedUrl = pathToFileURL(spacedPath).href;
    expect(isDirectEntry(expectedUrl, spacedPath)).toBe(true);
    expect(isDirectEntry(expectedUrl, path.resolve("/tmp/other.mjs"))).toBe(false);
    expect(isDirectEntry(expectedUrl, undefined)).toBe(false);
  });
});
