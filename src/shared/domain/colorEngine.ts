// Keep the legacy import surface stable while the domain logic stays split by concern.
export type { OklchColor } from "@/shared/domain/colorMath";
export {
  adjustOklch,
  clampHue,
  enforceContrast,
  getContrastRatio,
  getWcagLevel,
  hexToOklch,
  hexToRgb01,
  isDarkColor,
  normalizeHex,
  oklchDistance,
  oklchToHex,
  rgb01ToHex,
} from "@/shared/domain/colorMath";
export { clampPercent } from "@/shared/domain/composerPalette";
export { applyGlobalAdjust, randomizeThemeWithHarmony } from "@/shared/domain/colorRandom";
export type { ReferenceSuggestionId } from "@/shared/domain/colorSuggestions";
export { buildReferenceSuggestionTheme } from "@/shared/domain/colorSuggestions";
export { autoFixThemeContrast, findMinimalContrastHex } from "@/shared/domain/wcagAutoFix";
export type { WcagTargetLevel } from "@/shared/domain/wcagAutoFix";
export {
  CRITICAL_SYNTAX_PAIRS,
  checkSyntaxColorConflicts,
} from "@/shared/domain/syntaxConflictCheck";
export { detectThemeAppearance, generatePairedTheme } from "@/shared/domain/themePairGenerator";
export {
  COLOR_BLIND_MODES,
  analyzeColorBlindConflicts,
  simulateColorBlindHex,
  simulateColorBlindTheme,
} from "@/shared/domain/colorBlindSim";
export type { ColorBlindMode } from "@/shared/domain/colorBlindSim";
