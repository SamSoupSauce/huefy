import { cloneTheme, type Theme } from "@/shared/model/models";

export const readPinAtIndex = (pins: Theme[], index: number): Theme | null => {
  if (!Number.isInteger(index) || index < 0 || index >= pins.length) return null;
  return pins[index] ?? null;
};

export const clonePinAtIndex = (pins: Theme[], index: number): Theme | null => {
  const selected = readPinAtIndex(pins, index);
  return selected ? cloneTheme(selected) : null;
};
