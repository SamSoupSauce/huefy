import { describe, expect, it } from "vitest";
import {
  buildReferenceDiffSummary,
  countChangedReferenceDiffItems,
  decideReferenceDraftApply,
  getReferenceDraftSummary,
  parseReferenceTheme,
} from "../../../src/app/reference/referenceDraft";
import { readReferenceTextFromFile } from "../../../src/app/reference/useReferenceTheme";
import { cloneTheme, referenceSeed } from "../../../src/shared/model/models";

describe("readReferenceTextFromFile", () => {
  it("returns undefined for missing file input", async () => {
    await expect(readReferenceTextFromFile(null)).resolves.toBeUndefined();
  });

  it("returns file text when reader succeeds", async () => {
    const fileLike = {
      text: async () => '{"name":"Sample"}',
    };

    await expect(readReferenceTextFromFile(fileLike)).resolves.toBe('{"name":"Sample"}');
  });

  it("returns null when file reader throws", async () => {
    const fileLike = {
      text: async () => {
        throw new Error("read failed");
      },
    };

    await expect(readReferenceTextFromFile(fileLike)).resolves.toBeNull();
  });
});

describe("parseReferenceTheme", () => {
  it("returns null for invalid JSON input", () => {
    expect(parseReferenceTheme("{bad-json", referenceSeed)).toBeNull();
  });

  it("applies parsed fields and keeps missing fields from fallback theme", () => {
    const fallback = cloneTheme(referenceSeed);
    fallback.tokens.string.color = "#123456";

    const parsed = parseReferenceTheme(
      JSON.stringify({
        name: "Imported Ref",
        tokenColors: [{ scope: "keyword", settings: { foreground: "#abcdef" } }],
      }),
      fallback,
    );

    expect(parsed).not.toBeNull();
    expect(parsed?.name).toBe("Imported Ref");
    expect(parsed?.tokens.keyword.color).toBe("#abcdef");
    expect(parsed?.tokens.string.color).toBe("#123456");
  });
});

describe("getReferenceDraftSummary", () => {
  it("flags invalid draft input without crashing", () => {
    expect(getReferenceDraftSummary("{bad-json", referenceSeed)).toEqual({
      isValid: false,
      isActionable: false,
      themeName: null,
      changedTokenCount: 0,
    });
  });

  it("marks parseable drafts with no effective theme change as non-actionable", () => {
    const current = cloneTheme(referenceSeed);

    expect(
      getReferenceDraftSummary(
        JSON.stringify({
          name: current.name,
          colors: {
            "editor.background": current.ui.background,
            "editor.foreground": current.ui.foreground,
          },
        }),
        current,
      ),
    ).toEqual({
      isValid: true,
      isActionable: false,
      themeName: current.name,
      changedTokenCount: 0,
    });
  });

  it("treats unsupported token scopes as non-actionable when parsing succeeds", () => {
    const current = cloneTheme(referenceSeed);

    expect(
      getReferenceDraftSummary(
        JSON.stringify({
          tokenColors: [{ scope: "meta.custom.scope", settings: { foreground: "#123456" } }],
        }),
        current,
      ),
    ).toEqual({
      isValid: true,
      isActionable: false,
      themeName: current.name,
      changedTokenCount: 0,
    });
  });

  it("treats invalid foreground values that normalize back to current colors as non-actionable", () => {
    const current = cloneTheme(referenceSeed);

    expect(
      getReferenceDraftSummary(
        JSON.stringify({
          tokenColors: [{ scope: "keyword.control", settings: { foreground: "#xyzxyz" } }],
        }),
        current,
      ),
    ).toEqual({
      isValid: true,
      isActionable: false,
      themeName: current.name,
      changedTokenCount: 0,
    });
  });

  it("marks supported token or ui changes as actionable", () => {
    const current = cloneTheme(referenceSeed);

    const summary = getReferenceDraftSummary(
      JSON.stringify({
        name: "Updated Ref",
        colors: {
          "editor.background": "#111111",
        },
        tokenColors: [{ scope: "keyword.control", settings: { foreground: "#ff0000" } }],
      }),
      current,
    );

    expect(summary).toEqual({
      isValid: true,
      isActionable: true,
      themeName: "Updated Ref",
      changedTokenCount: 1,
    });
  });

  it("keeps ui-only changes actionable even when token change count stays zero", () => {
    const current = cloneTheme(referenceSeed);

    expect(
      getReferenceDraftSummary(
        JSON.stringify({
          name: current.name,
          colors: {
            "editor.selectionBackground": "#123456",
          },
        }),
        current,
      ),
    ).toEqual({
      isValid: true,
      isActionable: true,
      themeName: current.name,
      changedTokenCount: 0,
    });
  });
});

describe("buildReferenceDiffSummary", () => {
  it("tracks changed token colors without involving hook state", () => {
    const current = cloneTheme(referenceSeed);
    const reference = cloneTheme(referenceSeed);
    reference.tokens.keyword.color = "#ff00aa";

    const diffSummary = buildReferenceDiffSummary(current, reference);

    expect(countChangedReferenceDiffItems(diffSummary)).toBe(1);
    expect(diffSummary.find((item) => item.key === "keyword")).toEqual({
      key: "keyword",
      left: current.tokens.keyword.color,
      right: "#ff00aa",
      changed: true,
    });
  });
});

describe("decideReferenceDraftApply", () => {
  it("returns invalid_json error when draft JSON is malformed", () => {
    expect(decideReferenceDraftApply("{bad-json", referenceSeed)).toMatchObject({
      parsed: null,
      shouldApply: false,
      error: "invalid_json",
      summary: {
        isValid: false,
        isActionable: false,
      },
    });
  });

  it("keeps parseable non-actionable drafts as load-only", () => {
    const current = cloneTheme(referenceSeed);
    const decision = decideReferenceDraftApply(
      JSON.stringify({
        name: current.name,
        colors: {
          "editor.background": current.ui.background,
        },
      }),
      current,
    );

    expect(decision.error).toBeNull();
    expect(decision.parsed).not.toBeNull();
    expect(decision.summary.isValid).toBe(true);
    expect(decision.summary.isActionable).toBe(false);
    expect(decision.shouldApply).toBe(false);
  });

  it("marks actionable drafts as apply-ready", () => {
    const current = cloneTheme(referenceSeed);
    const decision = decideReferenceDraftApply(
      JSON.stringify({
        name: "Imported Ref",
        tokenColors: [{ scope: "keyword.control", settings: { foreground: "#ff00aa" } }],
      }),
      current,
    );

    expect(decision.error).toBeNull();
    expect(decision.parsed?.name).toBe("Imported Ref");
    expect(decision.summary.isActionable).toBe(true);
    expect(decision.shouldApply).toBe(true);
  });
});

describe("external VS Code theme JSON/JSONC import (Web Sources)", () => {
  const realThemeFixtures: Array<{
    name: string;
    bg: string;
    keyword: string;
    jsonc: string;
  }> = [
    {
      name: "Dracula Official",
      bg: "#282a36",
      keyword: "#ff79c6",
      jsonc: `\uFEFF{
        // Dracula theme with schema URL and trailing commas
        "$schema": "vscode://schemas/color-theme",
        "name": "Dracula Official",
        "colors": {
          "editor.background": "#282a36",
          "editor.foreground": "#f8f8f2",
          "editor.selectionBackground": "#44475a",
          "editor.lineHighlightBackground": "#44475a75",
        },
        /* 10 syntax roles */
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#ff79c6" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#50fa7b" } },
          { "scope": "string", "settings": { "foreground": "#f1fa8c" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#bd93f9" } },
          { "scope": "comment", "settings": { "foreground": "#6272a4" } },
          { "scope": "entity.name.class", "settings": { "foreground": "#8be9fd" } },
          { "scope": "variable", "settings": { "foreground": "#f8f8f2" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#ff79c6" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#8be9fd" } },
          { "scope": "invalid", "settings": { "foreground": "#ff5555" } },
        ],
      }`,
    },
    {
      name: "Tokyo Night",
      bg: "#1a1b26",
      keyword: "#bb9af7",
      jsonc: `{
        // https://github.com/enkia/tokyo-night-vscode-theme
        "name": "Tokyo Night",
        "colors": {
          "editor.background": "#1a1b26",
          "editor.foreground": "#c0caf5",
          "editor.selectionBackground": "#283457",
          "editor.lineHighlightBackground": "#292e42",
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#bb9af7" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#7aa2f7" } },
          { "scope": "string", "settings": { "foreground": "#9ece6a" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#ff9e64" } },
          { "scope": "comment", "settings": { "foreground": "#565f89" } },
          { "scope": "entity.name.type", "settings": { "foreground": "#2ac3de" } },
          { "scope": "variable", "settings": { "foreground": "#c0caf5" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#89ddff" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#73daca" } },
          { "scope": "invalid", "settings": { "foreground": "#f7768e" } },
        ],
      }`,
    },
    {
      name: "Nord",
      bg: "#2e3440",
      keyword: "#81a1c1",
      jsonc: `{
        "name": "Nord",
        "colors": {
          "editor.background": "#2e3440",
          "editor.foreground": "#d8dee9",
          "editor.selectionBackground": "#434c5e",
          "editor.lineHighlightBackground": "#3b4252",
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#81a1c1" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#88c0d0" } },
          { "scope": "string", "settings": { "foreground": "#a3be8c" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#b48ead" } },
          { "scope": "comment", "settings": { "foreground": "#616e88" } },
          { "scope": "entity.name.type", "settings": { "foreground": "#8fbcbb" } },
          { "scope": "variable", "settings": { "foreground": "#d8dee9" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#81a1c1" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#8fbcbb" } },
          { "scope": "invalid", "settings": { "foreground": "#bf616a" } },
        ],
      }`,
    },
    {
      name: "One Dark Pro",
      bg: "#282c34",
      keyword: "#c678dd",
      jsonc: `{
        "name": "One Dark Pro",
        "colors": {
          "editor.background": "#282c34",
          "editor.foreground": "#abb2bf",
          "editor.selectionBackground": "#3e4451",
          "editor.lineHighlightBackground": "#2c313c",
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#c678dd" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#61afef" } },
          { "scope": "string", "settings": { "foreground": "#98c379" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#d19a66" } },
          { "scope": "comment", "settings": { "foreground": "#5c6370" } },
          { "scope": "entity.name.type", "settings": { "foreground": "#e5c07b" } },
          { "scope": "variable", "settings": { "foreground": "#e06c75" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#56b6c2" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#d19a66" } },
          { "scope": "invalid", "settings": { "foreground": "#be5046" } },
        ],
      }`,
    },
    {
      name: "GitHub Light",
      bg: "#ffffff",
      keyword: "#cf222e",
      jsonc: `{
        "name": "GitHub Light",
        "colors": {
          "editor.background": "#ffffff",
          "editor.foreground": "#24292f",
          "editor.selectionBackground": "#0969da33",
          "editor.lineHighlightBackground": "#f6f8fa",
        },
        "tokenColors": [
          { "scope": "keyword", "settings": { "foreground": "#cf222e" } },
          { "scope": "entity.name.function", "settings": { "foreground": "#8250df" } },
          { "scope": "string", "settings": { "foreground": "#0a3069" } },
          { "scope": "constant.numeric", "settings": { "foreground": "#0550ae" } },
          { "scope": "comment", "settings": { "foreground": "#6e7781" } },
          { "scope": "entity.name.type", "settings": { "foreground": "#953800" } },
          { "scope": "variable", "settings": { "foreground": "#24292f" } },
          { "scope": "keyword.operator", "settings": { "foreground": "#0550ae" } },
          { "scope": "variable.other.property", "settings": { "foreground": "#116329" } },
          { "scope": "invalid", "settings": { "foreground": "#cf222e" } },
        ],
      }`,
    },
  ];

  it("parses Dracula, Tokyo Night, Nord, One Dark Pro, and GitHub Light JSONC cleanly across 14 roles", () => {
    for (const fixture of realThemeFixtures) {
      const decision = decideReferenceDraftApply(fixture.jsonc, referenceSeed);
      expect(decision.error, fixture.name).toBeNull();
      expect(decision.summary.isValid, fixture.name).toBe(true);
      expect(decision.summary.isActionable, fixture.name).toBe(true);
      expect(decision.parsed?.name, fixture.name).toBe(fixture.name);
      expect(decision.parsed?.ui.background, fixture.name).toBe(fixture.bg);
      expect(decision.parsed?.tokens.keyword.color, fixture.name).toBe(fixture.keyword);
      expect(decision.parsed?.ui.selection, fixture.name).toMatch(/^#[0-9a-f]{6}$/);
      expect(decision.parsed?.ui.activeLine, fixture.name).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("rejects non-object JSON roots and unterminated JSONC comments cleanly without crashing", () => {
    for (const invalid of ["null", "[]", "42", '"just a string"', '{"name":"x" /* unclosed']) {
      const decision = decideReferenceDraftApply(invalid, referenceSeed);
      expect(decision.parsed, invalid).toBeNull();
      expect(decision.error, invalid).toBe("invalid_json");
      expect(decision.summary.isValid, invalid).toBe(false);
    }
  });
});
