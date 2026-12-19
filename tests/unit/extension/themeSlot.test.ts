import { describe, expect, it } from "vitest";

import type { ThemePayload } from "../../../extensions/vscode/src/protocol/stateGuards";
import {
  HUEFY_THEME_LABEL,
  buildSlotThemeJson,
  inferThemeType,
} from "../../../extensions/vscode/src/themeArtifacts/themeSlot";

const makePayload = (overrides: Partial<ThemePayload> = {}): ThemePayload => ({
  "workbench.colorCustomizations": {
    "editor.background": "#0b1221",
    "editor.foreground": "#dfe8f5",
  },
  "editor.tokenColorCustomizations": {
    textMateRules: [{ scope: ["keyword"], settings: { foreground: "#7cd4c6" } }],
  },
  "editor.semanticTokenColorCustomizations": {
    enabled: true,
    rules: { keyword: { foreground: "#7cd4c6" } },
  },
  "editor.fontFamily": undefined,
  "editor.fontSize": undefined,
  "editor.lineHeight": undefined,
  "editor.fontLigatures": undefined,
  "terminal.integrated.fontFamily": undefined,
  "terminal.integrated.fontSize": undefined,
  "terminal.integrated.lineHeight": undefined,
  ...overrides,
});

describe("buildSlotThemeJson", () => {
  it("rebuilds a full selectable theme from the apply payload", () => {
    const theme = buildSlotThemeJson(makePayload());

    expect(theme.name).toBe(HUEFY_THEME_LABEL);
    expect(theme.semanticHighlighting).toBe(true);
    expect(theme.colors["editor.background"]).toBe("#0b1221");
    expect(theme.tokenColors).toEqual([
      { scope: ["keyword"], settings: { foreground: "#7cd4c6" } },
    ]);
    expect(theme.semanticTokenColors).toEqual({ keyword: { foreground: "#7cd4c6" } });
  });

  it("accepts a custom theme name", () => {
    expect(buildSlotThemeJson(makePayload(), "My Theme").name).toBe("My Theme");
  });

  it("falls back to empty tokenColors / semanticTokenColors when missing", () => {
    const theme = buildSlotThemeJson(
      makePayload({
        "editor.tokenColorCustomizations": {},
        "editor.semanticTokenColorCustomizations": {},
      }),
    );
    expect(theme.tokenColors).toEqual([]);
    expect(theme.semanticTokenColors).toEqual({});
  });

  it("infers dark vs light from the editor background luminance", () => {
    expect(inferThemeType("#0b1221")).toBe("dark");
    expect(inferThemeType("#fafafa")).toBe("light");
    expect(inferThemeType("#fff")).toBe("light");
    expect(inferThemeType(undefined)).toBe("dark");
    expect(inferThemeType("not-a-color")).toBe("dark");
  });

  it("derives type from background inside buildSlotThemeJson", () => {
    const light = buildSlotThemeJson(
      makePayload({
        "workbench.colorCustomizations": { "editor.background": "#ffffff" },
      }),
    );
    expect(light.type).toBe("light");
  });
});
