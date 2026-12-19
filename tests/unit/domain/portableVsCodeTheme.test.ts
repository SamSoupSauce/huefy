import { describe, expect, it } from "vitest";
import {
  buildPreservedVsCodeDocument,
  inspectPortableSource,
} from "../../../src/shared/infra/portableVsCodeTheme";

const original = {
  name: "Aurora Night",
  maintainer: { id: "fixture", source: "retained" },
  colors: {
    "editor.background": "#241935",
    "editor.selectionBackground": "#6f7bb640",
    "terminal.selectionBackground": "#6f7bb640",
    "statusBar.background": "#181521",
  },
  tokenColors: [
    {
      name: "Existing Keywords",
      scope: "keyword",
      settings: { foreground: "#123456", fontStyle: "bold" },
    },
    {
      name: "Existing Comments",
      scope: ["comment", "comment.line"],
      settings: { foreground: "#5a648a", fontStyle: "italic" },
    },
  ],
  semanticTokenColors: {
    "comment.documentation:typescript": { foreground: "#789aba", fontStyle: "italic" },
    comment: { foreground: "#6d7d9c88", fontStyle: "italic underline", flag: true },
    variable: "#a9bacc",
  },
};

describe("preserving the imported VS Code document", () => {
  it("changes only declared editor keys without changing matching terminal values, opacity, or any rules", () => {
    const snapshot = JSON.stringify(original);
    const next = buildPreservedVsCodeDocument(original, {
      background: "#262338",
      selection: "#5772a0",
    });
    expect(next).toEqual({
      ...original,
      colors: {
        ...original.colors,
        "editor.background": "#262338",
        "editor.selectionBackground": "#5772a040",
      },
    });
    expect(JSON.stringify(original)).toBe(snapshot);
  });

  it("edits only an unambiguous directly declared Comment foreground, keeping styles and separate alphas", () => {
    const next = buildPreservedVsCodeDocument(original, { comment: "#7391b0" });
    expect(next).toEqual({
      ...original,
      tokenColors: [
        original.tokenColors[0],
        {
          ...original.tokenColors[1],
          settings: { ...original.tokenColors[1].settings, foreground: "#7391b0" },
        },
      ],
      semanticTokenColors: {
        ...original.semanticTokenColors,
        "comment.documentation:typescript": { foreground: "#7391b0", fontStyle: "italic" },
        comment: { ...original.semanticTokenColors.comment, foreground: "#7391b088" },
      },
    });
  });

  it("refuses compound Comment and missing raw editor keys without producing a partial document", () => {
    const mixed = {
      ...original,
      tokenColors: [{ scope: ["comment", "keyword"], settings: { foreground: "#abcdef" } }],
    };
    expect(inspectPortableSource(mixed).comment).toEqual({ reason: "compound" });
    expect(
      buildPreservedVsCodeDocument(mixed, { background: "#111122", comment: "#102030" }),
    ).toBeNull();
    expect(
      buildPreservedVsCodeDocument(
        { colors: { "terminal.selectionBackground": "#123456" } },
        { selection: "#654321" },
      ),
    ).toBeNull();
  });
});
