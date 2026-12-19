import { expect, test } from "@playwright/test";

const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };

test("an open Studio dock hands focus to the mobile tab and restores its prior desktop control", async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await page.goto("/studio");
  const trigger = page.getByRole("button", { name: "Tools", exact: true });
  const tools = page.getByRole("region", { name: "Tools", exact: true });
  const aa = tools.getByRole("button", { name: "AA 4.5", exact: true });
  const mobileColors = page
    .getByRole("group", { name: "Studio mobile sections" })
    .getByRole("button", { name: "Colors", exact: true });

  await trigger.press("Enter");
  await expect(aa).toBeFocused();
  await page.setViewportSize(mobile);
  await expect(tools).toBeHidden();
  await expect(mobileColors).toBeFocused({ timeout: 2500 });

  await page.setViewportSize(desktop);
  await expect(tools).toBeVisible();
  await expect(aa).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tools).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await page.setViewportSize(mobile);
  await expect(mobileColors).toBeVisible();
  await page.setViewportSize(desktop);
  await expect(trigger).toBeVisible();
  await expect(tools).toHaveCount(0);
});

test("changing Studio viewport does not recapture focus from the still-visible composer", async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await page.goto("/studio");
  const trigger = page.getByRole("button", { name: "Tools", exact: true });
  const tools = page.getByRole("region", { name: "Tools", exact: true });
  const composer = page.getByRole("slider", { name: "Color composer", exact: true }).first();

  await trigger.press("Enter");
  await expect(tools).toBeVisible();
  await composer.focus();
  await page.setViewportSize(mobile);
  await expect(composer).toBeVisible();
  await expect(composer).toBeFocused();
  await page.setViewportSize(desktop);
  await expect(tools).toBeVisible();
  await expect(composer).toBeFocused();

  // An explicit focus move after the automatic handoff cancels its return.
  await page.keyboard.press("Escape");
  await trigger.press("Enter");
  await expect(tools.getByRole("button", { name: "AA 4.5", exact: true })).toBeFocused();
  await page.setViewportSize(mobile);
  await expect(
    page
      .getByRole("group", { name: "Studio mobile sections" })
      .getByRole("button", { name: "Colors", exact: true }),
  ).toBeFocused();
  await composer.focus();
  await page.setViewportSize(desktop);
  await expect(tools).toBeVisible();
  await expect(composer).toBeFocused();
});
