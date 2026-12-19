import { deflateSync } from "node:zlib";
import type { ThemePalette } from "./themeLookup.js";

export const OG_PNG_WIDTH = 1200;
export const OG_PNG_HEIGHT = 630;

type Rgb = readonly [r: number, g: number, b: number];

type PaletteRole = keyof ThemePalette;

type TokenBar = readonly [role: PaletteRole, width: number];

type CodeLineSpec = {
  indent: number;
  tokens: readonly TokenBar[];
};

const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (chunks: readonly Uint8Array[]): number => {
  let c = 0xffffffff;
  for (const data of chunks) {
    for (let i = 0; i < data.length; i += 1) {
      c = CRC32_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
};

const writeUint32BE = (target: Uint8Array, offset: number, value: number): void => {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
};

const makePngChunk = (type: string, data: Uint8Array): Uint8Array => {
  const typeBytes = Uint8Array.from([
    type.charCodeAt(0),
    type.charCodeAt(1),
    type.charCodeAt(2),
    type.charCodeAt(3),
  ]);
  const chunk = new Uint8Array(12 + data.length);
  writeUint32BE(chunk, 0, data.length);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  writeUint32BE(chunk, 8 + data.length, crc32([typeBytes, data]));
  return chunk;
};

const encodeRgbPng = (rgb: Uint8Array, width: number, height: number): Buffer => {
  const stride = width * 3;
  const scanlines = new Uint8Array(height * (1 + stride));

  // PNG Sub filter (type 1) exploits flat horizontal runs for fast, compact IDAT compression.
  for (let y = 0; y < height; y += 1) {
    const srcRow = y * stride;
    const dstRow = y * (1 + stride);
    scanlines[dstRow] = 1;
    scanlines[dstRow + 1] = rgb[srcRow];
    scanlines[dstRow + 2] = rgb[srcRow + 1];
    scanlines[dstRow + 3] = rgb[srcRow + 2];
    for (let i = 3; i < stride; i += 1) {
      scanlines[dstRow + 1 + i] = (rgb[srcRow + i] - rgb[srcRow + i - 3]) & 0xff;
    }
  }

  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, width);
  writeUint32BE(ihdr, 4, height);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // Truecolor RGB
  ihdr[10] = 0; // Deflate compression
  ihdr[11] = 0; // Adaptive filtering
  ihdr[12] = 0; // Non-interlaced

  const srgb = Uint8Array.from([0]); // Perceptual rendering intent
  const compressed = deflateSync(scanlines, { level: 3 });

  const ihdrChunk = makePngChunk("IHDR", ihdr);
  const srgbChunk = makePngChunk("sRGB", srgb);
  const idatChunk = makePngChunk("IDAT", compressed);
  const iendChunk = makePngChunk("IEND", new Uint8Array(0));

  return Buffer.concat([PNG_SIGNATURE, ihdrChunk, srgbChunk, idatChunk, iendChunk]);
};

const parseHexRgb = (hex: string, fallback: Rgb): Rgb => {
  if (typeof hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return fallback;
  }
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
};

const clampByte = (value: number): number => {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return (value + 0.5) | 0;
};

const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => {
  const inv = 1 - t;
  return [
    clampByte(a[0] * inv + b[0] * t),
    clampByte(a[1] * inv + b[1] * t),
    clampByte(a[2] * inv + b[2] * t),
  ];
};

const relativeBrightness = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const roundedRectSdf = (
  px: number,
  py: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): number => {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const qx = Math.abs(px - cx) - (w * 0.5 - r);
  const qy = Math.abs(py - cy) - (h * 0.5 - r);
  const outX = qx > 0 ? qx : 0;
  const outY = qy > 0 ? qy : 0;
  const outside = Math.hypot(outX, outY);
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
};

const blendPixel = (rgb: Uint8Array, x: number, y: number, color: Rgb, alpha: number): void => {
  if (alpha <= 0 || x < 0 || x >= OG_PNG_WIDTH || y < 0 || y >= OG_PNG_HEIGHT) return;
  const idx = (y * OG_PNG_WIDTH + x) * 3;
  if (alpha >= 1) {
    rgb[idx] = color[0];
    rgb[idx + 1] = color[1];
    rgb[idx + 2] = color[2];
    return;
  }
  const inv = 1 - alpha;
  rgb[idx] = clampByte(rgb[idx] * inv + color[0] * alpha);
  rgb[idx + 1] = clampByte(rgb[idx + 1] * inv + color[1] * alpha);
  rgb[idx + 2] = clampByte(rgb[idx + 2] * inv + color[2] * alpha);
};

const fillRect = (
  rgb: Uint8Array,
  x0: number,
  y0: number,
  w: number,
  h: number,
  color: Rgb,
  alpha = 1,
): void => {
  const minX = Math.max(0, Math.floor(x0));
  const minY = Math.max(0, Math.floor(y0));
  const maxX = Math.min(OG_PNG_WIDTH, Math.ceil(x0 + w));
  const maxY = Math.min(OG_PNG_HEIGHT, Math.ceil(y0 + h));

  if (alpha >= 1) {
    const [r, g, b] = color;
    for (let y = minY; y < maxY; y += 1) {
      let idx = (y * OG_PNG_WIDTH + minX) * 3;
      for (let x = minX; x < maxX; x += 1) {
        rgb[idx] = r;
        rgb[idx + 1] = g;
        rgb[idx + 2] = b;
        idx += 3;
      }
    }
    return;
  }

  for (let y = minY; y < maxY; y += 1) {
    for (let x = minX; x < maxX; x += 1) {
      blendPixel(rgb, x, y, color, alpha);
    }
  }
};

const fillRoundedRect = (
  rgb: Uint8Array,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  color: Rgb,
  alpha = 1,
): void => {
  const r = Math.min(radius, w * 0.5, h * 0.5);
  const minX = Math.max(0, Math.floor(x - 1));
  const minY = Math.max(0, Math.floor(y - 1));
  const maxX = Math.min(OG_PNG_WIDTH - 1, Math.ceil(x + w + 1));
  const maxY = Math.min(OG_PNG_HEIGHT - 1, Math.ceil(y + h + 1));

  // Fast-path interior horizontal span avoids SDF calls on 95% of pixels.
  const innerMinX = Math.ceil(x + r);
  const innerMaxX = Math.floor(x + w - r);
  const innerMinY = Math.ceil(y + r);
  const innerMaxY = Math.floor(y + h - r);

  for (let py = minY; py <= maxY; py += 1) {
    const inInnerY = py >= innerMinY && py < innerMaxY;
    for (let px = minX; px <= maxX; px += 1) {
      if (inInnerY && px >= innerMinX && px < innerMaxX) {
        blendPixel(rgb, px, py, color, alpha);
        continue;
      }
      const dist = roundedRectSdf(px + 0.5, py + 0.5, x, y, w, h, r);
      if (dist >= 0.75) continue;
      const cov = dist <= -0.75 ? 1 : (0.75 - dist) / 1.5;
      blendPixel(rgb, px, py, color, cov * alpha);
    }
  }
};

const fillCircle = (
  rgb: Uint8Array,
  cx: number,
  cy: number,
  radius: number,
  color: Rgb,
  alpha = 1,
): void => {
  const minX = Math.max(0, Math.floor(cx - radius - 1));
  const minY = Math.max(0, Math.floor(cy - radius - 1));
  const maxX = Math.min(OG_PNG_WIDTH - 1, Math.ceil(cx + radius + 1));
  const maxY = Math.min(OG_PNG_HEIGHT - 1, Math.ceil(cy + radius + 1));

  for (let py = minY; py <= maxY; py += 1) {
    const dy = py + 0.5 - cy;
    for (let px = minX; px <= maxX; px += 1) {
      const dx = px + 0.5 - cx;
      const dist = Math.hypot(dx, dy) - radius;
      if (dist >= 0.75) continue;
      const cov = dist <= -0.75 ? 1 : (0.75 - dist) / 1.5;
      blendPixel(rgb, px, py, color, cov * alpha);
    }
  }
};

const CODE_LINES: readonly CodeLineSpec[] = [
  { indent: 0, tokens: [["comment", 286]] },
  {
    indent: 0,
    tokens: [
      ["keyword", 66],
      ["foreground", 16],
      ["type", 124],
      ["foreground", 16],
      ["keyword", 48],
      ["string", 174],
    ],
  },
  {
    indent: 0,
    tokens: [
      ["keyword", 66],
      ["keyword", 82],
      ["function", 136],
      ["operator", 16],
      ["variable", 72],
      ["operator", 16],
      ["type", 118],
      ["operator", 16],
    ],
  },
  {
    indent: 1,
    tokens: [
      ["keyword", 54],
      ["variable", 84],
      ["operator", 20],
      ["function", 108],
      ["operator", 16],
      ["number", 54],
      ["number", 52],
      ["property", 94],
      ["operator", 16],
    ],
  },
  {
    indent: 1,
    tokens: [
      ["keyword", 64],
      ["foreground", 16],
      ["property", 88],
      ["operator", 16],
      ["string", 184],
      ["property", 84],
      ["operator", 16],
      ["number", 48],
      ["foreground", 16],
    ],
  },
  {
    indent: 2,
    tokens: [
      ["property", 92],
      ["operator", 16],
      ["variable", 78],
      ["operator", 24],
      ["string", 148],
    ],
  },
  {
    indent: 2,
    tokens: [
      ["property", 76],
      ["operator", 16],
      ["function", 112],
      ["operator", 16],
      ["variable", 82],
      ["operator", 14],
      ["number", 46],
      ["operator", 16],
    ],
  },
  { indent: 1, tokens: [["comment", 236]] },
  {
    indent: 1,
    tokens: [
      ["keyword", 28],
      ["operator", 16],
      ["variable", 64],
      ["operator", 16],
      ["keyword", 58],
      ["error", 140],
      ["operator", 16],
      ["string", 118],
      ["operator", 16],
    ],
  },
  {
    indent: 0,
    tokens: [
      ["foreground", 18],
      ["comment", 118],
    ],
  },
];

const SIGNATURE_SWATCH_ROLES: readonly PaletteRole[] = [
  "keyword",
  "function",
  "string",
  "number",
  "error",
];

const SPECTRUM_ROLES: readonly PaletteRole[] = [
  "keyword",
  "function",
  "type",
  "string",
  "number",
  "property",
  "variable",
  "operator",
  "comment",
  "error",
];

const parsePaletteRgb = (palette: ThemePalette): Record<PaletteRole, Rgb> => ({
  background: parseHexRgb(palette.background, [18, 20, 24]),
  foreground: parseHexRgb(palette.foreground, [221, 225, 231]),
  selection: parseHexRgb(palette.selection, [38, 42, 49]),
  activeLine: parseHexRgb(palette.activeLine, [24, 27, 32]),
  keyword: parseHexRgb(palette.keyword, [129, 193, 230]),
  function: parseHexRgb(palette.function, [160, 194, 240]),
  string: parseHexRgb(palette.string, [168, 210, 180]),
  number: parseHexRgb(palette.number, [230, 196, 132]),
  comment: parseHexRgb(palette.comment, [132, 142, 156]),
  type: parseHexRgb(palette.type, [186, 162, 230]),
  variable: parseHexRgb(palette.variable, [215, 222, 232]),
  operator: parseHexRgb(palette.operator, [168, 178, 192]),
  property: parseHexRgb(palette.property, [156, 206, 232]),
  error: parseHexRgb(palette.error, [236, 122, 122]),
});

export const renderThemeOgPng = (palette: ThemePalette): Buffer => {
  const c = parsePaletteRgb(palette);
  const isDark = relativeBrightness(c.background) < 128;

  const rgb = new Uint8Array(OG_PNG_WIDTH * OG_PNG_HEIGHT * 3);

  // 1. Full-bleed outer studio canvas with subtle ambient hue glows.
  const canvasBase = isDark
    ? mixRgb(c.background, [4, 5, 8], 0.34)
    : mixRgb(mixRgb(c.background, c.selection, 0.28), [15, 23, 42], 0.045);

  const CARD_X = 80;
  const CARD_Y = 70;
  const CARD_W = 1040;
  const CARD_H = 490;
  const CARD_R = 22;

  const glow1X = 1060;
  const glow1Y = 64;
  const glow1InvR2 = 1 / (470 * 470);
  const glow1Strength = isDark ? 0.16 : 0.12;

  const glow2X = 140;
  const glow2Y = 566;
  const glow2InvR2 = 1 / (490 * 490);
  const glow2Strength = isDark ? 0.13 : 0.095;

  const glow3X = 620;
  const glow3Y = 620;
  const glow3InvR2 = 1 / (380 * 380);
  const glow3Strength = isDark ? 0.065 : 0.05;

  const skipMinX = CARD_X + CARD_R + 2;
  const skipMaxX = CARD_X + CARD_W - CARD_R - 2;
  const skipMinY = CARD_Y + CARD_R + 2;
  const skipMaxY = CARD_Y + CARD_H - CARD_R - 2;

  for (let y = 0; y < OG_PNG_HEIGHT; y += 1) {
    const inSkipY = y >= skipMinY && y < skipMaxY;
    const dy1 = y - glow1Y;
    const dy2 = y - glow2Y;
    const dy3 = y - glow3Y;
    const dy1Sq = dy1 * dy1;
    const dy2Sq = dy2 * dy2;
    const dy3Sq = dy3 * dy3;

    for (let x = 0; x < OG_PNG_WIDTH; x += 1) {
      if (inSkipY && x >= skipMinX && x < skipMaxX) continue;
      let r = canvasBase[0];
      let g = canvasBase[1];
      let b = canvasBase[2];

      const d1 = ((x - glow1X) * (x - glow1X) + dy1Sq) * glow1InvR2;
      if (d1 < 1) {
        const w = (1 - d1) * (1 - d1) * glow1Strength;
        r += (c.keyword[0] - r) * w;
        g += (c.keyword[1] - g) * w;
        b += (c.keyword[2] - b) * w;
      }

      const d2 = ((x - glow2X) * (x - glow2X) + dy2Sq) * glow2InvR2;
      if (d2 < 1) {
        const w = (1 - d2) * (1 - d2) * glow2Strength;
        r += (c.string[0] - r) * w;
        g += (c.string[1] - g) * w;
        b += (c.string[2] - b) * w;
      }

      const d3 = ((x - glow3X) * (x - glow3X) + dy3Sq) * glow3InvR2;
      if (d3 < 1) {
        const w = (1 - d3) * (1 - d3) * glow3Strength;
        r += (c.function[0] - r) * w;
        g += (c.function[1] - g) * w;
        b += (c.function[2] - b) * w;
      }

      const idx = (y * OG_PNG_WIDTH + x) * 3;
      rgb[idx] = clampByte(r);
      rgb[idx + 1] = clampByte(g);
      rgb[idx + 2] = clampByte(b);
    }
  }

  // 2. Soft analytical drop shadow behind the centered editor card.
  const shadowColor: Rgb = isDark ? [0, 0, 0] : [14, 20, 32];
  const shadowMaxAlpha = isDark ? 0.44 : 0.14;
  const shadowOffsetY = 14;
  const shadowInvTwoSigma2 = 1 / (2 * 16 * 16);

  for (let y = CARD_Y - 12; y <= CARD_Y + CARD_H + 46; y += 1) {
    if (y < 0 || y >= OG_PNG_HEIGHT) continue;
    const inSkipY = y >= skipMinY && y < skipMaxY;
    for (let x = CARD_X - 34; x <= CARD_X + CARD_W + 34; x += 1) {
      if (x < 0 || x >= OG_PNG_WIDTH) continue;
      if (inSkipY && x >= skipMinX && x < skipMaxX) continue;
      const dist = roundedRectSdf(
        x + 0.5,
        y + 0.5,
        CARD_X,
        CARD_Y + shadowOffsetY,
        CARD_W,
        CARD_H,
        CARD_R,
      );
      if (dist <= 0) {
        blendPixel(rgb, x, y, shadowColor, shadowMaxAlpha);
      } else if (dist < 44) {
        const alpha = shadowMaxAlpha * Math.exp(-dist * dist * shadowInvTwoSigma2);
        blendPixel(rgb, x, y, shadowColor, alpha);
      }
    }
  }

  // 3. Centered rounded editor card base in exact palette.background.
  fillRoundedRect(rgb, CARD_X, CARD_Y, CARD_W, CARD_H, CARD_R, c.background, 1);

  // 4. Top macOS / VS Code window header bar clipped to card top corners.
  const HEADER_H = 66;
  const HEADER_BOTTOM = CARD_Y + HEADER_H;
  const headerBg = mixRgb(c.background, c.activeLine, 0.68);
  const dividerColor = mixRgb(c.background, c.foreground, isDark ? 0.1 : 0.12);

  for (let y = CARD_Y; y < HEADER_BOTTOM; y += 1) {
    const inCornerBand = y < CARD_Y + CARD_R + 2;
    for (let x = CARD_X; x < CARD_X + CARD_W; x += 1) {
      if (!inCornerBand || (x >= CARD_X + CARD_R + 2 && x < CARD_X + CARD_W - CARD_R - 2)) {
        const idx = (y * OG_PNG_WIDTH + x) * 3;
        rgb[idx] = headerBg[0];
        rgb[idx + 1] = headerBg[1];
        rgb[idx + 2] = headerBg[2];
        continue;
      }
      const dist = roundedRectSdf(x + 0.5, y + 0.5, CARD_X, CARD_Y, CARD_W, CARD_H, CARD_R);
      if (dist >= 0.75) continue;
      const cov = dist <= -0.75 ? 1 : (0.75 - dist) / 1.5;
      blendPixel(rgb, x, y, headerBg, cov);
    }
  }
  fillRect(rgb, CARD_X + 1, HEADER_BOTTOM, CARD_W - 2, 1, dividerColor);

  // 3 subtle harmonized traffic-light dots on top-left.
  const headerCy = CARD_Y + HEADER_H * 0.5;
  fillCircle(rgb, CARD_X + 34, headerCy, 6.5, mixRgb(headerBg, c.error, 0.84));
  fillCircle(rgb, CARD_X + 58, headerCy, 6.5, mixRgb(headerBg, c.number, 0.84));
  fillCircle(rgb, CARD_X + 82, headerCy, 6.5, mixRgb(headerBg, c.string, 0.84));

  // Subtle active editor tab pill + inactive tab hint.
  fillRoundedRect(rgb, CARD_X + 116, CARD_Y + 17, 152, 32, 9, c.background, 1);
  fillCircle(rgb, CARD_X + 136, headerCy, 4.5, c.keyword);
  fillRoundedRect(
    rgb,
    CARD_X + 150,
    headerCy - 4,
    88,
    8,
    4,
    mixRgb(c.background, c.foreground, 0.78),
  );
  fillRoundedRect(rgb, CARD_X + 286, headerCy - 4, 66, 8, 4, mixRgb(headerBg, c.comment, 0.55));

  // 5 large circular signature palette swatches on top-right.
  const swatchRingColor = mixRgb(headerBg, c.foreground, isDark ? 0.14 : 0.16);
  for (let i = 0; i < SIGNATURE_SWATCH_ROLES.length; i += 1) {
    const cx = CARD_X + CARD_W - 48 - (SIGNATURE_SWATCH_ROLES.length - 1 - i) * 38;
    const swatchColor = c[SIGNATURE_SWATCH_ROLES[i]];
    fillCircle(rgb, cx, headerCy, 14.2, swatchRingColor);
    fillCircle(rgb, cx, headerCy, 13, c.background);
    fillCircle(rgb, cx, headerCy, 11.4, swatchColor);
  }

  // 5. Editor body geometry: gutter, activeLine band, selection block, code bars, minimap.
  const STRIP_H = 28;
  const STRIP_TOP = CARD_Y + CARD_H - STRIP_H;
  const BODY_TOP = HEADER_BOTTOM + 1;
  const GUTTER_RIGHT = CARD_X + 76;
  const CODE_LEFT = GUTTER_RIGHT + 28;
  const INDENT_PX = 30;
  const TOKEN_GAP = 12;
  const LINE_START_Y = 160;
  const LINE_STEP = 35;
  const BAR_H = 13;
  const BAR_R = 6.5;
  const ACTIVE_LINE_IDX = 3;
  const SELECTION_LINE_IDX = 4;

  // Highlighted full-width activeLine band on line 3.
  const activeBandY = LINE_START_Y + ACTIVE_LINE_IDX * LINE_STEP;
  fillRect(rgb, CARD_X + 1, activeBandY, CARD_W - 2, LINE_STEP, c.activeLine);
  fillRect(rgb, CARD_X + 1, activeBandY, 3, LINE_STEP, c.keyword, 0.85);

  // Highlighted selection block on line 4 covering property + operator + string tokens.
  const selBandY = LINE_START_Y + SELECTION_LINE_IDX * LINE_STEP;
  const selX = CODE_LEFT + INDENT_PX + 64 + TOKEN_GAP + 16 + TOKEN_GAP - 8;
  const selW = 88 + TOKEN_GAP + 16 + TOKEN_GAP + 184 + 16;
  fillRoundedRect(rgb, selX, selBandY + 4, selW, LINE_STEP - 8, 6, c.selection, 1);
  // Crisp caret bar at right edge of selection.
  fillRoundedRect(rgb, selX + selW - 2, selBandY + 6, 3, LINE_STEP - 12, 1.5, c.keyword, 1);

  // Subtle vertical gutter & minimap separators.
  fillRect(
    rgb,
    GUTTER_RIGHT,
    BODY_TOP,
    1,
    STRIP_TOP - BODY_TOP,
    mixRgb(c.background, c.foreground, 0.07),
  );
  const MINIMAP_SEP_X = CARD_X + CARD_W - 134;
  fillRect(
    rgb,
    MINIMAP_SEP_X,
    BODY_TOP,
    1,
    STRIP_TOP - BODY_TOP,
    mixRgb(c.background, c.foreground, 0.055),
  );

  // Render all 10 syntax-colored code lines + gutter ticks + minimap mirrors.
  const gutterTickColor = mixRgb(c.background, c.comment, 0.56);
  const activeTickColor = mixRgb(c.activeLine, c.foreground, 0.82);

  for (let lineIdx = 0; lineIdx < CODE_LINES.length; lineIdx += 1) {
    const line = CODE_LINES[lineIdx];
    const bandY = LINE_START_Y + lineIdx * LINE_STEP;
    const barY = bandY + Math.floor((LINE_STEP - BAR_H) * 0.5);

    // Gutter line number indicator pill.
    const tickW = lineIdx >= 9 ? 22 : 16;
    fillRoundedRect(
      rgb,
      GUTTER_RIGHT - 18 - tickW,
      barY + 3,
      tickW,
      7,
      3.5,
      lineIdx === ACTIVE_LINE_IDX ? activeTickColor : gutterTickColor,
    );

    // Code token bars.
    let cursorX = CODE_LEFT + line.indent * INDENT_PX;
    for (const [role, width] of line.tokens) {
      fillRoundedRect(rgb, cursorX, barY, width, BAR_H, BAR_R, c[role], 1);
      cursorX += width + TOKEN_GAP;
    }

    // Miniature syntax preview bars in right-hand minimap.
    let miniX = MINIMAP_SEP_X + 20 + line.indent * 6;
    const miniY = bandY + 14;
    for (const [role, width] of line.tokens) {
      const mw = Math.max(4, Math.round(width * 0.14));
      if (miniX + mw > CARD_X + CARD_W - 22) break;
      fillRoundedRect(rgb, miniX, miniY, mw, 5, 2.5, c[role], 0.58);
      miniX += mw + 3;
    }
  }

  // 6. Bottom 10-token spectrum accent strip clipped cleanly to bottom card corners.
  fillRect(rgb, CARD_X + 1, STRIP_TOP, CARD_W - 2, 1, dividerColor);
  const segWidth = CARD_W / SPECTRUM_ROLES.length;

  for (let y = STRIP_TOP + 1; y < CARD_Y + CARD_H; y += 1) {
    const inCornerBand = y >= CARD_Y + CARD_H - CARD_R - 2;
    for (let x = CARD_X; x < CARD_X + CARD_W; x += 1) {
      const segIdx = Math.min(SPECTRUM_ROLES.length - 1, Math.floor((x - CARD_X) / segWidth));
      const segColor = c[SPECTRUM_ROLES[segIdx]];
      if (!inCornerBand || (x >= CARD_X + CARD_R + 2 && x < CARD_X + CARD_W - CARD_R - 2)) {
        const idx = (y * OG_PNG_WIDTH + x) * 3;
        rgb[idx] = segColor[0];
        rgb[idx + 1] = segColor[1];
        rgb[idx + 2] = segColor[2];
        continue;
      }
      const dist = roundedRectSdf(x + 0.5, y + 0.5, CARD_X, CARD_Y, CARD_W, CARD_H, CARD_R);
      if (dist >= 0.75) continue;
      const cov = dist <= -0.75 ? 1 : (0.75 - dist) / 1.5;
      blendPixel(rgb, x, y, segColor, cov);
    }
  }

  // 7. Crisp 1px outer card border drawn over the full rounded perimeter.
  const borderColor = mixRgb(c.background, c.foreground, isDark ? 0.17 : 0.18);
  const borderMinX = CARD_X - 1;
  const borderMaxX = CARD_X + CARD_W + 1;
  const borderMinY = CARD_Y - 1;
  const borderMaxY = CARD_Y + CARD_H + 1;

  for (let y = borderMinY; y <= borderMaxY; y += 1) {
    const isTopOrBottom = y <= CARD_Y + CARD_R + 1 || y >= CARD_Y + CARD_H - CARD_R - 1;
    for (let x = borderMinX; x <= borderMaxX; x += 1) {
      if (!isTopOrBottom && x > CARD_X + 2 && x < CARD_X + CARD_W - 2) {
        x = CARD_X + CARD_W - 3;
        continue;
      }
      const dist = roundedRectSdf(x + 0.5, y + 0.5, CARD_X, CARD_Y, CARD_W, CARD_H, CARD_R);
      // 1px stroke centered at dist = -0.35
      const strokeDist = Math.abs(dist + 0.35);
      if (strokeDist >= 0.9) continue;
      const cov = strokeDist <= 0.1 ? 1 : (0.9 - strokeDist) / 0.8;
      blendPixel(rgb, x, y, borderColor, cov);
    }
  }

  return encodeRgbPng(rgb, OG_PNG_WIDTH, OG_PNG_HEIGHT);
};
