import { afterEach, describe, expect, it, vi } from "vitest";
import { readInitialLoadMs, readNowMs } from "../../../src/app/metrics/useThemePerformance";

const originalPerformance = globalThis.performance;
const originalDateNow = Date.now;

afterEach(() => {
  vi.unstubAllGlobals();
  Date.now = originalDateNow;
  if (originalPerformance) {
    vi.stubGlobal("performance", originalPerformance);
  }
});

describe("theme performance helpers", () => {
  it("reads high-resolution clock when performance.now is available", () => {
    vi.stubGlobal("performance", {
      now: () => 123.45,
      getEntriesByType: () => [],
    });

    expect(readNowMs()).toBe(123.45);
  });

  it("falls back to Date.now when performance.now is unavailable", () => {
    vi.stubGlobal("performance", {
      getEntriesByType: () => [],
    });
    Date.now = () => 987;

    expect(readNowMs()).toBe(987);
  });

  it("falls back to Date.now when performance.now throws", () => {
    vi.stubGlobal("performance", {
      now: () => {
        throw new Error("clock unavailable");
      },
      getEntriesByType: () => [],
    });
    Date.now = () => 654;

    expect(readNowMs()).toBe(654);
  });

  it("returns null when navigation timing entries are unavailable", () => {
    vi.stubGlobal("performance", {
      getEntriesByType: () => [],
    });

    expect(readInitialLoadMs()).toBeNull();
  });

  it("returns domContentLoaded timing when navigation entry exists", () => {
    vi.stubGlobal("performance", {
      getEntriesByType: () => [{ domContentLoadedEventEnd: 432.1 }],
    });

    expect(readInitialLoadMs()).toBe(432.1);
  });

  it("returns null when navigation lookup throws", () => {
    vi.stubGlobal("performance", {
      getEntriesByType: () => {
        throw new Error("not allowed");
      },
    });

    expect(readInitialLoadMs()).toBeNull();
  });
});
