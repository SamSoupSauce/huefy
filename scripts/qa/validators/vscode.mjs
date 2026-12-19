import { HEX6_RE, HEX6_OR_8_RE, assertExpectedPalette, normalizeHexLower } from "./colors.mjs";

const VSCODE_ANSI_KEYS = [
  "terminal.ansiBlack",
  "terminal.ansiRed",
  "terminal.ansiGreen",
  "terminal.ansiYellow",
  "terminal.ansiBlue",
  "terminal.ansiMagenta",
  "terminal.ansiCyan",
  "terminal.ansiWhite",
  "terminal.ansiBrightBlack",
  "terminal.ansiBrightRed",
  "terminal.ansiBrightGreen",
  "terminal.ansiBrightYellow",
  "terminal.ansiBrightBlue",
  "terminal.ansiBrightMagenta",
  "terminal.ansiBrightCyan",
  "terminal.ansiBrightWhite",
];

export const validateVsCodeThemeJson = (content, expectedTheme = null, expectedPalette = null) => {
  const issues = [];
  let data;
  try {
    data = JSON.parse(content);
  } catch (err) {
    return {
      ok: false,
      target: "vscodejson",
      issues: [
        `vscodejson: JSON.parse failed: ${err instanceof Error ? err.message : String(err)}`,
      ],
      parsed: null,
    };
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return {
      ok: false,
      target: "vscodejson",
      issues: ["vscodejson: root must be object"],
      parsed: null,
    };
  }
  if (typeof data.name !== "string" || data.name.trim().length === 0) {
    issues.push("vscodejson: missing non-empty name");
  }
  if (data.type !== "dark" && data.type !== "light") {
    issues.push(`vscodejson: type must be "dark"|"light", got ${JSON.stringify(data.type)}`);
  }
  if (data.semanticHighlighting !== true) {
    issues.push("vscodejson: semanticHighlighting must be true");
  }
  if (!data.colors || typeof data.colors !== "object") {
    issues.push("vscodejson: missing colors object");
  } else {
    for (const [k, v] of Object.entries(data.colors)) {
      if (typeof v !== "string" || !HEX6_OR_8_RE.test(v)) {
        issues.push(`vscodejson: colors["${k}"] invalid hex ${JSON.stringify(v)}`);
      }
    }
  }

  const requiredColorKeys = [
    "editor.background",
    "editor.foreground",
    "editor.selectionBackground",
    "editor.lineHighlightBackground",
    "foreground",
    "focusBorder",
    "terminal.background",
    "terminal.foreground",
    "terminalCursor.foreground",
    "terminalCursor.background",
    ...VSCODE_ANSI_KEYS,
  ];
  for (const key of requiredColorKeys) {
    if (!data.colors?.[key]) {
      issues.push(`vscodejson: missing colors["${key}"]`);
    }
  }

  if (!Array.isArray(data.tokenColors) || data.tokenColors.length < 10) {
    issues.push(
      `vscodejson: tokenColors expected >= 10 rules, got ${Array.isArray(data.tokenColors) ? data.tokenColors.length : "non-array"}`,
    );
  } else {
    data.tokenColors.forEach((rule, idx) => {
      if (
        !rule ||
        typeof rule !== "object" ||
        !rule.settings?.foreground ||
        !HEX6_RE.test(rule.settings.foreground)
      ) {
        issues.push(`vscodejson: tokenColors[${idx}] missing valid settings.foreground`);
      }
    });
  }

  const semanticKeys = [
    "keyword",
    "string",
    "number",
    "comment",
    "type",
    "function",
    "variable",
    "property",
    "operator",
  ];
  for (const sk of semanticKeys) {
    const fg = data.semanticTokenColors?.[sk]?.foreground;
    if (typeof fg !== "string" || !HEX6_RE.test(fg)) {
      issues.push(
        `vscodejson: semanticTokenColors["${sk}"].foreground invalid (${JSON.stringify(fg)})`,
      );
    }
  }

  const parsed = {
    name: data.name ?? null,
    type: data.type ?? null,
    background: normalizeHexLower(data.colors?.["editor.background"]),
    foreground: normalizeHexLower(data.colors?.["editor.foreground"]),
    cursor: normalizeHexLower(data.colors?.["terminalCursor.foreground"]),
    cursorBackground: normalizeHexLower(data.colors?.["terminalCursor.background"]),
    selectionBackground: normalizeHexLower(data.colors?.["editor.selectionBackground"]),
    activeLine: normalizeHexLower(data.colors?.["editor.lineHighlightBackground"]),
    ansi: VSCODE_ANSI_KEYS.map((k) => normalizeHexLower(data.colors?.[k])),
    tokenColorsCount: Array.isArray(data.tokenColors) ? data.tokenColors.length : 0,
  };

  if (expectedTheme) {
    const check = (label, actual, expected) => {
      const exp = normalizeHexLower(expected);
      if (exp && actual !== exp) {
        issues.push(`vscodejson: ${label} mismatch: actual=${actual} expected=${exp}`);
      }
    };
    check("editor.background", parsed.background, expectedTheme.ui?.background);
    check("editor.foreground", parsed.foreground, expectedTheme.ui?.foreground);
    check("editor.selectionBackground", parsed.selectionBackground, expectedTheme.ui?.selection);
    check("editor.lineHighlightBackground", parsed.activeLine, expectedTheme.ui?.activeLine);
    for (const sk of semanticKeys) {
      const expTok = expectedTheme.tokens?.[sk]?.color;
      if (expTok) {
        check(
          `semanticTokenColors.${sk}`,
          normalizeHexLower(data.semanticTokenColors?.[sk]?.foreground),
          expTok,
        );
      }
    }
  }

  if (
    parsed.cursor &&
    parsed.cursorBackground &&
    parsed.background &&
    parsed.foreground &&
    parsed.background !== parsed.foreground &&
    parsed.cursor === parsed.cursorBackground
  ) {
    issues.push(
      `vscodejson: terminalCursor.foreground (${parsed.cursor}) equals terminalCursor.background (${parsed.cursorBackground})`,
    );
  }
  if (expectedPalette?.background && parsed.cursorBackground !== expectedPalette.background) {
    issues.push(
      `vscodejson: terminalCursor.background mismatch (${parsed.cursorBackground} !== ${expectedPalette.background})`,
    );
  }
  assertExpectedPalette(issues, "vscodejson", parsed, expectedPalette, 0);

  return { ok: issues.length === 0, target: "vscodejson", issues, parsed };
};

export const validateVsCodeSettingsSnippet = (
  content,
  expectedTheme = null,
  expectedPalette = null,
) => {
  const issues = [];
  let data;
  try {
    data = JSON.parse(content);
  } catch (err) {
    return {
      ok: false,
      target: "settings",
      issues: [`settings: JSON.parse failed: ${err instanceof Error ? err.message : String(err)}`],
      parsed: null,
    };
  }

  const wb = data?.["workbench.colorCustomizations"];
  const tm = data?.["editor.tokenColorCustomizations"]?.textMateRules;
  const sem = data?.["editor.semanticTokenColorCustomizations"];
  if (!wb || typeof wb !== "object") issues.push("settings: missing workbench.colorCustomizations");
  if (!Array.isArray(tm) || tm.length < 10)
    issues.push("settings: missing editor.tokenColorCustomizations.textMateRules");
  if (!sem || sem.enabled !== true || !sem.rules) {
    issues.push("settings: missing editor.semanticTokenColorCustomizations");
  }

  for (const key of [
    "editor.background",
    "editor.foreground",
    "terminal.background",
    "terminal.foreground",
    "terminalCursor.foreground",
    "terminalCursor.background",
    ...VSCODE_ANSI_KEYS,
  ]) {
    const val = wb?.[key];
    if (typeof val !== "string" || !HEX6_OR_8_RE.test(val)) {
      issues.push(
        `settings: workbench.colorCustomizations["${key}"] invalid (${JSON.stringify(val)})`,
      );
    }
  }

  const parsed = wb
    ? {
        background: normalizeHexLower(wb["editor.background"]),
        foreground: normalizeHexLower(wb["editor.foreground"]),
        cursor: normalizeHexLower(wb["terminalCursor.foreground"]),
        cursorBackground: normalizeHexLower(wb["terminalCursor.background"]),
        selectionBackground: normalizeHexLower(wb["editor.selectionBackground"]),
        ansi: VSCODE_ANSI_KEYS.map((k) => normalizeHexLower(wb[k])),
      }
    : null;

  if (
    parsed?.cursor &&
    parsed?.cursorBackground &&
    parsed?.background &&
    parsed?.foreground &&
    parsed.background !== parsed.foreground &&
    parsed.cursor === parsed.cursorBackground
  ) {
    issues.push(
      `settings: terminalCursor.foreground (${parsed.cursor}) equals terminalCursor.background (${parsed.cursorBackground})`,
    );
  }
  if (
    expectedPalette?.background &&
    parsed &&
    parsed.cursorBackground !== expectedPalette.background
  ) {
    issues.push(
      `settings: terminalCursor.background mismatch (${parsed.cursorBackground} !== ${expectedPalette.background})`,
    );
  }

  if (expectedTheme && parsed) {
    const expBg = normalizeHexLower(expectedTheme.ui?.background);
    if (expBg && parsed.background !== expBg) {
      issues.push(`settings: editor.background mismatch (${parsed.background} !== ${expBg})`);
    }
  }
  if (expectedPalette && parsed) {
    assertExpectedPalette(issues, "settings", parsed, expectedPalette, 0);
  }

  return { ok: issues.length === 0, target: "settings", issues, parsed };
};
