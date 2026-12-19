import { describe, expect, it } from "vitest";
import {
  createThemeOgModel,
  deriveThemeOgPalette,
  isPostgresUuidText,
  renderThemeOgSvg,
  type ThemeOgRow,
} from "../../../supabase/functions/theme-og/core";

const row: ThemeOgRow = {
  id: "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21",
  handle: "@huefy",
  name: "Ignored row name",
  recipe: {
    schema: 1,
    name: "Coral <Pulse>",
    hue: 12,
    mood: "bold",
    seed: 2131883,
    overrides: {
      background: "#1d0003",
      foreground: "#eed8d6",
      keyword: "#ff8f74",
    },
  },
  like_count: 2087,
  install_count: 34,
};

const relativeLuminance = (hex: string) => {
  const raw = hex.slice(1);
  const linear = [0, 2, 4].map((index) => {
    const channel = parseInt(raw.slice(index, index + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
};

describe("theme OG edge renderer", () => {
  it("builds crawler metadata with a canonical app URL and image endpoint", () => {
    const model = createThemeOgModel(row, {
      requestUrl: "https://functions.example/theme-og?id=4f7f15d4-52d8-4e62-8f38-fb6f16d38a21",
      siteUrl: "https://huefy.example/app",
      functionUrl: "https://og.huefy.example/theme-og",
    });

    expect(model.name).toBe("Coral <Pulse>");
    expect(model.handle).toBe("huefy");
    expect(model.url).toBe("https://huefy.example/app/theme/4f7f15d4-52d8-4e62-8f38-fb6f16d38a21");
    expect(model.imageUrl).toBe(
      "https://og.huefy.example/theme-og?id=4f7f15d4-52d8-4e62-8f38-fb6f16d38a21&image=1",
    );
    expect(model.palette.background).toBe("#1d0003");
    expect(model.palette.keyword).toBe("#ff8f74");
  });

  it("uses the function URL as the safe canonical fallback when app URL is unset", () => {
    const model = createThemeOgModel(row, {
      requestUrl: "http://functions.example/theme-og?id=old&image=1",
    });

    expect(model.url).toBe(
      "https://functions.example/theme-og?id=4f7f15d4-52d8-4e62-8f38-fb6f16d38a21",
    );
    expect(model.redirectUrl).toBeUndefined();
  });

  it("renders a 1200x630 SVG card from the theme palette", () => {
    const model = createThemeOgModel(row, {
      requestUrl: "https://functions.example/theme-og?id=4f7f15d4-52d8-4e62-8f38-fb6f16d38a21",
      siteUrl: "https://huefy.example",
    });
    const svg = renderThemeOgSvg(model);

    expect(svg).toContain('width="1200" height="630"');
    expect(svg).toContain("#1d0003");
    expect(svg).toContain("#ff8f74");
    expect(svg).toContain("Coral &lt;Pulse&gt;");
    expect(svg).toContain("2,087");
  });

  it("falls back to deterministic hue-derived colors when overrides are absent", () => {
    const paletteA = deriveThemeOgPalette({ schema: 1, hue: 248, mood: "safe", seed: 1 });
    const paletteB = deriveThemeOgPalette({ schema: 1, hue: 248, mood: "safe", seed: 99 });

    expect(paletteA.background).toMatch(/^#[0-9a-f]{6}$/);
    expect(paletteA.keyword).toBe(paletteB.keyword);
    expect(paletteA.keyword).not.toBe(paletteA.background);
  });

  it("derives a light OG palette for light appearance recipes", () => {
    const palette = deriveThemeOgPalette({
      schema: 1,
      hue: 48,
      mood: "safe",
      seed: 1,
      appearance: "light",
    });

    expect(relativeLuminance(palette.background)).toBeGreaterThan(0.7);
    expect(relativeLuminance(palette.foreground)).toBeLessThan(0.15);
    expect(palette.keyword).not.toBe(palette.background);
  });

  it("accepts PostgreSQL uuid text that is not an RFC variant uuid", () => {
    expect(isPostgresUuidText("ecd294c5-d5f2-4948-7ead-1574186a5dd6")).toBe(true);
    expect(isPostgresUuidText("not-a-theme-id")).toBe(false);
  });
});
