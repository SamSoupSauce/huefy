import { encodeRecipeParam, type ThemeRecipe } from "@/shared/domain/themeRecipe";

export const VSCODE_EXTENSION_ID = "huefy.huefy";

type VsCodeUriScheme = "vscode" | "vscode-insiders" | "vscodium" | "cursor";

const ALLOWED_URI_SCHEMES: ReadonlySet<string> = new Set([
  "vscode",
  "vscode-insiders",
  "vscodium",
  "cursor",
]);

const normalizeVsCodeUriScheme = (scheme?: string): VsCodeUriScheme => {
  const normalized = scheme?.trim().toLowerCase() ?? "vscode";
  return ALLOWED_URI_SCHEMES.has(normalized) ? (normalized as VsCodeUriScheme) : "vscode";
};

export const buildVsCodeApplyDeeplink = (
  recipe: ThemeRecipe,
  scheme: VsCodeUriScheme = "vscode",
): string => {
  const recipeParam = encodeURIComponent(encodeRecipeParam(recipe));
  const normalizedScheme = normalizeVsCodeUriScheme(scheme);
  return `${normalizedScheme}://${VSCODE_EXTENSION_ID}/apply?r=${recipeParam}`;
};
