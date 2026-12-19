import { useMemo } from "react";
import {
  autoFixThemeContrast,
  detectThemeAppearance,
  generatePairedTheme,
  type WcagTargetLevel,
} from "@/shared/domain/colorEngine";
import type { Theme } from "@/shared/model/models";

export function usePaletteToolPreviews(theme: Theme, wcagTarget: WcagTargetLevel) {
  const contrast = useMemo(() => {
    const preview = autoFixThemeContrast(theme, wcagTarget);
    return { theme: preview.theme, fixes: preview.fixes.filter((fix) => fix.changed) };
  }, [theme, wcagTarget]);
  const pair = useMemo(() => {
    const appearance = detectThemeAppearance(theme) === "dark" ? "light" : "dark";
    return { appearance, theme: generatePairedTheme(theme, appearance) } as const;
  }, [theme]);
  return { contrast, pair };
}
