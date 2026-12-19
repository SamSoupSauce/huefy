import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  collectTrackedAccessibilityControls,
  filterUnnamedAccessibilityControls,
} from "../accessibilityAudit.mjs";

const require = createRequire(import.meta.url);

export { createMockVsCodeExtensionInitScript } from "./mock-vscode.mjs";
export { resolveChromiumExecutablePath, startStaticPreviewServer } from "./preview-server.mjs";

const EXTERNAL_FONT_HOSTS = [
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "use.typekit.net",
  "fonts.bunny.net",
  "cdn.jsdelivr.net",
];

const resolveAxeScriptPath = () => {
  try {
    const entry = require.resolve("axe-core");
    const minCandidate = path.join(path.dirname(entry), "axe.min.js");
    return fs.existsSync(minCandidate) ? minCandidate : entry;
  } catch {
    return null;
  }
};

export const isExternalFontRequest = (urlString, localOrigin, resourceType = "") => {
  if (!urlString || urlString.startsWith("data:") || urlString.startsWith("blob:")) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (EXTERNAL_FONT_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`))) {
    return true;
  }

  const isLocal = parsed.origin === localOrigin || host === "127.0.0.1" || host === "localhost";
  if (!isLocal && (resourceType === "font" || /\.(woff2?|ttf|otf)(\?|$)/i.test(parsed.pathname))) {
    return true;
  }
  return false;
};

export const readBundledFontStatus = async (page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const faces = Array.from(document.fonts).map((face) => ({
      family: face.family.replace(/^["']|["']$/g, ""),
      weight: String(face.weight),
      style: face.style,
      status: face.status,
    }));
    const loadedFaces = faces.filter((face) => face.status === "loaded");
    const loadedFamilies = Array.from(new Set(loadedFaces.map((face) => face.family)));
    const hasGeistSans = loadedFamilies.some((family) => /^geist(\s+sans)?$/i.test(family));
    const hasGeistMono = loadedFamilies.some((family) => /^geist\s+mono$/i.test(family));

    const bodyFontFamily = window.getComputedStyle(document.body).fontFamily;
    const monacoLines = document.querySelector(".monaco-editor .view-lines");
    const monacoFontFamily = monacoLines ? window.getComputedStyle(monacoLines).fontFamily : null;

    return {
      totalFontFaces: faces.length,
      loadedCount: loadedFaces.length,
      loadedFamilies,
      hasGeistSans,
      hasGeistMono,
      bodyFontFamily,
      monacoFontFamily,
    };
  });

export const collectUnnamedA11yControls = async (page) => {
  if (typeof page.ariaSnapshotJSON !== "function") {
    return { available: false, inspectedCount: null, unnamed: null };
  }
  const children = await page.ariaSnapshotJSON();
  if (!Array.isArray(children) || children.length === 0) {
    return { available: false, inspectedCount: null, unnamed: null };
  }
  const tracked = collectTrackedAccessibilityControls({ children });
  const unnamed = filterUnnamedAccessibilityControls(tracked);
  return {
    available: true,
    inspectedCount: tracked.length,
    unnamed,
  };
};

export const collectLayoutAndDockTelemetry = async (page) =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const horizontalOverflowPx = Math.max(0, Math.round(doc.scrollWidth - doc.clientWidth));
    const viewport = { width: window.innerWidth, height: window.innerHeight };

    const isSrOnly = (style, rect) => {
      if (rect.width <= 2 && rect.height <= 2) return true;
      if (style.clip === "rect(0px, 0px, 0px, 0px)") return true;
      if (style.clipPath?.includes("inset(50%)")) return true;
      return false;
    };

    const clippedDockChildren = [];
    const dock = document.querySelector('[aria-label="Color composer"]');
    let dockBounds = null;
    if (dock) {
      const dRect = dock.getBoundingClientRect();
      dockBounds = {
        x: Math.round(dRect.left),
        y: Math.round(dRect.top),
        width: Math.round(dRect.width),
        height: Math.round(dRect.height),
      };

      const controls = dock.querySelectorAll('button, a, input, [role="slider"]');
      for (const el of controls) {
        if (el.getAttribute("aria-hidden") === "true") continue;
        const style = window.getComputedStyle(el);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number(style.opacity) === 0
        ) {
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || isSrOnly(style, rect)) continue;

        const outLeft = rect.left < dRect.left - 3 || rect.left < -2;
        const outRight = rect.right > dRect.right + 3 || rect.right > viewport.width + 2;
        const outBottom = rect.bottom > viewport.height + 2;

        if (outLeft || outRight || outBottom) {
          clippedDockChildren.push({
            tag: el.tagName.toLowerCase(),
            label:
              el.getAttribute("aria-label") ||
              el.textContent?.replace(/\s+/g, " ").trim().slice(0, 48) ||
              "(unlabeled)",
            rect: {
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              top: Math.round(rect.top),
              bottom: Math.round(rect.bottom),
            },
            reasons: [
              outLeft ? "left-clip" : null,
              outRight ? "right-clip" : null,
              outBottom ? "bottom-clip" : null,
            ].filter(Boolean),
          });
        }
      }
    }

    return {
      viewport,
      horizontalOverflowPx,
      dockBounds,
      clippedDockChildren,
    };
  });

export const runAxeAudit = async (page, { excludeSelectors = [".monaco-editor"] } = {}) => {
  const axePath = resolveAxeScriptPath();
  if (!axePath) {
    const missingErr = {
      id: "axe-unavailable",
      impact: "critical",
      help: "axe-core package could not be resolved",
      nodeCount: 1,
      targets: ["document"],
    };
    return {
      available: false,
      violations: [missingErr],
      criticalCount: 1,
      seriousCount: 0,
      blockingViolations: [missingErr],
      contrastWarnings: [],
    };
  }

  const alreadyInjected = await page.evaluate(() => Boolean(window.axe));
  if (!alreadyInjected) {
    const axeSource = fs.readFileSync(axePath, "utf8");
    await page.evaluate(axeSource);
  }

  const results = await page.evaluate(async (excludeList) => {
    const context = {
      include: [[document.documentElement]],
      exclude: excludeList.map((selector) => [selector]),
    };
    const raw = await window.axe.run(context, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21aa"],
      },
    });
    return raw.violations.map((v) => ({
      id: v.id,
      impact: v.impact ?? "minor",
      help: v.help,
      nodeCount: v.nodes.length,
      targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
      summaries: v.nodes.slice(0, 3).map((n) => n.failureSummary ?? ""),
    }));
  }, excludeSelectors);

  const blocking = results.filter((v) => v.impact === "critical" || v.impact === "serious");
  const contrastWarnings = results.filter((v) => v.id === "color-contrast");

  return {
    available: true,
    violations: results,
    criticalCount: results.filter((v) => v.impact === "critical").length,
    seriousCount: results.filter((v) => v.impact === "serious").length,
    blockingViolations: blocking,
    contrastWarnings,
  };
};
