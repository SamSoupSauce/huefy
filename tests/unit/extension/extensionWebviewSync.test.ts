import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("VS Code webview dist sync", () => {
  it("builds a relative-base webview bundle instead of copying the public root build", () => {
    const script = readFileSync("scripts/sync-extension-webview-dist.mjs", "utf8");

    expect(script).toContain('HUEFY_VITE_BASE: "./"');
    expect(script).toContain('VITE_SUPABASE_URL: ""');
    expect(script).toContain('VITE_SUPABASE_ANON_KEY: ""');
    expect(script).toContain('"--outDir", targetDir');
    expect(script).toContain('"--emptyOutDir"');
    expect(script).not.toContain("fs.cp(sourceDir, targetDir");
  });
});
