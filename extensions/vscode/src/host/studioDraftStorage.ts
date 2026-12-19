import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import * as path from "node:path";
import {
  isProfileLockOwnershipError,
  withProfileFileLock,
  writeFileAtomic,
  type ProfileFileLockLease,
  type ProfileFileLockOptions,
} from "./atomicFile";

export const STUDIO_DRAFT_STATE_KEY = "huefy.studioDraft.v1";
export const MAX_STUDIO_DRAFT_BYTES = 128 * 1024;
export const MAX_STUDIO_SAVED_VARIANTS = 10;

const TOKEN_KEYS = [
  "keyword",
  "string",
  "number",
  "comment",
  "type",
  "function",
  "variable",
  "operator",
  "property",
  "error",
] as const;

type TokenKey = (typeof TOKEN_KEYS)[number];

const UI_KEYS = ["background", "foreground", "selection", "activeLine"] as const;

export type StoredTheme = {
  name: string;
  ui: {
    background: string;
    foreground: string;
    selection: string;
    activeLine: string;
  };
  typography: {
    editorFontFamily: string;
    editorFontSize: number;
    editorLineHeight: number;
    editorLigatures: boolean;
    terminalFontFamily: string;
    terminalFontSize: number;
    terminalLineHeight: number;
  };
  tokens: Record<TokenKey, { color: string; locked?: boolean }>;
  meta: {
    createdAt: number;
    updatedAt: number;
  };
};

type StoredSourceKind = "active" | "installed" | "sample" | "default";

export type StoredStudioDraftVariant = {
  id: string;
  name: string;
  theme: StoredTheme;
  sourceTheme?: StoredTheme;
  sourceLabel?: string;
  sourceId?: string;
  sourceKind?: StoredSourceKind;
  updatedAt: number;
};

export type StoredStudioDraftPayload = {
  version: 1;
  sourceTheme: StoredTheme;
  editingTheme: StoredTheme;
  sourceLabel?: string;
  sourceId?: string;
  sourceKind?: StoredSourceKind;
  savedVariants?: StoredStudioDraftVariant[];
  updatedAt: number;
  revision?: number;
  baseRevision?: number;
};

export type StudioDraftBackingStore = {
  get: (key: string) => unknown;
  update: (key: string, value: unknown) => PromiseLike<void> | Promise<void>;
};

export type StudioDraftValidationResult =
  { ok: true; draft: StoredStudioDraftPayload } | { ok: false; error: string };

export type StudioDraftReadResult =
  | {
      ok: true;
      draft: StoredStudioDraftPayload | null;
      clearedRevision?: number;
      inheritedRevision?: number;
      settled?: Record<string, number>;
      resolvedEditIds?: string[];
    }
  | { ok: false; error: string };

export type StudioDraftWriteResult =
  | { ok: true; savedAt: number; revision: number }
  | { ok: false; error: string; conflict?: boolean; currentRevision?: number };

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

const normalizeHex = (input: unknown): string | null => {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  if (trimmed.length === 4) {
    const raw = trimmed.slice(1).toLowerCase();
    return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`;
  }
  return trimmed.toLowerCase();
};

const validateTheme = (input: unknown): StoredTheme | null => {
  if (!isPlainObject(input)) return null;
  if (typeof input.name !== "string" || input.name.trim().length === 0 || input.name.length > 160) {
    return null;
  }
  if (
    !isPlainObject(input.ui) ||
    !isPlainObject(input.tokens) ||
    !isPlainObject(input.typography)
  ) {
    return null;
  }
  if (!isPlainObject(input.meta)) return null;

  const ui: StoredTheme["ui"] = {
    background: "",
    foreground: "",
    selection: "",
    activeLine: "",
  };
  for (const key of UI_KEYS) {
    const color = normalizeHex(input.ui[key]);
    if (!color) return null;
    ui[key] = color;
  }

  const tokens = {} as StoredTheme["tokens"];
  for (const key of TOKEN_KEYS) {
    const rawToken = input.tokens[key];
    if (!isPlainObject(rawToken)) return null;
    const color = normalizeHex(rawToken.color);
    if (!color) return null;
    if (rawToken.locked !== undefined && typeof rawToken.locked !== "boolean") return null;
    tokens[key] = {
      color,
      ...(typeof rawToken.locked === "boolean" ? { locked: rawToken.locked } : {}),
    };
  }

  const rawTypo = input.typography;
  if (
    typeof rawTypo.editorFontFamily !== "string" ||
    rawTypo.editorFontFamily.length > 200 ||
    typeof rawTypo.editorFontSize !== "number" ||
    !Number.isFinite(rawTypo.editorFontSize) ||
    typeof rawTypo.editorLineHeight !== "number" ||
    !Number.isFinite(rawTypo.editorLineHeight) ||
    typeof rawTypo.editorLigatures !== "boolean" ||
    typeof rawTypo.terminalFontFamily !== "string" ||
    rawTypo.terminalFontFamily.length > 200 ||
    typeof rawTypo.terminalFontSize !== "number" ||
    !Number.isFinite(rawTypo.terminalFontSize) ||
    typeof rawTypo.terminalLineHeight !== "number" ||
    !Number.isFinite(rawTypo.terminalLineHeight)
  ) {
    return null;
  }

  const rawMeta = input.meta;
  if (
    typeof rawMeta.createdAt !== "number" ||
    !Number.isFinite(rawMeta.createdAt) ||
    typeof rawMeta.updatedAt !== "number" ||
    !Number.isFinite(rawMeta.updatedAt)
  ) {
    return null;
  }

  return {
    name: input.name.trim(),
    ui,
    typography: {
      editorFontFamily: rawTypo.editorFontFamily,
      editorFontSize: rawTypo.editorFontSize,
      editorLineHeight: rawTypo.editorLineHeight,
      editorLigatures: rawTypo.editorLigatures,
      terminalFontFamily: rawTypo.terminalFontFamily,
      terminalFontSize: rawTypo.terminalFontSize,
      terminalLineHeight: rawTypo.terminalLineHeight,
    },
    tokens,
    meta: {
      createdAt: rawMeta.createdAt,
      updatedAt: rawMeta.updatedAt,
    },
  };
};

const SOURCE_KIND_SET = new Set<StoredSourceKind>(["active", "installed", "sample", "default"]);

const normalizeSourceKind = (input: unknown): StoredSourceKind | undefined =>
  typeof input === "string" && SOURCE_KIND_SET.has(input as StoredSourceKind)
    ? (input as StoredSourceKind)
    : undefined;

const validateVariant = (input: unknown): StoredStudioDraftVariant | null => {
  if (!isPlainObject(input)) return null;
  if (typeof input.id !== "string" || input.id.trim().length === 0 || input.id.length > 160) {
    return null;
  }
  if (typeof input.name !== "string" || input.name.trim().length === 0 || input.name.length > 160) {
    return null;
  }
  if (typeof input.updatedAt !== "number" || !Number.isFinite(input.updatedAt)) {
    return null;
  }
  const theme = validateTheme(input.theme);
  if (!theme) return null;

  let sourceTheme: StoredTheme | undefined;
  if (input.sourceTheme !== undefined) {
    const validated = validateTheme(input.sourceTheme);
    if (!validated) return null;
    sourceTheme = validated;
  }

  return {
    id: input.id.trim(),
    name: input.name.trim(),
    theme,
    ...(sourceTheme ? { sourceTheme } : {}),
    ...(sourceTheme &&
    typeof input.sourceLabel === "string" &&
    input.sourceLabel.length <= 200 &&
    input.sourceLabel.trim()
      ? { sourceLabel: input.sourceLabel.trim() }
      : {}),
    ...(sourceTheme &&
    typeof input.sourceId === "string" &&
    input.sourceId.length <= 240 &&
    input.sourceId.trim()
      ? { sourceId: input.sourceId.trim() }
      : {}),
    ...(sourceTheme && normalizeSourceKind(input.sourceKind)
      ? { sourceKind: normalizeSourceKind(input.sourceKind) }
      : {}),
    updatedAt: input.updatedAt,
  };
};

export const validateStudioDraft = (
  input: unknown,
  maxBytes = MAX_STUDIO_DRAFT_BYTES,
): StudioDraftValidationResult => {
  if (!isPlainObject(input)) {
    return { ok: false, error: "Invalid studio draft payload" };
  }
  if (input.version !== 1) {
    return { ok: false, error: "Unsupported studio draft version" };
  }
  if (typeof input.updatedAt !== "number" || !Number.isFinite(input.updatedAt)) {
    return { ok: false, error: "Invalid studio draft timestamp" };
  }

  const sourceTheme = validateTheme(input.sourceTheme);
  const editingTheme = validateTheme(input.editingTheme);
  if (!sourceTheme || !editingTheme) {
    return { ok: false, error: "Invalid studio draft theme schema" };
  }

  let sourceLabel: string | undefined;
  if (input.sourceLabel !== undefined) {
    if (typeof input.sourceLabel !== "string" || input.sourceLabel.length > 200) {
      return { ok: false, error: "Invalid studio draft sourceLabel" };
    }
    if (input.sourceLabel.trim()) {
      sourceLabel = input.sourceLabel.trim();
    }
  }

  let sourceId: string | undefined;
  if (input.sourceId !== undefined) {
    if (typeof input.sourceId !== "string" || input.sourceId.length > 240) {
      return { ok: false, error: "Invalid studio draft sourceId" };
    }
    if (input.sourceId.trim()) {
      sourceId = input.sourceId.trim();
    }
  }

  let sourceKind: StoredSourceKind | undefined;
  if (input.sourceKind !== undefined) {
    const normalizedKind = normalizeSourceKind(input.sourceKind);
    if (!normalizedKind) {
      return { ok: false, error: "Invalid studio draft sourceKind" };
    }
    sourceKind = normalizedKind;
  }

  let savedVariants: StoredStudioDraftVariant[] | undefined;
  if (input.savedVariants !== undefined) {
    if (!Array.isArray(input.savedVariants)) {
      return { ok: false, error: "Invalid studio draft savedVariants" };
    }
    if (input.savedVariants.length > MAX_STUDIO_SAVED_VARIANTS) {
      return {
        ok: false,
        error: `Too many saved variants (max ${MAX_STUDIO_SAVED_VARIANTS})`,
      };
    }
    const parsedVariants: StoredStudioDraftVariant[] = [];
    for (const rawVariant of input.savedVariants) {
      const validated = validateVariant(rawVariant);
      if (!validated) {
        return { ok: false, error: "Invalid saved variant entry" };
      }
      parsedVariants.push(validated);
    }
    savedVariants = parsedVariants;
  }

  let revision: number | undefined;
  if (input.revision !== undefined) {
    if (
      typeof input.revision !== "number" ||
      !Number.isInteger(input.revision) ||
      input.revision < 0
    ) {
      return { ok: false, error: "Invalid studio draft revision" };
    }
    revision = input.revision;
  }

  let baseRevision: number | undefined;
  if (input.baseRevision !== undefined) {
    if (
      typeof input.baseRevision !== "number" ||
      !Number.isInteger(input.baseRevision) ||
      input.baseRevision < 0
    ) {
      return { ok: false, error: "Invalid studio draft baseRevision" };
    }
    baseRevision = input.baseRevision;
  }

  const normalized: StoredStudioDraftPayload = {
    version: 1,
    sourceTheme,
    editingTheme,
    ...(sourceLabel ? { sourceLabel } : {}),
    ...(sourceId ? { sourceId } : {}),
    ...(sourceKind ? { sourceKind } : {}),
    ...(savedVariants ? { savedVariants } : {}),
    updatedAt: input.updatedAt,
    ...(revision !== undefined ? { revision } : {}),
    ...(baseRevision !== undefined ? { baseRevision } : {}),
  };

  const serializedBytes = Buffer.byteLength(JSON.stringify(normalized), "utf8");
  if (serializedBytes > maxBytes) {
    return {
      ok: false,
      error: `Studio draft exceeds maximum size (${serializedBytes} > ${maxBytes} bytes)`,
    };
  }

  return { ok: true, draft: normalized };
};

export const createStudioDraftStorage = ({
  getStore,
  getMirrorDir,
  maxBytes = MAX_STUDIO_DRAFT_BYTES,
  now = () => Date.now(),
  lockOptions,
}: {
  getStore: () => StudioDraftBackingStore | null;
  getMirrorDir?: () => string | null;
  maxBytes?: number;
  now?: () => number;
  lockOptions?: ProfileFileLockOptions;
}) => {
  const getMirrorPath = () => {
    const dir = getMirrorDir?.();
    return dir ? path.join(dir, "studio-draft.v1.json") : null;
  };
  const getLockPath = () => {
    const dir = getMirrorDir?.();
    return dir ? path.join(dir, "studio-draft.lock") : null;
  };
  let serialChain: Promise<void> = Promise.resolve();
  const recentSaveOutcomes = new Map<string, { ok: boolean; revision?: number }>();
  const recordSaveOutcome = (requestId: string | undefined, result: StudioDraftWriteResult) => {
    if (!requestId) return;
    recentSaveOutcomes.set(requestId, {
      ok: result.ok,
      ...(result.ok ? { revision: result.revision } : {}),
    });
    if (recentSaveOutcomes.size > 64) {
      const oldestKey = recentSaveOutcomes.keys().next().value;
      if (oldestKey !== undefined) {
        recentSaveOutcomes.delete(oldestKey);
      }
    }
  };

  const enqueue = <T>(
    operation: (lease: ProfileFileLockLease | null) => Promise<T>,
  ): Promise<T> => {
    const guarded = () => {
      const lockPath = getLockPath();
      return lockPath
        ? withProfileFileLock(lockPath, (lease) => operation(lease), lockOptions)
        : operation(null);
    };
    const next = serialChain.then(guarded, guarded);
    serialChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const readAuthoritativeEntry = async (
    store: StudioDraftBackingStore,
  ): Promise<{ raw: unknown; clearedRevision?: number }> => {
    const mirrorPath = getMirrorPath();
    if (mirrorPath && existsSync(mirrorPath)) {
      try {
        const parsed = JSON.parse(await readFile(mirrorPath, "utf8")) as unknown;
        if (isPlainObject(parsed) && parsed.cleared === true) {
          const rev =
            typeof parsed.revision === "number" &&
            Number.isInteger(parsed.revision) &&
            parsed.revision >= 0
              ? parsed.revision
              : 0;
          return { raw: parsed, clearedRevision: rev };
        }
        return { raw: parsed };
      } catch {
        // Other extension hosts may have a stale globalState cache. Do not replace
        // the sole authoritative copy just because it could not be decoded.
        throw new Error("Could not read the saved Huefy draft. The file was left unchanged.");
      }
    }
    return { raw: store.get(STUDIO_DRAFT_STATE_KEY) };
  };

  const readCurrentRevision = (entry: { raw: unknown; clearedRevision?: number }): number => {
    if (entry.clearedRevision !== undefined) {
      return entry.clearedRevision;
    }
    if (entry.raw === undefined || entry.raw === null) return 0;
    const existing = validateStudioDraft(entry.raw, maxBytes);
    if (!existing.ok) throw new Error(existing.error);
    return existing.draft.revision ?? 0;
  };

  // Keep a clear watermark across subsequent writes and one receipt per outstanding
  // panel. A mirror rename may commit even if globalState.update subsequently fails.
  const mirrorMetadata = (entry: { raw: unknown; clearedRevision?: number }) => {
    const raw = isPlainObject(entry.raw) ? entry.raw : {};
    const clearedRevision =
      entry.clearedRevision ??
      (typeof raw.clearedRevision === "number" && Number.isSafeInteger(raw.clearedRevision)
        ? raw.clearedRevision
        : undefined);
    // Older hosts rewrite v1 without our clear watermark. Their last revision
    // starts a new trusted history; carry that boundary across later saves, even
    // if another panel is still live and its checkpoint is not yet recoverable.
    const revision =
      typeof raw.revision === "number" && Number.isSafeInteger(raw.revision) ? raw.revision : 0;
    const inheritedRevision =
      typeof raw.inheritedRevision === "number" &&
      Number.isSafeInteger(raw.inheritedRevision) &&
      raw.inheritedRevision >= 0 &&
      raw.inheritedRevision <= revision
        ? raw.inheritedRevision
        : revision;
    const settled: Record<string, number> = {};
    const dir = getMirrorDir?.();
    if (dir && isPlainObject(raw.settled)) {
      for (const [id, seq] of Object.entries(raw.settled)) {
        if (
          /^[0-9a-f-]{36}$/.test(id) &&
          typeof seq === "number" &&
          Number.isSafeInteger(seq) &&
          existsSync(path.join(dir, `studio-draft.pending.${id}.json`))
        )
          settled[id] = seq;
      }
    }
    return {
      ...(clearedRevision !== undefined ? { clearedRevision } : {}),
      inheritedRevision,
      ...(Object.keys(settled).length ? { settled } : {}),
      ...(Array.isArray(raw.resolvedEditIds)
        ? {
            resolvedEditIds: raw.resolvedEditIds
              .filter(
                (v): v is string => typeof v === "string" && /^[a-z0-9-]{1,40}:\d{1,15}$/.test(v),
              )
              .slice(-32),
          }
        : {}),
    };
  };

  return {
    getMirrorDir,
    finishRecovery: (
      revision: number,
      editId: string | undefined,
      verify: () => Promise<void>,
      retire: () => Promise<void>,
    ) =>
      enqueue(async (lease) => {
        const store = getStore();
        if (!store) throw new Error("Extension globalState unavailable");
        const entry = await readAuthoritativeEntry(store);
        if (readCurrentRevision(entry) !== revision) {
          throw new Error("Draft changed during recovery. Retry with the latest draft.");
        }
        await verify();
        await lease?.assertStillOwned();
        const mirrorPath = getMirrorPath();
        if (mirrorPath && editId && isPlainObject(entry.raw)) {
          // Another window can still hold the webview cache after the pending file
          // is retired. Persist this disposition without changing the draft revision.
          const previous = mirrorMetadata(entry).resolvedEditIds ?? [];
          if (!previous.includes(editId)) {
            const resolvedEditIds = [...previous, editId].slice(-32);
            await writeFileAtomic(
              mirrorPath,
              JSON.stringify({ ...entry.raw, resolvedEditIds }),
              lease ? { beforeRename: () => lease.assertStillOwned() } : undefined,
            );
          }
        }
        await lease?.assertStillOwned();
        await retire();
      }),

    readDraft: (): Promise<StudioDraftReadResult> =>
      enqueue(async () => {
        const store = getStore();
        if (!store) {
          return { ok: false, error: "Extension globalState unavailable" };
        }
        try {
          const entry = await readAuthoritativeEntry(store);
          const raw = entry.raw;
          if (entry.clearedRevision !== undefined || raw === undefined || raw === null) {
            return { ok: true, draft: null, ...mirrorMetadata(entry) };
          }
          const validation = validateStudioDraft(raw, maxBytes);
          if (!validation.ok) {
            return { ok: false, error: validation.error };
          }
          return { ok: true, draft: validation.draft, ...mirrorMetadata(entry) };
        } catch (error) {
          return { ok: false, error: String(error) };
        }
      }),

    saveDraft: (
      rawDraft: unknown,
      saveOptions?: {
        requestId?: string;
        afterRequestId?: string;
        checkpoint?: { id: string; seq: number; editId?: string };
        verifyRecovery?: () => Promise<void>;
        onCommit?: (revision: number) => void | Promise<void>;
      },
    ): Promise<StudioDraftWriteResult> => {
      const validation = validateStudioDraft(rawDraft, maxBytes);
      if (!validation.ok) {
        const failed: StudioDraftWriteResult = { ok: false, error: validation.error };
        recordSaveOutcome(saveOptions?.requestId, failed);
        return Promise.resolve(failed);
      }

      return enqueue(async (lease) => {
        const store = getStore();
        if (!store) {
          const failed: StudioDraftWriteResult = {
            ok: false,
            error: "Extension globalState unavailable",
          };
          recordSaveOutcome(saveOptions?.requestId, failed);
          return failed;
        }
        try {
          if (lease) {
            await lease.assertStillOwned();
          }

          let expectedBase = validation.draft.baseRevision;
          if (saveOptions?.afterRequestId) {
            const prior = recentSaveOutcomes.get(saveOptions.afterRequestId);
            if (prior && prior.ok && typeof prior.revision === "number") {
              expectedBase = prior.revision;
            } else {
              const conflictResult: StudioDraftWriteResult = {
                ok: false,
                conflict: true,
                error: "Prior chained studio draft save did not succeed",
              };
              recordSaveOutcome(saveOptions.requestId, conflictResult);
              return conflictResult;
            }
          }

          const entry = await readAuthoritativeEntry(store);
          const currentRevision = readCurrentRevision(entry);
          await saveOptions?.verifyRecovery?.();
          if (expectedBase !== undefined && expectedBase !== currentRevision) {
            const conflictResult: StudioDraftWriteResult = {
              ok: false,
              conflict: true,
              currentRevision,
              error: `Stale studio draft revision (expected ${expectedBase}, current ${currentRevision})`,
            };
            recordSaveOutcome(saveOptions?.requestId, conflictResult);
            return conflictResult;
          }

          const nextRevision = currentRevision + 1;
          const draftToStore: StoredStudioDraftPayload = { ...validation.draft };
          delete draftToStore.baseRevision;
          draftToStore.revision = nextRevision;

          const mirrorPath = getMirrorPath();
          if (mirrorPath) {
            if (lease) {
              await lease.assertStillOwned();
            }
            const metadata = mirrorMetadata(entry);
            const receipt = saveOptions?.checkpoint;
            if (receipt) {
              metadata.settled = { ...metadata.settled, [receipt.id]: receipt.seq };
              if (receipt.editId) {
                metadata.resolvedEditIds = [
                  ...(metadata.resolvedEditIds ?? []),
                  receipt.editId,
                ].slice(-32);
              }
            }
            await writeFileAtomic(
              mirrorPath,
              `${JSON.stringify({ ...draftToStore, ...metadata }, null, 2)}\n`,
              lease ? { beforeRename: () => lease.assertStillOwned() } : undefined,
            );
            // This snapshot is authoritative even if the secondary globalState
            // write later stalls or fails. Keep the normal save result separate.
            await saveOptions?.onCommit?.(nextRevision);
          }
          if (lease) {
            await lease.assertStillOwned();
          }
          await store.update(STUDIO_DRAFT_STATE_KEY, draftToStore);
          if (!mirrorPath) await saveOptions?.onCommit?.(nextRevision);
          const okResult: StudioDraftWriteResult = {
            ok: true,
            savedAt: now(),
            revision: nextRevision,
          };
          recordSaveOutcome(saveOptions?.requestId, okResult);
          return okResult;
        } catch (error) {
          const failed: StudioDraftWriteResult = isProfileLockOwnershipError(error)
            ? { ok: false, conflict: true, error: String(error) }
            : { ok: false, error: String(error) };
          recordSaveOutcome(saveOptions?.requestId, failed);
          return failed;
        }
      });
    },

    clearDraft: (): Promise<StudioDraftWriteResult> =>
      enqueue(async (lease) => {
        recentSaveOutcomes.clear();
        const store = getStore();
        if (!store) {
          return { ok: false, error: "Extension globalState unavailable" };
        }
        try {
          if (lease) {
            await lease.assertStillOwned();
          }
          const currentRevision = readCurrentRevision(await readAuthoritativeEntry(store));
          const mirrorPath = getMirrorPath();
          if (mirrorPath) {
            if (lease) {
              await lease.assertStillOwned();
            }
            await writeFileAtomic(
              mirrorPath,
              `${JSON.stringify({ version: 1, cleared: true, revision: currentRevision + 1 }, null, 2)}\n`,
              lease ? { beforeRename: () => lease.assertStillOwned() } : undefined,
            );
          }
          if (lease) {
            await lease.assertStillOwned();
          }
          await store.update(STUDIO_DRAFT_STATE_KEY, undefined);
          return { ok: true, savedAt: now(), revision: currentRevision + 1 };
        } catch (error) {
          if (isProfileLockOwnershipError(error)) {
            return {
              ok: false,
              conflict: true,
              error: String(error),
            };
          }
          return { ok: false, error: String(error) };
        }
      }),
  };
};

export type StudioDraftStorage = ReturnType<typeof createStudioDraftStorage>;
