import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getAnonDeleteToken,
  hasAnonDeleteToken,
  isAnonDeleteTokenPersisted,
  listAnonDeleteTokenIds,
  MAX_STORED_DELETE_TOKENS,
  probeAnonDeleteTokenStorage,
  removeAnonDeleteToken,
  resetAnonDeleteTokenSessionForTests,
  saveAnonDeleteToken,
} from "../../../src/shared/infra/anonDeleteTokens";

const validToken = (seed: number) =>
  `Tok_${String(seed).padStart(4, "0")}_${"a".repeat(34)}`.slice(0, 43);

const STORAGE_KEY = "huefy:delete-tokens:v1";
const SESSION_KEY = "huefy:delete-tokens:session:v1";

const makeStorage = () => {
  const store = new Map<string, string>();
  let failWrites: Error | null = null;
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failWrites) throw failWrites;
      store.set(key, value);
    },
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    failWritesWith: (error: Error | null) => {
      failWrites = error;
    },
    raw: (key: string) => store.get(key) ?? null,
  };
};

/** Storage that throws QuotaExceededError once a value exceeds `maxChars`. */
const makeCappedStorage = (initialMaxChars: number) => {
  const base = makeStorage();
  let maxChars = initialMaxChars;
  let setItemCalls = 0;
  return {
    ...base,
    setItem: (key: string, value: string) => {
      setItemCalls += 1;
      if (value.length > maxChars) throw quotaError();
      base.setItem(key, value);
    },
    setMaxChars: (next: number) => {
      maxChars = next;
    },
    setItemCalls: () => setItemCalls,
  };
};

const seedId = (i: number) => `t-${String(i).padStart(3, "0")}`;

const quotaError = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

describe("anonDeleteTokens localStorage store", () => {
  const storage = makeStorage();

  beforeEach(() => {
    storage.clear();
    storage.failWritesWith(null);
    resetAnonDeleteTokenSessionForTests();
    vi.stubGlobal("window", { localStorage: storage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("saves, reads, checks, and removes valid 43-char base64url tokens", () => {
    const token = validToken(1);
    expect(saveAnonDeleteToken("theme-1", token)).toEqual({ persisted: true, evictedCount: 0 });

    expect(hasAnonDeleteToken("theme-1")).toBe(true);
    expect(getAnonDeleteToken("theme-1")).toBe(token);
    expect(isAnonDeleteTokenPersisted("theme-1")).toBe(true);
    expect(listAnonDeleteTokenIds()).toEqual(["theme-1"]);

    removeAnonDeleteToken("theme-1");
    expect(hasAnonDeleteToken("theme-1")).toBe(false);
    expect(getAnonDeleteToken("theme-1")).toBeNull();
    expect(storage.raw(STORAGE_KEY)).toBeNull();
  });

  it("rejects malformed tokens without touching storage", () => {
    expect(saveAnonDeleteToken("bad", "too-short")).toEqual({ persisted: false, evictedCount: 0 });
    expect(hasAnonDeleteToken("bad")).toBe(false);
    expect(storage.raw(STORAGE_KEY)).toBeNull();
  });

  it("caps retained entries at 500 (LRU) and reports each eviction", () => {
    expect(MAX_STORED_DELETE_TOKENS).toBe(500);
    for (let i = 1; i <= MAX_STORED_DELETE_TOKENS; i += 1) {
      expect(saveAnonDeleteToken(`theme-${i}`, validToken(i)).evictedCount).toBe(0);
    }

    const overflow = saveAnonDeleteToken("theme-501", validToken(501));
    expect(overflow).toEqual({ persisted: true, evictedCount: 1 });

    const stored = JSON.parse(storage.raw(STORAGE_KEY) ?? "[]") as Array<{ id: string }>;
    expect(stored).toHaveLength(MAX_STORED_DELETE_TOKENS);
    expect(stored[0]?.id).toBe("theme-501");
    expect(stored.some((entry) => entry.id === "theme-1")).toBe(false);
    expect(isAnonDeleteTokenPersisted("theme-1")).toBe(false);
    expect(isAnonDeleteTokenPersisted("theme-2")).toBe(true);
  });

  it("re-saving an existing theme moves it to the front without evicting", () => {
    saveAnonDeleteToken("theme-a", validToken(1));
    saveAnonDeleteToken("theme-b", validToken(2));
    expect(saveAnonDeleteToken("theme-a", validToken(3))).toEqual({
      persisted: true,
      evictedCount: 0,
    });
    expect(listAnonDeleteTokenIds()).toEqual(["theme-a", "theme-b"]);
    expect(getAnonDeleteToken("theme-a")).toBe(validToken(3));
  });

  it("keeps delete working for this tab when localStorage throws QuotaExceededError", () => {
    storage.failWritesWith(quotaError());
    const token = validToken(7);

    expect(saveAnonDeleteToken("theme-q", token)).toEqual({ persisted: false, evictedCount: 0 });
    expect(storage.raw(STORAGE_KEY)).toBeNull();
    expect(hasAnonDeleteToken("theme-q")).toBe(true);
    expect(getAnonDeleteToken("theme-q")).toBe(token);
    expect(isAnonDeleteTokenPersisted("theme-q")).toBe(false);
    expect(listAnonDeleteTokenIds()).toEqual(["theme-q"]);

    removeAnonDeleteToken("theme-q");
    expect(hasAnonDeleteToken("theme-q")).toBe(false);
    expect(listAnonDeleteTokenIds()).toEqual([]);
  });

  it("keeps delete working for this tab when storage access is blocked entirely", () => {
    const blocked = () => {
      throw new DOMException("Access denied", "SecurityError");
    };
    vi.stubGlobal("window", {
      get localStorage() {
        return blocked();
      },
    });
    const token = validToken(9);

    expect(saveAnonDeleteToken("theme-s", token)).toEqual({ persisted: false, evictedCount: 0 });
    expect(getAnonDeleteToken("theme-s")).toBe(token);
    removeAnonDeleteToken("theme-s");
    expect(getAnonDeleteToken("theme-s")).toBeNull();
  });

  it("merges tab-only tokens ahead of stored ones and removes from both", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    saveAnonDeleteToken("stored-1", validToken(1));
    storage.failWritesWith(quotaError());
    now.mockReturnValue(2_000);
    saveAnonDeleteToken("memory-1", validToken(2));
    now.mockRestore();

    expect(listAnonDeleteTokenIds()).toEqual(["memory-1", "stored-1"]);

    storage.failWritesWith(null);
    removeAnonDeleteToken("stored-1");
    expect(hasAnonDeleteToken("stored-1")).toBe(false);
    expect(storage.raw(STORAGE_KEY)).toBeNull();
    expect(hasAnonDeleteToken("memory-1")).toBe(true);
  });

  it("forgets tab-only tokens once the tab closes (no sessionStorage mirror)", () => {
    storage.failWritesWith(quotaError());
    saveAnonDeleteToken("theme-x", validToken(4));
    resetAnonDeleteTokenSessionForTests();
    expect(hasAnonDeleteToken("theme-x")).toBe(false);
  });
});

describe("anonDeleteTokens reload survival and quota trimming", () => {
  const local = makeStorage();
  const session = makeStorage();

  beforeEach(() => {
    local.clear();
    local.failWritesWith(null);
    session.clear();
    session.failWritesWith(null);
    resetAnonDeleteTokenSessionForTests();
    vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mirrors every saved token into sessionStorage", () => {
    const token = validToken(1);
    expect(saveAnonDeleteToken("theme-1", token)).toEqual({ persisted: true, evictedCount: 0 });
    const mirrored = JSON.parse(session.raw(SESSION_KEY) ?? "[]") as Array<{
      id: string;
      token: string;
    }>;
    expect(mirrored).toEqual([expect.objectContaining({ id: "theme-1", token })]);
  });

  it("keeps delete rights after a reload when localStorage threw QuotaExceededError", () => {
    local.failWritesWith(quotaError());
    const token = validToken(2);
    expect(saveAnonDeleteToken("theme-reload", token)).toEqual({
      persisted: false,
      evictedCount: 0,
    });
    expect(local.raw(STORAGE_KEY)).toBeNull();

    // F5 / Cmd+R: module memory is gone, the tab's sessionStorage is not.
    resetAnonDeleteTokenSessionForTests();

    expect(hasAnonDeleteToken("theme-reload")).toBe(true);
    expect(getAnonDeleteToken("theme-reload")).toBe(token);
    expect(isAnonDeleteTokenPersisted("theme-reload")).toBe(false);
    expect(listAnonDeleteTokenIds()).toEqual(["theme-reload"]);
  });

  it("keeps delete rights after a reload when localStorage is blocked entirely", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new DOMException("Access denied", "SecurityError");
      },
      sessionStorage: session,
    });
    const token = validToken(3);
    expect(saveAnonDeleteToken("theme-blocked", token)).toEqual({
      persisted: false,
      evictedCount: 0,
    });
    resetAnonDeleteTokenSessionForTests();
    expect(getAnonDeleteToken("theme-blocked")).toBe(token);
  });

  it("removes a token from memory, sessionStorage, and localStorage", () => {
    saveAnonDeleteToken("theme-r", validToken(4));
    removeAnonDeleteToken("theme-r");
    resetAnonDeleteTokenSessionForTests();
    expect(hasAnonDeleteToken("theme-r")).toBe(false);
    expect(local.raw(STORAGE_KEY)).toBeNull();
    expect(session.raw(SESSION_KEY)).toBeNull();
  });

  it("matches theme UUIDs case-insensitively across reloads", () => {
    const token = validToken(5);
    saveAnonDeleteToken("4F7F15D4-52D8-4E62-8F38-FB6F16D38A21", token);
    resetAnonDeleteTokenSessionForTests();
    expect(getAnonDeleteToken("4f7f15d4-52d8-4e62-8f38-fb6f16d38a21")).toBe(token);
    expect(isAnonDeleteTokenPersisted("4f7f15d4-52d8-4e62-8f38-fb6f16d38a21")).toBe(true);
  });

  it("trims older entries on QuotaExceededError so the newest token still persists", () => {
    // One stored entry serializes to ~90 chars; allow roughly 3 entries.
    const capped = makeCappedStorage(300);
    vi.stubGlobal("window", { localStorage: capped, sessionStorage: session });
    expect(saveAnonDeleteToken("old-1", validToken(11)).persisted).toBe(true);
    expect(saveAnonDeleteToken("old-2", validToken(12)).persisted).toBe(true);
    expect(saveAnonDeleteToken("old-3", validToken(13)).persisted).toBe(true);
    expect(JSON.parse(capped.raw(STORAGE_KEY) ?? "[]")).toHaveLength(3);

    // 4 entries no longer fit: keep the 3 newest, dropping only the oldest (old-1).
    const result = saveAnonDeleteToken("newest", validToken(14));
    expect(result).toEqual({ persisted: true, evictedCount: 1 });

    const stored = JSON.parse(capped.raw(STORAGE_KEY) ?? "[]") as Array<{ id: string }>;
    expect(stored.map((entry) => entry.id)).toEqual(["newest", "old-3", "old-2"]);
    expect(isAnonDeleteTokenPersisted("newest")).toBe(true);
    expect(isAnonDeleteTokenPersisted("old-2")).toBe(true);
    expect(isAnonDeleteTokenPersisted("old-1")).toBe(false);
    resetAnonDeleteTokenSessionForTests();
    expect(getAnonDeleteToken("newest")).toBe(validToken(14));
  });

  it("drops just one old token when near-full storage is a single entry over quota", () => {
    const capped = makeCappedStorage(Number.MAX_SAFE_INTEGER);
    vi.stubGlobal("window", { localStorage: capped, sessionStorage: session });
    for (let i = 0; i < 40; i += 1) {
      expect(saveAnonDeleteToken(seedId(i), validToken(100 + i)).persisted).toBe(true);
    }
    const raw40 = capped.raw(STORAGE_KEY) ?? "";
    expect(JSON.parse(raw40)).toHaveLength(40);
    // Storage is now exactly full: 40 equal-size entries fit, 41 do not.
    capped.setMaxChars(raw40.length);

    const result = saveAnonDeleteToken(seedId(999), validToken(999));
    expect(result).toEqual({ persisted: true, evictedCount: 1 });
    const stored = JSON.parse(capped.raw(STORAGE_KEY) ?? "[]") as Array<{ id: string }>;
    expect(stored).toHaveLength(40);
    expect(stored[0]?.id).toBe(seedId(999));
    expect(stored.at(-1)?.id).toBe(seedId(1));
    expect(isAnonDeleteTokenPersisted(seedId(0))).toBe(false);
  });

  it("binary-searches the longest newest-first prefix that fits when storage shrank further", () => {
    const capped = makeCappedStorage(Number.MAX_SAFE_INTEGER);
    vi.stubGlobal("window", { localStorage: capped, sessionStorage: session });
    for (let i = 0; i < 40; i += 1) {
      saveAnonDeleteToken(seedId(i), validToken(100 + i));
    }
    const seeded = JSON.parse(capped.raw(STORAGE_KEY) ?? "[]") as unknown[];
    // Room for exactly 25 equal-size entries (ids and savedAt widths are identical).
    capped.setMaxChars(JSON.stringify(seeded.slice(0, 25)).length);

    const callsBefore = capped.setItemCalls();
    const result = saveAnonDeleteToken(seedId(999), validToken(999));
    expect(result).toEqual({ persisted: true, evictedCount: 16 });
    const stored = JSON.parse(capped.raw(STORAGE_KEY) ?? "[]") as Array<{ id: string }>;
    expect(stored.map((entry) => entry.id)).toEqual([
      seedId(999),
      ...Array.from({ length: 24 }, (_, k) => seedId(39 - k)),
    ]);
    // full + (n-1) + log2 probes, not a linear walk.
    expect(capped.setItemCalls() - callsBefore).toBeLessThanOrEqual(2 + 6);
  });

  it("reports persisted:false with no evictions when even the newest entry alone does not fit", () => {
    const capped = makeCappedStorage(10);
    vi.stubGlobal("window", { localStorage: capped, sessionStorage: session });
    expect(saveAnonDeleteToken("theme-full", validToken(21))).toEqual({
      persisted: false,
      evictedCount: 0,
    });
    resetAnonDeleteTokenSessionForTests();
    expect(getAnonDeleteToken("theme-full")).toBe(validToken(21));
  });
});

describe("probeAnonDeleteTokenStorage", () => {
  const PROBE_KEY = "huefy:delete-tokens:probe";

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns local when localStorage accepts a token-sized payload and cleans up the probe key", () => {
    const local = makeStorage();
    const session = makeStorage();
    vi.stubGlobal("window", { localStorage: local, sessionStorage: session });

    expect(probeAnonDeleteTokenStorage()).toBe("local");
    expect(local.raw(PROBE_KEY)).toBeNull();
    expect(session.raw(PROBE_KEY)).toBeNull();
  });

  it("returns session when localStorage is blocked or too full for a ~120-byte token entry", () => {
    const blocked = makeStorage();
    blocked.failWritesWith(new DOMException("Blocked", "SecurityError"));
    const session = makeStorage();
    vi.stubGlobal("window", { localStorage: blocked, sessionStorage: session });
    expect(probeAnonDeleteTokenStorage()).toBe("session");
    expect(session.raw(PROBE_KEY)).toBeNull();

    // 50 bytes allows tiny probes, but cannot store a real ~120-byte delete token entry.
    const almostFull = makeCappedStorage(50);
    vi.stubGlobal("window", { localStorage: almostFull, sessionStorage: session });
    expect(probeAnonDeleteTokenStorage()).toBe("session");
    expect(almostFull.raw(PROBE_KEY)).toBeNull();
    expect(session.raw(PROBE_KEY)).toBeNull();
  });

  it("returns none when both localStorage and sessionStorage throw, are too full, or drop writes", () => {
    const localBlocked = makeStorage();
    localBlocked.failWritesWith(new DOMException("Blocked", "SecurityError"));
    const sessionBlocked = makeStorage();
    sessionBlocked.failWritesWith(quotaError());
    vi.stubGlobal("window", { localStorage: localBlocked, sessionStorage: sessionBlocked });
    expect(probeAnonDeleteTokenStorage()).toBe("none");

    // Getters themselves throw SecurityError (strict cookie/site-data block).
    const throwingWindow = {};
    for (const area of ["localStorage", "sessionStorage"] as const) {
      Object.defineProperty(throwingWindow, area, {
        get() {
          throw new DOMException("Access denied", "SecurityError");
        },
      });
    }
    vi.stubGlobal("window", throwingWindow);
    expect(probeAnonDeleteTokenStorage()).toBe("none");

    // Both areas capped below ~120 bytes.
    vi.stubGlobal("window", {
      localStorage: makeCappedStorage(64),
      sessionStorage: makeCappedStorage(64),
    });
    expect(probeAnonDeleteTokenStorage()).toBe("none");

    // Silent write drop (setItem does not throw, getItem returns null).
    const noopStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
    vi.stubGlobal("window", { localStorage: noopStorage, sessionStorage: noopStorage });
    expect(probeAnonDeleteTokenStorage()).toBe("none");
  });

  it("always cleans up the probe key in finally even if getItem throws after setItem", () => {
    const local = makeStorage();
    const removeSpy = vi.spyOn(local, "removeItem");
    const brokenRead = {
      ...local,
      getItem: () => {
        throw new Error("read failure");
      },
    };
    const session = makeStorage();
    vi.stubGlobal("window", { localStorage: brokenRead, sessionStorage: session });

    expect(probeAnonDeleteTokenStorage()).toBe("session");
    expect(removeSpy).toHaveBeenCalledWith(PROBE_KEY);
    expect(local.raw(PROBE_KEY)).toBeNull();
  });
});
