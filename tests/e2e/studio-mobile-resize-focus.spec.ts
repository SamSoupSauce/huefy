import { expect, test } from "@playwright/test";

const phone = { width: 390, height: 844 },
  tablet = { width: 900, height: 820 };

test("widening a mobile Sources search keeps its keyboard path and draft", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/studio");
  const sections = page.getByRole("group", { name: "Studio mobile sections", exact: true });
  await sections.getByRole("button", { name: "Sources", exact: true }).press("Enter");
  const search = page.getByRole("searchbox").first();
  await search.fill("Dracula");
  await expect(search).toBeFocused();
  await page.setViewportSize(tablet);
  const desktop = page.getByRole("toolbar").getByRole("button", { name: "Sources", exact: true });
  await expect(desktop).toBeFocused();
  await desktop.press("Enter");
  await expect(
    page.getByRole("region", { name: "Sources", exact: true }).getByRole("searchbox"),
  ).toHaveValue("Dracula");
  await page.keyboard.press("Escape");
  await expect(desktop).toBeFocused();
});

test("widening Preview focuses the active editor tab without taking focus from a persistent header control", async ({
  page,
}) => {
  await page.setViewportSize(phone);
  await page.goto("/studio");
  const preview = page
    .getByRole("group", { name: "Studio mobile sections", exact: true })
    .getByRole("button", { name: "Preview", exact: true });
  await preview.press("Enter");
  await expect(preview).toBeFocused();
  await page.setViewportSize(tablet);
  await expect(page.getByRole("tab", { selected: true }).first()).toBeFocused();
  const language = page.getByRole("banner").getByRole("combobox");
  await language.focus();
  await page.setViewportSize(phone);
  await expect(language).toBeFocused();
  await page.setViewportSize(tablet);
  await expect(language).toBeFocused();
});
