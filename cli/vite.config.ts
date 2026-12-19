import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

// The release ships the CLI as a single file, without a separate notices file.
function licenseNotice(name: string, file: string) {
  const license = readFileSync(new URL(file, import.meta.url), "utf8")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!license || license.includes("*/")) throw new Error(`Invalid CLI license for ${name}`);
  return `/*! ${name}\n${license}\n*/`;
}

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("../src", import.meta.url)),
    },
  },
  ssr: {
    // Bundle all runtime npm dependencies (e.g. culori) into dist-cli/huefy.mjs
    // so the standalone CLI artifact executes outside any node_modules tree.
    noExternal: true,
  },
  build: {
    emptyOutDir: true,
    outDir: fileURLToPath(new URL("../dist-cli", import.meta.url)),
    ssr: fileURLToPath(new URL("./huefy.ts", import.meta.url)),
    rolldownOptions: {
      external: [/^node:/],
      output: {
        banner: [
          "#!/usr/bin/env node",
          licenseNotice("Huefy", "../LICENSE"),
          licenseNotice("culori", "../node_modules/culori/LICENSE"),
          licenseNotice("jsonc-parser", "../node_modules/jsonc-parser/LICENSE.md"),
        ].join("\n"),
        entryFileNames: "huefy.mjs",
      },
    },
  },
});
