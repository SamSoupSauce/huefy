import { expect, test, type Page } from "@playwright/test";

type Wire = {
  type: string;
  requestId?: string;
  draft?: object;
  payload?: Record<string, Record<string, string>>;
};
type Harness = Window & {
  __testWire: Wire[];
  __reply: (requestType: string, message: Record<string, unknown>) => void;
  acquireVsCodeApi: () => object;
};
async function startHost(page: Page, reopenable = false) {
  await page.clock.install({ time: new Date("2026-12-14T13:13:00Z") });
  await page.addInitScript((reopenable) => {
    const host = window as Harness;
    const cacheKey = "huefy.test.webview.cache";
    let cache: Record<string, unknown> = reopenable
      ? JSON.parse(localStorage.getItem(cacheKey) ?? "{}")
      : {};
    host.__testWire = [];
    host.__reply = (requestType, message) => {
      const request = host.__testWire.filter((w) => w.type === requestType).at(-1);
      if (!request?.requestId) throw new Error("missing " + requestType);
      window.dispatchEvent(
        new MessageEvent("message", { data: { ...message, requestId: request.requestId } }),
      );
    };
    host.acquireVsCodeApi = () => ({
      getState: () => cache,
      setState: (next: Record<string, unknown>) => {
        cache = next;
        if (reopenable) localStorage.setItem(cacheKey, JSON.stringify(cache));
        return cache;
      },
      postMessage: (request: Wire) => {
        host.__testWire.push(request);
      },
    });
  }, reopenable);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
}

const view = (page: Page) => page.locator('[data-route="extension-studio"]');
const row = (page: Page, label: string) =>
  view(page).getByText(label, { exact: true }).locator("..");
const request = (page: Page, type: string) =>
  page.evaluate((type) => (window as Harness).__testWire.filter((w) => w.type === type), type);
const respond = (page: Page, type: string, data: Record<string, unknown>) =>
  page.evaluate(([requestType, message]) => (window as Harness).__reply(requestType, message), [
    type,
    data,
  ] as const);

const restore = (page: Page, hasAppliedState = false) =>
  respond(page, "request-studio-draft", {
    type: "studio-draft-state",
    ok: true,
    draft: null,
    hasAppliedState,
  });
const ackApply = (page: Page) =>
  respond(page, "apply-theme", {
    type: "apply-result",
    ok: true,
    appliedAt: Date.UTC(2026, 11, 14, 13, 13, 9),
  });
const checkApplied = (page: Page) =>
  expect(
    row(page, "APPLIED"),
    "host positively acknowledged the explicit Apply within its own deadline",
  ).toHaveText(/APPLIED\s*\d{1,2}:\d{2}/i, { timeout: 1500 });

const editBackground = async (page: Page) => {
  await view(page).getByRole("button", { name: "Fine-tune", exact: true }).click();
  const background = view(page).getByRole("textbox", { name: "Background HEX value", exact: true });
  await background.fill("#234768");
  await background.press("Enter");
  await page.keyboard.press("Escape");
};

const apply = async (page: Page) => {
  await view(page).getByRole("button", { name: "Apply", exact: true }).click();
  await expect(view(page).getByRole("button", { name: "Applying...", exact: true })).toBeDisabled();
  expect(await request(page, "apply-theme")).toMatchObject([
    {
      payload: { "workbench.colorCustomizations": { "editor.background": "#234768" } },
    },
  ]);
};

for (const timing of [
  "restore timeout",
  "save timeout",
  "save timeout after apply acknowledgement",
] as const) {
  test(`${timing} keeps the independent manual Apply confirmation`, async ({ page }) => {
    await startHost(page);
    await expect.poll(async () => (await request(page, "request-studio-draft")).length).toBe(1);
    if (timing !== "restore timeout") await restore(page);
    await editBackground(page);
    await expect(row(page, "DRAFT")).toContainText(
      timing.startsWith("restore") ? "local copy · checking…" : "saving...",
    );

    // Both operations have separate eight-second deadlines; start Apply after Draft.
    await page.clock.fastForward(4_000);
    await apply(page);
    const applyFirst = timing === "save timeout after apply acknowledgement";
    if (applyFirst) {
      await ackApply(page);
      await checkApplied(page);
    }

    await page.clock.fastForward(5_000);
    await expect(row(page, "DRAFT")).toContainText(
      timing.startsWith("restore") ? "restore failed" : "Save failed",
    );
    if (!applyFirst) await ackApply(page);
    await checkApplied(page);
  });
}

test("startup restore timeout leaves manual Revert pending until its own deadline, then ignores its late reply", async ({
  page,
}) => {
  await startHost(page);
  await expect.poll(async () => (await request(page, "request-studio-draft")).length).toBe(1);
  await page.clock.fastForward(4_000);
  await view(page).getByRole("button", { name: "Revert", exact: true }).click();
  const pending = view(page).getByRole("button", { name: "Reverting...", exact: true });
  await expect(pending).toBeDisabled();

  await page.clock.fastForward(5_000);
  await expect(row(page, "DRAFT")).toContainText("restore failed");
  await expect(pending).toBeDisabled({ timeout: 1500 });
  expect(await request(page, "revert-theme")).toHaveLength(1);

  await page.clock.fastForward(4_000);
  await expect(row(page, "APPLIED")).toContainText("Unknown");
  await expect(view(page).getByRole("button", { name: "Revert", exact: true })).toBeEnabled();
  await respond(page, "revert-theme", { type: "revert-result", ok: true });
  await expect(row(page, "APPLIED")).toContainText("Unknown");
  expect(await request(page, "apply-theme")).toHaveLength(0);
});

test("restoring the saved draft after reopen leaves a cached manual Apply pending", async ({
  page,
}) => {
  await startHost(page, true);
  await expect.poll(async () => (await request(page, "request-studio-draft")).length).toBe(1);
  await restore(page);
  await editBackground(page);
  await expect.poll(async () => (await request(page, "save-studio-draft")).length).toBe(1);
  const saved = (await request(page, "save-studio-draft"))[0]?.draft;
  expect(saved).toMatchObject({ version: 1, editingTheme: { ui: { background: "#234768" } } });
  await respond(page, "save-studio-draft", { type: "studio-draft-result", ok: true, revision: 1 });
  await expect(row(page, "DRAFT")).toContainText("saved");

  await page.reload();
  await expect.poll(async () => (await request(page, "request-studio-draft")).length).toBe(1);
  await expect(row(page, "DRAFT")).toContainText("local copy · checking…");
  await apply(page);
  await respond(page, "request-studio-draft", {
    type: "studio-draft-state",
    ok: true,
    draft: { ...saved, revision: 1 },
  });
  await expect(row(page, "DRAFT")).toContainText("saved");
  const applying = view(page).getByRole("button", { name: "Applying...", exact: true });
  const revert = view(page).getByRole("button", { name: "Revert", exact: true });
  const beforeAck = {
    applyingDisabled: await applying.isDisabled(),
    revertDisabled: await revert.isDisabled(),
  };
  await ackApply(page);
  await checkApplied(page);
  await expect(revert).toBeEnabled();
  expect(beforeAck, "restore must not finish an explicit Apply").toEqual({
    applyingDisabled: true,
    revertDisabled: true,
  });
});
