import { runTests } from "@vscode/test-electron";
import { fileURLToPath } from "node:url";
import { resolveTestHost, testHostArgs } from "./hostOptions.mjs";

await runTests({
  vscodeExecutablePath: await resolveTestHost(),
  extensionDevelopmentPath: fileURLToPath(new URL("..", import.meta.url)),
  extensionTestsPath: fileURLToPath(new URL("../out/test/runner.js", import.meta.url)),
  launchArgs: testHostArgs,
});
