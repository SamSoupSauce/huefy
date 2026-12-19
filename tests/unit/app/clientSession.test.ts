import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const makeLocalStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  };
};

const localStorage = makeLocalStorage();

describe("anonymous client session", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage });
    vi.stubGlobal("crypto", { randomUUID: () => "session-1" });
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates a stable first-party session id for anonymous counters", async () => {
    const { getAnonymousClientSessionId } = await import("../../../src/shared/infra/clientSession");

    expect(getAnonymousClientSessionId()).toBe("session-1");
    expect(getAnonymousClientSessionId()).toBe("session-1");
    expect(localStorage.getItem("huefy.client.session")).toBe("session-1");
  });
});
