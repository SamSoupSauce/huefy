import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir, rm, stat } from "node:fs/promises";
import * as path from "node:path";
import { writeFileAtomic } from "./atomicFile";
import { planDraftRecovery, type PendingEdits } from "./draftMerge";
import {
  MAX_STUDIO_SAVED_VARIANTS,
  MAX_STUDIO_DRAFT_BYTES,
  validateStudioDraft,
  type StoredStudioDraftPayload as Draft,
  type StudioDraftReadResult,
  type StudioDraftStorage,
  type StudioDraftWriteResult,
} from "./studioDraftStorage";

export type ResolveDraftConflict = (details: {
  draft: Draft;
  conflicts: string[];
  overflow: boolean;
  unconfirmedCache?: boolean;
}) => Promise<"recover" | "discard" | undefined>;

type Checkpoint = PendingEdits & {
  version: 1;
  id: string;
  seq: number;
  pid: number;
  editId?: string;
  prior?: { seq: number; draft: Draft };
};

const pendingName = (id: string) => `studio-draft.pending.${id}.json`;
const active = new Set<string>();
const tails = new WeakMap<StudioDraftStorage, Promise<void>>();
const validEditId = (v: unknown): v is string =>
  typeof v === "string" && /^[a-z0-9-]{1,40}:\d{1,15}$/.test(v);
const nonnegative = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function checked(raw: unknown): Draft {
  const result = validateStudioDraft(raw);
  if (!result.ok) throw new Error(result.error);
  return result.draft;
}

function readIds(raw: unknown): string[] {
  if (
    !Array.isArray(raw) ||
    raw.length > MAX_STUDIO_SAVED_VARIANTS ||
    raw.some((id) => typeof id !== "string" || !id || id.length > 160)
  ) {
    throw new Error("Invalid draft variant deletion list");
  }
  return raw;
}

async function load(file: string): Promise<Checkpoint> {
  // At most three normalized snapshots and a small identity/deletion envelope.
  if ((await stat(file)).size > 4 * MAX_STUDIO_DRAFT_BYTES) {
    throw new Error("Pending draft checkpoint exceeds its size limit");
  }
  const value = JSON.parse(await readFile(file, "utf8")) as Checkpoint;
  if (
    value?.version !== 1 ||
    pendingName(value.id) !== path.basename(file) ||
    (value.replacedSource !== undefined && typeof value.replacedSource !== "boolean") ||
    !nonnegative(value.seq) ||
    !nonnegative(value.pid) ||
    (value.editId !== undefined && !validEditId(value.editId)) ||
    (value.prior && !nonnegative(value.prior.seq))
  ) {
    throw new Error("Invalid pending draft checkpoint");
  }
  return {
    ...value,
    base: value.base === null ? null : checked(value.base),
    draft: checked(value.draft),
    deleted: readIds(value.deleted),
    ...(value.prior ? { prior: { seq: value.prior.seq, draft: checked(value.prior.draft) } } : {}),
  };
}

function isActive(record: Checkpoint) {
  if (!record.pid) return false;
  if (record.pid === process.pid) return active.has(record.id);
  // Signal 0 only probes whether another extension host is still running.
  try {
    process.kill(record.pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

// One channel per panel, with a single atomic checkpoint independent of the
// authoritative profile lock. Never wait for a stalled save to capture edit 2.
export function createPanelDraftChannel(
  storage: StudioDraftStorage,
  resolve?: ResolveDraftConflict,
  warn?: (message: string) => void,
) {
  const id = randomUUID();
  let seq = 0;
  let base: Draft | null = null;
  let latest: Checkpoint | undefined;
  let prior: Checkpoint["prior"];
  let writes = Promise.resolve();
  let scheduled: Promise<void> | undefined;
  let disposed = false;

  // Enqueue immediately, including the write-ahead barrier. A reopened panel must
  // wait for the old panel's saves and disposal, not just its first lock holder.
  function ordered<T>(work: () => Promise<T>) {
    const task = (tails.get(storage) ?? Promise.resolve()).then(work);
    tails.set(
      storage,
      task.then(
        () => {},
        () => {},
      ),
    );
    return task;
  }

  function persist(record: Checkpoint) {
    const dir = storage.getMirrorDir?.();
    if (!dir) return Promise.resolve();
    active.add(id);
    latest = record;
    // Bound a burst of slider events to one writer and one latest snapshot.
    // Every waiter observes the write (or failure) of its snapshot or a newer one.
    if (scheduled) return scheduled;
    scheduled = writes.then(async () => {
      scheduled = undefined;
      if (latest) await writeFileAtomic(path.join(dir, pendingName(id)), JSON.stringify(latest));
    });
    writes = scheduled.catch(() => {});
    return scheduled;
  }

  function stage(raw: unknown, isSave: boolean) {
    const draft = checked(raw);
    const meta = raw as { editId?: unknown; deletedVariantIds?: unknown; replacedSource?: unknown };
    const record: Checkpoint = {
      version: 1,
      id,
      seq: ++seq,
      pid: process.pid,
      draft,
      base,
      ...(validEditId(meta.editId) ? { editId: meta.editId } : {}),
      deleted: readIds(meta.deletedVariantIds ?? []),
      replacedSource: meta.replacedSource === true,
      ...(prior ? { prior } : {}),
    };
    if (isSave) prior = { seq: record.seq, draft };
    const ready = persist(record).then(
      () => null,
      (error) => String(error),
    );
    return { record, ready };
  }

  function anchorCommit(record: Checkpoint, revision: number) {
    base = { ...record.draft, revision };
    if (prior?.seq === record.seq) prior = undefined;
    // A timeout and retry can replace the single "prior" slot before the
    // original save lands. Anchor the newest edits to the actual commit so
    // a reset to the old color is still a delta. Do not acknowledge them.
    if (latest && latest.seq > record.seq && latest.prior?.seq !== record.seq) {
      return persist({ ...latest, base });
    }
  }

  async function retire(record: Checkpoint, file: string) {
    if (record.id === id) {
      if (latest?.seq !== record.seq) return;
      latest = undefined;
      // Serialize removal with a successor checkpoint to avoid unlinking it.
      const remove = writes.then(() => rm(file, { force: true }));
      writes = remove.catch(() => {});
      await remove;
    } else {
      await rm(file, { force: true });
    }
  }

  async function restore(cached?: unknown): Promise<StudioDraftReadResult> {
    try {
      await writes;
      const dir = storage.getMirrorDir?.();
      let host = await storage.readDraft();
      if (!host.ok || !dir || !existsSync(dir)) return host;
      const files = (await readdir(dir)).filter((name) =>
        /^studio-draft\.pending\.[0-9a-f-]{36}\.json$/.test(name),
      );
      const resolved = new Set(host.resolvedEditIds);
      for (const name of files) {
        const file = path.join(dir, name);
        let record: Checkpoint;
        try {
          record = await load(file);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
          // One damaged sidecar must not prevent access to a valid saved draft.
          if (name === pendingName(id)) throw e;
          warn?.("Huefy retained an unreadable recovery file and opened the saved draft.");
          continue;
        }
        if (record.id !== id && isActive(record)) continue;
        if (disposed) throw new Error("Panel closed during draft recovery");
        const verify = async () => {
          if (
            disposed ||
            (record.id === id && latest?.seq !== record.seq) ||
            (await load(file)).seq !== record.seq
          ) {
            throw new Error("Pending edits changed during recovery. Retry.");
          }
        };
        const revision = host.draft?.revision ?? host.clearedRevision ?? 0;
        const settled = host.settled?.[record.id] ?? 0;
        const obsolete =
          (record.draft.baseRevision ?? 0) < (host.clearedRevision ?? 0) ||
          settled >= record.seq ||
          (record.editId !== undefined && resolved.has(record.editId));
        const plan = planDraftRecovery(
          {
            ...record,
            base: record.prior?.seq === settled ? record.prior.draft : record.base,
          },
          host.draft,
          MAX_STUDIO_SAVED_VARIANTS,
        );
        let save = !obsolete && plan.changed;
        // A legacy writer may have cleared and recreated the same source. A
        // disjoint edit is safe to auto-merge only within known history.
        const uncertain = save && (record.draft.baseRevision ?? 0) < (host.inheritedRevision ?? 0);
        if (!obsolete && (plan.overflow || plan.conflicts.length || uncertain)) {
          // Never hold the profile file lock while asking for the user's choice.
          const choice = await resolve?.({
            ...plan,
            draft: record.draft,
            ...(uncertain && !plan.overflow && !plan.conflicts.length
              ? { unconfirmedCache: true }
              : {}),
          });
          if (!choice && record.id !== id) {
            // Keep this orphan unchanged for next time. Only suppress the matching
            // stale webview cache, not any newer edits from the current panel.
            if (record.editId) resolved.add(record.editId);
            continue;
          }
          if (!choice || (plan.overflow && choice === "recover")) {
            throw new Error("Recovery paused. Your pending draft is still available.");
          }
          save = choice === "recover";
        }
        if (save) {
          const result = await storage.saveDraft(
            { ...plan.merged, baseRevision: revision },
            {
              verifyRecovery: verify,
              checkpoint: record,
            },
          );
          if (!result.ok) return result;
          await retire(record, file);
        } else {
          await storage.finishRecovery(revision, record.editId, verify, () => retire(record, file));
        }
        if (record.editId) resolved.add(record.editId);
        host = await storage.readDraft();
        if (!host.ok) return host;
      }
      // A webview can outlive its journal and the bounded mirror receipt history.
      // An unconfirmed old cache is never allowed to overwrite a newer revision by itself.
      if (
        cached &&
        typeof cached === "object" &&
        "editId" in cached &&
        validEditId(cached.editId) &&
        !resolved.has(cached.editId)
      ) {
        const draft = checked(cached);
        const revision = host.draft?.revision ?? host.clearedRevision ?? 0;
        if ((draft.baseRevision ?? 0) < (host.clearedRevision ?? 0)) {
          resolved.add(cached.editId);
        } else if ((draft.baseRevision ?? 0) < revision) {
          const decision = await resolve?.({
            draft,
            conflicts: [],
            overflow: false,
            unconfirmedCache: true,
          });
          if (!decision || disposed)
            throw new Error("Review the older cached edits before saving.");
          const discard = decision === "discard";
          await storage.finishRecovery(
            revision,
            discard ? cached.editId : undefined,
            async () => {},
            async () => {},
          );
          if (discard) resolved.add(cached.editId);
          // On explicit recovery the webview replays only its pending roles via normal CAS.
        }
      }
      return { ...host, resolvedEditIds: [...resolved] };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  }

  return {
    checkpoint: async (raw: unknown) => {
      const error = await stage(raw, false).ready;
      if (error) throw new Error(error);
    },
    save: async (
      raw: unknown,
      requestId?: string,
      afterRequestId?: string,
    ): Promise<StudioDraftWriteResult> => {
      try {
        const { record, ready } = stage(raw, true);
        return await ordered(async () => {
          const error = await ready;
          if (error) return { ok: false as const, error };
          const result = await storage.saveDraft(record.draft, {
            requestId: requestId ? id + requestId : undefined,
            afterRequestId: afterRequestId ? id + afterRequestId : undefined,
            checkpoint: record,
            onCommit: (revision) => anchorCommit(record, revision),
          });
          if (result.ok) {
            const dir = storage.getMirrorDir?.();
            if (dir) await retire(record, path.join(dir, pendingName(id)));
          }
          return result;
        });
      } catch (error) {
        return { ok: false, error: String(error) };
      }
    },
    read: (cached?: unknown) =>
      ordered(async () => {
        const result = await restore(cached);
        if (result.ok) {
          // A consumer may edit the returned object in place. The three-way base
          // must always remain exactly what the host actually read.
          base = structuredClone(result.draft);
          prior = undefined;
        }
        return result;
      }),
    clear: () => {
      const clearThrough = seq;
      return ordered(async () => {
        const cleared = await storage.clearDraft();
        if (cleared.ok) {
          base = null;
          prior = undefined;
          const dir = storage.getMirrorDir?.();
          if (dir && latest && latest.seq <= clearThrough) {
            await retire(latest, path.join(dir, pendingName(id)));
          }
        }
        return cleared;
      }).catch((error): StudioDraftWriteResult => ({ ok: false, error: String(error) }));
    },
    dispose: () => {
      disposed = true;
      return ordered(async () => {
        try {
          if (latest) await persist({ ...latest, pid: 0 });
        } finally {
          active.delete(id);
        }
      });
    },
  };
}
