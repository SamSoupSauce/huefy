import { expect, test, type Page } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

type MockHostWindow = Window & {
  __heldRestore?: { requestId: string };
  __releaseInstalledLoad?: () => void;
  __huefyMockVsCodeMessages: Array<{ type: string }>;
};

const recipe = Buffer.from(
  JSON.stringify({
    schema: 1,
    name: "Earlier queued recipe",
    appearance: "dark",
    mood: "safe",
    hue: 250,
    seed: 42,
    overrides: { background: "#241536", keyword: "#de8aff" },
  }),
).toString("base64url");

async function hostMessageCount(page: Page, type: string) {
  return page.evaluate(
    (messageType) =>
      (window as MockHostWindow).__huefyMockVsCodeMessages.filter(
        (message) => message.type === messageType,
      ).length,
    type,
  );
}

async function releaseRestore(page: Page) {
  await page.evaluate(() => {
    const request = (window as MockHostWindow).__heldRestore;
    if (!request) throw new Error("Draft restore was not requested");
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: "studio-draft-state",
          requestId: request.requestId,
          ok: true,
          draft: null,
          hasAppliedState: false,
        },
      }),
    );
  });
}

test.use({
  locale: "en-US",
  isMobile: false,
  hasTouch: false,
  viewport: { width: 540, height: 768 },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript({
    content: [
      "(" + createMockVsCodeExtensionInitScript().toString() + ")();",
      // Keep the real fixture's handlers; control only when they run.
      "const acquireFixtureApi = window.acquireVsCodeApi;",
      "window.acquireVsCodeApi = () => {",
      "  const api = acquireFixtureApi();",
      "  return { ...api, postMessage: (message) => {",
      "    if (message.type === 'request-studio-draft') window.__heldRestore = message;",
      "    else if (message.type === 'load-installed-theme') {",
      "      window.__releaseInstalledLoad = () => api.postMessage(message);",
      "    } else api.postMessage(message);",
      "  } };",
      "};",
    ].join("\n"),
  });
  await page.goto("/");
  await expect(page.getByTestId("ext-source-trigger")).toBeVisible();
  await page.waitForFunction(() => Boolean((window as MockHostWindow).__heldRestore));
  await page.evaluate((encoded) => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "load-recipe", recipe: encoded },
      }),
    );
  }, recipe);
  await expect(page.getByText("Applying...", { exact: true })).toBeAttached();
  expect(await hostMessageCount(page, "apply-theme")).toBe(0);
});

test("choosing a sample while restoring cancels the older queued VS Code link", async ({
  page,
}) => {
  const trigger = page.getByTestId("ext-source-trigger");
  await trigger.click();
  const dialog = page.getByTestId("ext-theme-picker");
  await dialog.getByRole("tab", { name: /Base \/ Sample/ }).click();
  const search = dialog.getByRole("combobox");
  await search.fill("Nord");
  await expect(dialog.getByRole("option", { name: /Nord/ })).toBeVisible();
  await search.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(trigger).toContainText("Nord");
  expect(await hostMessageCount(page, "apply-theme")).toBe(0);

  await releaseRestore(page);
  await expect.poll(() => hostMessageCount(page, "save-studio-draft")).toBeGreaterThan(0);
  await expect(trigger).toContainText("Nord");
  expect(await hostMessageCount(page, "apply-theme")).toBe(0);
});

test("an accepted installed source request cancels the older link before its snapshot arrives", async ({
  page,
}) => {
  const trigger = page.getByTestId("ext-source-trigger");
  await trigger.click();
  const dialog = page.getByTestId("ext-theme-picker");
  const search = dialog.getByRole("combobox");
  await search.fill("Dracula");
  await expect(dialog.getByRole("option", { name: /Dracula Official/ })).toBeVisible();
  await search.press("Enter");
  await expect(dialog).toBeHidden();
  await page.waitForFunction(() => Boolean((window as MockHostWindow).__releaseInstalledLoad));

  await releaseRestore(page);
  expect(await hostMessageCount(page, "apply-theme")).toBe(0);
  await page.evaluate(() => {
    const release = (window as MockHostWindow).__releaseInstalledLoad;
    if (!release) throw new Error("Installed source load was not requested");
    release();
  });
  await expect(trigger).toContainText("Dracula Official");
  await expect.poll(() => hostMessageCount(page, "save-studio-draft")).toBeGreaterThan(0);
  expect(await hostMessageCount(page, "apply-theme")).toBe(0);
});

test("an uninterrupted queued VS Code link still applies after restore", async ({ page }) => {
  await releaseRestore(page);
  await expect.poll(() => hostMessageCount(page, "apply-theme")).toBe(1);
  await expect(page.getByText("Applied Earlier queued recipe", { exact: true })).toBeAttached();
});
