import type { FamousThemeId } from "@/shared/model/famousThemes";
import { EN_MESSAGES, type MessageKey } from "@/shared/model/i18n/en";
import { MESSAGE_CATALOGS } from "@/shared/model/i18n/catalogs";
import { LOCALE_OPTIONS, type Locale, type MessageParams } from "@/shared/model/i18n/types";
import type { TokenKey } from "@/shared/model/models";

export { LOCALE_OPTIONS, type Locale, type MessageKey, type MessageParams };

// VS Code emits lower-case tags (zh-cn, pt-br); browsers can add scripts, regions or extensions.
const supportedLocales = LOCALE_OPTIONS.map(({ value }) => value);

export const resolveLocale = (input?: string | null): Locale => {
  if (!input) return "en";
  try {
    const { baseName, language, script, region } = new Intl.Locale(
      input.trim().replaceAll("_", "-"),
    );
    const exact = supportedLocales.find((tag) => tag === baseName);
    if (exact) return exact;
    if (language === "zh") {
      if (script === "Hans") return "zh-CN";
      if (script === "Hant" || region === "HK" || region === "MO" || region === "TW") return "en";
      return "zh-CN";
    }
    return supportedLocales.find((tag) => tag.split("-")[0] === language) ?? "en";
  } catch {
    return "en";
  }
};

export const tokenMessageKey = (key: TokenKey): `token.${TokenKey}` => `token.${key}`;

export const famousThemeNoteMessageKey = (id: FamousThemeId): `famous.${FamousThemeId}.note` =>
  `famous.${id}.note`;

export const translate = (locale: Locale, key: MessageKey, params: MessageParams = {}) => {
  const template = MESSAGE_CATALOGS[locale]?.[key] ?? EN_MESSAGES[key] ?? key;
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
    const value = params[name];
    return value === undefined ? "" : String(value);
  });
};
