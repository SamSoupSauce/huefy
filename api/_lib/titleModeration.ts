import { Profanity } from "@2toad/profanity";
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";

export type TitleModerationErrorCode = "invalid_title" | "title_not_allowed";

export type TitleModerationResult =
  { ok: true; title: string } | { ok: false; code: TitleModerationErrorCode };

export type HandleModerationErrorCode = "invalid_handle" | "handle_not_allowed";

export type HandleModerationResult =
  { ok: true; handle: string } | { ok: false; code: HandleModerationErrorCode };

const MAX_TITLE_UTF8_BYTES = 128;
const MIN_TITLE_LENGTH = 2;
const MAX_TITLE_LENGTH = 32;

const TITLE_ALLOWED_ASCII_RE = /^[A-Za-z0-9 .+-]+$/;
const ASCII_LETTER_RE = /[A-Za-z]/;
const ASCII_ALNUM_RE = /[A-Za-z0-9]/g;
const SIX_REPEATED_RE = /(.)\1{5,}/;

const URL_SCHEME_RE = /\b(?:https?|ftp|javascript|data|mailto|tel)\s*:/i;
const PROTOCOL_SLASH_RE = /:\/\//;
const WWW_PREFIX_RE = /\bwww\./i;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
const ABUSE_TLD_RE =
  /\b[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*\.(?:com|net|org|io|dev|app|tech|ai|co|kr|jp|gg|ly|me|xyz|top|site|shop|club|info|biz|ru|uk|de|fr|cc|tv|to|link|click|vip|online)\b/i;
const KNOWN_SHORTENER_RE = /\b(?:discord\.gg|t\.me|bit\.ly|linktr\.ee)\b/i;
const DOMAIN_PATH_RE = /\b[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*\.[a-z]{2,24}\/\S*/i;

const DEFAULT_ANON_HANDLE = "community";
const MAX_HANDLE_UTF8_BYTES = 64;
const HANDLE_FORMAT_RE = /^[a-z0-9][a-z0-9._-]{0,22}[a-z0-9]$/;

const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  "admin",
  "administrator",
  "root",
  "support",
  "staff",
  "mod",
  "moderator",
  "official",
  "huefy",
  "system",
  "security",
  "help",
  "privacy",
  "community",
  "anonymous",
  "anon",
  "studio",
  "themes",
  "feed",
  "vscode",
  "github",
  "vercel",
  "supabase",
]);

const HANDLE_WWW_RE = /(?:^|[._-])www\./;
const HANDLE_HTTP_RE = /https?/;
const HANDLE_SHORTENER_RE = /(?:^|[._-])(?:bit\.ly|t\.me|discord\.gg|linktr\.ee)(?:$|[._-])/;
const HANDLE_SPAM_TLD_RE =
  /\.(?:com|net|org|xyz|top|shop|club|click|link|vip|online|info|biz)(?:$|[._-])/;

const SPACED_ASCII_ALNUM_RE =
  /(?:^|[^a-z0-9])([a-z0-9](?:[.\-+_*|/\\,\s]+[a-z0-9]){3,})(?=$|[^a-z0-9])/gi;

const builtEnglishDataset = englishDataset.build();
const OBSCENITY_WHITELIST_ADDITIONS = [
  "cockpit",
  "shiitake",
  "cockatoo",
  "shuttlecock",
  "weathercock",
];

const obscenityMatcher = new RegExpMatcher({
  blacklistedTerms: builtEnglishDataset.blacklistedTerms,
  whitelistedTerms: [
    ...(builtEnglishDataset.whitelistedTerms ?? []),
    ...OBSCENITY_WHITELIST_ADDITIONS,
  ],
  ...englishRecommendedTransformers,
});

// Remove benign English words bundled in @2toad/profanity so legitimate theme titles
// and developer handles are never false-positived.
const ENGLISH_PROFANITY_FALSE_POSITIVE_REMOVALS = ["watt", "pawn", "nob", "cox"];

const englishProfanity = new Profanity({
  languages: ["en"],
  wholeWord: true,
});
englishProfanity.removeWords(ENGLISH_PROFANITY_FALSE_POSITIVE_REMOVALS);

const hasForbiddenRawChar = (value: string): boolean => {
  for (const ch of value) {
    const code = ch.codePointAt(0);
    if (code === undefined) continue;
    // C0 / DEL / C1 control characters: U+0000-U+001F, U+007F-U+009F
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
    // Zero-width invisible chars: U+200B-U+200D, U+2060, U+FEFF
    if ((code >= 0x200b && code <= 0x200d) || code === 0x2060 || code === 0xfeff) {
      return true;
    }
    // Bidi overrides & isolates: U+200E, U+200F, U+202A-U+202E, U+2066-U+2069
    if (
      code === 0x200e ||
      code === 0x200f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true;
    }
  }
  return false;
};

const hasBlockedTitleLink = (title: string): boolean => {
  if (URL_SCHEME_RE.test(title) || PROTOCOL_SLASH_RE.test(title) || WWW_PREFIX_RE.test(title)) {
    return true;
  }
  if (IPV4_RE.test(title)) {
    return true;
  }
  if (ABUSE_TLD_RE.test(title) || KNOWN_SHORTENER_RE.test(title) || DOMAIN_PATH_RE.test(title)) {
    return true;
  }
  return false;
};

const hasBlockedHandleLinkOrSpam = (handle: string): boolean => {
  if (
    HANDLE_WWW_RE.test(handle) ||
    HANDLE_HTTP_RE.test(handle) ||
    HANDLE_SHORTENER_RE.test(handle) ||
    HANDLE_SPAM_TLD_RE.test(handle) ||
    IPV4_RE.test(handle)
  ) {
    return true;
  }
  return false;
};

const hasSpacedAsciiProfanity = (value: string): boolean => {
  SPACED_ASCII_ALNUM_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SPACED_ASCII_ALNUM_RE.exec(value)) !== null) {
    const compacted = match[1].replace(/[^a-z0-9]/gi, "");
    if (
      compacted.length >= 4 &&
      ASCII_LETTER_RE.test(compacted) &&
      (obscenityMatcher.hasMatch(compacted) || englishProfanity.exists(compacted))
    ) {
      return true;
    }
  }
  return false;
};

const hasEnglishProfanity = (value: string): boolean => {
  if (obscenityMatcher.hasMatch(value)) return true;
  if (englishProfanity.exists(value)) return true;
  if (hasSpacedAsciiProfanity(value)) return true;
  return false;
};

export const moderateThemeTitle = (raw: unknown): TitleModerationResult => {
  // a. Type & UTF-8 byte length
  if (typeof raw !== "string" || Buffer.byteLength(raw, "utf8") > MAX_TITLE_UTF8_BYTES) {
    return { ok: false, code: "invalid_title" };
  }

  // b. Reject raw control chars, bidi overrides, and zero-width chars BEFORE normalization
  if (hasForbiddenRawChar(raw)) {
    return { ok: false, code: "invalid_title" };
  }

  // c. Normalize NFC, collapse whitespace, trim
  const title = raw.normalize("NFC").replace(/\s+/g, " ").trim();

  // d. Strict English-only ASCII allowlist
  if (!TITLE_ALLOWED_ASCII_RE.test(title)) {
    return { ok: false, code: "invalid_title" };
  }

  // e. Length (2..32), >= 1 ASCII letter, >= 2 ASCII alnum, < 6 consecutive identical chars
  if (title.length < MIN_TITLE_LENGTH || title.length > MAX_TITLE_LENGTH) {
    return { ok: false, code: "invalid_title" };
  }

  if (!ASCII_LETTER_RE.test(title)) {
    return { ok: false, code: "invalid_title" };
  }

  const alphaNumMatches = title.match(ASCII_ALNUM_RE);
  if (!alphaNumMatches || alphaNumMatches.length < 2) {
    return { ok: false, code: "invalid_title" };
  }

  if (SIX_REPEATED_RE.test(title)) {
    return { ok: false, code: "invalid_title" };
  }

  // f. Reject URLs, domains, abuse TLDs, shorteners, and IPv4 literals
  if (hasBlockedTitleLink(title)) {
    return { ok: false, code: "title_not_allowed" };
  }

  // g. English profanity, leetspeak, confusables, and spaced letter-run moderation
  if (hasEnglishProfanity(title)) {
    return { ok: false, code: "title_not_allowed" };
  }

  return { ok: true, title };
};

export const moderateAuthorHandle = (raw: unknown): HandleModerationResult => {
  // a. Blank / omitted handle defaults to shared anonymous "community" handle
  if (raw === undefined || raw === null) {
    return { ok: true, handle: DEFAULT_ANON_HANDLE };
  }

  // b. Type & UTF-8 byte length
  if (typeof raw !== "string" || Buffer.byteLength(raw, "utf8") > MAX_HANDLE_UTF8_BYTES) {
    return { ok: false, code: "invalid_handle" };
  }

  // c. Reject raw control chars, bidi overrides, and zero-width chars BEFORE trimming
  if (hasForbiddenRawChar(raw)) {
    return { ok: false, code: "invalid_handle" };
  }

  // d. Trim, strip one optional leading "@", trim again; empty falls back to "community"
  let normalized = raw.trim();
  if (normalized.startsWith("@")) {
    normalized = normalized.slice(1).trim();
  }
  if (normalized === "") {
    return { ok: true, handle: DEFAULT_ANON_HANDLE };
  }

  // e. Lowercase & strict ASCII handle format (2..24 chars, starts/ends alnum, no "..")
  const handle = normalized.toLowerCase();
  if (!HANDLE_FORMAT_RE.test(handle) || handle.includes("..")) {
    return { ok: false, code: "invalid_handle" };
  }

  // f. Reject reserved system / platform handles
  if (RESERVED_HANDLES.has(handle)) {
    return { ok: false, code: "handle_not_allowed" };
  }

  // g. Reject URL / shortener / spam TLD / IPv4 handle patterns
  if (hasBlockedHandleLinkOrSpam(handle)) {
    return { ok: false, code: "handle_not_allowed" };
  }

  // h. English profanity on both raw handle and separator-split tokens (plus spaced runs)
  const separatorSplit = handle.replace(/[._-]+/g, " ");
  if (
    hasEnglishProfanity(handle) ||
    (separatorSplit !== handle && hasEnglishProfanity(separatorSplit))
  ) {
    return { ok: false, code: "handle_not_allowed" };
  }

  return { ok: true, handle };
};
