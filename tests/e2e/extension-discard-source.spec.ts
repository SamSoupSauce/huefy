import { expect, test } from "@playwright/test";
import { createMockVsCodeExtensionInitScript } from "../../scripts/qa/qa-helpers.mjs";

const cssRoles = [
  "--huefy-preview-bg",
  "--huefy-preview-fg",
  "--huefy-preview-selection",
  "--huefy-preview-line",
  "--huefy-syntax-keyword",
  "--huefy-syntax-function",
  "--huefy-syntax-string",
  "--huefy-syntax-number",
  "--huefy-syntax-comment",
  "--huefy-syntax-type",
  "--huefy-syntax-variable",
  "--huefy-syntax-operator",
  "--huefy-syntax-property",
  "--huefy-syntax-error",
];

type DraftMessage = {
  type: string;
  draft?: {
    editingTheme?: { ui: Record<string, string>; tokens: Record<string, { color: string }> };
  };
};

test("Extension Studio discards to its installed-source colors without applying with Live off", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1040, height: 800 });
  await page.addInitScript(createMockVsCodeExtensionInitScript());
  await page.goto(baseURL ?? "http://127.0.0.1:4174");
  const studio = page.locator('[data-route="extension-studio"]');
  const live = studio.getByRole("button", { name: "Live", exact: true });
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("ext-source-trigger").click();
  const source = page.getByTestId("ext-theme-picker");
  await source.getByRole("option", { name: /Dracula Official/ }).click();
  await expect(source).toHaveCount(0);
  await expect(page.getByTestId("ext-source-trigger")).toContainText("Dracula Official");

  const canvas = studio.locator("#huefy-extension-preview");
  const colors = () =>
    canvas.evaluate((el, roles) => roles.map((role) => el.style.getPropertyValue(role)), cssRoles);
  await expect.poll(async () => (await colors())[0]).toBe("#282a36");
  const baseline = await colors();
  expect(baseline).toHaveLength(14);
  expect(baseline.every((color) => /^#[0-9a-f]{6}$/i.test(color))).toBe(true);
  const messages = () =>
    page.evaluate(
      () =>
        (window as Window & { __huefyMockVsCodeMessages?: DraftMessage[] })
          .__huefyMockVsCodeMessages ?? [],
    );
  const latestDraft = async () =>
    (await messages()).filter((receipt) => receipt.type === "save-studio-draft").at(-1)?.draft
      ?.editingTheme;

  await studio.getByRole("button", { name: "Apply option 2", exact: true }).click();
  await expect.poll(colors).not.toEqual(baseline);
  const generated = await colors();
  expect(generated[0]).not.toBe(baseline[0]);
  await expect.poll(async () => (await latestDraft())?.ui.background).toBe(generated[0]);

  await studio
    .getByRole("button", { name: "Discard changes - revert to base", exact: true })
    .click();
  await expect.poll(colors).toEqual(baseline);
  const expected = {
    ui: Object.fromEntries(
      ["background", "foreground", "selection", "activeLine"].map((key, index) => [
        key,
        baseline[index],
      ]),
    ),
    tokens: Object.fromEntries(
      cssRoles
        .slice(4)
        .map((role, index) => [
          role.replace("--huefy-syntax-", ""),
          { color: baseline[index + 4] },
        ]),
    ),
  };
  await expect.poll(latestDraft).toMatchObject(expected);
  expect((await messages()).filter((receipt) => receipt.type === "apply-theme")).toEqual([]);
});
