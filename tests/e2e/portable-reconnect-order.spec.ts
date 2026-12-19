import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const sample = {
  name: "Harbor original",
  colors: {
    "editor.background": "#223441",
    "editor.foreground": "#cfe0e5",
    "editor.selectionBackground": "#64718540",
  },
  customMetadata: { keep: true },
};
const file = (name: string, data: unknown) => ({
  name,
  mimeType: "application/jsonc",
  buffer: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)),
});

async function start(page: Page) {
  // Only delay delivery of a single local fixture. The browser still reads the actual File.
  await page.addInitScript(() => {
    const nativeText = File.prototype.text;
    File.prototype.text = function () {
      const text = nativeText.call(this);
      if (this.name !== "earlier.jsonc") return text;
      document.documentElement.dataset.earlier = "reading";
      const gate = new Promise<void>((done) =>
        window.addEventListener("qa-release-earlier-read", () => done(), { once: true }),
      );
      return Promise.all([text, gate]).then(([raw]) => {
        document.documentElement.dataset.earlier = "delivered";
        return raw;
      });
    };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio");
  const choose = page.getByRole("button", { name: "Choose base or sample theme", exact: true });
  await choose.click();
  await page
    .getByLabel("Drop or choose a theme JSON or JSONC file", { exact: true })
    .setInputFiles(file("harbor.jsonc", sample));
  await expect(choose).toContainText(sample.name);
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem("huefy:theme:v1") ?? "null")?.name),
    )
    .toBe(sample.name);
  await page.reload();
  await page.getByRole("button", { name: "Fine-tune", exact: true }).first().press("Enter");
  const area = page.getByRole("region", { name: "Edit imported original", exact: true });
  const reconnect = area.getByLabel("Reconnect original file", { exact: true });
  const download = area.getByRole("button", { name: "Download edited original", exact: true });
  await expect(download).toBeDisabled();
  return { area, reconnect, download };
}

async function deliverEarlier(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event("qa-release-earlier-read")));
  await expect(page.locator("html")).toHaveAttribute("data-earlier", "delivered");
  // Flush the completed read and its paint before checking for stale UI.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

for (const turn of ["same pane", "desktop to mobile"] as const) {
  test(
    "latest invalid reconnect keeps its message and does not authorize the older file: " + turn,
    async ({ page }) => {
      const { area, reconnect, download } = await start(page);
      await reconnect.setInputFiles(file("earlier.jsonc", sample));
      await expect(page.locator("html")).toHaveAttribute("data-earlier", "reading");
      if (turn === "desktop to mobile") await page.setViewportSize({ width: 320, height: 568 });
      await reconnect.setInputFiles(file("latest.jsonc", '{ "name":'));
      const error = area
        .getByRole("alert")
        .filter({ hasText: "Invalid VS Code theme JSON or JSONC." });
      await expect(error).toBeVisible();
      await deliverEarlier(page);
      await expect(error).toBeVisible();
      await expect(download).toBeDisabled();
      // A fresh, deliberate choice of the correct original must still round-trip exactly.
      await reconnect.setInputFiles(file("correct.jsonc", sample));
      await expect(download).toBeEnabled();
      const [out] = await Promise.all([page.waitForEvent("download"), download.click()]);
      expect(JSON.parse(await readFile((await out.path())!, "utf8"))).toEqual(sample);
    },
  );
}

test("keeping a draft leaves no older mismatch prompt, and an unmounted reconnect cannot attach", async ({
  page,
}) => {
  const { area, reconnect, download } = await start(page);
  await reconnect.setInputFiles(file("earlier.jsonc", { ...sample, name: "Older mismatch" }));
  await expect(page.locator("html")).toHaveAttribute("data-earlier", "reading");
  await reconnect.setInputFiles(file("latest.jsonc", { ...sample, name: "Newer mismatch" }));
  await area.getByRole("button", { name: "Keep current draft", exact: true }).click();
  await deliverEarlier(page);
  await expect(area.getByRole("alert")).toHaveCount(0);
  await expect(download).toBeDisabled();

  await reconnect.setInputFiles(file("earlier.jsonc", sample));
  await expect(page.locator("html")).toHaveAttribute("data-earlier", "reading");
  await page.keyboard.press("Escape");
  await expect(area).toHaveCount(0);
  await deliverEarlier(page);
  await page.getByRole("button", { name: "Fine-tune", exact: true }).first().press("Enter");
  await expect(reconnect).toBeVisible();
  await expect(download).toBeDisabled();
});
