import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  computeSourceTreeSha256,
  isDirectEntry,
  packageAuditedVsix,
  sha256File,
} from "./build-rc.mjs";

if (isDirectEntry(import.meta.url)) {
  const { HUEFY_CI_OUT: outDir, RUNNER_OS: runnerOs } = process.env;
  if (!outDir || !["Linux", "Windows", "macOS"].includes(runnerOs)) {
    throw new Error("Expected HUEFY_CI_OUT and RUNNER_OS from the CI matrix");
  }

  const vsixPath = path.resolve(outDir, `huefy-${runnerOs}.vsix`);
  const listPath = path.resolve(outDir, `vsce-ls-${runnerOs}.txt`);
  const manifestPath = path.resolve(outDir, `ci-manifest-${runnerOs}.json`);
  await mkdir(outDir, { recursive: true });
  // A failed retry must not leave the previous candidate looking current.
  for (const file of [vsixPath, listPath, manifestPath]) await rm(file, { force: true });

  const { audit } = await packageAuditedVsix({ vsixPath, listPath });
  const manifest = {
    generatedAt: new Date().toISOString(),
    runnerOs,
    ...(await computeSourceTreeSha256()),
    vsceLsAudit: audit,
    vsix: await sha256File(vsixPath),
    cli: await sha256File("dist-cli/huefy.mjs"),
  };
  const json = JSON.stringify(manifest, null, 2);
  await writeFile(manifestPath, json + "\n", "utf8");
  console.log(json);
}
