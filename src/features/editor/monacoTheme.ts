// Since 0.56 the tree-shakable editor entry does not register interactive
// features (including suggestions, folding, keyboard commands and Codicon).
import * as monaco from "monaco-editor/editor";
import "monaco-editor/features/register.all";
import "monaco-editor/languages/definitions/css/register";
import "monaco-editor/languages/definitions/html/register";
import "monaco-editor/languages/definitions/javascript/register";
import "monaco-editor/languages/definitions/markdown/register";
import "monaco-editor/languages/definitions/python/register";
import "monaco-editor/languages/definitions/shell/register";
import "monaco-editor/languages/definitions/sql/register";
import "monaco-editor/languages/definitions/typescript/register";
import "monaco-editor/languages/definitions/yaml/register";
import "monaco-editor/languages/features/json/register";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker?worker";
import type { Theme } from "@/shared/model/models";
import type { PreviewLanguage } from "@/shared/model/preview";
import { buildMonacoEditorOptionsPolicy } from "@/features/editor/monacoEditorOptionsPolicy";
import { buildHuefyMonacoThemeData } from "@/features/editor/monacoThemeData";

export const HUEFY_MONACO_THEME_ID = "huefy-monaco-preview";

const monacoEnvironment = globalThis as typeof globalThis & {
  MonacoEnvironment?: monaco.Environment;
};

let workersConfigured = false;

export const configureMonacoWorkers = () => {
  if (workersConfigured) return;

  monacoEnvironment.MonacoEnvironment = {
    getWorker(_id, label) {
      return label === "json" ? new JsonWorker() : new EditorWorker();
    },
  };
  workersConfigured = true;
};

export const toMonacoLanguage = (language: PreviewLanguage) => {
  switch (language) {
    case "ts":
    case "tsx":
      return "typescript";
    case "js":
    case "jsx":
      return "javascript";
    case "shell":
      return "shell";
    case "yaml":
      return "yaml";
    case "text":
      return "plaintext";
    default:
      return language;
  }
};

export const buildHuefyMonacoThemeDefinition = buildHuefyMonacoThemeData;

export const defineHuefyMonacoTheme = (theme: Theme) => {
  const themeData = buildHuefyMonacoThemeDefinition(theme);

  monaco.editor.defineTheme(HUEFY_MONACO_THEME_ID, {
    base: themeData.base,
    inherit: themeData.inherit,
    rules: themeData.rules,
    colors: themeData.colors,
  });
};

export const buildMonacoEditorOptions = (
  theme: Theme,
  readOnly: boolean,
  ariaLabel?: string,
): monaco.editor.IStandaloneEditorConstructionOptions => {
  const fidelityPolicy = buildMonacoEditorOptionsPolicy();

  return {
    theme: HUEFY_MONACO_THEME_ID,
    readOnly,
    automaticLayout: true,
    minimap: fidelityPolicy.minimap,
    overviewRulerLanes: fidelityPolicy.overviewRulerLanes,
    fontFamily: `"${theme.typography.editorFontFamily}", "Geist Mono", "JetBrains Mono", "SFMono-Regular", Consolas, monospace`,
    fontSize: theme.typography.editorFontSize,
    lineHeight: Math.round(theme.typography.editorFontSize * theme.typography.editorLineHeight),
    fontLigatures: theme.typography.editorLigatures,
    allowVariableFonts: false,
    allowVariableLineHeights: false,
    disableLayerHinting: true,
    experimentalGpuAcceleration: "off",
    renderWhitespace: "selection",
    renderControlCharacters: false,
    scrollBeyondLastLine: false,
    renderLineHighlight: "line",
    renderValidationDecorations: fidelityPolicy.renderValidationDecorations,
    matchBrackets: fidelityPolicy.matchBrackets,
    occurrencesHighlight: "off",
    selectionHighlight: true,
    folding: fidelityPolicy.folding,
    showFoldingControls: fidelityPolicy.showFoldingControls,
    glyphMargin: fidelityPolicy.glyphMargin,
    hideCursorInOverviewRuler: true,
    links: false,
    codeLens: false,
    stickyScroll: { enabled: false },
    bracketPairColorization: fidelityPolicy.bracketPairColorization,
    guides: fidelityPolicy.guides,
    lightbulb: { enabled: monaco.editor.ShowLightbulbIconMode.Off },
    tabSize: 2,
    wordWrap: "on",
    padding: { top: 12, bottom: 12 },
    ariaLabel,
    scrollbar: {
      useShadows: false,
      alwaysConsumeMouseWheel: false,
      verticalScrollbarSize: 10,
      horizontalScrollbarSize: 10,
      ignoreHorizontalScrollbarInContentHeight: true,
    },
  };
};

export { monaco };
