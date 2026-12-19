export type ThemeOgRecipe = {
  schema?: number;
  name?: string;
  hue?: number;
  mood?: "safe" | "bold";
  appearance?: "dark" | "light";
  seed?: number;
  overrides?: Record<string, string | undefined>;
};

export type ThemeOgRow = {
  id: string;
  handle: string;
  name?: string | null;
  recipe?: ThemeOgRecipe | null;
  install_count?: number | null;
  like_count?: number | null;
};

export type ThemeOgPalette = Record<
  | "background"
  | "foreground"
  | "selection"
  | "activeLine"
  | "keyword"
  | "function"
  | "string"
  | "number"
  | "comment"
  | "type"
  | "variable"
  | "operator"
  | "property"
  | "error",
  string
>;

export type ThemeOgModel = {
  id: string;
  name: string;
  handle: string;
  title: string;
  description: string;
  url: string;
  redirectUrl?: string;
  imageUrl: string;
  hue: number;
  mood: "safe" | "bold";
  seed: number;
  likes: number;
  installs: number;
  palette: ThemeOgPalette;
};

export type ThemeOgModelOptions = {
  requestUrl: string;
  siteUrl?: string | null;
  functionUrl?: string | null;
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const POSTGRES_UUID_TEXT_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PALETTE_KEYS = [
  "background",
  "activeLine",
  "selection",
  "comment",
  "foreground",
  "keyword",
  "function",
  "string",
  "number",
  "type",
  "variable",
  "operator",
  "property",
  "error",
] as const;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const wrapHue = (hue: number) => ((hue % 360) + 360) % 360;

const normalizeHex = (value: unknown, fallback: string) =>
  typeof value === "string" && HEX_RE.test(value) ? value.toLowerCase() : fallback;

const cleanText = (value: unknown, fallback: string, maxLength = 90) => {
  const raw = typeof value === "string" ? value : fallback;
  const printable = Array.from(raw)
    .map((char) => {
      const code = char.charCodeAt(0);
      return code < 32 || code === 127 ? " " : char;
    })
    .join("");
  const text = printable.replace(/\s+/g, " ").trim();
  return (text || fallback).slice(0, maxLength);
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const hslToHex = (hue: number, saturation: number, lightness: number) => {
  const h = wrapHue(hue) / 360;
  const s = clamp(saturation, 0, 100) / 100;
  const l = clamp(lightness, 0, 100) / 100;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (offset: number) => {
    let t = h + offset;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [channel(1 / 3), channel(0), channel(-1 / 3)]
    .map((v) => Math.round(v * 255).toString(16).padStart(2, "0"))
    .join("")
    .replace(/^/, "#");
};

const splitLines = (value: string, maxChars: number, maxLines: number) => {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
};

const publicUrl = (url: URL) => {
  if (
    url.protocol === "http:" &&
    url.hostname !== "localhost" &&
    url.hostname !== "127.0.0.1"
  ) {
    url.protocol = "https:";
  }
  return url;
};

const appBaseUrl = (url: URL) => {
  const base = new URL(url);
  base.search = "";
  base.hash = "";
  if (!base.pathname.endsWith("/")) {
    const lastSegment = base.pathname.split("/").pop() ?? "";
    base.pathname = /\.[a-z0-9]+$/i.test(lastSegment)
      ? base.pathname.replace(/[^/]*$/, "")
      : `${base.pathname}/`;
  }
  return base;
};

const cleanThemeUrl = (siteUrl: string, id: string) =>
  publicUrl(new URL(`theme/${encodeURIComponent(id)}`, appBaseUrl(new URL(siteUrl))));

export const deriveThemeOgPalette = (recipe: ThemeOgRecipe | null | undefined): ThemeOgPalette => {
  const hue = wrapHue(typeof recipe?.hue === "number" ? recipe.hue : 156);
  const bold = recipe?.mood === "bold";
  const light = recipe?.appearance === "light";
  const sat = bold ? 72 : 54;
  const fallback: ThemeOgPalette = light
    ? {
        background: hslToHex(hue + 232, 42, 97),
        activeLine: hslToHex(hue + 225, 35, 92),
        selection: hslToHex(hue + 12, 42, 82),
        comment: hslToHex(hue + 170, 20, 42),
        foreground: hslToHex(hue + 184, 30, 12),
        keyword: hslToHex(hue, sat, 35),
        function: hslToHex(hue + 210, sat - 8, 36),
        string: hslToHex(hue + 92, sat - 4, 34),
        number: hslToHex(hue + 34, sat, 35),
        type: hslToHex(hue + 292, sat - 3, 36),
        variable: hslToHex(hue + 184, sat - 30, 18),
        operator: hslToHex(hue + 146, sat - 30, 24),
        property: hslToHex(hue + 252, sat - 12, 36),
        error: hslToHex(8 + (hue % 22), 70, 40),
      }
    : {
        background: hslToHex(hue + 232, 42, 8),
        activeLine: hslToHex(hue + 225, 35, 13),
        selection: hslToHex(hue + 12, 44, 23),
        comment: hslToHex(hue + 170, 26, 58),
        foreground: hslToHex(hue + 184, 34, 88),
        keyword: hslToHex(hue, sat, 68),
        function: hslToHex(hue + 210, sat - 8, 72),
        string: hslToHex(hue + 92, sat - 4, 73),
        number: hslToHex(hue + 34, sat, 70),
        type: hslToHex(hue + 292, sat - 3, 70),
        variable: hslToHex(hue + 184, sat - 26, 78),
        operator: hslToHex(hue + 146, sat - 22, 75),
        property: hslToHex(hue + 252, sat - 12, 73),
        error: hslToHex(8 + (hue % 22), 78, 68),
      };

  const overrides = recipe?.overrides ?? {};
  return PALETTE_KEYS.reduce((palette, key) => {
    palette[key] = normalizeHex(overrides[key], fallback[key]);
    return palette;
  }, {} as ThemeOgPalette);
};

export const createThemeOgModel = (
  row: ThemeOgRow,
  options: ThemeOgModelOptions,
): ThemeOgModel => {
  const recipe = row.recipe ?? {};
  const name = cleanText(recipe.name ?? row.name, "Untitled Theme", 72);
  const handle = cleanText(row.handle, "unknown", 48).replace(/^@+/, "");
  const hue = wrapHue(typeof recipe.hue === "number" ? recipe.hue : 156);
  const mood = recipe.mood === "bold" ? "bold" : "safe";
  const seed = typeof recipe.seed === "number" ? recipe.seed >>> 0 : 0;
  const likes = Math.max(0, Math.trunc(row.like_count ?? 0));
  const installs = Math.max(0, Math.trunc(row.install_count ?? 0));
  const requestUrl = publicUrl(new URL(options.requestUrl));
  requestUrl.search = "";
  requestUrl.searchParams.set("id", row.id);

  const siteUrl = options.siteUrl ? cleanThemeUrl(options.siteUrl, row.id) : requestUrl;

  const imageUrl = publicUrl(new URL(options.functionUrl || options.requestUrl));
  imageUrl.search = "";
  imageUrl.searchParams.set("id", row.id);
  imageUrl.searchParams.set("image", "1");

  return {
    id: row.id,
    name,
    handle,
    title: `${name} by @${handle} - Huefy`,
    description: `A deterministic Huefy editor theme: hue ${Math.round(hue)}, ${mood}, ${likes.toLocaleString()} likes, ${installs.toLocaleString()} installs.`,
    url: siteUrl.toString(),
    redirectUrl: options.siteUrl ? siteUrl.toString() : undefined,
    imageUrl: imageUrl.toString(),
    hue,
    mood,
    seed,
    likes,
    installs,
    palette: deriveThemeOgPalette(recipe),
  };
};

export const isPostgresUuidText = (value: string) =>
  POSTGRES_UUID_TEXT_RE.test(value);

export const renderThemeOgSvg = (model: ThemeOgModel) => {
  const p = model.palette;
  const titleLines = splitLines(model.name, 22, 2);
  const stripeWidth = 900 / PALETTE_KEYS.length;
  const code = [
    { text: "export", color: p.keyword, x: 104 },
    { text: "const", color: p.keyword, x: 194 },
    { text: "theme", color: p.function, x: 265 },
    { text: "=", color: p.operator, x: 355 },
    { text: "{", color: p.foreground, x: 390 },
  ];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escapeHtml(model.title)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.background}" />
      <stop offset="56%" stop-color="${p.activeLine}" />
      <stop offset="100%" stop-color="${p.selection}" />
    </linearGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="26" stdDeviation="24" flood-color="#000000" flood-opacity="0.38" />
    </filter>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)" />
  <circle cx="1040" cy="96" r="190" fill="${p.keyword}" opacity="0.16" />
  <circle cx="100" cy="580" r="230" fill="${p.string}" opacity="0.12" />
  <text x="72" y="82" fill="${p.comment}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="25" letter-spacing="3">HUEFY THEME</text>
  ${titleLines
    .map(
      (line, index) =>
        `<text x="72" y="${178 + index * 72}" fill="${p.foreground}" font-family="ui-serif, Georgia, serif" font-size="70" font-weight="700">${escapeHtml(line)}</text>`,
    )
    .join("\n  ")}
  <text x="76" y="332" fill="${p.comment}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="28">by @${escapeHtml(model.handle)} · hue ${Math.round(model.hue)} · ${model.mood} · seed ${model.seed}</text>
  <g filter="url(#shadow)">
    <rect x="72" y="378" width="720" height="174" rx="20" fill="${p.background}" />
    <rect x="72" y="378" width="720" height="40" rx="20" fill="${p.activeLine}" />
    <circle cx="104" cy="398" r="7" fill="${p.error}" />
    <circle cx="128" cy="398" r="7" fill="${p.number}" />
    <circle cx="152" cy="398" r="7" fill="${p.string}" />
    ${code
      .map(
        (part) =>
          `<text x="${part.x}" y="466" fill="${part.color}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="28" font-weight="700">${part.text}</text>`,
      )
      .join("\n    ")}
    <text x="112" y="510" fill="${p.property}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="24">likes</text>
    <text x="194" y="510" fill="${p.operator}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="24">:</text>
    <text x="226" y="510" fill="${p.number}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="24">${model.likes.toLocaleString()}</text>
    <text x="112" y="542" fill="${p.property}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="24">installs</text>
    <text x="226" y="542" fill="${p.operator}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="24">:</text>
    <text x="258" y="542" fill="${p.number}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="24">${model.installs.toLocaleString()}</text>
  </g>
  <g transform="translate(72 578)">
    ${PALETTE_KEYS.map(
      (key, index) =>
        `<rect x="${Math.round(index * stripeWidth)}" y="0" width="${Math.ceil(stripeWidth)}" height="22" fill="${p[key]}" />`,
    ).join("\n    ")}
  </g>
  <text x="838" y="458" fill="${p.foreground}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="38" font-weight="800">Install or remix</text>
  <text x="840" y="506" fill="${p.comment}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="25">Marketplace + VS Code + terminal</text>
</svg>`;
};
