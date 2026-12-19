import type { Theme } from "@/shared/model/models";
import { clonePinAtIndex } from "@/app/pins/pinState";

type PinLabelParams = {
  index: number;
};

export const toPinLabelParams = (index: number): PinLabelParams => ({
  index: index + 1,
});

export const planPinApply = (
  pins: Theme[],
  index: number,
): { nextTheme: Theme; labelParams: PinLabelParams } | null => {
  const nextTheme = clonePinAtIndex(pins, index);
  if (!nextTheme) return null;
  return {
    nextTheme,
    labelParams: toPinLabelParams(index),
  };
};
