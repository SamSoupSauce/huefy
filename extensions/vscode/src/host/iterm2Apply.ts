import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as vscode from "vscode";
import { buildItermApplyCommand } from "./iterm2";

const execFileAsync = promisify(execFile);
const APPLY_ITERM_SETTING_KEY = "applyIterm2OnApply";

export const applyIterm2Palette = async (workbench: Record<string, unknown>) => {
  if (process.platform !== "darwin") return;

  const shouldApply = vscode.workspace
    .getConfiguration("huefy")
    .get<boolean>(APPLY_ITERM_SETTING_KEY, false);
  if (!shouldApply) return;

  const command = buildItermApplyCommand(workbench);
  if (!command) return;

  const script = `tell application "iTerm2"
if not (exists current window) then
  create window with default profile
end if
tell current session of current window
  write text "${command.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"
end tell
activate
end tell`;

  await execFileAsync("osascript", ["-e", script]);
};
