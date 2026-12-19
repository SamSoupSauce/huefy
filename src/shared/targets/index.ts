import { toFileBaseName } from "@/shared/infra/fileName";
import { buildAlacrittyToml } from "@/shared/infra/terminal/alacritty";
import { buildItermcolors } from "@/shared/infra/terminal/iterm2";
import { buildKittyConf } from "@/shared/infra/terminal/kitty";
import { buildWindowsTerminalJson } from "@/shared/infra/terminal/windowsTerminal";
import type { Theme } from "@/shared/model/models";
import { buildCmuxConfig, getCmuxFilename } from "@/shared/targets/cmux";
import { buildGhosttyConfig, getGhosttyFilename } from "@/shared/targets/ghostty";
import { buildJetBrainsIcls, getJetBrainsFilename } from "@/shared/targets/jetbrainsIcls";

export {
  buildCmuxConfig,
  buildGhosttyConfig,
  buildJetBrainsIcls,
  getCmuxFilename,
  getGhosttyFilename,
  getJetBrainsFilename,
};

export type ExportTargetId =
  "iterm2" | "windowsterminal" | "alacritty" | "kitty" | "ghostty" | "cmux" | "jetbrains";

type ExportTargetCategory = "editor" | "terminal";

type TargetExportFile = {
  filename: string;
  content: string;
  mimeType: string;
  /** Compatibility alias matching TerminalBundleFile. */
  type: string;
};

type ExportTargetDescriptor = {
  id: ExportTargetId;
  label: string;
  category: ExportTargetCategory;
  extension: string;
  mimeType: string;
  build: (theme: Theme) => TargetExportFile;
};

const makeTargetFile = (filename: string, content: string, mimeType: string): TargetExportFile => ({
  filename,
  content,
  mimeType,
  type: mimeType,
});

const TARGET_REGISTRY: readonly ExportTargetDescriptor[] = Object.freeze([
  {
    id: "jetbrains",
    label: "JetBrains .icls",
    category: "editor",
    extension: ".icls",
    mimeType: "application/xml;charset=utf-8",
    build: (theme) =>
      makeTargetFile(
        getJetBrainsFilename(theme),
        buildJetBrainsIcls(theme),
        "application/xml;charset=utf-8",
      ),
  },
  {
    id: "iterm2",
    label: "iTerm2 .itermcolors",
    category: "terminal",
    extension: ".itermcolors",
    mimeType: "application/xml",
    build: (theme) =>
      makeTargetFile(
        `${toFileBaseName(theme.name)}.itermcolors`,
        buildItermcolors(theme),
        "application/xml",
      ),
  },
  {
    id: "windowsterminal",
    label: "Windows Terminal JSON",
    category: "terminal",
    extension: ".json",
    mimeType: "application/json",
    build: (theme) =>
      makeTargetFile(
        `${toFileBaseName(theme.name)}-windows-terminal.json`,
        buildWindowsTerminalJson(theme),
        "application/json",
      ),
  },
  {
    id: "alacritty",
    label: "Alacritty TOML",
    category: "terminal",
    extension: ".toml",
    mimeType: "text/plain;charset=utf-8",
    build: (theme) =>
      makeTargetFile(
        `${toFileBaseName(theme.name)}-alacritty.toml`,
        buildAlacrittyToml(theme),
        "text/plain;charset=utf-8",
      ),
  },
  {
    id: "kitty",
    label: "kitty conf",
    category: "terminal",
    extension: ".conf",
    mimeType: "text/plain;charset=utf-8",
    build: (theme) =>
      makeTargetFile(
        `${toFileBaseName(theme.name)}-kitty.conf`,
        buildKittyConf(theme),
        "text/plain;charset=utf-8",
      ),
  },
  {
    id: "ghostty",
    label: "Ghostty config",
    category: "terminal",
    extension: ".conf",
    mimeType: "text/plain;charset=utf-8",
    build: (theme) =>
      makeTargetFile(
        getGhosttyFilename(theme),
        buildGhosttyConfig(theme),
        "text/plain;charset=utf-8",
      ),
  },
  {
    id: "cmux",
    label: "cmux config",
    category: "terminal",
    extension: ".conf",
    mimeType: "text/plain;charset=utf-8",
    build: (theme) =>
      makeTargetFile(getCmuxFilename(theme), buildCmuxConfig(theme), "text/plain;charset=utf-8"),
  },
]);

const TARGET_MAP = new Map<ExportTargetId, ExportTargetDescriptor>(
  TARGET_REGISTRY.map((descriptor) => [descriptor.id, descriptor]),
);

export const listExportTargets = (
  category?: ExportTargetCategory,
): readonly ExportTargetDescriptor[] =>
  category ? TARGET_REGISTRY.filter((target) => target.category === category) : TARGET_REGISTRY;

const getExportTarget = (id: ExportTargetId): ExportTargetDescriptor => {
  const target = TARGET_MAP.get(id);
  if (!target) {
    throw new Error(`Unsupported export target: ${String(id)}`);
  }
  return target;
};

export const exportThemeTarget = (theme: Theme, id: ExportTargetId): TargetExportFile =>
  getExportTarget(id).build(theme);

export type TerminalBundleArchivePayload = {
  schema: 1;
  themeName: string;
  targets: ExportTargetId[];
  files: Array<{
    target: ExportTargetId;
    filename: string;
    mimeType: string;
    content: string;
  }>;
};

/**
 * Emits a single combined JSON bundle containing all terminal target configs
 * (iTerm2, Windows Terminal, Alacritty, kitty, Ghostty, cmux) so browser
 * exports fire 1 download instead of multiple simultaneous synthetic downloads.
 */
export const buildTerminalBundleArchive = (theme: Theme): TargetExportFile => {
  const terminalTargets = listExportTargets("terminal");
  const files = terminalTargets.map((descriptor) => {
    const built = descriptor.build(theme);
    return {
      target: descriptor.id,
      filename: built.filename,
      mimeType: built.mimeType,
      content: built.content,
    };
  });

  const payload: TerminalBundleArchivePayload = {
    schema: 1,
    themeName: theme.name || "Huefy",
    targets: terminalTargets.map((descriptor) => descriptor.id),
    files,
  };

  return makeTargetFile(
    `${toFileBaseName(theme.name)}-terminal-bundle.json`,
    `${JSON.stringify(payload, null, 2)}\n`,
    "application/json",
  );
};
