import type { ThemePayload } from "../protocol/stateGuards";

// Parse a `vscode://<ext-id>/apply?r=<base64recipe>` (optionally with legacy `p=`)
// deeplink. The recipe MUST decode and validate before any settings write is
// permitted, and any immediate direct-apply payload is derived strictly from the
// validated recipe's color overrides (never from untrusted query payload bytes
// and never including typography/font settings).
const APPLY_DEEPLINK_PATH = "/apply";

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/=_-]+$/;

const UI_OVERRIDE_TO_WORKBENCH_KEY = {
  background: "editor.background",
  foreground: "editor.foreground",
  selection: "editor.selectionBackground",
  activeLine: "editor.lineHighlightBackground",
} as const;

const TOKEN_OVERRIDE_TO_SCOPE = {
  keyword: "keyword",
  string: "string",
  number: "constant.numeric",
  comment: "comment",
  type: "entity.name.type",
  function: "entity.name.function",
  variable: "variable",
  operator: "keyword.operator",
  property: "variable.other.property",
  error: "invalid",
} as const;

const SEMANTIC_OVERRIDE_KEYS = [
  "keyword",
  "string",
  "number",
  "comment",
  "type",
  "function",
  "variable",
  "property",
  "operator",
] as const;

type DeeplinkRecipeRole =
  keyof typeof UI_OVERRIDE_TO_WORKBENCH_KEY | keyof typeof TOKEN_OVERRIDE_TO_SCOPE;

type ValidatedDeeplinkRecipe = {
  schema: 1;
  hue: number;
  mood: "safe" | "bold";
  appearance: "dark" | "light";
  seed: number;
  name?: string;
  overrides?: Partial<Record<DeeplinkRecipeRole, string>>;
};

type ApplyDeeplink = {
  recipe: string;
  validatedRecipe: ValidatedDeeplinkRecipe;
  payload?: ThemePayload;
};

export const MAX_APPLY_DEEPLINK_QUERY_CHARS = 8192;
export const MAX_APPLY_DEEPLINK_PARAM_CHARS = 4096;
const MAX_APPLY_DEEPLINK_JSON_CHARS = 3072;

const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

const decodeBase64Json = (encoded: string): unknown | null => {
  const trimmed = encoded.trim();
  if (!trimmed || trimmed.length > MAX_APPLY_DEEPLINK_PARAM_CHARS) return null;
  if (!BASE64_PATTERN.test(trimmed)) return null;

  try {
    const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Buffer.from(normalized, "base64").toString("utf8");
    if (!decoded || decoded.length > MAX_APPLY_DEEPLINK_JSON_CHARS) return null;
    return JSON.parse(decoded);
  } catch {
    return null;
  }
};

const parseValidatedDeeplinkRecipe = (encoded: string): ValidatedDeeplinkRecipe | null => {
  const parsed = decodeBase64Json(encoded);
  if (!isPlainObject(parsed)) return null;
  if (parsed.schema !== 1) return null;
  if (typeof parsed.hue !== "number" || !Number.isFinite(parsed.hue)) return null;

  if (parsed.mood !== undefined && parsed.mood !== "safe" && parsed.mood !== "bold") {
    return null;
  }
  if (
    parsed.appearance !== undefined &&
    parsed.appearance !== "dark" &&
    parsed.appearance !== "light"
  ) {
    return null;
  }
  if (
    parsed.seed !== undefined &&
    (typeof parsed.seed !== "number" || !Number.isFinite(parsed.seed))
  ) {
    return null;
  }

  let overrides: Partial<Record<DeeplinkRecipeRole, string>> | undefined;
  if (parsed.overrides !== undefined) {
    if (!isPlainObject(parsed.overrides)) return null;
    const validOverrides: Partial<Record<DeeplinkRecipeRole, string>> = {};
    for (const [role, color] of Object.entries(parsed.overrides)) {
      const isUiRole = Object.prototype.hasOwnProperty.call(UI_OVERRIDE_TO_WORKBENCH_KEY, role);
      const isTokenRole = Object.prototype.hasOwnProperty.call(TOKEN_OVERRIDE_TO_SCOPE, role);
      if (!isUiRole && !isTokenRole) continue;
      if (typeof color !== "string" || !HEX_COLOR_PATTERN.test(color)) return null;
      validOverrides[role as DeeplinkRecipeRole] = color.toLowerCase();
    }
    if (Object.keys(validOverrides).length > 0) {
      overrides = validOverrides;
    }
  }

  const name =
    typeof parsed.name === "string" && parsed.name.trim().length > 0
      ? parsed.name.trim().slice(0, 96)
      : undefined;

  return {
    schema: 1,
    hue: ((parsed.hue % 360) + 360) % 360,
    mood: parsed.mood === "bold" ? "bold" : "safe",
    appearance: parsed.appearance === "light" ? "light" : "dark",
    seed: (typeof parsed.seed === "number" ? parsed.seed : 0x1a2b3c) >>> 0,
    ...(name ? { name } : {}),
    ...(overrides ? { overrides } : {}),
  };
};

const deriveDirectApplyPayloadFromRecipe = (
  recipe: ValidatedDeeplinkRecipe,
): ThemePayload | undefined => {
  const overrides = recipe.overrides;
  if (!overrides) return undefined;

  const workbench: Record<string, unknown> = {};
  for (const [role, vsKey] of Object.entries(UI_OVERRIDE_TO_WORKBENCH_KEY)) {
    const color = overrides[role as keyof typeof UI_OVERRIDE_TO_WORKBENCH_KEY];
    if (color) {
      workbench[vsKey] = color;
    }
  }
  if (overrides.keyword) {
    workbench["editorCursor.foreground"] = overrides.keyword;
  }

  const textMateRules: Array<{ scope: string; settings: { foreground: string } }> = [];
  for (const [role, scope] of Object.entries(TOKEN_OVERRIDE_TO_SCOPE)) {
    const color = overrides[role as keyof typeof TOKEN_OVERRIDE_TO_SCOPE];
    if (color) {
      textMateRules.push({ scope, settings: { foreground: color } });
    }
  }

  const semanticRules: Record<string, { foreground: string }> = {};
  for (const role of SEMANTIC_OVERRIDE_KEYS) {
    const color = overrides[role];
    if (color) {
      semanticRules[role] = { foreground: color };
    }
  }

  if (
    Object.keys(workbench).length === 0 &&
    textMateRules.length === 0 &&
    Object.keys(semanticRules).length === 0
  ) {
    return undefined;
  }

  return {
    "workbench.colorCustomizations": workbench,
    "editor.tokenColorCustomizations": textMateRules.length > 0 ? { textMateRules } : {},
    "editor.semanticTokenColorCustomizations":
      Object.keys(semanticRules).length > 0 ? { enabled: true, rules: semanticRules } : {},
    "editor.fontFamily": undefined,
    "editor.fontSize": undefined,
    "editor.lineHeight": undefined,
    "editor.fontLigatures": undefined,
    "terminal.integrated.fontFamily": undefined,
    "terminal.integrated.fontSize": undefined,
    "terminal.integrated.lineHeight": undefined,
  };
};

export const parseApplyDeeplink = (path: string, query: string): ApplyDeeplink | null => {
  const normalizedPath = path.replace(/\/+$/, "");
  if (normalizedPath !== APPLY_DEEPLINK_PATH) return null;
  const search = query.startsWith("?") ? query.slice(1) : query;
  if (search.length > MAX_APPLY_DEEPLINK_QUERY_CHARS) return null;
  const params = new URLSearchParams(search);
  const recipe = params.get("r") ?? params.get("recipe");
  const payloadParam = params.get("p") ?? params.get("payload");
  if (recipe && recipe.length > MAX_APPLY_DEEPLINK_PARAM_CHARS) return null;
  const payload = payloadParam ? decodeBase64Json(payloadParam) : null;
  if (payload && !recipe) return null;
  if (!recipe) return null;

  const validatedRecipe = parseValidatedDeeplinkRecipe(recipe);
  if (!validatedRecipe) return null;

  const derivedPayload = deriveDirectApplyPayloadFromRecipe(validatedRecipe);
  return {
    recipe,
    validatedRecipe,
    ...(derivedPayload ? { payload: derivedPayload } : {}),
  };
};
