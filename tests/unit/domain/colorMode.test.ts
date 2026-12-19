import { describe, expect, it } from "vitest";
import { getRelativeLuminance, inferColorScheme } from "../../../src/shared/infra/colorMode";

describe("colorMode", () => {
  it("computes relative luminance for black and white", () => {
    expect(getRelativeLuminance("#000000")).toBe(0);
    expect(getRelativeLuminance("#ffffff")).toBe(1);
  });

  it("supports 3-digit and 6-digit hex formats", () => {
    expect(getRelativeLuminance("#abc")).toBeGreaterThan(0);
    expect(getRelativeLuminance("abcdef")).toBeGreaterThan(0);
  });

  it("infers light or dark scheme from luminance threshold", () => {
    expect(inferColorScheme("#101820")).toBe("dark");
    expect(inferColorScheme("#f7f8fb")).toBe("light");
  });

  it("falls back to dark for invalid colors", () => {
    expect(getRelativeLuminance("not-a-color")).toBe(0);
    expect(inferColorScheme("not-a-color")).toBe("dark");
  });
});
