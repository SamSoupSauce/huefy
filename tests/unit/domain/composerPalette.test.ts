import { describe, expect, it } from "vitest";
import { clampPercent } from "../../../src/shared/domain/colorEngine";

describe("composer palette", () => {
  it("clamps pointer percentages", () => {
    expect(clampPercent(-20)).toBe(0);
    expect(clampPercent(42)).toBe(42);
    expect(clampPercent(130)).toBe(100);
  });
});
