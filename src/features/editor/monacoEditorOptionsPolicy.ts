export type MonacoEditorOptionsPolicy = {
  minimap: {
    enabled: boolean;
    side: "right";
    showSlider: "mouseover";
  };
  overviewRulerLanes: number;
  renderValidationDecorations: "off";
  matchBrackets: "never" | "near" | "always";
  folding: boolean;
  showFoldingControls: "mouseover";
  glyphMargin: boolean;
  bracketPairColorization: { enabled: boolean };
  guides: {
    bracketPairs: boolean;
    bracketPairsHorizontal: boolean;
    highlightActiveBracketPair: boolean;
    highlightActiveIndentation: boolean;
    indentation: boolean;
  };
};

export const buildMonacoEditorOptionsPolicy = (): MonacoEditorOptionsPolicy => ({
  minimap: {
    enabled: true,
    side: "right",
    showSlider: "mouseover",
  },
  overviewRulerLanes: 0,
  renderValidationDecorations: "off",
  matchBrackets: "near",
  folding: true,
  showFoldingControls: "mouseover",
  glyphMargin: false,
  bracketPairColorization: { enabled: true },
  guides: {
    bracketPairs: false,
    bracketPairsHorizontal: false,
    highlightActiveBracketPair: false,
    highlightActiveIndentation: true,
    indentation: true,
  },
});
