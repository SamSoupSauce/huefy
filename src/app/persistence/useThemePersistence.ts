import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadPins,
  loadTheme,
  mergeAndSavePins,
  saveTheme,
  THEME_STORAGE_KEY,
} from "@/shared/infra/storage";
import {
  cloneTheme,
  defaultTheme,
  tokenKeys,
  type PortableSourceEdits,
  type PortableSourceRole,
  type Theme,
} from "@/shared/model/models";
import { shouldPersistPins, shouldPersistThemeWhenIdle } from "@/app/persistence/persistence";

type UseThemePersistenceParams = {
  theme: Theme;
  pins: Theme[];
  pauseThemePersistence?: boolean;
  onExternalThemeSync?: (merged: Theme) => void;
};

const THEME_PERSIST_DEBOUNCE_MS = 180;
export const THEME_REVISION_STORAGE_KEY = "huefy:theme-revision:v1";

const UI_KEYS = ["background", "foreground", "selection", "activeLine"] as const;
const PORTABLE_ROLES: readonly PortableSourceRole[] = ["background", "selection", "comment"];

const readThemeRevision = (): number => {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(THEME_REVISION_STORAGE_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
};

const writeThemeRevision = (revision: number) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_REVISION_STORAGE_KEY, String(revision));
  } catch {
    /* ignore */
  }
};

const hasStoredThemeValue = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
};

const isPortableSourceEqual = (
  left: Theme["meta"]["portableSource"],
  right: Theme["meta"]["portableSource"],
): boolean => {
  if (!left && !right) return true;
  if (!left || !right) return false;
  if (left.id !== right.id) return false;
  return PORTABLE_ROLES.every((role) => left.edits[role] === right.edits[role]);
};

const isThemeStateEqual = (left: Theme, right: Theme): boolean => {
  if (left.name !== right.name) return false;
  for (const key of UI_KEYS) {
    if (left.ui[key] !== right.ui[key]) return false;
  }
  if (
    left.typography.editorFontFamily !== right.typography.editorFontFamily ||
    left.typography.editorFontSize !== right.typography.editorFontSize ||
    left.typography.editorLineHeight !== right.typography.editorLineHeight ||
    left.typography.editorLigatures !== right.typography.editorLigatures ||
    left.typography.terminalFontFamily !== right.typography.terminalFontFamily ||
    left.typography.terminalFontSize !== right.typography.terminalFontSize ||
    left.typography.terminalLineHeight !== right.typography.terminalLineHeight
  ) {
    return false;
  }
  for (const key of tokenKeys) {
    if (
      left.tokens[key].color !== right.tokens[key].color ||
      Boolean(left.tokens[key].locked) !== Boolean(right.tokens[key].locked)
    ) {
      return false;
    }
  }
  return isPortableSourceEqual(left.meta.portableSource, right.meta.portableSource);
};

/**
 * Field-level 3-way merge for concurrent browser tabs editing the same draft.
 * Only fields mutated in `local` relative to `base` overwrite `stored`, so
 * disjoint edits across tabs (e.g. Tab A edits background, Tab B edits keyword)
 * are both preserved.
 */
export const mergeThemeForPersistence = (base: Theme, local: Theme, stored: Theme): Theme => {
  if (isThemeStateEqual(base, stored)) {
    return cloneTheme(local);
  }

  const merged = cloneTheme(stored);

  if (local.name !== base.name) {
    merged.name = local.name;
  }

  for (const key of UI_KEYS) {
    if (local.ui[key] !== base.ui[key]) {
      merged.ui[key] = local.ui[key];
    }
  }

  if (local.typography.editorFontFamily !== base.typography.editorFontFamily) {
    merged.typography.editorFontFamily = local.typography.editorFontFamily;
  }
  if (local.typography.editorFontSize !== base.typography.editorFontSize) {
    merged.typography.editorFontSize = local.typography.editorFontSize;
  }
  if (local.typography.editorLineHeight !== base.typography.editorLineHeight) {
    merged.typography.editorLineHeight = local.typography.editorLineHeight;
  }
  if (local.typography.editorLigatures !== base.typography.editorLigatures) {
    merged.typography.editorLigatures = local.typography.editorLigatures;
  }
  if (local.typography.terminalFontFamily !== base.typography.terminalFontFamily) {
    merged.typography.terminalFontFamily = local.typography.terminalFontFamily;
  }
  if (local.typography.terminalFontSize !== base.typography.terminalFontSize) {
    merged.typography.terminalFontSize = local.typography.terminalFontSize;
  }
  if (local.typography.terminalLineHeight !== base.typography.terminalLineHeight) {
    merged.typography.terminalLineHeight = local.typography.terminalLineHeight;
  }

  for (const key of tokenKeys) {
    if (local.tokens[key].color !== base.tokens[key].color) {
      merged.tokens[key].color = local.tokens[key].color;
    }
    if (Boolean(local.tokens[key].locked) !== Boolean(base.tokens[key].locked)) {
      merged.tokens[key].locked = local.tokens[key].locked;
    }
  }

  const baseSource = base.meta.portableSource;
  const localSource = local.meta.portableSource;
  const storedSource = stored.meta.portableSource;

  if ((localSource?.id ?? null) !== (baseSource?.id ?? null)) {
    if (localSource) {
      merged.meta.portableSource = { id: localSource.id, edits: { ...localSource.edits } };
    } else {
      delete merged.meta.portableSource;
    }
  } else if (localSource && storedSource && localSource.id === storedSource.id) {
    const mergedEdits: PortableSourceEdits = { ...storedSource.edits };
    for (const role of PORTABLE_ROLES) {
      if (localSource.edits[role] !== baseSource?.edits[role]) {
        if (localSource.edits[role] !== undefined) {
          mergedEdits[role] = localSource.edits[role];
        } else {
          delete mergedEdits[role];
        }
      }
    }
    merged.meta.portableSource = { id: storedSource.id, edits: mergedEdits };
  }

  merged.meta.createdAt = stored.meta.createdAt;
  merged.meta.updatedAt = Math.max(local.meta.updatedAt, stored.meta.updatedAt);

  return merged;
};

export const useThemePersistence = ({
  theme,
  pins,
  pauseThemePersistence = false,
  onExternalThemeSync,
}: UseThemePersistenceParams) => {
  const [themeSaveError, setThemeSaveError] = useState(false);
  const [pinsSaveError, setPinsSaveError] = useState(false);
  const latestThemeRef = useRef(theme);
  const latestPinsRef = useRef(pins);
  const latestPauseThemePersistenceRef = useRef(pauseThemePersistence);
  const onExternalThemeSyncRef = useRef(onExternalThemeSync);
  const lastSavedThemeRef = useRef<Theme>(cloneTheme(theme));
  const lastSavedPinsRef = useRef<Theme[]>(pins.map((pin) => cloneTheme(pin)));
  const knownRevisionRef = useRef<number>(readThemeRevision());
  const hasPersistedThemeRef = useRef(false);
  const hasPersistedPinsRef = useRef(false);

  useEffect(() => {
    latestThemeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    latestPinsRef.current = pins;
  }, [pins]);

  useEffect(() => {
    latestPauseThemePersistenceRef.current = pauseThemePersistence;
  }, [pauseThemePersistence]);

  useEffect(() => {
    onExternalThemeSyncRef.current = onExternalThemeSync;
  }, [onExternalThemeSync]);

  const persistMergedTheme = useCallback(
    (nextTheme: Theme, options?: { forceWrite?: boolean }): boolean => {
      const storedExists = hasStoredThemeValue();
      const localChanged = !isThemeStateEqual(lastSavedThemeRef.current, nextTheme);

      if (storedExists && !localChanged && !options?.forceWrite) {
        hasPersistedThemeRef.current = true;
        return true;
      }

      const targetToSave = storedExists
        ? mergeThemeForPersistence(lastSavedThemeRef.current, nextTheme, loadTheme(defaultTheme))
        : nextTheme;

      const persisted = saveTheme(targetToSave);
      if (!persisted) return false;

      const nextRevision = Math.max(readThemeRevision(), knownRevisionRef.current) + 1;
      writeThemeRevision(nextRevision);
      knownRevisionRef.current = nextRevision;
      hasPersistedThemeRef.current = true;
      // Keep lastSavedThemeRef anchored to this tab's own persisted state so
      // subsequent edits in this tab diff accurately without reverting other tabs.
      lastSavedThemeRef.current = cloneTheme(nextTheme);
      return true;
    },
    [],
  );

  useEffect(() => {
    if (pauseThemePersistence) return;

    const timer = setTimeout(() => {
      if (
        !shouldPersistThemeWhenIdle(
          pauseThemePersistence,
          hasPersistedThemeRef.current,
          lastSavedThemeRef.current,
          theme,
        ) &&
        isThemeStateEqual(lastSavedThemeRef.current, theme)
      ) {
        return;
      }
      const persisted = persistMergedTheme(theme);
      setThemeSaveError(!persisted);
    }, THEME_PERSIST_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [pauseThemePersistence, persistMergedTheme, theme]);

  useEffect(() => {
    if (!shouldPersistPins(hasPersistedPinsRef.current, lastSavedPinsRef.current, pins)) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      // Only sync pins when local state still holds an item missing from shared storage
      // (usePins already persists add/remove transactionally against localStorage).
      const stored = loadPins();
      const storedIds = new Set(stored.map((pin) => pin.meta.pinId).filter(Boolean));
      const hasUnpersistedLocalPin = pins.some((pin) =>
        pin.meta.pinId ? !storedIds.has(pin.meta.pinId) : stored.length !== pins.length,
      );
      if (!hasUnpersistedLocalPin) {
        hasPersistedPinsRef.current = true;
        lastSavedPinsRef.current = pins.map((pin) => cloneTheme(pin));
        setPinsSaveError(false);
        return;
      }
      const persisted = mergeAndSavePins(pins);
      if (!persisted) {
        setPinsSaveError(true);
        return;
      }
      hasPersistedPinsRef.current = true;
      lastSavedPinsRef.current = pins.map((pin) => cloneTheme(pin));
      setPinsSaveError(false);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pins]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
      return;
    }
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== THEME_REVISION_STORAGE_KEY) {
        return;
      }
      knownRevisionRef.current = readThemeRevision();
      const syncHandler = onExternalThemeSyncRef.current;
      if (!syncHandler || !hasStoredThemeValue()) return;
      const stored = loadTheme(defaultTheme);
      const merged = mergeThemeForPersistence(
        lastSavedThemeRef.current,
        latestThemeRef.current,
        stored,
      );
      lastSavedThemeRef.current = cloneTheme(merged);
      latestThemeRef.current = cloneTheme(merged);
      syncHandler(merged);
    };
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const retryPersistence = useCallback(() => {
    const themeOk = persistMergedTheme(latestThemeRef.current, { forceWrite: true });
    setThemeSaveError(!themeOk);

    const pinsOk = mergeAndSavePins(latestPinsRef.current);
    if (pinsOk) {
      hasPersistedPinsRef.current = true;
      lastSavedPinsRef.current = latestPinsRef.current.map((pin) => cloneTheme(pin));
    }
    setPinsSaveError(!pinsOk);
  }, [persistMergedTheme]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    const flushPersistence = () => {
      if (
        shouldPersistThemeWhenIdle(
          latestPauseThemePersistenceRef.current,
          hasPersistedThemeRef.current,
          lastSavedThemeRef.current,
          latestThemeRef.current,
        ) ||
        (!latestPauseThemePersistenceRef.current &&
          !isThemeStateEqual(lastSavedThemeRef.current, latestThemeRef.current))
      ) {
        persistMergedTheme(latestThemeRef.current);
      }

      if (
        shouldPersistPins(
          hasPersistedPinsRef.current,
          lastSavedPinsRef.current,
          latestPinsRef.current,
        )
      ) {
        const stored = loadPins();
        const storedIds = new Set(stored.map((pin) => pin.meta.pinId).filter(Boolean));
        const hasUnpersistedLocalPin = latestPinsRef.current.some((pin) =>
          pin.meta.pinId
            ? !storedIds.has(pin.meta.pinId)
            : stored.length !== latestPinsRef.current.length,
        );
        if (hasUnpersistedLocalPin) {
          const persisted = mergeAndSavePins(latestPinsRef.current);
          if (persisted) {
            hasPersistedPinsRef.current = true;
            lastSavedPinsRef.current = latestPinsRef.current.map((pin) => cloneTheme(pin));
          }
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "hidden") return;
      flushPersistence();
    };

    window.addEventListener("beforeunload", flushPersistence);
    window.addEventListener("pagehide", flushPersistence);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", flushPersistence);
      window.removeEventListener("pagehide", flushPersistence);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      flushPersistence();
    };
  }, [persistMergedTheme]);

  return {
    storageError: themeSaveError || pinsSaveError,
    retryPersistence,
  };
};
