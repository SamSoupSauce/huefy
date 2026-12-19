import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "vite";
import { expect, it, vi } from "vitest";

it("emits small WebView fonts as files allowed by the host policy while preserving the public default", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "huefy-font-build-"));
  // Deliberately tiny: real subset fonts can fall below Vite's default inline threshold.
  const font = Buffer.from("synthetic-small-font-payload");
  try {
    await Promise.all([
      writeFile(path.join(root, "index.html"), '<link rel="stylesheet" href="/sample.css">'),
      writeFile(
        path.join(root, "sample.css"),
        "@font-face{font-family:Fixture;src:url(./small.woff2)}",
      ),
      writeFile(path.join(root, "small.woff2"), font),
    ]);
    for (const webview of [false, true]) {
      vi.stubEnv("HUEFY_EXTENSION_WEBVIEW", webview ? "1" : "0");
      const outDir = path.join(root, webview ? "extension-dist" : "public-dist");
      const result = await build({
        root,
        configFile: path.resolve("vite.config.ts"),
        logLevel: "silent",
        build: { outDir, emptyOutDir: true },
      });
      const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) =>
        "output" in item ? item.output : [],
      );
      const cssFile = outputs.find((item) => item.fileName.endsWith(".css"));
      if (!cssFile) throw new Error("Build did not emit CSS");
      const css = await readFile(path.join(outDir, cssFile.fileName), "utf8");
      if (webview) {
        expect(css).not.toMatch(/url\(["']?data:/);
        const file = outputs.find((item) => item.fileName.endsWith(".woff2"));
        if (!file) throw new Error("WebView build did not emit the font resource");
        expect(css).toContain(path.basename(file.fileName));
        expect(await readFile(path.join(outDir, file.fileName))).toEqual(font);
      } else {
        expect(css).toMatch(/url\(["']?data:/);
      }
    }
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
