import { describe, expect, it } from "vitest";
import { clonePinAtIndex, readPinAtIndex } from "../../../src/app/pins/pinState";
import { planPinApply, toPinLabelParams } from "../../../src/app/pins/pinPlans";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

describe("readPinAtIndex", () => {
  it("returns the requested pin when the index is valid", () => {
    const first = cloneTheme(defaultTheme);
    first.name = "first";
    const second = cloneTheme(defaultTheme);
    second.name = "second";

    expect(readPinAtIndex([first, second], 1)?.name).toBe("second");
  });

  it("returns null for invalid indices", () => {
    const pins = [cloneTheme(defaultTheme)];

    expect(readPinAtIndex(pins, -1)).toBeNull();
    expect(readPinAtIndex(pins, 4)).toBeNull();
    expect(readPinAtIndex(pins, Number.NaN)).toBeNull();
  });
});

describe("clonePinAtIndex", () => {
  it("returns a cloned snapshot instead of the original reference", () => {
    const original = cloneTheme(defaultTheme);
    original.name = "original";

    const cloned = clonePinAtIndex([original], 0);

    expect(cloned).toEqual(original);
    expect(cloned).not.toBe(original);
  });
});

describe("planPinApply", () => {
  it("returns a cloned theme and label params for a valid index", () => {
    const pinned = cloneTheme(defaultTheme);
    pinned.name = "saved";

    const plan = planPinApply([pinned], 0);

    expect(plan).toEqual({
      nextTheme: expect.any(Object),
      labelParams: { index: 1 },
    });
    expect(plan?.nextTheme).toEqual(pinned);
    expect(plan?.nextTheme).not.toBe(pinned);
  });

  it("returns null for an invalid index", () => {
    expect(planPinApply([], 0)).toBeNull();
  });
});

describe("toPinLabelParams", () => {
  it("converts a zero-based index into the translated label params", () => {
    expect(toPinLabelParams(2)).toEqual({ index: 3 });
  });
});
