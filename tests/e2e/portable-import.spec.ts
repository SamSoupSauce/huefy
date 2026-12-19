import { expect, test, type Page } from "@playwright/test";

type Draft = {
  name: string;
  ui: { background: string; foreground: string };
  tokens: { keyword: { color: string } };
};

const portableJsonc = `{
  // A self-contained VS Code theme, like a file exported from an editor.
  "name": "Portable winter fixture",
  "colors": { "editor.background": "#182022", "editor.foreground": "#bcc4dd", },
  "tokenColors": [{ "scope": "keyword", "settings": { "foreground": "#66dd88" } }],
  "semanticTokenColors": { "keyword": "#efccaa" },
}`;
const wrapper = `{
  "name": "Wrapped color theme fixture",
  "include": "./base-dark.json",
  "colors": { "editor.foreground": "#ffcc44" }
}`;

async function openImport(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  await page.getByRole("slider", { name: "Color composer" }).first().waitFor();
  const trigger = page.getByRole("button", { name: "Choose base or sample theme", exact: true });
  await trigger.click();
  return {
    trigger,
    textarea: page.getByRole("textbox", { name: /Paste (comment-free )?(VS Code )?theme JSON/i }),
    submit: page.getByRole("button", { name: "Load JSON", exact: true }),
  };
}

const saved = (page: Page) =>
  page.evaluate(() => {
    const draft = localStorage.getItem("huefy:theme:v1");
    return draft ? (JSON.parse(draft) as Draft) : null;
  });

test("a theme that references a base file does not rename or replace the current draft", async ({
  page,
}) => {
  const source = await openImport(page);
  await expect.poll(() => saved(page)).not.toBeNull();
  const previous = await saved(page);
  const sourceBefore = (await source.trigger.textContent())?.trim();
  await source.textarea.fill(wrapper);
  await source.submit.click();
  await expect(
    page.getByRole("alert").filter({ hasText: /includes colors from another file/i }),
  ).toBeVisible();
  expect((await source.trigger.textContent())?.trim()).toBe(sourceBefore);
  await expect(source.textarea).toHaveValue(wrapper);
  await expect.poll(() => saved(page)).toEqual(previous);
});

test("a self-contained VS Code JSONC import keeps color precedence and supports normal undo", async ({
  page,
}) => {
  const source = await openImport(page);
  await expect.poll(() => saved(page)).not.toBeNull();
  const previous = await saved(page);
  await source.textarea.fill(portableJsonc);
  await source.submit.click();
  await expect
    .poll(() => saved(page))
    .toMatchObject({
      name: "Portable winter fixture",
      ui: { background: "#182022", foreground: "#bcc4dd" },
      tokens: { keyword: { color: "#efccaa" } },
    });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect
    .poll(() => saved(page))
    .toMatchObject({
      name: previous!.name,
      ui: previous!.ui,
      tokens: previous!.tokens,
    });
});

test("a local JSONC file works, but a sibling token file is not silently dropped", async ({
  page,
}) => {
  await openImport(page);
  await expect.poll(() => saved(page)).not.toBeNull();
  const previous = await saved(page);
  const file = page.getByLabel("Drop or choose a theme JSON or JSONC file");
  await expect(file).toHaveAttribute("accept", /\.jsonc/);
  await file.setInputFiles({
    name: "sample.jsonc",
    mimeType: "application/jsonc",
    buffer: Buffer.from('{ "name": "Token wrapper", "tokenColors": "./tokens.tmTheme" }'),
  });
  await expect(
    page.getByRole("alert").filter({ hasText: /includes colors from another file/i }),
  ).toBeVisible();
  expect(await saved(page)).toEqual(previous);
  await file.setInputFiles({
    name: "sample.jsonc",
    mimeType: "application/jsonc",
    buffer: Buffer.from(portableJsonc),
  });
  await expect
    .poll(() => saved(page))
    .toMatchObject({
      name: "Portable winter fixture",
      ui: { foreground: "#bcc4dd" },
      tokens: { keyword: { color: "#efccaa" } },
    });
  await expect(
    page.getByRole("alert").filter({ hasText: /includes colors from another file/i }),
  ).toHaveCount(0);
});
