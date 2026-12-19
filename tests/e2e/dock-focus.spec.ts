import { expect, test } from "@playwright/test";

test("keyboard opening Sources moves to its content and Escape returns to the actual opener", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  const top = page.getByRole("button", { name: "Choose base or sample theme", exact: true });
  for (let i = 0; i < 10; i++) {
    if (await top.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(top).toBeFocused();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("region", { name: "Sources", exact: true });
  const firstFilter = sheet.getByRole("button", { name: "All", exact: true });
  await expect(firstFilter).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("button", { name: "Dark", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(top).toBeFocused();

  const bottom = page.getByRole("button", { name: "Sources", exact: true });
  await bottom.focus();
  await page.keyboard.press("Enter");
  await expect(firstFilter).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(bottom).toBeFocused();
});

test("keyboard opening and closing the localized Export sheet preserves focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1080, height: 820 });
  await page.addInitScript(() => localStorage.setItem("huefy:locale:v1", "ko"));
  await page.goto("/studio");
  const trigger = page.getByRole("button", { name: "내보내기", exact: true }).first();
  await trigger.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("region", { name: "내보내기", exact: true });
  await expect(
    sheet.getByRole("button", { name: /VS Code theme\.json 다운로드/ }).first(),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("Builder leaves an in-progress input composition alone when Escape is pressed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1080, height: 820 });
  await page.goto("/studio");
  const trigger = page.getByRole("button", { name: "Fine-tune", exact: true }).first();
  await trigger.press("Enter");
  const sheet = page.getByRole("region", { name: "Fine-tune", exact: true });
  const background = sheet.getByRole("textbox", { name: "Background HEX value", exact: true });
  await background.focus();
  await background.dispatchEvent("keydown", {
    key: "Escape",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  });
  await expect(sheet).toBeVisible();
  await expect(background).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("Builder applies the counterpart it actually previews", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  const editor = page
    .locator(".monaco-editor .monaco-editor-background:not(.textAreaCover):visible")
    .first();
  const editorBackground = () => editor.evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(editor).toBeVisible();
  const original = await editorBackground();
  await page.getByRole("button", { name: "Tools", exact: true }).first().click();
  const generate = page
    .getByRole("region", { name: "Tools", exact: true })
    .getByRole("button", { name: /^Generate (Light|Dark) pair$/ });
  const swatch = generate.locator("..").locator(":scope > span[aria-hidden='true']");
  const paired = await swatch.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(paired).not.toBe(original);
  await generate.click();
  await expect.poll(editorBackground).toBe(paired);
});

test("Builder Tools restores keyboard focus and keeps its controls live across reopen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1080, height: 820 });
  await page.goto("/studio");
  const trigger = page.getByRole("button", { name: "Tools", exact: true });
  const tools = page.getByRole("region", { name: "Tools", exact: true });
  await expect(tools).toHaveCount(0);
  await trigger.press("Enter");
  const aa = tools.getByRole("button", { name: "AA 4.5", exact: true });
  const aaa = tools.getByRole("button", { name: "AAA 7.0", exact: true });
  const protan = tools.getByRole("button", { name: "Protan", exact: true });
  const counterpart = tools.getByRole("button", { name: /^Generate (Light|Dark) pair$/ });
  await expect(aa).toBeFocused();
  await expect(aa).toHaveAttribute("aria-pressed", "true");
  await expect(counterpart).toBeVisible();
  await aaa.press("Space");
  await expect(aaa).toHaveAttribute("aria-pressed", "true");
  await protan.press("Space");
  await expect(protan).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(tools).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(aa).toBeFocused();
  await expect(aaa).toHaveAttribute("aria-pressed", "true");
  await expect(protan).toHaveAttribute("aria-pressed", "true");
  await expect(counterpart).toBeVisible();
});
