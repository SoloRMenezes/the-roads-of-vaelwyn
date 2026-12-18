/*
 * Procedural textures, drawn to a canvas at load time.
 * Keeps the game self-contained: no extra image files, nothing taken from the
 * original asset archives.
 */
(function (root) {
  'use strict';

  function canvas(size) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    return c;
  }

  function hash2(x, y, seed) {
    let n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  // tileable value noise
  function pnoise(x, y, period, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const wrap = (n) => ((n % period) + period) % period;
    const a = hash2(wrap(xi), wrap(yi), seed);
    const b = hash2(wrap(xi + 1), wrap(yi), seed);
    const c = hash2(wrap(xi), wrap(yi + 1), seed);
    const d = hash2(wrap(xi + 1), wrap(yi + 1), seed);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }

  function fbm(x, y, period, seed, octaves) {
    let sum = 0, amp = 1, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += amp * pnoise(x * f, y * f, period * f, seed + o * 17);
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }

  function toTexture(pc, device, c, repeat) {
    const t = new pc.Texture(device, {
      width: c.width, height: c.height,
      format: pc.PIXELFORMAT_RGBA8,
      mipmaps: true,
      minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
      magFilter: pc.FILTER_LINEAR,
      addressU: pc.ADDRESS_REPEAT,
      addressV: pc.ADDRESS_REPEAT,
      anisotropy: 8
    });
    t.setSource(c);
    if (repeat) t.addressU = t.addressV = pc.ADDRESS_REPEAT;
    return t;
  }

  // Neutral luminance detail, so the terrain's vertex colours decide the hue.
  // (A green map multiplied by green vertex colours turned the whole valley to
  // one flat lime, and hid the trodden-earth verge around the roads.)
  function grass(pc, device, size) {
    size = size || 256;
    const c = canvas(size), g = c.getContext('2d');
    const img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * 8, v = (y / size) * 8;
        const n = fbm(u, v, 8, 3, 4);
        const clump = fbm(u * 2.2, v * 2.2, 17.6, 9, 3);
        const blade = fbm(u * 9, v * 9, 72, 21, 2);
        const t = n * 0.5 + clump * 0.32 + blade * 0.18;
        const i = (y * size + x) * 4;
        const base = 182 + t * 73;
        img.data[i] = base * 0.99;
        img.data[i + 1] = base;
        img.data[i + 2] = base * 0.97;
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return toTexture(pc, device, c, true);
  }

  function water(pc, device, size) {
    size = size || 256;
    const c = canvas(size), g = c.getContext('2d');
    g.fillStyle = '#2d5560';
    g.fillRect(0, 0, size, size);
    const img = g.getImageData(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * 6, v = (y / size) * 6;
        const w = fbm(u, v * 2.4, 6, 5, 3);
        const ripple = Math.sin((x / size) * Math.PI * 12 + w * 6) * 0.5 + 0.5;
        const i = (y * size + x) * 4;
        const k = 0.72 + w * 0.4 + ripple * 0.12;
        img.data[i] = Math.min(255, 48 * k);
        img.data[i + 1] = Math.min(255, 92 * k);
        img.data[i + 2] = Math.min(255, 108 * k);
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return toTexture(pc, device, c, true);
  }

  function bark(pc, device, size) {
    size = size || 128;
    const c = canvas(size), g = c.getContext('2d');
    const img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = fbm((x / size) * 4, (y / size) * 18, 4, 31, 3);
        const i = (y * size + x) * 4;
        img.data[i] = 70 + n * 60;
        img.data[i + 1] = 56 + n * 46;
        img.data[i + 2] = 42 + n * 34;
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return toTexture(pc, device, c, true);
  }

  // a small clump of blades on transparency, for instanced ground cover
  function tuft(pc, device, size) {
    size = size || 64;
    const c = canvas(size), g = c.getContext('2d');
    g.clearRect(0, 0, size, size);
    for (let i = 0; i < 16; i++) {
      const x0 = 6 + Math.random() * (size - 12);
      const h = size * (0.45 + Math.random() * 0.5);
      const lean = (Math.random() - 0.5) * size * 0.35;
      const w = 1 + Math.random() * 1.6;
      const grad = g.createLinearGradient(x0, size, x0 + lean, size - h);
      const dark = 0.72 + Math.random() * 0.26;
      grad.addColorStop(0, 'rgba(' + (72 * dark + 22 | 0) + ',' + (104 * dark + 30 | 0) + ',' + (48 * dark + 16 | 0) + ',1)');
      grad.addColorStop(1, 'rgba(' + (134 * dark + 42 | 0) + ',' + (186 * dark + 54 | 0) + ',' + (82 * dark + 26 | 0) + ',0.94)');
      g.strokeStyle = grad;
      g.lineWidth = w;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x0, size);
      g.quadraticCurveTo(x0 + lean * 0.4, size - h * 0.55, x0 + lean, size - h);
      g.stroke();
    }
    return toTexture(pc, device, c, false);
  }

  // The photo cobble averages to olive-brown, so a street seen at a grazing
  // angle dissolved into what looked like a mud track. Desaturate and lift the
  // map once at load: near texels keep their joint detail, distant mips stay a
  // pale warm stone.
  function roadStone(pc, device, image, size) {
    size = size || 512;
    const c = canvas(size), g = c.getContext('2d');
    g.drawImage(image, 0, 0, size, size);
    const d = g.getImageData(0, 0, size, size);
    const px = d.data;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255;
      const l = 0.3 * r + 0.59 * gg + 0.11 * b;
      const desat = 0.78;
      const lift = (v) => Math.min(1, 0.02 + (v + (l - v) * desat) * 0.97);
      px[i] = lift(r) * 255;
      px[i + 1] = lift(gg) * 255;
      px[i + 2] = lift(b) * 255;
    }
    g.putImageData(d, 0, 0);
    return toTexture(pc, device, c, true);
  }

  // Coursed ashlar for intact fortifications (one tile = 2.4 m): four courses
  // of 0.6 m stone, staggered 0.65–1.15 m blocks, a recessed dark mortar joint,
  // a lit lip under each block's top joint and a soft shadow over its bottom,
  // per-block tone variation and fine grain. Kept mid-light and close to
  // neutral so the renderer's per-class material tint decides the final hue
  // (warm sandstone town walls, cooler grey city granite).
  function ashlarPixels(size) {
    size = size || 512;
    const rows = 4, rh = size / rows;
    const px = new Uint8ClampedArray(size * size * 4);
    let s = 0x1a2b3c4d;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    // deterministic block layout per course; blocks wrap around the tile seam
    const courses = [];
    for (let r = 0; r < rows; r++) {
      const blocks = [], offset = Math.floor(rnd() * size);
      let x = 0;
      while (x < size) {
        let w = Math.round(size * (0.27 + rnd() * 0.22));
        if (size - x - w < size * 0.2) w = size - x;      // no thin sliver at the end
        blocks.push({ x, w, tone: rnd(), warm: (rnd() - 0.5) * 0.07 });
        x += w;
      }
      courses.push({ offset, blocks });
    }
    const joint = Math.max(2, Math.round(size / 170));    // ~3 px mortar at 512
    for (let y = 0; y < size; y++) {
      const r = Math.floor(y / rh), ly = y - r * rh;
      const course = courses[r], bl = course.blocks;
      const v = (y / size) * 4;
      for (let x = 0; x < size; x++) {
        const xs = (((x - course.offset) % size) + size) % size;
        let b = bl[bl.length - 1];
        for (let k = 0; k < bl.length; k++) if (xs >= bl[k].x && xs < bl[k].x + bl[k].w) { b = bl[k]; break; }
        const dxEdge = Math.min(xs - b.x, b.x + b.w - xs);
        const dyEdge = Math.min(ly, rh - ly);
        const dEdge = Math.min(dxEdge, dyEdge);
        const blotch = fbm((x / size) * 4, v, 4, 61, 3);
        const grain = hash2(x, y, 19);
        const i = (y * size + x) * 4;
        if (dEdge < joint) {
          const t = dEdge / joint;
          const l = 0.29 + blotch * 0.08 + (grain - 0.5) * 0.03 + t * 0.06;
          px[i] = l * 250; px[i + 1] = l * 242; px[i + 2] = l * 226;
        } else {
          const base = 0.67 + b.tone * 0.2 + (blotch - 0.5) * 0.09 + (grain - 0.5) * 0.05;
          const bevel = ly < joint + 5 ? (1 - (ly - joint) / 5) * 0.07 : 0;
          const under = rh - ly < joint + 6 ? (1 - (rh - ly - joint) / 6) * 0.09 : 0;
          const grad = 0.02 - 0.05 * (ly / rh);
          const l = base + bevel - under + grad;
          px[i] = l * (255 + b.warm * 255);
          px[i + 1] = l * (246 + b.warm * 180);
          px[i + 2] = l * (232 - b.warm * 120);
        }
        px[i + 3] = 255;
      }
    }
    return px;
  }

  function ashlar(pc, device, size) {
    size = size || 512;
    const c = canvas(size), g = c.getContext('2d');
    const img = g.createImageData(size, size);
    img.data.set(ashlarPixels(size));
    g.putImageData(img, 0, 0);
    return toTexture(pc, device, c, true);
  }

  function plaster(pc, device, size) {
    size = size || 128;
    const c = canvas(size), g = c.getContext('2d'), img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const n = fbm(x / size * 4, y / size * 4, 4, 37, 4);
      const grain = hash2(x, y, 41);
      const l = 203 + n * 40 + grain * 12, i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = l;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return toTexture(pc, device, c, true);
  }

  const api = { grass, water, bark, tuft, roadStone, ashlar, ashlarPixels, plaster, toTexture };
  root.VaelwynTextures = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'object' ? globalThis : this);
