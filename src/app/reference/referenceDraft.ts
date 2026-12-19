import {
  buildVsCodeThemeJson,
  parseVsCodeJsonc,
  parseVsCodeThemeValue,
} from "@/shared/infra/vscode";
import { tokenKeys, type Theme } from "@/shared/model/models";
import type { DiffSummaryItem, ReferenceDraftSummary } from "@/shared/ui";

export type ReferenceDraftApplyDecision = {
  parsed: Theme | null;
  summary: ReferenceDraftSummary;
  shouldApply: boolean;
  error: "invalid_json" | null;
};

// Keep draft analysis pure so the hook only coordinates UI events and state updates.
export const buildReferenceInput = (theme: Theme) =>
  JSON.stringify(buildVsCodeThemeJson(theme), null, 2);

export const parseReferenceTheme = (raw: string, fallback: Theme): Theme | null => {
  let parsedRaw: unknown;
  try {
    parsedRaw = parseVsCodeJsonc(raw);
  } catch {
    return null;
  }
  if (!parsedRaw || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) {
    return null;
  }
  return parseVsCodeThemeValue(parsedRaw, fallback);
};

const buildReferenceDraftSummary = (
  parsed: Theme | null,
  fallback: Theme,
): ReferenceDraftSummary => {
  if (!parsed) {
    return {
      isValid: false,
      isActionable: false,
      themeName: null,
      changedTokenCount: 0,
    };
  }

  const changedTokenCount = tokenKeys.filter(
    (key) => parsed.tokens[key].color.toLowerCase() !== fallback.tokens[key].color.toLowerCase(),
  ).length;
  const hasUiChange = (Object.keys(fallback.ui) as Array<keyof Theme["ui"]>).some(
    (key) => parsed.ui[key].toLowerCase() !== fallback.ui[key].toLowerCase(),
  );
  const hasNameChange = parsed.name !== fallback.name;

  return {
    isValid: true,
    isActionable: hasNameChange || hasUiChange || changedTokenCount > 0,
    themeName: parsed.name,
    changedTokenCount,
  };
};

const analyzeReferenceDraft = (
  raw: string,
  fallback: Theme,
): { parsed: Theme | null; summary: ReferenceDraftSummary } => {
  const parsed = parseReferenceTheme(raw, fallback);
  return {
    parsed,
    summary: buildReferenceDraftSummary(parsed, fallback),
  };
};

export const decideReferenceDraftApply = (
  raw: string,
  fallback: Theme,
): ReferenceDraftApplyDecision => {
  const { parsed, summary } = analyzeReferenceDraft(raw, fallback);
  if (!parsed) {
    return {
      parsed: null,
      summary,
      shouldApply: false,
      error: "invalid_json",
    };
  }

  return {
    parsed,
    summary,
    shouldApply: summary.isActionable,
    error: null,
  };
};

export const getReferenceDraftSummary = (raw: string, fallback: Theme): ReferenceDraftSummary =>
  analyzeReferenceDraft(raw, fallback).summary;

export const buildReferenceDiffSummary = (theme: Theme, referenceTheme: Theme): DiffSummaryItem[] =>
  tokenKeys.map((key) => {
    const left = theme.tokens[key].color;
    const right = referenceTheme.tokens[key].color;
    return {
      key,
      left,
      right,
      changed: left.toLowerCase() !== right.toLowerCase(),
    };
  });

export const countChangedReferenceDiffItems = (diffSummary: DiffSummaryItem[]) =>
  diffSummary.filter((item) => item.changed).length;
