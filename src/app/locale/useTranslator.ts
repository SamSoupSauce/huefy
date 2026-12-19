import { useCallback } from "react";
import { translate, type Locale, type MessageKey } from "@/shared/model/i18n";

export const useTranslator = (locale: Locale) =>
  useCallback(
    (key: MessageKey, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale],
  );
