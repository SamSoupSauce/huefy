import { Button, SliderField, TextField } from "@/shared/ui";
import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { encodeRecipeParam, type RecipeRole, type ThemeRecipe } from "@/shared/domain/themeRecipe";
import {
  PublishApiError,
  publishTheme,
  publishThemeAnon,
  supabaseConfigured,
} from "@/shared/infra/supabaseFeed";
import { probeAnonDeleteTokenStorage } from "@/shared/infra/anonDeleteTokens";
import { isGithubAuthEnabled } from "@/shared/infra/supabaseConfig";
import { buildThemeHref, PRODUCT_ROUTE_CHANGE_EVENT } from "@/product/productRoute";
import {
  buildPublishNoticeHistoryState,
  publishNoticeMessage,
  resolvePublishNotice,
} from "@/product/publishNotice";
import { buildVsCodeApplyDeeplink } from "@/shared/infra/vscodeDeeplink";
import type { ThemeAppearance } from "@/shared/model/models";
import {
  consumeVerifiedAuthCallback,
  isSignedIn,
  signInWithGitHub,
} from "@/shared/infra/supabaseAuth";
import { ColorComposerActions } from "@/features/builder/ColorComposerActions";
import {
  chipActionKey,
  chipAriaState,
  isChipActivationKey,
  isForceToggleLock,
  resolveChipActivation,
} from "@/features/builder/colorComposerChips";
import { HueOrb } from "@/features/builder/HueOrb";
import type { ColorComposerProps } from "@/features/builder/ColorComposer.types";
import {
  savePendingPublishRecipe,
  takePendingPublishRecipe,
} from "@/features/builder/ColorComposerPublishIntent";
import { useComposerPalette } from "./useComposerPalette";
import { buildComposerRecipe } from "@/features/builder/colorComposerRecipe";
import { composerClass, composerClasses } from "@/features/builder/colorComposerStyles";
import { clampToWheel, polarFromPoint } from "@/features/builder/colorComposerGeometry";
import { getComposerDisplayName } from "@/features/builder/colorComposerDisplayName";
import {
  getCandidateDisplayName,
  getColorChips,
  getQuickSwatches,
  getWcagMilestone,
  hexToOrbPoint,
  hueToComposerPoint,
  resolveRoleWheelEdit,
  stepRoleWheel,
  wcagContrast,
  type RoleWheelEdit,
  type RoleWheelStep,
} from "@/features/builder/colorComposerLogic";
import {
  copyTextToClipboard,
  useColorComposerShortcuts,
} from "@/features/builder/colorComposerShortcuts";

const ANON_HANDLE_STORAGE_KEY = "huefy:anon-handle:v1";

const sanitizeEnglishTitleInput = (raw: string): string =>
  raw.replace(/[^A-Za-z0-9 .+-]/g, "").slice(0, 32);

const sanitizeEnglishHandleInput = (raw: string): string =>
  raw
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 24);

const loadSavedAnonHandle = (): string => {
  if (typeof window === "undefined") return "";
  try {
    return sanitizeEnglishHandleInput(window.localStorage.getItem(ANON_HANDLE_STORAGE_KEY) ?? "");
  } catch {
    return "";
  }
};

const saveAnonHandle = (handle: string): void => {
  if (typeof window === "undefined") return;
  try {
    if (!handle) {
      window.localStorage.removeItem(ANON_HANDLE_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(ANON_HANDLE_STORAGE_KEY, handle);
  } catch {
    /* ignore */
  }
};

export function ColorComposer({
  items,
  paletteOverride,
  activeRoleKey = "keyword",
  displayNameOverride,
  portableSourceName,
  subtitle,
  variant = "default",
  hideAppearanceToggle = false,
  customActionsSlot,
  dockPinsSlot,
  onSelectRole,
  onAppearanceChange,
  onPreviewPalette,
  onCommitThemePreview,
  onPreviewActiveChange,
  onPinCurrent,
  pinDisabled = false,
  t,
  showShowcaseActions = true,
  openFloatingControls = false,
  showFloatingToggle = true,
  floatingControlsOpen = false,
  onCloseFloatingControls,
  shortcutsEnabled = true,
  copyRecipeRef,
  publishRef,
}: ColorComposerProps) {
  const {
    seed,
    parentId,
    appearance,
    lockedColors,
    deck,
    remixSource,
    hasPaletteEdits,
    toggleLock: changeLock,
    previewOrbit,
    previewRoleColor,
    refreshDeck,
    selectCandidate,
    shuffle,
    changeAppearance,
    restoreBasePalette,
  } = useComposerPalette({
    activeRoleKey,
    paletteOverride,
    onPreviewPalette,
    onCommitThemePreview,
    variant,
  });

  const [isDragging, setIsDragging] = useState(false);
  const [toast, setToast] = useState(() =>
    remixSource ? { text: t("composer.recipeLoaded") } : null,
  );
  const flashToast = useCallback((text: string) => setToast({ text }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const copySeqRef = useRef(0);
  const [copiedHex, setCopiedHex] = useState<{ value: string } | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!copiedHex) return;
    // Only this success may clear itself, even if another request has begun.
    const timer = window.setTimeout(() => {
      setCopiedHex((current) => (current === copiedHex ? null : current));
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [copiedHex]);

  const [isExpanded, setIsExpanded] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage?.getItem("huefy.composer.expanded") === "1";
    } catch {
      return false;
    }
  });
  const [validationIntentSubmitted, setValidationIntentSubmitted] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("huefy.composer.expanded", isExpanded ? "1" : "0");
    } catch {
      // Ignore storage errors inside restricted webviews
    }
  }, [isExpanded]);

  const dragChangedRef = useRef(false);
  const rangeChangedRef = useRef(false);
  const previewActiveRef = useRef(false);
  const activeKey = items.find((item) => item.active)?.key ?? "";
  const [editedKey, setEditedKey] = useState<string | null>(null);
  const hasEdits = editedKey === activeKey && hasPaletteEdits;
  if (!hasEdits && editedKey !== null) setEditedKey(null);

  const setLivePreviewActive = useCallback(
    (active: boolean) => {
      if (previewActiveRef.current === active) return;
      previewActiveRef.current = active;
      onPreviewActiveChange?.(active);
    },
    [onPreviewActiveChange],
  );

  useEffect(() => {
    onAppearanceChange?.(appearance);
  }, [appearance, onAppearanceChange]);

  useEffect(
    () => () => {
      if (previewActiveRef.current) {
        previewActiveRef.current = false;
        onPreviewActiveChange?.(false);
      }
    },
    [onPreviewActiveChange],
  );

  const toggleLock = (role: RecipeRole, color: string) => {
    const wasLocked = Boolean(lockedColors[role]);
    changeLock(role, color);
    const roleLabel = colorChips.find((chip) => chip.key === role)?.label ?? role;
    flashToast(
      wasLocked
        ? t("composer.unlockToast", { role: roleLabel })
        : t("composer.lockToast", { role: roleLabel }),
    );
  };

  /** Shared by click, Enter and Space so pointer and keyboard always agree. */
  const activateChip = (role: RecipeRole, hex: string, forceToggleLock: boolean) => {
    const activation = resolveChipActivation(
      { selectable: Boolean(onSelectRole), isActive: role === activeRoleKey },
      forceToggleLock,
    );
    if (activation === "select" && onSelectRole) {
      onSelectRole(role);
      return;
    }
    toggleLock(role, hex);
  };

  const activePalette = paletteOverride;
  const colorChips = getColorChips(activePalette, t);
  const activeRoleChip =
    colorChips.find((chip) => chip.key === activeRoleKey) ??
    colorChips.find((chip) => chip.key === "keyword") ??
    colorChips[0];
  const activeRoleHex = (activeRoleChip?.color ?? activePalette.keyword).toUpperCase();
  const activeRoleLabel = activeRoleChip?.label ?? t("token.keyword");
  const activeRoleIndex = Math.max(
    0,
    colorChips.findIndex((chip) => chip.key === activeRoleChip?.key),
  );
  const activeRoleLocked = Boolean(activeRoleChip && lockedColors[activeRoleChip.key]);
  const rolesCaption = activeRoleChip
    ? `${activeRoleChip.label} · ${activeRoleIndex + 1} / ${colorChips.length}${
        activeRoleLocked ? t("composer.lockedSuffix") : ""
      }`
    : null;

  // True sRGB->OKLCH single source of truth for bead, readout, active ring, and Fine-tune row.
  // After a keyboard step the exact requested hue is shown while that color is unchanged.
  const [roleWheelEdit, setRoleWheelEdit] = useState<RoleWheelEdit | null>(null);
  const activeRoleWheelEdit = activeRoleChip
    ? resolveRoleWheelEdit(activeRoleChip.key, activeRoleHex, roleWheelEdit)
    : null;
  const activeRoleEditHue = activeRoleWheelEdit?.oklch.h;
  const activeRoleOrb = hexToOrbPoint(activeRoleHex, activeRoleEditHue);

  const stepActiveRole = (step: RoleWheelStep) => {
    if (!activeRoleChip) return;
    const role = activeRoleChip.key;
    const result = stepRoleWheel(role, activeRoleHex, activeRoleLocked, roleWheelEdit, step);
    if (result.status === "locked") {
      // Same rule as dragging: a locked role keeps its color. Say why nothing moved.
      flashToast(t("composer.wheelLocked", { role: activeRoleLabel }));
      return;
    }
    setRoleWheelEdit(result.edit);
    if (result.status === "unchanged") return;
    previewRoleColor(role, result.hex);
    setEditedKey(activeKey);
    onCommitThemePreview();
  };

  // Only an active drag owns the bead. Otherwise the visible role controls
  // its coordinates directly, including external edits and undo/redo.
  const [dragPoint, setDragPoint] = useState({ x: activeRoleOrb.x, y: activeRoleOrb.y });
  const composerPoint = isDragging ? dragPoint : activeRoleOrb;
  const currentPointRef = useRef(composerPoint);
  useEffect(() => {
    if (!isDragging) currentPointRef.current = activeRoleOrb;
  }, [activeRoleOrb, isDragging]);

  const previewAt = (rawX: number, rawY: number) => {
    const point = clampToWheel(rawX, rawY);
    if (currentPointRef.current.x === point.x && currentPointRef.current.y === point.y)
      return false;
    currentPointRef.current = point;
    setDragPoint(point);
    previewOrbit(polarFromPoint(point.x, point.y));
    return true;
  };

  const quickItems = useMemo(
    () =>
      items.map((item) => ({
        ...item,
        quickSwatches: getQuickSwatches(item.swatches),
      })),
    [items],
  );

  const activeItem = items.find((item) => item.active) ?? items[0];
  const activeItemLabel = displayNameOverride ?? activeItem?.label;
  const composerDisplayName =
    portableSourceName ?? getComposerDisplayName(activeItemLabel, appearance, t);
  const { angle: wheelAngle, radius: wheelRadius } = polarFromPoint(
    composerPoint.x,
    composerPoint.y,
  );
  const dialHueAngle = isDragging ? wheelAngle : activeRoleOrb.hue;
  const dialHueLabel = Math.round(dialHueAngle);
  const hueLabel = Math.round(activeRoleOrb.hue);
  const lightnessReadout = Number(activeRoleOrb.lightness.toFixed(2));
  const chromaReadout = Number(activeRoleOrb.chroma.toFixed(2));
  const depthLabel = Math.round((1 - wheelRadius) * 100);
  const lightnessValue = Number((0.86 - wheelRadius * 0.46).toFixed(2));
  const chromaValue = Number((0.06 + wheelRadius * 0.18).toFixed(2));

  const previewRadius = (radius: number) => {
    const r = Math.max(0, Math.min(1, radius));
    const point = hueToComposerPoint(wheelAngle, r);
    return previewAt(point.x, point.y);
  };

  const commitRangePreview = () => {
    setLivePreviewActive(false);
    if (rangeChangedRef.current) {
      setEditedKey(activeKey);
    }
    rangeChangedRef.current = false;
    onCommitThemePreview();
  };

  const previewLightness = (value: string) => {
    const newL = parseFloat(value);
    rangeChangedRef.current = previewRadius((0.86 - newL) / 0.46) || rangeChangedRef.current;
  };

  const previewChroma = (value: string) => {
    const newC = parseFloat(value);
    rangeChangedRef.current = previewRadius((newC - 0.06) / 0.18) || rangeChangedRef.current;
  };

  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [publishTitleInput, setPublishTitleInput] = useState("");
  const [publishHandleInput, setPublishHandleInput] = useState("");
  const [publishSubmitting, setPublishSubmitting] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  // Anonymous delete rights live only in browser storage. With neither area
  // writable, a published theme could never be deleted after a reload.
  const [publishStorageBlocked, setPublishStorageBlocked] = useState(false);
  const publishDialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!publishDialogOpen || !publishStorageBlocked || typeof window === "undefined") return;
    // Coming back from browser settings: check again so allowing storage unblocks.
    const recheck = () => setPublishStorageBlocked(probeAnonDeleteTokenStorage() === "none");
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [publishDialogOpen, publishStorageBlocked]);

  useEffect(() => {
    if (!publishDialogOpen || typeof window === "undefined") return;
    publishDialogRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !publishSubmitting) {
        setPublishDialogOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [publishDialogOpen, publishSubmitting]);

  const buildCurrentRecipe = () =>
    buildComposerRecipe({
      hue: Math.round(wheelAngle),
      radius: wheelRadius,
      seed,
      name: composerDisplayName,
      parentId,
      appearance,
      palette: activePalette,
    });

  const publishRecipeToFeed = useCallback(
    async (recipe: ThemeRecipe) => {
      try {
        await publishTheme({
          handle: "",
          name: recipe.name ?? "Untitled",
          recipe,
          parentId: recipe.parentId ?? parentId,
        });
        return t("composer.publishSuccess");
      } catch {
        return t("composer.publishFailed");
      }
    },
    [parentId, t],
  );

  useEffect(() => {
    if (variant === "extension") return;
    if (!supabaseConfigured || !isGithubAuthEnabled() || !isSignedIn()) return;
    if (!consumeVerifiedAuthCallback()) return;
    const pendingRecipe = takePendingPublishRecipe();
    if (!pendingRecipe) return;
    void publishRecipeToFeed(pendingRecipe).then(flashToast);
  }, [flashToast, publishRecipeToFeed, variant]);

  const openPublishFlow = async () => {
    if (!isGithubAuthEnabled()) {
      const suggested = sanitizeEnglishTitleInput(portableSourceName?.trim() ?? "").trim();
      setPublishTitleInput(suggested.length >= 2 && suggested.length <= 32 ? suggested : "");
      setPublishHandleInput(loadSavedAnonHandle());
      setPublishError(null);
      setPublishStorageBlocked(probeAnonDeleteTokenStorage() === "none");
      setPublishDialogOpen(true);
      return;
    }
    const recipe = buildCurrentRecipe();
    if (!isSignedIn()) {
      savePendingPublishRecipe(recipe);
      try {
        await signInWithGitHub(window.location.href);
      } catch {
        takePendingPublishRecipe();
        flashToast(t("composer.publishFailed"));
      }
      return;
    }
    flashToast(await publishRecipeToFeed(recipe));
  };
  // The mobile sheet replaces the dock actions at <= 640px but opens the same flow.
  useImperativeHandle(publishRef, () => () => {
    void openPublishFlow();
  });

  const submitAnonPublish = async () => {
    if (publishSubmitting) return;
    if (probeAnonDeleteTokenStorage() === "none") {
      setPublishStorageBlocked(true);
      return;
    }
    setPublishStorageBlocked(false);
    const trimmed = sanitizeEnglishTitleInput(publishTitleInput).replace(/\s+/g, " ").trim();
    const cleanedHandle = sanitizeEnglishHandleInput(publishHandleInput);
    if (
      trimmed.length < 2 ||
      trimmed.length > 32 ||
      !/^[A-Za-z0-9 .+-]+$/.test(trimmed) ||
      !/[A-Za-z]/.test(trimmed)
    ) {
      setPublishError(t("publish.errorInvalidTitle"));
      return;
    }
    if (
      cleanedHandle.length > 0 &&
      (!/^[a-z0-9][a-z0-9._-]{0,22}[a-z0-9]$/.test(cleanedHandle) || cleanedHandle.includes(".."))
    ) {
      setPublishError(t("publish.errorInvalidHandle"));
      return;
    }
    setPublishSubmitting(true);
    setPublishError(null);
    try {
      const recipe = buildCurrentRecipe();
      const result = await publishThemeAnon({
        name: trimmed,
        handle: cleanedHandle || undefined,
        recipe: { ...recipe, name: trimmed },
        parentId: recipe.parentId ?? parentId,
      });
      saveAnonHandle(cleanedHandle);
      setPublishDialogOpen(false);
      setPublishTitleInput("");
      const notice = resolvePublishNotice(result.deleteTokenStorage);
      if (notice) {
        const message = publishNoticeMessage(notice);
        flashToast(t(message.key, message.params));
      } else {
        flashToast(t("composer.publishSuccess"));
      }
      if (typeof window !== "undefined") {
        const nextHref = buildThemeHref(result.theme.id);
        // The theme page replaces Studio, so it re-shows the notice from history.
        window.history.pushState(buildPublishNoticeHistoryState(notice), "", nextHref);
        window.dispatchEvent(new Event(PRODUCT_ROUTE_CHANGE_EVENT));
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    } catch (error) {
      if (error instanceof PublishApiError) {
        if (error.code === "invalid_title") {
          setPublishError(t("publish.errorInvalidTitle"));
        } else if (error.code === "title_not_allowed") {
          setPublishError(t("publish.errorTitleNotAllowed"));
        } else if (error.code === "invalid_handle") {
          setPublishError(t("publish.errorInvalidHandle"));
        } else if (error.code === "handle_not_allowed") {
          setPublishError(t("publish.errorHandleNotAllowed"));
        } else if (error.code === "handle_reserved") {
          setPublishError(t("publish.errorHandleReserved"));
        } else if (error.code === "rate_limited") {
          setPublishError(t("publish.errorRateLimited"));
        } else if (error.code === "publish_disabled") {
          setPublishError(t("publish.errorDisabled"));
        } else if (error.code === "storage_unavailable") {
          setPublishStorageBlocked(true);
        } else {
          setPublishError(t("composer.publishFailed"));
        }
      } else {
        setPublishError(t("composer.publishFailed"));
      }
    } finally {
      setPublishSubmitting(false);
    }
  };

  const applyDeckItem = (item: (typeof deck)[number]) => {
    selectCandidate(item);
    setEditedKey(activeKey);
    flashToast(t("composer.optionApplied"));
  };

  const surprise = () => {
    shuffle({ angle: wheelAngle, radius: wheelRadius });
    setEditedKey(activeKey);
    flashToast(t("composer.candidatesRefreshed"));
  };

  const applyAppearance = (next: ThemeAppearance) => {
    if (next === appearance) return;
    changeAppearance({ angle: wheelAngle, radius: wheelRadius }, next);
    setEditedKey(activeKey);
  };

  const contrastTarget =
    activeRoleKey === "background" ||
    activeRoleKey === "selection" ||
    activeRoleKey === "activeLine"
      ? activePalette.foreground
      : activePalette.background;
  const contrastRatio = wcagContrast(activeRoleHex, contrastTarget);
  const wcagLevel = getWcagMilestone(contrastRatio);
  const [pulse, setPulse] = useState({ level: wcagLevel, active: false });
  if (pulse.level !== wcagLevel) setPulse({ level: wcagLevel, active: true });
  const wcagPulse = pulse.active;
  useEffect(() => {
    if (!pulse.active) return;
    const timer = window.setTimeout(() => setPulse({ ...pulse, active: false }), 280);
    return () => window.clearTimeout(timer);
  }, [pulse]);

  const isActiveHexCopied = copiedHex?.value === activeRoleHex;

  const handleCopyActiveHex = async () => {
    const targetHex = activeRoleHex;
    const requestSeq = ++copySeqRef.current;
    setCopiedHex(null);
    const copied = await copyTextToClipboard(targetHex, {
      preferVsCodeBridge: variant === "extension",
    });
    if (!mountedRef.current || copySeqRef.current !== requestSeq) {
      return;
    }
    if (!copied) {
      flashToast(t("composer.copyFailed"));
      return;
    }
    setCopiedHex({ value: targetHex });
    flashToast(t("composer.hexCopied", { hex: targetHex }));
  };

  useColorComposerShortcuts({
    enabled: shortcutsEnabled,
    containerRef: composerRootRef,
    compareGroupLabel: t("studio.compareAria"),
    onShuffle: surprise,
  });

  const currentRecipe = buildCurrentRecipe();
  const locks = Object.keys(lockedColors).join(",");

  // A reload of this history entry must not replay the incoming palette over later
  // edits. Keep the draft local to the entry; opening the original link starts fresh.
  useEffect(() => {
    if (!remixSource || isDragging || previewActiveRef.current) return;
    if (new URLSearchParams(window.location.search).get("recipe") !== remixSource) return;
    const recipe = encodeRecipeParam(currentRecipe);
    const state = window.history?.state;
    const saved = state?.huefyRemix;
    if (saved?.source === remixSource && saved.recipe === recipe && saved.locks === locks) return;
    try {
      window.history.replaceState(
        { ...state, huefyRemix: { source: remixSource, recipe, locks } },
        "",
      );
    } catch {
      // Restricted history storage must not prevent editing or sharing.
    }
  }, [currentRecipe, isDragging, locks, remixSource]);

  const copyRecipe = async () => {
    const url = new URL(window.location.pathname, window.location.origin);
    if (new URLSearchParams(window.location.search).get("v") === "studio") {
      url.searchParams.set("v", "studio");
    }
    url.searchParams.set("recipe", encodeRecipeParam(currentRecipe));
    if (locks) url.searchParams.set("locks", locks);
    return copyTextToClipboard(url.toString(), {
      preferVsCodeBridge: variant === "extension",
    }).catch(() => false);
  };

  const shareRecipe = async () => {
    const copied = await copyRecipe();
    if (mountedRef.current) {
      flashToast(copied ? t("composer.recipeLinkCopied") : t("composer.copyFailed"));
    }
  };
  // The mobile action reports its own result in the button, outside the dock.
  useImperativeHandle(copyRecipeRef, () => () => {
    setToast(null);
    return copyRecipe();
  });

  const copyPalette = () => {
    const json = JSON.stringify(
      {
        name: composerDisplayName,
        palette: activePalette,
      },
      null,
      2,
    );
    void copyTextToClipboard(json, {
      preferVsCodeBridge: variant === "extension",
    }).then((copied) => {
      if (!mountedRef.current) return;
      flashToast(copied ? t("composer.paletteJsonCopied") : t("composer.copyFailed"));
    });
  };

  const vscodeDeeplinkHref = buildVsCodeApplyDeeplink(currentRecipe);
  const vscodeApplyLabel = t(
    portableSourceName ? "composer.openHuefyPaletteInVsCode" : "composer.openInVsCode",
  );
  const markUsable = () => {
    setValidationIntentSubmitted(true);
    flashToast(t("composer.intentRecorded"));
  };

  const openFullControls = () => {
    if (typeof window === "undefined") return;
    if (!openFloatingControls) {
      setIsExpanded((v) => !v);
      return;
    }
    if (floatingControlsOpen) {
      onCloseFloatingControls?.();
      return;
    }
    const openComposerEvent = new CustomEvent("huefy:open-dock", {
      detail: "composer",
      cancelable: true,
    });
    const handled = !window.dispatchEvent(openComposerEvent);
    if (handled) return;

    window.dispatchEvent(new CustomEvent("huefy:open-dock", { detail: "adjust" }));
    setIsExpanded(true);
  };

  const toggleButtonActive = openFloatingControls ? floatingControlsOpen : isExpanded;
  const toggleButtonLabel = floatingControlsOpen
    ? t("composer.returnToDock")
    : toggleButtonActive
      ? t("composer.collapse")
      : t("composer.expand");

  const activeDeckIndex = deck.findIndex((item) => item.seed === seed);
  const displayDeckIndex = activeDeckIndex >= 0 ? activeDeckIndex : 0;
  const activeCandidate = deck[displayDeckIndex];
  const candidateCaption = activeCandidate
    ? t("composer.candidateProgress", {
        name: getCandidateDisplayName(activeCandidate.hue, appearance),
        index: displayDeckIndex + 1,
        total: deck.length,
      })
    : null;

  const feedback = toast && (
    <div role="status" aria-live="polite" className={composerClass("color-composer-toast")}>
      {toast.text}
    </div>
  );
  const composer = (
    <div
      ref={composerRootRef}
      className={composerClasses(
        "color-composer",
        variant === "extension" && "color-composer-extension",
        isDragging && "color-composer-dragging",
        isExpanded && "color-composer-expanded",
      )}
      data-appearance={appearance}
      aria-label={t("composer.ariaLabel")}
      style={
        {
          "--composer-x": `${composerPoint.x}%`,
          "--composer-y": `${composerPoint.y}%`,
          "--composer-a": activeRoleHex,
          "--composer-a-h": `${hueLabel}`,
          "--composer-b": activePalette.function,
          "--composer-c": activePalette.string,
          "--composer-d": activePalette.type,
          "--composer-bg": activePalette.background,
          "--composer-selection": activePalette.selection,
        } as CSSProperties
      }
    >
      <div className={composerClass("color-composer-head")}>
        <div className={composerClass("color-composer-title")}>
          <strong>{composerDisplayName}</strong>
          {subtitle ? (
            <small className={composerClass("color-composer-subtitle")}>{subtitle}</small>
          ) : null}
        </div>
        {!hideAppearanceToggle && (
          <div
            className={composerClass("composer-appearance")}
            role="group"
            aria-label={t("composer.appearance")}
          >
            {(["dark", "light"] as const).map((item) => (
              <Button
                key={item}
                variant="ghost"
                size="sm"
                data-active={appearance === item || undefined}
                aria-pressed={appearance === item}
                onClick={() => applyAppearance(item)}
              >
                {item === "dark" ? t("composer.appearanceDark") : t("composer.appearanceLight")}
              </Button>
            ))}
          </div>
        )}
        <Button
          variant="ghost"
          size="sm"
          className={composerClass("color-composer-reset")}
          data-empty={!hasEdits || undefined}
          disabled={!hasEdits}
          aria-hidden={!hasEdits || undefined}
          tabIndex={hasEdits ? 0 : -1}
          onClick={() => {
            restoreBasePalette();
            setEditedKey(null);
            flashToast(
              t("composer.resetToast", {
                label: composerDisplayName || t("composer.base"),
              }),
            );
          }}
          aria-label={t("composer.discardChanges")}
          title={t("composer.discardTitle")}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
            <path
              d="M3 6.5a3.5 3.5 0 1 0 1-2.5M3 2v2.5h2.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
        </Button>
        {openFloatingControls && showFloatingToggle ? (
          <Button
            variant="ghost"
            size="sm"
            className={composerClass("color-composer-toggle")}
            onClick={openFullControls}
            aria-label={toggleButtonLabel}
            title={toggleButtonLabel}
          >
            {floatingControlsOpen ? (
              <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                <rect
                  x="1.75"
                  y="2.25"
                  width="10.5"
                  height="9.5"
                  rx="1.75"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  fill="none"
                />
                <rect x="3.5" y="8.25" width="7" height="1.75" rx="0.6" fill="currentColor" />
              </svg>
            ) : toggleButtonActive ? (
              <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                <path
                  d="M2 8h4v4M12 6H8V2"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                <path
                  d="M2 6V2h4M12 8v4H8"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            )}
          </Button>
        ) : null}
      </div>

      <HueOrb
        hueAngle={dialHueAngle}
        chroma={chromaReadout}
        isDragging={isDragging}
        ariaLabel={t("composer.ariaLabel")}
        ariaValueText={t("composer.ariaValue", {
          hue: dialHueLabel,
          depth: depthLabel,
        })}
        seatClassName={composerClass("hue-orb-seat")}
        fieldClassName={composerClass("color-field")}
        onDragStart={(nextPoint) => {
          dragChangedRef.current = false;
          setIsDragging(true);
          setLivePreviewActive(true);
          dragChangedRef.current = previewAt(nextPoint.x, nextPoint.y);
        }}
        onDragMove={(nextPoint) => {
          dragChangedRef.current = previewAt(nextPoint.x, nextPoint.y) || dragChangedRef.current;
        }}
        onDragEnd={(nextPoint) => {
          dragChangedRef.current = previewAt(nextPoint.x, nextPoint.y) || dragChangedRef.current;
          setIsDragging(false);
          setLivePreviewActive(false);
          if (dragChangedRef.current) {
            setEditedKey(activeKey);
          }
          dragChangedRef.current = false;
          onCommitThemePreview();
          const released = polarFromPoint(currentPointRef.current.x, currentPointRef.current.y);
          refreshDeck(released);
        }}
        onDragCancel={() => {
          setIsDragging(false);
          setLivePreviewActive(false);
          dragChangedRef.current = false;
          onCommitThemePreview();
        }}
        onStepHue={(deltaDegrees) => stepActiveRole({ kind: "hue", deltaDegrees })}
        onStepRadius={(deltaRadius) => stepActiveRole({ kind: "radius", deltaRadius })}
        onCommit={onCommitThemePreview}
      />

      <div className={composerClass("composer-meta")}>
        <div className={composerClass("composer-meta-head")}>
          <span className={composerClass("composer-meta-kicker")}>{activeRoleLabel}</span>
          <Button
            variant="ghost"
            size="sm"
            className={composerClasses(
              "composer-meta-lock",
              Boolean(lockedColors[activeRoleKey]) && "composer-meta-lock-active",
            )}
            aria-pressed={Boolean(lockedColors[activeRoleKey])}
            data-locked={Boolean(lockedColors[activeRoleKey]) || undefined}
            data-testid="composer-active-lock"
            aria-label={`${activeRoleLabel} · ${
              lockedColors[activeRoleKey] ? t("quick.unlockToken") : t("quick.lockToken")
            }`}
            title={lockedColors[activeRoleKey] ? t("quick.unlockToken") : t("quick.lockToken")}
            onClick={() => toggleLock(activeRoleKey, activeRoleHex)}
          >
            {lockedColors[activeRoleKey] ? (
              <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
                <rect x="2.5" y="5.5" width="7" height="5" rx="1.2" fill="currentColor" />
                <path
                  d="M4.2 5.5V4a1.8 1.8 0 0 1 3.6 0v1.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
                <rect
                  x="2.5"
                  y="5.5"
                  width="7"
                  height="5"
                  rx="1.2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
                <path
                  d="M4.2 5.5V4a1.8 1.8 0 0 1 3.4-.8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className={composerClasses(
            "composer-meta-hex",
            isActiveHexCopied && "composer-meta-hex-copied",
          )}
          data-copied={isActiveHexCopied ? "true" : "false"}
          data-hex={activeRoleHex}
          aria-label={t("composer.copyHex", { role: activeRoleLabel, hex: activeRoleHex })}
          title={
            isActiveHexCopied
              ? t("composer.hexCopied", { hex: activeRoleHex })
              : t("composer.copyHex", { role: activeRoleLabel, hex: activeRoleHex })
          }
          onClick={() => void handleCopyActiveHex()}
        >
          <i
            className={composerClass("composer-meta-dot")}
            style={{ background: activeRoleHex }}
            aria-hidden="true"
          />
          <code>{activeRoleHex}</code>
          <span className={composerClass("composer-meta-copy-icon")} aria-hidden="true">
            {isActiveHexCopied ? (
              <svg width="11" height="11" viewBox="0 0 12 12">
                <path
                  d="M2.2 6.3 4.8 8.9 9.8 3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 12 12">
                <rect
                  x="4"
                  y="4"
                  width="6"
                  height="6"
                  rx="1.2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
                <path
                  d="M8 4V2.8A1.2 1.2 0 0 0 6.8 1.6H2.8A1.2 1.2 0 0 0 1.6 2.8v4A1.2 1.2 0 0 0 2.8 8H4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
              </svg>
            )}
          </span>
        </Button>
        <div className={composerClass("composer-meta-oklch")} aria-hidden="true">
          <span>
            <small>H</small>
            <em>{hueLabel}°</em>
          </span>
          <span>
            <small>C</small>
            <em>{chromaReadout.toFixed(2)}</em>
          </span>
          <span>
            <small>L</small>
            <em>{lightnessReadout.toFixed(2)}</em>
          </span>
        </div>
        <span
          className={composerClass("composer-meta-wcag")}
          data-wcag={wcagLevel.toLowerCase()}
          data-wcag-ratio={contrastRatio.toFixed(1)}
        >
          <var data-wcag={wcagLevel.toLowerCase()}>{contrastRatio.toFixed(1)}:1</var>
          <b
            className={composerClasses(
              "composer-wcag-badge",
              wcagPulse && "composer-wcag-badge-pulse",
            )}
            data-wcag={wcagLevel.toLowerCase()}
            data-milestone-pulse={wcagPulse ? "true" : "false"}
          >
            {wcagLevel}
          </b>
        </span>
      </div>

      <div className={composerClass("composer-seed-deck")}>
        <div className={composerClass("composer-seed-deck-head")}>
          <span>{t("composer.candidates")}</span>
          <Button
            variant="ghost"
            size="sm"
            className={composerClass("composer-seed-surprise")}
            onClick={surprise}
            aria-label={t("composer.generateCandidates")}
            title={`${t("composer.shuffle")} (Space)`}
          >
            <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
              <path
                d="M2 2h2.5L10 10M10 2H7.5M10 2v2.5M2 10h2.5L10 2"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            {t("composer.shuffle")}
          </Button>
        </div>
        <div className={composerClass("composer-seed-row")}>
          {deck.map((item, index) => (
            <Button
              key={item.seed}
              variant="ghost"
              size="sm"
              className={composerClasses(
                "composer-seed",
                index === displayDeckIndex && "composer-seed-active",
              )}
              onClick={() => applyDeckItem(item)}
              title={t("composer.optionTitle", { index: index + 1 })}
              aria-label={t("composer.applyOption", { index: index + 1 })}
            >
              <span className={composerClass("composer-seed-swatches")}>
                {[
                  item.palette.keyword,
                  item.palette.string,
                  item.palette.function,
                  item.palette.foreground,
                ].map((c, i) => (
                  <i key={`${item.seed}-${i}`} style={{ background: c }} />
                ))}
              </span>
            </Button>
          ))}
        </div>
        {candidateCaption ? (
          <span className={composerClass("composer-seed-caption")}>{candidateCaption}</span>
        ) : null}
      </div>

      <div className={composerClass("composer-tune")}>
        <SliderField
          label={t("composer.lightness")}
          displayValue={lightnessValue.toFixed(2)}
          className={composerClass("composer-tune-row")}
          aria-label={t("composer.lightness")}
          min={0.46}
          max={0.86}
          step={0.01}
          value={lightnessValue}
          onPointerDown={() => {
            rangeChangedRef.current = false;
            setLivePreviewActive(true);
          }}
          onValueChange={(v) => previewLightness(String(v))}
          onCommit={commitRangePreview}
        />
        <SliderField
          label={t("composer.chroma")}
          displayValue={chromaValue.toFixed(2)}
          className={composerClass("composer-tune-row")}
          aria-label={t("composer.chroma")}
          min={0.06}
          max={0.24}
          step={0.005}
          value={chromaValue}
          onPointerDown={() => {
            rangeChangedRef.current = false;
            setLivePreviewActive(true);
          }}
          onValueChange={(v) => previewChroma(String(v))}
          onCommit={commitRangePreview}
        />
      </div>

      <div className={composerClass("composer-roles-group")}>
        <div className={composerClass("composer-roles-head")} aria-hidden="true">
          <span>{t("composer.rolesHeading")}</span>
          <em>{colorChips.length}</em>
        </div>
        <div className={composerClass("composer-tokens")}>
          {colorChips.map((chip) => {
            const hex = chip.color.toString().toUpperCase();
            const role = chip.key;
            const locked = Boolean(lockedColors[role]);
            const isActiveRole = role === activeRoleKey;
            const chipContext = {
              selectable: Boolean(onSelectRole),
              isActive: isActiveRole,
              locked,
            };
            const action = t(chipActionKey(chipContext));
            return (
              <span
                key={chip.key}
                role="button"
                tabIndex={0}
                {...chipAriaState(chipContext)}
                data-active={isActiveRole || undefined}
                data-locked={locked || undefined}
                title={t("composer.chipTitle", { label: chip.label, hex, action })}
                aria-label={t("composer.chipAria", { label: chip.label, hex, action })}
                onClick={(event) => activateChip(role, hex, isForceToggleLock(event))}
                onKeyDown={(event) => {
                  if (!isChipActivationKey(event.key)) return;
                  event.preventDefault();
                  if (event.repeat) return;
                  activateChip(role, hex, isForceToggleLock(event));
                }}
              >
                <i style={{ background: chip.color }} />
                <b>
                  {chip.label}
                  {locked ? t("composer.lockedSuffix") : ""}
                </b>
              </span>
            );
          })}
        </div>
        {rolesCaption ? (
          <span className={composerClass("composer-roles-caption")}>{rolesCaption}</span>
        ) : null}
      </div>

      {customActionsSlot ? (
        <div className={composerClass("composer-ext-actions")}>{customActionsSlot}</div>
      ) : (
        showShowcaseActions && (
          <div className={composerClass("composer-inline-column")}>
            {dockPinsSlot}
            <div className={composerClass("composer-inline-actions")}>
              {onPinCurrent && (
                <Button
                  variant="secondary"
                  size="sm"
                  className={composerClass("composer-inline-pin")}
                  onClick={onPinCurrent}
                  disabled={pinDisabled}
                  aria-label={t("quick.pinCurrent")}
                  title={pinDisabled ? t("toast.pinLimit") : t("quick.pinCurrent")}
                >
                  <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
                    <path
                      d="M5 2.5h4l-.6 3.2L10 7.5v1H7.6v3.2L7 12.5l-.6-.8V8.5H4v-1l1.6-1.8L5 2.5Z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinejoin="round"
                    />
                  </svg>
                  {t("instant.pin")}
                </Button>
              )}
              {supabaseConfigured && (
                <Button
                  variant="secondary"
                  size="sm"
                  className={composerClass("composer-inline-publish")}
                  onClick={() => void openPublishFlow()}
                  aria-label={
                    !isGithubAuthEnabled() || isSignedIn()
                      ? t("composer.publishToFeed")
                      : t("composer.publishAuthAria")
                  }
                >
                  {t("composer.publishToFeed")}
                </Button>
              )}
              <a href={vscodeDeeplinkHref} className={composerClass("composer-inline-vscode")}>
                <span>{vscodeApplyLabel}</span>
              </a>
            </div>
          </div>
        )
      )}

      {quickItems.length > 0 && (
        <div className={composerClass("composer-presets")}>
          {quickItems.map((item) => (
            <Button
              key={`quick-${item.key}`}
              variant="ghost"
              size="sm"
              aria-label={t("composer.apply", { label: item.label })}
              className={composerClasses(
                "composer-preset",
                item.active && "composer-preset-active",
              )}
              onClick={item.apply}
            >
              <span className={composerClass("composer-preset-swatches")}>
                {item.quickSwatches.map((swatch, index) => (
                  <i key={`${item.key}-${swatch}-${index}`} style={{ background: swatch }} />
                ))}
              </span>
              <span className={composerClass("composer-preset-name")}>{item.label}</span>
            </Button>
          ))}
        </div>
      )}

      <ColorComposerActions
        show={showShowcaseActions && !customActionsSlot}
        validationIntentSubmitted={validationIntentSubmitted}
        showPublish={supabaseConfigured}
        publishLabel={t("composer.publishToFeed")}
        vscodeHref={vscodeDeeplinkHref}
        vscodeLabel={vscodeApplyLabel}
        t={t}
        onShareRecipe={shareRecipe}
        onCopyPalette={copyPalette}
        onMarkUsable={markUsable}
        onPublish={() => void openPublishFlow()}
      />

      {publishDialogOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className={composerClass("publish-dialog-backdrop")}
            data-theme={appearance}
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget && !publishSubmitting) {
                setPublishDialogOpen(false);
              }
            }}
          >
            <div
              ref={publishDialogRef}
              className={composerClass("publish-dialog")}
              role="dialog"
              aria-modal="true"
              aria-labelledby="huefy-publish-dialog-title"
            >
              <h2 id="huefy-publish-dialog-title" className={composerClass("publish-dialog-title")}>
                {t("publish.modalTitle")}
              </h2>
              <form
                className={composerClass("publish-dialog-form")}
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitAnonPublish();
                }}
              >
                <TextField
                  label={t("publish.titleLabel")}
                  placeholder={t("publish.titlePlaceholder")}
                  value={publishTitleInput}
                  maxLength={32}
                  spellCheck={false}
                  autoCapitalize="words"
                  disabled={publishSubmitting}
                  onBeforeInput={(event) => {
                    const data = (event.nativeEvent as InputEvent).data;
                    if (
                      data &&
                      /[^A-Za-z0-9 .+-]/.test(data) &&
                      sanitizeEnglishTitleInput(data).trim().length === 0
                    ) {
                      event.preventDefault();
                    }
                  }}
                  onChange={(event) => {
                    setPublishTitleInput(sanitizeEnglishTitleInput(event.currentTarget.value));
                    if (publishError) setPublishError(null);
                  }}
                  onCompositionEnd={(event) => {
                    setPublishTitleInput(sanitizeEnglishTitleInput(event.currentTarget.value));
                  }}
                />
                <TextField
                  label={t("publish.handleLabel")}
                  placeholder={t("publish.handlePlaceholder")}
                  value={publishHandleInput}
                  maxLength={24}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  disabled={publishSubmitting}
                  onBeforeInput={(event) => {
                    const data = (event.nativeEvent as InputEvent).data;
                    if (
                      data &&
                      /[^A-Za-z0-9._@-]/.test(data) &&
                      sanitizeEnglishHandleInput(data).length === 0
                    ) {
                      event.preventDefault();
                    }
                  }}
                  onChange={(event) => {
                    setPublishHandleInput(sanitizeEnglishHandleInput(event.currentTarget.value));
                    if (publishError) setPublishError(null);
                  }}
                  onCompositionEnd={(event) => {
                    setPublishHandleInput(sanitizeEnglishHandleInput(event.currentTarget.value));
                  }}
                />
                {publishStorageBlocked && (
                  <p
                    role="alert"
                    className={composerClass("publish-dialog-error")}
                    data-testid="publish-storage-blocked"
                  >
                    {t("publish.errorStorageUnavailable")}
                  </p>
                )}
                {publishError && (
                  <p role="alert" className={composerClass("publish-dialog-error")}>
                    {publishError}
                  </p>
                )}
                <div className={composerClass("publish-dialog-actions")}>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={publishSubmitting}
                    onClick={() => setPublishDialogOpen(false)}
                  >
                    {t("publish.cancel")}
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    disabled={publishSubmitting || publishStorageBlocked}
                  >
                    {publishSubmitting ? t("publish.submitting") : t("publish.submit")}
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {!openFloatingControls && feedback}
    </div>
  );
  return openFloatingControls ? (
    <>
      {composer}
      {feedback}
    </>
  ) : (
    composer
  );
}
