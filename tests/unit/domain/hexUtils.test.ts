import { describe, expect, it } from "vitest";
import { isSameHexColor, normalizeHexStrict } from "../../../src/shared/model/hexUtils";

describe("normalizeHexStrict", () => {
  it("normalizes 3-digit and 6-digit hex values only", () => {
    expect(normalizeHexStrict("#abc")).toBe("#aabbcc");
    expect(normalizeHexStrict("A1B2C3")).toBe("#a1b2c3");
  });

  it("rejects non-hex color formats", () => {
    expect(normalizeHexStrict("red")).toBeNull();
    expect(normalizeHexStrict("rgb(255,0,0)")).toBeNull();
  });
});

describe("isSameHexColor", () => {
  it("treats RGB shorthand, case, and whitespace as equivalent", () => {
    expect(isSameHexColor(" #AbC ", "aabbcc")).toBe(true);
    expect(isSameHexColor("#abc", "#aabbcd")).toBe(false);
  });

  it("compares imported alpha-bearing values without stripping or expanding them", () => {
    expect(isSameHexColor(" #AABBCC80 ", "#aabbcc80")).toBe(true);
    expect(isSameHexColor("#aabbcc80", "#aabbcc")).toBe(false);
    expect(isSameHexColor("#aabbccff", "#aabbcc")).toBe(false);
    expect(isSameHexColor("#abc8", "#aabbcc88")).toBe(false);
  });
});
