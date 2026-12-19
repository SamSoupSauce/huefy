import type { Theme, TokenKey } from "@/shared/model/models";
import { tokenKeys } from "@/shared/model/models";
import { normalizeHex, oklchDistance } from "@/shared/domain/colorMath";

export type SyntaxConflictRole = TokenKey | "foreground" | "background";
export type SyntaxConflictSeverity = "high" | "medium";

type SyntaxColorConflict = {
  roleA: SyntaxConflictRole;
  roleB: SyntaxConflictRole;
  hexA: string;
  hexB: string;
  distance: number;
  severity: SyntaxConflictSeverity;
  reason: string;
};

export type SyntaxConflictReport = {
  conflicts: SyntaxColorConflict[];
  hasHighSeverity: boolean;
  pairCountChecked: number;
};

export type SyntaxConflictCheckOptions = {
  /** OKLab distance below which a critical pair is flagged as high severity. Default: 0.065. */
  criticalHighThreshold?: number;
  /** OKLab distance below which a critical pair is flagged as medium severity. Default: 0.115. */
  criticalMediumThreshold?: number;
  /** OKLab distance below which a non-critical pair is flagged as high severity. Default: 0.045. */
  generalHighThreshold?: number;
  /** OKLab distance below which a non-critical pair is flagged as medium severity. Default: 0.08. */
  generalMediumThreshold?: number;
  /** OKLab distance below which comment vs background is high severity. Default: 0.14. */
  commentBackgroundHighThreshold?: number;
  /** OKLab distance below which comment vs background is medium severity. Default: 0.22. */
  commentBackgroundMediumThreshold?: number;
};

export type CriticalSyntaxPair = {
  roleA: SyntaxConflictRole;
  roleB: SyntaxConflictRole;
  reason: string;
};

export const CRITICAL_SYNTAX_PAIRS: readonly CriticalSyntaxPair[] = Object.freeze([
  {
    roleA: "keyword",
    roleB: "function",
    reason: "Keywords and function names can blend in control flow.",
  },
  {
    roleA: "keyword",
    roleB: "operator",
    reason: "Keywords and operators can blur expression structure.",
  },
  {
    roleA: "keyword",
    roleB: "type",
    reason: "Keywords and type annotations can collide in declarations.",
  },
  {
    roleA: "string",
    roleB: "comment",
    reason: "String literals and comments can be misread in code blocks.",
  },
  {
    roleA: "string",
    roleB: "number",
    reason: "String and numeric literals can blend in data structures.",
  },
  {
    roleA: "type",
    roleB: "function",
    reason: "Types and function calls can be hard to distinguish.",
  },
  {
    roleA: "type",
    roleB: "variable",
    reason: "Type names and variables can blur in typed signatures.",
  },
  {
    roleA: "variable",
    roleB: "property",
    reason: "Local variables and object properties look too similar.",
  },
  {
    roleA: "variable",
    roleB: "foreground",
    reason: "Variables barely separate from plain editor text.",
  },
  {
    roleA: "error",
    roleB: "string",
    reason: "Error highlights can hide inside string literals.",
  },
  {
    roleA: "error",
    roleB: "keyword",
    reason: "Error highlights can blend with language keywords.",
  },
  {
    roleA: "comment",
    roleB: "background",
    reason: "Comments are too close to the editor background.",
  },
]);

const DEFAULT_THRESHOLDS = {
  criticalHigh: 0.065,
  criticalMedium: 0.115,
  generalHigh: 0.045,
  generalMedium: 0.08,
  commentBackgroundHigh: 0.14,
  commentBackgroundMedium: 0.22,
} as const;

const pairKey = (a: SyntaxConflictRole, b: SyntaxConflictRole): string =>
  a < b ? `${a}::${b}` : `${b}::${a}`;

export const resolveRoleHex = (theme: Theme, role: SyntaxConflictRole): string => {
  if (role === "foreground") {
    return normalizeHex(theme.ui.foreground, "#dfe8f5");
  }
  if (role === "background") {
    return normalizeHex(theme.ui.background, "#0b1221");
  }
  return normalizeHex(theme.tokens[role].color, theme.ui.foreground);
};

export const checkSyntaxColorConflicts = (
  theme: Theme,
  options: SyntaxConflictCheckOptions = {},
): SyntaxConflictReport => {
  const criticalHigh = options.criticalHighThreshold ?? DEFAULT_THRESHOLDS.criticalHigh;
  const criticalMedium = options.criticalMediumThreshold ?? DEFAULT_THRESHOLDS.criticalMedium;
  const generalHigh = options.generalHighThreshold ?? DEFAULT_THRESHOLDS.generalHigh;
  const generalMedium = options.generalMediumThreshold ?? DEFAULT_THRESHOLDS.generalMedium;
  const commentBgHigh =
    options.commentBackgroundHighThreshold ?? DEFAULT_THRESHOLDS.commentBackgroundHigh;
  const commentBgMedium =
    options.commentBackgroundMediumThreshold ?? DEFAULT_THRESHOLDS.commentBackgroundMedium;

  const criticalMap = new Map<string, CriticalSyntaxPair>();
  for (const pair of CRITICAL_SYNTAX_PAIRS) {
    criticalMap.set(pairKey(pair.roleA, pair.roleB), pair);
  }

  const conflicts: SyntaxColorConflict[] = [];
  const checked = new Set<string>();

  const evaluatePair = (
    roleA: SyntaxConflictRole,
    roleB: SyntaxConflictRole,
    isCritical: boolean,
    reason: string,
  ) => {
    const key = pairKey(roleA, roleB);
    if (checked.has(key)) return;
    checked.add(key);

    const hexA = resolveRoleHex(theme, roleA);
    const hexB = resolveRoleHex(theme, roleB);
    const rawDistance = oklchDistance(hexA, hexB);

    const isCommentBackground =
      (roleA === "comment" && roleB === "background") ||
      (roleA === "background" && roleB === "comment");

    const highThreshold = isCommentBackground
      ? commentBgHigh
      : isCritical
        ? criticalHigh
        : generalHigh;
    const mediumThreshold = isCommentBackground
      ? commentBgMedium
      : isCritical
        ? criticalMedium
        : generalMedium;

    let severity: SyntaxConflictSeverity | null = null;
    if (rawDistance < highThreshold) {
      severity = "high";
    } else if (rawDistance < mediumThreshold) {
      severity = "medium";
    }

    if (severity) {
      conflicts.push({
        roleA,
        roleB,
        hexA,
        hexB,
        distance: Number(rawDistance.toFixed(4)),
        severity,
        reason,
      });
    }
  };

  // 1. Evaluate all critical semantic syntax pairs first.
  for (const pair of CRITICAL_SYNTAX_PAIRS) {
    evaluatePair(pair.roleA, pair.roleB, true, pair.reason);
  }

  // 2. Evaluate all remaining distinct pairs across syntax tokens + foreground.
  const allForegroundRoles: SyntaxConflictRole[] = [...tokenKeys, "foreground"];
  for (let i = 0; i < allForegroundRoles.length; i += 1) {
    for (let j = i + 1; j < allForegroundRoles.length; j += 1) {
      const roleA = allForegroundRoles[i];
      const roleB = allForegroundRoles[j];
      const key = pairKey(roleA, roleB);
      if (checked.has(key)) continue;
      const critical = criticalMap.get(key);
      evaluatePair(
        roleA,
        roleB,
        Boolean(critical),
        critical?.reason ?? `${roleA} and ${roleB} are perceptually too close in OKLCH space.`,
      );
    }
  }

  conflicts.sort((left, right) => {
    if (left.severity !== right.severity) {
      return left.severity === "high" ? -1 : 1;
    }
    return left.distance - right.distance;
  });

  return {
    conflicts,
    hasHighSeverity: conflicts.some((item) => item.severity === "high"),
    pairCountChecked: checked.size,
  };
};
