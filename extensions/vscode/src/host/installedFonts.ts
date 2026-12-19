import { open, readdir } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

export type InstalledFontEntry = {
  family: string;
  isActive?: boolean;
};

export type InstalledFontsSnapshot = {
  fonts: InstalledFontEntry[];
  activeFontFamily: string;
  rawFontFamily: string;
  hasExplicitSetting: boolean;
};

type ParsedFontFace = {
  family: string;
  isFixedPitch: boolean;
  isPanoseMono: boolean;
};

const FONT_EXTENSIONS = new Set([".ttf", ".otf", ".ttc"]);
const MAX_SCAN_DEPTH = 3;
const MAX_TTC_FACES = 32;
const MAX_NAME_TABLE_BYTES = 131_072;
const CACHE_TTL_MS = 5 * 60_000;

const GENERIC_FAMILIES = new Set([
  "monospace",
  "ui-monospace",
  "sans-serif",
  "serif",
  "system-ui",
  "cursive",
  "fantasy",
  "emoji",
  "math",
  "fangsong",
]);

const KNOWN_CODING_FONT_RE =
  /\b(mono|code|coding|consolas|menlo|monaco|courier|hack|iosevka|fira\s*code|meslo|inconsolata|source\s*code|jetbrains|cascadia|victor|maple|commit|martian|azeret|monaspace|fantasque|pragmata|berkeley|recursive|dank|operator|input|terminus|3270|anonymice|cousine|d2coding|sarasa|fixedsys|sf\s*mono|pt\s*mono|andale)\b/i;

const EXCLUDED_FONT_RE =
  /(lastresort|emoji|symbol|dingbat|webding|wingding|marlett|braille|ornament|private|gb18030|\bbitmap\b|\bpropo\b)/i;

const UNSAFE_FONT_NAME_RE = /[\r\n\t\0;{}<>\\]/;

export const sanitizeFontFamilyName = (raw: string): string | null => {
  const trimmed = raw
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim();
  if (!trimmed || trimmed.length > 120) return null;
  if (UNSAFE_FONT_NAME_RE.test(trimmed)) return null;
  if (trimmed === ".SF NS Mono" || trimmed === "SFNSMono") return "SF Mono";
  if (trimmed.startsWith(".")) return null;
  if (EXCLUDED_FONT_RE.test(trimmed)) return null;
  return trimmed;
};

export const extractPrimaryFontFamily = (rawFontFamily?: string): string => {
  if (!rawFontFamily || typeof rawFontFamily !== "string") return "";
  const parts: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < rawFontFamily.length; i += 1) {
    const ch = rawFontFamily[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ",") {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());

  for (const part of parts) {
    const cleaned = sanitizeFontFamilyName(part);
    if (!cleaned) continue;
    if (GENERIC_FAMILIES.has(cleaned.toLowerCase())) continue;
    return cleaned;
  }
  return "";
};

export const quoteCssFontFamily = (family: string): string => {
  const escaped = family.replace(/['"\\]/g, "");
  return /[\s.,/()]/.test(escaped) ? `'${escaped}'` : escaped;
};

export const formatVsCodeEditorFontFamily = (selectedFamily: string): string | null => {
  const cleaned = sanitizeFontFamilyName(selectedFamily);
  if (!cleaned) return null;

  const fallbacks = ["SF Mono", "Menlo", "Monaco", "Consolas", "monospace"];
  const seen = new Set<string>([cleaned.toLowerCase()]);
  const list = [quoteCssFontFamily(cleaned)];

  for (const fb of fallbacks) {
    const key = fb.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(fb === "monospace" ? fb : quoteCssFontFamily(fb));
  }

  return list.join(", ");
};

const decodeUtf16Be = (buf: Buffer): string => {
  const len = buf.length - (buf.length % 2);
  let out = "";
  for (let i = 0; i < len; i += 2) {
    out += String.fromCharCode(buf.readUInt16BE(i));
  }
  return out;
};

const parseNameTable = (buf: Buffer): string | null => {
  if (buf.length < 6) return null;
  const count = buf.readUInt16BE(2);
  const stringOffset = buf.readUInt16BE(4);
  if (stringOffset >= buf.length) return null;

  let bestScore = -1;
  let bestName: string | null = null;

  const maxRecords = Math.min(count, Math.floor((buf.length - 6) / 12));
  for (let i = 0; i < maxRecords; i += 1) {
    const recOffset = 6 + i * 12;
    const platformId = buf.readUInt16BE(recOffset);
    const languageId = buf.readUInt16BE(recOffset + 4);
    const nameId = buf.readUInt16BE(recOffset + 6);
    const length = buf.readUInt16BE(recOffset + 8);
    const offset = buf.readUInt16BE(recOffset + 10);

    // Name ID 16 = Typographic Family (preferred), Name ID 1 = Family
    if (nameId !== 16 && nameId !== 1) continue;
    if (length === 0) continue;

    const start = stringOffset + offset;
    const end = start + length;
    if (start < 0 || end > buf.length) continue;

    const slice = buf.subarray(start, end);
    let raw: string | null = null;
    if (platformId === 3 || platformId === 0) {
      raw = decodeUtf16Be(slice);
    } else if (platformId === 1) {
      raw = slice.toString("latin1");
    }
    if (!raw) continue;

    const cleaned = sanitizeFontFamilyName(raw);
    if (!cleaned) continue;

    // Score preference: Name ID 16 > 1; Windows English (3/0x0409) > Unicode (0) > Mac English (1/0) > other
    let score = nameId === 16 ? 100 : 50;
    if (platformId === 3 && languageId === 0x0409) score += 30;
    else if (platformId === 0) score += 20;
    else if (platformId === 1 && languageId === 0) score += 15;
    else if (platformId === 3) score += 10;

    if (score > bestScore) {
      bestScore = score;
      bestName = cleaned;
    }
  }

  return bestName;
};

const readSlice = async (
  fh: Awaited<ReturnType<typeof open>>,
  position: number,
  length: number,
): Promise<Buffer> => {
  const buf = Buffer.allocUnsafe(length);
  const { bytesRead } = await fh.read(buf, 0, length, position);
  return buf.subarray(0, bytesRead);
};

const parseSfntFaceAtOffset = async (
  fh: Awaited<ReturnType<typeof open>>,
  faceOffset: number,
): Promise<ParsedFontFace | null> => {
  const head = await readSlice(fh, faceOffset, 12);
  if (head.length < 12) return null;

  const sfntTag = head.readUInt32BE(0);
  const isValidSfnt =
    sfntTag === 0x00010000 ||
    sfntTag === 0x4f54544f || // OTTO
    sfntTag === 0x74727565 || // true
    sfntTag === 0x74797031; // typ1
  if (!isValidSfnt) return null;

  const numTables = head.readUInt16BE(4);
  if (numTables === 0 || numTables > 128) return null;

  const dirBuf = await readSlice(fh, faceOffset + 12, numTables * 16);
  if (dirBuf.length < numTables * 16) return null;

  let nameLoc: { offset: number; length: number } | null = null;
  let postLoc: { offset: number; length: number } | null = null;
  let os2Loc: { offset: number; length: number } | null = null;

  for (let i = 0; i < numTables; i += 1) {
    const base = i * 16;
    const tag = dirBuf.toString("ascii", base, base + 4);
    const offset = dirBuf.readUInt32BE(base + 8);
    const length = dirBuf.readUInt32BE(base + 12);
    if (tag === "name") nameLoc = { offset, length };
    else if (tag === "post") postLoc = { offset, length };
    else if (tag === "OS/2") os2Loc = { offset, length };
  }

  if (!nameLoc || nameLoc.length < 6 || nameLoc.length > MAX_NAME_TABLE_BYTES) {
    return null;
  }

  const nameBuf = await readSlice(fh, nameLoc.offset, nameLoc.length);
  const family = parseNameTable(nameBuf);
  if (!family) return null;

  let isFixedPitch = false;
  if (postLoc && postLoc.length >= 16) {
    const postBuf = await readSlice(fh, postLoc.offset, 16);
    if (postBuf.length >= 16) {
      isFixedPitch = postBuf.readUInt32BE(12) !== 0;
    }
  }

  let isPanoseMono = false;
  if (!isFixedPitch && os2Loc && os2Loc.length >= 42) {
    const os2Buf = await readSlice(fh, os2Loc.offset, 42);
    if (os2Buf.length >= 36) {
      // OS/2 panose starts at offset 32; panose[3] (offset 35) is bProportion (9 = Monospaced)
      isPanoseMono = os2Buf[35] === 9;
    }
  }

  return { family, isFixedPitch, isPanoseMono };
};

export const inspectFontFileFaces = async (filePath: string): Promise<ParsedFontFace[]> => {
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(filePath, "r");
    const magic = await readSlice(fh, 0, 12);
    if (magic.length < 12) return [];

    const tag = magic.toString("ascii", 0, 4);
    if (tag === "ttcf") {
      const numFonts = Math.min(magic.readUInt32BE(8), MAX_TTC_FACES);
      if (numFonts === 0) return [];
      const offsetsBuf = await readSlice(fh, 12, numFonts * 4);
      const faces: ParsedFontFace[] = [];
      for (let i = 0; i < numFonts; i += 1) {
        if (i * 4 + 4 > offsetsBuf.length) break;
        const faceOffset = offsetsBuf.readUInt32BE(i * 4);
        const face = await parseSfntFaceAtOffset(fh, faceOffset);
        if (face) faces.push(face);
      }
      return faces;
    }

    const single = await parseSfntFaceAtOffset(fh, 0);
    return single ? [single] : [];
  } catch {
    return [];
  } finally {
    await fh?.close().catch(() => undefined);
  }
};

export const getDefaultFontDirs = (
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] => {
  if (platform === "darwin") {
    return [
      path.join(homeDir, "Library", "Fonts"),
      "/Library/Fonts",
      "/System/Library/Fonts",
      "/System/Library/Fonts/Supplemental",
    ];
  }
  if (platform === "win32") {
    const dirs: string[] = [];
    const windir = env.WINDIR || "C:\\Windows";
    dirs.push(path.join(windir, "Fonts"));
    if (env.LOCALAPPDATA) {
      dirs.push(path.join(env.LOCALAPPDATA, "Microsoft", "Windows", "Fonts"));
    }
    return dirs;
  }
  return [
    path.join(homeDir, ".local", "share", "fonts"),
    path.join(homeDir, ".fonts"),
    "/usr/local/share/fonts",
    "/usr/share/fonts",
  ];
};

const collectFontFiles = async (dir: string, depth: number, out: string[]): Promise<void> => {
  if (depth > MAX_SCAN_DEPTH) return;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFontFiles(fullPath, depth + 1, out);
      continue;
    }
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (FONT_EXTENSIONS.has(ext)) {
      out.push(fullPath);
    }
  }
};

export const scanInstalledMonospaceFonts = async (
  fontDirs: readonly string[] = getDefaultFontDirs(),
): Promise<string[]> => {
  const files: string[] = [];
  for (const dir of fontDirs) {
    await collectFontFiles(dir, 0, files);
  }

  const byKey = new Map<string, string>();
  const BATCH_SIZE = 24;

  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    const batch = files.slice(i, i + BATCH_SIZE);
    const parsedBatch = await Promise.all(batch.map((file) => inspectFontFileFaces(file)));
    for (const faces of parsedBatch) {
      for (const face of faces) {
        if (!face.isFixedPitch && !face.isPanoseMono && !KNOWN_CODING_FONT_RE.test(face.family)) {
          continue;
        }
        const key = face.family.toLowerCase();
        if (!byKey.has(key)) {
          byKey.set(key, face.family);
        }
      }
    }
  }

  return Array.from(byKey.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
};

let cachedFamilies: { families: string[]; scannedAt: number } | null = null;

export const listCachedInstalledMonospaceFonts = async (options?: {
  forceRefresh?: boolean;
  fontDirs?: readonly string[];
}): Promise<string[]> => {
  const now = Date.now();
  if (
    !options?.forceRefresh &&
    !options?.fontDirs &&
    cachedFamilies &&
    now - cachedFamilies.scannedAt < CACHE_TTL_MS
  ) {
    return cachedFamilies.families;
  }

  const families = await scanInstalledMonospaceFonts(options?.fontDirs);
  if (!options?.fontDirs) {
    cachedFamilies = { families, scannedAt: now };
  }
  return families;
};

export const buildInstalledFontsSnapshot = (
  scannedFamilies: readonly string[],
  rawFontFamily: string,
  hasExplicitSetting: boolean,
): InstalledFontsSnapshot => {
  const activeFontFamily = extractPrimaryFontFamily(rawFontFamily);
  const byKey = new Map<string, InstalledFontEntry>();

  for (const family of scannedFamilies) {
    const cleaned = sanitizeFontFamilyName(family);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!byKey.has(key)) {
      byKey.set(key, {
        family: cleaned,
        ...(activeFontFamily && key === activeFontFamily.toLowerCase() ? { isActive: true } : {}),
      });
    }
  }

  if (activeFontFamily) {
    const activeKey = activeFontFamily.toLowerCase();
    const existing = byKey.get(activeKey);
    if (existing) {
      existing.isActive = true;
    } else {
      byKey.set(activeKey, { family: activeFontFamily, isActive: true });
    }
  }

  const fonts = Array.from(byKey.values()).sort((a, b) => {
    if (a.isActive && !b.isActive) return -1;
    if (!a.isActive && b.isActive) return 1;
    return a.family.localeCompare(b.family, undefined, { sensitivity: "base" });
  });

  return {
    fonts,
    activeFontFamily,
    rawFontFamily,
    hasExplicitSetting,
  };
};
