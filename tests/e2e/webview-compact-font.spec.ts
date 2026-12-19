import { expect, test } from "@playwright/test";

test("installed font selection remains visible and keyboard-accessible in a 320px extension panel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.addInitScript(() => {
    window.acquireVsCodeApi = () => ({
      getState: () => ({}),
      setState: () => {},
      postMessage: (value: unknown) => {
        const msg = value as { type?: string; requestId?: string; fontFamily?: string };
        if (msg.type === "list-installed-fonts") {
          setTimeout(
            () =>
              window.dispatchEvent(
                new MessageEvent("message", {
                  data: {
                    type: "installed-fonts",
                    ok: true,
                    requestId: msg.requestId,
                    fonts: [{ family: "QA Mono" }],
                    activeFontFamily: "",
                    rawFontFamily: "",
                    hasExplicitSetting: false,
                  },
                }),
              ),
            0,
          );
        } else if (msg.type === "set-editor-font") {
          document.documentElement.dataset.requestedFont = msg.fontFamily;
        }
      },
    });
  });
  await page.goto("/");
  const trigger = page.getByTestId("ext-font-trigger");
  await expect(trigger).toBeVisible();
  // Traverse the rendered focus order instead of using locator.focus() or a mouse.
  for (
    let step = 0;
    step < 40 && !(await trigger.evaluate((el) => el === document.activeElement));
    step++
  ) {
    await page.keyboard.press("Tab");
  }
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox");
  const option = list.getByRole("option", { name: "QA Mono" });
  await expect(option).toBeVisible();
  const box = await list.boundingBox();
  if (!box) throw new Error("The installed-font list has no visible bounds");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  if (!(await option.evaluate((el) => el === document.activeElement))) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(option).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-requested-font", "QA Mono");
  await expect(trigger).toBeFocused();
});
