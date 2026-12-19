import { tokenKeys, type Theme, type TokenKey } from "@/shared/model/models";
import { buildHuefyMonacoThemeData } from "@/features/editor/monacoThemeData";

export const MONACO_LIVE_PREVIEW_ATTR = "data-huefy-monaco-live-preview";
const MONACO_LIVE_PREVIEW_STYLE_ATTR = "data-huefy-monaco-live-preview-sheet";
const MONACO_LIVE_ROLE_CLASS_PREFIX = "huefy-live-role-";

type LivePreviewRoleKey = "foreground" | TokenKey;

type MonacoLineTokenLike = {
  offset: number;
  type: string;
};

type TokenizedModelSnapshot = {
  text: string;
  lines: ReadonlyArray<ReadonlyArray<MonacoLineTokenLike>>;
};

type RoleTokenRange = {
  lineNumber: number;
  startColumn: number;
  endColumn: number;
  role: LivePreviewRoleKey;
  inlineClassName: string;
};

type MonacoLivePreviewTelemetry = {
  livePreviewActive: boolean;
  defineThemeCallsTotal: number;
  setThemeCallsTotal: number;
  defineThemeCallsDuringDrag: number;
  setThemeCallsDuringDrag: number;
  liveCssVarUpdatesDuringDrag: number;
  liveCssVarUpdatesTotal: number;
  commitsTotal: number;
  remeasureFontsCalls: number;
  mappedMtkClassCount: number;
  recordDefineThemeCall: () => void;
  recordSetThemeCall: () => void;
  resetDragCounters: () => void;
};

type GlobalWithMonacoTelemetry = typeof globalThis & {
  __huefyMonacoTelemetry?: MonacoLivePreviewTelemetry;
};

export type MonacoFontSetLike = {
  ready?: Promise<unknown>;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

type LivePreviewStyleLike = {
  setProperty: (name: string, value: string) => void;
  removeProperty: (name: string) => void;
};

export type LivePreviewStyleElementLike = {
  isConnected?: boolean;
  textContent: string | null;
  setAttribute?: (name: string, value: string) => void;
  remove: () => void;
};

export type LivePreviewSpanLike = {
  classList: Iterable<string>;
};

export type LivePreviewQueryRootLike = {
  querySelectorAll: (selector: string) => Iterable<unknown>;
};

export interface LivePreviewDocumentLike extends LivePreviewQueryRootLike {
  createElement(tagName: "style"): LivePreviewStyleElementLike;
  defaultView?: {
    getComputedStyle(element: Element): { color: string };
  } | null;
}

export interface LivePreviewHostLike {
  style: LivePreviewStyleLike;
  ownerDocument?: LivePreviewDocumentLike | null;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild(node: LivePreviewStyleElementLike): unknown;
}

type LivePreviewHost = HTMLElement | LivePreviewHostLike;

type MonacoLivePreviewControllerOptions = {
  host: LivePreviewHost;
  getEditorDom: () => LivePreviewQueryRootLike | null;
  defineTheme: (theme: Theme) => void;
  setTheme: () => void;
  getComputedColor?: (element: LivePreviewSpanLike) => string;
  getTokenizedLines?: () => TokenizedModelSnapshot | null;
  syncRoleDecorations?: (ranges: readonly RoleTokenRange[]) => void;
  telemetry?: MonacoLivePreviewTelemetry;
};

export type MonacoLivePreviewController = {
  defineInitialTheme: (theme: Theme) => void;
  finalizeInitialTheme: (theme: Theme) => void;
  beginLivePreview: (initialLiveTheme?: Theme | null) => void;
  updateLiveTheme: (theme: Theme) => void;
  commitTheme: (theme: Theme, options?: { force?: boolean; duringDrag?: boolean }) => boolean;
  exitLivePreview: () => void;
  refreshCleanMtkMap: (cleanTheme?: Theme | null) => ReadonlyMap<string, LivePreviewRoleKey>;
  getMappedRoles: () => ReadonlyMap<string, LivePreviewRoleKey>;
  getMappedRoleGroups: () => ReadonlyMap<string, readonly LivePreviewRoleKey[]>;
  getActiveRoleRanges: () => readonly RoleTokenRange[];
  isLivePreviewActive: () => boolean;
  getCommittedSignature: () => string | null;
  recordRemeasureFonts: () => void;
  getTelemetry: () => MonacoLivePreviewTelemetry;
  dispose: () => void;
};

const MTK_BLOCK_PATTERN = /\.(mtk\d+)\s*\{([^}]*)\}/gi;
const FOREGROUND_COLOR_DECL_PATTERN = /(?:^|;)\s*color\s*:\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\))/i;

const normalizeHex = (color: string): string | null => {
  const raw = color.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(raw)) {
    return `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`;
  }
  if (/^[0-9a-f]{6}$/.test(raw)) {
    return raw;
  }
  if (/^[0-9a-f]{8}$/.test(raw)) {
    return raw.slice(0, 6);
  }
  return null;
};

const liveRoleClassName = (role: LivePreviewRoleKey): string =>
  `${MONACO_LIVE_ROLE_CLASS_PREFIX}${role}`;

const colorToRgbKey = (color: string): string | null => {
  const trimmed = color.trim().toLowerCase();
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(trimmed);
  if (rgbMatch) {
    return `rgb(${Number(rgbMatch[1])}, ${Number(rgbMatch[2])}, ${Number(rgbMatch[3])})`;
  }
  const hex = normalizeHex(trimmed);
  if (!hex) return null;
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return `rgb(${red}, ${green}, ${blue})`;
};

const getThemeColorSignature = (theme: Theme): string =>
  [
    theme.ui.background,
    theme.ui.foreground,
    theme.ui.activeLine,
    theme.ui.selection,
    ...tokenKeys.map((key) => theme.tokens[key].color),
  ].join("|");

const resolveMonacoTokenTypeToRole = (tokenType: string): LivePreviewRoleKey | null => {
  const normalized = tokenType.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.startsWith("comment")) return "comment";
  if (normalized.startsWith("string.key")) return "property";
  if (normalized.startsWith("string") || normalized.startsWith("regexp")) return "string";
  if (normalized.startsWith("keyword.operator")) return "operator";
  if (normalized.startsWith("keyword") || normalized.startsWith("tag")) return "keyword";
  if (normalized.startsWith("number") || normalized.startsWith("constant")) return "number";
  if (
    normalized.startsWith("type") ||
    normalized.startsWith("class") ||
    normalized.startsWith("interface") ||
    normalized.startsWith("enum") ||
    normalized.startsWith("namespace")
  ) {
    return "type";
  }
  if (normalized.startsWith("function") || normalized.startsWith("method")) return "function";
  if (
    normalized.startsWith("property") ||
    normalized.startsWith("attribute") ||
    normalized.startsWith("member") ||
    normalized.startsWith("key")
  ) {
    return "property";
  }
  if (normalized.startsWith("operator") || normalized.startsWith("delimiter")) return "operator";
  if (normalized.startsWith("invalid")) return "error";
  if (
    normalized.startsWith("variable") ||
    normalized.startsWith("identifier") ||
    normalized.startsWith("parameter") ||
    normalized.startsWith("support.variable")
  ) {
    return "variable";
  }
  return null;
};

const buildRoleTokenRanges = (
  snapshot: TokenizedModelSnapshot,
  targetRoles?: ReadonlySet<LivePreviewRoleKey>,
): RoleTokenRange[] => {
  const rawLines = snapshot.text.split(/\r?\n/);
  const ranges: RoleTokenRange[] = [];

  for (let lineIndex = 0; lineIndex < snapshot.lines.length; lineIndex += 1) {
    const lineText = rawLines[lineIndex] ?? "";
    const tokens = snapshot.lines[lineIndex] ?? [];
    for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex += 1) {
      const token = tokens[tokenIndex];
      const startOffset = token.offset;
      const endOffset =
        tokenIndex + 1 < tokens.length ? tokens[tokenIndex + 1].offset : lineText.length;
      if (endOffset <= startOffset) continue;
      const role = resolveMonacoTokenTypeToRole(token.type);
      if (!role) continue;
      if (targetRoles && !targetRoles.has(role)) continue;
      ranges.push({
        lineNumber: lineIndex + 1,
        startColumn: startOffset + 1,
        endColumn: endOffset + 1,
        role,
        inlineClassName: liveRoleClassName(role),
      });
    }
  }

  return ranges;
};

const buildRoleRgbGroups = (theme: Theme): Map<string, LivePreviewRoleKey[]> => {
  const groups = new Map<string, LivePreviewRoleKey[]>();
  const append = (rgb: string | null, role: LivePreviewRoleKey) => {
    if (!rgb) return;
    const existing = groups.get(rgb);
    if (existing) {
      if (!existing.includes(role)) {
        existing.push(role);
      }
      return;
    }
    groups.set(rgb, [role]);
  };

  for (const key of tokenKeys) {
    append(colorToRgbKey(theme.tokens[key].color), key);
  }
  append(colorToRgbKey(theme.ui.foreground), "foreground");
  return groups;
};

const captureCleanMtkRoleGroups = ({
  host,
  editorDom,
  cleanTheme,
  getComputedColor,
}: {
  host: LivePreviewHost;
  editorDom: LivePreviewQueryRootLike | null;
  cleanTheme: Theme;
  getComputedColor?: (element: LivePreviewSpanLike) => string;
}): Map<string, LivePreviewRoleKey[]> => {
  // Never sample computed colors while live !important overrides are active.
  if (host.getAttribute(MONACO_LIVE_PREVIEW_ATTR) === "true") {
    return new Map();
  }

  const roleGroupsByRgb = buildRoleRgbGroups(cleanTheme);
  const fgRgb = colorToRgbKey(cleanTheme.ui.foreground);
  const mtkToRgb = new Map<string, string>();

  const recordMtk = (mtkClass: string, rawColor: string) => {
    if (mtkToRgb.has(mtkClass)) return;
    const rgb = colorToRgbKey(rawColor);
    if (!rgb) return;
    mtkToRgb.set(mtkClass, rgb);
  };

  // Source 1: Monaco generated .monaco-colors stylesheet (complete colorMap right after setTheme).
  const doc = host.ownerDocument;
  if (doc) {
    for (const node of doc.querySelectorAll("style.monaco-colors")) {
      const styleNode = node as { textContent?: string | null };
      const cssText = styleNode.textContent ?? "";
      MTK_BLOCK_PATTERN.lastIndex = 0;
      let match = MTK_BLOCK_PATTERN.exec(cssText);
      while (match) {
        const mtkClass = match[1];
        const body = match[2];
        const colorMatch = FOREGROUND_COLOR_DECL_PATTERN.exec(body);
        if (colorMatch) {
          recordMtk(mtkClass, colorMatch[1]);
        }
        match = MTK_BLOCK_PATTERN.exec(cssText);
      }
    }
  }

  // Source 2: Rendered Monaco token spans (covers custom/mocked DOMs and newly tokenized lines).
  const resolveColor =
    getComputedColor ??
    ((element: LivePreviewSpanLike) =>
      doc?.defaultView?.getComputedStyle(element as Element).color ?? "");

  if (editorDom) {
    for (const node of editorDom.querySelectorAll(".view-line span[class*='mtk']")) {
      const span = node as LivePreviewSpanLike;
      const computedColor = resolveColor(span);
      if (!computedColor) continue;
      for (const cls of span.classList) {
        if (/^mtk\d+$/.test(cls)) {
          recordMtk(cls, computedColor);
        }
      }
    }
  }

  const mtkToRoles = new Map<string, LivePreviewRoleKey[]>();
  const mtkClassesByRgb = new Map<string, string[]>();

  mtkToRgb.forEach((rgb, mtkClass) => {
    if (mtkClass === "mtk1" && fgRgb && rgb === fgRgb) {
      const rolesForFg = roleGroupsByRgb.get(rgb) ?? ["foreground"];
      if (rolesForFg.length <= 1) {
        mtkToRoles.set(mtkClass, ["foreground"]);
        return;
      }
      // Foreground collides with one or more syntax token roles on the same RGB:
      // keep "foreground" first for primary mtk1 fallback while recording every
      // colliding token role so per-role decorations isolate token spans from mtk1.
      const ordered: LivePreviewRoleKey[] = [
        "foreground",
        ...rolesForFg.filter((role) => role !== "foreground"),
      ];
      mtkToRoles.set(mtkClass, ordered);
      return;
    }
    const list = mtkClassesByRgb.get(rgb);
    if (list) {
      list.push(mtkClass);
    } else {
      mtkClassesByRgb.set(rgb, [mtkClass]);
    }
  });

  mtkClassesByRgb.forEach((mtkClasses, rgb) => {
    const roles = roleGroupsByRgb.get(rgb);
    if (!roles || roles.length === 0) return;

    if (roles.length === 1) {
      for (const mtkClass of mtkClasses) {
        mtkToRoles.set(mtkClass, [roles[0]]);
      }
      return;
    }

    // Multiple roles shared this initial RGB:
    // - If Monaco emitted distinct mtk classes for each role, pair them 1-to-1 in order.
    // - If Monaco merged them onto a single mtk class, keep all roles recorded so live drag
    //   binds distinct token ranges via per-role inline decoration classes instead of
    //   recoloring the shared .mtk* class.
    if (mtkClasses.length >= roles.length) {
      mtkClasses.forEach((mtkClass, idx) => {
        mtkToRoles.set(mtkClass, [roles[idx] ?? roles[0]]);
      });
    } else {
      for (const mtkClass of mtkClasses) {
        mtkToRoles.set(mtkClass, [...roles]);
      }
    }
  });

  return mtkToRoles;
};

export const captureCleanMtkRoleMap = ({
  host,
  editorDom,
  cleanTheme,
  getComputedColor,
}: {
  host: LivePreviewHost;
  editorDom: LivePreviewQueryRootLike | null;
  cleanTheme: Theme;
  getComputedColor?: (element: LivePreviewSpanLike) => string;
}): Map<string, LivePreviewRoleKey> => {
  const flat = new Map<string, LivePreviewRoleKey>();
  captureCleanMtkRoleGroups({ host, editorDom, cleanTheme, getComputedColor }).forEach(
    (roles, mtkClass) => {
      if (roles.length > 0) {
        flat.set(mtkClass, roles[0]);
      }
    },
  );
  return flat;
};

const buildLivePreviewCssRules = (
  mtkToRoles:
    ReadonlyMap<string, LivePreviewRoleKey> | ReadonlyMap<string, readonly LivePreviewRoleKey[]>,
  decoratedRoles: ReadonlySet<LivePreviewRoleKey> = new Set(),
): string => {
  const surfaceRules = [
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor,`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor-background,`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .margin,`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .inputarea.ime-input {`,
    `  background-color: var(--huefy-live-bg) !important;`,
    `  color: var(--huefy-live-fg) !important;`,
    `}`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .current-line,`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .view-overlays .current-line {`,
    `  background-color: var(--huefy-live-line) !important;`,
    `}`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .selected-text {`,
    `  background-color: var(--huefy-live-sel) !important;`,
    `}`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .line-numbers {`,
    `  color: var(--huefy-live-gutter-fg) !important;`,
    `}`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .line-numbers.active-line-number {`,
    `  color: var(--huefy-live-gutter-active) !important;`,
    `}`,
    `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .cursor {`,
    `  background-color: var(--huefy-live-cursor) !important;`,
    `  border-color: var(--huefy-live-cursor) !important;`,
    `}`,
  ].join("\n");

  const tokenRules: string[] = [];
  const roleClassSet = new Set<LivePreviewRoleKey>(decoratedRoles);

  mtkToRoles.forEach((entry, mtkClass) => {
    if (Array.isArray(entry)) {
      if (entry.length === 1) {
        tokenRules.push(
          `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .${mtkClass} { color: var(--huefy-live-tok-${entry[0]}) !important; }`,
        );
      } else if (entry.length > 1) {
        // Shared RGB across multiple roles:
        // - For mtk1 colliding with foreground + syntax tokens, keep a lower-specificity .mtk1
        //   rule for untokenized plain foreground spans while higher-specificity
        //   `.view-line .huefy-live-role-<token>` rules isolate every colliding syntax role.
        // - For other shared .mtk* classes, never blanket-override .mtk*; bind per-role classes only.
        if (mtkClass === "mtk1" && entry.includes("foreground")) {
          tokenRules.push(
            `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .mtk1 { color: var(--huefy-live-tok-foreground) !important; }`,
          );
        }
        for (const role of entry) {
          if (role !== "foreground") {
            roleClassSet.add(role);
          }
        }
      }
      return;
    }
    tokenRules.push(
      `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .${mtkClass} { color: var(--huefy-live-tok-${entry}) !important; }`,
    );
  });

  roleClassSet.forEach((role) => {
    tokenRules.push(
      `[${MONACO_LIVE_PREVIEW_ATTR}="true"] .monaco-editor .view-line .${liveRoleClassName(role)} { color: var(--huefy-live-tok-${role}) !important; }`,
    );
  });

  return tokenRules.length > 0 ? `${surfaceRules}\n${tokenRules.join("\n")}` : surfaceRules;
};

const buildLivePreviewCssVars = (theme: Theme): Record<string, string> => {
  const { colors } = buildHuefyMonacoThemeData(theme);
  const vars: Record<string, string> = {
    "--huefy-live-bg": colors["editor.background"] ?? theme.ui.background,
    "--huefy-live-fg": colors["editor.foreground"] ?? theme.ui.foreground,
    "--huefy-live-line": colors["editor.lineHighlightBackground"] ?? theme.ui.activeLine,
    "--huefy-live-sel": colors["editor.selectionBackground"] ?? theme.ui.selection,
    "--huefy-live-gutter-fg": colors["editorLineNumber.foreground"] ?? theme.tokens.comment.color,
    "--huefy-live-gutter-active":
      colors["editorLineNumber.activeForeground"] ?? theme.ui.foreground,
    "--huefy-live-cursor": colors["editorCursor.foreground"] ?? theme.ui.foreground,
    "--huefy-live-tok-foreground": colors["editor.foreground"] ?? theme.ui.foreground,
  };
  for (const key of tokenKeys) {
    vars[`--huefy-live-tok-${key}`] = theme.tokens[key].color;
  }
  return vars;
};

export const createMonacoTelemetry = (): MonacoLivePreviewTelemetry => {
  const telemetry: MonacoLivePreviewTelemetry = {
    livePreviewActive: false,
    defineThemeCallsTotal: 0,
    setThemeCallsTotal: 0,
    defineThemeCallsDuringDrag: 0,
    setThemeCallsDuringDrag: 0,
    liveCssVarUpdatesDuringDrag: 0,
    liveCssVarUpdatesTotal: 0,
    commitsTotal: 0,
    remeasureFontsCalls: 0,
    mappedMtkClassCount: 0,
    recordDefineThemeCall() {
      telemetry.defineThemeCallsTotal += 1;
      if (telemetry.livePreviewActive) {
        telemetry.defineThemeCallsDuringDrag += 1;
      }
    },
    recordSetThemeCall() {
      telemetry.setThemeCallsTotal += 1;
      if (telemetry.livePreviewActive) {
        telemetry.setThemeCallsDuringDrag += 1;
      }
    },
    resetDragCounters() {
      telemetry.defineThemeCallsDuringDrag = 0;
      telemetry.setThemeCallsDuringDrag = 0;
      telemetry.liveCssVarUpdatesDuringDrag = 0;
    },
  };
  return telemetry;
};

export const getOrCreateMonacoTelemetry = (
  targetGlobal: typeof globalThis = globalThis,
): MonacoLivePreviewTelemetry => {
  const scoped = targetGlobal as GlobalWithMonacoTelemetry;
  if (!scoped.__huefyMonacoTelemetry) {
    scoped.__huefyMonacoTelemetry = createMonacoTelemetry();
  }
  return scoped.__huefyMonacoTelemetry;
};

export const attachMonacoFontRemeasure = (
  fontSet: MonacoFontSetLike | null | undefined,
  onRemeasure: () => void,
): (() => void) => {
  if (!fontSet) {
    return () => {};
  }

  let disposed = false;
  const runRemeasure = () => {
    if (disposed) return;
    onRemeasure();
  };

  if (fontSet.ready) {
    void fontSet.ready.then(runRemeasure).catch(() => {});
  }
  fontSet.addEventListener?.("loadingdone", runRemeasure);

  return () => {
    disposed = true;
    fontSet.removeEventListener?.("loadingdone", runRemeasure);
  };
};

export const createMonacoLivePreviewController = ({
  host,
  getEditorDom,
  defineTheme,
  setTheme,
  getComputedColor,
  getTokenizedLines,
  syncRoleDecorations,
  telemetry = getOrCreateMonacoTelemetry(),
}: MonacoLivePreviewControllerOptions): MonacoLivePreviewController => {
  let styleElement: LivePreviewStyleElementLike | null = null;
  let lastStyleText = "";
  let mtkToRoleGroups = new Map<string, LivePreviewRoleKey[]>();
  let mtkToRole = new Map<string, LivePreviewRoleKey>();
  let activeRoleRanges: RoleTokenRange[] = [];
  let lastRoleRangesSignature = "";
  let decoratedRoles = new Set<LivePreviewRoleKey>();
  let committedTheme: Theme | null = null;
  let committedSignature: string | null = null;
  let liveActive = false;
  const appliedCssVars = new Map<string, string>();

  const runDefineTheme = (theme: Theme) => {
    defineTheme(theme);
    telemetry.recordDefineThemeCall();
  };

  const runSetTheme = () => {
    setTheme();
    telemetry.recordSetThemeCall();
  };

  const ensureStyleSheet = (): LivePreviewStyleElementLike | null => {
    if (styleElement && styleElement.isConnected !== false) {
      return styleElement;
    }
    if ("nodeType" in host) {
      const domDoc = host.ownerDocument;
      if (!domDoc) return null;
      const style = domDoc.createElement("style");
      style.setAttribute(MONACO_LIVE_PREVIEW_STYLE_ATTR, "true");
      host.appendChild(style);
      styleElement = style;
      lastStyleText = "";
      return style;
    }
    const mockDoc = host.ownerDocument;
    if (!mockDoc) return null;
    const style = mockDoc.createElement("style");
    style.setAttribute?.(MONACO_LIVE_PREVIEW_STYLE_ATTR, "true");
    host.appendChild(style);
    styleElement = style;
    lastStyleText = "";
    return style;
  };

  const syncStaticRuleSheet = () => {
    const style = ensureStyleSheet();
    if (!style) return;
    const nextCss = buildLivePreviewCssRules(mtkToRoleGroups, decoratedRoles);
    if (nextCss === lastStyleText) return;
    style.textContent = nextCss;
    lastStyleText = nextCss;
  };

  const writeCssVars = (theme: Theme) => {
    const nextVars = buildLivePreviewCssVars(theme);
    for (const [name, value] of Object.entries(nextVars)) {
      if (appliedCssVars.get(name) === value) continue;
      host.style.setProperty(name, value);
      appliedCssVars.set(name, value);
    }
  };

  const clearCssVars = () => {
    for (const name of appliedCssVars.keys()) {
      host.style.removeProperty(name);
    }
    appliedCssVars.clear();
  };

  const roleRangesSignature = (ranges: readonly RoleTokenRange[]): string =>
    ranges.map((r) => `${r.lineNumber}:${r.startColumn}-${r.endColumn}:${r.role}`).join(";");

  const syncAmbiguousRoleDecorations = () => {
    const ambiguousRoles = new Set<LivePreviewRoleKey>();
    mtkToRoleGroups.forEach((roles) => {
      if (roles.length > 1) {
        for (const role of roles) {
          if (role !== "foreground") {
            ambiguousRoles.add(role);
          }
        }
      }
    });

    decoratedRoles = ambiguousRoles;
    const tokenized = ambiguousRoles.size > 0 ? (getTokenizedLines?.() ?? null) : null;
    const nextRanges =
      ambiguousRoles.size > 0 && tokenized ? buildRoleTokenRanges(tokenized, ambiguousRoles) : [];
    const nextSig = roleRangesSignature(nextRanges);
    activeRoleRanges = nextRanges;
    if (nextSig === lastRoleRangesSignature) return;
    lastRoleRangesSignature = nextSig;
    syncRoleDecorations?.(activeRoleRanges);
  };

  const refreshCleanMtkMap = (
    cleanTheme: Theme | null = committedTheme,
  ): ReadonlyMap<string, LivePreviewRoleKey> => {
    if (!cleanTheme || host.getAttribute(MONACO_LIVE_PREVIEW_ATTR) === "true") {
      return mtkToRole;
    }
    mtkToRoleGroups = captureCleanMtkRoleGroups({
      host,
      editorDom: getEditorDom(),
      cleanTheme,
      getComputedColor,
    });
    mtkToRole = new Map<string, LivePreviewRoleKey>();
    mtkToRoleGroups.forEach((roles, mtkClass) => {
      if (roles.length > 0) {
        mtkToRole.set(mtkClass, roles[0]);
      }
    });
    syncAmbiguousRoleDecorations();
    telemetry.mappedMtkClassCount = mtkToRole.size;
    syncStaticRuleSheet();
    return mtkToRole;
  };

  const defineInitialTheme = (theme: Theme) => {
    runDefineTheme(theme);
  };

  const finalizeInitialTheme = (theme: Theme) => {
    runSetTheme();
    committedTheme = theme;
    committedSignature = getThemeColorSignature(theme);
    refreshCleanMtkMap(theme);
  };

  const beginLivePreview = (initialLiveTheme: Theme | null = committedTheme) => {
    if (liveActive) return;
    telemetry.resetDragCounters();
    // Capture any newly tokenized .mtk* spans while live override attribute is still OFF.
    refreshCleanMtkMap(committedTheme);
    if (initialLiveTheme) {
      writeCssVars(initialLiveTheme);
    }
    liveActive = true;
    telemetry.livePreviewActive = true;
    host.setAttribute(MONACO_LIVE_PREVIEW_ATTR, "true");
  };

  const updateLiveTheme = (theme: Theme) => {
    if (!liveActive) {
      beginLivePreview(theme);
    } else {
      writeCssVars(theme);
    }
    telemetry.liveCssVarUpdatesDuringDrag += 1;
    telemetry.liveCssVarUpdatesTotal += 1;
  };

  const exitLivePreview = () => {
    liveActive = false;
    telemetry.livePreviewActive = false;
    if (host.hasAttribute(MONACO_LIVE_PREVIEW_ATTR)) {
      host.removeAttribute(MONACO_LIVE_PREVIEW_ATTR);
    }
  };

  const commitTheme = (
    theme: Theme,
    options?: { force?: boolean; duringDrag?: boolean },
  ): boolean => {
    const nextSignature = getThemeColorSignature(theme);
    const shouldCommit = options?.force === true || committedSignature !== nextSignature;
    const preserveDragState = options?.duringDrag === true;

    if (!preserveDragState) {
      liveActive = false;
      telemetry.livePreviewActive = false;
    }

    if (shouldCommit) {
      runDefineTheme(theme);
      runSetTheme();
      committedTheme = theme;
      committedSignature = nextSignature;
      telemetry.commitsTotal += 1;
    }

    // Drop live override after setTheme updates .monaco-colors for a seamless handoff.
    if (!preserveDragState && host.hasAttribute(MONACO_LIVE_PREVIEW_ATTR)) {
      host.removeAttribute(MONACO_LIVE_PREVIEW_ATTR);
    }

    if (!preserveDragState && (shouldCommit || mtkToRole.size === 0)) {
      refreshCleanMtkMap(committedTheme);
    }

    return shouldCommit;
  };

  const recordRemeasureFonts = () => {
    telemetry.remeasureFontsCalls += 1;
  };

  const dispose = () => {
    exitLivePreview();
    clearCssVars();
    if (activeRoleRanges.length > 0 || lastRoleRangesSignature !== "") {
      activeRoleRanges = [];
      lastRoleRangesSignature = "";
      syncRoleDecorations?.([]);
    }
    decoratedRoles.clear();
    styleElement?.remove();
    styleElement = null;
    lastStyleText = "";
    mtkToRoleGroups.clear();
    mtkToRole.clear();
    telemetry.mappedMtkClassCount = 0;
  };

  return {
    defineInitialTheme,
    finalizeInitialTheme,
    beginLivePreview,
    updateLiveTheme,
    commitTheme,
    exitLivePreview,
    refreshCleanMtkMap,
    getMappedRoles: () => mtkToRole,
    getMappedRoleGroups: () => mtkToRoleGroups,
    getActiveRoleRanges: () => activeRoleRanges,
    isLivePreviewActive: () => liveActive,
    getCommittedSignature: () => committedSignature,
    recordRemeasureFonts,
    getTelemetry: () => telemetry,
    dispose,
  };
};
