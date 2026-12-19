import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const repoRoot = new URL("../../..", import.meta.url);

const runNodeScript = (scriptPath: string, args: readonly string[], env: NodeJS.ProcessEnv) =>
  spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

describe("OG smoke diagnostics", () => {
  it("prints a structured failure and exits non-zero on an invalid site URL", () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "huefy-static-og-diag-"));
    try {
      const result = runNodeScript(
        "scripts/build-static-theme-og.mjs",
        ["--out-dir", outDir, "--limit", "1", "--site-url", "not-a-valid-url"],
        {},
      );
      const output = `${result.stdout}\n${result.stderr}`;

      expect(result.status).toBe(1);
      expect(output).toContain("static-theme-og=FAIL");
      expect(output).toContain("Invalid URL");
      expect(output).toContain(`outDir=${outDir}`);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("builds only curated cards and exits 0 without touching Supabase even when live env points at an unreachable host", () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "huefy-static-og-curated-diag-"));
    try {
      const result = runNodeScript(
        "scripts/build-static-theme-og.mjs",
        ["--out-dir", outDir, "--limit", "60", "--site-url", "https://huefy.tech"],
        {
          VITE_SUPABASE_URL: "https://huefy-static-og-diagnostic.invalid",
          VITE_SUPABASE_ANON_KEY: "smoke-test-anon-key",
          HUEFY_OG_FUNCTION_URL: "https://huefy-og-function-diagnostic.invalid/theme-og",
        },
      );
      const output = `${result.stdout}\n${result.stderr}`;

      expect(result.status).toBe(0);
      expect(output).toContain('"staticThemeOg": "PASS"');
      expect(output).toContain('"count": 3');
      expect(output).not.toContain("fetch failed");
      expect(output).not.toContain("ENOTFOUND");
      const manifest = JSON.parse(readFileSync(path.join(outDir, "manifest.json"), "utf8"));
      expect(manifest.source).toBe("curated");
      expect(manifest.themes.map((entry: { id: string }) => entry.id)).toEqual([
        "slate-studio",
        "mineral-paper",
        "titanium-ice",
      ]);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
