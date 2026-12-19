import { useLayoutEffect, useRef, useState } from "react";
import type { ComposerPalette } from "@/shared/domain/composerPalette";
import { DEFAULT_RECIPE, type RecipeRole } from "@/shared/domain/themeRecipe";
import type { ThemeAppearance } from "@/shared/model/models";
import { normalizeUnlockedSurfaceUi } from "@/shared/model/surfaceDefaults";
import type { ColorComposerProps } from "./ColorComposer.types";
import type { PolarPoint } from "./colorComposerGeometry";
import { restoreComposerRemix } from "./colorComposerRecipe";
import {
  DECK_HUE_FAN,
  SEED_STRIDE,
  generateComposerPalette,
  hexToOrbPoint,
  inferAppearanceFromPalette,
  moodFromRadius,
  palettesEqual,
} from "./colorComposerLogic";

type PaletteProps = Pick<
  ColorComposerProps,
  "paletteOverride" | "onPreviewPalette" | "onCommitThemePreview" | "variant"
> & { activeRoleKey: RecipeRole };

type Candidate = { seed: number; hue: number; palette: ComposerPalette };

const paletteOrbit = (palette: ComposerPalette, role: RecipeRole): PolarPoint => {
  const { hue, radius } = hexToOrbPoint(palette[role] ?? palette.keyword);
  return { angle: hue, radius };
};

const candidatePalette = (
  hue: number,
  mood: "safe" | "bold",
  seed: number,
  appearance: ThemeAppearance,
  locks: Partial<ComposerPalette>,
) => ({
  ...generateComposerPalette(hue, mood, seed, appearance),
  ...normalizeUnlockedSurfaceUi(appearance, locks),
});

function buildDeck(
  { angle, radius }: PolarPoint,
  baseSeed: number,
  appearance: ThemeAppearance,
  locks: Partial<ComposerPalette>,
): Candidate[] {
  const mood = moodFromRadius(radius);
  const alternate = mood === "bold" ? "safe" : "bold";
  return DECK_HUE_FAN.map((offset, index) => {
    const seed = (baseSeed + index * SEED_STRIDE) >>> 0;
    const hue = (((angle + offset) % 360) + 360) % 360;
    return {
      seed,
      hue,
      palette: candidatePalette(hue, index % 2 ? alternate : mood, seed, appearance, locks),
    };
  });
}

// The host owns the visible colors. Only regenerate suggestions on an external
// edit, release or explicit command; a drag must not generate six extra themes.
export function useComposerPalette({
  activeRoleKey,
  paletteOverride,
  onPreviewPalette,
  onCommitThemePreview,
  variant,
}: PaletteProps) {
  const [remix] = useState(() =>
    variant === "extension" || typeof window === "undefined"
      ? null
      : restoreComposerRemix(window.location.search, window.history?.state?.huefyRemix),
  );
  const [seed, setSeed] = useState(remix?.recipe.seed ?? DEFAULT_RECIPE.seed);
  const [parentId, setParentId] = useState(remix?.recipe.id ?? remix?.recipe.parentId ?? null);
  const [lockedColors, setLockedColors] = useState<Partial<ComposerPalette>>(remix?.locks ?? {});
  const [appearance, setAppearance] = useState<ThemeAppearance>(
    () => remix?.recipe.appearance ?? inferAppearanceFromPalette(paletteOverride),
  );
  const [deck, setDeck] = useState(() =>
    buildDeck(
      paletteOrbit(remix?.palette ?? paletteOverride, activeRoleKey),
      seed,
      appearance,
      lockedColors,
    ),
  );

  const [editBase, setEditBase] = useState(() => ({
    palette: remix?.palette ?? paletteOverride,
    appearance,
    seed,
    parentId,
  }));
  const [lastInput, setLastInput] = useState(paletteOverride);
  const [lastPreview, setLastPreview] = useState(remix?.palette ?? paletteOverride);
  if (!palettesEqual(lastInput, paletteOverride)) {
    setLastInput(paletteOverride);
    if (!palettesEqual(lastPreview, paletteOverride)) {
      const next = inferAppearanceFromPalette(paletteOverride);
      // An external palette starts a new edit base; our own preview echoes do not.
      setEditBase({ palette: paletteOverride, appearance: next, seed, parentId });
      setAppearance(next);
      setLastPreview(paletteOverride);
      setDeck(buildDeck(paletteOrbit(paletteOverride, activeRoleKey), seed, next, lockedColors));
    }
  }

  // Apply the exact shared colors once, before the first interactive frame.
  // Never re-generate a saved palette from its seed, or replay over later edits.
  const applied = useRef(false);
  useLayoutEffect(() => {
    if (!remix || applied.current) return;
    applied.current = true;
    onPreviewPalette(remix.palette);
    onCommitThemePreview();
  }, [onCommitThemePreview, onPreviewPalette, remix]);

  const toggleLock = (role: RecipeRole, color: string) => {
    setLockedColors((current) => {
      const next = { ...current };
      if (current[role]) delete next[role];
      else next[role] = color;
      return next;
    });
  };

  const preview = (palette: ComposerPalette) => {
    const next = { ...palette, ...lockedColors };
    setLastPreview(next);
    onPreviewPalette(next);
  };

  const previewOrbit = (
    { angle, radius }: PolarPoint,
    nextSeed = seed,
    nextAppearance = appearance,
  ) =>
    preview(
      candidatePalette(angle, moodFromRadius(radius), nextSeed, nextAppearance, lockedColors),
    );

  const refreshDeck = (orbit: PolarPoint) =>
    setDeck(buildDeck(orbit, seed, appearance, lockedColors));

  /** One role changes; every other visible color stays exactly as shown. */
  const previewRoleColor = (role: RecipeRole, hex: string) => {
    preview({ ...paletteOverride, [role]: hex });
  };

  const selectCandidate = (item: Candidate) => {
    setSeed(item.seed);
    preview(item.palette);
    onCommitThemePreview();
  };

  const shuffle = (orbit: PolarPoint) => {
    const nextSeed = Math.floor(Math.random() * 0xffffffff) >>> 0;
    setParentId(null);
    setSeed(nextSeed);
    // Card 1 is exactly the new preview. Generate it only once.
    const options = buildDeck(orbit, nextSeed, appearance, lockedColors);
    setDeck(options);
    preview(options[0].palette);
    onCommitThemePreview();
  };

  const changeAppearance = (orbit: PolarPoint, next: ThemeAppearance) => {
    setAppearance(next);
    setDeck(buildDeck(orbit, seed, next, lockedColors));
    previewOrbit(orbit, seed, next);
    onCommitThemePreview();
  };

  const restoreBasePalette = () => {
    // Keep which roles are locked, but anchor them to the restored colors.
    const locks: Partial<ComposerPalette> = {};
    for (const role of Object.keys(lockedColors) as RecipeRole[]) {
      locks[role] = editBase.palette[role];
    }
    setLockedColors(locks);
    setSeed(editBase.seed);
    setParentId(editBase.parentId);
    setAppearance(editBase.appearance);
    setDeck(
      buildDeck(
        paletteOrbit(editBase.palette, activeRoleKey),
        editBase.seed,
        editBase.appearance,
        locks,
      ),
    );
    setLastPreview(editBase.palette);
    onPreviewPalette(editBase.palette);
    onCommitThemePreview();
  };

  return {
    seed,
    parentId,
    appearance,
    lockedColors,
    deck,
    remixSource: remix?.source,
    hasPaletteEdits: !palettesEqual(editBase.palette, lastPreview),
    toggleLock,
    previewOrbit,
    previewRoleColor,
    refreshDeck,
    selectCandidate,
    shuffle,
    changeAppearance,
    restoreBasePalette,
  };
}
