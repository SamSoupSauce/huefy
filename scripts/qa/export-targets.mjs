import { normalizeHexLower } from "./validators/colors.mjs";

// Expected file names are checked independently of the production exporters.
export const exportTargets = [
  { targetId: "vscodejson", cliFormat: "vscode", suffix: "-color-theme.json" },
  { targetId: "jetbrains", cliFormat: "jetbrains", suffix: ".icls" },
  { targetId: "iterm2", cliFormat: "iterm2", suffix: ".itermcolors" },
  { targetId: "windowsterminal", cliFormat: "windows", suffix: "-windows-terminal.json" },
  { targetId: "alacritty", cliFormat: "alacritty", suffix: "-alacritty.toml" },
  { targetId: "kitty", cliFormat: "kitty", suffix: "-kitty.conf" },
  { targetId: "ghostty", cliFormat: "ghostty", suffix: "-ghostty.conf" },
  { targetId: "cmux", cliFormat: "cmux", suffix: "-cmux.conf" },
];
export const parityTargets = exportTargets.map(({ targetId }) => targetId);

export const targetIdFromFilename = (filename) =>
  exportTargets.find(({ suffix }) => filename.endsWith(suffix))?.targetId ?? null;

// Use the Studio draft, not the exported snippet, as the reference palette.
export const buildFixtureSurfaceExpectation = (theme) => {
  if (!theme?.ui) return null;
  return {
    background: normalizeHexLower(theme.ui.background),
    foreground: normalizeHexLower(theme.ui.foreground),
    cursor: normalizeHexLower(theme.ui.foreground),
    selectionBackground: normalizeHexLower(theme.ui.selection),
    ansi: null,
  };
};
