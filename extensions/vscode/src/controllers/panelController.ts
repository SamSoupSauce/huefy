import * as vscode from "vscode";
import {
  postCurrentThemeSnapshot,
  postInstalledThemeSnapshot,
  postInstalledThemes,
  resolveCurrentActiveHostTheme,
} from "../host/currentThemeSnapshot";
import { createEditorFontController, type EditorFontMemento } from "../host/editorFontController";
import { ExtensionState } from "../host/extensionState";
import { createWorkspaceThemeSyncController } from "../host/liveThemeSync";
import {
  resolvePanelColumnIntent,
  resolvePanelPreOpenLayoutActions,
  type ViewColumnIntent,
} from "../host/layout";
import type { StudioDraftStorage } from "../host/studioDraftStorage";
import { getDistFsPath, getWebviewHtml as loadWebviewHtml } from "../host/webviewPanel";
import type { AppliedState, ThemePayload } from "../protocol/stateGuards";
import type { ApplyModeOptions } from "./applyController";
import { registerWebviewMessageController } from "./messageController";

type OpenPanelOptions = {
  immersive?: boolean;
};

type ThemeApplyControllerLike = {
  applyLiveThemePayload: (payload: ThemePayload) => Promise<void>;
  applyThemePayloadByMode: (payload: ThemePayload, options?: ApplyModeOptions) => Promise<void>;
  revertTheme: (silent?: boolean) => Promise<boolean | void>;
  hasAppliedState: () => boolean;
  getAppliedState?: () => AppliedState | null;
};

type CreatePanelControllerOptions = {
  state: ExtensionState;
  themeApplyController: ThemeApplyControllerLike;
  studioDraftStorage: StudioDraftStorage;
  /** Persists the pre-Huefy `editor.fontFamily` so Restore original survives reopen/restart. */
  getEditorFontStore?: () => EditorFontMemento | null | undefined;
};

const toVsCodeViewColumn = (intent: ViewColumnIntent) =>
  intent === "beside" ? vscode.ViewColumn.Beside : vscode.ViewColumn.One;

export const createPanelController = ({
  state,
  themeApplyController,
  studioDraftStorage,
  getEditorFontStore,
}: CreatePanelControllerOptions) => {
  // One controller per extension host so font writes stay serialized across panel instances.
  const editorFontController = createEditorFontController({ getStore: getEditorFontStore });
  type ActivePanelRegistration = {
    postToPanel: (message: unknown) => Promise<boolean>;
    liveApplyQueue: ReturnType<typeof registerWebviewMessageController>["liveApplyQueue"];
  };
  const activePanels = new Set<ActivePanelRegistration>();
  let webviewMessageController: ReturnType<typeof registerWebviewMessageController> | null = null;

  const getDistUri = (extensionUri: vscode.Uri) =>
    vscode.Uri.file(getDistFsPath(extensionUri.fsPath));

  const getWebviewHtml = (webview: vscode.Webview, extensionUri: vscode.Uri) =>
    loadWebviewHtml({
      extensionFsPath: extensionUri.fsPath,
      cspSource: webview.cspSource,
      initialLocale: vscode.env.language,
      resolveAssetUri: (assetFsPath) =>
        webview.asWebviewUri(vscode.Uri.file(assetFsPath)).toString(),
    });

  const installPanelWatcher = (
    panel: vscode.WebviewPanel,
    panelId: number,
    context: vscode.ExtensionContext,
  ) => {
    state.clearPanelWatcher();

    const distUri = getDistUri(context.extensionUri);
    const pattern = new vscode.RelativePattern(vscode.Uri.file(distUri.fsPath), "**/*");
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);

    const scheduleRefresh = () => {
      if (!state.panel || state.panel !== panel || state.panelId !== panelId) return;

      if (state.panelRefreshTimer) {
        clearTimeout(state.panelRefreshTimer);
      }

      state.panelRefreshTimer = setTimeout(async () => {
        if (!state.panel || state.panel !== panel || state.panelId !== panelId) return;
        if (state.readyPanelId === panelId) {
          state.readyPanelId = null;
        }
        panel.webview.html = await getWebviewHtml(panel.webview, context.extensionUri);
      }, 150);
    };

    state.panelWatchDisposables = [
      watcher,
      watcher.onDidChange(scheduleRefresh),
      watcher.onDidCreate(scheduleRefresh),
      watcher.onDidDelete(scheduleRefresh),
    ];
  };

  const prepareFocusLayout = async (immersive: boolean) => {
    const actions = resolvePanelPreOpenLayoutActions({ immersive });

    if (actions.joinAllGroups) {
      await vscode.commands.executeCommand("workbench.action.joinAllGroups");
    }
    if (actions.closeAllEditors) {
      await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    }
    if (actions.closePrimarySideBar) {
      await vscode.commands.executeCommand("workbench.action.closeSidebar");
    }
    if (actions.closeAuxiliaryBar) {
      await vscode.commands.executeCommand("workbench.action.closeAuxiliaryBar");
    }
    if (actions.closePanel) {
      await vscode.commands.executeCommand("workbench.action.closePanel");
    }
  };

  const flushPendingApplyRecipe = async () => {
    if (!state.panel || state.readyPanelId !== state.panelId || !state.pendingApplyRecipe) {
      return;
    }
    const { commandId, recipe } = state.pendingApplyRecipe;
    await state.panel.webview.postMessage({ type: "load-recipe", recipe, commandId });
  };

  const acknowledgePendingApplyRecipe = (commandId: string) => {
    if (state.pendingApplyRecipe?.commandId === commandId) {
      state.pendingApplyRecipe = null;
    }
  };

  const openPanel = async (context: vscode.ExtensionContext, options: OpenPanelOptions = {}) => {
    const immersive = Boolean(options.immersive);
    await prepareFocusLayout(immersive);
    const editorColumn = vscode.window.activeTextEditor?.viewColumn;
    const hasEditor = editorColumn !== undefined;
    const preserveFocus = !immersive && hasEditor;
    const viewColumn = toVsCodeViewColumn(
      resolvePanelColumnIntent({
        hasActiveTextEditor: hasEditor,
        immersive,
      }),
    );

    if (state.panel) {
      if (!immersive && state.panel.visible) return;
      const existingColumn = state.panel.viewColumn;
      const keepGroup =
        !immersive && existingColumn !== undefined && existingColumn !== editorColumn;
      state.panel.reveal(keepGroup ? existingColumn : viewColumn, preserveFocus);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "huefy.panel",
      vscode.l10n.t("Huefy Live Apply"),
      { viewColumn, preserveFocus },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [getDistUri(context.extensionUri)],
      },
    );

    const panelId = state.nextPanelId();
    state.panel = panel;
    let isPanelDisposed = false;

    // Panel ID isolation: completions from a disposed or replaced panel never leak to a new panel.
    const postToPanel = async (message: unknown): Promise<boolean> => {
      if (isPanelDisposed || state.panel !== panel || state.panelId !== panelId) {
        return false;
      }
      try {
        return await panel.webview.postMessage(message);
      } catch {
        return false;
      }
    };

    try {
      panel.webview.html = await getWebviewHtml(panel.webview, context.extensionUri);
    } catch (error) {
      if (state.panel === panel) state.panel = null;
      panel.dispose();
      throw error;
    }
    installPanelWatcher(panel, panelId, context);

    const controller = registerWebviewMessageController({
      state,
      panel,
      panelId,
      postToPanel,
      applyLiveThemePayload: themeApplyController.applyLiveThemePayload,
      applyThemePayloadByMode: themeApplyController.applyThemePayloadByMode,
      revertTheme: async () => {
        await themeApplyController.revertTheme();
      },
      postCurrentThemeSnapshot: (requestId) =>
        postCurrentThemeSnapshot(postToPanel, requestId, {
          getAppliedState: themeApplyController.getAppliedState,
        }),
      postInstalledThemes: (requestId) => postInstalledThemes(postToPanel, requestId),
      postInstalledThemeSnapshot: (themeId, requestId) =>
        postInstalledThemeSnapshot(postToPanel, themeId, requestId),
      postInstalledFonts: (requestId) =>
        editorFontController.postInstalledFonts(postToPanel, requestId),
      setEditorFont: (fontFamily, options) =>
        editorFontController.setEditorFont(fontFamily, options),
      studioDraftStorage,
      hasAppliedState: themeApplyController.hasAppliedState,
      flushPendingApplyRecipe: async () => {
        if (isPanelDisposed || state.panel !== panel || state.panelId !== panelId) return;
        await flushPendingApplyRecipe();
      },
      onWebviewReady: async () => {
        if (isPanelDisposed || state.panel !== panel || state.panelId !== panelId) return;
        state.readyPanelId = panelId;
        await flushPendingApplyRecipe();
      },
      acknowledgePendingApplyRecipe: (commandId: string) => {
        if (isPanelDisposed || state.panel !== panel || state.panelId !== panelId) return;
        acknowledgePendingApplyRecipe(commandId);
      },
      getActiveHostTheme: resolveCurrentActiveHostTheme,
    });
    webviewMessageController = controller;
    const panelRegistration: ActivePanelRegistration = {
      postToPanel,
      liveApplyQueue: controller.liveApplyQueue,
    };
    activePanels.add(panelRegistration);

    const themeSync = createWorkspaceThemeSyncController({
      postInstalledThemes: (syncSeq, isStale) =>
        postInstalledThemes(postToPanel, undefined, { syncSeq, isStale }),
      postCurrentThemeSnapshot: (syncSeq, isStale) =>
        postCurrentThemeSnapshot(postToPanel, undefined, {
          liveSync: true,
          syncSeq,
          isStale,
          getAppliedState: themeApplyController.getAppliedState,
        }),
      getActiveColorTheme: () =>
        vscode.workspace.getConfiguration("workbench").get<string>("colorTheme"),
    });
    const themeSyncDisposables: vscode.Disposable[] = [
      vscode.window.onDidChangeActiveColorTheme(() => {
        themeSync.notifyActiveThemeChanged();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        themeSync.notifyConfigurationChanged(event.affectsConfiguration("workbench.colorTheme"));
        if (event.affectsConfiguration("editor.fontFamily")) {
          void editorFontController.postInstalledFonts(postToPanel);
        }
      }),
      vscode.extensions.onDidChange(() => {
        themeSync.notifyExtensionsChanged();
      }),
    ];

    panel.onDidDispose(() => {
      isPanelDisposed = true;
      activePanels.delete(panelRegistration);
      themeSync.dispose();
      for (const disposable of themeSyncDisposables.splice(0)) {
        disposable.dispose();
      }
      controller.dispose();
      if (webviewMessageController === controller) {
        webviewMessageController = null;
      }
      if (state.panel === panel && state.panelId === panelId) {
        state.clearPanelWatcher();
        state.panel = null;
        if (state.readyPanelId === panelId) {
          state.readyPanelId = null;
        }
      }
    });

    if (
      context.extensionMode !== vscode.ExtensionMode.Production &&
      process.env.HUEFY_AUTO_IMPORT_CURRENT_THEME === "1"
    ) {
      setTimeout(() => {
        void postCurrentThemeSnapshot(postToPanel, undefined, {
          getAppliedState: themeApplyController.getAppliedState,
        });
      }, 3200);
    }
  };

  const ensureFocusPanelOpen = (context: vscode.ExtensionContext, delaysMs: number[]) => {
    for (const delayMs of delaysMs) {
      setTimeout(() => {
        void (async () => {
          if (!state.panel) {
            await openPanel(context, { immersive: true });
            return;
          }

          if (state.readyPanelId === state.panelId) {
            state.readyPanelId = null;
          }
          state.panel.webview.html = await getWebviewHtml(
            state.panel.webview,
            context.extensionUri,
          );
          state.panel.reveal(vscode.ViewColumn.One, false);
        })();
      }, delayMs);
    }
  };

  const notifyHostReverted = async (reverted = true) => {
    const message = {
      type: "host-reverted",
      reverted,
      revertedAt: Date.now(),
    };
    const deliveries: Array<Promise<unknown>> = [];
    for (const entry of activePanels) {
      deliveries.push(entry.postToPanel(message));
    }
    if (deliveries.length === 0 && state.panel) {
      deliveries.push(Promise.resolve(state.panel.webview.postMessage(message)).catch(() => false));
    }
    await Promise.all(deliveries);
  };

  const revertAppliedTheme = async (silent = false): Promise<boolean> => {
    const queues = Array.from(activePanels, (entry) => entry.liveApplyQueue).filter(
      (queue) => !queue.isDisposed(),
    );
    for (const queue of queues) {
      queue.clearPending();
    }

    const executeRevert = async (): Promise<boolean> => {
      const result = await themeApplyController.revertTheme(silent);
      for (const queue of queues) {
        queue.clearPending();
      }
      const reverted = result !== false;
      if (!themeApplyController.hasAppliedState()) {
        await notifyHostReverted(reverted);
      }
      for (const queue of queues) {
        queue.clearPending();
      }
      return reverted;
    };

    const runSerialized = (index: number): Promise<boolean> => {
      const queue = queues[index];
      if (!queue || queue.isDisposed()) {
        return index + 1 < queues.length ? runSerialized(index + 1) : executeRevert();
      }
      return queue.runExclusive(() => runSerialized(index + 1));
    };

    return runSerialized(0);
  };

  return {
    ensureFocusPanelOpen,
    flushPendingApplyRecipe,
    getLiveApplyQueue: () => webviewMessageController?.liveApplyQueue ?? null,
    notifyHostReverted,
    openPanel,
    revertAppliedTheme,
  };
};
