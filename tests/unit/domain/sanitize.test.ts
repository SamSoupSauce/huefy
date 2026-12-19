import { describe, expect, it } from "vitest";
import { defaultTheme } from "../../../src/shared/model/models";
import { sanitizeTheme } from "../../../src/shared/model/sanitize";

describe("sanitizeTheme", () => {
  it("returns fallback clone for non-object input", () => {
    const sanitized = sanitizeTheme(null, defaultTheme);

    expect(sanitized).toEqual(defaultTheme);
    expect(sanitized).not.toBe(defaultTheme);
  });

  it("fills invalid token colors and preserves valid values", () => {
    const sanitized = sanitizeTheme(
      {
        name: " custom ",
        ui: {
          background: "not-a-color",
          foreground: "#ffffff",
        },
        tokens: {
          keyword: { color: "oops", locked: true },
          string: { color: "#112233", locked: false },
        },
      },
      defaultTheme,
    );

    expect(sanitized.name).toBe("custom");
    expect(sanitized.ui.background).toBe(defaultTheme.ui.background);
    expect(sanitized.ui.foreground).toBe("#ffffff");
    expect(sanitized.tokens.keyword.color).toBe(defaultTheme.tokens.keyword.color);
    expect(sanitized.tokens.keyword.locked).toBe(true);
    expect(sanitized.tokens.string.color).toBe("#112233");
  });

  it("normalizes 3-digit and hashless hex values", () => {
    const sanitized = sanitizeTheme(
      {
        ui: {
          background: "#abc",
          foreground: "A1B2C3",
          selection: "#DEF",
          activeLine: "112233",
        },
      },
      defaultTheme,
    );

    expect(sanitized.ui.background).toBe("#aabbcc");
    expect(sanitized.ui.foreground).toBe("#a1b2c3");
    expect(sanitized.ui.selection).toBe("#ddeeff");
    expect(sanitized.ui.activeLine).toBe("#112233");
  });

  it("falls back invalid locked flags to false and trims name", () => {
    const sanitized = sanitizeTheme(
      {
        name: "  Example Theme  ",
        tokens: {
          keyword: { color: "#445566", locked: "yes" },
        },
      },
      defaultTheme,
    );

    expect(sanitized.name).toBe("Example Theme");
    expect(sanitized.tokens.keyword.locked).toBe(false);
  });

  it("maps the legacy draft name to the current default name", () => {
    const sanitized = sanitizeTheme(
      {
        name: ["Huefy", "Draft"].join(" "),
      },
      defaultTheme,
    );

    expect(sanitized.name).toBe(defaultTheme.name);
  });

  it("uses fallback locked state when source locked flag is missing/invalid", () => {
    const fallback = {
      ...defaultTheme,
      tokens: {
        ...defaultTheme.tokens,
        keyword: {
          ...defaultTheme.tokens.keyword,
          locked: true,
        },
      },
    };

    const sanitized = sanitizeTheme(
      {
        tokens: {
          keyword: { color: "#445566", locked: "invalid" },
        },
      },
      fallback,
    );

    expect(sanitized.tokens.keyword.color).toBe("#445566");
    expect(sanitized.tokens.keyword.locked).toBe(true);
  });

  it("uses fallback meta values when incoming meta is invalid", () => {
    const fallback = {
      ...defaultTheme,
      meta: {
        createdAt: 111,
        updatedAt: 222,
      },
    };

    const sanitized = sanitizeTheme(
      {
        meta: {
          createdAt: "bad",
          updatedAt: null,
        },
      },
      fallback,
    );

    expect(sanitized.meta.createdAt).toBe(111);
    expect(sanitized.meta.updatedAt).toBe(222);
  });
});
