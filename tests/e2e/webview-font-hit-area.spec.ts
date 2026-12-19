import { expect, test } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

test.use({ locale: "en-US", isMobile: false, hasTouch: false });

test("the font action keeps a usable hit area as preview metadata returns", async ({ page }) => {
  await page.addInitScript(createMockVsCodeExtensionInitScript());
  await page.setViewportSize({ width: 481, height: 769 });
  await page.goto("/");
  const font = page.getByTestId("ext-font-trigger");
  await expect(font).toBeVisible();
  for (const width of [521, 541, 640, 641]) {
    await page.setViewportSize({ width, height: 769 });
    // Do not wait out a transient collapsed target: it should be usable during pane resize.
    const hit = await font.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return {
        width: box.width,
        height: box.height,
        left: box.left,
        right: box.right,
        centerHits: node.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        ),
      };
    });
    expect(hit.width, "font width at " + width).toBeGreaterThanOrEqual(24);
    expect(hit.height).toBeGreaterThanOrEqual(24);
    expect(hit.left).toBeGreaterThanOrEqual(0);
    expect(hit.right).toBeLessThanOrEqual(width);
    expect(hit.centerHits).toBe(true);
    await expect(
      page.locator("#huefy-extension-preview").getByText("UTF-8", { exact: true }),
    ).toBeVisible();
  }
});
