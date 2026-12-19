import { describe, expect, it, vi } from "vitest";

vi.mock("monaco-editor/editor", () => ({
  editor: {
    ShowLightbulbIconMode: { Off: "off" },
    defineTheme: vi.fn(),
  },
}));
vi.mock("monaco-editor/features/register.all", () => ({}));
vi.mock("monaco-editor/languages/definitions/css/register", () => ({}));
vi.mock("monaco-editor/languages/definitions/html/register", () => ({}));
vi.mock("monaco-editor/languages/definitions/javascript/register", () => ({}));
vi.mock("monaco-editor/languages/definitions/markdown/register", () => ({}));
vi.mock("monaco-editor/languages/definitions/python/register", () => ({}));
vi.mock("monaco-editor/languages/definitions/shell/register", () => ({}));
vi.mock("monaco-editor/languages/definitions/sql/register", () => ({}));
vi.mock("monaco-editor/languages/definitions/typescript/register", () => ({}));
vi.mock("monaco-editor/languages/definitions/yaml/register", () => ({}));
vi.mock("monaco-editor/languages/features/json/register", () => ({}));
vi.mock("monaco-editor/editor/editor.worker?worker", () => ({ default: vi.fn() }));
vi.mock("monaco-editor/languages/features/json/json.worker?worker", () => ({ default: vi.fn() }));

import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker?worker";
import {
  buildMonacoEditorOptions,
  configureMonacoWorkers,
  HUEFY_MONACO_THEME_ID,
} from "../../../src/features/editor/monacoTheme";
import { defaultTheme } from "../../../src/shared/model/models";

describe("Monaco theme editor options", () => {
  it("routes JSON language requests to a JSON worker, not the editor service", () => {
    vi.stubGlobal("MonacoEnvironment", undefined);
    try {
      configureMonacoWorkers();
      const worker = globalThis.MonacoEnvironment?.getWorker;
      expect(worker?.("workerMain.js", "json")).toBeInstanceOf(JsonWorker);
      expect(worker?.("workerMain.js", "editorWorkerService")).toBeInstanceOf(EditorWorker);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("passes read-only state and accessibility label into Monaco options", () => {
    const readOnlyOptions = buildMonacoEditorOptions(defaultTheme, true, "Theme preview");
    const editableOptions = buildMonacoEditorOptions(defaultTheme, false, "Theme editor");

    expect(readOnlyOptions.theme).toBe(HUEFY_MONACO_THEME_ID);
    expect(readOnlyOptions.readOnly).toBe(true);
    expect(readOnlyOptions.ariaLabel).toBe("Theme preview");

    expect(editableOptions.theme).toBe(HUEFY_MONACO_THEME_ID);
    expect(editableOptions.readOnly).toBe(false);
    expect(editableOptions.ariaLabel).toBe("Theme editor");
  });

  it("keeps diagnostics and interactive editor chrome disabled while using the native minimap", () => {
    const options = buildMonacoEditorOptions(defaultTheme, true);

    expect(options.minimap).toEqual({
      enabled: true,
      side: "right",
      showSlider: "mouseover",
    });
    expect(options.overviewRulerLanes).toBe(0);
    expect(options.glyphMargin).toBe(false);
    expect(options.folding).toBe(true);
    expect(options.showFoldingControls).toBe("mouseover");
    expect(options.guides).toMatchObject({
      bracketPairs: false,
      bracketPairsHorizontal: false,
      highlightActiveBracketPair: false,
      highlightActiveIndentation: true,
      indentation: true,
    });
    expect(options.links).toBe(false);
    expect(options.codeLens).toBe(false);
    expect(options.selectionHighlight).toBe(true);
    expect(options.renderWhitespace).toBe("selection");
    expect(options.renderValidationDecorations).toBe("off");
    expect(options.scrollBeyondLastLine).toBe(false);
  });

  it("builds a local Geist Mono font stack ahead of system monospace fallbacks", () => {
    const defaultOptions = buildMonacoEditorOptions(defaultTheme, true);
    expect(defaultOptions.fontFamily).toBe(
      `"Geist Mono", "Geist Mono", "JetBrains Mono", "SFMono-Regular", Consolas, monospace`,
    );

    const customFontTheme = {
      ...defaultTheme,
      typography: {
        ...defaultTheme.typography,
        editorFontFamily: "Fira Code",
      },
    };
    const customOptions = buildMonacoEditorOptions(customFontTheme, true);
    expect(customOptions.fontFamily).toBe(
      `"Fira Code", "Geist Mono", "JetBrains Mono", "SFMono-Regular", Consolas, monospace`,
    );
  });
});
