import type { ThemePayload } from "../protocol/stateGuards";

export const HUEFY_THEME_LABEL = "Huefy";
export const HUEFY_THEME_FILE = "themes/huefy-active-color-theme.json";

export type SlotThemeJson = {
  name: string;
  type: "dark" | "light";
  semanticHighlighting: true;
  colors: Record<string, unknown>;
  tokenColors: unknown[];
  semanticTokenColors: Record<string, unknown>;
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

// Relative luminance from a hex color; used only to pick dark vs light slot.
export const inferThemeType = (background: unknown): "dark" | "light" => {
  if (typeof background !== "string" || !HEX.test(background.trim())) return "dark";
  let hex = background.trim().slice(1);
  if (hex.length === 3 || hex.length === 4) {
    hex = hex
      .slice(0, 3)
      .split("")
      .map((c) => c + c)
      .join("");
  } else {
    hex = hex.slice(0, 6);
  }
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 0.4 ? "dark" : "light";
};

const asRecord = (value: unknown): Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

// Rebuild a full, selectable VS Code theme from the same payload the overlay path uses.
export const buildSlotThemeJson = (
  payload: ThemePayload,
  name: string = HUEFY_THEME_LABEL,
): SlotThemeJson => {
  const colors = asRecord(payload["workbench.colorCustomizations"]);
  const tokenCustomizations = asRecord(payload["editor.tokenColorCustomizations"]);
  const semanticCustomizations = asRecord(payload["editor.semanticTokenColorCustomizations"]);
  const textMateRules = Array.isArray(tokenCustomizations.textMateRules)
    ? tokenCustomizations.textMateRules
    : [];
  const semanticRules = asRecord(semanticCustomizations.rules);

  return {
    name,
    type: inferThemeType(colors["editor.background"]),
    semanticHighlighting: true,
    colors,
    tokenColors: textMateRules,
    semanticTokenColors: semanticRules,
  };
};
