/*
 * Vaelwyn open-world generator.
 * Unbounded, chunked and deterministic: terrain, roads, settlements and scatter are pure
 * functions of (seed, x, z). A chunk is 64 m; its 17x17 height grid (4 m cells) is shared
 * by physics and the renderer. `update()` streams chunks in and out around the player.
 * Runs in the browser (globalThis.VaelwynWorld) and in node (module.exports) for tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynWorld = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);

  const CHUNK = 64;                     // metres per chunk edge
  const GRID = 17;                      // height samples per chunk edge
  const STEP = CHUNK / (GRID - 1);      // 4 m cells
  const WATER_LEVEL = -0.62;
  const TOWN_RADIUS = 48;
  const PLAZA_RADIUS = 14;
  const BRIDGE_HALF = 12;               // half-length of the river bridge (along x)
  const RIVER_CLEARANCE = 27;           // how far the north road stays from the river's centre line
  const ROAD_BEND = 14;                 // width of the smooth blend where the north road starts to yield

  function hash(seed, x, z) {
    let n = (seed ^ Math.imul(x, 374761393) ^ Math.imul(z, 668265263)) >>> 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function noise(seed, x, z) {
    const i = Math.floor(x), j = Math.floor(z);
    const u = smoother(x - i), v = smoother(z - j);
    return mix(
      mix(hash(seed, i, j), hash(seed, i + 1, j), u),
      mix(hash(seed, i, j + 1), hash(seed, i + 1, j + 1), u),
      v
    );
  }

  // fractal noise, roughly 0..1
  function fbm(seed, x, z, octaves) {
    let amp = 1, sum = 0, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(seed + o * 101, x * f, z * f);
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return sum / norm;
  }

  function rng(seed) {
    let n = seed >>> 0;
    return function () {
      n = (n + 0x6d2b79f5) | 0;
      let t = Math.imul(n ^ (n >>> 15), 1 | n);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seedFromText(text) {
    let h = 2166136261 >>> 0;
    const str = String(text || '');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) % 1000000;
  }

  const defaults = {
    seed: 14281,
    houseCount: 32,
    radius: 2,          // logic streaming radius in chunks (5x5 at 2)
    overrides: {}
  };

  // ---- naming ------------------------------------------------------------
  const ADJECTIVES = ['Silver', 'Grey', 'Mossy', 'Weeping', 'Hollow', 'Amber', 'Dusky', 'Windworn', 'Thistle',
    'Stony', 'Quiet', 'Bramble', 'Gilded', 'Frosted', 'Old', 'Sundered', 'Whispering', 'Cinder', 'Marrow', 'Long'];
  const NOUNS = {
    meadow: ['Vale', 'Downs', 'Meadows', 'Fields', 'Leas'],
    woodland: ['Wood', 'Thicket', 'Weald', 'Grove'],
    pinewood: ['Pines', 'Firwood', 'Needles'],
    highland: ['Heights', 'Crags', 'Ridge', 'Barrens'],
    wetland: ['Fens', 'Marsh', 'Mires', 'Slough'],
    town: ['Vale', 'Reach', 'March']
  };
  const HAMLET_A = ['Bram', 'Alder', 'Thistle', 'Ash', 'Oakh', 'Marl', 'Wen', 'Der', 'Fen', 'Harrow', 'Cald', 'Elm', 'Rook', 'Sable', 'Tor'];
  const HAMLET_B = ['well', 'ford', 'mere', 'ton', 'by', 'combe', 'stead', 'wick', 'hollow', 'brook', 'field', 'moss'];
  const RUIN_NOUNS = ['Ring', 'Barrow', 'Standing Stones', 'Vault', 'Watch', 'Cairn', 'Arch', 'Circle'];

  const BIOMES = {
    town:     { id: 'town',     label: 'Hollowmere',          tree: 2,  conifer: 0.2,  rock: 2,  bush: 4,  grass: [0.36, 0.56, 0.24] },
    meadow:   { id: 'meadow',   label: 'the Vaelwyn meadows', tree: 8,  conifer: 0.15, rock: 5,  bush: 9,  grass: [0.40, 0.58, 0.25] },
    woodland: { id: 'woodland', label: 'the Vaelwyn woods',   tree: 36, conifer: 0.24, rock: 4,  bush: 8,  grass: [0.31, 0.50, 0.22] },
    pinewood: { id: 'pinewood', label: 'the Vaelwyn pines',   tree: 32, conifer: 0.86, rock: 7,  bush: 5,  grass: [0.28, 0.44, 0.24] },
    wetland:  { id: 'wetland',  label: 'the Vaelwyn fens',    tree: 13, conifer: 0.1,  rock: 2,  bush: 12, grass: [0.30, 0.46, 0.25] },
    highland: { id: 'highland', label: 'the Vaelwyn heights', tree: 10, conifer: 0.9,  rock: 15, bush: 3,  grass: [0.42, 0.46, 0.30] }
  };

  function create(options) {
    const c = Object.assign({}, defaults, options || {});
    if (!Number.isInteger(c.seed)) throw Error('Use an integer seed.');
    const s = c.seed >>> 0;

    // ---- macro curves ----------------------------------------------------
    // The river runs north-south east of Hollowmere; far from town it swings widely.
    const river = (z) => {
      const ph = hash(s, 12, 2) * 5;
      const far = smooth(clamp((Math.abs(z) - 140) / 180, 0, 1));
      return 62 + 13 * Math.sin(z / 34) + 7 * Math.sin(z / 13 + ph) +
        far * 42 * Math.sin(z / 230 + hash(s, 3, 9) * 6);
    };
    const riverDist = (x, z) => Math.abs(x - river(z));

    // Great roads leave Hollowmere straight and only start to wander after 64 m.
    const roadEW = (x) => {
      const damp = smooth(clamp((Math.abs(x) - 64) / 90, 0, 1));
      return damp * (11 * Math.sin(x / 86 + s * 0.31) + 4 * Math.sin(x / 31 + s * 0.17));
    };
    const roadNS = (z) => {
      const damp = smooth(clamp((Math.abs(z) - 64) / 90, 0, 1));
      const base = damp * (9 * Math.sin(z / 92 + s * 0.23) + 3.5 * Math.sin(z / 37 + s * 0.11));
      // Far from town the river swings west across this road. Instead of diving
      // into the channel the road yields: it bends to keep RIVER_CLEARANCE from
      // the water, blending smoothly (a rounded minimum) so the detour has no
      // kink. The only river crossing left is the great east road's bridge.
      const limit = river(z) - RIVER_CLEARANCE;
      const gap = ROAD_BEND - Math.abs(base - limit);
      const h = gap > 0 ? gap / ROAD_BEND : 0;
      return Math.min(base, limit) - h * h * ROAD_BEND * 0.25;
    };
    const townLanes = [
      { id: 'market-lane', width: 4.2, a: [-42, 26], b: [42, 26], surface: 'cobblestone' }
    ];

    function segDist(x, z, a, b) {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / len2, 0, 1);
      return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
    }

    function curveDistEW(x, z) {
      let best = Infinity;
      for (let k = -2; k <= 2; k++) {
        const t = x + k * 7;
        const dx = x - t, dz = z - roadEW(t);
        const d = dx * dx + dz * dz;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    }
    function curveDistNS(x, z) {
      let best = Infinity;
      for (let k = -2; k <= 2; k++) {
        const t = z + k * 7;
        const dx = x - roadNS(t), dz = z - t;
        const d = dx * dx + dz * dz;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    }

    function roadInfo(x, z) {
      const dEW = curveDistEW(x, z);
      const dNS = curveDistNS(x, z);
      let best;
      if (dEW - 3.5 <= dNS - 3) best = { id: 'great-east', dist: dEW, width: 7, surface: 'cobblestone', kind: 'ew' };
      else best = { id: 'great-north', dist: dNS, width: 6, surface: 'cobblestone', kind: 'ns' };
      for (const lane of townLanes) {
        const d = segDist(x, z, lane.a, lane.b);
        if (d - lane.width / 2 < best.dist - best.width / 2) {
          best = { id: lane.id, dist: d, width: lane.width, surface: lane.surface, kind: 'lane' };
        }
      }
      return best;
    }
    const roadDist = (x, z) => roadInfo(x, z).dist;

    // ---- terrain: macro shape without detail or settlements ---------------
    function macroHeight(x, z) {
      const h1 = fbm(s * 3 + 1, x / 210, z / 210, 3);
      const h2 = fbm(s * 5 + 7, x / 76, z / 76, 2);
      let base = 2.0 + (h1 - 0.5) * 15 + (h2 - 0.5) * 4;
      // the founding valley gets a gentle dome so Hollowmere's surroundings stay dry and open
      base += 3.6 * smooth(clamp((175 - Math.hypot(x, z)) / 175, 0, 1));
      // mountain ranges rise only where a slow mask allows, so there are real valleys between them
      const mMask = smooth(clamp((fbm(s * 29 + 3, x / 560, z / 560, 2) - 0.54) / 0.17, 0, 1));
      const ridge = 1 - Math.abs(noise(s * 17 + 5, x / 140, z / 140) * 2 - 1);
      return base + mMask * (5 + 38 * ridge * ridge * ridge);
    }

    // ---- sites: hamlets and ruins on jittered grids ------------------------
    const FIXED_RUIN = { x: -96, z: -108, radius: 20, name: 'The Fallen Ring', floor: 2.0, fixed: true, id: 'ruin-fallen-ring' };
    const HAMLET_CELL = 240, RUIN_CELL = 300, REGION_CELL = 640;
    const hamletCache = new Map(), ruinCache = new Map(), regionCache = new Map();

    function hamletInCell(gx, gz) {
      const key = gx + ',' + gz;
      if (hamletCache.has(key)) return hamletCache.get(key);
      let site = null;
      const cxw = (gx + 0.5) * HAMLET_CELL, czw = (gz + 0.5) * HAMLET_CELL;
      if (Math.hypot(cxw, czw) > 190 && hash(s ^ 0x1f3a, gx, gz) < 0.6) {
        // try two jitters so an awkward first pick does not lose the whole hamlet
        for (let t = 0; t < 2 && !site; t++) {
          const x = cxw + (hash(s + 11 + t, gx, gz) - 0.5) * (HAMLET_CELL * 0.5);
          const z = czw + (hash(s + 23 + t, gx, gz) - 0.5) * (HAMLET_CELL * 0.5);
          const macro = macroHeight(x, z);
          if (macro > 12 || macro < -2) continue;
          if (riverDist(x, z) < 50) continue;
          if (Math.hypot(x, z) < 190) continue;
          if (Math.abs(z - roadEW(x)) < 28 || Math.abs(x - roadNS(z)) < 28) continue;
          const ra = hash(s + 31, gx * 3 + t, gz * 5 + 1), rb = hash(s + 37, gx * 7 + t, gz * 3 + 2);
          const name = HAMLET_A[Math.floor(ra * HAMLET_A.length)] + HAMLET_B[Math.floor(rb * HAMLET_B.length)];
          site = { x, z, gx, gz, name, radius: 30, floor: Math.round(macro * 4) / 4 + 0.2 };
        }
      }
      hamletCache.set(key, site);
      return site;
    }

    function ruinInCell(gx, gz) {
      const key = gx + ',' + gz;
      if (ruinCache.has(key)) return ruinCache.get(key);
      let site = null;
      const cxw = (gx + 0.5) * RUIN_CELL, czw = (gz + 0.5) * RUIN_CELL;
      if (Math.hypot(cxw, czw) > 190 && hash(s ^ 0x77c1, gx, gz) < 0.44) {
        for (let t = 0; t < 2 && !site; t++) {
          const x = cxw + (hash(s + 61 + t, gx, gz) - 0.5) * (RUIN_CELL * 0.5);
          const z = czw + (hash(s + 67 + t, gx, gz) - 0.5) * (RUIN_CELL * 0.5);
          const macro = macroHeight(x, z);
          if (macro > 13 || macro < -2) continue;
          if (riverDist(x, z) < 42) continue;
          if (Math.hypot(x, z) < 180) continue;
          if (Math.abs(z - roadEW(x)) < 24 || Math.abs(x - roadNS(z)) < 24) continue;
          const hs = nearestHamlet(x, z);
          if (hs && Math.hypot(x - hs.x, z - hs.z) < 70) continue;
          const ra = hash(s + 71, gx * 5 + t, gz * 7 + 2), rb = hash(s + 73, gx * 3 + t, gz * 11 + 4);
          const name = 'The ' + ADJECTIVES[Math.floor(ra * ADJECTIVES.length)] + ' ' + RUIN_NOUNS[Math.floor(rb * RUIN_NOUNS.length)];
          site = { x, z, gx, gz, name, radius: 18, floor: Math.round(macro * 4) / 4 + 2.0, variant: (gx + gz) & 1 };
        }
      }
      ruinCache.set(key, site);
      return site;
    }

    function nearestHamlet(x, z) {
      const gx = Math.floor(x / HAMLET_CELL), gz = Math.floor(z / HAMLET_CELL);
      let best = null, bestD = Infinity;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const site = hamletInCell(gx + i, gz + j);
          if (!site) continue;
          const d = Math.hypot(x - site.x, z - site.z);
          if (d < bestD) { bestD = d; best = site; }
        }
      }
      return best && bestD < best.radius + 26 ? best : null;
    }

    function nearestRuin(x, z) {
      let best = null, bestD = Infinity;
      const df = Math.hypot(x - FIXED_RUIN.x, z - FIXED_RUIN.z);
      if (df < FIXED_RUIN.radius + 26) { best = FIXED_RUIN; bestD = df; }
      const gx = Math.floor(x / RUIN_CELL), gz = Math.floor(z / RUIN_CELL);
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const site = ruinInCell(gx + i, gz + j);
          if (!site) continue;
          const d = Math.hypot(x - site.x, z - site.z);
          if (d < bestD && d < site.radius + 26) { bestD = d; best = site; }
        }
      }
      return best;
    }

    function rawHeight(x, z) {
      let base = macroHeight(x, z);

      // town plateau
      const dTown = Math.hypot(x, z);
      if (dTown < TOWN_RADIUS + 36) {
        const town = smooth(clamp((TOWN_RADIUS - dTown) / 36, 0, 1));
        base = mix(base, 0.5 + 0.25 * (noise(s + 41, x / 50, z / 50) - 0.5), town);
      }

      // hamlets and ruins sit on levelled shelves, blended into the hillside
      const hs = nearestHamlet(x, z);
      if (hs) {
        const t = smooth(clamp((hs.radius + 14 - Math.hypot(x - hs.x, z - hs.z)) / 30, 0, 1));
        if (t > 0) base = mix(base, hs.floor, t * 0.94);
      }
      const rs = nearestRuin(x, z);
      if (rs) {
        const t = smooth(clamp((rs.radius + 12 - Math.hypot(x - rs.x, z - rs.z)) / 24, 0, 1));
        if (t > 0) base = mix(base, rs.floor, t * 0.92);
      }

      // fine detail, damped near roads so tracks read as graded earth
      const ri = roadInfo(x, z);
      const detailDamp = smooth(clamp((ri.dist - ri.width * 0.5) / (ri.width * 3.2), 0, 1));
      const detail =
        (fbm(s * 5 + 7, x / 19, z / 19, 3) - 0.5) * 2.4 +
        (noise(s * 11 + 3, x / 6.5, z / 6.5) - 0.5) * 0.42;
      let h = base + detail * (0.16 + 0.84 * detailDamp);

      // river valley: broad banks, then the channel
      const rd = riverDist(x, z);
      const carve = 1 - smooth(clamp(rd / 20, 0, 1));
      h = mix(h, WATER_LEVEL - 1.52, carve * carve);

      // keep dry land out of the water table so there are no invisible pits
      const dry = smooth(clamp((rd - 8) / 9, 0, 1));
      if (h < WATER_LEVEL + 0.16) h += (WATER_LEVEL + 0.16 - h) * dry;

      // road surface sits a touch below the banks it passes through
      const roadDamp = smooth(clamp((ri.dist - ri.width * 0.5) / (ri.width * 1.4), 0, 1));
      h -= (1 - roadDamp) * 0.1;

      // grade the river crossing: abutments and both approaches meet the deck at one height
      if (grading) {
        const dx = Math.abs(x - bridgeX), dz = Math.abs(z - bridgeZ);
        if (dx < BRIDGE_HALF + 14 && dz < 11) {
          const wx = dx <= BRIDGE_HALF
            ? smooth(clamp((dx - 7) / 5, 0, 1))
            : 1 - smooth(clamp((dx - BRIDGE_HALF) / 13, 0, 1));
          const wz = 1 - smooth(clamp((dz - 4) / 6, 0, 1));
          const t = wx * wz;
          if (t > 0) h = mix(h, crossingY, t);
        }
      }
      return h;
    }

    // ---- biome + region naming ---------------------------------------------
    function biomeAt(x, z) {
      if (Math.hypot(x, z) < TOWN_RADIUS + 6) return BIOMES.town;
      const temp = fbm(s * 101 + 3, x / 640, z / 640, 2);
      const moist = fbm(s * 211 + 5, x / 460, z / 460, 2);
      const elev = macroHeight(x, z);
      if (elev > 19) return BIOMES.highland;
      if (moist > 0.60 && elev < 9) return BIOMES.wetland;
      if (elev > 11.5) return BIOMES.pinewood;
      if (moist > 0.495) return temp < 0.47 ? BIOMES.pinewood : BIOMES.woodland;
      if (moist > 0.44 && temp < 0.41) return BIOMES.pinewood;
      return BIOMES.meadow;
    }

    function regionInCell(gx, gz) {
      const key = gx + ',' + gz;
      if (regionCache.has(key)) return regionCache.get(key);
      const x = (gx + 0.5) * REGION_CELL, z = (gz + 0.5) * REGION_CELL;
      const biome = biomeAt(x, z);
      const adj = ADJECTIVES[Math.floor(hash(s ^ 0x5a17, gx, gz) * ADJECTIVES.length)];
      const nouns = NOUNS[biome.id] || NOUNS.meadow;
      const noun = nouns[Math.floor(hash(s ^ 0x3c09, gx * 3 + 1, gz * 5 + 2) * nouns.length)];
      const region = { name: 'the ' + adj + ' ' + noun, biome: biome.id, x, z };
      regionCache.set(key, region);
      return region;
    }

    // What the HUD calls the place you are standing in.
    function regionAt(x, z) {
      if (Math.hypot(x, z) < TOWN_RADIUS + 2) return { name: 'Hollowmere', kind: 'town' };
      const hs = nearestHamlet(x, z);
      if (hs && Math.hypot(x - hs.x, z - hs.z) < hs.radius + 2) return { name: hs.name, kind: 'hamlet' };
      const rs = nearestRuin(x, z);
      if (rs && Math.hypot(x - rs.x, z - rs.z) < rs.radius + 4) return { name: rs.name, kind: 'ruins' };
      const r = regionInCell(Math.floor(x / REGION_CELL), Math.floor(z / REGION_CELL));
      return { name: r.name, kind: 'wild', biome: r.biome };
    }

    // ---- heightfield sampling ---------------------------------------------
    const gridCache = new Map();
    function sampleGrid(cx, cz) {
      const key = cx + ',' + cz;
      let g = gridCache.get(key);
      if (g) return g;
      const heights = new Float32Array(GRID * GRID);
      const x0 = cx * CHUNK, z0 = cz * CHUNK;
      for (let j = 0; j < GRID; j++) {
        for (let i = 0; i < GRID; i++) heights[j * GRID + i] = rawHeight(x0 + i * STEP, z0 + j * STEP);
      }
      g = { cx, cz, x0, z0, heights };
      if (gridCache.size > 6000) gridCache.delete(gridCache.keys().next().value);
      gridCache.set(key, g);
      return g;
    }

    // Height on the shared triangle mesh (same diagonal split as the renderer).
    let autoStream = false, streaming = false;
    let lastPCX = null, lastPCZ = null;

    function height(x, z) {
      const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
      if (autoStream && !streaming && (cx !== lastPCX || cz !== lastPCZ)) {
        lastPCX = cx; lastPCZ = cz;
        update(x, z);
      }
      const g = sampleGrid(cx, cz);
      const fx = (x - g.x0) / STEP, fz = (z - g.z0) / STEP;
      const i = clamp(Math.floor(fx), 0, GRID - 2), j = clamp(Math.floor(fz), 0, GRID - 2);
      const u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1);
      const hs = g.heights, n = GRID;
      const y00 = hs[j * n + i], y10 = hs[j * n + i + 1], y01 = hs[(j + 1) * n + i], y11 = hs[(j + 1) * n + i + 1];
      if (u + v <= 1) return y00 + u * (y10 - y00) + v * (y01 - y00);
      return y11 + (1 - u) * (y01 - y11) + (1 - v) * (y10 - y11);
    }

    function normal(x, z) {
      const e = STEP * 0.5;
      const hx = height(x + e, z) - height(x - e, z);
      const hz = height(x, z + e) - height(x, z - e);
      const len = Math.hypot(hx, 2 * e, hz) || 1;
      return { x: -hx / len, y: (2 * e) / len, z: -hz / len };
    }
    const slope = (x, z) => 1 - normal(x, z).y;

    // distance to the nearest hamlet lane (a 44 m straight lane through each site)
    function laneDist(x, z) {
      const hs = nearestHamlet(x, z);
      if (!hs) return Infinity;
      const dx = x - clamp(x, hs.x - 22, hs.x + 22);
      const dz = z - hs.z;
      return Math.hypot(dx, dz);
    }

    function surface(x, z) {
      const y = height(x, z);
      if (riverDist(x, z) < 6.5 && y < WATER_LEVEL + 0.35) return 'water';
      const ri = roadInfo(x, z);
      if (ri.dist < ri.width * 0.75 || Math.hypot(x, z) < PLAZA_RADIUS) return 'stone';
      if (laneDist(x, z) < 2.2) return 'stone';
      if (riverDist(x, z) < 11) return 'mud';
      if (slope(x, z) > 0.42) return 'rock';
      if (y > 22) return 'rock';
      if (y < WATER_LEVEL + 0.12) return 'water';
      return 'organic';
    }

    // ---- the river bridge where the east-west road meets the water ---------
    let bridgeX = river(0);
    for (let i = 0; i < 8; i++) bridgeX = river(roadEW(bridgeX));
    const bridgeZ = roadEW(bridgeX);
    let grading = false;      // true once the crossing level is known
    let crossingY = 0;
    // sample both banks without grading, average them, then grade the crossing to that height
    crossingY = (rawHeight(bridgeX - BRIDGE_HALF - 2, bridgeZ) + rawHeight(bridgeX + BRIDGE_HALF + 2, bridgeZ)) / 2;
    crossingY = Math.max(crossingY, WATER_LEVEL + 0.95);
    grading = true;
    const bridgeY = crossingY;

    // ---- objects ------------------------------------------------------------
    const LEAF_ASSETS = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3'];
    const PINE_ASSETS = ['Pine_1', 'Pine_2'];
    const ROCK_ASSETS = ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'];

    function makeObj(id, kind, asset, x, z, rotation, sc, extra, y) {
      const base = { id, kind, asset, x, z, y: y === undefined ? height(x, z) : y, rotation: rotation || 0, scale: sc || 1 };
      if (extra) Object.assign(base, extra);
      const o = c.overrides[id];
      if (o && o.disabled) return null;
      const p = Object.assign({}, base, o);
      if (o && (o.x !== undefined || o.z !== undefined) && o.y === undefined) p.y = height(p.x, p.z);
      return p;
    }

    // --- Hollowmere: houses fronting the streets, the square and its lamps ---
    let townCache = null;
    function townObjects() {
      if (townCache) return townCache;
      const rand = rng(s);
      const out = [];
      const add = (id, kind, asset, x, z, rotation, sc, extra) => {
        const p = makeObj(id, kind, asset, x, z, rotation, sc, extra);
        if (p) out.push(p);
        return p;
      };
      const plots = [];
      const push = (x, z, rotation) => {
        if (Math.hypot(x, z) < PLAZA_RADIUS + 2.5) return;      // keep the square clear
        if (Math.hypot(x, z) > TOWN_RADIUS - 4) return;
        const ri = roadInfo(x, z);
        if (ri.dist < ri.width * 0.5 + 3.0) return;
        plots.push([x, z, rotation]);
      };
      for (let x = -39; x <= 39; x += 8.6) { push(x, -6.9, 0); push(x, 6.9, 180); }
      for (let z = -39; z <= 39; z += 8.6) { push(-6.4, z, 90); push(6.4, z, -90); }
      for (let x = -34; x <= 34; x += 8.6) { push(x, 26 - 5.4, 0); push(x, 26 + 5.4, 180); }
      for (let x = -26; x <= 26; x += 13) { push(x, -16.5, 0); push(x, 16.5, 180); }

      for (let i = plots.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = plots[i]; plots[i] = plots[j]; plots[j] = tmp;
      }

      let houseIndex = 0;
      for (const [x, z, rotation] of plots) {
        if (houseIndex >= c.houseCount) break;
        const width = 4.4 + (rand() < 0.3 ? 1.2 : 0);
        const depth = 4.2;
        const id = 'house-' + String(houseIndex + 1).padStart(2, '0');
        const tint = {
          wall: 0.92 + rand() * 0.16,
          roofHue: [0.82 + rand() * 0.34, 0.86 + rand() * 0.3, 0.8 + rand() * 0.28]
        };
        const p = add(id, 'building', 'house', x, z, rotation, 1, {
          width, depth, storeys: rand() < 0.18 ? 2 : 1, tint, site: 'Hollowmere'
        });
        if (!p) continue;
        houseIndex++;
      }

      // the square: well in the middle, lanterns ringing it between the road mouths
      add('market-well', 'prop', 'well', 0, 0, 0, 1.15);
      for (let i = 0; i < 8; i++) {
        const t = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const r = 12.6;
        const x = Math.cos(t) * r, z = Math.sin(t) * r;
        add('lamp-' + i, 'prop', 'lamp', x, z, (t * 180) / Math.PI + 180, 1.7);
      }

      // The Fallen Ring: the fixed ruin on its plateau west of town
      ruinObjectsInto(add, FIXED_RUIN, 'ruin');
      townCache = out;
      return out;
    }

    function ruinObjectsInto(add, site, prefix) {
      const tag = site.fixed ? prefix : 'ruin-' + site.gx + 'x' + site.gz;
      const rand = rng((hash(s ^ 0x9a1c, site.gx || 5, site.gz || 3) * 4294967296) >>> 0);
      const count = 10;
      const inner = site.variant === 1;
      for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 2 + (inner ? 0.2 : 0);
        const r = (inner ? 11 : 9.5) + (rand() - 0.5) * 1.2;
        const x = site.x + Math.cos(t) * r, z = site.z + Math.sin(t) * r;
        add(tag + '-wall-' + i, 'ruin', 'Wall_Plaster_Straight', x, z, (t * 180) / Math.PI + 90, 1.15,
          { sink: rand() * 0.9, tilt: (rand() - 0.5) * 12, site: site.name });
      }
      if (inner) {
        for (let i = 0; i < 4; i++) {
          const t = (i / 4) * Math.PI * 2 + 0.7;
          add(tag + '-stone-' + i, 'ruin', 'Rock_Medium_1', site.x + Math.cos(t) * 4.2, site.z + Math.sin(t) * 4.2,
            rand() * 360, 1.6, { sink: 0.3, site: site.name });
        }
      }
      add(tag + '-altar', 'ruin', 'well', site.x, site.z, 0, 0.9, { sink: 0.6, site: site.name });
    }

    // --- hamlets: a dirt lane with cottages on both sides ---------------------
    const hamletObjCache = new Map();
    function hamletObjects(site) {
      const key = site.gx + ',' + site.gz;
      if (hamletObjCache.has(key)) return hamletObjCache.get(key);
      const rand = rng((hash(s ^ 0x33a1, site.gx, site.gz) * 4294967296) >>> 0);
      const out = [];
      const tag = 'ham-' + site.gx + 'x' + site.gz;
      const add = (id, kind, asset, x, z, rotation, sc, extra) => {
        const p = makeObj(id, kind, asset, x, z, rotation, sc, extra);
        if (p) out.push(p);
        return p;
      };
      let n = 0;
      for (let x = -18; x <= 18; x += 7.2) {
        for (const side of [-1, 1]) {
          const width = 4.4 + (rand() < 0.3 ? 1.2 : 0);
          const two = rand() < 0.2;
          const wall = 0.9 + rand() * 0.2;
          const roof = [0.8 + rand() * 0.36, 0.84 + rand() * 0.3, 0.78 + rand() * 0.3];
          if (rand() < 0.24) continue;
          const hx = site.x + x + (rand() - 0.5) * 1.0;
          const hz = site.z + side * 5.6;
          add(tag + '-house-' + n, 'building', 'house', hx, hz, side < 0 ? 0 : 180, 1, {
            width, depth: 4.2, storeys: two ? 2 : 1, tint: { wall, roofHue: roof }, site: site.name
          });
          n++;
        }
      }
      add(tag + '-well', 'prop', 'well', site.x + 23.4, site.z + 0.2, 0, 1.0, { site: site.name });
      for (const sx of [-1, 1]) {
        add(tag + '-lamp-a' + sx, 'prop', 'lamp', site.x + sx * 20.5, site.z - 2.3, 180, 1.4, { site: site.name });
        add(tag + '-lamp-b' + sx, 'prop', 'lamp', site.x + sx * 20.5, site.z + 2.3, 0, 1.4, { site: site.name });
      }
      hamletObjCache.set(key, out);
      return out;
    }

    const ruinObjCache = new Map();
    function ruinObjects(site) {
      if (site.fixed) {
        const out = [];
        ruinObjectsInto((id, kind, asset, x, z, rot, sc, extra) => {
          const p = makeObj(id, kind, asset, x, z, rot, sc, extra);
          if (p) out.push(p);
        }, site, 'ruin');
        return out;
      }
      const key = site.gx + ',' + site.gz;
      if (ruinObjCache.has(key)) return ruinObjCache.get(key);
      const out = [];
      ruinObjectsInto((id, kind, asset, x, z, rot, sc, extra) => {
        const p = makeObj(id, kind, asset, x, z, rot, sc, extra);
        if (p) out.push(p);
      }, site, 'ruin');
      ruinObjCache.set(key, out);
      return out;
    }

    // Should wild scatter stay out of this point?
    function wildBlocked(x, z) {
      if (Math.hypot(x, z) < TOWN_RADIUS + 7) return true;
      const hs = nearestHamlet(x, z);
      if (hs && Math.hypot(x - hs.x, z - hs.z) < hs.radius + 5) return true;
      const rs = nearestRuin(x, z);
      if (rs && Math.hypot(x - rs.x, z - rs.z) < rs.radius + 7) return true;
      const ri = roadInfo(x, z);
      if (ri.dist < ri.width * 0.5 + 1.8) return true;
      if (riverDist(x, z) < 8.5) return true;
      return false;
    }

    // Deterministic scatter inside one chunk: forests, rocks, bushes by biome.
    function scatterChunk(cx, cz, x0, z0, biome, out) {
      const rand = rng((Math.imul(s ^ 0x51ed, 2654435761) ^ Math.imul(cx + 7919, 73856093) ^ Math.imul(cz - 104729, 19349663)) >>> 0);
      const dens = (0.62 + 0.76 * noise(s + 13, x0 / 96, z0 / 96)) * (0.85 + 0.3 * hash(s ^ 0x2f, cx, cz));
      if (biome.id === 'town') return;
      const used = [];
      const tryPlace = (kind, count, pick, minGap, accept) => {
        let placed = 0;
        const tries = Math.max(10, Math.ceil(count * 7 + 12));
        for (let i = 0; i < tries && placed < count; i++) {
          const x = x0 + 1.8 + rand() * (CHUNK - 3.6);
          const z = z0 + 1.8 + rand() * (CHUNK - 3.6);
          const asset = pick();
          const rot = rand() * 360, sc = mix(0.82, 1.35, rand());
          if (wildBlocked(x, z)) continue;
          if (accept && !accept(x, z)) continue;
          let crowd = false;
          for (let u = 0; u < used.length; u++) {
            if (Math.hypot(x - used[u][0], z - used[u][1]) < minGap) { crowd = true; break; }
          }
          if (crowd) continue;
          const o = makeObj('w-' + cx + '-' + cz + '-' + kind + '-' + placed, kind, asset, x, z, rot, sc,
            kind === 'tree' ? { biome: biome.id } : null);
          if (o) out.push(o);
          used.push([x, z]);
          placed++;
        }
      };
      tryPlace('tree', Math.round(biome.tree * dens), () => {
        const list = rand() < biome.conifer ? PINE_ASSETS : LEAF_ASSETS;
        return list[Math.floor(rand() * list.length)];
      }, 2.9, (x, z) => surface(x, z) === 'organic' && slope(x, z) < 0.5);
      tryPlace('rock', Math.round(biome.rock * (0.55 + 0.9 * noise(s + 17, x0 / 70, z0 / 70))),
        () => ROCK_ASSETS[Math.floor(rand() * ROCK_ASSETS.length)], 2.7,
        (x, z) => slope(x, z) > 0.12 || rand() < 0.3);
      tryPlace('bush', Math.round(biome.bush * dens),
        () => (rand() < 0.3 ? 'Bush_Common_Flowers' : 'Bush_Common'), 2.2,
        (x, z) => { const sf = surface(x, z); return sf === 'organic' || sf === 'mud'; });
    }

    // ---- biome + region naming (after sampling helpers, used by chunkData) ----

    // ---- chunk records (cached; pure data shared by logic and renderer) ------
    const chunkCache = new Map();
    function chunkData(cx, cz) {
      const key = cx + ',' + cz;
      let ch = chunkCache.get(key);
      if (ch) return ch;
      const x0 = cx * CHUNK, z0 = cz * CHUNK;
      const grid = sampleGrid(cx, cz);
      const biome = biomeAt(x0 + CHUNK / 2, z0 + CHUNK / 2);
      const objects = [], markers = [];
      const seen = new Set();
      const inChunk = (x, z) => x >= x0 && x < x0 + CHUNK && z >= z0 && z < z0 + CHUNK;
      const put = (o) => {
        if (o && inChunk(o.x, o.z) && !seen.has(o.id)) { seen.add(o.id); objects.push(o); }
      };

      for (const o of townObjects()) put(o);
      if (inChunk(0, 0)) markers.push({ id: 'hollowmere', label: 'Hollowmere', kind: 'town', x: 0, z: 0, radius: TOWN_RADIUS });
      if (inChunk(FIXED_RUIN.x, FIXED_RUIN.z)) {
        markers.push({ id: FIXED_RUIN.id, label: FIXED_RUIN.name, kind: 'ruins', x: FIXED_RUIN.x, z: FIXED_RUIN.z, radius: FIXED_RUIN.radius });
      }

      const cgx = Math.floor((x0 + CHUNK / 2) / HAMLET_CELL), cgz = Math.floor((z0 + CHUNK / 2) / HAMLET_CELL);
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const hs = hamletInCell(cgx + i, cgz + j);
          if (!hs) continue;
          for (const o of hamletObjects(hs)) put(o);
          if (inChunk(hs.x, hs.z)) {
            markers.push({ id: 'hamlet-' + hs.gx + 'x' + hs.gz, label: hs.name, kind: 'hamlet', x: hs.x, z: hs.z, radius: hs.radius });
          }
        }
      }
      const rgx = Math.floor((x0 + CHUNK / 2) / RUIN_CELL), rgz = Math.floor((z0 + CHUNK / 2) / RUIN_CELL);
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const rs = ruinInCell(rgx + i, rgz + j);
          if (!rs) continue;
          for (const o of ruinObjects(rs)) put(o);
          if (inChunk(rs.x, rs.z)) {
            markers.push({ id: 'ruin-' + rs.gx + 'x' + rs.gz, label: rs.name, kind: 'ruins', x: rs.x, z: rs.z, radius: rs.radius });
          }
        }
      }

      scatterChunk(cx, cz, x0, z0, biome, objects);

      ch = { key, cx, cz, x0, z0, biome, grid, objects, markers };
      if (chunkCache.size > 1600) chunkCache.delete(chunkCache.keys().next().value);
      chunkCache.set(key, ch);
      return ch;
    }

    // Dirt lanes of any hamlet that cross this chunk (clipped to the chunk rect).
    function lanesForChunk(cx, cz) {
      const x0 = cx * CHUNK, x1 = x0 + CHUNK, z0 = cz * CHUNK, z1 = z0 + CHUNK;
      const out = [];
      const cgx = Math.floor((x0 + CHUNK / 2) / HAMLET_CELL), cgz = Math.floor((z0 + CHUNK / 2) / HAMLET_CELL);
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const hs = hamletInCell(cgx + i, cgz + j);
          if (!hs) continue;
          if (hs.z < z0 - 4 || hs.z > z1 + 4) continue;
          const a = Math.max(hs.x - 22, x0), b = Math.min(hs.x + 22, x1);
          if (b - a < 0.5) continue;
          out.push({ id: 'lane-' + hs.gx + 'x' + hs.gz, a: [a, hs.z], b: [b, hs.z], width: 3.6, surface: 'dirt' });
        }
      }
      return out;
    }

    // ---- streaming: which chunks are "live" in world.objects / world.markers ----
    const objects = [];
    const markers = [];
    const active = new Map();           // 'cx,cz' → { cx, cz }
    const streamRadius = c.radius === undefined ? 2 : c.radius;
    let lastFocus = { x: 2, z: -58 };

    function addChunk(cx, cz) {
      const key = cx + ',' + cz;
      if (active.has(key)) return null;
      const ch = chunkData(cx, cz);
      for (const o of ch.objects) objects.push(o);
      for (const m of ch.markers) markers.push(m);
      active.set(key, { cx, cz });
      return ch;
    }

    function removeChunk(cx, cz) {
      const key = cx + ',' + cz;
      if (!active.has(key)) return null;
      const ch = chunkData(cx, cz);
      const ids = new Set(), mids = new Set();
      for (const o of ch.objects) ids.add(o.id);
      for (const m of ch.markers) mids.add(m.id);
      for (let i = objects.length - 1; i >= 0; i--) if (ids.has(objects[i].id)) objects.splice(i, 1);
      for (let i = markers.length - 1; i >= 0; i--) if (mids.has(markers[i].id)) markers.splice(i, 1);
      active.delete(key);
      return ch;
    }

    // Keep a (2r+1)^2 square of chunks loaded around x,z, nearest first.
    function update(x, z, radius) {
      const r = radius === undefined ? streamRadius : radius;
      lastFocus = { x, z, r };
      const pcx = Math.floor(x / CHUNK), pcz = Math.floor(z / CHUNK);
      lastPCX = pcx; lastPCZ = pcz;
      const loaded = [], removed = [];
      streaming = true;
      try {
        for (const a of Array.from(active.values())) {
          if (Math.abs(a.cx - pcx) > r || Math.abs(a.cz - pcz) > r) {
            removeChunk(a.cx, a.cz);
            removed.push({ cx: a.cx, cz: a.cz });
          }
        }
        const offsets = [];
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) offsets.push([dx, dz, dx * dx + dz * dz]);
        offsets.sort((a, b) => a[2] - b[2]);
        for (const o of offsets) {
          const cx = pcx + o[0], cz = pcz + o[1];
          if (!active.has(cx + ',' + cz)) {
            addChunk(cx, cz);
            loaded.push({ cx, cz });
          }
        }
      } finally {
        streaming = false;
      }
      return { loaded, removed, active: active.size, objects: objects.length };
    }

    // Drop cached chunk records (after an override changes) and rebuild what is live.
    function reload() {
      streaming = true;
      try {
        for (const a of Array.from(active.values())) removeChunk(a.cx, a.cz);
        chunkCache.clear();
        townCache = null;
        hamletObjCache.clear();
        ruinObjCache.clear();
      } finally {
        streaming = false;
      }
      return update(lastFocus.x, lastFocus.z, lastFocus.r);
    }

    const spawn = { x: 2, z: -58, y: height(2, -58) + 0.1, yaw: 0 };
    const town = {
      name: 'Hollowmere', center: { x: 0, z: 0 }, radius: TOWN_RADIUS, plazaRadius: PLAZA_RADIUS,
      plazaY: height(0, 0), lanes: townLanes
    };

    const world = {
      config: c, seed: c.seed, waterLevel: WATER_LEVEL,
      chunkSize: CHUNK, grid: GRID, step: STEP, half: Infinity, size: Infinity,
      river, riverDist, roadEW, roadNS, roadInfo, roadDist, surface,
      height, normal, slope, sampledHeight: height,
      biomeAt, regionAt, regionInCell, macroHeight, nearestHamlet, nearestRuin,
      bridge: { id: 'river-bridge', x: bridgeX, z: bridgeZ, y: bridgeY, width: 7, length: BRIDGE_HALF * 2 },
      town, ruin: { x: FIXED_RUIN.x, z: FIXED_RUIN.z, radius: FIXED_RUIN.radius, name: FIXED_RUIN.name },
      spawn,
      roads: [
        { id: 'great-east', name: 'The King\'s Reach', surface: 'cobblestone', width: 7, kind: 'ew', at: roadEW, along: 'x' },
        { id: 'great-north', name: 'The North Way', surface: 'cobblestone', width: 6, kind: 'ns', at: roadNS, along: 'z' },
        { id: 'market-lane', name: 'Market Lane', surface: 'cobblestone', width: 4.2, kind: 'lane', points: [townLanes[0].a, townLanes[0].b] }
      ],
      objects, markers, active, chunkSizeM: CHUNK,
      stride: CHUNK,
      chunkData, sampleGrid, lanesForChunk, update, reload, invalidate: reload,
      chunkOf: (x, z) => ({ cx: Math.floor(x / CHUNK), cz: Math.floor(z / CHUNK) }),
      // terrain grid helpers for the renderer
      chunkCount: () => active.size
    };

    autoStream = c.auto !== false;
    update(spawn.x, spawn.z);
    return world;
  }

  function generate(options) {
    return create(options);
  }

  return { create, generate, defaults, seedFromText, CHUNK, STEP, GRID, WATER_LEVEL, BIOMES };
});
