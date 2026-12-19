import { devices, test, expect, type Page } from "@playwright/test";
import { collectUnnamedA11yControls, runAxeAudit } from "../../scripts/qa/qa-helpers.mjs";

type ThemeState = {
  name: string;
  background: string;
  keyword: string;
  string: string;
};

type ActiveElementState = {
  tag: string;
  type: string | null;
  role: string | null;
  text: string;
  outlineStyle: string;
  outlineColor: string;
  boxShadow: string;
};

const collectUnnamedControls = async (page: Page) => {
  const audit = await collectUnnamedA11yControls(page);
  expect(audit.available, "accessibility tree is unavailable").toBe(true);
  expect(audit.inspectedCount, "no controls inspected").toBeGreaterThan(0);
  return audit.unnamed;
};

const getThemeState = async (page: Page): Promise<ThemeState | null> =>
  page.evaluate(() => {
    const raw = window.localStorage.getItem("huefy:theme:v1");
    if (raw === null) return null;
    const theme = JSON.parse(raw);
    return {
      name: theme.name,
      background: theme.ui.background,
      keyword: theme.tokens.keyword.color,
      string: theme.tokens.string.color,
    };
  });

const getActiveElementState = async (page: Page): Promise<ActiveElementState | null> =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) return null;
    const style = window.getComputedStyle(element);
    const labelText =
      "labels" in element && element.labels
        ? Array.from(element.labels as NodeListOf<HTMLLabelElement>)
            .map((label) => label.textContent?.replace(/\s+/g, " ").trim() ?? "")
            .join(" ")
            .trim()
        : "";
    const text =
      element.getAttribute("aria-label") ??
      element.getAttribute("aria-valuetext") ??
      (labelText.length > 0 ? labelText : null) ??
      element.getAttribute("name") ??
      element.textContent?.replace(/\s+/g, " ").trim() ??
      "";
    return {
      tag: element.tagName.toLowerCase(),
      type: element.getAttribute("type"),
      role: element.getAttribute("role"),
      text,
      outlineStyle: style.outlineStyle,
      outlineColor: style.outlineColor,
      boxShadow: style.boxShadow,
    };
  });

const collectTabFlow = async (page: Page, steps: number) => {
  const entries: { step: number; active: ActiveElementState | null }[] = [];
  for (let index = 0; index < steps; index += 1) {
    await page.keyboard.press("Tab");
    entries.push({ step: index + 1, active: await getActiveElementState(page) });
  }
  return entries;
};

test.describe("Browser surface accessibility", () => {
  test("audits named and unnamed controls, excluding hidden controls", async ({ page }) => {
    await page.setContent(`
      <button>Close</button>
      <section><input type="text" aria-label="Search"><button></button></section>
      <button hidden></button>
    `);
    const audit = await collectUnnamedA11yControls(page);
    expect(audit.inspectedCount).toBe(3);
    expect(audit.unnamed).toMatchObject([{ role: "button", name: "" }]);
  });

  test("keyboard tab flow shows focus visible and Feed passes axe-core & unnamed control audits", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator("article").first().waitFor({ timeout: 15_000 });

    const unnamedInitial = await collectUnnamedControls(page);
    const keyboardFlow = await collectTabFlow(page, 12);
    const axe = await runAxeAudit(page);

    const focusVisible = keyboardFlow.some(
      (entry) =>
        entry.active && (entry.active.outlineStyle !== "none" || entry.active.boxShadow !== "none"),
    );
    expect(focusVisible, "no focus-visible style within 12 tabs").toBe(true);
    expect(unnamedInitial, "initial surface has unnamed controls").toHaveLength(0);
    expect(axe.available, "axe-core should be available for a11y audit").toBe(true);
    expect(
      axe.blockingViolations,
      `axe blocking violations on Feed: ${JSON.stringify(axe.blockingViolations)}`,
    ).toHaveLength(0);
  });

  test("Fine-tune Background hex input commits to theme and passes a11y audits", async ({
    page,
  }) => {
    // Fine-tune belongs to the full-width composer. Exercise it on both engines.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.locator(".monaco-editor .view-lines").waitFor({ timeout: 20_000 });

    await page
      .getByRole("button", { name: /^Fine-tune$/ })
      .first()
      .click();

    const backgroundInput = page.getByRole("textbox", { name: "Background HEX value" }).first();
    await backgroundInput.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("#16202a");
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await getThemeState(page))?.background, {
        message: "Background hex did not commit",
      })
      .toBe("#16202a");

    const unnamedFineTune = await collectUnnamedControls(page);
    expect(unnamedFineTune, "Fine-tune has unnamed controls").toHaveLength(0);

    const axe = await runAxeAudit(page);
    expect(axe.available).toBe(true);
    expect(
      axe.blockingViolations,
      `axe blocking violations on Studio Fine-tune: ${JSON.stringify(axe.blockingViolations)}`,
    ).toHaveLength(0);
  });
});

test.describe("touch Studio", () => {
  test.use({
    locale: "en-US",
    viewport: { width: 390, height: 844 },
    userAgent: devices["iPhone 14"].userAgent,
    isMobile: true,
    hasTouch: true,
  });

  test("the mobile keyboard shortcut is labelled and forwards focus to the editor", async ({
    page,
  }) => {
    await page.goto("/studio");
    const editor = page.getByRole("textbox", { name: "Builder preview", exact: true });
    await expect(editor).toBeVisible();
    // Monaco adds this shortcut only on iOS with positive maxTouchPoints.
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
      const keyboard = page.locator("textarea.iPadShowKeyboard");
      await expect(keyboard).toBeVisible();
      await expect(keyboard).toHaveAccessibleName("Edit · Builder preview");
      await keyboard.focus();
      await expect(editor).toBeFocused();
    }
    expect(await collectUnnamedControls(page)).toEqual([]);
  });
});
