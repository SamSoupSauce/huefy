import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const overrides = {
  background: "#121418",
  foreground: "#dde1e7",
  selection: "#262a31",
  activeLine: "#181b20",
  keyword: "#81c1e6",
  function: "#86d2c5",
  string: "#e0b3dc",
  number: "#a5c2f5",
  comment: "#8b979f",
  type: "#9d3e9f",
  variable: "#d3e0e8",
  operator: "#98afbc",
  property: "#b0ceee",
  error: "#fe7780",
};

const recipe = {
  schema: 1,
  name: "Remix regression fixture",
  hue: 235,
  appearance: "dark",
  mood: "safe",
  seed: 2562042279,
  overrides,
};

async function assertReplay(page: Page, expected: typeof recipe) {
  // Both actions live in the desktop toolbar. Mobile sharing is exercised below.
  await page.setViewportSize({ width: 1440, height: 900 });
  const applyLink = page.getByRole("link", { name: "Apply in VS Code" });
  await expect
    .poll(async () => {
      const href = await applyLink.getAttribute("href");
      if (!href) return null;
      const raw = new URL(href).searchParams.get("r");
      return raw ? JSON.parse(Buffer.from(raw, "base64").toString("utf8")) : null;
    })
    .toMatchObject({ seed: expected.seed, overrides: expected.overrides });

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Download VS Code theme\.json/ }).click(),
  ]);
  const downloadPath = await download.path();
  if (!downloadPath) throw new Error("VS Code theme download did not produce a file");
  const theme = JSON.parse(await readFile(downloadPath, "utf8"));
  expect(theme.colors["editor.background"].toLowerCase()).toBe(expected.overrides.background);
  const keyword = theme.tokenColors.find((rule: { scope?: string[] }) =>
    rule.scope?.includes("keyword"),
  );
  expect(keyword?.settings.foreground.toLowerCase()).toBe(expected.overrides.keyword);
}

test("Studio uses shared recipe colors for both Apply and the downloaded theme", async ({
  page,
}) => {
  const query = encodeURIComponent(Buffer.from(JSON.stringify(recipe)).toString("base64"));
  await page.goto(`/studio?recipe=${query}`);
  await assertReplay(page, recipe);
});

test("Feed card Remix preserves the encoded palette in Studio and export", async ({ page }) => {
  test.skip(Boolean(process.env.HUEFY_FEED_LIVE), "Fixture uses the bundled local catalog");
  await page.route("**/rest/v1/rpc/feed_ranked", async (route) => {
    await route.fulfill({
      status: 503,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "POST, OPTIONS",
      },
      json: [],
    });
  });
  await page.goto("/themes");
  const remix = page.getByRole("link", { name: "Open in Studio: Slate Studio" });
  const href = await remix.getAttribute("href");
  if (!href) throw new Error("Slate Studio catalog Remix link has no href");
  const raw = new URL(href, page.url()).searchParams.get("recipe");
  if (!raw) throw new Error("Slate Studio catalog Remix link has no recipe");
  const expected = JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
  expect(expected.overrides.keyword).toBe("#81c1e6");
  await remix.focus();
  await page.keyboard.press("Enter");
  await assertReplay(page, expected);
});

async function currentPalette(page: Page) {
  const href = await page
    .getByRole("link", { name: "Apply in VS Code", includeHidden: true })
    .first()
    .getAttribute("href");
  const raw = href && new URL(href).searchParams.get("r");
  if (!raw) throw new Error("Expected a serialized Apply recipe");
  return JSON.parse(Buffer.from(raw, "base64").toString("utf8")).overrides as typeof overrides;
}

function recipePath(colors: Partial<typeof overrides> = overrides) {
  const raw = Buffer.from(JSON.stringify({ ...recipe, overrides: colors })).toString("base64");
  return `/studio?recipe=${encodeURIComponent(raw)}`;
}

async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        write: async () => {},
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    });
  });
}

async function copiedLink(page: Page) {
  await expect(page.locator("html")).toHaveAttribute("data-copied", /recipe=/);
  const copied = await page.locator("html").getAttribute("data-copied");
  if (!copied) throw new Error("No recipe was copied");
  return new URL(copied);
}

test("full palette remixes stay editable, keeping only intentional locks across share and reload", async ({
  page,
}) => {
  await stubClipboard(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  const orb = page.getByRole("slider", { name: "Color composer" }).first();
  const keyword = page.getByRole("button", { name: /^Keyword color / }).first();
  const stringChip = page.getByRole("button", { name: /^String color / }).first();
  await keyword.click({ modifiers: ["Alt"] });
  // Stepping the wheel while the active role is locked keeps it untouched.
  await orb.press("ArrowRight");
  expect(await currentPalette(page)).toEqual(overrides);
  // Selecting an unlocked role lets keyboard wheel steps edit it while Keyword stays locked.
  await stringChip.click();
  await orb.press("ArrowRight");
  await expect.poll(async () => (await currentPalette(page)).string).not.toBe(overrides.string);
  const edited = await currentPalette(page);
  expect(edited.keyword).toBe(overrides.keyword);
  await page.reload();
  await expect.poll(() => currentPalette(page)).toEqual(edited);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Copy link" }).click();
  const link = await copiedLink(page);
  expect(link.searchParams.get("locks")).toBe("keyword");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(link.href);
  await expect.poll(() => currentPalette(page)).toEqual(edited);
  await expect(keyword).toHaveAttribute("data-locked", "true");
  // Whole-palette regeneration still updates unlocked roles while keeping Keyword locked.
  await page.getByRole("button", { name: "Generate new candidate palettes" }).first().click();
  await expect.poll(async () => (await currentPalette(page)).string).not.toBe(edited.string);
  expect((await currentPalette(page)).keyword).toBe(overrides.keyword);
});

test("a sparse legacy override remains locked while other roles regenerate", async ({ page }) => {
  await page.goto(recipePath({ keyword: "#123456" }));
  await expect.poll(async () => (await currentPalette(page)).keyword).toBe("#123456");
  const before = await currentPalette(page);
  // Keyboard wheel stepping on locked Keyword leaves it locked.
  await page.getByRole("slider", { name: "Color composer" }).first().press("ArrowRight");
  expect((await currentPalette(page)).keyword).toBe("#123456");
  // Regenerating the palette updates unlocked roles while preserving the legacy lock.
  await page.getByRole("button", { name: "Generate new candidate palettes" }).first().click();
  await expect.poll(async () => (await currentPalette(page)).string).not.toBe(before.string);
  expect((await currentPalette(page)).keyword).toBe("#123456");
});

test("mobile Copy link shares the current edit instead of the original Remix URL", async ({
  page,
}) => {
  await stubClipboard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  await page.getByRole("button", { name: "Flip pair" }).click();
  await expect
    .poll(async () => (await currentPalette(page)).background)
    .not.toBe(overrides.background);
  const edited = await currentPalette(page);
  await page.getByRole("button", { name: "Copy link" }).click();
  const link = await copiedLink(page);
  await expect(page.getByRole("button", { name: "Recipe link copied" })).toBeVisible();
  await expect(page.getByText("Recipe link copied", { exact: true })).toHaveCount(1);
  await page.goto(link.href);
  await expect.poll(() => currentPalette(page)).toEqual(edited);
});

test("mobile clipboard denial shows one failure, then permits a fresh attempt", async ({
  page,
}) => {
  await stubClipboard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(recipePath());
  await expect.poll(() => currentPalette(page)).toEqual(overrides);
  await page.evaluate(() => {
    const write = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async () => {
      navigator.clipboard.writeText = write;
      throw new Error("Clipboard not available");
    };
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
  });
  await page.getByRole("button", { name: "Copy link" }).click();
  const failed = page.getByRole("button", { name: "Copy failed" });
  await expect(failed).toBeVisible();
  await expect(page.getByText("Copy failed", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Recipe link copied", { exact: true })).toHaveCount(0);
  await failed.click();
  await expect(page.getByRole("button", { name: "Recipe link copied" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
});

test("the first interactive Remix frame copies the incoming palette, not the prior draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubClipboard(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "huefy:theme:v1",
      JSON.stringify({
        name: "Earlier local palette",
        tokens: { keyword: { color: "#fe0041" } },
      }),
    );
    const firstFrame = () => {
      const action = [...document.querySelectorAll("button")].find(
        (button) =>
          button.textContent?.trim() === "Copy link" &&
          !button.disabled &&
          button.getBoundingClientRect().height > 0,
      );
      if (!action) {
        requestAnimationFrame(firstFrame);
        return;
      }
      action.click();
    };
    requestAnimationFrame(firstFrame);
  });
  await page.goto(recipePath() + "&locks=keyword#preview");
  const link = await copiedLink(page);
  const raw = link.searchParams.get("recipe");
  expect(raw).toBeTruthy();
  expect(JSON.parse(Buffer.from(raw!, "base64").toString("utf8")).overrides).toEqual(overrides);
  expect(link.searchParams.get("locks")).toBe("keyword");
  await expect(page).toHaveURL(/&locks=keyword#preview$/);
});
