import type { MessageKey } from "@/shared/model/i18n";

export type ThemeMutationTranslator = (
  key: MessageKey,
  params?: Record<string, string | number>,
) => string;

export const getGlobalAdjustStatus = (t: ThemeMutationTranslator, mode: "vivid" | "soft") =>
  mode === "vivid" ? t("status.globalVivid") : t("status.globalSoft");

export const getPopularThemeAppliedStatus = (t: ThemeMutationTranslator, label: string) =>
  t("status.popularThemeApplied", { label });
