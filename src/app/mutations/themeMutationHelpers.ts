import { withoutPortableSource, type Theme } from "@/shared/model/models";
import { applyGlobalAdjust } from "@/shared/domain/colorEngine";
import { parseVsCodeTheme } from "@/shared/infra/vscode";

export const buildUiColorThemePatch = (
  theme: Theme,
  key: keyof Theme["ui"],
  color: string,
): Theme => ({
  ...theme,
  ui: {
    ...theme.ui,
    [key]: color,
  },
});

export const buildTokenColorThemePatch = (
  theme: Theme,
  key: keyof Theme["tokens"],
  color: string,
): Theme => ({
  ...theme,
  tokens: {
    ...theme.tokens,
    [key]: {
      ...theme.tokens[key],
      color,
    },
  },
});

export const buildTypographyThemePatch = <Key extends keyof Theme["typography"]>(
  theme: Theme,
  key: Key,
  value: Theme["typography"][Key],
): Theme => ({
  ...theme,
  typography: {
    ...theme.typography,
    [key]: value,
  },
});

export const buildPopularThemePatch = (theme: Theme, raw: string): Theme =>
  withoutPortableSource(parseVsCodeTheme(raw, theme));

export const buildGlobalAdjustThemePatch = (theme: Theme, mode: "vivid" | "soft"): Theme => ({
  ...theme,
  tokens: applyGlobalAdjust(theme.tokens, theme.ui.background, mode),
});
