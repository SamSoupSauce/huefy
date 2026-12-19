import {
  MAX_STORED_DELETE_TOKENS,
  type SaveAnonDeleteTokenResult,
} from "@/shared/infra/anonDeleteTokens";
import type { MessageKey } from "@/shared/model/i18n";

/**
 * One-shot notice carried from the Studio publish flow to the theme page it
 * navigates to, so a lost or trimmed delete token is never silent.
 */
export type PublishNotice = "deleteTokenNotSaved" | "deleteTokenEvicted";

const HISTORY_KEY = "huefyPublishNotice";

export const resolvePublishNotice = (storage: SaveAnonDeleteTokenResult): PublishNotice | null => {
  if (!storage.persisted) return "deleteTokenNotSaved";
  if (storage.evictedCount > 0) return "deleteTokenEvicted";
  return null;
};

export const publishNoticeMessage = (
  notice: PublishNotice,
): { key: MessageKey; params?: Record<string, string | number> } =>
  notice === "deleteTokenNotSaved"
    ? { key: "publish.deleteTokenNotSaved" }
    : { key: "publish.deleteTokenEvicted", params: { limit: MAX_STORED_DELETE_TOKENS } };

export const buildPublishNoticeHistoryState = (notice: PublishNotice | null) =>
  notice ? { [HISTORY_KEY]: notice } : null;

const isPublishNotice = (value: unknown): value is PublishNotice =>
  value === "deleteTokenNotSaved" || value === "deleteTokenEvicted";

/** Pure read of the notice on the current history entry. */
export const readPublishNoticeFromHistory = (): PublishNotice | null => {
  if (typeof window === "undefined") return null;
  const state: unknown = window.history?.state;
  if (!state || typeof state !== "object") return null;
  const value = (state as Record<string, unknown>)[HISTORY_KEY];
  return isPublishNotice(value) ? value : null;
};

/** Drop the notice so Back/Forward or a reload does not show it again. */
export const clearPublishNoticeFromHistory = (): void => {
  if (typeof window === "undefined" || !readPublishNoticeFromHistory()) return;
  const rest = { ...(window.history.state as Record<string, unknown>) };
  delete rest[HISTORY_KEY];
  window.history.replaceState(Object.keys(rest).length > 0 ? rest : null, "");
};
