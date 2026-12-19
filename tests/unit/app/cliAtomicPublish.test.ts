import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { open, rename, stat, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emitFiles, isCliEntrypoint, runCli } from "../../../cli/huefy";
import { toFileBaseName } from "../../../src/shared/infra/fileName";

const tempDirs: string[] = [];
const makeTempDir = (prefix: string) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("Collision-resistant filenames and CLI overwrite guard", () => {
  it("distinguishes non-ASCII theme names and blocks Windows reserved device names", () => {
    const hangang = toFileBaseName("한강");
    const noeul = toFileBaseName("노을");
    expect(hangang).not.toBe("huefy-theme");
    expect(noeul).not.toBe("huefy-theme");
    expect(hangang).not.toBe(noeul);

    expect(toFileBaseName("NUL")).toBe("theme-nul");
    expect(toFileBaseName("con")).toBe("theme-con");
    expect(toFileBaseName("COM1")).toBe("theme-com1");
    expect(toFileBaseName("LPT9")).toBe("theme-lpt9");
  });

  it("refuses to overwrite existing files without --overwrite and succeeds atomically with --overwrite", async () => {
    const dir = makeTempDir("huefy-cli-emit-");
    const targetFile = path.join(dir, "theme.json");
    writeFileSync(targetFile, "ORIGINAL", "utf8");

    await expect(
      emitFiles([{ filename: "theme.json", content: "NEW" }], dir, { overwrite: false }),
    ).rejects.toThrow(/--overwrite/);
    expect(readFileSync(targetFile, "utf8")).toBe("ORIGINAL");

    await emitFiles([{ filename: "theme.json", content: "NEW" }], dir, { overwrite: true });
    expect(readFileSync(targetFile, "utf8")).toBe("NEW");
  });

  it("matches Windows CLI entrypoint paths case-insensitively and exits 0 on --help/-h", async () => {
    const result = isCliEntrypoint(
      "file:///C:/Users/Dev/huefy/dist-cli/huefy.mjs",
      "c:\\users\\dev\\huefy\\dist-cli\\huefy.mjs",
      (p) => p,
      "win32",
    );
    expect(result).toBe(true);

    const chunks: string[] = [];
    const writeSpy = vi.spyOn(process.stdout, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    }) as typeof process.stdout.write);
    try {
      await runCli(["--help"]);
      await runCli(["-h"]);
    } finally {
      writeSpy.mockRestore();
    }
    expect(chunks.join("")).toContain("Usage:");
    expect(chunks.join("")).toContain("--overwrite");
  });
});

describe("CLI atomic publication, directory lock coordination, and rollback safety", () => {
  it("prevents concurrent overwrite without --overwrite and rolls back partial batches on late rename failure", async () => {
    const dir = makeTempDir("huefy-cli-concurrent-");

    // 1. Concurrent non-overwrite calls targeting the same filename: exactly one succeeds, one fails.
    const [res1, res2] = await Promise.allSettled([
      emitFiles([{ filename: "race.json", content: "FIRST" }], dir, { overwrite: false }),
      emitFiles([{ filename: "race.json", content: "SECOND" }], dir, { overwrite: false }),
    ]);
    const fulfilled = [res1, res2].filter((r) => r.status === "fulfilled");
    const rejected = [res1, res2].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // 2. Late rename failure in an overwrite batch rolls back already-replaced files cleanly.
    const dir2 = makeTempDir("huefy-cli-rollback-");
    writeFileSync(path.join(dir2, "a.json"), "ORIG_A", "utf8");
    writeFileSync(path.join(dir2, "b.json"), "ORIG_B", "utf8");
    let renameCalls = 0;
    await expect(
      emitFiles(
        [
          { filename: "a.json", content: "NEW_A" },
          { filename: "b.json", content: "NEW_B" },
        ],
        dir2,
        {
          overwrite: true,
          renameFn: async (from, to) => {
            renameCalls += 1;
            if (renameCalls === 2) throw new Error("simulated late rename failure");
            await rename(from, to);
          },
        },
      ),
    ).rejects.toThrow("simulated late rename failure");
    expect(readFileSync(path.join(dir2, "a.json"), "utf8")).toBe("ORIG_A");
    expect(readFileSync(path.join(dir2, "b.json"), "utf8")).toBe("ORIG_B");
  });

  it("coordinates overlapping batches via dir lock so rollback never deletes another batch's file", async () => {
    const dir = makeTempDir("huefy-cli-dirlock-");
    writeFileSync(path.join(dir, "existing.json"), "KEEP", "utf8");

    const [resFail, resWin] = await Promise.allSettled([
      // Batch A tries overwrite: false with a.json + existing.json (must fail cleanly).
      emitFiles(
        [
          { filename: "a.json", content: "BATCH_A" },
          { filename: "existing.json", content: "CLOBBER" },
        ],
        dir,
        { overwrite: false },
      ),
      // Batch B writes a.json with overwrite: true (must succeed and never be deleted by A's rollback).
      emitFiles([{ filename: "a.json", content: "BATCH_B_WINNER" }], dir, { overwrite: true }),
    ]);

    expect(resFail.status).toBe("rejected");
    expect(resWin.status).toBe("fulfilled");
    expect(readFileSync(path.join(dir, "a.json"), "utf8")).toBe("BATCH_B_WINNER");
    expect(readFileSync(path.join(dir, "existing.json"), "utf8")).toBe("KEEP");
    expect(existsSync(path.join(dir, ".huefy-export.lock"))).toBe(false);
  });

  it("cleans up partial destination file on ENOSPC during fallback wx write so retries succeed", async () => {
    const dir = makeTempDir("huefy-cli-enospc-");
    const target = path.join(dir, "theme.json");

    const enotsupLink = async () => {
      const err = Object.assign(new Error("hard links not supported"), { code: "ENOTSUP" });
      throw err;
    };

    const enospcOpen: typeof open = async (p, flags, mode) => {
      const realHandle = await open(p, flags, mode);
      const wrapped = {
        stat: () => realHandle.stat(),
        writeFile: async () => {
          // Simulate partial write before ENOSPC.
          await realHandle.writeFile("PARTIAL_BYTES", "utf8");
          throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
        },
        close: () => realHandle.close(),
      };
      return wrapped as unknown as Awaited<ReturnType<typeof open>>;
    };

    await expect(
      emitFiles([{ filename: "theme.json", content: '{"ok":true}' }], dir, {
        overwrite: false,
        linkFn: enotsupLink as unknown as typeof import("node:fs/promises").link,
        openFn: enospcOpen,
      }),
    ).rejects.toThrow("no space left on device");

    // Partial file must be removed so subsequent retry does not hit EEXIST.
    expect(existsSync(target)).toBe(false);

    // Retry without fault injection succeeds cleanly.
    await emitFiles([{ filename: "theme.json", content: '{"ok":true}' }], dir, {
      overwrite: false,
      linkFn: enotsupLink as unknown as typeof import("node:fs/promises").link,
    });
    expect(readFileSync(target, "utf8")).toBe('{"ok":true}');
    const info = await stat(target);
    expect(info.size).toBeGreaterThan(0);
  });

  it("prevents paused overwrite batch waking after lock expiry from overwriting successor files during rollback", async () => {
    const dir = makeTempDir("huefy-cli-expiry-rollback-");
    writeFileSync(path.join(dir, "f1.json"), "OLD_1", "utf8");
    writeFileSync(path.join(dir, "f2.json"), "OLD_2", "utf8");

    let fakeNow = 500_000;
    let renameCall = 0;

    await expect(
      emitFiles(
        [
          { filename: "f1.json", content: "A_1" },
          { filename: "f2.json", content: "A_2" },
        ],
        dir,
        {
          overwrite: true,
          lockOptions: { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
          renameFn: async (from, to) => {
            renameCall += 1;
            if (renameCall === 1) {
              await rename(from, to);
              // Pause Batch A > 15s so its lock expires, then Batch B runs and commits B_1 & B_2.
              fakeNow += 15_123;
              await emitFiles(
                [
                  { filename: "f1.json", content: "B_1_WINNER" },
                  { filename: "f2.json", content: "B_2_WINNER" },
                ],
                dir,
                {
                  overwrite: true,
                  lockOptions: {
                    staleMs: 15_000,
                    timeoutMs: 2_000,
                    heartbeatMs: 0,
                    now: () => fakeNow,
                  },
                },
              );
              return;
            }
            throw Object.assign(new Error("simulated EIO"), { code: "EIO" });
          },
        },
      ),
    ).rejects.toThrow();

    // Batch B's files must stay intact (never rolled back to OLD_1).
    expect(readFileSync(path.join(dir, "f1.json"), "utf8")).toBe("B_1_WINNER");
    expect(readFileSync(path.join(dir, "f2.json"), "utf8")).toBe("B_2_WINNER");
  });

  it("cleans up .evict.guard on guard-close failure and self-recovers stale abandoned guards", async () => {
    const dir = makeTempDir("huefy-cli-guard-recovery-");
    const lockPath = path.join(dir, ".huefy-export.lock");
    const guardPath = `${lockPath}.evict.guard`;
    const fakeNow = 900_000;

    // Seed stale export lock
    writeFileSync(lockPath, JSON.stringify({ token: "crashed", pid: 1, at: fakeNow - 30_000 }));
    await utimes(lockPath, new Date(fakeNow - 30_000), new Date(fakeNow - 30_000));

    // Inject guard-close failure on first attempt — guard must be cleaned up in finally so retry succeeds.
    let failedGuardClose = false;
    const flakyOpen: typeof open = async (target, flags, mode) => {
      const real = await open(target, flags, mode);
      if (String(target) === guardPath && !failedGuardClose) {
        failedGuardClose = true;
        return {
          ...real,
          stat: () => real.stat(),
          writeFile: (...args: Parameters<typeof real.writeFile>) => real.writeFile(...args),
          close: async () => {
            await real.close();
            throw Object.assign(new Error("guard close failed"), { code: "EIO" });
          },
        } as unknown as Awaited<ReturnType<typeof open>>;
      }
      return real;
    };

    await emitFiles([{ filename: "ok.json", content: "RECOVERED" }], dir, {
      overwrite: true,
      lockOptions: {
        staleMs: 15_000,
        timeoutMs: 2_000,
        heartbeatMs: 0,
        now: () => fakeNow,
        openFn: flakyOpen,
      },
    });
    expect(failedGuardClose).toBe(true);
    expect(readFileSync(path.join(dir, "ok.json"), "utf8")).toBe("RECOVERED");
    expect(existsSync(guardPath)).toBe(false);

    // Pre-existing stale abandoned .evict.guard (from a hard crash) self-evicts.
    writeFileSync(lockPath, JSON.stringify({ token: "crashed2", pid: 2, at: fakeNow - 60_000 }));
    await utimes(lockPath, new Date(fakeNow - 60_000), new Date(fakeNow - 60_000));
    writeFileSync(guardPath, "abandoned", "utf8");
    await utimes(guardPath, new Date(fakeNow - 60_000), new Date(fakeNow - 60_000));

    await emitFiles([{ filename: "ok2.json", content: "RECOVERED_2" }], dir, {
      overwrite: true,
      lockOptions: { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
    });
    expect(readFileSync(path.join(dir, "ok2.json"), "utf8")).toBe("RECOVERED_2");
    expect(existsSync(guardPath)).toBe(false);
  });

  it("rechecks lock ownership on EBUSY backoff retry and aborts with ELOCKLOST instead of overwriting successor", async () => {
    const dir = makeTempDir("huefy-cli-ebusy-");
    writeFileSync(path.join(dir, "theme.json"), "#112233", "utf8");

    let fakeNow = 100_000;
    let attempts = 0;

    await expect(
      emitFiles([{ filename: "theme.json", content: "#223344" }], dir, {
        overwrite: true,
        lockOptions: { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
        renameFn: async (from, to) => {
          attempts += 1;
          if (attempts === 1) {
            fakeNow += 15_123;
            await emitFiles([{ filename: "theme.json", content: "#445566" }], dir, {
              overwrite: true,
              lockOptions: {
                staleMs: 15_000,
                timeoutMs: 2_000,
                heartbeatMs: 0,
                now: () => fakeNow,
              },
            });
            throw Object.assign(new Error("resource busy"), { code: "EBUSY" });
          }
          await rename(from, to);
        },
      }),
    ).rejects.toThrow(/ownership lost/i);

    expect(attempts).toBe(1);
    expect(readFileSync(path.join(dir, "theme.json"), "utf8")).toBe("#445566");
  });

  it("preserves original destination file when lock expires right after creating non-destructive backup", async () => {
    const dir = makeTempDir("huefy-cli-backup-copy-");
    const target = path.join(dir, "theme.json");
    writeFileSync(target, "ORIGINAL_CONTENT", "utf8");

    let fakeNow = 200_000;
    let firstRenameChecked = false;

    await expect(
      emitFiles([{ filename: "theme.json", content: "NEW_CONTENT" }], dir, {
        overwrite: true,
        lockOptions: { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
        renameFn: async () => {
          if (!firstRenameChecked) {
            firstRenameChecked = true;
            fakeNow += 15_500;
            throw Object.assign(new Error("busy"), { code: "EBUSY" });
          }
        },
      }),
    ).rejects.toThrow(/ownership lost/i);

    expect(existsSync(target)).toBe(true);
    expect(readFileSync(target, "utf8")).toBe("ORIGINAL_CONTENT");
  });

  it.each([
    { label: "retains backup of overwritten original when the lease expires", expires: true },
    {
      label: "restores overwritten original and removes backup when the lease remains valid",
      expires: false,
    },
  ])("$label", async ({ expires }) => {
    const dir = makeTempDir("huefy-cli-backup-retention-");
    const first = path.join(dir, "first.json");
    const second = path.join(dir, "second.json");
    writeFileSync(first, "OLD_1", { mode: 0o600 });
    writeFileSync(second, "OLD_2", { mode: 0o600 });

    let fakeNow = 200_000;
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await expect(
        emitFiles(
          [
            { filename: "first.json", content: "NEW_1" },
            { filename: "second.json", content: "NEW_2" },
          ],
          dir,
          {
            overwrite: true,
            lockOptions: { staleMs: 15_000, timeoutMs: 2_000, heartbeatMs: 0, now: () => fakeNow },
            renameFn: async (from, to) => {
              if (to === second) {
                if (expires) fakeNow += 15_500;
                throw Object.assign(new Error("second file not published"), {
                  code: expires ? "EBUSY" : "EIO",
                });
              }
              await rename(from, to);
            },
          },
        ),
      ).rejects.toMatchObject({ code: expires ? "ELOCKLOST" : "EIO" });

      expect(readFileSync(first, "utf8")).toBe(expires ? "NEW_1" : "OLD_1");
      expect(readFileSync(second, "utf8")).toBe("OLD_2");
      const remaining = readdirSync(dir).filter((name) => name.startsWith(".huefy-"));
      if (expires) {
        expect(remaining).toEqual([expect.stringMatching(/\.bak$/)]);
        const backup = path.join(dir, remaining[0]);
        expect(readFileSync(backup, "utf8")).toBe("OLD_1");
        if (process.platform !== "win32") expect(statSync(backup).mode & 0o777).toBe(0o600);
        expect(warning).toHaveBeenCalledWith(expect.stringContaining(`${backup} -> ${first}`));
      } else {
        expect(remaining).toEqual([]);
        expect(warning).not.toHaveBeenCalled();
      }
    } finally {
      warning.mockRestore();
    }
  });
});
