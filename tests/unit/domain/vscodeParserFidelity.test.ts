import {
  countVsCodeThemeRoles,
  hasConvertibleVsCodePalette,
} from "../../../src/shared/infra/vscodeParser";
import { describe, expect, it } from "vitest";
import {
  buildFineTuneSettingsPatch,
  classifySemanticTokenRule,
  classifyTextMateScope,
  parseVsCodeJsonc,
  parseVsCodeTheme,
  parseVsCodeThemeValue,
  stripJsoncCommentsAndTrailingCommas,
} from "../../../src/shared/infra/vscode";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

describe("VS Code parser fidelity (B4)", () => {
  it("counts valid UI and syntax roles once, even across overlapping semantic and TextMate rules", () => {
    const document = {
      colors: {
        "editor.background": "#abc",
        "editor.selectionBackground": "#3456",
        "editor.lineHighlightBackground": "transparent",
      },
      tokenColors: [
        {
          scope: ["keyword, keyword.operator", "keyword.control"],
          settings: { foreground: "#ff9900" },
        },
        { scope: "variable", settings: { foreground: "invalid" } },
        null,
      ],
      semanticTokenColors: {
        operator: "#fff",
        "method.static:typescript": { foreground: " #aabbccdd " },
        string: { bold: true },
      },
    };
    expect(countVsCodeThemeRoles(document)).toBe(5);
    expect(hasConvertibleVsCodePalette(document)).toBe(true);
    for (const raw of [
      null,
      [],
      {},
      { colors: { "editor.background": "invalid" } },
      { tokenColors: [null] },
    ]) {
      expect(countVsCodeThemeRoles(raw)).toBe(0);
      expect(hasConvertibleVsCodePalette(raw)).toBe(false);
    }
  });

  it("classifies keyword.operator BEFORE generic keyword rules regardless of order", () => {
    expect(classifyTextMateScope("keyword.operator")).toBe("operator");
    expect(classifyTextMateScope("keyword.operator.arithmetic")).toBe("operator");
    expect(classifyTextMateScope("keyword.control")).toBe("keyword");
    expect(classifyTextMateScope("entity.name.class")).toBe("type");

    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeTheme(
      JSON.stringify({
        name: "Operator Precedence",
        tokenColors: [
          { scope: "keyword.control", settings: { foreground: "#569cd6" } },
          { scope: "keyword.operator", settings: { foreground: "#ff9900" } },
          { scope: "keyword.operator.logical, meta.operator", settings: { foreground: "#ffaa11" } },
        ],
      }),
      current,
    );

    expect(parsed.tokens.keyword.color).toBe("#569cd6");
    expect(parsed.tokens.operator.color).toBe("#ffaa11");
  });

  it("parses semantic token rules for BOTH object form, direct string form, and qualified modifiers", () => {
    expect(classifySemanticTokenRule("operator")).toBe("operator");
    expect(classifySemanticTokenRule("method")).toBe("function");
    expect(classifySemanticTokenRule("method.static:typescript")).toBe("function");
    expect(classifySemanticTokenRule("property.readonly")).toBe("property");
    expect(classifySemanticTokenRule("struct.declaration")).toBe("type");
    expect(classifySemanticTokenRule("enumMember")).toBe("number");

    const current = cloneTheme(defaultTheme);
    const parsed = parseVsCodeThemeValue(
      {
        name: "Mixed Semantic",
        semanticTokenColors: {
          keyword: "#c678dd",
          string: { foreground: "#98c379" },
          operator: "#56b6c2",
          "function.declaration:typescript": { foreground: "#61afef", bold: true },
          "property.readonly": "#e06c75",
          variable: "#abb2bf",
        },
      },
      current,
    );

    expect(parsed.tokens.keyword.color).toBe("#c678dd");
    expect(parsed.tokens.string.color).toBe("#98c379");
    expect(parsed.tokens.operator.color).toBe("#56b6c2");
    expect(parsed.tokens.function.color).toBe("#61afef");
    expect(parsed.tokens.property.color).toBe("#e06c75");
    expect(parsed.tokens.variable.color).toBe("#abb2bf");
  });

  it("prevents same-RGB/same-HEX collisions by binding strictly by explicit role key", () => {
    const current = cloneTheme(defaultTheme);
    const sharedHex = "#9cdcfe";
    const parsed = parseVsCodeThemeValue(
      {
        name: "Shared HEX Roles",
        colors: {
          "editor.foreground": sharedHex,
          "editor.background": "#1e1e1e",
        },
        tokenColors: [
          { scope: "variable", settings: { foreground: sharedHex } },
          { scope: "variable.other.property", settings: { foreground: sharedHex } },
          { scope: "keyword.operator", settings: { foreground: sharedHex } },
        ],
      },
      current,
    );

    expect(parsed.ui.foreground).toBe(sharedHex);
    expect(parsed.tokens.variable.color).toBe(sharedHex);
    expect(parsed.tokens.property.color).toBe(sharedHex);
    expect(parsed.tokens.operator.color).toBe(sharedHex);

    // Editing ONLY `property` must NEVER affect `variable`, `operator`, or `ui.foreground`.
    const edited = cloneTheme(parsed);
    edited.tokens.property.color = "#44ddaa";

    const patch = buildFineTuneSettingsPatch(parsed, edited);
    expect(patch["workbench.colorCustomizations"]).toBeUndefined();
    expect(patch["editor.tokenColorCustomizations"]?.textMateRules).toHaveLength(1);
    expect(patch["editor.tokenColorCustomizations"]?.textMateRules[0]?.settings.foreground).toBe(
      "#44ddaa",
    );
    expect(patch["editor.semanticTokenColorCustomizations"]?.rules).toEqual({
      property: { foreground: "#44ddaa" },
    });
  });

  it("parses JSONC with BOM, line/block comments, and trailing commas without mangling URLs or globs in strings", () => {
    const jsonc = `\uFEFF{
      // Theme schema with protocol slashes that must NEVER be stripped
      "$schema": "vscode://schemas/color-theme",
      "homepage": "https://huefy.tech/docs//themes?a=1&b=/*keep*/",
      "escapedNote": "quote \\"https://example.com//path\\" and \\\\",
      /* Block comment before name */
      "name": "Tokyo Night JSONC",
      "colors": {
        "editor.background": "#1a1b26", // trailing comment
        "editor.foreground": "#c0caf5",
        "editor.selectionBackground": "#283457",
        "editor.lineHighlightBackground": "#292e42", // trailing comma before close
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
    }`;

    const decoded = parseVsCodeJsonc(jsonc) as Record<string, unknown>;
    expect(decoded["$schema"]).toBe("vscode://schemas/color-theme");
    expect(decoded.homepage).toBe("https://huefy.tech/docs//themes?a=1&b=/*keep*/");
    expect(decoded.escapedNote).toBe('quote "https://example.com//path" and \\');

    const parsed = parseVsCodeTheme(jsonc, cloneTheme(defaultTheme));
    expect(parsed.name).toBe("Tokyo Night JSONC");
    expect(parsed.ui.background).toBe("#1a1b26");
    expect(parsed.ui.foreground).toBe("#c0caf5");
    expect(parsed.ui.selection).toBe("#283457");
    expect(parsed.ui.activeLine).toBe("#292e42");
    expect(parsed.tokens.keyword.color).toBe("#bb9af7");
    expect(parsed.tokens.function.color).toBe("#7aa2f7");
    expect(parsed.tokens.string.color).toBe("#9ece6a");
    expect(parsed.tokens.number.color).toBe("#ff9e64");
    expect(parsed.tokens.comment.color).toBe("#565f89");
    expect(parsed.tokens.type.color).toBe("#2ac3de");
    expect(parsed.tokens.variable.color).toBe("#c0caf5");
    expect(parsed.tokens.operator.color).toBe("#89ddff");
    expect(parsed.tokens.property.color).toBe("#73daca");
    expect(parsed.tokens.error.color).toBe("#f7768e");
  });

  it("rejects unterminated block comments and double trailing commas cleanly", () => {
    expect(() => stripJsoncCommentsAndTrailingCommas('{"name": "Bad" /* unclosed')).toThrow(
      SyntaxError,
    );
    expect(() => parseVsCodeJsonc('{"colors": {"a": "#111111",,}}')).toThrow();

    const current = cloneTheme(defaultTheme);
    const fallback = parseVsCodeTheme('{"name": "Bad" /* unclosed', current);
    expect(fallback.ui).toEqual(current.ui);
    expect(fallback.tokens).toEqual(current.tokens);
  });

  it("composites 8-digit translucent selection/activeLine hexes over editor.background", () => {
    const githubLight = parseVsCodeTheme(
      JSON.stringify({
        name: "GitHub Light Default",
        colors: {
          "editor.background": "#ffffff",
          "editor.foreground": "#1f2328",
          "editor.selectionBackground": "#0969da33",
          "editor.lineHighlightBackground": "#eaeef280",
        },
        tokenColors: [
          { scope: "keyword", settings: { foreground: "#cf222e" } },
          { scope: "entity.name.function", settings: { foreground: "#8250df" } },
        ],
      }),
      cloneTheme(defaultTheme),
    );

    expect(githubLight.ui.background).toBe("#ffffff");
    expect(githubLight.ui.foreground).toBe("#1f2328");
    expect(githubLight.ui.selection).not.toBe("#0969da");
    expect(githubLight.ui.selection).toMatch(/^#[cdef][0-9a-f]{5}$/i);
    expect(githubLight.ui.activeLine).toMatch(/^#f[0-9a-f]{5}$/i);
    expect(githubLight.tokens.keyword.color).toBe("#cf222e");
    expect(githubLight.tokens.function.color).toBe("#8250df");
  });

  it("rejects malformed leading or double commas like {,}, [,], and [1,,] in JSONC", () => {
    expect(() => parseVsCodeJsonc("{,}")).toThrow(SyntaxError);
    expect(() => parseVsCodeJsonc("[,]")).toThrow(SyntaxError);
    expect(() => parseVsCodeJsonc("[1,,]")).toThrow(SyntaxError);
    expect(() => parseVsCodeJsonc("{/* comment */,}")).toThrow(SyntaxError);
    expect(() => parseVsCodeJsonc('{"a": 1,,}')).toThrow(SyntaxError);
    // Valid trailing commas remain accepted
    expect(parseVsCodeJsonc('{"a": [1, 2,],}')).toEqual({ a: [1, 2] });
  });
});
