import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeViteBase } from "../../../vite.config";

describe("Vite public base", () => {
  it("uses rooted assets by default so Vercel direct routes can boot and normalizes subpath bases", () => {
    const source = readFileSync("vite.config.ts", "utf8");

    expect(source).toContain(
      "normalizeViteBase(process.env.HUEFY_VITE_BASE ?? process.env.VITE_BASE_PATH)",
    );
    expect(source).not.toContain('base: "./"');
    expect(normalizeViteBase(undefined)).toBe("/");
    expect(normalizeViteBase("/")).toBe("/");
    expect(normalizeViteBase("./")).toBe("./");
    expect(normalizeViteBase("/huefy")).toBe("/huefy/");
    expect(source).toContain("HUEFY_EXTENSION_WEBVIEW");
    expect(source).toContain("editorFontLoader.webview.ts");
  });
});
