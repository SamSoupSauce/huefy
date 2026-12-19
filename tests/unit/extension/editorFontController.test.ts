import { beforeEach, describe, expect, it, vi } from "vitest";

const fontConfig = vi.hoisted(() => ({
  defaultValue: "Menlo, Monaco, 'Courier New', monospace",
  globalValue: undefined as string | undefined,
  workspaceValue: undefined as string | undefined,
  workspaceFolderValue: undefined as string | undefined,
  updates: [] as Array<{ value: string | undefined; target: unknown }>,
  failNextUpdate: false,
  onUpdate: null as null | (() => void),
}));

vi.mock("vscode", () => ({
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
  workspace: {
    getConfiguration: () => ({
      get: () =>
        fontConfig.workspaceFolderValue ??
        fontConfig.workspaceValue ??
        fontConfig.globalValue ??
        fontConfig.defaultValue,
      inspect: () => ({
        key: "editor.fontFamily",
        defaultValue: fontConfig.defaultValue,
        globalValue: fontConfig.globalValue,
        workspaceValue: fontConfig.workspaceValue,
        workspaceFolderValue: fontConfig.workspaceFolderValue,
      }),
      update: async (_key: string, value: string | undefined, target: unknown) => {
        if (fontConfig.failNextUpdate) {
          fontConfig.failNextUpdate = false;
          throw new Error("settings.json is read-only");
        }
        if (target !== 1) throw new Error("Huefy must only write User settings");
        fontConfig.updates.push({ value, target });
        fontConfig.globalValue = value;
        // VS Code fires onDidChangeConfiguration while the write is in flight.
        fontConfig.onUpdate?.();
      },
    }),
  },
}));

import {
  buildApplyPlan,
  buildRevertPlan,
} from "../../../extensions/vscode/src/themeArtifacts/themeApply";
import {
  createEditorFontController,
  EDITOR_FONT_BACKUP_KEY,
  type EditorFontMemento,
} from "../../../extensions/vscode/src/host/editorFontController";

const createMemento = () => {
  const backing = new Map<string, unknown>();
  const memento: EditorFontMemento = {
    get: ((key: string, fallback?: unknown) =>
      backing.has(key) ? backing.get(key) : fallback) as EditorFontMemento["get"],
    update: async (key: string, value: unknown) => {
      if (value === undefined) backing.delete(key);
      else backing.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
  return { memento, backing };
};

const scanned = ["JetBrains Mono", "Menlo", "Hack", "Fira Code"];
const createController = (memento: EditorFontMemento | null) =>
  createEditorFontController({
    getStore: () => memento,
    listInstalledFonts: async () => scanned,
  });

const listFonts = async (controller: ReturnType<typeof createController>) => {
  const posted: Array<Record<string, unknown>> = [];
  await controller.postInstalledFonts(async (message) => {
    posted.push(message as Record<string, unknown>);
    return true;
  });
  return posted[0]!;
};

beforeEach(() => {
  fontConfig.globalValue = undefined;
  fontConfig.workspaceValue = undefined;
  fontConfig.workspaceFolderValue = undefined;
  fontConfig.updates = [];
  fontConfig.failNextUpdate = false;
  fontConfig.onUpdate = null;
});

describe("editor font backup and Restore original", () => {
  it("restores an unset default after picking the same primary family (Menlo)", async () => {
    const { memento, backing } = createMemento();
    const controller = createController(memento);

    const before = await listFonts(controller);
    expect(before).toMatchObject({
      activeFontFamily: "Menlo",
      hasExplicitSetting: false,
      canRestoreOriginal: false,
    });

    const applied = await controller.setEditorFont("Menlo");
    expect(applied).toMatchObject({
      activeFontFamily: "Menlo",
      hasExplicitSetting: true,
      canRestoreOriginal: true,
    });
    expect(backing.get(EDITOR_FONT_BACKUP_KEY)).toEqual({
      version: 1,
      hadGlobalValue: false,
      appliedValue: fontConfig.globalValue,
    });

    const restored = await controller.setEditorFont("", { restoreRaw: true });
    expect(fontConfig.globalValue).toBeUndefined();
    expect(fontConfig.updates.at(-1)).toEqual({ value: undefined, target: 1 });
    expect(restored).toMatchObject({ hasExplicitSetting: false, canRestoreOriginal: false });
    expect(backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(false);
  });

  it("recovers the exact fallback stack after picking its own primary family", async () => {
    const stack = "'JetBrains Mono', 'Fira Code', monospace";
    fontConfig.globalValue = stack;
    const { memento, backing } = createMemento();
    const controller = createController(memento);

    const applied = await controller.setEditorFont("JetBrains Mono");
    expect(fontConfig.globalValue).not.toBe(stack);
    expect(applied).toMatchObject({ activeFontFamily: "JetBrains Mono", canRestoreOriginal: true });

    // The webview's own guess is ignored: the host backup is authoritative.
    await controller.setEditorFont("'Something Else', monospace", { restoreRaw: true });
    expect(fontConfig.globalValue).toBe(stack);
    expect(backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(false);
  });

  it("keeps the first snapshot across repeated picks", async () => {
    fontConfig.globalValue = "'Fira Code', monospace";
    const { memento } = createMemento();
    const controller = createController(memento);

    await controller.setEditorFont("Hack");
    await controller.setEditorFont("JetBrains Mono");
    await controller.setEditorFont("", { restoreRaw: true });
    expect(fontConfig.globalValue).toBe("'Fira Code', monospace");
  });

  it("survives panel close/reopen and a VS Code restart through the same globalState", async () => {
    fontConfig.globalValue = "'Fira Code', monospace";
    const { memento } = createMemento();
    await createController(memento).setEditorFont("Hack");

    // A fresh controller models a reopened panel or a restarted extension host.
    const reopened = createController(memento);
    const listed = await listFonts(reopened);
    expect(listed).toMatchObject({ activeFontFamily: "Hack", canRestoreOriginal: true });

    const restored = await reopened.setEditorFont("", { restoreRaw: true });
    expect(fontConfig.globalValue).toBe("'Fira Code', monospace");
    expect(restored).toMatchObject({ activeFontFamily: "Fira Code", canRestoreOriginal: false });
  });

  it("ignores a stale backup after a manual editor.fontFamily edit and refuses to clobber it", async () => {
    const { memento, backing } = createMemento();
    const controller = createController(memento);
    await controller.setEditorFont("Hack");

    // The user edits settings.json / the Settings UI outside Huefy.
    fontConfig.globalValue = "'Victor Mono', monospace";
    const listed = await listFonts(controller);
    expect(listed).toMatchObject({ activeFontFamily: "Victor Mono", canRestoreOriginal: false });
    // Reads never delete: only an explicit apply/restore clears the stale backup.
    expect(backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(true);

    const updatesBefore = fontConfig.updates.length;
    await expect(controller.setEditorFont("", { restoreRaw: true })).rejects.toThrow(
      "No Huefy editor font change to restore",
    );
    expect(fontConfig.updates).toHaveLength(updatesBefore);
    expect(fontConfig.globalValue).toBe("'Victor Mono', monospace");
    expect(backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(false);
  });

  it("does not let a second window's config-change read wipe the writer's backup", async () => {
    fontConfig.globalValue = "'Fira Code', monospace";
    const shared = createMemento();
    const windowA = createController(shared.memento);

    // Window B's globalState cache still holds an older backup while it already sees
    // the new User value A is about to write; its updates write through to shared state.
    const staleBackup = { version: 1, hadGlobalValue: false, appliedValue: "'Old', monospace" };
    const windowBStore: EditorFontMemento = {
      get: ((key: string, fallback?: unknown) =>
        key === EDITOR_FONT_BACKUP_KEY ? staleBackup : fallback) as EditorFontMemento["get"],
      update: shared.memento.update,
    };
    const windowB = createController(windowBStore);
    fontConfig.onUpdate = () => {
      void listFonts(windowB);
    };

    await windowA.setEditorFont("Hack");
    const listedB = await listFonts(windowB);
    expect(listedB.canRestoreOriginal).toBe(false);
    expect(shared.backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(true);

    fontConfig.onUpdate = null;
    expect((await listFonts(windowA)).canRestoreOriginal).toBe(true);
    await windowA.setEditorFont("", { restoreRaw: true });
    expect(fontConfig.globalValue).toBe("'Fira Code', monospace");
  });

  it("starts a fresh snapshot from the manual value on the next pick", async () => {
    const { memento } = createMemento();
    const controller = createController(memento);
    await controller.setEditorFont("Hack");
    fontConfig.globalValue = "'Victor Mono', monospace";

    await controller.setEditorFont("JetBrains Mono");
    await controller.setEditorFont("", { restoreRaw: true });
    expect(fontConfig.globalValue).toBe("'Victor Mono', monospace");
  });

  it("keeps restore available for the configuration-change refresh fired by Huefy's own write", async () => {
    const { memento } = createMemento();
    const controller = createController(memento);
    const refreshes: Array<Promise<Record<string, unknown>>> = [];
    fontConfig.onUpdate = () => {
      refreshes.push(listFonts(controller));
    };

    await controller.setEditorFont("Hack");
    const refreshed = await refreshes[0]!;
    expect(refreshed).toMatchObject({ activeFontFamily: "Hack", canRestoreOriginal: true });
  });

  it("rolls the backup back when the settings write fails", async () => {
    fontConfig.globalValue = "'Fira Code', monospace";
    const { memento, backing } = createMemento();
    const controller = createController(memento);

    fontConfig.failNextUpdate = true;
    await expect(controller.setEditorFont("Hack")).rejects.toThrow("read-only");
    expect(backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(false);
    expect((await listFonts(controller)).canRestoreOriginal).toBe(false);
  });

  it("does not record a backup when the User value already equals Huefy's output", async () => {
    const { memento, backing } = createMemento();
    const controller = createController(memento);
    await controller.setEditorFont("Hack");
    const formatted = fontConfig.globalValue;
    await controller.setEditorFont("", { restoreRaw: true });

    fontConfig.globalValue = formatted;
    const result = await controller.setEditorFont("Hack");
    expect(result.canRestoreOriginal).toBe(false);
    expect(backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(false);
  });

  it("ignores a malformed persisted backup on read and clears it on the next write", async () => {
    const { memento, backing } = createMemento();
    backing.set(EDITOR_FONT_BACKUP_KEY, { version: 1, hadGlobalValue: true, appliedValue: "x" });
    const controller = createController(memento);

    expect((await listFonts(controller)).canRestoreOriginal).toBe(false);
    expect(backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(true);
    await expect(controller.setEditorFont("", { restoreRaw: true })).rejects.toThrow(
      "No Huefy editor font change to restore",
    );
    expect(backing.has(EDITOR_FONT_BACKUP_KEY)).toBe(false);
  });

  it("reports workspace overrides and only ever writes or restores the User value", async () => {
    fontConfig.globalValue = "'Fira Code', monospace";
    fontConfig.workspaceValue = "'Iosevka', monospace";
    const { memento } = createMemento();
    const controller = createController(memento);

    const listed = await listFonts(controller);
    expect(listed).toMatchObject({
      activeFontFamily: "Iosevka",
      rawFontFamily: "'Fira Code', monospace",
      hasExplicitSetting: true,
      hasWorkspaceOverride: true,
    });

    const applied = await controller.setEditorFont("Hack");
    expect(applied).toMatchObject({
      activeFontFamily: "Iosevka",
      hasWorkspaceOverride: true,
      canRestoreOriginal: true,
    });
    expect(fontConfig.workspaceValue).toBe("'Iosevka', monospace");

    await controller.setEditorFont("", { restoreRaw: true });
    expect(fontConfig.globalValue).toBe("'Fira Code', monospace");
    expect(fontConfig.workspaceValue).toBe("'Iosevka', monospace");
    expect(fontConfig.updates.every((u) => u.target === 1)).toBe(true);
  });

  it("keeps the store-less legacy restore and omits canRestoreOriginal", async () => {
    const controller = createController(null);
    const applied = await controller.setEditorFont("Hack");
    expect(applied).not.toHaveProperty("canRestoreOriginal");
    expect(await listFonts(controller)).not.toHaveProperty("canRestoreOriginal");

    await controller.setEditorFont("'Fira Code', monospace", { restoreRaw: true });
    expect(fontConfig.globalValue).toBe("'Fira Code', monospace");
    await controller.setEditorFont("", { restoreRaw: true });
    expect(fontConfig.globalValue).toBeUndefined();
    await expect(controller.setEditorFont("a{b}", { restoreRaw: true })).rejects.toThrow(
      "Invalid font family value",
    );
  });
});

describe("theme Revert stays separate from the font switcher's Restore original", () => {
  const payload = {
    "workbench.colorCustomizations": { "editor.background": "#101010" },
    "editor.tokenColorCustomizations": {},
    "editor.semanticTokenColorCustomizations": {},
    "editor.fontFamily": "'Fira Code', 'SF Mono', Consolas, monospace",
  };
  const current = {
    workbench: {},
    token: {},
    semantic: {},
    settings: { "editor.fontFamily": "'Hack', monospace" },
    rootExisted: { workbench: false, token: false, semantic: false },
  };

  it("never records or reverts editor.fontFamily for colors-only Studio applies", () => {
    const plan = buildApplyPlan({ appliedState: null, current, payload, colorsOnly: true });
    expect(plan.settings).toEqual([]);
    expect(plan.appliedState.settings).not.toHaveProperty("editor.fontFamily");

    const revert = buildRevertPlan({
      appliedState: plan.appliedState,
      current: { ...current, workbench: plan.workbench },
    });
    expect(revert?.settings.map((entry) => entry.key)).not.toContain("editor.fontFamily");
  });

  it("leaves a font picked in the switcher alone when reverting a full theme apply", () => {
    const plan = buildApplyPlan({ appliedState: null, current, payload });
    expect(plan.appliedState.settings["editor.fontFamily"]).toMatchObject({
      appliedValue: payload["editor.fontFamily"],
    });

    const revert = buildRevertPlan({
      appliedState: plan.appliedState,
      current: {
        ...current,
        workbench: plan.workbench,
        settings: { "editor.fontFamily": "'JetBrains Mono', 'SF Mono', 'Menlo', monospace" },
      },
    });
    expect(revert?.settings.map((entry) => entry.key)).not.toContain("editor.fontFamily");
  });
});
