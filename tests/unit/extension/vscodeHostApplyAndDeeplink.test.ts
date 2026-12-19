import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createStudioDraftStore,
  type StudioDraftTransport,
} from "../../../src/shared/infra/studioDraftStore";
import type {
  BridgeResultMessage,
  CurrentThemeSnapshotMessage,
  InstalledThemesMessage,
  StudioDraftPayload,
  StudioDraftStateMessage,
} from "../../../src/shared/infra/vscodeBridge";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";
import { createStudioDraftStorage } from "../../../extensions/vscode/src/host/studioDraftStorage";
import { createWebviewMessageHandler } from "../../../extensions/vscode/src/protocol/messageHandler";
import type { ThemePayload } from "../../../extensions/vscode/src/protocol/stateGuards";

const createStoreFixture = () => {
  let cachedDraft: unknown = null;
  const postedApplies: Array<{
    payload: Record<string, unknown>;
    requestId: string;
    live: boolean;
    expectedHostThemeId?: string;
  }> = [];
  const postedRestores: string[] = [];
  const postedSaves: Array<{ draft: StudioDraftPayload; requestId: string }> = [];
  let clearLiveQueueCount = 0;

  let resultListener: ((message: BridgeResultMessage) => void) | null = null;
  let draftStateListener: ((message: StudioDraftStateMessage) => void) | null = null;
  let snapshotListener: ((message: CurrentThemeSnapshotMessage) => void) | null = null;
  let installedListener: ((message: InstalledThemesMessage) => void) | null = null;

  const transport: StudioDraftTransport = {
    isAvailable: () => true,
    readCachedDraft: () => cachedDraft,
    writeCachedDraft: (draft) => {
      cachedDraft = draft ?? null;
      return true;
    },
    postApplyFineTune: (payload, requestId, live, options) => {
      postedApplies.push({
        payload: payload as Record<string, unknown>,
        requestId,
        live,
        ...(options?.expectedHostThemeId
          ? { expectedHostThemeId: options.expectedHostThemeId }
          : {}),
      });
      return true;
    },
    postRevertTheme: () => true,
    postClearLiveApplyQueue: () => {
      clearLiveQueueCount += 1;
      return true;
    },
    requestStudioDraft: (requestId) => {
      postedRestores.push(requestId);
      return true;
    },
    checkpointStudioDraft: () => true,
    saveStudioDraft: (draft, requestId) => {
      postedSaves.push({ draft, requestId });
      return true;
    },
    clearStudioDraft: () => true,
    requestCurrentThemeSnapshot: () => true,
    listInstalledThemes: () => true,
    loadInstalledTheme: () => true,
    subscribeResults: (fn) => {
      resultListener = fn;
      return () => {
        resultListener = null;
      };
    },
    subscribeDraftState: (fn) => {
      draftStateListener = fn;
      return () => {
        draftStateListener = null;
      };
    },
    subscribeSnapshot: (fn) => {
      snapshotListener = fn;
      return () => {
        snapshotListener = null;
      };
    },
    subscribeInstalledThemes: (fn) => {
      installedListener = fn;
      return () => {
        installedListener = null;
      };
    },
  };

  return {
    transport,
    postedApplies,
    postedRestores,
    postedSaves,
    getClearLiveQueueCount: () => clearLiveQueueCount,
    emitResult: (msg: BridgeResultMessage) => resultListener?.(msg),
    emitDraftState: (msg: StudioDraftStateMessage) => draftStateListener?.(msg),
    emitSnapshot: (msg: CurrentThemeSnapshotMessage) => snapshotListener?.(msg),
    emitInstalledThemes: (msg: InstalledThemesMessage) => installedListener?.(msg),
  };
};

describe("VS Code host theme mismatch safety, installed-theme restore, and deeplink ACK", () => {
  it("blocks silent partial apply after external host theme switch A -> B, supports 1-click full preview, and auto-clears mismatch when host returns to A", () => {
    const mock = createStoreFixture();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    // Capture Dark+ (A) as active host theme and edit only editor.background.
    mock.emitInstalledThemes({
      type: "installed-themes",
      syncSeq: 1,
      activeThemeId: "ext::dark-plus",
      activeThemeLabel: "Dark+",
      themes: [
        {
          id: "ext::dark-plus",
          label: "Dark+",
          extensionId: "vscode.theme-defaults",
          isActive: true,
        },
        {
          id: "ext::light-plus",
          label: "Light+",
          extensionId: "vscode.theme-defaults",
          isActive: false,
        },
      ],
    });
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "ext::dark-plus",
      payload: {
        name: "Dark+",
        colors: { "editor.background": "#101010", "editor.foreground": "#eeeeee" },
      },
    });
    store.setUiColor("background", "#151515");

    // Control: while still on A, partial apply emits ONLY edited role + expectedHostThemeId.
    const sameHostApply = store.applyExplicit();
    expect(sameHostApply.sent).toBe(true);
    expect(mock.postedApplies).toHaveLength(1);
    expect(mock.postedApplies[0]?.expectedHostThemeId).toBe("ext::dark-plus");
    const firstWorkbench = mock.postedApplies[0]!.payload[
      "workbench.colorCustomizations"
    ] as Record<string, string>;
    expect(firstWorkbench["editor.background"]).toBe("#151515");
    expect(firstWorkbench["editor.foreground"]).toBeUndefined();
    mock.emitResult({
      type: "apply-result",
      requestId: sameHostApply.requestId!,
      ok: true,
      appliedAt: 100,
    });

    // External VS Code switch from Dark+ (A) to Light+ (B).
    mock.emitInstalledThemes({
      type: "installed-themes",
      syncSeq: 2,
      activeThemeId: "ext::light-plus",
      activeThemeLabel: "Light+",
      themes: [
        {
          id: "ext::dark-plus",
          label: "Dark+",
          extensionId: "vscode.theme-defaults",
          isActive: false,
        },
        {
          id: "ext::light-plus",
          label: "Light+",
          extensionId: "vscode.theme-defaults",
          isActive: true,
        },
      ],
    });
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 2,
      themeId: "ext::light-plus",
      payload: {
        name: "Light+",
        colors: { "editor.background": "#ffffff", "editor.foreground": "#111111" },
      },
    });

    // Dirty edits on Dark+ must be preserved, while hostActiveTheme tracks Light+.
    expect(store.getState().editing.theme.ui.background).toBe("#151515");
    expect(store.getState().editing.theme.ui.foreground).toBe("#eeeeee");
    expect(store.getState().source.id).toBe("ext::dark-plus");
    expect(store.getState().hostActiveTheme).toEqual({
      id: "ext::light-plus",
      label: "Light+",
    });

    // Clicking Apply must NOT silently send a partial dark background onto Light+.
    const mismatchApply = store.applyExplicit();
    expect(mismatchApply).toEqual({ sent: false, reason: "host-theme-mismatch" });
    expect(mock.postedApplies).toHaveLength(1);
    expect(store.getState().hostApply.status).not.toBe("applied");
    expect(store.getState().hostApply.mismatch).toEqual({
      sourceLabel: "Dark+",
      sourceId: "ext::dark-plus",
      activeHostThemeId: "ext::light-plus",
      activeHostThemeLabel: "Light+",
    });

    // Explicit 1-click "Apply full preview" sends coherent 14-role colors-only patch and clears mismatch.
    const fullPreviewApply = store.applyExplicit({ forceFullPreview: true });
    expect(fullPreviewApply.sent).toBe(true);
    expect(mock.postedApplies).toHaveLength(2);
    expect(mock.postedApplies[1]?.expectedHostThemeId).toBeUndefined();
    const fullWorkbench = mock.postedApplies[1]!.payload["workbench.colorCustomizations"] as Record<
      string,
      string
    >;
    expect(fullWorkbench["editor.background"]).toBe("#151515");
    expect(fullWorkbench["editor.foreground"]).toBe("#eeeeee");
    const fullTokens = mock.postedApplies[1]!.payload["editor.tokenColorCustomizations"] as {
      textMateRules: unknown[];
    };
    expect(fullTokens.textMateRules).toHaveLength(10);
    expect(store.getState().hostApply.mismatch).toBeNull();

    // Trigger mismatch again, then verify switching VS Code back to Dark+ auto-clears mismatch.
    expect(store.applyExplicit()).toEqual({ sent: false, reason: "host-theme-mismatch" });
    expect(store.getState().hostApply.mismatch).not.toBeNull();
    mock.emitInstalledThemes({
      type: "installed-themes",
      syncSeq: 3,
      activeThemeId: "ext::dark-plus",
      activeThemeLabel: "Dark+",
      themes: [
        {
          id: "ext::dark-plus",
          label: "Dark+",
          extensionId: "vscode.theme-defaults",
          isActive: true,
        },
        {
          id: "ext::light-plus",
          label: "Light+",
          extensionId: "vscode.theme-defaults",
          isActive: false,
        },
      ],
    });
    expect(store.getState().hostApply.mismatch).toBeNull();

    store.dispose();
  });

  it("never confuses two themes that share a display label when their extension IDs differ", () => {
    const mock = createStoreFixture();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });

    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "extA::Dark",
      payload: {
        name: "Dark",
        colors: { "editor.background": "#101010", "editor.foreground": "#eeeeee" },
      },
    });
    store.setUiColor("background", "#181818");

    // Different extension theme with identical display label "Dark".
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 2,
      themeId: "extB::Dark",
      payload: {
        name: "Dark",
        colors: { "editor.background": "#fafafa", "editor.foreground": "#222222" },
      },
    });

    expect(store.applyExplicit()).toEqual({ sent: false, reason: "host-theme-mismatch" });
    expect(mock.postedApplies).toHaveLength(0);
    expect(store.getState().hostApply.mismatch?.sourceId).toBe("extA::Dark");
    expect(store.getState().hostApply.mismatch?.activeHostThemeId).toBe("extB::Dark");

    store.dispose();
  });

  it("enforces host-side TOCTOU expectedHostThemeId check before writing settings and propagates host-theme-mismatch back to store", async () => {
    const postedToWebview: unknown[] = [];
    const applyCalls: unknown[] = [];
    let installedRefreshes = 0;
    let activeHostTheme = { id: "ext::light-plus", label: "Light+" };

    const backing = new Map<string, unknown>();
    const draftStorage = createStudioDraftStorage({
      get: <T>(key: string) => backing.get(key) as T | undefined,
      update: async (key: string, value: unknown) => {
        if (value === undefined) backing.delete(key);
        else backing.set(key, value);
      },
    });

    const handler = createWebviewMessageHandler({
      postToPanel: async (msg) => {
        postedToWebview.push(msg);
        return true;
      },
      studioDraftStorage: draftStorage,
      getActiveHostTheme: () => activeHostTheme,
      applyLiveThemePayload: async (payload: ThemePayload) => {
        applyCalls.push(payload);
      },
      applyThemePayloadByMode: async (payload: ThemePayload) => {
        applyCalls.push(payload);
      },
      revertTheme: async () => false,
      hasAppliedState: () => false,
      copyText: async () => {},
      postCurrentThemeSnapshot: async () => {},
      postInstalledThemes: async () => {
        installedRefreshes += 1;
      },
      postInstalledThemeSnapshot: async () => {},
    });

    // Explicit partial write expecting Dark+ while VS Code has already switched to Light+.
    await handler.handleMessage({
      type: "apply-theme",
      requestId: "apply-toctou-1",
      expectedHostThemeId: "ext::dark-plus",
      payload: {
        "workbench.colorCustomizations": { "editor.background": "#151515" },
      },
    });

    // Live write expecting Dark+ while VS Code is on Light+ must also be blocked.
    await handler.handleMessage({
      type: "apply-theme",
      requestId: "live-toctou-1",
      live: true,
      expectedHostThemeId: "ext::dark-plus",
      payload: {
        "workbench.colorCustomizations": { "editor.background": "#161616" },
      },
    });

    expect(applyCalls).toHaveLength(0);
    expect(installedRefreshes).toBe(2);
    expect(postedToWebview).toContainEqual(
      expect.objectContaining({
        type: "apply-result",
        requestId: "apply-toctou-1",
        ok: false,
        live: false,
        reason: "host-theme-mismatch",
        activeHostThemeId: "ext::light-plus",
        activeHostThemeLabel: "Light+",
      }),
    );
    expect(postedToWebview).toContainEqual(
      expect.objectContaining({
        type: "apply-result",
        requestId: "live-toctou-1",
        ok: false,
        live: true,
        reason: "host-theme-mismatch",
        activeHostThemeId: "ext::light-plus",
        activeHostThemeLabel: "Light+",
      }),
    );

    // Full preview (no expectedHostThemeId) succeeds even on Light+.
    await handler.handleMessage({
      type: "apply-theme",
      requestId: "apply-full-1",
      payload: {
        "workbench.colorCustomizations": {
          "editor.background": "#151515",
          "editor.foreground": "#eeeeee",
        },
      },
    });
    expect(applyCalls).toHaveLength(1);

    // Verify store reacts cleanly to host-side host-theme-mismatch receipt.
    const mock = createStoreFixture();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      draft: null,
      requestId: mock.postedRestores[0],
    });
    mock.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "ext::dark-plus",
      payload: { name: "Dark+", colors: { "editor.background": "#101010" } },
    });
    store.setLiveEnabled(true);
    store.setUiColor("background", "#151515");
    const sentReqId = mock.postedApplies[0]!.requestId;
    mock.emitResult({
      type: "apply-result",
      requestId: sentReqId,
      ok: false,
      reason: "host-theme-mismatch",
      activeHostThemeId: "ext::light-plus",
      activeHostThemeLabel: "Light+",
      error: "Active VS Code theme changed before apply.",
    });

    expect(store.getState().hostApply.liveEnabled).toBe(false);
    expect(store.getState().hostApply.mismatch).toEqual({
      sourceLabel: "Dark+",
      sourceId: "ext::dark-plus",
      activeHostThemeId: "ext::light-plus",
      activeHostThemeLabel: "Light+",
    });
    expect(store.getState().hostActiveTheme).toEqual({
      id: "ext::light-plus",
      label: "Light+",
    });

    // Silence unused mutation warning if activeHostTheme is read dynamically
    activeHostTheme = { id: "ext::dark-plus", label: "Dark+" };
    store.dispose();
  });

  it("applies restored installed non-active theme drafts (Dracula reopen) on the first click without opening Sources, while keeping no-changes for unmodified active theme", () => {
    const dracula = cloneTheme(defaultTheme);
    dracula.name = "Dracula Official";
    dracula.ui.background = "#282a36";
    dracula.ui.foreground = "#f8f8f2";

    // Case 1: Persisted draft with sourceKind: "installed" (reopened while VS Code is on Default Dark+).
    const mock1 = createStoreFixture();
    const store1 = createStudioDraftStore({ transport: mock1.transport });
    store1.start();
    // Simulate ambient pre-hydration liveSync for VS Code's active Default Dark+ theme.
    mock1.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 1,
      themeId: "ext.default-dark",
      payload: { name: "Default Dark+", colors: { "editor.background": "#1e1e1e" } },
    });
    mock1.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock1.postedRestores[0],
      activeThemeId: "ext.default-dark",
      activeThemeLabel: "Default Dark+",
      draft: {
        version: 1,
        sourceTheme: dracula,
        editingTheme: dracula,
        sourceLabel: "Dracula Official",
        sourceId: "ext.dracula",
        sourceKind: "installed",
        updatedAt: 5000,
      },
    });
    // Ambient post-hydration liveSync must NOT clobber Dracula either.
    mock1.emitSnapshot({
      type: "current-theme-snapshot",
      liveSync: true,
      syncSeq: 2,
      themeId: "ext.default-dark",
      payload: { name: "Default Dark+", colors: { "editor.background": "#1e1e1e" } },
    });

    expect(store1.getState().source.kind).toBe("installed");
    expect(store1.getState().source.id).toBe("ext.dracula");
    expect(store1.getState().editing.theme.ui.background).toBe("#282a36");

    // First click Apply MUST send all 14 roles immediately (never "no-changes")!
    const firstClick = store1.applyExplicit();
    expect(firstClick.sent).toBe(true);
    expect(mock1.postedApplies).toHaveLength(1);
    const draculaWorkbench = mock1.postedApplies[0]!.payload[
      "workbench.colorCustomizations"
    ] as Record<string, string>;
    expect(draculaWorkbench["editor.background"]).toBe("#282a36");
    const draculaTokens = mock1.postedApplies[0]!.payload["editor.tokenColorCustomizations"] as {
      textMateRules: unknown[];
    };
    expect(draculaTokens.textMateRules).toHaveLength(10);
    store1.dispose();

    // Case 2: Legacy v1 draft (no sourceKind) with Dracula sourceId restored without opening Sources.
    const mock2 = createStoreFixture();
    const store2 = createStudioDraftStore({ transport: mock2.transport });
    store2.start();
    mock2.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock2.postedRestores[0],
      activeThemeId: "ext.default-dark",
      activeThemeLabel: "Default Dark+",
      draft: {
        version: 1,
        sourceTheme: dracula,
        editingTheme: dracula,
        sourceLabel: "Dracula Official",
        sourceId: "ext.dracula",
        updatedAt: 5000,
      },
    });
    expect(store2.applyExplicit().sent).toBe(true);
    expect(mock2.postedApplies).toHaveLength(1);
    store2.dispose();

    // Case 3: Control — unmodified active theme restored with matching activeThemeId returns no-changes.
    const activeDark = cloneTheme(defaultTheme);
    activeDark.name = "Default Dark+";
    const mock3 = createStoreFixture();
    const store3 = createStudioDraftStore({ transport: mock3.transport });
    store3.start();
    mock3.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock3.postedRestores[0],
      activeThemeId: "ext.default-dark",
      activeThemeLabel: "Default Dark+",
      draft: {
        version: 1,
        sourceTheme: activeDark,
        editingTheme: activeDark,
        sourceLabel: "Default Dark+",
        sourceId: "ext.default-dark",
        sourceKind: "active",
        updatedAt: 5000,
      },
    });
    expect(store3.applyExplicit()).toEqual({ sent: false, reason: "no-changes" });
    expect(mock3.postedApplies).toHaveLength(0);
    store3.dispose();
  });

  it("holds host pendingApplyRecipe until webview-ready + matching recipe-consumed ACK and enforces non-replay contract in WebviewShell", async () => {
    let pendingApplyRecipe: { commandId: string; recipe: string } | null = {
      commandId: "recipe-1",
      recipe: "ENCODED_RECIPE_PAYLOAD",
    };
    const postedToWebview: unknown[] = [];
    let webviewReadyCount = 0;

    const backing = new Map<string, unknown>();
    const draftStorage = createStudioDraftStorage({
      get: <T>(key: string) => backing.get(key) as T | undefined,
      update: async (key: string, value: unknown) => {
        if (value === undefined) backing.delete(key);
        else backing.set(key, value);
      },
    });

    const flushPending = async () => {
      if (!pendingApplyRecipe) return;
      await Promise.resolve(
        postedToWebview.push({
          type: "load-recipe",
          commandId: pendingApplyRecipe.commandId,
          recipe: pendingApplyRecipe.recipe,
        }),
      );
    };

    const handler = createWebviewMessageHandler({
      postToPanel: async (msg) => {
        postedToWebview.push(msg);
        return true;
      },
      studioDraftStorage: draftStorage,
      applyLiveThemePayload: async () => {},
      applyThemePayloadByMode: async () => {},
      revertTheme: async () => false,
      hasAppliedState: () => false,
      copyText: async () => {},
      postCurrentThemeSnapshot: async () => {},
      postInstalledThemes: async () => {},
      postInstalledThemeSnapshot: async () => {},
      onWebviewReady: () => {
        webviewReadyCount += 1;
        void flushPending();
      },
      acknowledgePendingApplyRecipe: (commandId) => {
        if (pendingApplyRecipe && pendingApplyRecipe.commandId === commandId) {
          pendingApplyRecipe = null;
        }
      },
    });

    // Before webview-ready, nothing was posted yet.
    expect(postedToWebview).toHaveLength(0);

    // 1st webview-ready flushes load-recipe WITH commandId, but keeps pendingApplyRecipe until ACK.
    await handler.handleMessage({ type: "webview-ready" });
    expect(webviewReadyCount).toBe(1);
    expect(postedToWebview).toContainEqual({
      type: "load-recipe",
      commandId: "recipe-1",
      recipe: "ENCODED_RECIPE_PAYLOAD",
    });
    expect(pendingApplyRecipe).not.toBeNull();

    // Mismatched commandId ACK does NOT clear pendingApplyRecipe.
    await handler.handleMessage({ type: "recipe-consumed", commandId: "recipe-999" });
    expect(pendingApplyRecipe).not.toBeNull();

    // If webview reloads before consuming, a 2nd webview-ready safely re-flushes the unconsumed recipe.
    await handler.handleMessage({ type: "webview-ready" });
    expect(
      postedToWebview.filter(
        (m) => (m as { type?: string; commandId?: string }).type === "load-recipe",
      ),
    ).toHaveLength(2);

    // Matching recipe-consumed ACK clears pendingApplyRecipe so future reloads never replay it.
    await handler.handleMessage({ type: "recipe-consumed", commandId: "recipe-1" });
    expect(pendingApplyRecipe).toBeNull();

    await handler.handleMessage({ type: "webview-ready" });
    expect(
      postedToWebview.filter(
        (m) => (m as { type?: string; commandId?: string }).type === "load-recipe",
      ),
    ).toHaveLength(2);

    // Verify store only fires non-queued onDispatched when deeplink actually executes (not during awaiting-hydration or restore-error).
    const mock = createStoreFixture();
    const store = createStudioDraftStore({ transport: mock.transport });
    store.start();
    const dispatchedEvents: Array<{ sent: boolean; queued?: boolean; reason?: string }> = [];
    const incoming = cloneTheme(defaultTheme);
    incoming.name = "Shared Ocean";
    incoming.ui.background = "#0e1a24";

    const initial = store.applyDeeplinkTheme(incoming, {
      onDispatched: (res) => dispatchedEvents.push(res),
    });
    expect(initial).toEqual({ sent: false, queued: true, reason: "awaiting-hydration" });
    expect(dispatchedEvents).toHaveLength(0);

    // Restore failure keeps recipe queued (dispatched.queued === true -> NOT consumed).
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: false,
      requestId: mock.postedRestores[0],
      error: "storage offline",
    });
    expect(dispatchedEvents).toEqual([{ sent: false, queued: true, reason: "restore-error" }]);
    expect(mock.postedApplies).toHaveLength(0);

    // Once retry restore succeeds, deeplink executes full preview and fires non-queued onDispatched.
    store.retryPersistence();
    mock.emitDraftState({
      type: "studio-draft-state",
      ok: true,
      requestId: mock.postedRestores[1],
      draft: null,
    });
    expect(dispatchedEvents).toHaveLength(2);
    expect(dispatchedEvents[1]?.sent).toBe(true);
    expect(dispatchedEvents[1]?.queued).toBeUndefined();
    expect(mock.postedApplies).toHaveLength(1);
    store.dispose();

    // Verify WebviewShell tracks consumed commandIds above ErrorBoundary and posts recipe-consumed.
    const webviewShellSrc = readFileSync("src/product/WebviewShell.tsx", "utf8");
    const extensionStudioSrc = readFileSync("src/product/ExtensionStudio.tsx", "utf8");
    expect(webviewShellSrc).toContain("consumedRecipeCommandsRef");
    expect(webviewShellSrc).toContain("postRecipeConsumedToVsCode");
    expect(webviewShellSrc).toContain("onConsumeDeeplinkRecipe={handleConsumeDeeplinkRecipe}");
    expect(extensionStudioSrc).toContain("if (!dispatched.queued)");
    expect(extensionStudioSrc).toContain("markConsumed()");
  });
});
