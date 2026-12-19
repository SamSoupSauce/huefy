import { deriveAnsiPalette, type AnsiPalette } from "@/shared/domain/ansiPalette";
import { getContrastRatio } from "@/shared/domain/colorMath";
import type { Theme } from "@/shared/model/models";

type AnsiSwatchKey =
  | "black"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "magenta"
  | "cyan"
  | "white"
  | "brightBlack"
  | "brightRed"
  | "brightGreen"
  | "brightYellow"
  | "brightBlue"
  | "brightMagenta"
  | "brightCyan"
  | "brightWhite";

export type AnsiSwatchItem = {
  readonly index: number;
  readonly key: AnsiSwatchKey;
  readonly label: string;
  readonly group: "normal" | "bright";
};

export const ANSI_SWATCH_ITEMS: readonly AnsiSwatchItem[] = Object.freeze([
  { index: 0, key: "black", label: "Black", group: "normal" },
  { index: 1, key: "red", label: "Red", group: "normal" },
  { index: 2, key: "green", label: "Green", group: "normal" },
  { index: 3, key: "yellow", label: "Yellow", group: "normal" },
  { index: 4, key: "blue", label: "Blue", group: "normal" },
  { index: 5, key: "magenta", label: "Magenta", group: "normal" },
  { index: 6, key: "cyan", label: "Cyan", group: "normal" },
  { index: 7, key: "white", label: "White", group: "normal" },
  { index: 8, key: "brightBlack", label: "Bright Black", group: "bright" },
  { index: 9, key: "brightRed", label: "Bright Red", group: "bright" },
  { index: 10, key: "brightGreen", label: "Bright Green", group: "bright" },
  { index: 11, key: "brightYellow", label: "Bright Yellow", group: "bright" },
  { index: 12, key: "brightBlue", label: "Bright Blue", group: "bright" },
  { index: 13, key: "brightMagenta", label: "Bright Magenta", group: "bright" },
  { index: 14, key: "brightCyan", label: "Bright Cyan", group: "bright" },
  { index: 15, key: "brightWhite", label: "Bright White", group: "bright" },
]);

const ANSI_CHROMATIC_KEYS: readonly AnsiSwatchKey[] = Object.freeze([
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
]);

export const resolveCursorTextColor = (background: string, cursor: string): string => {
  if (getContrastRatio(background, cursor) >= 4.5) {
    return background;
  }
  const whiteRatio = getContrastRatio("#ffffff", cursor);
  const blackRatio = getContrastRatio("#000000", cursor);
  return whiteRatio >= blackRatio ? "#ffffff" : "#000000";
};

export const getMinChromaticContrast = (ansi: AnsiPalette): number => {
  let min = Infinity;
  for (const key of ANSI_CHROMATIC_KEYS) {
    const ratio = getContrastRatio(ansi[key], ansi.background);
    if (ratio < min) min = ratio;
  }
  return Number.isFinite(min) ? min : 0;
};

export const buildTerminalCssVariables = (
  theme: Theme,
  palette: AnsiPalette = deriveAnsiPalette(theme),
): Record<string, string> => ({
  "--term-bg": palette.background,
  "--term-fg": palette.foreground,
  "--term-cursor": palette.cursor,
  "--term-cursor-text": resolveCursorTextColor(palette.background, palette.cursor),
  "--term-selection": theme.ui.selection,
  "--term-ansi-0": palette.black,
  "--term-ansi-1": palette.red,
  "--term-ansi-2": palette.green,
  "--term-ansi-3": palette.yellow,
  "--term-ansi-4": palette.blue,
  "--term-ansi-5": palette.magenta,
  "--term-ansi-6": palette.cyan,
  "--term-ansi-7": palette.white,
  "--term-ansi-8": palette.brightBlack,
  "--term-ansi-9": palette.brightRed,
  "--term-ansi-10": palette.brightGreen,
  "--term-ansi-11": palette.brightYellow,
  "--term-ansi-12": palette.brightBlue,
  "--term-ansi-13": palette.brightMagenta,
  "--term-ansi-14": palette.brightCyan,
  "--term-ansi-15": palette.brightWhite,
});
