import { expect, test } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

type Write = {
  type: string;
  live?: boolean;
  draft?: { editingTheme?: { ui?: { selection?: string } } };
  payload?: { "workbench.colorCustomizations"?: Record<string, string> };
};

test("native Fine-tune rejects RGBA without applying its RGB prefix, then accepts a deliberate RGB edit", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(
    !["chromium-desktop", "webkit-mobile"].includes(testInfo.project.name),
    "native-style desktop renderer",
  );
  const context = await browser.newContext({
    viewport: { width: 920, height: 840 },
    colorScheme: "dark",
  });
  await context.addInitScript(createMockVsCodeExtensionInitScript());
  try {
    const page = await context.newPage();
    await page.goto(baseURL ?? "http://127.0.0.1:4174");
    const studio = page.locator('[data-route="extension-studio"]');
    const writes = () =>
      page.evaluate(() => {
        const mock = window as Window & { __huefyMockVsCodeMessages?: Write[] };
        return (
          mock.__huefyMockVsCodeMessages?.filter(
            ({ type }) =>
              type === "apply-theme" ||
              type === "save-studio-draft" ||
              type === "checkpoint-studio-draft",
          ) ?? []
        );
      });
    const live = studio.getByRole("button", { name: "Live", exact: true });
    await live.click();
    await expect(live).toHaveAttribute("aria-pressed", "true");
    await studio.getByRole("button", { name: "Fine-tune", exact: true }).click();
    const selection = studio.getByRole("textbox", { name: "Selection HEX value", exact: true });
    const original = await selection.inputValue();
    const previewSelection = () =>
      studio
        .locator("#huefy-extension-preview")
        .evaluate((el) =>
          el.style.getPropertyValue("--huefy-preview-selection").trim().toLowerCase(),
        );
    const previewBefore = await previewSelection();
    expect(previewBefore).toBe(original.toLowerCase());
    const before = (await writes()).length;
    const alpha = "#51649740";
    await selection.fill("");
    await selection.pressSequentially(alpha, { delay: 20 });
    await expect(selection).toHaveValue(alpha);
    // The six-digit prefix is not an edit while the user is still typing a value.
    expect(await writes()).toHaveLength(before);
    await selection.press("Enter");
    const alert = studio
      .getByRole("alert")
      .filter({ hasText: "Transparency is not editable here." });
    await expect(alert).toContainText("6-digit HEX");
    await expect(selection).toHaveAttribute("aria-invalid", "true");
    await expect(selection).toHaveAccessibleDescription(
      "Use a 6-digit HEX color (#RRGGBB). Transparency is not editable here.",
    );
    await expect(selection).toBeFocused();
    await expect(selection).toHaveValue(alpha);
    expect(await previewSelection()).toBe(previewBefore);
    await selection.press("Tab");
    await expect(selection).not.toBeFocused();
    expect(await writes()).toHaveLength(before);
    await selection.press("Escape");
    await expect(alert).toHaveCount(0);
    await expect(selection).toHaveValue(original);

    await selection.fill("");
    await selection.focus();
    await page.keyboard.insertText(alpha);
    await selection.press("Tab");
    await expect(alert).toBeVisible();
    await expect(selection).toHaveValue(alpha);
    expect(await previewSelection()).toBe(previewBefore);
    expect(await writes()).toHaveLength(before);

    await selection.fill("#536698");
    await selection.press("Tab");
    await expect(alert).toHaveCount(0);
    await expect
      .poll(async () =>
        (await writes())
          .slice(before)
          .some(
            ({ type, draft }) =>
              type === "save-studio-draft" && draft?.editingTheme?.ui?.selection === "#536698",
          ),
      )
      .toBe(true);
    await expect
      .poll(async () =>
        (await writes())
          .slice(before)
          .some(
            ({ type, live, payload }) =>
              type === "apply-theme" &&
              live &&
              payload?.["workbench.colorCustomizations"]?.["editor.selectionBackground"] ===
                "#536698",
          ),
      )
      .toBe(true);
    expect(
      (await writes())
        .slice(before)
        .every(
          ({ payload }) =>
            !Object.hasOwn(
              payload?.["workbench.colorCustomizations"] ?? {},
              "terminal.selectionBackground",
            ),
        ),
    ).toBe(true);
    await selection.fill("#485978");
    await selection.press("Enter");
    await expect
      .poll(async () =>
        (await writes())
          .slice(before)
          .some(
            ({ type, draft }) =>
              type === "save-studio-draft" && draft?.editingTheme?.ui?.selection === "#485978",
          ),
      )
      .toBe(true);
  } finally {
    await context.close();
  }
});
