import type { Theme } from "@/shared/model/models";
import { SURFACE_DEFAULTS } from "@/shared/model/surfaceDefaults";

export const pickThemeSwatches = (theme: Pick<Theme, "ui" | "tokens">) => [
  theme.ui.background,
  theme.ui.selection,
  theme.tokens.keyword.color,
  theme.tokens.string.color,
];

export const pickFamousThemeSwatches = (raw: string) => {
  try {
    const parsed = JSON.parse(raw) as {
      name?: string;
      colors?: Record<string, string>;
      tokenColors?: Array<{ settings?: { foreground?: string } }>;
    };
    const tokenColors =
      parsed.tokenColors
        ?.map((item) => item.settings?.foreground)
        .filter((color): color is string => Boolean(color))
        .slice(0, 2) ?? [];
    return [
      parsed.colors?.["editor.background"] ?? SURFACE_DEFAULTS.dark.background,
      parsed.colors?.["editor.selectionBackground"] ?? SURFACE_DEFAULTS.dark.selection,
      ...tokenColors,
    ].slice(0, 4);
  } catch {
    return [
      SURFACE_DEFAULTS.dark.background,
      SURFACE_DEFAULTS.dark.selection,
      "#8ab4f8",
      "#a3be8c",
    ];
  }
};

export const getFamousThemeName = (raw: string, fallback: string) => {
  try {
    const parsed = JSON.parse(raw) as { name?: string };
    return parsed.name?.trim() || fallback;
  } catch {
    return fallback;
  }
};

export type PinStripFadeState = "none" | "left" | "right" | "both";

export const resolvePinStripFadeState = (
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
): PinStripFadeState => {
  if (scrollWidth <= clientWidth + 1) return "none";
  const canLeft = scrollLeft > 1;
  const canRight = scrollLeft + clientWidth < scrollWidth - 1;
  if (canLeft && canRight) return "both";
  if (canLeft) return "left";
  if (canRight) return "right";
  return "none";
};
