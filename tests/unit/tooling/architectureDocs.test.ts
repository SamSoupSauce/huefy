import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { listExportTargets } from "../../../src/shared/targets";

describe("architecture guide", () => {
  const guide = readFileSync("docs/ARCHITECTURE.md", "utf8");

  it("lists the CLI format IDs from the export registry", () => {
    const formats = [...guide.matchAll(/`([a-z0-9]+)`/g)].map((match) => match[1]);
    for (const { id } of listExportTargets()) {
      expect(formats).toContain(id);
    }
  });

  it("links to existing source files", () => {
    const paths = [...guide.matchAll(/\]\((\.\.\/[^)]+)\)/g)].map((match) => match[1]);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(existsSync(resolve("docs", path)), path).toBe(true);
    }
  });
});
