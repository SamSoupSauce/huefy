import {
  access,
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const RETRYABLE_RENAME_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const RENAME_BACKOFF_MS = [15, 30, 60, 120, 240];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const renameWithRetry = async (
  fromPath: string,
  toPath: string,
  options: {
    beforeAttempt?: () => Promise<void>;
    renameFn?: (from: string, to: string) => Promise<void>;
  } = {},
) => {
  const renameImpl = options.renameFn ?? rename;
  let attempt = 0;
  while (true) {
    if (options.beforeAttempt) {
      await options.beforeAttempt();
    }
    try {
      await renameImpl(fromPath, toPath);
      return;
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String((error as { code?: unknown }).code)
          : undefined;
      if (code && RETRYABLE_RENAME_CODES.has(code) && attempt < RENAME_BACKOFF_MS.length) {
        await sleep(RENAME_BACKOFF_MS[attempt]);
        attempt += 1;
        continue;
      }
      throw error;
    }
  }
};

const pathExistsAsync = async (targetPath: string): Promise<boolean> => {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
};

const getErrCode = (error: unknown): string | undefined =>
  error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code)
    : undefined;

type PublishedRecord = {
  targetPath: string;
  ino: number | null;
};

type BatchLockOptions = {
  timeoutMs?: number;
  staleMs?: number;
  heartbeatMs?: number;
  now?: () => number;
  openFn?: typeof open;
};

type ExportDirLockLease = {
  isStillOwned: () => Promise<boolean>;
  assertStillOwned: () => Promise<void>;
};

const withExportDirLock = async <T>(
  dirPath: string,
  operation: (lease: ExportDirLockLease) => Promise<T>,
  options: BatchLockOptions = {},
): Promise<T> => {
  const lockPath = path.join(dirPath, ".huefy-export.lock");
  const timeoutMs = options.timeoutMs ?? 8000;
  const staleMs = options.staleMs ?? 15000;
  const nowFn = options.now ?? Date.now;
  const openImpl = options.openFn ?? open;
  const heartbeatMs = options.heartbeatMs ?? Math.max(50, Math.min(4000, Math.floor(staleMs / 3)));
  const token = `${process.pid}-${nowFn()}-${Math.random().toString(36).slice(2, 10)}`;
  const deadline = nowFn() + timeoutMs;
  let ownerIno: number | null = null;
  let lastHeartbeatAt = nowFn();

  const readLockSnap = async (p: string) => {
    let snapFh: Awaited<ReturnType<typeof open>> | null = null;
    try {
      snapFh = await open(p, "r");
      const [sInfo, sRaw] = await Promise.all([snapFh.stat(), snapFh.readFile("utf8")]);
      let sToken: string | null = null;
      try {
        const parsed = JSON.parse(sRaw) as { token?: unknown };
        if (typeof parsed.token === "string") sToken = parsed.token;
      } catch {
        sToken = null;
      }
      return { ino: sInfo.ino, mtimeMs: sInfo.mtimeMs, token: sToken };
    } catch {
      return null;
    } finally {
      if (snapFh) await snapFh.close().catch(() => undefined);
    }
  };

  const releaseOwned = async () => {
    const snap = await readLockSnap(lockPath);
    if (!snap) return;
    if (snap.token !== token) return;
    if (ownerIno !== null && snap.ino !== ownerIno) return;
    await rm(lockPath, { force: true }).catch(() => undefined);
  };

  await mkdir(dirPath, { recursive: true });
  while (true) {
    if (nowFn() >= deadline) {
      throw new Error(`Timed out waiting for export directory lock: ${lockPath}`);
    }
    try {
      const fh = await openImpl(lockPath, "wx");
      let wrotePayload = false;
      try {
        const acquiredAt = nowFn();
        await fh.writeFile(
          `${JSON.stringify({ token, pid: process.pid, at: acquiredAt })}\n`,
          "utf8",
        );
        const info = typeof fh.stat === "function" ? await fh.stat().catch(() => null) : null;
        ownerIno = info ? info.ino : null;
        lastHeartbeatAt = acquiredAt;
        wrotePayload = true;
      } finally {
        await fh.close().catch(() => undefined);
        if (!wrotePayload) {
          await rm(lockPath, { force: true }).catch(() => undefined);
        }
      }
      if (options.now) {
        const ts = new Date(lastHeartbeatAt);
        await utimes(lockPath, ts, ts).catch(() => undefined);
      }
      if (nowFn() >= deadline) {
        await releaseOwned();
        throw new Error(`Timed out waiting for export directory lock: ${lockPath}`);
      }
      break;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("Timed out waiting for export directory lock")
      ) {
        throw error;
      }
      const code = getErrCode(error);
      if (code !== "EEXIST" && code !== "EPERM" && code !== "EACCES" && code !== "EBUSY") {
        throw error;
      }
      if (code === "EEXIST") {
        const firstSnap = await readLockSnap(lockPath);
        if (firstSnap && nowFn() - firstSnap.mtimeMs > staleMs) {
          const guardPath = `${lockPath}.evict.guard`;
          let guardFh: Awaited<ReturnType<typeof open>> | null = null;
          let guardCreated = false;
          try {
            guardFh = await openImpl(guardPath, "wx");
            guardCreated = true;
            const toClose = guardFh;
            guardFh = null;
            await toClose.close();
            if (options.now) {
              const gTs = new Date(nowFn());
              await utimes(guardPath, gTs, gTs).catch(() => undefined);
            }
            const confirmed = await readLockSnap(lockPath);
            if (
              confirmed &&
              confirmed.ino === firstSnap.ino &&
              confirmed.token === firstSnap.token &&
              nowFn() - confirmed.mtimeMs > staleMs
            ) {
              await rm(lockPath, { force: true }).catch(() => undefined);
              continue;
            }
          } catch (guardError) {
            if (guardFh) await guardFh.close().catch(() => undefined);
            if (!guardCreated && getErrCode(guardError) === "EEXIST") {
              const guardSnap = await readLockSnap(guardPath);
              if (guardSnap && nowFn() - guardSnap.mtimeMs > Math.min(staleMs, 5000)) {
                await rm(guardPath, { force: true }).catch(() => undefined);
              }
            }
          } finally {
            if (guardCreated) {
              await rm(guardPath, { force: true }).catch(() => undefined);
            }
          }
        }
      }
      const remaining = deadline - nowFn();
      if (remaining <= 0) {
        throw new Error(`Timed out waiting for export directory lock: ${lockPath}`);
      }
      await sleep(Math.max(1, Math.min(remaining, 20 + Math.floor(Math.random() * 15))));
    }
  }

  const isStillOwned = async (): Promise<boolean> => {
    const snap = await readLockSnap(lockPath);
    if (!snap) return false;
    if (snap.token !== token) return false;
    if (ownerIno !== null && snap.ino !== ownerIno) return false;
    const currentNow = nowFn();
    if (currentNow - lastHeartbeatAt > staleMs) return false;
    if (currentNow - snap.mtimeMs > staleMs) return false;
    return true;
  };

  const assertStillOwned = async (): Promise<void> => {
    if (!(await isStillOwned())) {
      throw Object.assign(
        new Error(`Export directory lock ownership lost before completion: ${lockPath}`),
        { code: "ELOCKLOST" },
      );
    }
  };

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  if (heartbeatMs > 0) {
    heartbeatTimer = setInterval(() => {
      void (async () => {
        const snap = await readLockSnap(lockPath);
        if (!snap || snap.token !== token) return;
        if (ownerIno !== null && snap.ino !== ownerIno) return;
        const currentNow = nowFn();
        if (currentNow - lastHeartbeatAt > staleMs) return;
        const ts = new Date(currentNow);
        await utimes(lockPath, ts, ts).catch(() => undefined);
        lastHeartbeatAt = currentNow;
      })();
    }, heartbeatMs);
    if (typeof heartbeatTimer.unref === "function") {
      heartbeatTimer.unref();
    }
  }

  try {
    return await operation({ isStillOwned, assertStillOwned });
  } finally {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
    }
    await releaseOwned();
  }
};

const removeOwnedTarget = async (record: PublishedRecord): Promise<void> => {
  try {
    const current = await stat(record.targetPath);
    if (record.ino !== null && current.ino !== record.ino) {
      // File now belongs to a different transaction — NEVER delete it!
      return;
    }
    await rm(record.targetPath, { force: true }).catch(() => undefined);
  } catch {
    // Already gone.
  }
};

const publishFileExclusive = async (
  tmpPath: string,
  targetPath: string,
  content: string,
  options: { linkFn?: typeof link; openFn?: typeof open } = {},
): Promise<PublishedRecord> => {
  const linkImpl = options.linkFn ?? link;
  const openImpl = options.openFn ?? open;
  // Atomic no-replace publication via hard link (EEXIST if target already exists — zero TOCTOU).
  try {
    await linkImpl(tmpPath, targetPath);
    const info = await stat(targetPath).catch(() => null);
    await rm(tmpPath, { force: true }).catch(() => undefined);
    return { targetPath, ino: info ? info.ino : null };
  } catch (error) {
    const code = getErrCode(error);
    if (code === "EEXIST") {
      throw new Error(
        `Refusing to overwrite existing export file(s): ${targetPath}. Pass --overwrite (or --force) to replace them.`,
      );
    }
    if (code !== "EXDEV" && code !== "EPERM" && code !== "ENOSYS" && code !== "ENOTSUP") {
      throw error;
    }
  }

  // Fallback for filesystems without hardlink support: atomic O_CREAT|O_EXCL (`wx`)
  // with immediate ownership cleanup on write or close failure (e.g. ENOSPC).
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  let createdTarget = false;
  let createdIno: number | null = null;
  try {
    handle = await openImpl(targetPath, "wx");
    createdTarget = true;
    const info = typeof handle.stat === "function" ? await handle.stat().catch(() => null) : null;
    createdIno = info ? info.ino : null;
    await handle.writeFile(content, "utf8");
    const handleToClose = handle;
    handle = null;
    await handleToClose.close();
    await rm(tmpPath, { force: true }).catch(() => undefined);
    return { targetPath, ino: createdIno };
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => undefined);
    }
    if (createdTarget) {
      await removeOwnedTarget({ targetPath, ino: createdIno });
    }
    if (!createdTarget && getErrCode(error) === "EEXIST") {
      throw new Error(
        `Refusing to overwrite existing export file(s): ${targetPath}. Pass --overwrite (or --force) to replace them.`,
      );
    }
    throw error;
  }
};

export type EmitOptions = {
  overwrite?: boolean;
  renameFn?: (from: string, to: string) => Promise<void>;
  linkFn?: typeof link;
  openFn?: typeof open;
  lockOptions?: BatchLockOptions;
};

export const writeExportFiles = async (
  files: { filename: string; content: string }[],
  outDir: string,
  options: EmitOptions,
) => {
  const resolvedOutDir = path.resolve(outDir);
  const seenFilenames = new Set<string>();
  const destinations: Array<{ filename: string; targetPath: string; content: string }> = [];

  for (const file of files) {
    if (
      !file.filename ||
      file.filename !== path.basename(file.filename) ||
      file.filename === "." ||
      file.filename === ".." ||
      file.filename.includes("/") ||
      file.filename.includes("\\")
    ) {
      throw new Error(`Refusing to write unsafe export filename: ${file.filename}`);
    }
    const dedupeKey = file.filename.toLowerCase();
    if (seenFilenames.has(dedupeKey)) {
      throw new Error(`Duplicate export filename in batch: ${file.filename}`);
    }
    seenFilenames.add(dedupeKey);
    destinations.push({
      filename: file.filename,
      targetPath: path.join(resolvedOutDir, file.filename),
      content: file.content,
    });
  }

  await withExportDirLock(
    resolvedOutDir,
    async (lease) => {
      await lease.assertStillOwned();
      if (!options.overwrite) {
        const existing: string[] = [];
        for (const dest of destinations) {
          if (await pathExistsAsync(dest.targetPath)) {
            existing.push(dest.targetPath);
          }
        }
        if (existing.length > 0) {
          throw new Error(
            `Refusing to overwrite existing export file(s): ${existing.join(", ")}. Pass --overwrite (or --force) to replace them.`,
          );
        }
      } else {
        // A folder with an output's name cannot be overwritten as a file. Check
        // the whole batch before staging; keep the normal rollback for later races.
        for (const dest of destinations) {
          const entry = await lstat(dest.targetPath).catch((error: unknown) => {
            if (getErrCode(error) === "ENOENT") return null;
            throw error;
          });
          if (entry?.isDirectory()) {
            throw new Error(
              `Cannot overwrite a directory with an export file: ${dest.targetPath}. Choose another --out directory or rename the existing folder.`,
            );
          }
        }
      }

      const staged: Array<{ tmpPath: string; targetPath: string; content: string }> = [];
      const publishedTargets: PublishedRecord[] = [];
      const backups: Array<{ targetPath: string; backupPath: string }> = [];
      const batchTag = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;

      try {
        for (let i = 0; i < destinations.length; i += 1) {
          const dest = destinations[i];
          const tmpPath = path.join(resolvedOutDir, `.huefy-${batchTag}-${i}.tmp`);
          await writeFile(tmpPath, dest.content, "utf8");
          staged.push({ tmpPath, targetPath: dest.targetPath, content: dest.content });
        }

        if (!options.overwrite) {
          for (const item of staged) {
            await lease.assertStillOwned();
            const published = await publishFileExclusive(
              item.tmpPath,
              item.targetPath,
              item.content,
              {
                linkFn: options.linkFn,
                openFn: options.openFn,
              },
            );
            publishedTargets.push(published);
          }
        } else {
          for (let i = 0; i < staged.length; i += 1) {
            const item = staged[i];
            await lease.assertStillOwned();
            if (await pathExistsAsync(item.targetPath)) {
              const backupPath = path.join(resolvedOutDir, `.huefy-${batchTag}-${i}.bak`);
              // Copy (never move) original target to backup so targetPath is NEVER absent
              // if lock ownership lapses before rename.
              await copyFile(item.targetPath, backupPath);
              backups.push({ targetPath: item.targetPath, backupPath });
            }
            const tmpInfo = await stat(item.tmpPath).catch(() => null);
            await renameWithRetry(item.tmpPath, item.targetPath, {
              beforeAttempt: () => lease.assertStillOwned(),
              renameFn: options.renameFn,
            });
            publishedTargets.push({
              targetPath: item.targetPath,
              ino: tmpInfo ? tmpInfo.ino : null,
            });
          }
          await Promise.all(
            backups.map((b) => rm(b.backupPath, { force: true }).catch(() => undefined)),
          );
        }
      } catch (error) {
        const stillOwnsLock = await lease.isStillOwned();
        const backupByTarget = new Map<string, string>();
        for (const backup of backups) {
          backupByTarget.set(backup.targetPath, backup.backupPath);
        }
        const restoredBackupPaths = new Set<string>();
        const publishedTargetPaths = new Set(publishedTargets.map(({ targetPath }) => targetPath));
        const retainedBackups: typeof backups = [];

        if (stillOwnsLock) {
          for (const record of [...publishedTargets].reverse()) {
            const backupPath = backupByTarget.get(record.targetPath);
            if (backupPath) {
              // Atomically restore backup over our own published inode (never leaving target absent).
              const current = await stat(record.targetPath).catch(() => null);
              if (current && record.ino !== null && current.ino === record.ino) {
                try {
                  await renameWithRetry(backupPath, record.targetPath, {
                    beforeAttempt: () => lease.assertStillOwned(),
                  });
                  restoredBackupPaths.add(backupPath);
                } catch {
                  // Keep the backup if restoration failed; rethrow the export failure below.
                }
              }
            } else {
              if (await lease.isStillOwned()) {
                await removeOwnedTarget(record);
              }
            }
          }
        }

        for (const backup of [...backups].reverse()) {
          if (restoredBackupPaths.has(backup.backupPath)) continue;
          const targetExists = await pathExistsAsync(backup.targetPath);
          if (targetExists && !publishedTargetPaths.has(backup.targetPath)) {
            // The batch did not replace this original, so its backup is redundant.
            await rm(backup.backupPath, { force: true }).catch(() => undefined);
          } else if (!targetExists && (await lease.isStillOwned())) {
            await renameWithRetry(backup.backupPath, backup.targetPath, {
              beforeAttempt: () => lease.assertStillOwned(),
            }).catch(() => undefined);
          }
          // An existing destination is not proof of restoration after publication.
          if (await pathExistsAsync(backup.backupPath)) {
            retainedBackups.push(backup);
          }
        }
        await Promise.all(
          staged.map((item) => rm(item.tmpPath, { force: true }).catch(() => undefined)),
        );
        if (retainedBackups.length > 0) {
          const locations = retainedBackups
            .map(({ backupPath, targetPath }) => `  ${backupPath} -> ${targetPath}`)
            .join("\n");
          console.warn(`Huefy retained recovery backups (backup -> original):\n${locations}`);
        }
        throw error;
      }
    },
    options.lockOptions,
  );
};
