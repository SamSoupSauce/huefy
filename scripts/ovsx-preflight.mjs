#!/usr/bin/env node

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DEFAULT_EXTENSION_DIR = path.join(REPO_ROOT, "extensions", "vscode");

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_ICON_BYTES = 2 * 1024 * 1024;
const MIN_ICON_PX = 128;

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const PACKAGE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const PUBLISHER_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

const KNOWN_SPDX_LICENSES = new Set([
  "MIT",
  "Apache-2.0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "MPL-2.0",
  "GPL-3.0-only",
  "GPL-3.0-or-later",
  "LGPL-3.0-only",
  "Unlicense",
  "0BSD",
]);

const REQUIRED_IGNORE_PATTERNS = [
  "src/**",
  "test/**",
  "node_modules/**",
  "*.vsix",
  "tsconfig.json",
];

const FORBIDDEN_IGNORE_PATTERNS = new Set([
  "package.json",
  "README.md",
  "LICENSE",
  "icon.png",
  "out/**",
  "themes/**",
]);

export const parsePngDimensions = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) {
    return null;
  }
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return null;
  }
  if (buffer.subarray(12, 16).toString("ascii") !== "IHDR") {
    return null;
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
};

export const parseVscodeIgnore = (rawText) =>
  rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

export const validateOvsxPreflight = (extensionDir = DEFAULT_EXTENSION_DIR) => {
  const resolvedDir = path.resolve(extensionDir);
  const blockers = [];
  const warnings = [];
  const checks = [];

  const recordCheck = (id, ok, details) => {
    checks.push({ id, ok, details });
  };

  // 1. package.json
  const pkgPath = path.join(resolvedDir, "package.json");
  let pkg = null;
  const pkgBlockersBefore = blockers.length;

  if (!existsSync(pkgPath)) {
    blockers.push("extensions/vscode/package.json is missing.");
    recordCheck("package.json", false, "File missing");
  } else {
    try {
      pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    } catch (error) {
      blockers.push(
        `package.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
      recordCheck("package.json", false, "Invalid JSON");
    }
  }

  if (pkg && typeof pkg === "object") {
    if (typeof pkg.name !== "string" || !PACKAGE_NAME_PATTERN.test(pkg.name)) {
      blockers.push("package.json missing valid lowercase `name`.");
    }
    if (typeof pkg.publisher !== "string" || !PUBLISHER_PATTERN.test(pkg.publisher)) {
      blockers.push("package.json missing valid Open VSX `publisher` namespace.");
    }
    if (typeof pkg.version !== "string" || !SEMVER_PATTERN.test(pkg.version)) {
      blockers.push("package.json missing valid semver `version`.");
    }
    if (typeof pkg.displayName !== "string" || !pkg.displayName.trim()) {
      blockers.push("package.json missing `displayName`.");
    }
    if (typeof pkg.description !== "string" || !pkg.description.trim()) {
      blockers.push("package.json missing `description`.");
    }
    if (typeof pkg.engines?.vscode !== "string" || !pkg.engines.vscode.trim()) {
      blockers.push("package.json missing `engines.vscode`.");
    }
    if (typeof pkg.main !== "string" || !pkg.main.trim()) {
      blockers.push("package.json missing `main` entrypoint.");
    }
    if (!Array.isArray(pkg.categories) || pkg.categories.length === 0) {
      blockers.push("package.json missing non-empty `categories`.");
    }

    const license = typeof pkg.license === "string" ? pkg.license.trim() : "";
    if (!license) {
      blockers.push("package.json missing SPDX `license` field (required by Open VSX).");
    } else if (!KNOWN_SPDX_LICENSES.has(license) && !/^SEE LICENSE IN /.test(license)) {
      warnings.push(`package.json license "${license}" is not in the standard SPDX allowlist.`);
    }

    const iconRel = typeof pkg.icon === "string" ? pkg.icon.trim() : "";
    if (!iconRel) {
      blockers.push("package.json missing `icon` field.");
    } else if (iconRel.toLowerCase().endsWith(".svg")) {
      blockers.push("package.json `icon` must be a PNG image (SVG is rejected by Open VSX).");
    }

    if (Array.isArray(pkg.activationEvents) && pkg.activationEvents.includes("*")) {
      blockers.push('package.json activationEvents must not contain wildcard "*".');
    }

    const hasRepo =
      (typeof pkg.repository === "string" && pkg.repository.trim().length > 0) ||
      (typeof pkg.repository === "object" &&
        pkg.repository !== null &&
        typeof pkg.repository.url === "string" &&
        pkg.repository.url.trim().length > 0);
    if (!hasRepo) {
      warnings.push("package.json has no `repository` field (recommended for Open VSX listing).");
    }

    if (typeof pkg.homepage === "string" && !pkg.homepage.startsWith("https://")) {
      warnings.push("package.json `homepage` should use https://.");
    }

    recordCheck(
      "package.json",
      blockers.length === pkgBlockersBefore,
      blockers.length === pkgBlockersBefore
        ? `${pkg.publisher}.${pkg.name}@${pkg.version} (${license || "unknown"})`
        : "Metadata requirements failed",
    );
  }

  // 2. .vscodeignore
  const ignorePath = path.join(resolvedDir, ".vscodeignore");
  const ignoreBlockersBefore = blockers.length;
  if (!existsSync(ignorePath)) {
    blockers.push(".vscodeignore is missing.");
    recordCheck(".vscodeignore", false, "File missing");
  } else {
    const entries = parseVscodeIgnore(readFileSync(ignorePath, "utf8"));
    const entrySet = new Set(entries);
    const missingRequired = REQUIRED_IGNORE_PATTERNS.filter((pattern) => !entrySet.has(pattern));
    const forbiddenMatches = entries.filter((entry) => FORBIDDEN_IGNORE_PATTERNS.has(entry));

    if (entries.length === 0) {
      blockers.push(".vscodeignore is empty.");
    }
    if (missingRequired.length > 0) {
      blockers.push(`.vscodeignore missing required exclusions: ${missingRequired.join(", ")}.`);
    }
    if (forbiddenMatches.length > 0) {
      blockers.push(
        `.vscodeignore excludes essential package files: ${forbiddenMatches.join(", ")}.`,
      );
    }

    recordCheck(
      ".vscodeignore",
      blockers.length === ignoreBlockersBefore,
      blockers.length === ignoreBlockersBefore
        ? `${entries.length} exclusion rule(s) verified`
        : "Exclusion rule check failed",
    );
  }

  // 3. LICENSE
  const licensePath = path.join(resolvedDir, "LICENSE");
  const licenseBlockersBefore = blockers.length;
  if (!existsSync(licensePath)) {
    blockers.push("LICENSE file is missing in extension directory.");
    recordCheck("LICENSE", false, "File missing");
  } else {
    const licenseText = readFileSync(licensePath, "utf8").trim();
    if (licenseText.length < 100) {
      blockers.push("LICENSE file is too short to be a valid full license text.");
    }
    if (pkg?.license === "MIT" && !/MIT License/i.test(licenseText)) {
      blockers.push('package.json declares "MIT" but LICENSE does not contain MIT license text.');
    }
    recordCheck(
      "LICENSE",
      blockers.length === licenseBlockersBefore,
      blockers.length === licenseBlockersBefore
        ? `${licenseText.length} chars verified`
        : "License check failed",
    );
  }

  // 4. README.md
  const readmePath = path.join(resolvedDir, "README.md");
  const readmeBlockersBefore = blockers.length;
  if (!existsSync(readmePath)) {
    blockers.push("README.md is missing in extension directory.");
    recordCheck("README.md", false, "File missing");
  } else {
    const readmeText = readFileSync(readmePath, "utf8").trim();
    if (readmeText.length < 50) {
      blockers.push("README.md is too short for Open VSX listing.");
    }
    if (/\bnpm run\b/.test(readmeText)) {
      blockers.push("README.md contains local development command (`npm run`).");
    }
    if (/!\[[^\]]*\]\(http:\/\//.test(readmeText)) {
      warnings.push("README.md references insecure http:// image URLs (prefer https://).");
    }
    if (/!\[[^\]]*\]\(media\//.test(readmeText)) {
      warnings.push("README.md references relative media/ path; verify asset is packaged.");
    }
    recordCheck(
      "README.md",
      blockers.length === readmeBlockersBefore,
      blockers.length === readmeBlockersBefore
        ? `${readmeText.length} chars verified`
        : "README check failed",
    );
  }

  // 5. icon.png
  const iconFilename =
    typeof pkg?.icon === "string" && pkg.icon.trim() ? pkg.icon.trim() : "icon.png";
  const iconPath = path.join(resolvedDir, iconFilename);
  const iconBlockersBefore = blockers.length;
  if (!existsSync(iconPath)) {
    blockers.push(`Icon file "${iconFilename}" is missing.`);
    recordCheck("icon.png", false, "File missing");
  } else {
    const stat = statSync(iconPath);
    const buffer = readFileSync(iconPath);
    const dimensions = parsePngDimensions(buffer);

    if (!dimensions) {
      blockers.push(`Icon file "${iconFilename}" is not a valid PNG image.`);
    } else {
      if (dimensions.width !== dimensions.height) {
        blockers.push(
          `Icon "${iconFilename}" must be square (got ${dimensions.width}x${dimensions.height}).`,
        );
      }
      if (dimensions.width < MIN_ICON_PX || dimensions.height < MIN_ICON_PX) {
        blockers.push(
          `Icon "${iconFilename}" must be at least ${MIN_ICON_PX}x${MIN_ICON_PX}px (got ${dimensions.width}x${dimensions.height}).`,
        );
      }
    }
    if (stat.size > MAX_ICON_BYTES) {
      blockers.push(`Icon "${iconFilename}" exceeds 2 MB size limit (${stat.size} bytes).`);
    }

    recordCheck(
      "icon.png",
      blockers.length === iconBlockersBefore,
      dimensions
        ? `${dimensions.width}x${dimensions.height} PNG (${stat.size} bytes)`
        : "Invalid PNG",
    );
  }

  const ok = blockers.length === 0;
  const status = !ok ? "FAIL" : warnings.length > 0 ? "PASS_WITH_WARNINGS" : "PASS";

  return {
    ok,
    status,
    readOnly: true,
    extensionDir: path.relative(REPO_ROOT, resolvedDir) || ".",
    package: pkg
      ? {
          name: pkg.name ?? null,
          publisher: pkg.publisher ?? null,
          version: pkg.version ?? null,
          license: pkg.license ?? null,
          enginesVscode: pkg.engines?.vscode ?? null,
        }
      : null,
    checks,
    blockers,
    warnings,
  };
};

const parseCliArgs = (argv) => {
  let dir = DEFAULT_EXTENSION_DIR;
  let strict = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dir") {
      const next = argv[++i];
      if (!next) throw new Error("--dir requires a directory path");
      dir = next;
    } else if (arg === "--strict") {
      strict = true;
    }
  }
  return { dir, strict };
};

const isDirectEntry = () => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
  }
};

if (isDirectEntry()) {
  const { dir, strict } = parseCliArgs(process.argv.slice(2));
  const report = validateOvsxPreflight(dir);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok || (strict && report.warnings.length > 0)) {
    process.exit(1);
  }
}
