import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

const walkFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isDirectory()) return walkFiles(fullPath);
    return fullPath;
  });

describe("layer boundaries", () => {
  it("keeps product screens from importing app internals", () => {
    const productDir = path.join(repoRoot, "src/product");
    const offenders = walkFiles(productDir)
      .filter((filePath) => /\.(ts|tsx)$/.test(filePath))
      .flatMap((filePath) => {
        const source = readFileSync(filePath, "utf8");
        const relative = path.relative(repoRoot, filePath);
        const directAppImport = source.match(/from\s+["']@\/app\//);
        return directAppImport ? [`${relative}: ${directAppImport[0]}`] : [];
      });

    expect(offenders).toEqual([]);
  });
});
