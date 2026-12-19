import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { buildAlacrittyToml } from "../../../src/shared/infra/terminal/alacritty";
import { buildItermcolors } from "../../../src/shared/infra/terminal/iterm2";
import { buildKittyConf } from "../../../src/shared/infra/terminal/kitty";
import { buildWindowsTerminalJson } from "../../../src/shared/infra/terminal/windowsTerminal";
import { cloneTheme, defaultTheme } from "../../../src/shared/model/models";

const selectPython = (requiresTomllib = false) => {
  const candidates = ["python3.14", "python3.13", "python3.12", "python3.11", "python3"];
  const probe = requiresTomllib ? "import tomllib, plistlib" : "import plistlib";

  for (const candidate of candidates) {
    const result = spawnSync(candidate, ["-c", probe], {
      encoding: "utf8",
    });

    if (!result.error && result.status === 0) {
      return candidate;
    }
  }

  throw new Error(
    requiresTomllib
      ? "No Python interpreter with tomllib/plistlib support found"
      : "No usable python3 interpreter found",
  );
};

const runPythonParseSmoke = (script: string, input: string, requiresTomllib = false) => {
  const python = selectPython(requiresTomllib);
  const result = spawnSync(python, ["-c", script], {
    encoding: "utf8",
    input,
  });

  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);

  return result.stdout.trim();
};

describe("terminal exporters", () => {
  it("builds complete iTerm2 plist with 16 ANSI colors, selection, bold, and contrasting cursor text", () => {
    const output = buildItermcolors(defaultTheme);
    expect(output).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(output).toContain('<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"');
    expect(output).toContain('<plist version="1.0">');
    expect(output).toContain("Ansi 0 Color");
    expect(output).toContain("Ansi 15 Color");
    expect(output).toContain("Background Color");
    expect(output).toContain("Foreground Color");
    expect(output).toContain("Cursor Color");
    expect(output).toContain("Cursor Text Color");
    expect(output).toContain("Selection Color");
    expect(output).toContain("Selected Text Color");
    expect(output).toContain("Bold Color");
  });

  it("emits iTerm2 plist that parses cleanly with XML + plistlib and separates cursor text from cursor color", () => {
    const output = buildItermcolors(defaultTheme);
    const parsedJson = runPythonParseSmoke(
      [
        "import json, plistlib, sys, xml.etree.ElementTree as ET",
        "raw = sys.stdin.read()",
        "root = ET.fromstring(raw)",
        "assert root.tag == 'plist'",
        "data = plistlib.loads(raw.encode('utf-8'))",
        "print(json.dumps({",
        "  'keys': sorted(data.keys()),",
        "  'bg': data['Background Color'],",
        "  'cursor': data['Cursor Color'],",
        "  'cursorText': data['Cursor Text Color'],",
        "  'selection': data['Selection Color'],",
        "  'selectedText': data['Selected Text Color'],",
        "  'bold': data['Bold Color'],",
        "}))",
      ].join("\n"),
      output,
    );
    const parsed = JSON.parse(parsedJson) as {
      keys: string[];
      bg: Record<string, number | string>;
      cursor: Record<string, number | string>;
      cursorText: Record<string, number | string>;
      selection: Record<string, number | string>;
      selectedText: Record<string, number | string>;
      bold: Record<string, number | string>;
    };

    expect(parsed.keys).toHaveLength(23);
    expect(parsed.bg["Color Space"]).toBe("sRGB");
    expect(parsed.cursorText).toEqual(parsed.bg);
    expect(parsed.cursorText).not.toEqual(parsed.cursor);
    expect(parsed.selection["Color Space"]).toBe("sRGB");
    expect(parsed.selectedText["Color Space"]).toBe("sRGB");
    expect(parsed.bold["Color Space"]).toBe("sRGB");
  });

  it("builds Windows Terminal JSON output with normalized #rrggbb hex values", () => {
    const theme = cloneTheme(defaultTheme);
    theme.ui.selection = "#264f7880";
    const output = buildWindowsTerminalJson(theme);
    const parsed = JSON.parse(output) as Record<string, string>;

    expect(parsed.name).toBe(defaultTheme.name);
    expect(parsed.background).toBe(defaultTheme.ui.background);
    expect(parsed.foreground).toBe(defaultTheme.ui.foreground);
    expect(parsed.cursorColor).toBe(defaultTheme.ui.foreground);
    expect(parsed.selectionBackground).toBe("#264f78");
    expect(parsed.purple).toMatch(/^#[0-9a-f]{6}$/);
    expect(parsed.brightPurple).toMatch(/^#[0-9a-f]{6}$/);
    expect(parsed.red).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("builds Alacritty v0.13+ TOML output with #rrggbb hex strings", () => {
    const output = buildAlacrittyToml(defaultTheme);
    expect(output).toContain("[colors.primary]");
    expect(output).toContain("[colors.cursor]");
    expect(output).toContain("[colors.selection]");
    expect(output).toContain("[colors.normal]");
    expect(output).toContain("[colors.bright]");
    expect(output).toContain(`background = "${defaultTheme.ui.background}"`);
    expect(output).toContain('magenta = "#');
    expect(output).not.toContain('"0x');
  });

  it("emits Alacritty TOML that parses with tomllib", () => {
    const output = buildAlacrittyToml(defaultTheme);
    const background = runPythonParseSmoke(
      [
        "import sys",
        "import tomllib",
        "data = tomllib.loads(sys.stdin.read())",
        "print(data['colors']['primary']['background'])",
      ].join("\n"),
      output,
      true,
    );

    expect(background).toBe(defaultTheme.ui.background);
  });

  it("sanitizes multiline theme names in Alacritty header comments", () => {
    const theme = cloneTheme(defaultTheme);
    theme.name = "Bad\nName";

    const output = buildAlacrittyToml(theme);

    expect(output).toContain("# Bad Name — generated by Huefy");
    expect(output).not.toContain("# Bad\nName");
  });

  it("builds kitty conf output with cursor_text_color, selection, tab colors, and 16 ANSI colors", () => {
    const output = buildKittyConf(defaultTheme);
    expect(output).toContain(`foreground ${defaultTheme.ui.foreground}`);
    expect(output).toContain(`background ${defaultTheme.ui.background}`);
    expect(output).toContain(`cursor ${defaultTheme.ui.foreground}`);
    expect(output).toContain(`cursor_text_color ${defaultTheme.ui.background}`);
    expect(output).toContain(`selection_foreground ${defaultTheme.ui.foreground}`);
    expect(output).toContain(`selection_background ${defaultTheme.ui.selection}`);
    expect(output).toContain("active_tab_foreground");
    expect(output).toContain("active_tab_background");
    expect(output).toContain("inactive_tab_foreground");
    expect(output).toContain("inactive_tab_background");
    expect(output).toContain("color0 ");
    expect(output).toContain("color15 ");
  });

  it("sanitizes multiline theme names in kitty header comments", () => {
    const theme = cloneTheme(defaultTheme);
    theme.name = "Bad\nName";

    const output = buildKittyConf(theme);

    expect(output).toContain("# Bad Name — generated by Huefy");
    expect(output).not.toContain("# Bad\nName");
  });

  it("picks a contrasting Cursor Text Color fallback when foreground equals background", () => {
    const flatDark = cloneTheme(defaultTheme);
    flatDark.ui.background = "#121418";
    flatDark.ui.foreground = "#121418";

    const plistOut = buildItermcolors(flatDark);
    const parsedJson = runPythonParseSmoke(
      [
        "import json, plistlib, sys",
        "data = plistlib.loads(sys.stdin.read().encode('utf-8'))",
        "print(json.dumps({'cursor': data['Cursor Color'], 'cursorText': data['Cursor Text Color']}))",
      ].join("\n"),
      plistOut,
    );
    const parsed = JSON.parse(parsedJson) as {
      cursor: Record<string, number | string>;
      cursorText: Record<string, number | string>;
    };
    expect(parsed.cursorText).not.toEqual(parsed.cursor);
    expect(parsed.cursorText["Red Component"]).toBe(1);
    expect(parsed.cursorText["Green Component"]).toBe(1);
    expect(parsed.cursorText["Blue Component"]).toBe(1);

    expect(buildAlacrittyToml(flatDark)).toContain('text = "#ffffff"');
    expect(buildKittyConf(flatDark)).toContain("cursor_text_color #ffffff");

    const midGray = cloneTheme(defaultTheme);
    midGray.ui.background = "#a9a9a9";
    midGray.ui.foreground = "#a9a9a9";
    const grayPlistJson = runPythonParseSmoke(
      [
        "import json, plistlib, sys",
        "data = plistlib.loads(sys.stdin.read().encode('utf-8'))",
        "print(json.dumps(data['Cursor Text Color']))",
      ].join("\n"),
      buildItermcolors(midGray),
    );
    const grayCursorText = JSON.parse(grayPlistJson) as Record<string, number | string>;
    expect(grayCursorText["Red Component"]).toBe(0);
    expect(grayCursorText["Green Component"]).toBe(0);
    expect(grayCursorText["Blue Component"]).toBe(0);
    expect(buildAlacrittyToml(midGray)).toContain('text = "#000000"');
    expect(buildKittyConf(midGray)).toContain("cursor_text_color #000000");
  });
});
