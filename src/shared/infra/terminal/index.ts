/**
 * Terminal exporter barrel.
 * Re-exports all terminal format builders.
 */
export { buildItermcolors } from "@/shared/infra/terminal/iterm2";
export { buildWindowsTerminalJson } from "@/shared/infra/terminal/windowsTerminal";
export { buildAlacrittyToml } from "@/shared/infra/terminal/alacritty";
export { buildKittyConf } from "@/shared/infra/terminal/kitty";
export { buildTerminalBundleFiles } from "@/shared/infra/terminal/bundle";
