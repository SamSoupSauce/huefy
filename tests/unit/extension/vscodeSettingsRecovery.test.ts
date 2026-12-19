import { describe, expect, it } from "vitest";
import type {
  AppliedState,
  ThemePayload,
} from "../../../extensions/vscode/src/protocol/stateGuards";
import {
  createSettingsTransactionManager,
  type GlobalInspection,
  type JournalStore,
  type SettingsStore,
} from "../../../extensions/vscode/src/themeArtifacts/settingsTransaction";
import { deepClone } from "../../../extensions/vscode/src/themeArtifacts/themeApply";

const EMPTY_PAYLOAD: ThemePayload = {
  "workbench.colorCustomizations": {},
  "editor.tokenColorCustomizations": {},
  "editor.semanticTokenColorCustomizations": {},
  "editor.fontFamily": undefined,
  "editor.fontSize": undefined,
  "editor.lineHeight": undefined,
  "editor.fontLigatures": undefined,
  "terminal.integrated.fontFamily": undefined,
  "terminal.integrated.fontSize": undefined,
  "terminal.integrated.lineHeight": undefined,
};

const createMemoryHarness = (initialSettings: Record<string, unknown> = {}) => {
  const settings = new Map<string, unknown>(
    Object.entries(initialSettings).map(([k, v]) => [k, deepClone(v)]),
  );
  let journal: AppliedState | null = null;
  const writeLog: Array<{ kind: "journal" | "setting"; key: string; value: unknown }> = [];

  let failJournalWrite: ((state: AppliedState | null) => Error | null) | null = null;
  let onSettingUpdate: ((key: string, value: unknown, callIndex: number) => void) | null = null;
  let settingUpdateCount = 0;

  const settingsStore: SettingsStore = {
    inspectGlobal: (key: string): GlobalInspection => {
      if (settings.has(key)) {
        return { existed: true, value: deepClone(settings.get(key)) };
      }
      return { existed: false };
    },
    updateGlobal: async (key: string, value: unknown) => {
      settingUpdateCount += 1;
      onSettingUpdate?.(key, value, settingUpdateCount);
      writeLog.push({ kind: "setting", key, value: deepClone(value) });
      if (value === undefined) {
        settings.delete(key);
      } else {
        settings.set(key, deepClone(value));
      }
    },
  };

  const journalStore: JournalStore = {
    read: () => (journal ? deepClone(journal) : null),
    write: async (next) => {
      const err = failJournalWrite?.(next);
      if (err) throw err;
      writeLog.push({ kind: "journal", key: "huefy.appliedState.v1", value: deepClone(next) });
      journal = next ? deepClone(next) : null;
    },
  };

  const manager = createSettingsTransactionManager({
    settingsStore,
    journalStore,
  });

  return {
    settings,
    writeLog,
    manager,
    getJournal: () => (journal ? deepClone(journal) : null),
    setFailJournalWrite: (fn: typeof failJournalWrite) => {
      failJournalWrite = fn;
    },
    setOnSettingUpdate: (fn: typeof onSettingUpdate) => {
      onSettingUpdate = fn;
    },
  };
};

describe("VS Code settings transaction recovery", () => {
  it("persists recovery journal BEFORE any settings write and aborts on journal write failure", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    harness.setFailJournalWrite(() => new Error("globalState disk full"));

    await expect(
      harness.manager.applyOverlay(
        {
          ...EMPTY_PAYLOAD,
          "workbench.colorCustomizations": { "editor.background": "#222222" },
        },
        { colorsOnly: true },
      ),
    ).rejects.toThrow("globalState disk full");

    // Zero settings were modified when journal preparation failed.
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#111111",
    });
    expect(harness.getJournal()).toBeNull();
    expect(harness.writeLog).toHaveLength(0);

    // Retry succeeds after storage recovers, persisting journal strictly before setting write.
    harness.setFailJournalWrite(null);
    await harness.manager.applyOverlay(
      {
        ...EMPTY_PAYLOAD,
        "workbench.colorCustomizations": { "editor.background": "#222222" },
      },
      { colorsOnly: true },
    );

    expect(harness.writeLog[0]?.kind).toBe("journal");
    expect(harness.writeLog[1]?.kind).toBe("setting");
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#222222",
    });
  });

  it("rolls back partial writes cleanly on failure and allows a later retry to succeed", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    let failSemanticOnce = true;
    harness.setOnSettingUpdate((key) => {
      if (key === "editor.semanticTokenColorCustomizations" && failSemanticOnce) {
        failSemanticOnce = false;
        throw new Error("settings.json busy");
      }
    });

    const payload: ThemePayload = {
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
      "editor.semanticTokenColorCustomizations": {
        enabled: true,
        rules: { keyword: { foreground: "#ff0000" } },
      },
    };

    await expect(harness.manager.applyOverlay(payload, { colorsOnly: true })).rejects.toThrow(
      "settings.json busy",
    );

    // First write rolled back cleanly and journal restored to previous empty state.
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#111111",
    });
    expect(harness.settings.has("editor.semanticTokenColorCustomizations")).toBe(false);
    expect(harness.getJournal()).toBeNull();

    // Retry succeeds completely.
    await harness.manager.applyOverlay(payload, { colorsOnly: true });
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#222222",
    });
    expect(harness.settings.get("editor.semanticTokenColorCustomizations")).toEqual({
      enabled: true,
      rules: { keyword: { foreground: "#ff0000" } },
    });
  });

  it("preserves an outside edit made between partial write and rollback", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    harness.setOnSettingUpdate((key) => {
      if (key === "editor.semanticTokenColorCustomizations") {
        // Simulate external actor modifying editor.background and adding sideBar.background.
        harness.settings.set("workbench.colorCustomizations", {
          "editor.background": "#abcdef",
          "sideBar.background": "#334455",
        });
        throw new Error("second write failed");
      }
    });

    await expect(
      harness.manager.applyOverlay(
        {
          ...EMPTY_PAYLOAD,
          "workbench.colorCustomizations": {
            "editor.background": "#222222",
            "editor.foreground": "#eeeeee",
          },
          "editor.semanticTokenColorCustomizations": {
            enabled: true,
            rules: { string: { foreground: "#00ff00" } },
          },
        },
        { colorsOnly: true },
      ),
    ).rejects.toThrow("second write failed");

    // Outside edit (#abcdef) and outside addition (sideBar.background) MUST be preserved.
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#abcdef",
      "sideBar.background": "#334455",
    });
  });

  it("retains recovery journal when rollback itself fails so a subsequent revert can recover", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    let workbenchWrites = 0;
    let shouldFailRollback = true;
    harness.setOnSettingUpdate((key) => {
      if (key === "workbench.colorCustomizations") {
        workbenchWrites += 1;
        if (workbenchWrites === 2 && shouldFailRollback) {
          throw new Error("rollback write blocked");
        }
      }
      if (key === "editor.tokenColorCustomizations") {
        throw new Error("token write failed");
      }
    });

    await expect(
      harness.manager.applyOverlay(
        {
          ...EMPTY_PAYLOAD,
          "workbench.colorCustomizations": { "editor.background": "#222222" },
          "editor.tokenColorCustomizations": {
            textMateRules: [{ scope: ["keyword"], settings: { foreground: "#ff0000" } }],
          },
        },
        { colorsOnly: true },
      ),
    ).rejects.toThrow("token write failed");

    // Because rollback was incomplete, recovery journal MUST remain persisted.
    expect(harness.getJournal()).not.toBeNull();
    expect(harness.manager.hasAppliedState()).toBe(true);
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#222222",
    });

    // Later explicit revert uses retained recovery journal to restore original setting.
    shouldFailRollback = false;
    harness.setOnSettingUpdate(null);
    await harness.manager.revert();

    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#111111",
    });
    expect(harness.getJournal()).toBeNull();
  });

  it("skips unchanged settings writes as no-ops and serializes concurrent operations", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    // Apply same value twice: second write should not issue redundant setting updates.
    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });
    const writesAfterFirst = harness.writeLog.length;

    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });
    expect(harness.writeLog.length).toBe(writesAfterFirst);

    // Concurrent live key addition + revert must run strictly serially.
    const order: string[] = [];
    const p1 = harness.manager.runExclusive(async () => {
      order.push("start-1");
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push("end-1");
    });
    const p2 = harness.manager.runExclusive(async () => {
      order.push("start-2");
      order.push("end-2");
    });

    await Promise.all([p1, p2]);
    expect(order).toEqual(["start-1", "end-1", "start-2", "end-2"]);
  });

  it("updates persisted journal on every later live key addition so restart recovery restores all keys", async () => {
    const harness = createMemoryHarness({
      "workbench.colorCustomizations": { "editor.background": "#111111" },
    });

    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.background": "#222222" },
    });
    await harness.manager.applyLive({
      ...EMPTY_PAYLOAD,
      "workbench.colorCustomizations": { "editor.selectionBackground": "#334455" },
    });

    const persistedJournal = harness.getJournal();
    expect(persistedJournal?.workbench["editor.background"]).toEqual({
      existed: true,
      value: "#111111",
      appliedValue: "#222222",
    });
    expect(persistedJournal?.workbench["editor.selectionBackground"]).toEqual({
      existed: false,
      appliedValue: "#334455",
    });

    // Simulate second host process loading from persisted journal.
    const secondHostManager = createSettingsTransactionManager({
      settingsStore: {
        inspectGlobal: (key) =>
          harness.settings.has(key)
            ? { existed: true, value: deepClone(harness.settings.get(key)) }
            : { existed: false },
        updateGlobal: async (key, value) => {
          if (value === undefined) harness.settings.delete(key);
          else harness.settings.set(key, deepClone(value));
        },
      },
      journalStore: {
        read: () => persistedJournal,
        write: async () => undefined,
      },
    });

    await secondHostManager.revert();
    expect(harness.settings.get("workbench.colorCustomizations")).toEqual({
      "editor.background": "#111111",
    });
  });
});
