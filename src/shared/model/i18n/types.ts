export type Locale = "en" | "zh-CN" | "es" | "pt-BR" | "ja" | "ko";

// Web and VS Code extension share the same six production display locales.
export const EXTENSION_DISPLAY_LOCALES = [
  "en",
  "zh-CN",
  "es",
  "pt-BR",
  "ja",
  "ko",
] as const satisfies readonly Locale[];
export type ExtensionDisplayLocale = (typeof EXTENSION_DISPLAY_LOCALES)[number];

export const LOCALE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "zh-CN", label: "简体中文" },
  { value: "es", label: "Español" },
  { value: "pt-BR", label: "Português (Brasil)" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
] as const satisfies ReadonlyArray<{ value: Locale; label: string }>;

export type MessageParams = Record<string, string | number>;
