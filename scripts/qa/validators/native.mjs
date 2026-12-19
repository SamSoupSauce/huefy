import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const resolveValidatorBinary = (candidates) => {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (path.isAbsolute(candidate)) {
      if (fs.existsSync(candidate)) return candidate;
      continue;
    }
    const probe = spawnSync(process.platform === "win32" ? "where" : "which", [candidate], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    if (!probe.error && probe.status === 0) {
      const firstLine = probe.stdout.split(/\r?\n/).find((line) => line.trim().length > 0);
      if (firstLine && fs.existsSync(firstLine.trim())) return firstLine.trim();
    }
  }
  return null;
};

export const runNativeHostValidators = (
  sampleFiles,
  {
    platform = process.platform,
    requireNative = platform === "darwin",
    ghosttyBin = resolveValidatorBinary([
      process.env.HUEFY_GHOSTTY_BIN,
      "/Applications/Ghostty.app/Contents/MacOS/ghostty",
      "ghostty",
    ]),
    plutilBin = resolveValidatorBinary([process.env.HUEFY_PLUTIL_BIN, "/usr/bin/plutil"]),
    xmllintBin = resolveValidatorBinary([
      process.env.HUEFY_XMLLINT_BIN,
      "/usr/bin/xmllint",
      "xmllint",
    ]),
  } = {},
) => {
  const results = [];

  const runCmd = (tool, target, bin, args, file, required) => {
    try {
      const stdout = execFileSync(bin, args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      results.push({
        tool,
        target,
        file: path.basename(file),
        status: "pass",
        ok: true,
        required,
        exitCode: 0,
        stdout: stdout.trim(),
        stderr: "",
      });
    } catch (err) {
      results.push({
        tool,
        target,
        file: path.basename(file),
        status: "fail",
        ok: false,
        required,
        exitCode: typeof err?.status === "number" ? err.status : 1,
        stdout: String(err?.stdout ?? "").trim(),
        stderr: String(err?.stderr ?? err?.message ?? "").trim(),
      });
    }
  };

  const recordMissing = (tool, target, file, required, reason) => {
    results.push({
      tool,
      target,
      file: path.basename(file),
      status: required ? "missing-required" : "unavailable-on-platform",
      ok: required ? false : null,
      required,
      exitCode: null,
      stdout: "",
      stderr: reason,
    });
  };

  for (const { target, filePath } of sampleFiles) {
    if (!fs.existsSync(filePath)) continue;
    if (target === "ghostty" || target === "cmux") {
      const required = Boolean(requireNative);
      if (ghosttyBin) {
        runCmd(
          "ghostty +validate-config",
          target,
          ghosttyBin,
          ["+validate-config", `--config-file=${filePath}`],
          filePath,
          required,
        );
      } else {
        recordMissing(
          "ghostty +validate-config",
          target,
          filePath,
          required,
          platform === "darwin"
            ? "Ghostty binary not installed at /Applications/Ghostty.app/Contents/MacOS/ghostty or PATH"
            : `Ghostty native validator unavailable on ${platform}`,
        );
      }
    }
    if (target === "iterm2") {
      const required = Boolean(requireNative);
      if (plutilBin) {
        runCmd("plutil -lint", target, plutilBin, ["-lint", filePath], filePath, required);
      } else {
        recordMissing(
          "plutil -lint",
          target,
          filePath,
          required,
          platform === "darwin"
            ? "plutil binary not found at /usr/bin/plutil"
            : `macOS plutil validator unavailable on ${platform}`,
        );
      }
    }
    if (target === "jetbrains") {
      const required = Boolean(requireNative);
      if (xmllintBin) {
        runCmd("xmllint --noout", target, xmllintBin, ["--noout", filePath], filePath, required);
      } else {
        recordMissing(
          "xmllint --noout",
          target,
          filePath,
          required,
          `xmllint binary not found on ${platform}`,
        );
      }
    }
  }

  return results;
};

export const summarizeNativeValidators = (
  results,
  { platform = process.platform, requireNative = platform === "darwin" } = {},
) => {
  const passedCount = results.filter((r) => r.status === "pass").length;
  const failedCount = results.filter((r) => r.status === "fail").length;
  const missingRequiredCount = results.filter((r) => r.status === "missing-required").length;
  const unavailableCount = results.filter((r) => r.status === "unavailable-on-platform").length;
  const executedCount = passedCount + failedCount;

  let status = "none";
  if (failedCount > 0) status = "failed";
  else if (missingRequiredCount > 0) status = "missing-required";
  else if (executedCount > 0 && unavailableCount === 0) status = "verified";
  else if (executedCount > 0 && unavailableCount > 0) status = "partial-non-macos";
  else if (unavailableCount > 0) status = "unavailable-on-platform";

  return {
    platform,
    requireNative: Boolean(requireNative),
    totalChecks: results.length,
    executedCount,
    passedCount,
    failedCount,
    missingRequiredCount,
    unavailableCount,
    status,
    ok: failedCount === 0 && missingRequiredCount === 0,
  };
};
