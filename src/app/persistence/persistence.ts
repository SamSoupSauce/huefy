import type { Theme } from "@/shared/model/models";
import { isThemeVisualEqual } from "@/app/history/history";

export const isThemeListVisualEqual = (left: Theme[], right: Theme[]) => {
  if (left.length !== right.length) return false;

  for (let index = 0; index < left.length; index += 1) {
    if (!isThemeVisualEqual(left[index], right[index])) return false;
  }

  return true;
};

export const shouldPersistTheme = (hasPersisted: boolean, lastSaved: Theme, current: Theme) => {
  if (!hasPersisted) return true;
  return !isThemeVisualEqual(lastSaved, current);
};

export const shouldPersistThemeWhenIdle = (
  isPreviewActive: boolean,
  hasPersisted: boolean,
  lastSaved: Theme,
  current: Theme,
) => {
  if (isPreviewActive) return false;
  return shouldPersistTheme(hasPersisted, lastSaved, current);
};

export const shouldPersistPins = (hasPersisted: boolean, lastSaved: Theme[], current: Theme[]) => {
  if (!hasPersisted) return true;
  return !isThemeListVisualEqual(lastSaved, current);
};
