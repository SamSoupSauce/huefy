import { describe, expect, it } from "vitest";
import {
  autoFixThemeContrast,
  findMinimalContrastHex,
  getContrastRatio,
  hexToOklch,
} from "../../../src/shared/domain/colorEngine";
import { cloneTheme, defaultTheme, tokenKeys } from "../../../src/shared/model/models";

const angularHueDelta = (h1: number, h2: number) => {
  const diff = Math.abs(((h1 - h2 + 540) % 360) - 180);
  return diff;
};

describe("wcagAutoFix (D1)", () => {
  it("fixes low-contrast dark-theme tokens and foreground to WCAG AA (4.5:1) without mutating input", () => {
    const broken = cloneTheme(defaultTheme);
    broken.ui.background = "#0f141e";
    broken.ui.foreground = "#364152";
    broken.tokens.keyword.color = "#2a4468";
    broken.tokens.comment.color = "#2d3440";
    broken.tokens.error.color = "#6b1f29";

    const snapshot = JSON.stringify(broken);
    const result = autoFixThemeContrast(broken, "AA");

    expect(JSON.stringify(broken)).toBe(snapshot);
    expect(result.targetLevel).toBe("AA");
    expect(result.targetRatio).toBe(4.5);
    expect(result.allPass).toBe(true);
    expect(result.fixedCount).toBeGreaterThanOrEqual(4);
    expect(result.fixes).toHaveLength(1 + tokenKeys.length);

    expect(
      getContrastRatio(result.theme.ui.foreground, result.theme.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
    for (const key of tokenKeys) {
      const ratio = getContrastRatio(result.theme.tokens[key].color, result.theme.ui.background);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }

    const keywordFix = result.fixes.find((item) => item.role === "keyword");
    expect(keywordFix?.changed).toBe(true);
    expect(keywordFix?.beforeHex).toBe("#2a4468");
    expect(keywordFix?.afterRatio).toBeGreaterThanOrEqual(4.5);
    expect(keywordFix?.beforeRatio).toBeLessThan(4.5);
  });

  it("supports AAA (7.0:1) target and preserves OKLCH hue with minimal lightness shift", () => {
    const dark = cloneTheme(defaultTheme);
    dark.ui.background = "#0b1221";
    dark.tokens.string.color = "#4b7d69"; // green-teal hue, ~4:1 contrast

    const beforeOklch = hexToOklch(dark.tokens.string.color);
    const result = autoFixThemeContrast(dark, "AAA");

    expect(result.targetLevel).toBe("AAA");
    expect(result.targetRatio).toBe(7.0);
    expect(result.allPass).toBe(true);

    const afterHex = result.theme.tokens.string.color;
    const afterOklch = hexToOklch(afterHex);
    const afterRatio = getContrastRatio(afterHex, dark.ui.background);

    expect(afterRatio).toBeGreaterThanOrEqual(7.0);
    // Minimal shift: should not jump all the way to pure white when ~7.0-7.6 suffices
    expect(afterRatio).toBeLessThan(8.2);
    expect(angularHueDelta(beforeOklch.h, afterOklch.h)).toBeLessThan(8);
  });

  it("shifts lightness darker for light themes", () => {
    const light = cloneTheme(defaultTheme);
    light.ui.background = "#f8fafc";
    light.ui.foreground = "#94a3b8";
    light.tokens.keyword.color = "#93c5fd";
    light.tokens.comment.color = "#cbd5e1";

    const result = autoFixThemeContrast(light, "AA");

    expect(result.allPass).toBe(true);
    expect(hexToOklch(result.theme.tokens.keyword.color).l).toBeLessThan(hexToOklch("#93c5fd").l);
    expect(
      getContrastRatio(result.theme.tokens.keyword.color, light.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      getContrastRatio(result.theme.tokens.comment.color, light.ui.background),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("supports custom comment contrast floor and respectLocks option", () => {
    const theme = cloneTheme(defaultTheme);
    theme.ui.background = "#101622";
    theme.tokens.comment.color = "#627082"; // ~3.6:1 (passes 3.0, fails 4.5)
    theme.tokens.keyword.color = "#2a4468";
    theme.tokens.keyword.locked = true;

    const relaxed = autoFixThemeContrast(theme, {
      level: "AA",
      commentMinRatio: 3.0,
      respectLocks: true,
    });

    const commentFix = relaxed.fixes.find((f) => f.role === "comment");
    const keywordFix = relaxed.fixes.find((f) => f.role === "keyword");

    expect(commentFix?.changed).toBe(false);
    expect(keywordFix?.changed).toBe(false);
    expect(relaxed.theme.tokens.keyword.color).toBe("#2a4468");
    expect(relaxed.allPass).toBe(false);
  });

  it("leaves already compliant themes untouched with fixedCount=0", () => {
    const firstPass = autoFixThemeContrast(defaultTheme, "AA");
    const secondPass = autoFixThemeContrast(firstPass.theme, "AA");

    expect(secondPass.fixedCount).toBe(0);
    expect(secondPass.allPass).toBe(true);
    expect(secondPass.fixes.every((fix) => !fix.changed)).toBe(true);
  });

  it("reports allPass=false honestly when target ratio is mathematically impossible on mid-gray", () => {
    const midGray = cloneTheme(defaultTheme);
    midGray.ui.background = "#7a7a7a"; // max contrast to white or black is ~4.3:1
    const result = autoFixThemeContrast(midGray, "AAA");

    expect(result.allPass).toBe(false);
    expect(findMinimalContrastHex("#7a7a7a", "#7a7a7a", 7.0)).toMatch(/^#(ffffff|000000)$/);
  });
});
