import { useMemo } from "react";
import { getContrastRatio, getWcagLevel } from "@/shared/domain/colorEngine";
import type { Theme } from "@/shared/model/models";

export const useContrastMetrics = (theme: Theme) => {
  const contrastRatio = useMemo(
    () => getContrastRatio(theme.ui.foreground, theme.ui.background),
    [theme.ui.background, theme.ui.foreground],
  );

  const wcagLevel = useMemo(() => getWcagLevel(contrastRatio), [contrastRatio]);

  return {
    contrastRatio,
    wcagLevel,
  };
};
