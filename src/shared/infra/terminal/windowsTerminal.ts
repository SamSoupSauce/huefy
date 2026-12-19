/**
 * Windows Terminal theme exporter (.json)
 *
 * Generates a JSON color scheme compatible with Windows Terminal settings.
 *
 * @see https://learn.microsoft.com/en-us/windows/terminal/customize-settings/color-schemes
 */
import type { Theme } from "@/shared/model/models";
import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { normalizeTerminalHex, toSingleLineCommentLabel } from "@/shared/infra/terminal/utils";

export const buildWindowsTerminalJson = (theme: Theme): string => {
  const p = deriveAnsiPalette(theme);
  const bg = normalizeTerminalHex(p.background, "#0b1221");
  const fg = normalizeTerminalHex(p.foreground, "#dfe8f5");
  const cursor = normalizeTerminalHex(p.cursor, fg);

  const scheme = {
    name: toSingleLineCommentLabel(theme.name) || "Huefy Theme",
    background: bg,
    foreground: fg,
    cursorColor: cursor,
    selectionBackground: normalizeTerminalHex(theme.ui.selection, "#264f78"),
    black: normalizeTerminalHex(p.black, bg),
    red: normalizeTerminalHex(p.red, "#ff6b6b"),
    green: normalizeTerminalHex(p.green, "#a8dadc"),
    yellow: normalizeTerminalHex(p.yellow, "#f7b731"),
    blue: normalizeTerminalHex(p.blue, "#7cd4c6"),
    purple: normalizeTerminalHex(p.magenta, "#ee5a6f"),
    cyan: normalizeTerminalHex(p.cyan, "#9cdcfe"),
    white: normalizeTerminalHex(p.white, fg),
    brightBlack: normalizeTerminalHex(p.brightBlack, "#6c757d"),
    brightRed: normalizeTerminalHex(p.brightRed, "#ff6b6b"),
    brightGreen: normalizeTerminalHex(p.brightGreen, "#a8dadc"),
    brightYellow: normalizeTerminalHex(p.brightYellow, "#f7b731"),
    brightBlue: normalizeTerminalHex(p.brightBlue, "#7cd4c6"),
    brightPurple: normalizeTerminalHex(p.brightMagenta, "#ee5a6f"),
    brightCyan: normalizeTerminalHex(p.brightCyan, "#9cdcfe"),
    brightWhite: normalizeTerminalHex(p.brightWhite, fg),
  };

  return JSON.stringify(scheme, null, 2) + "\n";
};
