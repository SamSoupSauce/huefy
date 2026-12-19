import type { ComposerPalette } from "@/shared/domain/composerPalette";
import type { Theme, TokenKey } from "@/shared/model/models";

const buildUnlockedTokenPreview = (
  theme: Theme,
  key: TokenKey,
  color: string,
): Theme["tokens"][TokenKey] => {
  const current = theme.tokens[key];
  return {
    ...current,
    color: current.locked ? current.color : color,
  };
};

export const buildPreviewUiThemePatch = (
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

export const buildPreviewTokenThemePatch = (theme: Theme, key: TokenKey, color: string): Theme => ({
  ...theme,
  tokens: {
    ...theme.tokens,
    [key]: {
      ...theme.tokens[key],
      color,
    },
  },
});

export const buildPreviewPaletteThemePatch = (theme: Theme, palette: ComposerPalette): Theme => ({
  ...theme,
  ui: {
    ...theme.ui,
    background: palette.background,
    foreground: palette.foreground,
    selection: palette.selection,
    activeLine: palette.activeLine,
  },
  tokens: {
    ...theme.tokens,
    keyword: buildUnlockedTokenPreview(theme, "keyword", palette.keyword),
    function: buildUnlockedTokenPreview(theme, "function", palette.function),
    string: buildUnlockedTokenPreview(theme, "string", palette.string),
    number: buildUnlockedTokenPreview(theme, "number", palette.number),
    comment: buildUnlockedTokenPreview(theme, "comment", palette.comment),
    type: buildUnlockedTokenPreview(theme, "type", palette.type),
    variable: buildUnlockedTokenPreview(theme, "variable", palette.variable),
    operator: buildUnlockedTokenPreview(theme, "operator", palette.operator),
    property: buildUnlockedTokenPreview(theme, "property", palette.property),
    error: buildUnlockedTokenPreview(theme, "error", palette.error),
  },
});
