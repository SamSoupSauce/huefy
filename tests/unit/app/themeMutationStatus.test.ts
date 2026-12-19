import { describe, expect, it, vi } from "vitest";
import {
  getGlobalAdjustStatus,
  getPopularThemeAppliedStatus,
  type ThemeMutationTranslator,
} from "../../../src/app/mutations/themeMutationStatus";

const createTranslator = (): ThemeMutationTranslator =>
  vi.fn((key, params) => `${key}${params ? `:${JSON.stringify(params)}` : ""}`);

describe("themeMutationStatus", () => {
  it("maps global adjust modes to the expected status keys", () => {
    const t = createTranslator();

    expect(getGlobalAdjustStatus(t, "vivid")).toBe("status.globalVivid");
    expect(getGlobalAdjustStatus(t, "soft")).toBe("status.globalSoft");
  });

  it("builds popular theme applied status messages with resolved labels", () => {
    const t = createTranslator();

    expect(getPopularThemeAppliedStatus(t, "Nord")).toBe(
      'status.popularThemeApplied:{"label":"Nord"}',
    );
  });
});
