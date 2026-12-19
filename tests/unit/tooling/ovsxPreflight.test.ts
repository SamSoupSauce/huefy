import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  parsePngDimensions,
  parseVscodeIgnore,
  validateOvsxPreflight,
} from "../../../scripts/ovsx-preflight.mjs";

const tempDirs: string[] = [];

const makeTempDir = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "huefy-ovsx-test-"));
  tempDirs.push(dir);
  return dir;
};

const makeFakePngHeader = (width: number, height: number): Buffer => {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("ovsx-preflight (Open VSX read-only validator)", () => {
  it("validates extensions/vscode in read-only mode with zero blockers", () => {
    const report = validateOvsxPreflight("extensions/vscode");

    expect(report.ok).toBe(true);
    expect(report.readOnly).toBe(true);
    expect(report.blockers).toEqual([]);
    expect(report.package?.publisher).toBe("huefy");
    expect(report.package?.name).toBe("huefy");
    expect(report.package?.license).toBe("MIT");
    expect(report.checks).toHaveLength(5);
    expect(report.checks.every((check) => check.ok)).toBe(true);
  });

  it("outputs clean JSON report when executed as a CLI script", () => {
    const run = spawnSync(process.execPath, ["./scripts/ovsx-preflight.mjs"], {
      encoding: "utf8",
    });

    expect(run.status).toBe(0);
    const parsed = JSON.parse(run.stdout) as {
      ok: boolean;
      readOnly: boolean;
      blockers: string[];
      checks: Array<{ id: string; ok: boolean }>;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.readOnly).toBe(true);
    expect(parsed.blockers).toEqual([]);
    expect(parsed.checks.map((c) => c.id)).toEqual([
      "package.json",
      ".vscodeignore",
      "LICENSE",
      "README.md",
      "icon.png",
    ]);
  });

  it("returns status=PASS with zero warnings on a complete Open VSX fixture", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "sample-theme",
        displayName: "Sample Theme",
        description: "Sample Open VSX compatible extension.",
        version: "1.0.0",
        publisher: "sample",
        license: "MIT",
        icon: "icon.png",
        homepage: "https://example.com",
        repository: { type: "git", url: "https://github.com/example/sample.git" },
        engines: { vscode: "^1.90.0" },
        categories: ["Themes"],
        activationEvents: ["onCommand:sample.open"],
        main: "./out/extension.js",
      }),
    );
    writeFileSync(
      path.join(dir, ".vscodeignore"),
      ["src/**", "test/**", "node_modules/**", "*.vsix", "tsconfig.json"].join("\n"),
    );
    writeFileSync(
      path.join(dir, "LICENSE"),
      "MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.",
    );
    writeFileSync(
      path.join(dir, "README.md"),
      "# Sample Theme\n\nA clean extension README for Open VSX Registry verification.",
    );
    writeFileSync(path.join(dir, "icon.png"), makeFakePngHeader(256, 256));

    const report = validateOvsxPreflight(dir);
    expect(report.ok).toBe(true);
    expect(report.status).toBe("PASS");
    expect(report.blockers).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it("blocks invalid metadata, missing LICENSE, bad .vscodeignore, and non-square/small icons", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "Invalid_Name",
        displayName: "",
        description: "desc",
        version: "not-semver",
        publisher: "",
        license: "",
        icon: "icon.png",
        engines: {},
        categories: [],
        activationEvents: ["*"],
        main: "./out/extension.js",
      }),
    );
    writeFileSync(path.join(dir, ".vscodeignore"), "out/**\nsrc/**\n");
    writeFileSync(path.join(dir, "README.md"), "# Short\nRun `npm run build` locally.");
    writeFileSync(path.join(dir, "icon.png"), makeFakePngHeader(64, 32));

    const report = validateOvsxPreflight(dir);
    expect(report.ok).toBe(false);
    expect(report.status).toBe("FAIL");
    expect(report.blockers.some((b) => b.includes("publisher"))).toBe(true);
    expect(report.blockers.some((b) => b.includes("semver"))).toBe(true);
    expect(report.blockers.some((b) => b.includes('wildcard "*"'))).toBe(true);
    expect(report.blockers.some((b) => b.includes("LICENSE file is missing"))).toBe(true);
    expect(report.blockers.some((b) => b.includes("essential package files"))).toBe(true);
    expect(report.blockers.some((b) => b.includes("must be square"))).toBe(true);
    expect(report.blockers.some((b) => b.includes("at least 128x128px"))).toBe(true);
    expect(report.blockers.some((b) => b.includes("npm run"))).toBe(true);
  });

  it("parses PNG dimensions and .vscodeignore entries accurately", () => {
    expect(parsePngDimensions(makeFakePngHeader(128, 128))).toEqual({ width: 128, height: 128 });
    expect(parsePngDimensions(Buffer.from("not-a-png"))).toBeNull();
    expect(parseVscodeIgnore("# comment\n\nsrc/**\n  test/**  \n")).toEqual(["src/**", "test/**"]);
  });
});
