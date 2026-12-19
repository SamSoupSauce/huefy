import { EN_MESSAGES, type MessageCatalog } from "@/shared/model/i18n/en";
import { ES_MESSAGES } from "@/shared/model/i18n/es";
import { JA_MESSAGES } from "@/shared/model/i18n/ja";
import { KO_MESSAGES } from "@/shared/model/i18n/ko";
import { PT_BR_MESSAGES } from "@/shared/model/i18n/pt-BR";
import type { Locale } from "@/shared/model/i18n/types";
import { ZH_CN_MESSAGES } from "@/shared/model/i18n/zh-CN";

export const MESSAGE_CATALOGS: Record<Locale, MessageCatalog> = {
  en: EN_MESSAGES,
  "zh-CN": ZH_CN_MESSAGES,
  es: ES_MESSAGES,
  "pt-BR": PT_BR_MESSAGES,
  ja: JA_MESSAGES,
  ko: KO_MESSAGES,
};
