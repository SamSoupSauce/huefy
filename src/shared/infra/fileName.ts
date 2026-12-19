const WINDOWS_RESERVED_BASENAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_BASE_NAME_LENGTH = 64;

const fnv1aHex8 = (input: string): string => {
  let hash = 0x811c9dc5;
  const bytes = new TextEncoder().encode(input);
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
};

const hasNonAsciiAlnum = (value: string): boolean =>
  Array.from(value).some((ch) => (ch.codePointAt(0) ?? 0) > 0x7f) && /[\p{L}\p{N}]/u.test(value);

export const toFileBaseName = (themeName: string): string => {
  const canonical = themeName.normalize("NFKC").trim();
  const asciiSlug = canonical
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");

  let candidate: string;
  if (hasNonAsciiAlnum(canonical)) {
    const hash = fnv1aHex8(canonical.toLocaleLowerCase("en-US"));
    const prefix = asciiSlug || "huefy-theme";
    const maxPrefixLen = Math.max(1, MAX_BASE_NAME_LENGTH - hash.length - 1);
    candidate = `${prefix.slice(0, maxPrefixLen).replace(/[-_]+$/g, "") || "huefy-theme"}-${hash}`;
  } else {
    candidate =
      (asciiSlug || "huefy-theme").slice(0, MAX_BASE_NAME_LENGTH).replace(/[-_]+$/g, "") ||
      "huefy-theme";
  }

  const stem = candidate.split(".")[0] ?? candidate;
  if (WINDOWS_RESERVED_BASENAME_RE.test(stem)) {
    candidate = `theme-${candidate}`;
  }

  return candidate;
};
