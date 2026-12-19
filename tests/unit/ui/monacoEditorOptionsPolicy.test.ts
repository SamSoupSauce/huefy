import { describe, expect, it } from "vitest";
import { buildMonacoEditorOptionsPolicy } from "../../../src/features/editor/monacoEditorOptionsPolicy";

describe("Monaco editor options policy", () => {
  it("enables VS Code-like editor affordances without enabling diagnostics noise", () => {
    const options = buildMonacoEditorOptionsPolicy();

    expect(options.matchBrackets).toBe("near");
    expect(options.bracketPairColorization).toEqual({ enabled: true });
    expect(options.folding).toBe(true);
    expect(options.showFoldingControls).toBe("mouseover");
    expect(options.guides).toMatchObject({
      bracketPairs: false,
      bracketPairsHorizontal: false,
      highlightActiveBracketPair: false,
      highlightActiveIndentation: true,
      indentation: true,
    });

    expect(options.renderValidationDecorations).toBe("off");
    expect(options.overviewRulerLanes).toBe(0);
    expect(options.minimap).toEqual({
      enabled: true,
      side: "right",
      showSlider: "mouseover",
    });
    expect(options.glyphMargin).toBe(false);
  });
});
