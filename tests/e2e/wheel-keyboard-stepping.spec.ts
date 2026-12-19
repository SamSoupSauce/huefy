import { expect, test, type Locator } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

const parseReadout = async (scope: Locator) => {
  const slider = scope.getByRole("slider", { name: "Color composer" });
  const valueText = (await slider.getAttribute("aria-valuetext")) ?? "";
  const match = valueText.match(/Hue (\d+), depth (\d+)/);
  if (!match) throw new Error(`Unexpected aria-valuetext: ${valueText}`);
  const hueText = await scope.locator("small:text-is('H') + em").textContent();
  const chromaText = await scope.locator("small:text-is('C') + em").textContent();
  const hex = await scope.locator("button[data-hex]").getAttribute("data-hex");
  return {
    ariaHue: Number(match[1]),
    depth: Number(match[2]),
    valuenow: Number(await slider.getAttribute("aria-valuenow")),
    displayHue: Number((hueText ?? "").replace("°", "")),
    chroma: Number(chromaText ?? "0"),
    hex: hex ?? "",
  };
};

const wrapHue = (hue: number) => ((hue % 360) + 360) % 360;

test.describe("Color wheel keyboard stepping", () => {
  test("Web Studio steps Keyword hue ±5° / Shift ±15°, radius up/down, and guards locked roles", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop keyboard wheel stepping");
    await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "en"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/studio");

    const scope = page.locator("body");
    const slider = scope.getByRole("slider", { name: "Color composer" });
    const stringChip = page
      .locator('[role="button"][aria-label^="String color #"]:visible')
      .first();
    const initialStringAria = await stringChip.getAttribute("aria-label");

    const start = await parseReadout(scope);
    expect(start.displayHue).toBe(183);
    expect(start.ariaHue).toBe(183);
    expect(start.valuenow).toBe(183);

    // ArrowRight +5° twice: 183 -> 188 -> 193 (never jumping backwards to 158 / 119).
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    const r1 = await parseReadout(scope);
    expect(r1.displayHue).toBe(188);
    expect(r1.ariaHue).toBe(188);
    expect(r1.valuenow).toBe(188);
    expect(r1.hex).not.toBe(start.hex);
    // Unselected roles stay untouched when stepping the active role on the wheel.
    expect(await stringChip.getAttribute("aria-label")).toBe(initialStringAria);

    await page.keyboard.press("ArrowRight");
    const r2 = await parseReadout(scope);
    expect(r2.displayHue).toBe(193);
    expect(r2.ariaHue).toBe(193);

    // ArrowLeft -5° twice: 193 -> 188 -> 183.
    await page.keyboard.press("ArrowLeft");
    expect((await parseReadout(scope)).displayHue).toBe(188);
    await page.keyboard.press("ArrowLeft");
    expect((await parseReadout(scope)).displayHue).toBe(183);

    // Shift+ArrowRight +15° -> 198, Shift+ArrowLeft -15° twice -> 183 -> 168.
    await page.keyboard.press("Shift+ArrowRight");
    expect((await parseReadout(scope)).displayHue).toBe(198);
    await page.keyboard.press("Shift+ArrowLeft");
    expect((await parseReadout(scope)).displayHue).toBe(183);
    await page.keyboard.press("Shift+ArrowLeft");
    const afterShiftLeft = await parseReadout(scope);
    expect(afterShiftLeft.displayHue).toBe(168);

    // ArrowUp increases chroma (decreases depth) monotonically without hue jump.
    await page.keyboard.press("ArrowUp");
    const up1 = await parseReadout(scope);
    expect(up1.displayHue).toBe(168);
    expect(up1.chroma).toBeGreaterThanOrEqual(afterShiftLeft.chroma);
    expect(up1.depth).toBeLessThan(afterShiftLeft.depth);

    await page.keyboard.press("ArrowUp");
    const up2 = await parseReadout(scope);
    expect(up2.displayHue).toBe(168);
    expect(up2.chroma).toBeGreaterThanOrEqual(up1.chroma);
    expect(up2.depth).toBeLessThan(up1.depth);

    // ArrowDown decreases chroma (increases depth) monotonically without hue jump.
    await page.keyboard.press("ArrowDown");
    const down1 = await parseReadout(scope);
    expect(down1.displayHue).toBe(168);
    expect(down1.depth).toBeGreaterThan(up2.depth);

    await page.keyboard.press("ArrowDown");
    const down2 = await parseReadout(scope);
    expect(down2.displayHue).toBe(168);
    expect(down2.depth).toBeGreaterThan(down1.depth);

    // Select String role and verify +5° stepping works on another active role too.
    await stringChip.click();
    const stringStart = await parseReadout(scope);
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    expect((await parseReadout(scope)).displayHue).toBe(wrapHue(stringStart.displayHue + 5));

    // Lock active role: all arrow keys keep the color unchanged and surface lock feedback.
    await scope.getByTestId("composer-active-lock").click();
    const locked = await parseReadout(scope);
    await slider.focus();
    for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Shift+ArrowRight"]) {
      await page.keyboard.press(key);
      const after = await parseReadout(scope);
      expect(after.hex).toBe(locked.hex);
      expect(after.displayHue).toBe(locked.displayHue);
      expect(after.depth).toBe(locked.depth);
    }
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "String is locked. Unlock it to adjust it with the wheel." })
        .first(),
    ).toBeAttached();

    // Pointer dragging the wheel while String is locked keeps String untouched while harmonizing other roles.
    const keywordChip = page
      .locator('[role="button"][aria-label^="Keyword color #"]:visible')
      .first();
    const keywordBeforeDrag = await keywordChip.getAttribute("aria-label");
    const box = await slider.boundingBox();
    if (!box) throw new Error("Missing HueOrb slider bounding box");
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.65, { steps: 6 });
    await page.mouse.up();
    expect((await parseReadout(scope)).hex).toBe(locked.hex);
    await expect.poll(() => keywordChip.getAttribute("aria-label")).not.toBe(keywordBeforeDrag);

    // Unlocking resumes normal +5° stepping.
    await scope.getByTestId("composer-active-lock").click();
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    expect((await parseReadout(scope)).displayHue).toBe(wrapHue(locked.displayHue + 5));
  });

  test("Extension Studio steps Keyword hue ±5° / Shift ±15°, radius up/down, and guards locked roles", async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "wide Extension Studio renderer");
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    await context.addInitScript(createMockVsCodeExtensionInitScript());
    try {
      const page = await context.newPage();
      await page.goto(baseURL ?? "http://127.0.0.1:4174");
      const studio = page.locator('[data-route="extension-studio"]');
      const slider = studio.getByRole("slider", { name: "Color composer" });
      await expect(slider).toBeVisible();

      const start = await parseReadout(studio);

      await slider.focus();
      await page.keyboard.press("ArrowRight");
      const r1 = await parseReadout(studio);
      expect(r1.displayHue).toBe(wrapHue(start.displayHue + 5));
      expect(r1.ariaHue).toBe(wrapHue(start.displayHue + 5));

      await page.keyboard.press("ArrowRight");
      expect((await parseReadout(studio)).displayHue).toBe(wrapHue(start.displayHue + 10));

      await page.keyboard.press("ArrowLeft");
      expect((await parseReadout(studio)).displayHue).toBe(wrapHue(start.displayHue + 5));

      await page.keyboard.press("Shift+ArrowRight");
      expect((await parseReadout(studio)).displayHue).toBe(wrapHue(start.displayHue + 20));

      await page.keyboard.press("Shift+ArrowLeft");
      const atPlus5 = await parseReadout(studio);
      expect(atPlus5.displayHue).toBe(wrapHue(start.displayHue + 5));

      // Radius up/down keeps hue stable and moves vividness/depth monotonically.
      await page.keyboard.press("ArrowDown");
      const down = await parseReadout(studio);
      expect(down.displayHue).toBe(atPlus5.displayHue);
      expect(down.depth).toBeGreaterThanOrEqual(atPlus5.depth);
      expect(down.chroma).toBeLessThanOrEqual(atPlus5.chroma);

      await page.keyboard.press("ArrowUp");
      const up = await parseReadout(studio);
      expect(up.displayHue).toBe(atPlus5.displayHue);
      expect(up.depth).toBeLessThanOrEqual(down.depth);

      // Locked role guard inside Extension Studio.
      await studio.getByTestId("composer-active-lock").click();
      const locked = await parseReadout(studio);
      await slider.focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowUp");
      const afterLocked = await parseReadout(studio);
      expect(afterLocked.hex).toBe(locked.hex);
      expect(afterLocked.displayHue).toBe(locked.displayHue);
      expect(afterLocked.depth).toBe(locked.depth);
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: /is locked\. Unlock it to adjust it with the wheel\./ })
          .first(),
      ).toBeAttached();
    } finally {
      await context.close();
    }
  });
});
