/**
 * iTerm2 theme exporter (.itermcolors)
 *
 * Generates an Apple XML 1.0 property list with sRGB float values (0–1).
 * Includes all 16 ANSI colors plus Background, Foreground, Cursor, Cursor Text,
 * Selection, Selected Text, and Bold colors.
 *
 * @see https://iterm2.com/documentation-preferences-profiles-colors.html
 */
import type { Theme } from "@/shared/model/models";
import { deriveAnsiPalette } from "@/shared/domain/ansiPalette";
import { isDarkColor } from "@/shared/domain/colorMath";
import {
  escapePlistXml,
  hexToRgbFloats,
  normalizeTerminalHex,
  pickContrastingCursorText,
} from "@/shared/infra/terminal/utils";

const colorEntry = (key: string, hex: string, fallback: string): string => {
  const { r, g, b } = hexToRgbFloats(hex, fallback);
  const safeKey = escapePlistXml(key);
  return `\t<key>${safeKey}</key>
\t<dict>
\t\t<key>Alpha Component</key>
\t\t<real>1</real>
\t\t<key>Blue Component</key>
\t\t<real>${b}</real>
\t\t<key>Color Space</key>
\t\t<string>sRGB</string>
\t\t<key>Green Component</key>
\t\t<real>${g}</real>
\t\t<key>Red Component</key>
\t\t<real>${r}</real>
\t</dict>`;
};

export const buildItermcolors = (theme: Theme): string => {
  const palette = deriveAnsiPalette(theme);
  const bg = normalizeTerminalHex(palette.background, "#0b1221");
  const fg = normalizeTerminalHex(palette.foreground, "#dfe8f5");
  const cursor = normalizeTerminalHex(palette.cursor, fg);
  const cursorText = pickContrastingCursorText(cursor, bg);
  const selectionBg = normalizeTerminalHex(theme.ui.selection, "#264f78");
  const boldColor = isDarkColor(bg) ? normalizeTerminalHex(palette.brightWhite, fg) : fg;

  const colorMap: readonly [string, string, string][] = [
    ["Ansi 0 Color", palette.black, bg],
    ["Ansi 1 Color", palette.red, "#ff6b6b"],
    ["Ansi 2 Color", palette.green, "#a8dadc"],
    ["Ansi 3 Color", palette.yellow, "#f7b731"],
    ["Ansi 4 Color", palette.blue, "#7cd4c6"],
    ["Ansi 5 Color", palette.magenta, "#ee5a6f"],
    ["Ansi 6 Color", palette.cyan, "#9cdcfe"],
    ["Ansi 7 Color", palette.white, fg],
    ["Ansi 8 Color", palette.brightBlack, "#6c757d"],
    ["Ansi 9 Color", palette.brightRed, "#ff6b6b"],
    ["Ansi 10 Color", palette.brightGreen, "#a8dadc"],
    ["Ansi 11 Color", palette.brightYellow, "#f7b731"],
    ["Ansi 12 Color", palette.brightBlue, "#7cd4c6"],
    ["Ansi 13 Color", palette.brightMagenta, "#ee5a6f"],
    ["Ansi 14 Color", palette.brightCyan, "#9cdcfe"],
    ["Ansi 15 Color", palette.brightWhite, fg],
    ["Background Color", bg, bg],
    ["Bold Color", boldColor, fg],
    ["Cursor Color", cursor, fg],
    ["Cursor Text Color", cursorText, cursorText],
    ["Foreground Color", fg, fg],
    ["Selected Text Color", fg, fg],
    ["Selection Color", selectionBg, "#264f78"],
  ];

  const entries = colorMap
    .map(([label, hexValue, fallback]) => colorEntry(label, hexValue, fallback))
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${entries}
</dict>
</plist>
`;
};
