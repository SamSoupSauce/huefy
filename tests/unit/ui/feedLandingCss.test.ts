import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readFeedCss = () =>
  [
    readFileSync("src/product/FeedLanding.module.css", "utf8"),
    readFileSync("src/product/components/FeedControls.module.css", "utf8"),
    readFileSync("src/product/components/FeedFilterBar.module.css", "utf8"),
    readFileSync("src/product/components/FeedThemeGrid.module.css", "utf8"),
  ].join("\n");

const extractRule = (css: string, selector: string) =>
  css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{(?<body>[^}]+)\\}`))
    ?.groups?.body ?? "";

describe("FeedLanding CSS", () => {
  it("compresses hue filter swatches instead of clipping the all-colors strip", () => {
    const css = readFeedCss();
    const swatchesRule = extractRule(css, ".huePaletteSwatches");
    const swatchRule = extractRule(css, ".huePaletteSwatch");

    expect(swatchesRule).toContain("display: inline-flex");
    expect(swatchesRule).not.toContain("grid-auto-columns");
    expect(swatchRule).toContain("flex: 1 1 0");
    expect(swatchRule).toContain("min-width: 0");
  });

  it("keeps feed chrome on product tokens instead of raw rgba values", () => {
    const css = readFeedCss();

    expect(css).not.toContain("rgba(");
    expect(css).toContain("var(--cb-layer-glass-tint-xs)");
    expect(css).toContain("var(--cb-layer-glass-surface-soft)");
    expect(css).toContain("color-mix(in srgb, var(--cb-page-bg)");
  });
});
