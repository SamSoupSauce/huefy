import { test, expect } from "@playwright/test";
import {
  collectLayoutAndDockTelemetry,
  createMockVsCodeExtensionInitScript,
  isExternalFontRequest,
  readBundledFontStatus,
} from "../../scripts/qa/qa-helpers.mjs";

type MonacoTelemetry = {
  livePreviewActive: boolean;
  defineThemeCallsTotal: number;
  setThemeCallsTotal: number;
  defineThemeCallsDuringDrag: number;
  setThemeCallsDuringDrag: number;
  liveCssVarUpdatesDuringDrag: number;
  liveCssVarUpdatesTotal: number;
  commitsTotal: number;
  remeasureFontsCalls: number;
  mappedMtkClassCount: number;
  resetDragCounters?: () => void;
};

declare global {
  interface Window {
    __huefyMonacoTelemetry?: MonacoTelemetry;
    __huefyMockInstalledThemeOptions?: { failNext: boolean; hold: boolean; release?: () => void };
  }
}

test.describe("Studio dock E2E", () => {
  test("bundles Geist Sans and Geist Mono locally with zero external font CDN requests", async ({
    page,
    baseURL,
  }) => {
    const localOrigin = new URL(baseURL ?? "http://127.0.0.1:4174").origin;
    const externalFontRequests: string[] = [];

    page.on("request", (req) => {
      if (isExternalFontRequest(req.url(), localOrigin, req.resourceType())) {
        externalFontRequests.push(req.url());
      }
    });

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.locator(".monaco-editor .view-lines").waitFor({ state: "visible", timeout: 20_000 });

    const fonts = await readBundledFontStatus(page);
    expect(externalFontRequests, "External font CDN request detected").toHaveLength(0);
    expect(
      fonts.hasGeistSans,
      `Geist Sans not loaded: ${JSON.stringify(fonts.loadedFamilies)}`,
    ).toBe(true);
    expect(
      fonts.hasGeistMono,
      `Geist Mono not loaded: ${JSON.stringify(fonts.loadedFamilies)}`,
    ).toBe(true);
    expect(fonts.monacoFontFamily?.toLowerCase()).toContain("geist mono");

    await expect
      .poll(() => page.evaluate(() => window.__huefyMonacoTelemetry?.remeasureFontsCalls ?? 0))
      .toBeGreaterThan(0);
  });

  test("30-step Hue Orb drag repaints rendered Monaco spans with zero defineTheme/setTheme flicker and commits once on pointerup", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.locator(".monaco-editor .view-lines").waitFor({ state: "visible", timeout: 20_000 });
    await expect
      .poll(() => page.evaluate(() => window.__huefyMonacoTelemetry?.mappedMtkClassCount ?? 0))
      .toBeGreaterThan(0);

    const orb = page.locator('[role="slider"][aria-label="Color composer"]').first();
    await orb.waitFor({ state: "visible", timeout: 10_000 });

    const before = await page.evaluate(() => {
      const t = window.__huefyMonacoTelemetry;
      t?.resetDragCounters?.();
      const spanSig = Array.from(
        document.querySelectorAll('.monaco-editor .view-lines span[class*="mtk"]'),
      )
        .slice(0, 24)
        .map((el) => getComputedStyle(el).color)
        .filter(Boolean)
        .join("|");
      return {
        exposed: Boolean(t),
        defineThemeCallsTotal: t?.defineThemeCallsTotal ?? -1,
        setThemeCallsTotal: t?.setThemeCallsTotal ?? -1,
        commitsTotal: t?.commitsTotal ?? -1,
        spanSig,
      };
    });
    expect(before.exposed, "window.__huefyMonacoTelemetry must be exposed").toBe(true);

    const box = await orb.boundingBox();
    expect(box).not.toBeNull();

    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    const radius = Math.min(box!.width, box!.height) * 0.34;
    const steps = 30;
    const startAngle = -Math.PI * 0.8;
    const endAngle = Math.PI * 0.95;

    await page.mouse.move(cx + Math.cos(startAngle) * radius, cy + Math.sin(startAngle) * radius);
    await page.mouse.down();
    await expect(orb).toHaveAttribute("data-dragging", "true");

    const liveKeywordColors = new Set<string>();
    const renderedSpanSigs = new Set<string>(before.spanSig ? [before.spanSig] : []);
    const activeTicks = new Set<string>();
    let sawDraggingTrue = false;

    for (let step = 1; step <= steps; step += 1) {
      const ratio = step / steps;
      const angle = startAngle + (endAngle - startAngle) * ratio;
      const r = radius * (0.72 + 0.28 * Math.sin(ratio * Math.PI));
      await page.mouse.move(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
      // Sample on the renderer's frame boundary, independent of refresh rate.
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
      );

      if (step % 5 === 0 || step === steps) {
        const sample = await page.evaluate(() => {
          const t = window.__huefyMonacoTelemetry;
          const orbEl = document.querySelector('[role="slider"][aria-label="Color composer"]');
          const host =
            document.querySelector("[data-huefy-monaco-live-preview]") ??
            document.querySelector(".monaco-editor")?.parentElement;
          const kw = host
            ? getComputedStyle(host).getPropertyValue("--huefy-live-tok-keyword").trim()
            : "";
          const spanSig = Array.from(
            document.querySelectorAll('.monaco-editor .view-lines span[class*="mtk"]'),
          )
            .slice(0, 24)
            .map((el) => getComputedStyle(el).color)
            .filter(Boolean)
            .join("|");
          return {
            defineThemeCallsTotal: t?.defineThemeCallsTotal ?? -1,
            setThemeCallsTotal: t?.setThemeCallsTotal ?? -1,
            defineThemeCallsDuringDrag: t?.defineThemeCallsDuringDrag ?? -1,
            setThemeCallsDuringDrag: t?.setThemeCallsDuringDrag ?? -1,
            livePreviewActive: Boolean(t?.livePreviewActive),
            dataDragging: orbEl?.getAttribute("data-dragging"),
            activeTick: orbEl?.getAttribute("data-active-tick"),
            kw,
            spanSig,
          };
        });
        expect(sample.defineThemeCallsDuringDrag, `defineTheme called at drag step ${step}`).toBe(
          0,
        );
        expect(sample.setThemeCallsDuringDrag, `setTheme called at drag step ${step}`).toBe(0);
        expect(
          sample.defineThemeCallsTotal,
          `defineThemeCallsTotal changed during drag step ${step}`,
        ).toBe(before.defineThemeCallsTotal);
        expect(
          sample.setThemeCallsTotal,
          `setThemeCallsTotal changed during drag step ${step}`,
        ).toBe(before.setThemeCallsTotal);
        expect(sample.livePreviewActive, `livePreviewActive false at drag step ${step}`).toBe(true);
        if (sample.dataDragging === "true") sawDraggingTrue = true;
        if (sample.activeTick) activeTicks.add(sample.activeTick);
        if (sample.kw) liveKeywordColors.add(sample.kw);
        if (sample.spanSig) renderedSpanSigs.add(sample.spanSig);
      }
    }

    await page.mouse.up();
    await expect(orb).toHaveAttribute("data-dragging", "false");
    await expect
      .poll(() => page.evaluate(() => window.__huefyMonacoTelemetry?.commitsTotal))
      .toBe(before.commitsTotal + 1);

    const after = await page.evaluate(() => {
      const t = window.__huefyMonacoTelemetry;
      const orbEl = document.querySelector('[role="slider"][aria-label="Color composer"]');
      return {
        livePreviewActive: Boolean(t?.livePreviewActive),
        defineThemeCallsDuringDrag: t?.defineThemeCallsDuringDrag ?? -1,
        setThemeCallsDuringDrag: t?.setThemeCallsDuringDrag ?? -1,
        liveCssVarUpdatesDuringDrag: t?.liveCssVarUpdatesDuringDrag ?? 0,
        commitsTotal: t?.commitsTotal ?? 0,
        defineThemeCallsTotal: t?.defineThemeCallsTotal ?? 0,
        setThemeCallsTotal: t?.setThemeCallsTotal ?? 0,
        dataDraggingAfter: orbEl?.getAttribute("data-dragging"),
      };
    });

    expect(after.defineThemeCallsDuringDrag).toBe(0);
    expect(after.setThemeCallsDuringDrag).toBe(0);
    expect(after.liveCssVarUpdatesDuringDrag).toBeGreaterThan(0);
    expect(
      liveKeywordColors.size,
      "Live preview token CSS vars did not visibly update",
    ).toBeGreaterThanOrEqual(2);
    expect(
      renderedSpanSigs.size,
      "Rendered Monaco DOM span computed colors did not repaint during drag",
    ).toBeGreaterThanOrEqual(2);
    const minActiveTicks = test.info().project.name === "webkit-mobile" ? 2 : 4;
    expect(sawDraggingTrue, "Hue Orb data-dragging never set to 'true' during drag").toBe(true);
    expect(
      after.dataDraggingAfter,
      "Hue Orb data-dragging did not reset to 'false' on release",
    ).toBe("false");
    expect(
      activeTicks.size,
      "Watch-dial data-active-tick did not advance during 30-step drag",
    ).toBeGreaterThanOrEqual(minActiveTicks);
    expect(after.commitsTotal - before.commitsTotal, "Expected single commit on pointerup").toBe(1);
    expect(
      after.defineThemeCallsTotal - before.defineThemeCallsTotal,
      "Expected single defineTheme on pointerup",
    ).toBe(1);
    expect(
      after.setThemeCallsTotal - before.setThemeCallsTotal,
      "Expected single setTheme on pointerup",
    ).toBe(1);
    expect(after.livePreviewActive, "Live preview override stayed active after pointerup").toBe(
      false,
    );
    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toHaveLength(0);
    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toHaveLength(0);
  });

  test("Pure White Light Mode (#FFFFFF), real clipboard HEX copy/paste, keyboard shortcuts, and Studio sheets render cleanly", async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    }

    await page.goto("/studio", { waitUntil: "networkidle" });
    await page.locator(".monaco-editor .view-lines").waitFor({ state: "visible", timeout: 20_000 });
    await expect(page.getByRole("slider", { name: "Color composer" }).first()).toBeVisible();

    // Watch-dial tick rings + illuminated ticks
    const tickRings = await page
      .locator('[aria-label="Color composer"] svg[viewBox="0 0 112 112"] circle[stroke-dasharray]')
      .count();
    expect(tickRings, "Hue Orb watch-dial tick rings missing").toBeGreaterThanOrEqual(2);

    const illuminatedTicks = await page
      .locator('[aria-label="Color composer"] svg line[data-tick-angle]')
      .count();
    expect(illuminatedTicks, "Hue Orb illuminated active ticks missing").toBeGreaterThanOrEqual(3);

    // Tactile 16px Hue Orb bead (::after) and lens glint (::before) must render
    const orbPseudo = await page.evaluate(() => {
      const orbEl = document.querySelector('[role="slider"][aria-label="Color composer"]');
      if (!orbEl) return { afterContent: "none", afterWidth: 0, beforeContent: "none" };
      const after = getComputedStyle(orbEl, "::after");
      const before = getComputedStyle(orbEl, "::before");
      return {
        afterContent: after.content,
        afterWidth: parseFloat(after.width),
        beforeContent: before.content,
      };
    });
    expect(orbPseudo.afterContent, "Hue Orb ::after bead pseudo-element missing").not.toBe("none");
    expect(
      orbPseudo.afterWidth,
      "Hue Orb ::after bead width should be >= 14px",
    ).toBeGreaterThanOrEqual(14);
    expect(orbPseudo.beforeContent, "Hue Orb ::before lens glint missing").not.toBe("none");

    // 1-click HEX copy + REAL independent paste round-trip (Chromium clipboard permissions) + WCAG milestone badge
    const hexBtn = page.locator("button[data-hex]").first();
    const expectedHex = (await hexBtn.getAttribute("data-hex")) ?? "";
    expect(expectedHex).toMatch(/^#[0-9a-f]{6}$/i);
    if (browserName === "chromium") {
      await hexBtn.click();
      await expect(hexBtn).toHaveAttribute("data-copied", "true");
      const realClipboardText = await page.evaluate(() => navigator.clipboard.readText());
      expect(realClipboardText.toLowerCase()).toBe(expectedHex.toLowerCase());

      await page.evaluate(() => {
        const inp = document.createElement("input");
        inp.id = "e2e-paste-probe";
        inp.style.position = "fixed";
        inp.style.top = "4px";
        inp.style.left = "4px";
        inp.style.zIndex = "9999";
        document.body.appendChild(inp);
        inp.focus();
      });
      await page.keyboard.press("ControlOrMeta+V");
      const pasted = page.locator("#e2e-paste-probe");
      await expect(pasted).toHaveValue(new RegExp(`^${expectedHex}$`, "i"));
      await pasted.evaluate((input) => input.remove());
    }

    await expect(page.locator("[data-wcag][data-wcag-ratio]").first()).toBeVisible();

    // Keyboard shortcuts: number keys 1..6 do not switch candidates; Space shuffles without scrolling
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const hexBeforeDigits = await hexBtn.getAttribute("data-hex");
    await page.keyboard.press("3");
    await page.keyboard.press("2");
    await page.keyboard.press("1");
    await expect(page.locator('[aria-label="Color composer"]').first()).toContainText("1 of 6");
    expect(await hexBtn.getAttribute("data-hex")).toBe(hexBeforeDigits);

    const palette = () => page.evaluate(() => localStorage.getItem("huefy:theme:v1"));
    await expect.poll(palette).not.toBeNull();
    const beforeShuffle = await palette();
    await page.keyboard.press("Space");
    await expect.poll(palette).not.toBe(beforeShuffle);
    expect(await page.evaluate(() => window.scrollY), "Space shortcut must not scroll page").toBe(
      0,
    );

    // Pure White (#FFFFFF) Light toggle
    await page
      .getByRole("button", { name: /^Light$/ })
      .first()
      .click();
    const lightRoot = page.locator("[data-theme='light']").first();
    await expect(lightRoot).toBeVisible();
    const readLightBgCheck = () =>
      lightRoot.evaluate((el) => {
        const style = getComputedStyle(el);
        const monaco = document.querySelector(".monaco-editor");
        // Minification may shorten #ffffff to #fff. Compare the browser's
        // parsed color, so a missing token, transparency or near-white fails.
        const tokenColor = (name: string) => {
          const probe = document.createElement("span");
          probe.style.backgroundColor = style.getPropertyValue(name);
          return probe.style.backgroundColor;
        };
        return {
          computedBg: style.backgroundColor,
          monacoBg: monaco ? getComputedStyle(monaco).backgroundColor : null,
          pageBgToken: tokenColor("--cb-page-bg"),
          stageBgToken: tokenColor("--cb-stage-bg"),
          cardBgToken: tokenColor("--cb-card-bg"),
        };
      });
    await expect
      .poll(async () => (await readLightBgCheck()).monacoBg, {
        message: "Light Studio Monaco editor must be Pure White #FFFFFF",
        timeout: 10_000,
      })
      .toBe("rgb(255, 255, 255)");
    const lightBgCheck = await readLightBgCheck();
    expect(lightBgCheck.computedBg, "Light Studio canvas must be Pure White #FFFFFF").toBe(
      "rgb(255, 255, 255)",
    );
    expect(lightBgCheck.monacoBg, "Light Studio Monaco editor must be Pure White #FFFFFF").toBe(
      "rgb(255, 255, 255)",
    );
    expect(lightBgCheck.pageBgToken).toBe("rgb(255, 255, 255)");
    expect(lightBgCheck.stageBgToken).toBe("rgb(255, 255, 255)");
    expect(lightBgCheck.cardBgToken).toBe("rgb(255, 255, 255)");

    const lightLayout = await collectLayoutAndDockTelemetry(page);
    expect(lightLayout.horizontalOverflowPx).toBe(0);
    expect(lightLayout.clippedDockChildren).toHaveLength(0);

    // Return to Dark and inspect Fine-tune, Tools, Export sheets (desktop dock tabs)
    await page
      .getByRole("button", { name: /^Dark$/ })
      .first()
      .click();
    await expect(page.locator("[data-theme='dark']").first()).toBeVisible();

    if (test.info().project.name === "chromium-desktop") {
      await page
        .getByRole("button", { name: /^Fine-tune$/ })
        .first()
        .click();
      for (const label of [
        "Background",
        "Text color",
        "Selection",
        "Active line",
        "Keyword",
        "String",
      ]) {
        await expect(page.getByRole("button", { name: label, exact: true }).first()).toBeVisible();
      }

      // Shortcuts must be ignored while focused inside Fine-tune input
      const hexBeforeInputSpace = await hexBtn.getAttribute("data-hex");
      const bgInput = page.getByRole("textbox", { name: "Background HEX value" }).first();
      await bgInput.focus();
      await page.keyboard.press("Space");
      expect(await hexBtn.getAttribute("data-hex")).toBe(hexBeforeInputSpace);

      await page
        .getByRole("button", { name: /^Tools$/ })
        .first()
        .click();
      await expect(page.getByText(/Contrast Auto-Fix/i)).toBeVisible();
      await expect(page.getByText(/Colorblind Preview/i)).toBeVisible();

      await page
        .getByRole("button", { name: /^Export$/ })
        .first()
        .click();
      await expect(
        page.getByRole("button", { name: /Download VS Code theme\.json/i }).first(),
      ).toBeVisible();
    }

    const finalLayout = await collectLayoutAndDockTelemetry(page);
    expect(finalLayout.horizontalOverflowPx).toBe(0);
    expect(finalLayout.clippedDockChildren).toHaveLength(0);
  });

  test("Extension Studio installed theme picker and 680px split pane render cleanly", async ({
    browser,
    baseURL,
  }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop-only");

    const url = baseURL ?? "http://127.0.0.1:4174";
    const extCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    await extCtx.addInitScript(createMockVsCodeExtensionInitScript());
    await extCtx.addInitScript(() => {
      window.__huefyMockInstalledThemeOptions = { failNext: true, hold: true };
    });
    const extPage = await extCtx.newPage();

    try {
      await extPage.goto(`${url}/`, { waitUntil: "networkidle" });
      await extPage
        .locator('[data-route="extension-studio"]')
        .waitFor({ state: "visible", timeout: 15_000 });

      const countThemeReads = () =>
        extPage.evaluate(() => {
          const mock = window as Window & { __huefyMockVsCodeMessages?: Array<{ type: string }> };
          return (
            mock.__huefyMockVsCodeMessages?.filter(
              (message) => message.type === "list-installed-themes",
            ).length ?? 0
          );
        });
      await expect(extPage.getByRole("slider", { name: "Color composer" })).toBeVisible();
      expect(await countThemeReads()).toBe(0);

      const source = extPage.getByTestId("ext-source-trigger");
      await source.click();
      const picker = extPage.getByTestId("ext-theme-picker");
      await expect(picker.getByRole("status")).toContainText("Finding installed themes");
      await extPage.evaluate(() => window.__huefyMockInstalledThemeOptions?.release?.());
      await expect(picker.getByRole("status")).toContainText("Couldn't load installed themes");
      const retry = picker.getByRole("button", { name: "Retry", exact: true });
      await retry.click();
      await expect(picker.getByRole("status")).toContainText("Finding installed themes");
      await extPage.keyboard.press("Escape");
      await expect(picker).toBeHidden();
      await source.click();
      await expect(picker.getByRole("status")).toContainText("Finding installed themes");
      await extPage.evaluate(() => window.__huefyMockInstalledThemeOptions?.release?.());
      const draculaOption = extPage.getByRole("option", { name: /Dracula Official/i });
      await draculaOption.waitFor({ state: "visible", timeout: 10_000 });
      expect(await countThemeReads()).toBe(2); // first attempt + explicit Retry, never one per reopen
      await extPage.keyboard.press("Escape");
      await source.click();
      await expect(draculaOption).toBeVisible();
      expect(await countThemeReads()).toBe(2);
      await draculaOption.hover();
      await expect(picker.locator('[style*="--pv-bg"]')).toHaveCSS("--pv-bg", /#282a36/i);

      // Existing host notifications still refresh the live list without polling on reopen.
      await extPage.evaluate(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: {
              type: "installed-themes",
              syncSeq: 1,
              activeThemeLabel: "QA New Theme",
              themes: [
                {
                  id: "huefy.qa::New Theme",
                  label: "QA New Theme",
                  extensionId: "huefy.qa",
                  isActive: true,
                },
              ],
            },
          }),
        );
      });
      await expect(extPage.getByRole("option", { name: /QA New Theme/ })).toBeVisible();
      await expect(draculaOption).toHaveCount(0);
      expect(await countThemeReads()).toBe(2);

      // A failed live refresh leaves usable cached choices, with clear status and Retry.
      await extPage.evaluate(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: {
              type: "installed-themes",
              syncSeq: 2,
              themes: [],
              error: "fixture refresh failed",
            },
          }),
        );
      });
      await expect(picker.getByRole("status")).toHaveText(
        "Couldn't refresh. Showing the previous list.",
      );
      await expect(extPage.getByRole("option", { name: /QA New Theme/ })).toBeVisible();
      await expect(picker.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();

      // Resize to 680px split-pane and verify clean narrow dock
      await extPage.keyboard.press("Escape");
      await extPage.setViewportSize({ width: 680, height: 860 });
      await expect(picker).toBeHidden();
      await expect
        .poll(() => collectLayoutAndDockTelemetry(extPage))
        .toMatchObject({
          viewport: { width: 680 },
          horizontalOverflowPx: 0,
          clippedDockChildren: [],
        });

      const orphanedRolesHeader = await extPage.evaluate(() =>
        Array.from(document.querySelectorAll("*")).some((el) => {
          const txt = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
          if (!/^ROLES\s*14$/i.test(txt)) return false;
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display !== "none" && style.visibility !== "hidden" && rect.height > 0;
        }),
      );
      expect(orphanedRolesHeader, "Orphaned ROLES 14 header leaked into 680px split pane").toBe(
        false,
      );
    } finally {
      await extCtx.close();
    }
  });
});
