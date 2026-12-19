import { describe, expect, it, vi } from "vitest";
import { cloneTheme, defaultTheme, tokenKeys, type Theme } from "../../../src/shared/model/models";
import {
  MONACO_LIVE_PREVIEW_ATTR,
  attachMonacoFontRemeasure,
  captureCleanMtkRoleMap,
  createMonacoLivePreviewController,
  createMonacoTelemetry,
  getOrCreateMonacoTelemetry,
  type LivePreviewDocumentLike,
  type LivePreviewHostLike,
  type LivePreviewQueryRootLike,
  type LivePreviewSpanLike,
  type LivePreviewStyleElementLike,
  type MonacoFontSetLike,
} from "../../../src/features/editor/monacoLivePreview";

type MockHarness = {
  host: LivePreviewHostLike;
  editorDom: LivePreviewQueryRootLike;
  cssVars: Map<string, string>;
  attributes: Map<string, string>;
  styleWrites: number;
  getStyleText: () => string;
  setMonacoColorsCss: (css: string) => void;
  setSpans: (spans: Array<{ classes: string[]; color: string }>) => void;
  getComputedStyleCalls: () => number;
};

const createMockHarness = (initialMonacoCss = ""): MockHarness => {
  const cssVars = new Map<string, string>();
  const attributes = new Map<string, string>();
  let monacoColorsCss = initialMonacoCss;
  let renderedSpans: Array<{ classes: string[]; color: string }> = [];
  let computedStyleCalls = 0;
  let styleWrites = 0;
  let injectedStyleText = "";
  let injectedStyleConnected = false;

  const monacoColorsStyleNode = {
    get textContent() {
      return monacoColorsCss;
    },
  };

  const doc: LivePreviewDocumentLike = {
    createElement(): LivePreviewStyleElementLike {
      injectedStyleConnected = true;
      return {
        get isConnected() {
          return injectedStyleConnected;
        },
        get textContent() {
          return injectedStyleText;
        },
        set textContent(next: string | null) {
          styleWrites += 1;
          injectedStyleText = next ?? "";
        },
        setAttribute() {},
        remove() {
          injectedStyleConnected = false;
        },
      };
    },
    querySelectorAll(selector: string) {
      if (selector === "style.monaco-colors") {
        return monacoColorsCss ? [monacoColorsStyleNode] : [];
      }
      return [];
    },
    defaultView: {
      getComputedStyle(element: Element) {
        computedStyleCalls += 1;
        const found = renderedSpans.find((entry) => (entry as unknown) === element);
        return { color: found?.color ?? "" };
      },
    },
  };

  const host: LivePreviewHostLike = {
    style: {
      setProperty(name: string, value: string) {
        cssVars.set(name, value);
      },
      removeProperty(name: string) {
        cssVars.delete(name);
      },
    },
    ownerDocument: doc,
    getAttribute(name: string) {
      return attributes.get(name) ?? null;
    },
    hasAttribute(name: string) {
      return attributes.has(name);
    },
    setAttribute(name: string, value: string) {
      attributes.set(name, value);
    },
    removeAttribute(name: string) {
      attributes.delete(name);
    },
    appendChild() {
      return null;
    },
  };

  const editorDom: LivePreviewQueryRootLike = {
    querySelectorAll(selector: string) {
      if (selector.includes("mtk")) {
        return renderedSpans.map(
          (entry) =>
            Object.assign(entry, {
              classList: entry.classes,
            }) as LivePreviewSpanLike,
        );
      }
      return [];
    },
  };

  return {
    host,
    editorDom,
    cssVars,
    attributes,
    get styleWrites() {
      return styleWrites;
    },
    getStyleText: () => injectedStyleText,
    setMonacoColorsCss(css: string) {
      monacoColorsCss = css;
    },
    setSpans(spans) {
      renderedSpans = spans;
    },
    getComputedStyleCalls: () => computedStyleCalls,
  };
};

const makeDragFrameTheme = (frame: number): Theme => {
  const next = cloneTheme(defaultTheme);
  const pad = (value: number) => value.toString(16).padStart(2, "0");
  const step = (frame * 11) % 200;
  next.ui.background = `#10${pad(20 + (frame % 40))}${pad(24 + (frame % 30))}`;
  next.ui.foreground = `#d8${pad(200 + (frame % 40))}${pad(210 + (frame % 35))}`;
  next.ui.activeLine = `#16${pad(28 + (frame % 30))}${pad(34 + (frame % 30))}`;
  next.ui.selection = `#22${pad(42 + (frame % 40))}${pad(56 + (frame % 40))}`;
  next.tokens.keyword.color = `#${pad(40 + step)}b4f8`;
  next.tokens.string.color = `#7c${pad(60 + step)}aa`;
  next.tokens.number.color = `#f2${pad(70 + step)}68`;
  next.tokens.comment.color = `#66${pad(80 + (frame % 60))}8a`;
  next.tokens.type.color = `#4e${pad(90 + (frame % 80))}d0`;
  next.tokens.function.color = `#f6${pad(100 + (frame % 80))}50`;
  next.tokens.variable.color = `#d0${pad(140 + (frame % 80))}f4`;
  next.tokens.operator.color = `#9a${pad(120 + (frame % 80))}d2`;
  next.tokens.property.color = `#82${pad(130 + (frame % 80))}fe`;
  next.tokens.error.color = `#ff${pad(60 + (frame % 80))}6b`;
  return next;
};

describe("monacoLivePreview", () => {
  it("runs a continuous 20-frame orb drag with 0 defineTheme/setTheme calls while updating all CSS vars smoothly", () => {
    const baseTheme = cloneTheme(defaultTheme);
    const harness = createMockHarness(`
      .mtk1 { color: ${baseTheme.ui.foreground}; }
      .mtk5 { color: ${baseTheme.tokens.keyword.color}; }
      .mtk6 { color: ${baseTheme.tokens.string.color}; }
      .mtk7 { color: ${baseTheme.tokens.function.color}; }
      .mtk8 { background-color: #121418; color: ${baseTheme.tokens.comment.color}; }
    `);
    const defineTheme = vi.fn();
    const setTheme = vi.fn();
    const telemetry = createMonacoTelemetry();

    const controller = createMonacoLivePreviewController({
      host: harness.host,
      getEditorDom: () => harness.editorDom,
      defineTheme,
      setTheme,
      telemetry,
    });

    controller.defineInitialTheme(baseTheme);
    controller.finalizeInitialTheme(baseTheme);

    expect(defineTheme).toHaveBeenCalledTimes(1);
    expect(setTheme).toHaveBeenCalledTimes(1);
    expect(controller.getMappedRoles().get("mtk1")).toBe("foreground");
    expect(controller.getMappedRoles().get("mtk5")).toBe("keyword");
    expect(controller.getMappedRoles().get("mtk6")).toBe("string");
    expect(controller.getMappedRoles().get("mtk7")).toBe("function");
    expect(controller.getMappedRoles().get("mtk8")).toBe("comment");

    const styleWritesBeforeDrag = harness.styleWrites;
    const frames = Array.from({ length: 20 }, (_, index) => makeDragFrameTheme(index + 1));

    for (const frameTheme of frames) {
      controller.updateLiveTheme(frameTheme);
    }

    // Zero Monaco defineTheme / setTheme calls during the entire 20-frame drag.
    expect(defineTheme).toHaveBeenCalledTimes(1);
    expect(setTheme).toHaveBeenCalledTimes(1);
    expect(telemetry.livePreviewActive).toBe(true);
    expect(telemetry.defineThemeCallsDuringDrag).toBe(0);
    expect(telemetry.setThemeCallsDuringDrag).toBe(0);
    expect(telemetry.liveCssVarUpdatesDuringDrag).toBe(20);
    expect(telemetry.liveCssVarUpdatesTotal).toBe(20);
    expect(harness.attributes.get(MONACO_LIVE_PREVIEW_ATTR)).toBe("true");
    // Static rule sheet is never rewritten across the 20 drag frames.
    expect(harness.styleWrites).toBe(styleWritesBeforeDrag);

    const lastFrame = frames[frames.length - 1];
    expect(harness.cssVars.get("--huefy-live-bg")).toBe(lastFrame.ui.background);
    expect(harness.cssVars.get("--huefy-live-fg")).toBe(lastFrame.ui.foreground);
    expect(harness.cssVars.get("--huefy-live-line")).toBe(lastFrame.ui.activeLine);
    expect(harness.cssVars.get("--huefy-live-sel")).toBe(lastFrame.ui.selection);
    for (const key of tokenKeys) {
      expect(harness.cssVars.get(`--huefy-live-tok-${key}`)).toBe(lastFrame.tokens[key].color);
    }
  });

  it("commits exactly once on drag end, clears the live attribute, and refreshes the clean mtk map", () => {
    const baseTheme = cloneTheme(defaultTheme);
    const finalTheme = makeDragFrameTheme(12);
    const harness = createMockHarness(`
      .mtk1 { color: ${baseTheme.ui.foreground}; }
      .mtk5 { color: ${baseTheme.tokens.keyword.color}; }
    `);
    const defineTheme = vi.fn();
    const setTheme = vi.fn(() => {
      // Simulate Monaco regenerating .monaco-colors with updated mtk indices on commit.
      if (defineTheme.mock.calls.length > 1) {
        harness.setMonacoColorsCss(`
          .mtk1 { color: ${finalTheme.ui.foreground}; }
          .mtk9 { color: ${finalTheme.tokens.keyword.color}; }
          .mtk11 { color: ${finalTheme.tokens.string.color}; }
        `);
      }
    });
    const telemetry = createMonacoTelemetry();

    const controller = createMonacoLivePreviewController({
      host: harness.host,
      getEditorDom: () => harness.editorDom,
      defineTheme,
      setTheme,
      telemetry,
    });

    controller.defineInitialTheme(baseTheme);
    controller.finalizeInitialTheme(baseTheme);

    controller.updateLiveTheme(makeDragFrameTheme(4));
    controller.updateLiveTheme(finalTheme);
    expect(defineTheme).toHaveBeenCalledTimes(1);
    expect(setTheme).toHaveBeenCalledTimes(1);

    // While live override is active, clean capture must refuse to read overridden colors.
    expect(
      captureCleanMtkRoleMap({
        host: harness.host,
        editorDom: harness.editorDom,
        cleanTheme: baseTheme,
      }).size,
    ).toBe(0);

    const committed = controller.commitTheme(finalTheme);
    expect(committed).toBe(true);
    expect(defineTheme).toHaveBeenCalledTimes(2);
    expect(setTheme).toHaveBeenCalledTimes(2);
    expect(telemetry.commitsTotal).toBe(1);
    expect(telemetry.livePreviewActive).toBe(false);
    // Drag counters remain observable after commit for race-free QA checks.
    expect(telemetry.defineThemeCallsDuringDrag).toBe(0);
    expect(telemetry.liveCssVarUpdatesDuringDrag).toBe(2);
    expect(harness.attributes.has(MONACO_LIVE_PREVIEW_ATTR)).toBe(false);

    // Clean map now reflects Monaco's regenerated mtk indices for the next drag.
    expect(controller.getMappedRoles().get("mtk9")).toBe("keyword");
    expect(controller.getMappedRoles().get("mtk11")).toBe("string");
    expect(harness.getStyleText()).toContain(
      ".mtk9 { color: var(--huefy-live-tok-keyword) !important; }",
    );

    // Committing the exact same theme again is a no-op.
    expect(controller.commitTheme(finalTheme)).toBe(false);
    expect(defineTheme).toHaveBeenCalledTimes(2);
    expect(setTheme).toHaveBeenCalledTimes(2);
  });

  it("runs remeasureFonts on document.fonts.ready and loadingdone and cleans up on dispose", async () => {
    let resolveReady: (() => void) | null = null;
    const readyPromise = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const listeners = new Map<string, Set<() => void>>();
    const fontSet: MonacoFontSetLike = {
      ready: readyPromise,
      addEventListener(type, listener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(listener);
      },
      removeEventListener(type, listener) {
        listeners.get(type)?.delete(listener);
      },
    };

    const remeasureFonts = vi.fn();
    const dispose = attachMonacoFontRemeasure(fontSet, remeasureFonts);

    expect(remeasureFonts).toHaveBeenCalledTimes(0);

    resolveReady?.();
    await readyPromise;
    await Promise.resolve();
    expect(remeasureFonts).toHaveBeenCalledTimes(1);

    listeners.get("loadingdone")?.forEach((fn) => fn());
    expect(remeasureFonts).toHaveBeenCalledTimes(2);

    dispose();
    expect(listeners.get("loadingdone")?.size ?? 0).toBe(0);

    // Late ready resolution after dispose must not invoke remeasureFonts.
    let resolveLate: (() => void) | null = null;
    const lateReady = new Promise<void>((resolve) => {
      resolveLate = resolve;
    });
    const lateRemeasure = vi.fn();
    const disposeLate = attachMonacoFontRemeasure({ ready: lateReady }, lateRemeasure);
    disposeLate();
    resolveLate?.();
    await lateReady;
    await Promise.resolve();
    expect(lateRemeasure).toHaveBeenCalledTimes(0);
  });

  it("exposes singleton telemetry on the target global for automated QA assertions", () => {
    const fakeGlobal = {} as typeof globalThis;
    const first = getOrCreateMonacoTelemetry(fakeGlobal);
    const second = getOrCreateMonacoTelemetry(fakeGlobal);

    expect(first).toBe(second);
    first.defineThemeCallsDuringDrag = 3;
    first.liveCssVarUpdatesDuringDrag = 15;
    first.resetDragCounters();
    expect(second.defineThemeCallsDuringDrag).toBe(0);
    expect(second.liveCssVarUpdatesDuringDrag).toBe(0);
  });

  it("increments defineThemeCallsDuringDrag and setThemeCallsDuringDrag if invoked while livePreviewActive is true", () => {
    const baseTheme = cloneTheme(defaultTheme);
    const harness = createMockHarness(`
      .mtk1 { color: ${baseTheme.ui.foreground}; }
      .mtk5 { color: ${baseTheme.tokens.keyword.color}; }
    `);
    const telemetry = createMonacoTelemetry();
    const controller = createMonacoLivePreviewController({
      host: harness.host,
      getEditorDom: () => harness.editorDom,
      defineTheme: vi.fn(),
      setTheme: vi.fn(),
      telemetry,
    });

    controller.defineInitialTheme(baseTheme);
    controller.finalizeInitialTheme(baseTheme);
    expect(telemetry.defineThemeCallsDuringDrag).toBe(0);
    expect(telemetry.setThemeCallsDuringDrag).toBe(0);

    controller.beginLivePreview(baseTheme);
    expect(telemetry.livePreviewActive).toBe(true);

    // Injecting a real mid-drag defineTheme/setTheme call MUST increment during-drag counters.
    const midDragTheme = makeDragFrameTheme(3);
    controller.commitTheme(midDragTheme, { duringDrag: true });
    expect(telemetry.defineThemeCallsDuringDrag).toBe(1);
    expect(telemetry.setThemeCallsDuringDrag).toBe(1);

    // Direct defineInitialTheme/finalizeInitialTheme while live preview is active also counts.
    controller.defineInitialTheme(midDragTheme);
    controller.finalizeInitialTheme(midDragTheme);
    expect(telemetry.defineThemeCallsDuringDrag).toBe(2);
    expect(telemetry.setThemeCallsDuringDrag).toBe(2);
  });

  it("independently recolors string spans while keeping keyword spans unchanged when both share #667788 on .mtk5", () => {
    const baseTheme = cloneTheme(defaultTheme);
    baseTheme.tokens.keyword.color = "#667788";
    baseTheme.tokens.string.color = "#667788";

    const sampleText = 'const msg = "hello";';
    const sampleLines = [
      [
        { offset: 0, type: "keyword.ts" }, // "const" -> cols 1..6
        { offset: 5, type: "" },
        { offset: 6, type: "identifier.ts" }, // "msg"
        { offset: 9, type: "" },
        { offset: 10, type: "delimiter.ts" }, // "="
        { offset: 11, type: "" },
        { offset: 12, type: "string.ts" }, // '"hello"' -> cols 13..20
        { offset: 19, type: "delimiter.ts" }, // ";"
      ],
    ];

    const harness = createMockHarness(`
      .mtk1 { color: ${baseTheme.ui.foreground}; }
      .mtk5 { color: #667788; }
    `);
    const syncedHistory: Array<
      readonly {
        lineNumber: number;
        startColumn: number;
        endColumn: number;
        role: string;
        inlineClassName: string;
      }[]
    > = [];
    const syncRoleDecorations = vi.fn((ranges) => {
      syncedHistory.push(ranges);
    });
    const telemetry = createMonacoTelemetry();

    const controller = createMonacoLivePreviewController({
      host: harness.host,
      getEditorDom: () => harness.editorDom,
      defineTheme: vi.fn(),
      setTheme: vi.fn(),
      getTokenizedLines: () => ({ text: sampleText, lines: sampleLines }),
      syncRoleDecorations,
      telemetry,
    });

    controller.defineInitialTheme(baseTheme);
    controller.finalizeInitialTheme(baseTheme);

    // Monaco merged keyword & string onto .mtk5 -> stylesheet MUST NOT blanket-override .mtk5,
    // and instead binds distinct token ranges via per-role inline decoration classes.
    const cssText = harness.getStyleText();
    expect(cssText).not.toContain(".mtk5 {");
    expect(cssText).toContain(
      ".view-line .huefy-live-role-keyword { color: var(--huefy-live-tok-keyword) !important; }",
    );
    expect(cssText).toContain(
      ".view-line .huefy-live-role-string { color: var(--huefy-live-tok-string) !important; }",
    );

    const activeRanges = controller.getActiveRoleRanges();
    expect(activeRanges).toEqual([
      {
        lineNumber: 1,
        startColumn: 1,
        endColumn: 6,
        role: "keyword",
        inlineClassName: "huefy-live-role-keyword",
      },
      {
        lineNumber: 1,
        startColumn: 13,
        endColumn: 20,
        role: "string",
        inlineClassName: "huefy-live-role-string",
      },
    ]);

    // Simulate rendered spans in .view-line receiving Monaco's shared .mtk5 + their distinct role decoration classes.
    const resolveSpanLiveColor = (classes: string[], fallbackColor: string): string => {
      const style = harness.getStyleText();
      for (const cls of classes) {
        const roleMatch = style.match(
          new RegExp(
            `\\.view-line \\.${cls} \\{ color: var\\((--huefy-live-tok-[a-z]+)\\) !important; \\}`,
          ),
        );
        if (roleMatch) {
          return harness.cssVars.get(roleMatch[1]) ?? fallbackColor;
        }
      }
      for (const cls of classes) {
        const mtkMatch = style.match(
          new RegExp(`\\.${cls} \\{ color: var\\((--huefy-live-[a-z0-9-]+)\\) !important; \\}`),
        );
        if (mtkMatch) {
          return harness.cssVars.get(mtkMatch[1]) ?? fallbackColor;
        }
      }
      return fallbackColor;
    };

    const syncCallsBeforeDrag = syncRoleDecorations.mock.calls.length;

    // Drag ONLY string to #ff44aa while keyword remains #667788.
    const draggedString = cloneTheme(baseTheme);
    draggedString.tokens.string.color = "#ff44aa";
    controller.updateLiveTheme(draggedString);

    const keywordSpanClasses = ["mtk5", activeRanges[0].inlineClassName];
    const stringSpanClasses = ["mtk5", activeRanges[1].inlineClassName];

    expect(resolveSpanLiveColor(stringSpanClasses, "#667788")).toBe("#ff44aa");
    expect(resolveSpanLiveColor(keywordSpanClasses, "#667788")).toBe("#667788");
    expect(telemetry.defineThemeCallsDuringDrag).toBe(0);
    expect(telemetry.setThemeCallsDuringDrag).toBe(0);
    // Zero decoration rebuilds during drag frames.
    expect(syncRoleDecorations).toHaveBeenCalledTimes(syncCallsBeforeDrag);

    // After committing distinct RGBs (#667788 vs #ff44aa), temporary role decorations clear cleanly.
    harness.setMonacoColorsCss(`
      .mtk1 { color: ${draggedString.ui.foreground}; }
      .mtk5 { color: #667788; }
      .mtk8 { color: #ff44aa; }
    `);
    controller.commitTheme(draggedString);
    expect(controller.getActiveRoleRanges()).toEqual([]);
    expect(syncedHistory[syncedHistory.length - 1]).toEqual([]);
  });

  it("handles .mtk1 collision when foreground, keyword, and string all share #667788", () => {
    const baseTheme = cloneTheme(defaultTheme);
    baseTheme.ui.foreground = "#667788";
    baseTheme.tokens.keyword.color = "#667788";
    baseTheme.tokens.string.color = "#667788";

    const sampleText = 'const msg = "hello";';
    const sampleLines = [
      [
        { offset: 0, type: "keyword.ts" }, // "const" -> cols 1..6
        { offset: 5, type: "" },
        { offset: 6, type: "identifier.ts" }, // "msg"
        { offset: 9, type: "" },
        { offset: 10, type: "delimiter.ts" }, // "="
        { offset: 11, type: "" },
        { offset: 12, type: "string.ts" }, // '"hello"' -> cols 13..20
        { offset: 19, type: "delimiter.ts" }, // ";"
      ],
    ];

    // Monaco 0.55.1 puts foreground, keyword, and string all on .mtk1 when they share #667788.
    const harness = createMockHarness(`
      .mtk1 { color: #667788; }
    `);
    const syncRoleDecorations = vi.fn();
    const telemetry = createMonacoTelemetry();

    const controller = createMonacoLivePreviewController({
      host: harness.host,
      getEditorDom: () => harness.editorDom,
      defineTheme: vi.fn(),
      setTheme: vi.fn(),
      getTokenizedLines: () => ({ text: sampleText, lines: sampleLines }),
      syncRoleDecorations,
      telemetry,
    });

    controller.defineInitialTheme(baseTheme);
    controller.finalizeInitialTheme(baseTheme);

    expect(controller.getMappedRoles().get("mtk1")).toBe("foreground");
    expect(controller.getMappedRoleGroups().get("mtk1")).toEqual([
      "foreground",
      "keyword",
      "string",
    ]);

    const ranges = controller.getActiveRoleRanges();
    expect(ranges).toEqual([
      {
        lineNumber: 1,
        startColumn: 1,
        endColumn: 6,
        role: "keyword",
        inlineClassName: "huefy-live-role-keyword",
      },
      {
        lineNumber: 1,
        startColumn: 13,
        endColumn: 20,
        role: "string",
        inlineClassName: "huefy-live-role-string",
      },
    ]);

    const cssText = harness.getStyleText();
    expect(cssText).toContain(".mtk1 { color: var(--huefy-live-tok-foreground) !important; }");
    expect(cssText).toContain(
      ".view-line .huefy-live-role-keyword { color: var(--huefy-live-tok-keyword) !important; }",
    );
    expect(cssText).toContain(
      ".view-line .huefy-live-role-string { color: var(--huefy-live-tok-string) !important; }",
    );

    // Higher-specificity `.view-line .huefy-live-role-*` beats `.mtk1`; untokenized plain spans fall back to `.mtk1`.
    const resolveSpanLiveColor = (classes: string[]): string | undefined => {
      const style = harness.getStyleText();
      for (const cls of classes) {
        const roleMatch = style.match(
          new RegExp(
            `\\.view-line \\.${cls} \\{ color: var\\((--huefy-live-tok-[a-z]+)\\) !important; \\}`,
          ),
        );
        if (roleMatch) return harness.cssVars.get(roleMatch[1]);
      }
      for (const cls of classes) {
        const mtkMatch = style.match(
          new RegExp(`\\.${cls} \\{ color: var\\((--huefy-live-tok-[a-z]+)\\) !important; \\}`),
        );
        if (mtkMatch) return harness.cssVars.get(mtkMatch[1]);
      }
      return undefined;
    };

    const plainFgClasses = ["mtk1"];
    const keywordClasses = ["mtk1", "huefy-live-role-keyword"];
    const stringClasses = ["mtk1", "huefy-live-role-string"];

    // 1. Drag ONLY string -> #ff44aa: string updates, keyword & plain foreground stay #667788.
    const draggedString = cloneTheme(baseTheme);
    draggedString.tokens.string.color = "#ff44aa";
    controller.updateLiveTheme(draggedString);
    expect(resolveSpanLiveColor(stringClasses)).toBe("#ff44aa");
    expect(resolveSpanLiveColor(keywordClasses)).toBe("#667788");
    expect(resolveSpanLiveColor(plainFgClasses)).toBe("#667788");

    // 2. Drag ONLY foreground -> #eeeeee: plain foreground updates, keyword & string stay #667788.
    const draggedFg = cloneTheme(baseTheme);
    draggedFg.ui.foreground = "#eeeeee";
    controller.updateLiveTheme(draggedFg);
    expect(resolveSpanLiveColor(plainFgClasses)).toBe("#eeeeee");
    expect(resolveSpanLiveColor(keywordClasses)).toBe("#667788");
    expect(resolveSpanLiveColor(stringClasses)).toBe("#667788");

    expect(telemetry.defineThemeCallsDuringDrag).toBe(0);
    expect(telemetry.setThemeCallsDuringDrag).toBe(0);
  });
});
