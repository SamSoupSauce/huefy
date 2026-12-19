import { expect, test } from "@playwright/test";

const VIOLET_RIVER_THEME = {
  id: "5ef3ab20-041e-4b2f-9c5a-123456789201",
  handle: "violet.river",
  name: "Violet Dusk",
  recipe: {
    schema: 1,
    name: "Violet Dusk",
    hue: 274,
    mood: "safe",
    appearance: "dark",
    seed: 109,
  },
  parent_id: null,
  install_count: 2,
  like_count: 7,
  created_at: "2026-12-19T00:00:00.000Z",
  rank_score: 1,
  total_count: 1,
};

const OTHER_LIVE_THEME = {
  id: "5ef3ab20-041e-4b2f-9c5a-123456789202",
  handle: "harbor.pine",
  name: "Midnight Pine",
  recipe: {
    schema: 1,
    name: "Midnight Pine",
    hue: 160,
    mood: "safe",
    appearance: "dark",
    seed: 211,
  },
  parent_id: null,
  install_count: 4,
  like_count: 9,
  created_at: "2026-12-18T00:00:00.000Z",
  rank_score: 2,
  total_count: 1,
};

test.describe("local catalog @handle search", () => {
  test.use({ locale: "en-US" });

  test("searching @handle keeps @ in input, matches bare handle count, preserves title search, and does not unfilter bare @", async ({
    page,
  }) => {
    await page.route("**/rest/v1/rpc/feed_ranked", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "forced local catalog" }),
      }),
    );

    await page.goto("/themes", { waitUntil: "networkidle" });
    await page.locator("article").first().waitFor({ timeout: 15_000 });

    const search = page.getByPlaceholder("Search themes or @handle");

    // Bare handle baseline
    await search.fill("huefy");
    const titles = page.getByRole("article").getByRole("heading");
    await expect(titles.first()).toBeVisible();
    const bareTitles = await titles.allTextContents();

    // @handle search must keep @ in the input and return identical cards
    await search.fill("@huefy");
    await expect(search).toHaveValue("@huefy");
    await expect(titles).toHaveText(bareTitles);
    await expect(page.getByRole("button", { name: "Preview: Slate Studio" })).toBeVisible();

    // Ordinary title search still works
    await search.fill("Slate Studio");
    await expect(search).toHaveValue("Slate Studio");
    await expect(titles).toHaveText(["Slate Studio"]);

    // Bare "@" must NOT collapse into an unfiltered catalog
    await search.fill("@");
    await expect(search).toHaveValue("@");
    await expect(page.locator("article")).toHaveCount(0);
    await expect(page.getByText("No results for “@”", { exact: true })).toBeVisible();

    // Missing @handle keeps the leading "@" in the empty-state heading
    await search.fill("@nobody.here");
    await expect(search).toHaveValue("@nobody.here");
    await expect(page.locator("article")).toHaveCount(0);
    await expect(page.getByText("No results for “@nobody.here”", { exact: true })).toBeVisible();
  });
});

test.describe(
  "live feed @handle search with mocked feed_ranked RPC",
  { tag: "@feed-fixture" },
  () => {
    test.use({ locale: "en-US" });

    test("searching @violet.river keeps @ in input, sends bare handle to feed_ranked, and renders 1 card", async ({
      page,
    }) => {
      const rows = [VIOLET_RIVER_THEME, OTHER_LIVE_THEME];
      const sentQueries: Array<string | null> = [];

      await page.route("**/rest/v1/rpc/**", async (route) => {
        const request = route.request();
        const body = request.method() === "POST" ? request.postDataJSON() : {};
        const isFeed = request.url().endsWith("/feed_ranked");
        const rawSearch: string | null = body?.search_query ?? null;
        if (isFeed) sentQueries.push(rawSearch);

        // Mirror real Postgres feed_ranked matching: bare handle/name ilike '%search_query%'
        const needle = typeof rawSearch === "string" ? rawSearch.trim().toLowerCase() : "";
        const matched = !isFeed
          ? []
          : needle
            ? rows.filter(
                (row) =>
                  row.name.toLowerCase().includes(needle) ||
                  row.handle.toLowerCase().includes(needle),
              )
            : rows;

        await route.fulfill({
          status: 200,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-headers": "*",
            "access-control-allow-methods": "POST, OPTIONS",
          },
          json: matched.map((row) => ({ ...row, total_count: matched.length })),
        });
      });

      await page.goto("/themes");
      await expect(page.getByRole("button", { name: "Preview: Violet Dusk" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Preview: Midnight Pine" })).toBeVisible();

      const search = page.getByPlaceholder("Search themes or @handle");

      // Search by @violet.river -> input keeps "@violet.river", RPC receives "violet.river", 1 card renders
      await search.fill("@violet.river");
      await search.press("Enter");
      await expect(search).toHaveValue("@violet.river");
      await expect(page.locator("article")).toHaveCount(1);
      await expect(page.getByRole("button", { name: "Preview: Violet Dusk" })).toBeVisible();
      expect(sentQueries[sentQueries.length - 1]).toBe("violet.river");

      // Ordinary title search still works unchanged
      await search.fill("Midnight Pine");
      await search.press("Enter");
      await expect(search).toHaveValue("Midnight Pine");
      await expect(page.locator("article")).toHaveCount(1);
      await expect(page.getByRole("button", { name: "Preview: Midnight Pine" })).toBeVisible();
      expect(sentQueries[sentQueries.length - 1]).toBe("Midnight Pine");

      // Bare "@" sends "@" (not null) and returns 0 results
      await search.fill("@");
      await search.press("Enter");
      await expect(search).toHaveValue("@");
      await expect(page.locator("article")).toHaveCount(0);
      await expect(page.getByText("No results for “@”", { exact: true })).toBeVisible();
      expect(sentQueries[sentQueries.length - 1]).toBe("@");

      // Missing @handle sends normalized handle while keeping "@" in no-results message
      await search.fill("@nobody.here");
      await search.press("Enter");
      await expect(search).toHaveValue("@nobody.here");
      await expect(page.locator("article")).toHaveCount(0);
      await expect(page.getByText("No results for “@nobody.here”", { exact: true })).toBeVisible();
      expect(sentQueries[sentQueries.length - 1]).toBe("nobody.here");
    });
  },
);
