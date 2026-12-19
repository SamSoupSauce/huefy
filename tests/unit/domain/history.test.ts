import { describe, expect, it } from "vitest";
import {
  isThemeVisualEqual,
  pushWithCap,
  resolveThemeMutation,
  resolveThemePreviewMutation,
} from "../../../src/app/history/history";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

describe("pushWithCap", () => {
  it("appends when capacity is not reached", () => {
    expect(pushWithCap([1, 2], 3, 5)).toEqual([1, 2, 3]);
  });

  it("drops oldest items when cap is exceeded", () => {
    expect(pushWithCap([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
  });

  it("returns empty array when cap is non-positive", () => {
    expect(pushWithCap([1, 2, 3], 4, 0)).toEqual([]);
    expect(pushWithCap([1, 2, 3], 4, -1)).toEqual([]);
  });

  it("compares themes by visual state only", () => {
    const left = cloneTheme(defaultTheme);
    const right = cloneTheme(defaultTheme);
    right.meta.updatedAt += 9999;

    expect(isThemeVisualEqual(left, right)).toBe(true);

    right.tokens.keyword.color = "#ffffff";
    expect(isThemeVisualEqual(left, right)).toBe(false);
  });

  it("treats theme name changes as visual changes", () => {
    const left = cloneTheme(defaultTheme);
    const right = cloneTheme(defaultTheme);
    right.name = "Renamed Theme";

    expect(isThemeVisualEqual(left, right)).toBe(false);
  });

  it("treats typography changes as visual changes", () => {
    const left = cloneTheme(defaultTheme);
    const right = cloneTheme(defaultTheme);
    right.typography.editorFontSize = 20;

    expect(isThemeVisualEqual(left, right)).toBe(false);
  });

  it("resolves updater mutation against current theme", () => {
    const current = cloneTheme(defaultTheme);
    const next = resolveThemeMutation(current, (theme) => ({
      ...theme,
      ui: {
        ...theme.ui,
        background: "#101010",
      },
    }));

    expect(next.ui.background).toBe("#101010");
    expect(next.tokens.keyword.color).toBe(current.tokens.keyword.color);
  });

  it("does not mutate current theme when updater mutates its input", () => {
    const current = cloneTheme(defaultTheme);
    const next = resolveThemeMutation(current, (theme) => {
      theme.ui.background = "#202020";
      return theme;
    });

    expect(next.ui.background).toBe("#202020");
    expect(current.ui.background).toBe(defaultTheme.ui.background);
  });

  it("returns cloned object for direct next theme input", () => {
    const current = cloneTheme(defaultTheme);
    const directNext = cloneTheme(defaultTheme);
    const next = resolveThemeMutation(current, directNext);

    expect(next).toEqual(directNext);
    expect(next).not.toBe(directNext);
  });

  it("isolates preview updater input from current theme mutation", () => {
    const current = cloneTheme(defaultTheme);
    const next = resolveThemePreviewMutation(current, (theme) => {
      theme.tokens.keyword.color = "#abcdef";
      return theme;
    });

    expect(next.tokens.keyword.color).toBe("#abcdef");
    expect(current.tokens.keyword.color).toBe(defaultTheme.tokens.keyword.color);
  });
});
