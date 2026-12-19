import { expect, test } from "@playwright/test";

test.use({ locale: "en-US", viewport: { width: 1440, height: 1000 } });

test("switches Studio languages without sending JSON work to the editor worker", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/studio");
  const lines = page.locator(".monaco-editor .view-lines").first();
  await expect(lines).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Sources", exact: true }).first().click();
  const samples = page.getByRole("combobox", { name: "Code samples" });
  const tokenColors = () =>
    lines
      .locator('span[class*="mtk"]')
      .evaluateAll(
        (spans) =>
          new Set(
            spans.filter((el) => el.textContent?.trim()).map((el) => getComputedStyle(el).color),
          ).size,
      );

  for (const [language, marker] of [
    ["ts", "createHash"],
    ["css", ":root"],
    ["json", '"Huefy"'],
    ["js", "performance"],
  ]) {
    await samples.selectOption(language);
    await expect(lines).toContainText(marker);
    await expect.poll(tokenColors).toBeGreaterThan(2);
    if (language === "json") await page.waitForLoadState("networkidle");
  }
  // Switching away also disposes the JSON model and resets its worker schema.
  await expect(lines).toContainText("node:perf_hooks");
  expect(errors).toEqual([]);
});
