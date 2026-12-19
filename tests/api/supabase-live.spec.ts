import { randomUUID } from "node:crypto";
import { test, expect, type APIRequestContext } from "@playwright/test";

const SUPABASE_URL = (process.env.VITE_SUPABASE_URL?.trim() ?? "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY?.trim() ?? "";
const SUPABASE_ACCESS_TOKEN =
  process.env.HUEFY_SUPABASE_ACCESS_TOKEN || process.env.HUEFY_SUPABASE_AUTH_JWT || "";
const OG_FUNCTION_URL = process.env.HUEFY_OG_FUNCTION_URL?.trim() ?? "";
const RUN_WRITE_CHECKS = process.env.HUEFY_SUPABASE_LIVE_WRITE_SMOKE === "1";

const isLiveEnvReady = () => Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const headersFor = (token = SUPABASE_ANON_KEY) => ({
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
});

const feedRankedBody = {
  feed_sort: "Recent",
  result_limit: 24,
  cursor_score: null,
  cursor_created_at: null,
  cursor_id: null,
  mood_filter: null,
  hue_min: null,
  hue_max: null,
  hue_wrap: false,
  search_query: null,
};

test.beforeAll(() => {
  test.skip(!isLiveEnvReady(), "VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY required");
});

test.describe("Supabase live smoke @live", () => {
  test("feed_ranked RPC returns rows", async ({ request }: { request: APIRequestContext }) => {
    const res = await request.post(`${SUPABASE_URL}/rest/v1/rpc/feed_ranked`, {
      headers: headersFor(),
      data: feedRankedBody,
    });
    expect(res.status(), "feed_ranked should return 200").toBe(200);
    const rows = await res.json();
    expect(Array.isArray(rows), "feed_ranked should return array").toBe(true);
    expect(rows.length, "feed_ranked should return at least 1 row").toBeGreaterThan(0);
    expect(rows[0].id, "first row should have id").toBeTruthy();
  });

  test("direct anonymous table reads remain blocked by RLS", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const themesRes = await request.get(`${SUPABASE_URL}/rest/v1/themes?select=id&limit=1`, {
      headers: headersFor(),
    });
    expect([401, 403], "themes table direct anon read must be blocked").toContain(
      themesRes.status(),
    );

    const likesRes = await request.get(
      `${SUPABASE_URL}/rest/v1/theme_likes?select=theme_id&limit=1`,
      {
        headers: headersFor(),
      },
    );
    expect([401, 403], "theme_likes table direct anon read must be blocked").toContain(
      likesRes.status(),
    );
  });

  test("themes_by_handle RPC returns rows for sample author", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const feedRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/feed_ranked`, {
      headers: headersFor(),
      data: { ...feedRankedBody, result_limit: 1 },
    });
    const feedRows = await feedRes.json();
    const handle = feedRows[0]?.handle;
    expect(handle, "need a sample author handle").toBeTruthy();

    const res = await request.post(`${SUPABASE_URL}/rest/v1/rpc/themes_by_handle`, {
      headers: headersFor(),
      data: { profile_handle: handle, result_limit: 20 },
    });
    expect(res.status(), "themes_by_handle should return 200").toBe(200);
    const body = await res.json();
    expect(Array.isArray(body), "themes_by_handle should return array").toBe(true);
    expect(body.length, "themes_by_handle should return at least 1 row").toBeGreaterThan(0);
  });

  test("theme_detail RPC returns row for sample theme", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const feedRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/feed_ranked`, {
      headers: headersFor(),
      data: { ...feedRankedBody, result_limit: 1 },
    });
    const feedRows = await feedRes.json();
    const themeId = feedRows[0]?.id;
    expect(themeId, "need a sample theme id").toBeTruthy();

    const res = await request.post(`${SUPABASE_URL}/rest/v1/rpc/theme_detail`, {
      headers: headersFor(),
      data: { theme: themeId },
    });
    expect(res.status(), "theme_detail should return 200").toBe(200);
    const body = await res.json();
    expect(Array.isArray(body), "theme_detail should return array").toBe(true);
    expect(body[0], "theme_detail should return a row").toBeTruthy();
  });

  test("OG function returns image for sample theme", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    test.skip(!OG_FUNCTION_URL, "HUEFY_OG_FUNCTION_URL required");

    const feedRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/feed_ranked`, {
      headers: headersFor(),
      data: { ...feedRankedBody, result_limit: 1 },
    });
    const feedRows = await feedRes.json();
    const themeId = feedRows[0]?.id;
    expect(themeId, "need a sample theme id").toBeTruthy();

    const ogUrl = new URL(OG_FUNCTION_URL);
    ogUrl.searchParams.set("id", themeId);
    ogUrl.searchParams.set("image", "1");

    const res = await request.get(ogUrl.toString(), {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    });
    expect(res.status(), "OG function should return 200").toBe(200);
    const contentType = res.headers()["content-type"] ?? "";
    expect(contentType, "OG function should return image content-type").toContain("image");
  });

  test("authenticated like roundtrip mutates and restores like_count (write smoke)", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    test.skip(!RUN_WRITE_CHECKS, "set HUEFY_SUPABASE_LIVE_WRITE_SMOKE=1");
    test.skip(!SUPABASE_ACCESS_TOKEN, "HUEFY_SUPABASE_ACCESS_TOKEN required");

    const feedRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/feed_ranked`, {
      headers: headersFor(),
      data: { ...feedRankedBody, result_limit: 1 },
    });
    const feedRows = await feedRes.json();
    const themeId = feedRows[0]?.id;
    expect(themeId, "need a sample theme id").toBeTruthy();

    const authHeaders = headersFor(SUPABASE_ACCESS_TOKEN);
    const readThemeDetail = async () => {
      const detailRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/theme_detail`, {
        headers: headersFor(),
        data: { theme: themeId },
      });
      expect(detailRes.status(), "theme_detail should return 200").toBe(200);
      const rows = await detailRes.json();
      expect(Array.isArray(rows) && rows[0], "theme_detail row required").toBeTruthy();
      return rows[0] as { like_count: number; install_count: number };
    };

    const readLikedState = async () => {
      const likedRes = await request.get(
        `${SUPABASE_URL}/rest/v1/theme_likes?select=theme_id&theme_id=eq.${encodeURIComponent(themeId)}&limit=1`,
        { headers: authHeaders },
      );
      expect(likedRes.status(), "authenticated theme_likes read").toBe(200);
      const likedRows = await likedRes.json();
      expect(Array.isArray(likedRows), "theme_likes should return array").toBe(true);
      return likedRows.length > 0;
    };

    const wasLiked = await readLikedState();
    const before = await readThemeDetail();
    const targetLiked = !wasLiked;
    const expectedDelta = targetLiked ? 1 : -1;

    const toggleRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/toggle_theme_like`, {
      headers: authHeaders,
      data: { target_theme_id: themeId, liked: targetLiked },
    });
    expect([200, 204], "toggle_theme_like should succeed").toContain(toggleRes.status());

    const afterToggle = await readThemeDetail();
    expect(
      afterToggle.like_count - before.like_count,
      "toggle_theme_like must mutate like_count by expected delta",
    ).toBe(expectedDelta);
    expect(await readLikedState(), "theme_likes membership must flip").toBe(targetLiked);

    const restoreRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/toggle_theme_like`, {
      headers: authHeaders,
      data: { target_theme_id: themeId, liked: wasLiked },
    });
    expect([200, 204], "toggle_theme_like restore should succeed").toContain(restoreRes.status());

    const afterRestore = await readThemeDetail();
    expect(afterRestore.like_count, "like_count must restore to initial value").toBe(
      before.like_count,
    );
    expect(await readLikedState(), "theme_likes membership must restore").toBe(wasLiked);
  });

  test("increment_install mutates install_count once per session (write smoke)", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    test.skip(!RUN_WRITE_CHECKS, "set HUEFY_SUPABASE_LIVE_WRITE_SMOKE=1");

    const feedRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/feed_ranked`, {
      headers: headersFor(),
      data: { ...feedRankedBody, result_limit: 1 },
    });
    const feedRows = await feedRes.json();
    const themeId = feedRows[0]?.id;
    expect(themeId, "need a sample theme id").toBeTruthy();

    const readInstallCount = async () => {
      const detailRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/theme_detail`, {
        headers: headersFor(),
        data: { theme: themeId },
      });
      expect(detailRes.status()).toBe(200);
      const rows = await detailRes.json();
      return Number(rows[0]?.install_count);
    };

    const beforeCount = await readInstallCount();
    const sessionId = `pw-install-${Date.now()}-${randomUUID()}`;

    const firstRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/increment_install`, {
      headers: headersFor(),
      data: { theme: themeId, session_id: sessionId },
    });
    expect([200, 204], "increment_install should succeed").toContain(firstRes.status());
    const afterFirst = await readInstallCount();
    expect(afterFirst - beforeCount, "first install for session must increment by 1").toBe(1);

    const dupRes = await request.post(`${SUPABASE_URL}/rest/v1/rpc/increment_install`, {
      headers: headersFor(),
      data: { theme: themeId, session_id: sessionId },
    });
    expect([200, 204], "duplicate increment_install should return 200/204").toContain(
      dupRes.status(),
    );
    const afterDup = await readInstallCount();
    expect(afterDup, "duplicate session install must be deduped").toBe(afterFirst);
  });

  test("direct table writes remain blocked by RLS (write smoke)", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    test.skip(!RUN_WRITE_CHECKS, "set HUEFY_SUPABASE_LIVE_WRITE_SMOKE=1");

    const anonThemeWrite = await request.post(`${SUPABASE_URL}/rest/v1/themes`, {
      headers: headersFor(),
      data: {
        handle: "spoof",
        name: "Direct Write",
        recipe: {
          schema: 1,
          name: "Direct Write",
          hue: 200,
          mood: "safe",
          appearance: "dark",
          seed: 1,
        },
      },
    });
    expect([401, 403]).toContain(anonThemeWrite.status());

    const anonLikeWrite = await request.post(`${SUPABASE_URL}/rest/v1/theme_likes`, {
      headers: headersFor(),
      data: { theme_id: "00000000-0000-0000-0000-000000000000" },
    });
    expect([401, 403]).toContain(anonLikeWrite.status());

    if (SUPABASE_ACCESS_TOKEN) {
      const authThemeWrite = await request.post(`${SUPABASE_URL}/rest/v1/themes`, {
        headers: headersFor(SUPABASE_ACCESS_TOKEN),
        data: {
          handle: "spoof",
          name: "Direct Auth Write",
          recipe: {
            schema: 1,
            name: "Direct Auth Write",
            hue: 200,
            mood: "safe",
            appearance: "dark",
            seed: 1,
          },
        },
      });
      expect([401, 403]).toContain(authThemeWrite.status());

      const authLikeWrite = await request.post(`${SUPABASE_URL}/rest/v1/theme_likes`, {
        headers: headersFor(SUPABASE_ACCESS_TOKEN),
        data: { theme_id: "00000000-0000-0000-0000-000000000000" },
      });
      expect([401, 403]).toContain(authLikeWrite.status());
    }
  });
});
