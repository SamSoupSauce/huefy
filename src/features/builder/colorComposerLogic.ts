import { recipeToPalette, type RecipeRole } from "@/shared/domain/themeRecipe";
import { clampHue, getContrastRatio, hexToOklch, oklchToHex } from "@/shared/domain/colorEngine";
import { SURFACE_DEFAULTS } from "@/shared/model/surfaceDefaults";
import { getRelativeLuminance, oklchToGamutHex, type OklchColor } from "@/shared/domain/colorMath";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import { tokenMessageKey, type MessageKey } from "@/shared/model/i18n";
import type { ThemeAppearance } from "@/shared/model/models";

export const getQuickSwatches = (swatches: string[]) => [
  swatches[0],
  swatches[1] ?? swatches[0],
  swatches[2] ?? swatches[0],
  swatches[3] ?? swatches[1] ?? swatches[0],
];

export const wcagContrast = getContrastRatio;

export type WcagMilestone = "AAA" | "AA" | "Large" | "Fail";

export const getWcagMilestone = (ratio: number): WcagMilestone => {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "Large";
  return "Fail";
};

export const inferAppearanceFromPalette = (palette: ComposerPalette): ThemeAppearance =>
  getRelativeLuminance(palette.background) > 0.4 ? "light" : "dark";

export const palettesEqual = (left: ComposerPalette, right: ComposerPalette) =>
  (Object.keys(left) as Array<keyof ComposerPalette>).every(
    (key) => left[key].toLowerCase() === right[key].toLowerCase(),
  );

export const getColorChips = (
  palette: ComposerPalette,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
): Array<{ key: RecipeRole; label: string; color: string }> => [
  { key: "background", label: t("quick.background"), color: palette.background },
  { key: "foreground", label: t("quick.foreground"), color: palette.foreground },
  { key: "selection", label: t("uiBase.selection"), color: palette.selection },
  { key: "activeLine", label: t("uiBase.activeLine"), color: palette.activeLine },
  { key: "keyword", label: t(tokenMessageKey("keyword")), color: palette.keyword },
  { key: "function", label: t(tokenMessageKey("function")), color: palette.function },
  { key: "string", label: t(tokenMessageKey("string")), color: palette.string },
  { key: "number", label: t(tokenMessageKey("number")), color: palette.number },
  { key: "comment", label: t(tokenMessageKey("comment")), color: palette.comment },
  { key: "type", label: t(tokenMessageKey("type")), color: palette.type },
  { key: "variable", label: t(tokenMessageKey("variable")), color: palette.variable },
  { key: "operator", label: t(tokenMessageKey("operator")), color: palette.operator },
  { key: "property", label: t(tokenMessageKey("property")), color: palette.property },
  { key: "error", label: t(tokenMessageKey("error")), color: palette.error },
];

export function hueToComposerPoint(hue: number, radius = 0.7) {
  const normalized = ((hue % 360) + 360) % 360;
  const r = Math.max(0, Math.min(1, radius)) * 50;
  const radians = (normalized * Math.PI) / 180;
  return {
    x: Math.round(50 + Math.sin(radians) * r),
    y: Math.round(50 - Math.cos(radians) * r),
  };
}

/**
 * Single source of truth for mapping any active role hex color to its true
 * OKLCH spherical coordinates on the Hue Orb (0deg top, clockwise).
 */
const ORB_FALLBACK_OKLCH: OklchColor = { l: 0.72, c: 0.12, h: 260 };
/** Orb radius 1 is OKLCH chroma 0.22; the visible bead stays inside [0.14, 0.84]. */
export const ORB_CHROMA_SCALE = 0.22;
const ORB_MIN_RADIUS = 0.14;
const ORB_MAX_RADIUS = 0.84;

export function hexToOrbPoint(
  hex: string,
  hueOverride?: number,
): {
  x: number;
  y: number;
  hue: number;
  lightness: number;
  chroma: number;
  radius: number;
} {
  const oklch = hexToOklch(hex, ORB_FALLBACK_OKLCH);
  // A keyboard-stepped role keeps its exact requested hue: 8-bit sRGB cannot
  // encode it, and near-neutral colors would otherwise read back a random hue.
  const hue = clampHue(hueOverride ?? oklch.h);
  const radius = Math.max(ORB_MIN_RADIUS, Math.min(ORB_MAX_RADIUS, oklch.c / ORB_CHROMA_SCALE));
  const radians = (hue * Math.PI) / 180;
  const r = radius * 50;
  return {
    x: Number((50 + Math.sin(radians) * r).toFixed(2)),
    y: Number((50 - Math.cos(radians) * r).toFixed(2)),
    hue,
    lightness: oklch.l,
    chroma: oklch.c,
    radius,
  };
}

/**
 * The requested OKLCH behind the role color last set from the keyboard. Reused
 * only while that exact hex is still the visible role color, so repeated steps
 * do not accumulate sRGB rounding and any outside edit starts from the new hex.
 */
export type RoleWheelEdit = { role: RecipeRole; hex: string; oklch: OklchColor };

export type RoleWheelStep =
  { kind: "hue"; deltaDegrees: number } | { kind: "radius"; deltaRadius: number };

export type RoleWheelStepResult =
  { status: "locked" } | { status: "changed" | "unchanged"; hex: string; edit: RoleWheelEdit };

const sameHex = (left: string, right: string) => left.toUpperCase() === right.toUpperCase();

export const resolveRoleWheelEdit = (
  role: RecipeRole,
  hex: string,
  edit: RoleWheelEdit | null,
): RoleWheelEdit | null => (edit && edit.role === role && sameHex(edit.hex, hex) ? edit : null);

/** Gamut reduction below this is a real cap, not 8-bit rounding. */
const GAMUT_CAP_TOLERANCE = 0.004;

/**
 * Keyboard steps on the orb edit only the active role, in its own OKLCH frame:
 * hue rotates by exactly `deltaDegrees`, radius moves chroma (vividness) by
 * `deltaRadius * ORB_CHROMA_SCALE` with lightness and hue held. The orb readout
 * shows this role's hue, so stepping it must never regenerate the palette from
 * a base hue, which is what made 183° jump to 158° and then 119°.
 * A locked role is never changed.
 */
export function stepRoleWheel(
  role: RecipeRole,
  hex: string,
  locked: boolean,
  edit: RoleWheelEdit | null,
  step: RoleWheelStep,
): RoleWheelStepResult {
  if (locked) return { status: "locked" };
  const actual = hexToOklch(hex, ORB_FALLBACK_OKLCH);
  const requested = resolveRoleWheelEdit(role, hex, edit)?.oklch ?? actual;
  let next: OklchColor;
  if (step.kind === "hue") {
    next = { ...requested, h: clampHue(requested.h + step.deltaDegrees) };
  } else {
    const maxChroma = ORB_MAX_RADIUS * ORB_CHROMA_SCALE;
    const target = actual.c + step.deltaRadius * ORB_CHROMA_SCALE;
    // Monotonic: up never lowers chroma, down never raises it.
    const c =
      step.deltaRadius >= 0
        ? Math.max(actual.c, Math.min(maxChroma, target))
        : Math.min(actual.c, Math.max(0, target));
    next = { ...requested, c };
  }
  const nextHex = oklchToGamutHex(next).toUpperCase();
  const reached = hexToOklch(nextHex, ORB_FALLBACK_OKLCH).c;
  const oklch =
    step.kind === "radius" && reached < next.c - GAMUT_CAP_TOLERANCE
      ? { ...next, c: reached }
      : next;
  return {
    status: sameHex(nextHex, hex) ? "unchanged" : "changed",
    hex: nextHex,
    edit: { role, hex: nextHex, oklch },
  };
}

export const moodFromRadius = (radius: number): "safe" | "bold" =>
  radius > 0.55 ? "bold" : "safe";

export const SEED_STRIDE = 0x9e3779b1;
export const DECK_HUE_FAN = [0, -22, 14, -11, 24, -30];

const clampUnit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const fitLightContrast = (
  targetL: number,
  chroma: number,
  hue: number,
  bg: string,
  minContrast: number,
) => {
  const initial = oklchToHex({ l: targetL, c: chroma, h: hue });
  if (getContrastRatio(initial, bg) >= minContrast) {
    return initial;
  }
  let lo = 0.24;
  let hi = targetL;
  let best = oklchToHex({ l: lo, c: chroma, h: hue });
  for (let step = 0; step < 14; step += 1) {
    const mid = (lo + hi) / 2;
    const candidate = oklchToHex({ l: mid, c: chroma, h: hue });
    if (getContrastRatio(candidate, bg) >= minContrast) {
      best = candidate;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best;
};

const liftLightSyntaxPalette = (
  palette: ComposerPalette,
  mood: "safe" | "bold",
): ComposerPalette => {
  const bg = SURFACE_DEFAULTS.light.background;
  const isBold = mood === "bold";

  const liftCore = (
    hex: string,
    lMin: number,
    lMax: number,
    cMin: number,
    cMax: number,
    minContrast: number,
  ) => {
    const oklch = hexToOklch(hex, { l: 0.46, c: 0.14, h: 240 });
    const l = clampUnit(lMin + (oklch.l - 0.14) * 0.28, lMin, lMax);
    const c = clampUnit(Math.max(oklch.c * (isBold ? 1.55 : 1.35), cMin), cMin, cMax);
    return fitLightContrast(l, c, oklch.h, bg, minContrast);
  };

  const liftNeutral = (
    hex: string,
    lMin: number,
    lMax: number,
    cMin: number,
    cMax: number,
    minContrast: number,
  ) => {
    const oklch = hexToOklch(hex, { l: 0.42, c: 0.02, h: 250 });
    const l = clampUnit(lMin + (oklch.l - 0.14) * 0.2, lMin, lMax);
    const c = clampUnit(oklch.c, cMin, cMax);
    return fitLightContrast(l, c, oklch.h, bg, minContrast);
  };

  return {
    ...palette,
    ...SURFACE_DEFAULTS.light,
    keyword: liftCore(palette.keyword, 0.45, 0.51, isBold ? 0.15 : 0.13, isBold ? 0.19 : 0.16, 4.7),
    function: liftCore(
      palette.function,
      0.45,
      0.51,
      isBold ? 0.14 : 0.12,
      isBold ? 0.18 : 0.16,
      4.7,
    ),
    string: liftCore(palette.string, 0.44, 0.5, isBold ? 0.14 : 0.12, isBold ? 0.17 : 0.15, 4.6),
    number: liftCore(palette.number, 0.45, 0.51, isBold ? 0.15 : 0.13, isBold ? 0.19 : 0.16, 4.7),
    type: liftCore(palette.type, 0.44, 0.5, isBold ? 0.14 : 0.12, isBold ? 0.18 : 0.16, 4.7),
    error: liftCore(palette.error, 0.46, 0.5, isBold ? 0.16 : 0.14, isBold ? 0.19 : 0.17, 4.8),
    comment: liftNeutral(palette.comment, 0.5, 0.54, 0.008, 0.032, 3.6),
    variable: liftNeutral(palette.variable, 0.24, 0.3, 0.01, 0.035, 10.0),
    operator: liftNeutral(palette.operator, 0.38, 0.44, 0.01, 0.04, 5.5),
    property: liftNeutral(palette.property, 0.35, 0.42, 0.04, 0.09, 6.5),
  };
};

export const generateComposerPalette = (
  hue: number,
  mood: "safe" | "bold",
  seed: number,
  targetAppearance: ThemeAppearance,
) => {
  const palette = recipeToPalette({ schema: 1, hue, mood, seed, appearance: targetAppearance });
  return targetAppearance === "light" ? liftLightSyntaxPalette(palette, mood) : palette;
};

export const getCandidateDisplayName = (hue: number, appearance: ThemeAppearance): string => {
  const h = ((hue % 360) + 360) % 360;
  if (h < 22 || h >= 342) return "Rose";
  if (h < 48) return "Ember";
  if (h < 84) return "Amber";
  if (h < 132) return "Moss";
  if (h < 178) return "Mint";
  if (h < 224) return "Glacier";
  if (h < 274) return appearance === "light" ? "Mineral" : "Ice";
  if (h < 315) return "Violet";
  return "Plum";
};
