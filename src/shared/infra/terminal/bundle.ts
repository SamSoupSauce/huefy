import type { Theme } from "@/shared/model/models";
import { toFileBaseName } from "@/shared/infra/fileName";
import { buildAlacrittyToml } from "@/shared/infra/terminal/alacritty";
import { buildItermcolors } from "@/shared/infra/terminal/iterm2";
import { buildKittyConf } from "@/shared/infra/terminal/kitty";
import { buildWindowsTerminalJson } from "@/shared/infra/terminal/windowsTerminal";
import { buildCmuxConfig, getCmuxFilename } from "@/shared/targets/cmux";
import { buildGhosttyConfig, getGhosttyFilename } from "@/shared/targets/ghostty";

export type TerminalBundleFile = {
  filename: string;
  content: string;
  type: string;
};

export const buildTerminalBundleFiles = (theme: Theme): TerminalBundleFile[] => {
  const baseName = toFileBaseName(theme.name);

  return [
    {
      filename: `${baseName}.itermcolors`,
      content: buildItermcolors(theme),
      type: "application/xml",
    },
    {
      filename: `${baseName}-windows-terminal.json`,
      content: buildWindowsTerminalJson(theme),
      type: "application/json",
    },
    {
      filename: `${baseName}-alacritty.toml`,
      content: buildAlacrittyToml(theme),
      type: "text/plain;charset=utf-8",
    },
    {
      filename: `${baseName}-kitty.conf`,
      content: buildKittyConf(theme),
      type: "text/plain;charset=utf-8",
    },
    {
      filename: getGhosttyFilename(theme),
      content: buildGhosttyConfig(theme),
      type: "text/plain;charset=utf-8",
    },
    {
      filename: getCmuxFilename(theme),
      content: buildCmuxConfig(theme),
      type: "text/plain;charset=utf-8",
    },
  ];
};
