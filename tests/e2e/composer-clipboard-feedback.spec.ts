import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    fixtureHexWrites: Array<{ text: string; reply: (copied: boolean) => void }>;
    fixtureHexCopyFallbacks: number;
  }
}

async function openComposer(page: Page) {
  // Actual UI and clipboard wrapper; only the platform clipboard result and
  // legacy fallback are controlled. The user's real clipboard is untouched.
  await page.addInitScript(() => {
    window.fixtureHexWrites = [];
    window.fixtureHexCopyFallbacks = 0;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) =>
          new Promise<void>((resolve, reject) => {
            window.fixtureHexWrites.push({
              text,
              reply: (copied) => (copied ? resolve() : reject(new Error("Clipboard unavailable"))),
            });
          }),
      },
    });
    document.execCommand = (command) => {
      if (command === "copy") window.fixtureHexCopyFallbacks += 1;
      return false;
    };
  });
  await page.setViewportSize({ width: 1200, height: 850 });
  await page.goto("/studio");
  await page.clock.install();
  const hex = page.getByRole("button", { name: /^Copy Keyword HEX #[A-F\d]{6}$/i, exact: true });
  await expect(hex).toBeVisible();
  const color = (await hex.getAttribute("data-hex"))!;
  expect(color).toMatch(/^#[A-F\d]{6}$/i);
  const success = page
    .getByRole("status")
    .filter({ hasText: new RegExp("^Copied " + color + "$") });
  const failure = page.getByRole("status").filter({ hasText: /^Copy failed$/ });

  const answer = async (index: number, copied: boolean) => {
    await expect
      .poll(() => page.evaluate((i) => window.fixtureHexWrites[i]?.text, index))
      .toBe(color);
    await page.evaluate(({ index: i, copied: value }) => window.fixtureHexWrites[i].reply(value), {
      index,
      copied,
    });
  };
  const fallbackCount = () => page.evaluate(() => window.fixtureHexCopyFallbacks);
  return { hex, success, failure, answer, fallbackCount };
}

test("a rejected second HEX copy cannot strand the old success indicator", async ({ page }) => {
  const { hex, success, failure, answer, fallbackCount } = await openComposer(page);

  await hex.click();
  await answer(0, true);
  await expect(hex).toHaveAttribute("data-copied", "true");
  await expect(success).toBeVisible();

  await hex.click();
  await answer(1, false);
  await expect(failure).toBeVisible();
  await expect.poll(fallbackCount).toBe(1);
  await page.clock.fastForward(1_700);
  await expect(hex).toHaveAttribute("data-copied", "false");
  await expect(success).toHaveCount(0);
  await expect(failure).toBeVisible();

  await hex.click();
  await answer(2, true);
  await expect(hex).toHaveAttribute("data-copied", "true");
  await expect(success).toBeVisible();
  await expect(failure).toHaveCount(0);
  await page.clock.fastForward(1_700);
  await expect(hex).toHaveAttribute("data-copied", "false");
  await page.clock.fastForward(2_000);
  await expect(success).toHaveCount(0);
});

test("a late rejection cannot replace a newer successful HEX copy", async ({ page }) => {
  const { hex, success, failure, answer, fallbackCount } = await openComposer(page);

  await hex.click();
  await hex.click();
  await answer(1, true);
  await expect(hex).toHaveAttribute("data-copied", "true");
  await expect(success).toBeVisible();

  await answer(0, false);
  await expect.poll(fallbackCount).toBe(1);
  await expect(failure).toHaveCount(0);
  await expect(success).toBeVisible();
  await expect(hex).toHaveAttribute("data-copied", "true");
  await page.clock.fastForward(1_700);
  await expect(hex).toHaveAttribute("data-copied", "false");
  await expect(failure).toHaveCount(0);
});
