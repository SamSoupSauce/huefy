import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const a = {
  name: "History Moss A",
  customMetadata: { owner: "synthetic portable history fixture" },
  colors: {
    "editor.background": "#293d2d",
    "editor.foreground": "#f3eedb",
    "editor.selectionBackground": "#6f7bb640",
    "terminal.selectionBackground": "#6f7bb640",
  },
  tokenColors: [
    { scope: ["comment", "keyword"], settings: { foreground: "#af938b", fontStyle: "italic" } },
  ],
  semanticTokenColors: { function: { foreground: "#92c5e4", fontStyle: "bold" } },
};
const b = {
  name: "History Violet B",
  colors: { "editor.background": "#402942", "editor.foreground": "#fbdefe" },
};
const aEdited = { ...a, colors: { ...a.colors, "editor.selectionBackground": "#7489a240" } };

const choose = (page: Page) =>
  page.getByRole("button", { name: "Choose base or sample theme", exact: true });
const sources = (page: Page) => page.getByRole("region", { name: "Sources", exact: true });
const original = (page: Page) =>
  page.getByRole("region", { name: "Edit imported original", exact: true });
const originalDownload = (page: Page) =>
  original(page).getByRole("button", { name: "Download edited original", exact: true });

async function upload(page: Page, document: typeof a | typeof b) {
  if (!(await sources(page).isVisible())) await choose(page).click();
  await sources(page)
    .getByLabel("Drop or choose a theme JSON or JSONC file", { exact: true })
    .setInputFiles({
      name: document.name + ".jsonc",
      mimeType: "application/jsonc",
      buffer: Buffer.from(
        "// Synthetic original with comments and independent color scopes\n" +
          JSON.stringify(document, null, 2),
      ),
    });
}

async function openOriginal(page: Page) {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Fine-tune", exact: true }).first().click();
  await expect(original(page)).toBeVisible();
}

async function downloadOriginal(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    originalDownload(page).click(),
  ]);
  const file = await download.path();
  if (!file) throw new Error("Expected edited original file");
  return JSON.parse(await readFile(file, "utf8"));
}

async function cycleBrowserHistory(page: Page) {
  await page.getByRole("link", { name: "Themes", exact: true }).first().click();
  await expect(page).toHaveURL(/\/themes(?:[?#].*)?$/);
  await page.goBack({ waitUntil: "commit" });
  await expect(page).toHaveURL(/\/studio(?:[?#].*)?$/);
  await page.goForward({ waitUntil: "commit" });
  await expect(page).toHaveURL(/\/themes(?:[?#].*)?$/);
  await page.goBack({ waitUntil: "commit" });
  await expect(page).toHaveURL(/\/studio(?:[?#].*)?$/);
}

async function currentPalette(page: Page): Promise<Record<string, string>> {
  const href = await page
    .getByRole("link", { name: /in VS Code$/, includeHidden: true })
    .first()
    .getAttribute("href");
  const payload = href && new URL(href).searchParams.get("r");
  if (!payload) throw new Error("Expected a projected Apply palette");
  return JSON.parse(Buffer.from(payload, "base64").toString("utf8")).overrides;
}

test("original-preserving export survives same-document Feed history but a reload still needs the original", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await upload(page, a);
  await expect(choose(page)).toContainText(a.name);
  await openOriginal(page);
  const selection = original(page).getByRole("textbox", {
    name: "Selection source RGB",
    exact: true,
  });
  await selection.fill("#7489a2");
  await selection.press("Enter");
  expect(await downloadOriginal(page)).toEqual(aEdited);
  const palette = await currentPalette(page);
  expect(Object.keys(palette)).toHaveLength(14);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("region", { name: "Export", exact: true })).toBeVisible();

  await page.evaluate(
    () => (document.documentElement.dataset.portableHistoryFixture = "original-document"),
  );
  await cycleBrowserHistory(page);
  const documentRoot = page.locator("html");
  await expect(documentRoot).toHaveAttribute("data-portable-history-fixture", "original-document");
  await expect(choose(page)).toContainText(a.name);
  await expect.poll(() => currentPalette(page)).toEqual(palette);
  await openOriginal(page);
  await expect(originalDownload(page)).toBeEnabled();
  expect(await downloadOriginal(page)).toEqual(aEdited);

  await page.reload();
  await expect(documentRoot).not.toHaveAttribute(
    "data-portable-history-fixture",
    "original-document",
  );
  await openOriginal(page);
  await expect(originalDownload(page)).toBeDisabled();
  await expect(original(page)).toContainText("Choose the same original file again");
  await page.keyboard.press("Escape");
  await upload(page, a);
  await openOriginal(page);
  await expect(originalDownload(page)).toBeEnabled();
  expect(await downloadOriginal(page)).toEqual(aEdited);
  await expect.poll(() => currentPalette(page)).toEqual(palette);

  await page.keyboard.press("Escape");
  await upload(page, b);
  await expect(choose(page)).toContainText(b.name);
  await cycleBrowserHistory(page);
  await openOriginal(page);
  expect(await downloadOriginal(page)).toEqual(b);

  await page.keyboard.press("Escape");
  await choose(page).click();
  await sources(page)
    .getByRole("button", { name: /^Dracula\b/i })
    .first()
    .click();
  await expect(choose(page)).toContainText("Dracula");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await openOriginal(page);
  await expect(originalDownload(page)).toBeDisabled();
  await expect(original(page)).toContainText("Choose the same original file again");
});

test("valid earlier original without its saved comparison reports the recovery limit and keeps edits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await upload(page, a);
  await expect(choose(page)).toContainText(a.name);
  await openOriginal(page);
  const selection = original(page).getByRole("textbox", {
    name: "Selection source RGB",
    exact: true,
  });
  await selection.fill("#7489a2");
  await selection.press("Enter");
  expect(await downloadOriginal(page)).toEqual(aEdited);

  await page.keyboard.press("Escape");
  await upload(page, b);
  await expect(choose(page)).toContainText(b.name);
  await openOriginal(page);
  expect(await downloadOriginal(page)).toEqual(b);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo", exact: true }).click();

  const inspectSaved = () =>
    page.evaluate(() => {
      const theme = JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null");
      const comparison = JSON.parse(
        localStorage.getItem("huefy:portable-source-baseline:v1") ?? "null",
      );
      return {
        editedName: theme?.name,
        editedSelection: theme?.meta?.portableSource?.edits?.selection,
        matchesSavedComparison: theme?.meta?.portableSource?.id === comparison?.id,
        savedName: comparison?.theme?.name,
      };
    });
  const expectedSaved = {
    editedName: a.name,
    editedSelection: "#7489a2",
    matchesSavedComparison: false,
    savedName: b.name,
  };
  await expect.poll(inspectSaved).toEqual(expectedSaved);
  await page.reload();
  await expect.poll(inspectSaved).toEqual(expectedSaved);
  const beforeRetry = await currentPalette(page);
  await upload(page, a);
  const message = sources(page).getByRole("alert");
  await expect(message).toContainText("saved comparison palette is unavailable");
  await expect(message).not.toContainText("Invalid VS Code theme JSON or JSONC");
  await expect.poll(inspectSaved).toEqual(expectedSaved);
  await expect.poll(() => currentPalette(page)).toEqual(beforeRetry);

  await openOriginal(page);
  await expect(originalDownload(page)).toBeDisabled();
  await expect(original(page)).toContainText("saved comparison palette is unavailable");
  await expect(original(page)).not.toContainText("Choose the same original file again");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const generated = page
    .getByRole("region", { name: "Export", exact: true })
    .getByRole("button", { name: /Download VS Code theme\.json/ });
  const [download] = await Promise.all([page.waitForEvent("download"), generated.click()]);
  const file = await download.path();
  if (!file) throw new Error("Expected a normal palette export");
  const palette = JSON.parse(await readFile(file, "utf8"));
  expect(palette.colors["editor.background"].toLowerCase()).toBe(a.colors["editor.background"]);
  expect(palette.customMetadata).toBeUndefined();

  await page.keyboard.press("Escape");
  await upload(page, b);
  await expect(choose(page)).toContainText(b.name);
  await openOriginal(page);
  expect(await downloadOriginal(page)).toEqual(b);
});
