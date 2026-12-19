import { useEffect, useState } from "react";
import { loadFamousThemeId, saveFamousThemeId } from "@/shared/infra/storage";
import type { FamousThemeId } from "@/shared/model/famousThemes";

export const useThemeSelections = () => {
  const [famousThemeId, setFamousThemeId] = useState<FamousThemeId>(() => loadFamousThemeId());

  useEffect(() => {
    saveFamousThemeId(famousThemeId);
  }, [famousThemeId]);

  return {
    famousThemeId,
    setFamousThemeId,
  };
};
