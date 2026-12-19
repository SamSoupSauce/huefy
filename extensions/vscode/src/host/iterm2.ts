const toHexRgb = (input: unknown): string | null => {
  if (typeof input !== "string") return null;
  const match = input.trim().match(/^#?([0-9a-fA-F]{6})$/);
  return match ? match[1].toLowerCase() : null;
};

const ITERM_COLOR_KEYS = [
  ["bg", "terminal.background"],
  ["fg", "terminal.foreground"],
  ["bold", "terminalCursor.foreground"],
  ["cursor", "terminalCursor.foreground"],
  ["cursorText", "terminal.background"],
  ["selbg", "terminal.selectionBackground"],
  ["black", "terminal.ansiBlack"],
  ["red", "terminal.ansiRed"],
  ["green", "terminal.ansiGreen"],
  ["yellow", "terminal.ansiYellow"],
  ["blue", "terminal.ansiBlue"],
  ["magenta", "terminal.ansiMagenta"],
  ["cyan", "terminal.ansiCyan"],
  ["white", "terminal.ansiWhite"],
  ["br_black", "terminal.ansiBrightBlack"],
  ["br_red", "terminal.ansiBrightRed"],
  ["br_green", "terminal.ansiBrightGreen"],
  ["br_yellow", "terminal.ansiBrightYellow"],
  ["br_blue", "terminal.ansiBrightBlue"],
  ["br_magenta", "terminal.ansiBrightMagenta"],
  ["br_cyan", "terminal.ansiBrightCyan"],
  ["br_white", "terminal.ansiBrightWhite"],
] as const;

export const buildItermApplyCommand = (workbench: Record<string, unknown>) => {
  const parts = ITERM_COLOR_KEYS.map(([itermKey, vscodeKey]) => {
    const hex = toHexRgb(workbench[vscodeKey]);
    if (!hex) return null;
    return `\\033]1337;SetColors=${itermKey}=${hex}\\a`;
  }).filter((part): part is string => Boolean(part));

  if (!parts.length) return null;
  return `printf '${parts.join("")}'`;
};
