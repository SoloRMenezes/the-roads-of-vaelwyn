#!/usr/bin/env node
/*
 * Exports the actual seed map as a PNG straight from src/geography.js:
 * terrain/biomes with hillshade, oceans, the five continents and every global
 * settlement site. No external dependencies (zlib + a tiny PNG encoder).
 *
 *   node tools/world-map.cjs [out.png] [--seed 14281] [--size 1024]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Geo = require('../src/geography.js');

const args = process.argv.slice(2);
function flag(name, fallback) {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
}
const SEED = parseInt(flag('seed', '14281'), 10);
const SIZE_PX = parseInt(flag('size', '1024'), 10);
const outArg = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const OUT = path.resolve(outArg || path.join(__dirname, '..', 'docs', 'maps', `vaelwyn-seed-${SEED}.png`));

const G = Geo.create({ seed: SEED });
const HALF = G.HALF, SIZE = G.SIZE;

// ---- biome colours (RGB 0..1) ----------------------------------------------
const COLOURS = {
  ocean:    [0.07, 0.17, 0.28],
  beach:    [0.82, 0.74, 0.55],
  meadow:   [0.44, 0.63, 0.27],
  woodland: [0.19, 0.42, 0.19],
  elderwood:[0.10, 0.28, 0.14],
  pinewood: [0.17, 0.36, 0.28],
  wetland:  [0.33, 0.47, 0.30],
  highland: [0.50, 0.47, 0.37],
  desert:   [0.82, 0.69, 0.40],
  snowy:    [0.86, 0.90, 0.93],
  swamp:    [0.21, 0.31, 0.20],
  demon:    [0.36, 0.13, 0.15],
  town:     [0.48, 0.52, 0.36]  // only used for the home settlement ground
};

// ---- PNG encoding ----------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePng(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---- tiny 5x7 bitmap font (A-Z + space) for continent labels ---------------
const FONT = {
  A: ['01110','10001','10001','11111','10001','10001','10001'],
  B: ['11110','10001','10001','11110','10001','10001','11110'],
  C: ['01111','10000','10000','10000','10000','10000','01111'],
  D: ['11110','10001','10001','10001','10001','10001','11110'],
  E: ['11111','10000','10000','11110','10000','10000','11111'],
  F: ['11111','10000','10000','11110','10000','10000','10000'],
  G: ['01111','10000','10000','10011','10001','10001','01111'],
  H: ['10001','10001','10001','11111','10001','10001','10001'],
  I: ['11111','00100','00100','00100','00100','00100','11111'],
  J: ['00111','00010','00010','00010','00010','10010','01100'],
  K: ['10001','10010','10100','11000','10100','10010','10001'],
  L: ['10000','10000','10000','10000','10000','10000','11111'],
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  N: ['10001','11001','10101','10011','10001','10001','10001'],
  O: ['01110','10001','10001','10001','10001','10001','01110'],
  P: ['11110','10001','10001','11110','10000','10000','10000'],
  Q: ['01110','10001','10001','10001','10101','10010','01101'],
  R: ['11110','10001','10001','11110','10100','10010','10001'],
  S: ['01111','10000','10000','01110','00001','00001','11110'],
  T: ['11111','00100','00100','00100','00100','00100','00100'],
  U: ['10001','10001','10001','10001','10001','10001','01110'],
  V: ['10001','10001','10001','10001','10001','01010','00100'],
  W: ['10001','10001','10001','10101','10101','11011','10001'],
  X: ['10001','10001','01010','00100','01010','10001','10001'],
  Y: ['10001','10001','01010','00100','00100','00100','00100'],
  Z: ['11111','00001','00010','00100','01000','10000','11111']
};
const W = SIZE_PX, H = SIZE_PX;
const pixels = Buffer.alloc(W * H * 3);
function put(x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  const a = alpha === undefined ? 1 : alpha;
  pixels[i] = Math.max(0, Math.min(255, Math.round(pixels[i] * (1 - a) + r * 255 * a)));
  pixels[i + 1] = Math.max(0, Math.min(255, Math.round(pixels[i + 1] * (1 - a) + g * 255 * a)));
  pixels[i + 2] = Math.max(0, Math.min(255, Math.round(pixels[i + 2] * (1 - a) + b * 255 * a)));
}
function text(str, px, py, scale, col) {
  let x = px;
  for (const ch of str.toUpperCase()) {
    const glyph = FONT[ch];
    if (glyph) {
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
        if (glyph[r][c] !== '1') continue;
        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
          put(x + c * scale + dx, py + r * scale + dy, col[0], col[1], col[2], 0.92);
        }
      }
    }
    x += 6 * scale;
  }
}

// ---- terrain pass -----------------------------------------------------------
const t0 = Date.now();
let landCount = 0;
const STEP = 256; // metres for the hillshade gradient
for (let py = 0; py < H; py++) {
  const z = -HALF + ((py + 0.5) / H) * SIZE;
  for (let px = 0; px < W; px++) {
    const x = -HALF + ((px + 0.5) / W) * SIZE;
    const L = G.landness(x, z);
    const val = L.value;
    let col, shade = 1;
    if (val <= 0.04) {
      // bathymetry: brighter shallows near the coast, deep navy in open ocean
      const depth = Math.min(1, Math.max(0, (0.04 - val) / 0.55));
      const base = COLOURS.ocean;
      const shelf = Math.max(0, 1 - depth * 3.2) * 0.22;
      col = [base[0] + shelf * 0.35, base[1] + shelf * 0.6, base[2] + shelf * 0.55];
    } else {
      landCount++;
      const biome = G.farBiomeAt(x, z);
      col = COLOURS[biome.id] || COLOURS.meadow;
      // hillshade from the height field (light from the north-west)
      const h = G.farHeight(x, z);
      const hE = G.farHeight(x + STEP, z), hS = G.farHeight(x, z + STEP);
      const dx = (hE - h) / STEP, dz = (hS - h) / STEP;
      shade = 1 + (dx * 0.55 + dz * 0.55) * 2.6;
      shade = Math.max(0.62, Math.min(1.42, shade));
      // coastal surf line
      if (val < 0.062) shade *= 1.06;
      // snow caps on the highest peaks, even outside snowy biomes
      if (h > 46 && biome.id !== 'snowy' && biome.id !== 'demon') {
        const t = Math.min(1, (h - 46) / 16);
        col = [col[0] + (0.92 - col[0]) * t, col[1] + (0.94 - col[1]) * t, col[2] + (0.96 - col[2]) * t];
      }
    }
    const i = (py * W + px) * 3;
    pixels[i] = Math.max(0, Math.min(255, Math.round(col[0] * shade * 255)));
    pixels[i + 1] = Math.max(0, Math.min(255, Math.round(col[1] * shade * 255)));
    pixels[i + 2] = Math.max(0, Math.min(255, Math.round(col[2] * shade * 255)));
  }
}
const terrainMs = Date.now() - t0;

// ---- settlement sites --------------------------------------------------------
const toPx = (x, z) => [Math.floor(((x + HALF) / SIZE) * W), Math.floor(((z + HALF) / SIZE) * H)];
const stats = { total: 0, kinds: {} };
function dot(px, py, r, col, alpha) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (dx * dx + dy * dy <= r * r + 1) put((px + dx + W) % W, (py + dy + H) % H, col[0], col[1], col[2], alpha === undefined ? 0.95 : alpha);
  }
}
const SITE_STYLE = {
  city:            { r: 2, col: [1.0, 0.86, 0.35] },
  town:            { r: 1, col: [1.0, 0.76, 0.42] },
  village:         { r: 1, col: [0.96, 0.95, 0.82] },
  hamlet:          { r: 0, col: [0.86, 0.88, 0.78] },
  inn:             { r: 0, col: [0.95, 0.66, 0.42] },
  ruin:            { r: 0, col: [0.76, 0.62, 0.95] },
  abandoned_city:  { r: 1, col: [0.68, 0.55, 0.9] },
  abandoned_town:  { r: 1, col: [0.66, 0.55, 0.86] },
  abandoned_village: { r: 0, col: [0.68, 0.6, 0.82] },
  abandoned_hamlet:  { r: 0, col: [0.66, 0.6, 0.78] }
};
for (let cz = -G.NCELLS / 2; cz < G.NCELLS / 2; cz++) {
  for (let cx = -G.NCELLS / 2; cx < G.NCELLS / 2; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s) continue;
    stats.total++;
    stats.kinds[s.kind] = (stats.kinds[s.kind] || 0) + 1;
    if (s.home) continue; // Hollowmere is the golden start marker below
    const st = SITE_STYLE[s.kind] || SITE_STYLE.hamlet;
    const [px, py] = toPx(s.x, s.z);
    dot(px, py, st.r, st.col, 0.95);
  }
}
{
  const [px, py] = toPx(0, 0);
  dot(px, py, 4, [1.0, 0.95, 0.62], 1);
  dot(px, py, 2, [0.25, 0.16, 0.05], 1);
  text('HOLLOWMERE', px + 8, py - 4, 2, [1.0, 0.95, 0.78]);
}

// continent labels
for (const c of G.continents) {
  const x = (c.u - 0.5) * SIZE, z = (c.v - 0.5) * SIZE;
  const [px, py] = toPx(x, z);
  const label = c.name.toUpperCase() + (c.demon ? ' (DEMON REALM)' : '');
  const tw = label.length * 6 * 2;
  const lx = Math.max(4, Math.min(W - tw - 4, px - Math.floor(tw / 2)));
  // dark outline for legibility over any terrain
  for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
    if (Math.abs(ox) + Math.abs(oy) > 2) continue;
    text(label, lx + ox, py + 34 + oy, 2, [0.04, 0.06, 0.08]);
  }
  text(label, lx, py + 34, 2, [1, 0.97, 0.88]);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, encodePng(W, H, pixels));
console.log(`map: ${OUT} (${W}x${H}) seed ${SEED}`);
console.log(`terrain ${terrainMs} ms; land ${(100 * landCount / (W * H)).toFixed(1)}%; sites ${stats.total}`);
console.log('kinds ' + Object.entries(stats.kinds).map(([k, v]) => `${k}=${v}`).join(' '));
