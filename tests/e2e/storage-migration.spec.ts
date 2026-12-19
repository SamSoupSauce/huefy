import { expect, test, type Page } from "@playwright/test";

async function seedBlockedPreview(page: Page) {
  const preview = JSON.stringify({
    presetId: "ts",
    fileName: "demo.ts",
    text: "// local edit",
    activeTokenKey: "keyword",
    previousVersionNote: "keep this",
  });
  await page.addInitScript((raw) => {
    if (!localStorage.getItem("huefy:preview:v1")) localStorage.setItem("huefy:preview:v1", raw);
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "huefy:migration-backup:v1" && !sessionStorage.getItem("spaceFree")) {
        throw new DOMException("Not enough storage", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    };
  }, preview);
  return preview;
}

test("opening Feed and Studio cannot overwrite an unbacked preview, and Retry recovers it", async ({
  page,
}) => {
  const preview = await seedBlockedPreview(page);

  await page.goto("/themes");
  await expect(page.locator("article").first()).toBeVisible();
  const readPreview = () => page.evaluate(() => localStorage.getItem("huefy:preview:v1"));
  expect(await readPreview()).toBe(preview);

  await page.goto("/studio");
  const banner = page.getByRole("alert").filter({ hasText: "Draft not saved" });
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "Retry" }).click();
  await expect(banner).toBeVisible();
  expect(await readPreview()).toBe(preview);

  await page.evaluate(() => sessionStorage.setItem("spaceFree", "1"));
  await banner.getByRole("button", { name: "Retry" }).click();
  await expect(banner).toHaveCount(0);
  const backup = await page.evaluate(() => localStorage.getItem("huefy:migration-backup:v1"));
  expect(JSON.parse(backup!).entries["huefy:preview:v1"]).toBe(preview);
  expect(JSON.parse((await readPreview())!)).toMatchObject({
    fileName: "demo.ts",
    text: "// local edit",
  });
  await page.reload();
  await expect(page.locator('[data-preview-engine="monaco"]:visible').first()).toBeVisible();
  await expect(banner).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("huefy:migration-backup:v1"))).toBe(backup);
});

test("a pending Studio retry cannot replace a newer preview from a sibling tab", async ({
  page,
  context,
}) => {
  await seedBlockedPreview(page);
  await page.goto("/studio");
  const banner = page.getByRole("alert").filter({ hasText: "Draft not saved" });
  await expect(banner).toBeVisible();

  const sibling = await context.newPage();
  await sibling.goto("/themes");
  await expect(sibling.locator("article").first()).toBeVisible();
  const updated = await sibling.evaluate(() => {
    const current = JSON.parse(localStorage.getItem("huefy:preview:v1")!);
    const value = JSON.stringify({ ...current, text: "// newer edit in another tab" });
    localStorage.setItem("huefy:preview:v1", value);
    return value;
  });
  await page.evaluate(() => sessionStorage.setItem("spaceFree", "1"));
  await banner.getByRole("button", { name: "Retry" }).click();
  await expect(banner).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("huefy:preview:v1"))).toBe(updated);
  await page.reload();
  await expect(page.locator('[data-preview-engine="monaco"]:visible').first()).toBeVisible();
  await expect(banner).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("huefy:preview:v1"))).toBe(updated);
  await sibling.close();
});
