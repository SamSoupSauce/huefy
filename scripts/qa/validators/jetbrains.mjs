import { RAW_HEX6_RE, normalizeHexLower } from "./colors.mjs";
import { runPythonJson } from "./python.mjs";

export const validateJetBrainsIcls = (content, expectedTheme = null) => {
  const issues = [];
  if (typeof content !== "string" || content.trim().length === 0) {
    return { ok: false, target: "jetbrains", issues: ["jetbrains: empty content"], parsed: null };
  }

  const pyRes = runPythonJson(
    [
      "import json, sys, xml.etree.ElementTree as ET",
      "root = ET.fromstring(sys.stdin.read())",
      "colors = {}",
      "colors_el = root.find('colors')",
      "if colors_el is not None:",
      "    for opt in colors_el.findall('option'):",
      "        colors[opt.attrib.get('name', '')] = opt.attrib.get('value', '')",
      "attrs = {}",
      "attrs_el = root.find('attributes')",
      "if attrs_el is not None:",
      "    for opt in attrs_el.findall('option'):",
      "        name = opt.attrib.get('name', '')",
      "        val_el = opt.find('value')",
      "        entry = {}",
      "        if val_el is not None:",
      "            for sub in val_el.findall('option'):",
      "                entry[sub.attrib.get('name', '')] = sub.attrib.get('value', '')",
      "        attrs[name] = entry",
      "print(json.dumps({'tag': root.tag, 'attrib': root.attrib, 'colors': colors, 'attributes': attrs}))",
    ].join("\n"),
    content,
  );

  if (!pyRes.ok || !pyRes.data) {
    issues.push(`jetbrains: XML parse failed: ${pyRes.error}`);
    return { ok: false, target: "jetbrains", issues, parsed: null };
  }

  const { tag, attrib, colors, attributes } = pyRes.data;
  if (tag !== "scheme") {
    issues.push(`jetbrains: root XML tag must be <scheme>, got <${tag}>`);
  }
  if (!attrib?.name || !attrib.name.trim()) {
    issues.push("jetbrains: <scheme> missing non-empty name attribute");
  }
  if (attrib?.version !== "142") {
    issues.push(
      `jetbrains: <scheme> version expected "142", got ${JSON.stringify(attrib?.version)}`,
    );
  }
  if (attrib?.parent_scheme !== "Darcula" && attrib?.parent_scheme !== "Default") {
    issues.push(
      `jetbrains: <scheme> parent_scheme expected Darcula|Default, got ${JSON.stringify(attrib?.parent_scheme)}`,
    );
  }

  const requiredColors = [
    "CARET_COLOR",
    "CARET_ROW_COLOR",
    "CONSOLE_BACKGROUND_KEY",
    "GUTTER_BACKGROUND",
    "LINE_NUMBERS_COLOR",
    "SELECTION_BACKGROUND",
    "SELECTION_FOREGROUND",
  ];
  for (const key of requiredColors) {
    const val = colors?.[key];
    if (typeof val !== "string" || !RAW_HEX6_RE.test(val)) {
      issues.push(
        `jetbrains: <colors> option "${key}" must be 6-char hex without '#', got ${JSON.stringify(val)}`,
      );
    }
  }
  for (const [key, val] of Object.entries(colors ?? {})) {
    if (!RAW_HEX6_RE.test(String(val))) {
      issues.push(`jetbrains: <colors> option "${key}" has invalid value ${JSON.stringify(val)}`);
    }
  }

  const requiredAttrs = [
    "TEXT",
    "DEFAULT_KEYWORD",
    "DEFAULT_STRING",
    "DEFAULT_NUMBER",
    "DEFAULT_LINE_COMMENT",
    "DEFAULT_BLOCK_COMMENT",
    "DEFAULT_CLASS_NAME",
    "DEFAULT_FUNCTION_DECLARATION",
    "DEFAULT_LOCAL_VARIABLE",
    "DEFAULT_OPERATION_SIGN",
    "DEFAULT_INSTANCE_FIELD",
    "ERRORS_ATTRIBUTES",
  ];
  const colorSubKeys = new Set(["FOREGROUND", "BACKGROUND", "EFFECT_COLOR", "ERROR_STRIPE_COLOR"]);
  for (const attrName of requiredAttrs) {
    const entry = attributes?.[attrName];
    if (!entry || typeof entry !== "object") {
      issues.push(`jetbrains: missing <attributes> option "${attrName}"`);
      continue;
    }
    if (attrName === "TEXT") {
      if (!RAW_HEX6_RE.test(String(entry.FOREGROUND ?? ""))) {
        issues.push(`jetbrains: TEXT.FOREGROUND invalid: ${JSON.stringify(entry.FOREGROUND)}`);
      }
      if (!RAW_HEX6_RE.test(String(entry.BACKGROUND ?? ""))) {
        issues.push(`jetbrains: TEXT.BACKGROUND invalid: ${JSON.stringify(entry.BACKGROUND)}`);
      }
    } else if (!RAW_HEX6_RE.test(String(entry.FOREGROUND ?? ""))) {
      issues.push(`jetbrains: ${attrName}.FOREGROUND invalid: ${JSON.stringify(entry.FOREGROUND)}`);
    }
  }
  for (const [attrName, entry] of Object.entries(attributes ?? {})) {
    for (const [subKey, subVal] of Object.entries(entry ?? {})) {
      if (colorSubKeys.has(subKey) && !RAW_HEX6_RE.test(String(subVal))) {
        issues.push(
          `jetbrains: ${attrName}.${subKey} must be 6-char hex without '#', got ${JSON.stringify(subVal)}`,
        );
      }
    }
  }

  const parsed = {
    name: attrib?.name ?? null,
    parentScheme: attrib?.parent_scheme ?? null,
    background: normalizeHexLower(attributes?.TEXT?.BACKGROUND),
    foreground: normalizeHexLower(attributes?.TEXT?.FOREGROUND),
    selectionBackground: normalizeHexLower(colors?.SELECTION_BACKGROUND),
    activeLine: normalizeHexLower(colors?.CARET_ROW_COLOR),
    tokens: {
      keyword: normalizeHexLower(attributes?.DEFAULT_KEYWORD?.FOREGROUND),
      string: normalizeHexLower(attributes?.DEFAULT_STRING?.FOREGROUND),
      number: normalizeHexLower(attributes?.DEFAULT_NUMBER?.FOREGROUND),
      comment: normalizeHexLower(attributes?.DEFAULT_LINE_COMMENT?.FOREGROUND),
      type: normalizeHexLower(attributes?.DEFAULT_CLASS_NAME?.FOREGROUND),
      function: normalizeHexLower(attributes?.DEFAULT_FUNCTION_DECLARATION?.FOREGROUND),
      variable: normalizeHexLower(attributes?.DEFAULT_LOCAL_VARIABLE?.FOREGROUND),
      operator: normalizeHexLower(attributes?.DEFAULT_OPERATION_SIGN?.FOREGROUND),
      property: normalizeHexLower(attributes?.DEFAULT_INSTANCE_FIELD?.FOREGROUND),
      error: normalizeHexLower(attributes?.ERRORS_ATTRIBUTES?.FOREGROUND),
    },
  };

  if (expectedTheme) {
    const checkHex = (label, actual, expected) => {
      const exp = normalizeHexLower(expected);
      if (exp && actual !== exp) {
        issues.push(`jetbrains: ${label} mismatch: actual=${actual} expected=${exp}`);
      }
    };
    checkHex("TEXT.BACKGROUND", parsed.background, expectedTheme.ui?.background);
    checkHex("TEXT.FOREGROUND", parsed.foreground, expectedTheme.ui?.foreground);
    checkHex("SELECTION_BACKGROUND", parsed.selectionBackground, expectedTheme.ui?.selection);
    checkHex("CARET_ROW_COLOR", parsed.activeLine, expectedTheme.ui?.activeLine);
    if (expectedTheme.tokens) {
      for (const [tokKey, actual] of Object.entries(parsed.tokens)) {
        const expectedColor = expectedTheme.tokens?.[tokKey]?.color;
        if (expectedColor) {
          checkHex(`token.${tokKey}`, actual, expectedColor);
        }
      }
    }
  }

  return { ok: issues.length === 0, target: "jetbrains", issues, parsed };
};
