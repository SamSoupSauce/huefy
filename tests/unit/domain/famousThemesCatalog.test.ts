import { describe, expect, it } from "vitest";
import { detectThemeAppearance, getContrastRatio } from "../../../src/shared/domain/colorEngine";
import {
  countVsCodeThemeRoles,
  parseVsCodeJsonc,
  parseVsCodeTheme,
} from "../../../src/shared/infra/vscodeParser";
import {
  famousThemes,
  filterFamousThemes,
  resolveFamousThemeId,
} from "../../../src/shared/model/famousThemes";
import {
  famousThemeNoteMessageKey,
  LOCALE_OPTIONS,
  translate,
} from "../../../src/shared/model/i18n";
import { defaultTheme } from "../../../src/shared/model/models";

describe("curated MIT starter theme catalog", () => {
  it("preserves the 4 original starter theme IDs first for backward compatibility", () => {
    expect(famousThemes.slice(0, 4).map((theme) => theme.id)).toEqual([
      "vscode-dark-plus",
      "dracula",
      "one-dark-pro",
      "nord",
    ]);
  });

  it("ships 20-30 strictly MIT-licensed Dark and Light starter themes with zero commercial pro themes", () => {
    expect(famousThemes.length).toBeGreaterThanOrEqual(20);
    expect(famousThemes.length).toBeLessThanOrEqual(30);

    const darkThemes = famousThemes.filter((theme) => theme.appearance === "dark");
    const lightThemes = famousThemes.filter((theme) => theme.appearance === "light");
    expect(darkThemes.length).toBeGreaterThanOrEqual(16);
    expect(lightThemes.length).toBeGreaterThanOrEqual(6);

    const ids = new Set<string>();
    for (const entry of famousThemes) {
      expect(ids.has(entry.id), `duplicate id ${entry.id}`).toBe(false);
      ids.add(entry.id);
      expect(entry.license).toBe("MIT");
      expect(entry.label.toLowerCase()).not.toContain("monokai pro");
      expect(entry.label.toLowerCase()).not.toContain("dracula pro");
      expect(resolveFamousThemeId(entry.id)).toBe(entry.id);
    }
  });

  it("defines valid 14-role VS Code palettes with accurate appearance and AA foreground contrast", () => {
    for (const entry of famousThemes) {
      const parsedRaw = parseVsCodeJsonc(entry.json);
      expect(countVsCodeThemeRoles(parsedRaw), `${entry.id} roles`).toBe(14);

      const theme = parseVsCodeTheme(entry.json, defaultTheme);
      expect(detectThemeAppearance(theme), `${entry.id} appearance`).toBe(entry.appearance);
      const fgContrast = getContrastRatio(theme.ui.foreground, theme.ui.background);
      expect(
        fgContrast,
        `${entry.id} fg/bg contrast (${fgContrast.toFixed(2)})`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("filters starter themes by name, tags, diacritics and appearance", () => {
    expect(filterFamousThemes(famousThemes, "catppuccin").map((t) => t.id)).toEqual([
      "catppuccin-mocha",
      "catppuccin-macchiato",
      "catppuccin-frappe",
      "catppuccin-latte",
    ]);

    expect(filterFamousThemes(famousThemes, "tokyo").map((t) => t.id)).toEqual([
      "tokyo-night",
      "tokyo-night-storm",
      "tokyo-night-day",
    ]);

    // Diacritic normalization: "rose" matches "Rosé Pine", "frappe" matches "Frappé"
    expect(filterFamousThemes(famousThemes, "rose").map((t) => t.id)).toEqual([
      "rose-pine",
      "rose-pine-moon",
      "rose-pine-dawn",
    ]);
    expect(filterFamousThemes(famousThemes, "frappe").map((t) => t.id)).toEqual([
      "catppuccin-frappe",
    ]);

    expect(filterFamousThemes(famousThemes, "catppuccin light").map((t) => t.id)).toEqual([
      "catppuccin-latte",
    ]);
    expect(
      filterFamousThemes(famousThemes, "", "light").every((t) => t.appearance === "light"),
    ).toBe(true);
    expect(filterFamousThemes(famousThemes, "", "dark").every((t) => t.appearance === "dark")).toBe(
      true,
    );
    expect(filterFamousThemes(famousThemes, "nonexistent-xyz")).toEqual([]);
  });

  it.each(LOCALE_OPTIONS)(
    "searches the visible appearance labels and notes in $value",
    ({ value }) => {
      const dark = translate(value, "composer.appearanceDark");
      const light = translate(value, "composer.appearanceLight");
      expect(filterFamousThemes(famousThemes, dark)).toEqual(
        famousThemes.filter((theme) => theme.appearance === "dark"),
      );
      expect(filterFamousThemes(famousThemes, light)).toEqual(
        famousThemes.filter((theme) => theme.appearance === "light"),
      );
      expect(
        filterFamousThemes(famousThemes, `catppuccin ${light}`).map((theme) => theme.id),
      ).toEqual(["catppuccin-latte"]);
      for (const theme of famousThemes) {
        const key = famousThemeNoteMessageKey(theme.id);
        const note = translate(value, key);
        if (value !== "en") expect(note, key).not.toBe(translate("en", key));
        expect(filterFamousThemes(famousThemes, note), key).toContain(theme);
      }
    },
  );
});
