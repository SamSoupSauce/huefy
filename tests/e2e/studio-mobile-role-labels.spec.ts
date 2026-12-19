import { expect, test } from "@playwright/test";

for (const [locale, roleLabel] of [
  ["es", "Palabra clave"],
  ["pt-BR", "Palavra-chave"],
] as const) {
  test("the full active color role is readable at 320px in " + locale, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript((value) => localStorage.setItem("huefy:locale:v1", value), locale);
    await page.goto("/studio");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const label = page
      .locator('[class*="composer-meta-kicker"]')
      .filter({ hasText: roleLabel })
      .first();
    await expect(label).toBeInViewport();
    await page.evaluate(() => document.fonts.ready);
    const clipped = await label.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const box = el.getBoundingClientRect();
      const text = range.getBoundingClientRect();
      return (
        el.scrollWidth > el.clientWidth + 1 ||
        text.left < box.left - 1 ||
        text.right > box.right + 1
      );
    });
    expect(clipped, "selected role label is ellipsized while there is room beside the dial").toBe(
      false,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
  });
}
