import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  withProfileFileLock,
  writeFileAtomic,
  type ProfileFileLockLease,
} from "../host/atomicFile";
import { applyIterm2Palette } from "../host/iterm2Apply";
import type { ExtensionState } from "../host/extensionState";
import {
  sanitizeAppliedState,
  type AppliedState,
  type ThemePayload,
} from "../protocol/stateGuards";
import {
  createSettingsTransactionManager,
  type GlobalInspection,
} from "../themeArtifacts/settingsTransaction";
import { hasAppliedEntries } from "../themeArtifacts/themeApply";
import { HUEFY_THEME_FILE } from "../themeArtifacts/themeSlot";

// Host lifecycle boundary: all settings writes share one single serial transaction chain.
const APPLIED_STATE_KEY = "huefy.appliedState.v1";
const APPLY_MODE_SETTING_KEY = "applyMode";

export type ApplyModeOptions = {
  colorsOnly?: boolean;
};

export const createThemeApplyController = (state: ExtensionState) => {
  let activeLockLease: ProfileFileLockLease | null = null;

  const inspectGlobal = (key: string): GlobalInspection => {
    const inspected = vscode.workspace.getConfiguration().inspect(key);
    if (inspected && inspected.globalValue !== undefined) {
      return { existed: true, value: inspected.globalValue };
    }
    return { existed: false };
  };

  const updateGlobal = async (key: string, value: unknown): Promise<void> => {
    if (activeLockLease) {
      await activeLockLease.assertStillOwned();
    }
    const config = vscode.workspace.getConfiguration();
    await config.update(key, value, vscode.ConfigurationTarget.Global);
  };

  const getJournalMirrorPath = (context: vscode.ExtensionContext | null | undefined) => {
    const dir = context?.globalStorageUri?.fsPath;
    return dir ? path.join(dir, "applied-state.v1.json") : null;
  };

  const getProfileLockPath = (context: vscode.ExtensionContext | null | undefined) => {
    const dir = context?.globalStorageUri?.fsPath;
    return dir ? path.join(dir, "applied-state.lock") : null;
  };

  const readJournalFromMirror = (
    context: vscode.ExtensionContext | null | undefined,
  ): { found: boolean; state: AppliedState | null } => {
    const mirrorPath = getJournalMirrorPath(context);
    if (!mirrorPath || !existsSync(mirrorPath)) return { found: false, state: null };
    try {
      const raw = readFileSync(mirrorPath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        (parsed as { cleared?: unknown }).cleared === true
      ) {
        return { found: true, state: null };
      }
      return { found: true, state: sanitizeAppliedState(parsed) };
    } catch {
      return { found: false, state: null };
    }
  };

  const writeJournalMirror = async (
    context: vscode.ExtensionContext | null | undefined,
    normalized: AppliedState | null,
  ): Promise<void> => {
    const mirrorPath = getJournalMirrorPath(context);
    if (!mirrorPath) return;
    if (activeLockLease) {
      await activeLockLease.assertStillOwned();
    }
    const atomicOpts = activeLockLease
      ? { beforeRename: () => activeLockLease!.assertStillOwned() }
      : undefined;
    if (!normalized) {
      // Write explicit cleared tombstone atomically so other open windows never fall back
      // to stale in-memory globalState after a cross-window revert.
      await writeFileAtomic(
        mirrorPath,
        `${JSON.stringify({ version: 2, cleared: true }, null, 2)}\n`,
        atomicOpts,
      );
      return;
    }
    await writeFileAtomic(mirrorPath, `${JSON.stringify(normalized, null, 2)}\n`, atomicOpts);
  };

  const readJournal = (): AppliedState | null => {
    if (!state.context) return state.appliedState;
    const mirror = readJournalFromMirror(state.context);
    const saved = mirror.found
      ? mirror.state
      : sanitizeAppliedState(state.context.globalState.get(APPLIED_STATE_KEY));
    state.appliedState = saved;
    return saved;
  };

  const writeJournal = async (next: AppliedState | null): Promise<void> => {
    const normalized = next && hasAppliedEntries(next) ? next : null;
    if (state.context) {
      // Write authoritative disk mirror FIRST so a mirror failure never advances globalState
      // ahead of settings or leaves split-brain state across windows.
      await writeJournalMirror(state.context, normalized);
      if (activeLockLease) {
        await activeLockLease.assertStillOwned();
      }
      await state.context.globalState.update(APPLIED_STATE_KEY, normalized ?? undefined);
    }
    state.appliedState = normalized;
  };

  const writeSlotThemeFile = async (themeJson: unknown) => {
    if (!state.context) throw new Error("Huefy: extension context unavailable");
    if (activeLockLease) {
      await activeLockLease.assertStillOwned();
    }
    const filePath = path.join(state.context.extensionPath, HUEFY_THEME_FILE);
    await writeFileAtomic(
      filePath,
      `${JSON.stringify(themeJson, null, 2)}\n`,
      activeLockLease ? { beforeRename: () => activeLockLease!.assertStillOwned() } : undefined,
    );
  };

  const withProfileLock = async <T>(operation: () => Promise<T>): Promise<T> => {
    const lockPath = getProfileLockPath(state.context);
    if (!lockPath) return operation();
    return withProfileFileLock(lockPath, async (lease) => {
      activeLockLease = lease;
      try {
        return await operation();
      } finally {
        activeLockLease = null;
      }
    });
  };

  const transactions = createSettingsTransactionManager({
    settingsStore: { inspectGlobal, updateGlobal },
    journalStore: { read: readJournal, write: writeJournal },
    writeSlotThemeFile,
    withLock: withProfileLock,
  });

  const applyThemePayload = async (payload: ThemePayload, options?: ApplyModeOptions) => {
    await transactions.applyOverlay(payload, options);
  };

  const applyThemeSlot = async (payload: ThemePayload) => {
    await transactions.applySlot(payload);
  };

  const applyLiveThemePayload = async (payload: ThemePayload) => {
    await transactions.applyLive(payload);
  };

  const revertTheme = async (silent = false): Promise<boolean> => {
    const { reverted } = await transactions.revert();
    if (!reverted) {
      if (!silent) {
        vscode.window.showInformationMessage(vscode.l10n.t("Huefy: nothing to revert."));
      }
      return false;
    }

    if (!silent) {
      vscode.window.showInformationMessage(vscode.l10n.t("Huefy: reverted."));
    }
    return true;
  };

  const applyThemePayloadByMode = async (payload: ThemePayload, options?: ApplyModeOptions) => {
    // colorsOnly:true fine-tune overlays NEVER trigger slot mode, even when huefy.applyMode=slot.
    if (options?.colorsOnly === true) {
      await applyThemePayload(payload, { colorsOnly: true });
    } else {
      const applyMode = vscode.workspace
        .getConfiguration("huefy")
        .get<string>(APPLY_MODE_SETTING_KEY, "overlay");

      if (applyMode === "slot") {
        await applyThemeSlot(payload);
      } else {
        await applyThemePayload(payload, { colorsOnly: false });
      }
    }

    // Explicit applies only (Studio Apply, Packs, deep links). Live orb drags go through
    // applyLiveThemePayload and never reach iTerm2. Failures warn but never undo the theme.
    try {
      await applyIterm2Palette(payload["workbench.colorCustomizations"]);
    } catch (error) {
      vscode.window.showWarningMessage(
        vscode.l10n.t("Huefy: iTerm2 auto-apply skipped ({0})", String(error)),
      );
    }
  };

  const restoreAppliedState = (context: vscode.ExtensionContext) => {
    state.context = context;
    transactions.reloadJournal();
  };

  return {
    applyThemePayload,
    applyThemePayloadByMode,
    applyLiveThemePayload,
    revertTheme,
    restoreAppliedState,
    hasAppliedState: () => transactions.hasAppliedState(),
    getAppliedState: () => transactions.getAppliedState(),
    runExclusive: transactions.runExclusive,
  };
};

export type ThemeApplyController = ReturnType<typeof createThemeApplyController>;
