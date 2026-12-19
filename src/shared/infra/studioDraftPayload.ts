import { normalizeHexStrict } from "@/shared/model/hexUtils";
import {
  MAX_PIN_COUNT,
  cloneTheme,
  defaultTheme,
  tokenKeys,
  type Theme,
} from "@/shared/model/models";
import { type FineTuneRoleKey, type FineTuneUiRole } from "@/shared/infra/vscode";
import type {
  StudioDraftPayload,
  StudioDraftSourceKind,
  StudioDraftVariant,
} from "@/shared/infra/vscodeBridge";

const SOURCE_KIND_SET = new Set<StudioDraftSourceKind>([
  "active",
  "installed",
  "sample",
  "default",
]);

const normalizeSourceKind = (input: unknown): StudioDraftSourceKind | undefined =>
  typeof input === "string" && SOURCE_KIND_SET.has(input as StudioDraftSourceKind)
    ? (input as StudioDraftSourceKind)
    : undefined;

export const MAX_STUDIO_SAVED_VARIANTS = MAX_PIN_COUNT;

export const UI_ROLES: readonly FineTuneUiRole[] = [
  "background",
  "foreground",
  "selection",
  "activeLine",
];

export const ALL_FINE_TUNE_ROLES: readonly FineTuneRoleKey[] = [
  ...UI_ROLES.map((role): FineTuneRoleKey => `ui.${role}`),
  ...tokenKeys.map((key): FineTuneRoleKey => `token.${key}`),
];

export const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

const validateThemeObject = (input: unknown): Theme | null => {
  if (!isPlainObject(input)) return null;
  if (typeof input.name !== "string" || !isPlainObject(input.ui) || !isPlainObject(input.tokens)) {
    return null;
  }

  const ui: Theme["ui"] = {
    background: "",
    foreground: "",
    selection: "",
    activeLine: "",
  };
  for (const role of UI_ROLES) {
    const raw = input.ui[role];
    if (typeof raw !== "string") return null;
    const normalized = normalizeHexStrict(raw);
    if (!normalized) return null;
    ui[role] = normalized;
  }

  const tokens = {} as Theme["tokens"];
  for (const key of tokenKeys) {
    const entry = input.tokens[key];
    if (!isPlainObject(entry) || typeof entry.color !== "string") return null;
    const normalized = normalizeHexStrict(entry.color);
    if (!normalized) return null;
    tokens[key] = {
      color: normalized,
      ...(typeof entry.locked === "boolean" ? { locked: entry.locked } : {}),
    };
  }

  const rawTypo = isPlainObject(input.typography) ? input.typography : {};
  const typography: Theme["typography"] = {
    editorFontFamily:
      typeof rawTypo.editorFontFamily === "string" && rawTypo.editorFontFamily.trim()
        ? rawTypo.editorFontFamily.trim()
        : defaultTheme.typography.editorFontFamily,
    editorFontSize:
      typeof rawTypo.editorFontSize === "number" && Number.isFinite(rawTypo.editorFontSize)
        ? rawTypo.editorFontSize
        : defaultTheme.typography.editorFontSize,
    editorLineHeight:
      typeof rawTypo.editorLineHeight === "number" && Number.isFinite(rawTypo.editorLineHeight)
        ? rawTypo.editorLineHeight
        : defaultTheme.typography.editorLineHeight,
    editorLigatures:
      typeof rawTypo.editorLigatures === "boolean"
        ? rawTypo.editorLigatures
        : defaultTheme.typography.editorLigatures,
    terminalFontFamily:
      typeof rawTypo.terminalFontFamily === "string" && rawTypo.terminalFontFamily.trim()
        ? rawTypo.terminalFontFamily.trim()
        : defaultTheme.typography.terminalFontFamily,
    terminalFontSize:
      typeof rawTypo.terminalFontSize === "number" && Number.isFinite(rawTypo.terminalFontSize)
        ? rawTypo.terminalFontSize
        : defaultTheme.typography.terminalFontSize,
    terminalLineHeight:
      typeof rawTypo.terminalLineHeight === "number" && Number.isFinite(rawTypo.terminalLineHeight)
        ? rawTypo.terminalLineHeight
        : defaultTheme.typography.terminalLineHeight,
  };

  const rawMeta = isPlainObject(input.meta) ? input.meta : {};
  const now = Date.now();
  const createdAt =
    typeof rawMeta.createdAt === "number" && Number.isFinite(rawMeta.createdAt)
      ? rawMeta.createdAt
      : now;
  const updatedAt =
    typeof rawMeta.updatedAt === "number" && Number.isFinite(rawMeta.updatedAt)
      ? rawMeta.updatedAt
      : createdAt;

  return {
    name: input.name.trim() || "Huefy",
    ui,
    typography,
    tokens,
    meta: { createdAt, updatedAt },
  };
};

export const validateSavedVariant = (input: unknown): StudioDraftVariant | null => {
  if (!isPlainObject(input)) return null;
  if (typeof input.id !== "string" || input.id.trim().length === 0) return null;
  if (typeof input.name !== "string") return null;
  const theme = validateThemeObject(input.theme);
  if (!theme) return null;
  const sourceTheme =
    input.sourceTheme !== undefined ? validateThemeObject(input.sourceTheme) : undefined;
  if (input.sourceTheme !== undefined && !sourceTheme) return null;
  const updatedAt =
    typeof input.updatedAt === "number" && Number.isFinite(input.updatedAt)
      ? input.updatedAt
      : Date.now();

  return {
    id: input.id.trim(),
    name: input.name.trim() || theme.name,
    theme,
    ...(sourceTheme ? { sourceTheme } : {}),
    ...(sourceTheme &&
    typeof input.sourceLabel === "string" &&
    input.sourceLabel.length <= 200 &&
    input.sourceLabel.trim()
      ? { sourceLabel: input.sourceLabel.trim() }
      : {}),
    ...(sourceTheme &&
    typeof input.sourceId === "string" &&
    input.sourceId.length <= 240 &&
    input.sourceId.trim()
      ? { sourceId: input.sourceId.trim() }
      : {}),
    ...(sourceTheme && normalizeSourceKind(input.sourceKind)
      ? { sourceKind: normalizeSourceKind(input.sourceKind) }
      : {}),
    updatedAt,
  };
};

export const validateStudioDraftPayload = (input: unknown): StudioDraftPayload | null => {
  if (!isPlainObject(input) || input.version !== 1) return null;
  const sourceTheme = validateThemeObject(input.sourceTheme);
  const editingTheme = validateThemeObject(input.editingTheme);
  if (!sourceTheme || !editingTheme) return null;

  const updatedAt =
    typeof input.updatedAt === "number" && Number.isFinite(input.updatedAt)
      ? input.updatedAt
      : editingTheme.meta.updatedAt;

  let savedVariants: StudioDraftVariant[] | undefined;
  if (input.savedVariants !== undefined) {
    if (!Array.isArray(input.savedVariants)) return null;
    if (input.savedVariants.length > MAX_STUDIO_SAVED_VARIANTS) return null;
    const parsedVariants: StudioDraftVariant[] = [];
    for (const rawVariant of input.savedVariants) {
      const validated = validateSavedVariant(rawVariant);
      if (!validated) return null;
      parsedVariants.push(validated);
    }
    savedVariants = parsedVariants;
  }

  const revision =
    typeof input.revision === "number" && Number.isInteger(input.revision) && input.revision >= 0
      ? input.revision
      : undefined;
  const baseRevision =
    typeof input.baseRevision === "number" &&
    Number.isInteger(input.baseRevision) &&
    input.baseRevision >= 0
      ? input.baseRevision
      : undefined;

  return {
    version: 1,
    sourceTheme,
    editingTheme,
    ...(typeof input.sourceLabel === "string" && input.sourceLabel.trim()
      ? { sourceLabel: input.sourceLabel.trim() }
      : {}),
    ...(typeof input.sourceId === "string" && input.sourceId.trim()
      ? { sourceId: input.sourceId.trim() }
      : {}),
    ...(normalizeSourceKind(input.sourceKind)
      ? { sourceKind: normalizeSourceKind(input.sourceKind) }
      : {}),
    ...(savedVariants ? { savedVariants } : {}),
    updatedAt,
    ...(revision !== undefined ? { revision } : {}),
    ...(baseRevision !== undefined ? { baseRevision } : {}),
  };
};

export const serializeStudioDraftExport = (draft: StudioDraftPayload): string =>
  JSON.stringify(draft, null, 2);

export const cloneVariant = (variant: StudioDraftVariant): StudioDraftVariant => ({
  ...variant,
  theme: cloneTheme(variant.theme),
  ...(variant.sourceTheme ? { sourceTheme: cloneTheme(variant.sourceTheme) } : {}),
});

export const cloneVariants = (variants: StudioDraftVariant[]): StudioDraftVariant[] =>
  variants.map(cloneVariant);
