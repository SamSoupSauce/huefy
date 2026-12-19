import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildPublishNoticeHistoryState,
  clearPublishNoticeFromHistory,
  publishNoticeMessage,
  readPublishNoticeFromHistory,
  resolvePublishNotice,
} from "../../../src/product/publishNotice";
import { translate } from "../../../src/shared/model/i18n";

const stubHistory = (initial: unknown) => {
  const history = {
    state: initial,
    replaceState: vi.fn((next: unknown) => {
      history.state = next;
    }),
  };
  vi.stubGlobal("window", { history });
  return history;
};

describe("publish notice", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps delete-token storage results to a notice only when something went wrong", () => {
    expect(resolvePublishNotice({ persisted: true, evictedCount: 0 })).toBeNull();
    expect(resolvePublishNotice({ persisted: false, evictedCount: 0 })).toBe("deleteTokenNotSaved");
    expect(resolvePublishNotice({ persisted: true, evictedCount: 1 })).toBe("deleteTokenEvicted");
  });

  it("renders localized copy with the 500-theme limit", () => {
    const notSaved = publishNoticeMessage("deleteTokenNotSaved");
    expect(translate("en", notSaved.key, notSaved.params)).toBe(
      "Theme published. Browser storage is full or blocked, so you can delete it only until this tab closes.",
    );
    const evicted = publishNoticeMessage("deleteTokenEvicted");
    expect(translate("en", evicted.key, evicted.params)).toContain("latest 500 themes");
    expect(translate("ko", evicted.key, evicted.params)).toContain("500개");
  });

  it("reads the notice from history once and clears it without dropping other state", () => {
    const history = stubHistory({
      ...buildPublishNoticeHistoryState("deleteTokenNotSaved"),
      other: 1,
    });
    expect(readPublishNoticeFromHistory()).toBe("deleteTokenNotSaved");
    clearPublishNoticeFromHistory();
    expect(history.state).toEqual({ other: 1 });
    expect(readPublishNoticeFromHistory()).toBeNull();
  });

  it("ignores foreign or missing history state", () => {
    expect(buildPublishNoticeHistoryState(null)).toBeNull();
    const history = stubHistory({ huefyPublishNotice: "bogus" });
    expect(readPublishNoticeFromHistory()).toBeNull();
    clearPublishNoticeFromHistory();
    expect(history.replaceState).not.toHaveBeenCalled();
  });
});
