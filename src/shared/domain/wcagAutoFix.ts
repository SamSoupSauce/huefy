import type { Theme, TokenKey } from "@/shared/model/models";
import { cloneTheme, tokenKeys } from "@/shared/model/models";
import { getContrastRatio, hexToOklch, normalizeHex, oklchToHex } from "@/shared/domain/colorMath";

export type WcagTargetLevel = "AA" | "AAA";
type WcagFixRole = "foreground" | TokenKey;

type WcagAutoFixOptions = {
  level?: WcagTargetLevel;
  /** Optional contrast floor for comments (defaults to targetRatio: 4.5 for AA, 7.0 for AAA). */
  commentMinRatio?: number;
  /** When true, locked syntax tokens are kept unchanged. Defaults to false. */
  respectLocks?: boolean;
};

type WcagRoleFix = {
  role: WcagFixRole;
  beforeHex: string;
  afterHex: string;
  beforeRatio: number;
  afterRatio: number;
  changed: boolean;
};

type WcagAutoFixResult = {
  theme: Theme;
  targetLevel: WcagTargetLevel;
  targetRatio: number;
  fixes: WcagRoleFix[];
  fixedCount: number;
  allPass: boolean;
};

const WCAG_TARGET_RATIOS: Readonly<Record<WcagTargetLevel, number>> = Object.freeze({
  AA: 4.5,
  AAA: 7.0,
});

const BINARY_SEARCH_STEPS = 24;

type DirectionSolution = {
  hex: string;
  deltaL: number;
  chromaLoss: number;
  ratio: number;
};

const searchMinimalLightness = (
  startL: number,
  endL: number,
  chroma: number,
  hue: number,
  background: string,
  targetRatio: number,
): DirectionSolution | null => {
  const endpointHex = oklchToHex({ l: endL, c: chroma, h: hue });
  const endpointRatio = getContrastRatio(endpointHex, background);
  if (endpointRatio < targetRatio) {
    return null;
  }

  let low = 0;
  let high = 1;
  let bestHex = endpointHex;
  let bestL = endL;
  let bestRatio = endpointRatio;

  for (let step = 0; step < BINARY_SEARCH_STEPS; step += 1) {
    const mid = (low + high) / 2;
    const candidateL = startL + (endL - startL) * mid;
    const candidateHex = oklchToHex({ l: candidateL, c: chroma, h: hue });
    const candidateRatio = getContrastRatio(candidateHex, background);

    if (candidateRatio >= targetRatio) {
      bestHex = candidateHex;
      bestL = candidateL;
      bestRatio = candidateRatio;
      high = mid;
    } else {
      low = mid;
    }
  }

  return {
    hex: bestHex,
    deltaL: Math.abs(bestL - startL),
    chromaLoss: 0,
    ratio: bestRatio,
  };
};

const solveDirection = (
  startL: number,
  endL: number,
  chroma: number,
  hue: number,
  background: string,
  targetRatio: number,
): DirectionSolution | null => {
  const pureLightness = searchMinimalLightness(startL, endL, chroma, hue, background, targetRatio);
  if (pureLightness) return pureLightness;

  const achromaticHex = endL >= 0.5 ? "#ffffff" : "#000000";
  const achromaticRatio = getContrastRatio(achromaticHex, background);
  if (achromaticRatio < targetRatio) {
    return null;
  }

  // Pure L shift clipped in sRGB at high chroma: find the minimum chroma taper
  // that unlocks target contrast while preserving hue.
  let low = 0;
  let high = 1;
  let bestChroma = 0;
  let bestHex = achromaticHex;
  let bestRatio = achromaticRatio;

  for (let step = 0; step < BINARY_SEARCH_STEPS; step += 1) {
    const mid = (low + high) / 2;
    const candidateC = chroma * (1 - mid);
    const candidateHex = oklchToHex({ l: endL, c: candidateC, h: hue });
    const candidateRatio = getContrastRatio(candidateHex, background);

    if (candidateRatio >= targetRatio) {
      bestChroma = candidateC;
      bestHex = candidateHex;
      bestRatio = candidateRatio;
      high = mid;
    } else {
      low = mid;
    }
  }

  const refined = searchMinimalLightness(startL, endL, bestChroma, hue, background, targetRatio);
  if (refined) {
    return {
      ...refined,
      chromaLoss: Math.max(0, chroma - bestChroma),
    };
  }

  return {
    hex: bestHex,
    deltaL: Math.abs(endL - startL),
    chromaLoss: Math.max(0, chroma - bestChroma),
    ratio: bestRatio,
  };
};

/**
 * Minimally shifts OKLCH lightness (preserving hue and chroma whenever possible)
 * so the returned hex achieves at least `targetRatio` contrast against `background`.
 */
export const findMinimalContrastHex = (
  hex: string,
  background: string,
  targetRatio: number,
): string => {
  const bg = normalizeHex(background, "#0b1221");
  const normalized = normalizeHex(hex, "#dfe8f5");
  if (getContrastRatio(normalized, bg) >= targetRatio) {
    return normalized;
  }

  const { l, c, h } = hexToOklch(normalized, { l: 0.7, c: 0.08, h: 220 });
  const lighter = solveDirection(l, 1, c, h, bg, targetRatio);
  const darker = solveDirection(l, 0, c, h, bg, targetRatio);

  if (lighter && darker) {
    const lighterCost = lighter.deltaL + lighter.chromaLoss * 1.5;
    const darkerCost = darker.deltaL + darker.chromaLoss * 1.5;
    return lighterCost <= darkerCost ? lighter.hex : darker.hex;
  }

  if (lighter) return lighter.hex;
  if (darker) return darker.hex;

  // Mathematically unreachable target (e.g. AAA against mid-gray): pick highest contrast endpoint.
  const whiteRatio = getContrastRatio("#ffffff", bg);
  const blackRatio = getContrastRatio("#000000", bg);
  return whiteRatio >= blackRatio ? "#ffffff" : "#000000";
};

const normalizeOptions = (
  levelOrOptions: WcagTargetLevel | WcagAutoFixOptions,
): {
  targetLevel: WcagTargetLevel;
  targetRatio: number;
  commentMinRatio: number;
  respectLocks: boolean;
} => {
  if (typeof levelOrOptions === "string") {
    const targetRatio = WCAG_TARGET_RATIOS[levelOrOptions];
    return {
      targetLevel: levelOrOptions,
      targetRatio,
      commentMinRatio: targetRatio,
      respectLocks: false,
    };
  }

  const targetLevel = levelOrOptions.level ?? "AA";
  const targetRatio = WCAG_TARGET_RATIOS[targetLevel];
  const commentMinRatio =
    typeof levelOrOptions.commentMinRatio === "number" &&
    Number.isFinite(levelOrOptions.commentMinRatio) &&
    levelOrOptions.commentMinRatio > 1
      ? levelOrOptions.commentMinRatio
      : targetRatio;

  return {
    targetLevel,
    targetRatio,
    commentMinRatio,
    respectLocks: Boolean(levelOrOptions.respectLocks),
  };
};

/**
 * Pure, immutable WCAG contrast auto-fix for editor foreground and all 10 syntax tokens.
 */
export const autoFixThemeContrast = (
  theme: Theme,
  levelOrOptions: WcagTargetLevel | WcagAutoFixOptions = "AA",
): WcagAutoFixResult => {
  const { targetLevel, targetRatio, commentMinRatio, respectLocks } =
    normalizeOptions(levelOrOptions);

  const next = cloneTheme(theme);
  const bg = normalizeHex(next.ui.background, "#0b1221");
  const fixes: WcagRoleFix[] = [];
  let fixedCount = 0;
  let allPass = true;

  // 1. Editor foreground
  const fgBefore = normalizeHex(next.ui.foreground, "#dfe8f5");
  const fgBeforeRatio = getContrastRatio(fgBefore, bg);
  const fgAfter = findMinimalContrastHex(fgBefore, bg, targetRatio);
  const fgAfterRatio = getContrastRatio(fgAfter, bg);
  const fgChanged = fgAfter !== fgBefore;

  if (fgChanged) {
    next.ui.foreground = fgAfter;
    fixedCount += 1;
  }
  if (fgAfterRatio < targetRatio) {
    allPass = false;
  }
  fixes.push({
    role: "foreground",
    beforeHex: fgBefore,
    afterHex: fgAfter,
    beforeRatio: fgBeforeRatio,
    afterRatio: fgAfterRatio,
    changed: fgChanged,
  });

  // 2. All 10 syntax tokens
  for (const key of tokenKeys) {
    const token = next.tokens[key];
    const roleTarget = key === "comment" ? commentMinRatio : targetRatio;
    const beforeHex = normalizeHex(token.color, fgAfter);
    const beforeRatio = getContrastRatio(beforeHex, bg);

    if (respectLocks && token.locked) {
      if (beforeRatio < roleTarget) {
        allPass = false;
      }
      fixes.push({
        role: key,
        beforeHex,
        afterHex: beforeHex,
        beforeRatio,
        afterRatio: beforeRatio,
        changed: false,
      });
      continue;
    }

    const afterHex = findMinimalContrastHex(beforeHex, bg, roleTarget);
    const afterRatio = getContrastRatio(afterHex, bg);
    const changed = afterHex !== beforeHex;

    if (changed) {
      next.tokens[key] = { ...token, color: afterHex };
      fixedCount += 1;
    }
    if (afterRatio < roleTarget) {
      allPass = false;
    }

    fixes.push({
      role: key,
      beforeHex,
      afterHex,
      beforeRatio,
      afterRatio,
      changed,
    });
  }

  if (fixedCount > 0) {
    next.meta = { ...next.meta, updatedAt: Date.now() };
  }

  return {
    theme: next,
    targetLevel,
    targetRatio,
    fixes,
    fixedCount,
    allPass,
  };
};
