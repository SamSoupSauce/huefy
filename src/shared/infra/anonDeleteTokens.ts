const ANON_DELETE_TOKENS_KEY = "huefy:delete-tokens:v1";
const ANON_DELETE_TOKENS_SESSION_KEY = "huefy:delete-tokens:session:v1";
export const MAX_STORED_DELETE_TOKENS = 500;
const DELETE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type StoredTokenEntry = {
  id: string;
  token: string;
  savedAt: number;
};

type StorageArea = "localStorage" | "sessionStorage";

export type SaveAnonDeleteTokenResult = {
  /** True only when the token was written to localStorage. */
  persisted: boolean;
  /** Older stored tokens dropped from localStorage (cap or quota trimming). */
  evictedCount: number;
};

/**
 * Tab-lifetime copy of every token saved in this page load. Together with the
 * sessionStorage mirror, delete keeps working (also across reloads of the same
 * tab) when localStorage is full, blocked, or in private mode; callers learn
 * about it from `persisted: false`.
 */
const sessionEntries = new Map<string, StoredTokenEntry>();

/** Theme ids are UUIDs; compare them case-insensitively so a reload never misses. */
const normalizeThemeId = (raw?: string | null): string => {
  const id = typeof raw === "string" ? raw.trim() : "";
  return UUID_RE.test(id) ? id.toLowerCase() : id;
};

const getStorage = (area: StorageArea): Storage | null => {
  if (typeof window === "undefined") return null;
  try {
    return window[area] ?? null;
  } catch {
    return null;
  }
};

const storageKey = (area: StorageArea) =>
  area === "localStorage" ? ANON_DELETE_TOKENS_KEY : ANON_DELETE_TOKENS_SESSION_KEY;

const parseEntries = (raw: string | null): StoredTokenEntry[] => {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: StoredTokenEntry[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const id = normalizeThemeId(typeof rec.id === "string" ? rec.id : "");
      const token = typeof rec.token === "string" ? rec.token.trim() : "";
      const savedAt =
        typeof rec.savedAt === "number" && Number.isFinite(rec.savedAt) ? rec.savedAt : 0;
      if (!id || !DELETE_TOKEN_RE.test(token) || seen.has(id)) continue;
      seen.add(id);
      valid.push({ id, token, savedAt });
    }
    return valid.slice(0, MAX_STORED_DELETE_TOKENS);
  } catch {
    return [];
  }
};

/** `null` means the storage area could not be read at all (blocked/unavailable). */
const readEntries = (area: StorageArea): StoredTokenEntry[] | null => {
  const storage = getStorage(area);
  if (!storage) return null;
  try {
    return parseEntries(storage.getItem(storageKey(area)));
  } catch {
    return null;
  }
};

const tryWriteEntries = (area: StorageArea, entries: StoredTokenEntry[]): boolean => {
  const storage = getStorage(area);
  if (!storage) return false;
  try {
    if (entries.length === 0) {
      storage.removeItem(storageKey(area));
    } else {
      storage.setItem(storageKey(area), JSON.stringify(entries));
    }
    return true;
  } catch {
    return false;
  }
};

/**
 * Writes the newest-first `entries`. When the full write throws (e.g.
 * QuotaExceededError), it keeps the longest newest-first prefix that still
 * fits, so near-full storage drops only as many of the oldest tokens as it
 * must: first `length - 1` (the common one-token-over case), then a binary
 * search over `[1, length - 2]`. A failed `setItem` leaves the previous value
 * in place, and successful probes only grow, so the last successful write is
 * the longest prefix that fits.
 * Returns how many entries were stored, or -1 when nothing could be written.
 */
const writeEntriesWithTrim = (area: StorageArea, entries: StoredTokenEntry[]): number => {
  const total = entries.length;
  if (total === 0) return tryWriteEntries(area, entries) ? 0 : -1;
  if (tryWriteEntries(area, entries)) return total;
  if (total === 1) return -1;
  if (tryWriteEntries(area, entries.slice(0, total - 1))) return total - 1;

  let lo = 1;
  let hi = total - 2;
  let best = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (tryWriteEntries(area, entries.slice(0, mid))) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
};

const removeFromArea = (area: StorageArea, id: string) => {
  const current = readEntries(area);
  if (!current) return;
  const filtered = current.filter((entry) => entry.id !== id);
  if (filtered.length !== current.length) {
    tryWriteEntries(area, filtered);
  }
};

const findEntry = (id: string): StoredTokenEntry | undefined =>
  sessionEntries.get(id) ??
  readEntries("sessionStorage")?.find((entry) => entry.id === id) ??
  readEntries("localStorage")?.find((entry) => entry.id === id);

export const saveAnonDeleteToken = (
  themeId: string,
  deleteToken: string,
): SaveAnonDeleteTokenResult => {
  const id = normalizeThemeId(themeId);
  const token = typeof deleteToken === "string" ? deleteToken.trim() : "";
  if (!id || !DELETE_TOKEN_RE.test(token)) return { persisted: false, evictedCount: 0 };
  const entry = { id, token, savedAt: Date.now() };
  sessionEntries.set(id, entry);

  // Tab mirror first: it is what survives a reload when localStorage fails.
  const sessionCurrent = readEntries("sessionStorage");
  if (sessionCurrent) {
    const sessionNext = [entry, ...sessionCurrent.filter((stored) => stored.id !== id)];
    writeEntriesWithTrim("sessionStorage", sessionNext.slice(0, MAX_STORED_DELETE_TOKENS));
  }

  const current = readEntries("localStorage");
  // Unreadable localStorage: never overwrite what may still be there.
  if (!current) return { persisted: false, evictedCount: 0 };
  const next = [entry, ...current.filter((stored) => stored.id !== id)];
  const kept = next.slice(0, MAX_STORED_DELETE_TOKENS);
  const storedCount = writeEntriesWithTrim("localStorage", kept);
  if (storedCount < 1) return { persisted: false, evictedCount: 0 };
  return { persisted: true, evictedCount: next.length - storedCount };
};

export const getAnonDeleteToken = (themeId?: string | null): string | null => {
  const id = normalizeThemeId(themeId);
  if (!id) return null;
  return findEntry(id)?.token ?? null;
};

export const hasAnonDeleteToken = (themeId?: string | null): boolean =>
  getAnonDeleteToken(themeId) !== null;

/** False when the token for this theme is not in localStorage (tab-only). */
export const isAnonDeleteTokenPersisted = (themeId?: string | null): boolean => {
  const id = normalizeThemeId(themeId);
  if (!id) return false;
  return readEntries("localStorage")?.some((entry) => entry.id === id) ?? false;
};

export const removeAnonDeleteToken = (themeId?: string | null): void => {
  const id = normalizeThemeId(themeId);
  if (!id) return;
  sessionEntries.delete(id);
  removeFromArea("sessionStorage", id);
  removeFromArea("localStorage", id);
};

export const listAnonDeleteTokenIds = (): string[] => {
  const ids = [...sessionEntries.values()]
    .sort((a, b) => b.savedAt - a.savedAt)
    .map((entry) => entry.id);
  const seen = new Set(ids);
  for (const area of ["sessionStorage", "localStorage"] as const) {
    for (const entry of readEntries(area) ?? []) {
      if (!seen.has(entry.id)) {
        seen.add(entry.id);
        ids.push(entry.id);
      }
    }
  }
  return ids;
};

export type AnonDeleteTokenStorage = "local" | "session" | "none";

const PROBE_KEY = "huefy:delete-tokens:probe";
// About one stored entry: {"id":"<uuid>","token":"<43 chars>","savedAt":<ms>}.
const PROBE_VALUE = JSON.stringify([
  { id: "00000000-0000-4000-8000-000000000000", token: "x".repeat(43), savedAt: 1_800_000_000_000 },
]);

const canStoreToken = (area: StorageArea): boolean => {
  const storage = getStorage(area);
  if (!storage) return false;
  try {
    storage.setItem(PROBE_KEY, PROBE_VALUE);
    return storage.getItem(PROBE_KEY) === PROBE_VALUE;
  } catch {
    return false;
  } finally {
    try {
      storage.removeItem(PROBE_KEY);
    } catch {
      /* the write failed too; nothing to clean up */
    }
  }
};

/**
 * Where a newly published theme's delete token can live. "session" still
 * survives reloads of this tab; "none" means the delete right would be lost on
 * the next reload, so anonymous publishing must not start.
 */
export const probeAnonDeleteTokenStorage = (): AnonDeleteTokenStorage => {
  if (canStoreToken("localStorage")) return "local";
  if (canStoreToken("sessionStorage")) return "session";
  return "none";
};

/** Test-only: forget the in-memory copy (simulates a page reload in the same tab). */
export const resetAnonDeleteTokenSessionForTests = (): void => {
  sessionEntries.clear();
};
