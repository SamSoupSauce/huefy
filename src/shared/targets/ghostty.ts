import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { getContrastRatio, normalizeHex } from "@/shared/domain/colorMath";
import { toFileBaseName } from "@/shared/infra/fileName";
import type { Theme } from "@/shared/model/models";

const sanitizeCommentLine = (input: string): string => {
  let cleaned = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    cleaned += code < 0x20 || code === 0x7f ? " " : input[i];
  }
  return cleaned.replace(/\s+/g, " ").trim() || "Huefy Theme";
};

const hex = (value: string, fallback: string) => normalizeHex(value, fallback);

export const getGhosttyFilename = (theme: Theme): string =>
  `${toFileBaseName(theme.name)}-ghostty.conf`;

/**
 * Shared Ghostty / libghostty color config builder used by Ghostty and cmux.
 * Every key conforms to `ghostty +validate-config`.
 */
export const buildGhosttyFormatConfig = (theme: Theme, headerLabel: string): string => {
  const palette = deriveAnsiPalette(theme);
  const bg = hex(palette.background, "#0b1221");
  const fg = hex(palette.foreground, "#dfe8f5");
  const cursor = hex(palette.cursor, fg);
  const cursorText =
    bg !== cursor && getContrastRatio(bg, cursor) >= 3
      ? bg
      : getContrastRatio("#ffffff", cursor) >= getContrastRatio("#000000", cursor)
        ? "#ffffff"
        : "#000000";
  const selectionBg = hex(theme.ui.selection, "#264f78");
  const selectionFg = fg;

  const ansi: readonly string[] = [
    hex(palette.black, bg),
    hex(palette.red, "#ff6b6b"),
    hex(palette.green, "#a8dadc"),
    hex(palette.yellow, "#f7b731"),
    hex(palette.blue, "#7cd4c6"),
    hex(palette.magenta, "#ee5a6f"),
    hex(palette.cyan, "#9cdcfe"),
    hex(palette.white, fg),
    hex(palette.brightBlack, "#6c757d"),
    hex(palette.brightRed, "#ff6b6b"),
    hex(palette.brightGreen, "#a8dadc"),
    hex(palette.brightYellow, "#f7b731"),
    hex(palette.brightBlue, "#7cd4c6"),
    hex(palette.brightMagenta, "#ee5a6f"),
    hex(palette.brightCyan, "#9cdcfe"),
    hex(palette.brightWhite, fg),
  ];

  const lines = [
    `# Huefy ${headerLabel} theme: ${sanitizeCommentLine(theme.name)}`,
    `background = ${bg}`,
    `foreground = ${fg}`,
    `cursor-color = ${cursor}`,
    `cursor-text = ${cursorText}`,
    `selection-background = ${selectionBg}`,
    `selection-foreground = ${selectionFg}`,
    ...ansi.map((color, index) => `palette = ${index}=${color}`),
  ];

  return `${lines.join("\n")}\n`;
};

/**
 * Generates a Ghostty terminal theme configuration from a Huefy Theme.
 */
export const buildGhosttyConfig = (theme: Theme): string =>
  buildGhosttyFormatConfig(theme, "Ghostty");
