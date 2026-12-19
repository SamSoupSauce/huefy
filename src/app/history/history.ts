import { cloneTheme, tokenKeys, type Theme } from "@/shared/model/models";

export type ThemeMutationInput = Theme | ((current: Theme) => Theme);
export type ThemePreviewMutation = (current: Theme) => Theme;

export const pushWithCap = <T>(items: T[], nextItem: T, cap: number): T[] => {
  const next = [...items, nextItem];
  if (cap <= 0) return [];
  if (next.length <= cap) return next;
  return next.slice(next.length - cap);
};

export const resolveThemeMutation = (current: Theme, nextInput: ThemeMutationInput): Theme => {
  return typeof nextInput === "function" ? nextInput(cloneTheme(current)) : cloneTheme(nextInput);
};

export const resolveThemePreviewMutation = (
  current: Theme,
  buildNextTheme: ThemePreviewMutation,
): Theme => {
  return buildNextTheme(cloneTheme(current));
};

export const isThemeVisualEqual = (left: Theme, right: Theme) => {
  if (left.name !== right.name) return false;
  if (left.ui.background !== right.ui.background) return false;
  if (left.ui.foreground !== right.ui.foreground) return false;
  if (left.ui.selection !== right.ui.selection) return false;
  if (left.ui.activeLine !== right.ui.activeLine) return false;
  if (left.typography.editorFontFamily !== right.typography.editorFontFamily) return false;
  if (left.typography.editorFontSize !== right.typography.editorFontSize) return false;
  if (left.typography.editorLineHeight !== right.typography.editorLineHeight) return false;
  if (left.typography.editorLigatures !== right.typography.editorLigatures) return false;
  if (left.typography.terminalFontFamily !== right.typography.terminalFontFamily) return false;
  if (left.typography.terminalFontSize !== right.typography.terminalFontSize) return false;
  if (left.typography.terminalLineHeight !== right.typography.terminalLineHeight) return false;

  for (const key of tokenKeys) {
    if (left.tokens[key].color !== right.tokens[key].color) return false;
    if ((left.tokens[key].locked ?? false) !== (right.tokens[key].locked ?? false)) return false;
  }

  return true;
};
