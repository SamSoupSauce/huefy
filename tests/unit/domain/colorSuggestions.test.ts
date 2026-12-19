import { describe, expect, it, vi } from "vitest";

import { getContrastRatio } from "../../../src/shared/domain/colorMath";
import { buildReferenceSuggestionTheme } from "../../../src/shared/domain/colorSuggestions";
import { cloneTheme, defaultTheme, tokenKeys, type Theme } from "../../../src/shared/model/models";

const createLightTheme = (): Theme => ({
  ...cloneTheme(defaultTheme),
  name: "Huefy Light",
  ui: {
    background: "#f5f7fb",
    foreground: "#1b2430",
    selection: "#c9dcff",
    activeLine: "#e7edf7",
  },
});

const expectTokenContrastFloor = (theme: Theme) => {
  tokenKeys.forEach((key) => {
    const minimum = key === "comment" ? 3.2 : 4.5;
    expect(getContrastRatio(theme.tokens[key].color, theme.ui.background)).toBeGreaterThanOrEqual(
      minimum,
    );
  });
};

describe("colorSuggestions", () => {
  it("builds every suggestion without mutating the input theme", () => {
    const source = cloneTheme(defaultTheme);
    const snapshot = cloneTheme(source);

    const refined = buildReferenceSuggestionTheme(source, "refined");
    const cooler = buildReferenceSuggestionTheme(source, "cooler");
    const warmer = buildReferenceSuggestionTheme(source, "warmer");

    expect(source).toEqual(snapshot);
    expect(refined).not.toBe(source);
    expect(cooler).not.toBe(source);
    expect(warmer).not.toBe(source);
  });

  it("updates metadata and keeps contrast floors for dark themes", () => {
    vi.useFakeTimers();
    const source = cloneTheme(defaultTheme);
    vi.setSystemTime(new Date("2026-03-24T10:03:00Z"));

    for (const suggestionId of ["refined", "cooler", "warmer"] as const) {
      const next = buildReferenceSuggestionTheme(source, suggestionId);

      expect(next.meta.updatedAt).toBe(Date.now());
      expect(next.ui.foreground).not.toBe(source.ui.foreground);
      expect(getContrastRatio(next.ui.foreground, next.ui.background)).toBeGreaterThanOrEqual(7);
      expectTokenContrastFloor(next);
    }

    vi.useRealTimers();
  });

  it("keeps contrast floors and distinct backgrounds for light themes too", () => {
    const lightTheme = createLightTheme();
    const refined = buildReferenceSuggestionTheme(lightTheme, "refined");
    const cooler = buildReferenceSuggestionTheme(lightTheme, "cooler");
    const warmer = buildReferenceSuggestionTheme(lightTheme, "warmer");

    expect(refined.ui.background).not.toBe(lightTheme.ui.background);
    expect(cooler.ui.background).not.toBe(lightTheme.ui.background);
    expect(warmer.ui.background).not.toBe(lightTheme.ui.background);
    expect(new Set([refined.ui.background, cooler.ui.background, warmer.ui.background]).size).toBe(
      3,
    );

    expectTokenContrastFloor(refined);
    expectTokenContrastFloor(cooler);
    expectTokenContrastFloor(warmer);
  });
});
