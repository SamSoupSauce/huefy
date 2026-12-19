import { expect, test, type Page } from "@playwright/test";

const theme = {
  id: "5ef3ab20-041e-4b2f-9c5a-123456789101",
  handle: "qa-theme-author",
  name: "QA Fjord",
  recipe: { schema: 1, name: "QA Fjord", hue: 222, mood: "safe", appearance: "dark", seed: 47 },
  parent_id: null,
  install_count: 3,
  like_count: 11,
  created_at: "2026-11-01T00:00:00.000Z",
  rank_score: 1,
  total_count: 1,
};

// Every RPC is fulfilled by the browser fixture; nothing reaches the backend.
async function openFixtureFeed(page: Page) {
  await page.route("**/api/like", async (route) => {
    const request = route.request();
    const payload = request.method() === "POST" ? request.postDataJSON() : {};
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      json: { liked: Boolean(payload?.liked), likeCount: payload?.liked ? 12 : 11 },
    });
  });
  await page.route("**/rest/v1/rpc/**", async (route) => {
    const request = route.request();
    const search = request.method() === "POST" ? request.postDataJSON()?.search_query : undefined;
    const isFeed = request.url().endsWith("/feed_ranked");
    await route.fulfill({
      status: isFeed && search === "Server fail" ? 503 : 200,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "POST, OPTIONS",
      },
      json: isFeed && search !== "Empty" && search !== "Server fail" ? [theme] : [],
    });
  });
  await page.goto("/themes");
  await expect(page.getByRole("button", { name: "Preview: QA Fjord" })).toBeVisible();
}

test.describe("live feed with fully mocked RPCs", { tag: "@feed-fixture" }, () => {
  test.use({ locale: "en-US" });

  test("a 503 after confirmed empty results does not claim the new search has no matches", async ({
    page,
  }) => {
    await openFixtureFeed(page);
    const search = page.getByPlaceholder("Search themes or @handle");
    await search.fill("Empty");
    await search.press("Enter");
    await expect(page.getByText("No results for “Empty”", { exact: true })).toBeVisible();
    await search.fill("Server fail");
    await search.press("Enter");
    await expect(
      page.getByRole("alert").getByText("Could not refresh themes", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("No results for “Server fail”", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("feed-count-pill")).toHaveCount(0);
  });

  test("a failed next page can retry the same cursor without dropping or duplicating cards", async ({
    page,
  }) => {
    const rows = Array.from({ length: 25 }, (_, index) => ({
      ...theme,
      id: `5ef3ab20-041e-4b2f-9c5a-${String(index + 1).padStart(12, "0")}`,
      name: `Page row ${index + 1}`,
      total_count: 25,
    }));
    let fail = true;
    const cursors = new Set<string>();
    await page.route("**/rest/v1/rpc/**", async (route) => {
      const request = route.request();
      const cursor = request.method() === "POST" ? request.postDataJSON()?.cursor_id : null;
      if (cursor) cursors.add(cursor);
      await route.fulfill({
        status: cursor && fail ? 503 : 200,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "POST, OPTIONS",
        },
        json: !request.url().endsWith("/feed_ranked")
          ? []
          : !cursor
            ? rows
            : fail
              ? []
              : rows.slice(-2),
      });
    });
    await page.goto("/themes");
    const cards = page.locator("article");
    await expect(cards).toHaveCount(24);
    const more = page.getByTestId("feed-load-more");
    await more.scrollIntoViewIfNeeded();
    await expect(more).toHaveText("Retry");
    await expect(cards).toHaveCount(24);
    fail = false;
    await more.click();
    await expect(cards).toHaveCount(25);
    await expect(more).toHaveCount(0);
    expect([...cursors]).toEqual([rows[23].id]);
  });

  test("keyboard Like keeps focus and Escape returns focus to the card", async ({ page }) => {
    await openFixtureFeed(page);
    const opener = page.getByRole("button", { name: "Preview: QA Fjord" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const like = dialog.getByRole("button", { name: /like/i });
    for (let i = 0; i < 8 && !(await like.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press("Tab");
    }
    await expect(like).toBeFocused();
    await expect(like).toHaveAttribute("aria-pressed", "false");
    const [response] = await Promise.all([
      page.waitForResponse("**/api/like"),
      page.keyboard.press("Space"),
    ]);
    expect(response.request().postDataJSON()).toEqual({ themeId: theme.id, liked: true });
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect(like).toContainText("12");
    await expect(like).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
});
