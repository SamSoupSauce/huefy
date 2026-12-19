export type SurfaceAppearance = "dark" | "light";

export type SurfaceUiPalette = {
  background: string;
  foreground: string;
  selection: string;
  activeLine: string;
};

export type SurfaceUiKey = keyof SurfaceUiPalette;

/**
 * Default editor surface colors for dark and light appearances.
 */
export const SURFACE_DEFAULTS: Readonly<Record<SurfaceAppearance, Readonly<SurfaceUiPalette>>> =
  Object.freeze({
    dark: Object.freeze({
      background: "#121418",
      foreground: "#dde1e7",
      selection: "#262a31",
      activeLine: "#181b20",
    }),
    light: Object.freeze({
      background: "#ffffff",
      foreground: "#14171c",
      selection: "#dde5f2",
      activeLine: "#f5f7fa",
    }),
  });

export const getSurfaceDefaults = (appearance: SurfaceAppearance): SurfaceUiPalette => ({
  ...SURFACE_DEFAULTS[appearance],
});

export const normalizeUnlockedSurfaceUi = (
  appearance: SurfaceAppearance,
  lockedColors: Partial<Record<SurfaceUiKey, string | undefined>> = {},
): SurfaceUiPalette => {
  const defaults = SURFACE_DEFAULTS[appearance];
  return {
    background: lockedColors.background ?? defaults.background,
    foreground: lockedColors.foreground ?? defaults.foreground,
    selection: lockedColors.selection ?? defaults.selection,
    activeLine: lockedColors.activeLine ?? defaults.activeLine,
  };
};
