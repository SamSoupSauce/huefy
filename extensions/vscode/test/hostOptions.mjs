import { downloadAndUnzipVSCode } from "@vscode/test-electron";

// These suites only exercise local settings. Never prompt for the user's
// keychain or activate sign-in providers in an unattended test host.
export const testHostArgs = [
  "--disable-extensions",
  "--use-inmemory-secretstorage",
  "--disable-extension",
  "vscode.github",
  "--disable-extension",
  "vscode.github-authentication",
  "--disable-extension",
  "GitHub.copilot-chat",
];

export const resolveTestHost = () =>
  process.env.HUEFY_VSCODE_EXECUTABLE_PATH?.trim() || downloadAndUnzipVSCode();
