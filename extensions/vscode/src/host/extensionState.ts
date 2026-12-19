import * as vscode from "vscode";
import type { AppliedState } from "../protocol/stateGuards";

export type PendingApplyRecipe = {
  commandId: string;
  recipe: string;
};

export class ExtensionState {
  context: vscode.ExtensionContext | null = null;
  panel: vscode.WebviewPanel | null = null;
  panelId = 0;
  readyPanelId: number | null = null;
  appliedState: AppliedState | null = null;
  pendingApplyRecipe: PendingApplyRecipe | null = null;
  recipeCommandSeq = 0;
  panelWatchDisposables: vscode.Disposable[] = [];
  panelRefreshTimer: NodeJS.Timeout | null = null;
  runtimeWatchDisposables: vscode.Disposable[] = [];
  runtimeReloadTimer: NodeJS.Timeout | null = null;
  runtimeReloadTriggered = false;

  attach(context: vscode.ExtensionContext) {
    this.context = context;
    this.runtimeReloadTriggered = false;
  }

  nextPanelId() {
    this.panelId += 1;
    return this.panelId;
  }

  nextRecipeCommandId() {
    this.recipeCommandSeq += 1;
    return `recipe-${this.recipeCommandSeq}`;
  }

  clearPanelWatcher() {
    if (this.panelRefreshTimer) {
      clearTimeout(this.panelRefreshTimer);
      this.panelRefreshTimer = null;
    }

    for (const disposable of this.panelWatchDisposables) {
      disposable.dispose();
    }
    this.panelWatchDisposables = [];
  }

  clearRuntimeWatcher() {
    if (this.runtimeReloadTimer) {
      clearTimeout(this.runtimeReloadTimer);
      this.runtimeReloadTimer = null;
    }

    for (const disposable of this.runtimeWatchDisposables) {
      disposable.dispose();
    }
    this.runtimeWatchDisposables = [];
  }

  dispose() {
    this.clearPanelWatcher();
    this.clearRuntimeWatcher();
    this.panel = null;
    this.readyPanelId = null;
    this.context = null;
    this.pendingApplyRecipe = null;
  }
}
