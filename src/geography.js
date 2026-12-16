/*
 * Vaelwyn geography — the finite, wrapping world.
 *
 * The world is a torus of SIZE x SIZE metres (SIZE / 5.2 m/s = 12.03 real hours
 * of walking, so the far side is 6.01 hours away in either direction). Every
 * function here is a pure function of (seed, world position): nothing is stored
 * across sessions, every player on every device derives the same continents,
 * coastlines, biomes, settlement sites and roads.
 *
 * Coordinates are centred on Hollowmere: x, z run in [-HALF, HALF). Anything
 * outside is wrapped in by the exported helpers, so all features are periodic
 * and the seam (x = +-HALF, z = +-HALF) is just more world.
 *
 * Engine-free: runs in the browser (globalThis.VaelwynGeography) and in node
 * (module.exports) for the rule tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynGeography = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);

  const CHUNK = 64;
  const WALK_SPEED = 5.2;                       // metres per second, normal walking pace
  const CHUNKS_PER_SIDE = 3520;                 // 3520 * 64 = 225,280 m
  const SIZE = CHUNK * CHUNKS_PER_SIDE;
  const HALF = SIZE / 2;                        // 112,640 m
  const CELL = 1024;                            // settlement lattice cell (metres)
  const NCELLS = SIZE / CELL;                   // 220 cells per side -> exact tiling
  const WATER_LEVEL = -0.62;
  const WALK_HOURS = SIZE / WALK_SPEED / 3600;  // 12.03 h around, 6.01 h to the far side
  const HOME_CLEAR = 3100;                      // global sites/roads stay out of the hand-built home region
  const HOME_KEEP = 2800;                       // local terrain is untouched inside this radius
  const HOME_BLEND = 1800;                      // and blends into the continental terrain over this distance

  function hash(seed, x, z) {
    let n = (seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263)) >>> 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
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

  // ---- torus helpers -------------------------------------------------------
  function wrap(v) {
    let r = (v + HALF) % SIZE;
    if (r < 0) r += SIZE;
    return r - HALF;
  }
  // signed shortest offset from `from` to `to` (in (-HALF, HALF])
  function wrapDelta(from, to) {
    let d = (to - from) % SIZE;
    if (d > HALF) d -= SIZE;
    else if (d < -HALF) d += SIZE;
    return d;
  }
  const dx = (from, to) => wrapDelta(from, to);
  const dz = (from, to) => wrapDelta(from, to);
  function distance(ax, az, bx, bz) {
    return Math.hypot(wrapDelta(ax, bx), wrapDelta(az, bz));
  }
  // chunk index in [-CHUNKS_PER_SIDE/2, CHUNKS_PER_SIDE/2)
  function wrapChunk(c) {
    let r = (c + CHUNKS_PER_SIDE / 2) % CHUNKS_PER_SIDE;
    if (r < 0) r += CHUNKS_PER_SIDE;
    return r - CHUNKS_PER_SIDE / 2;
  }
  function chunkDelta(a, b) {
    let d = (a - b) % CHUNKS_PER_SIDE;
    if (d > CHUNKS_PER_SIDE / 2) d -= CHUNKS_PER_SIDE;
    else if (d < -CHUNKS_PER_SIDE / 2) d += CHUNKS_PER_SIDE;
    return d;
  }
  // settlement-lattice cell containing (x, z); cells are centred on multiples of CELL
  function wrapCell(c) {
    let r = (c + NCELLS / 2) % NCELLS;
    if (r < 0) r += NCELLS;
    return r - NCELLS / 2;
  }
  function cellOf(v) { return wrapCell(Math.floor(v / CELL + 0.5)); }
  const u01 = (x) => (wrap(x) + HALF) / SIZE;

  // ---- periodic value noise -----------------------------------------------
  // u, v are world-normalised coordinates in [0, 1); the lattice wraps every
  // `cells` points, so the field is periodic with period SIZE in both axes.
  function pnoise(seed, u, v, cells) {
    const fx = u * cells, fz = v * cells;
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = smoother(fx - i), tz = smoother(fz - j);
    const w = (k) => ((k % cells) + cells) % cells;
    const i0 = w(i), i1 = w(i + 1), j0 = w(j), j1 = w(j + 1);
    return mix(
      mix(hash(seed, i0, j0), hash(seed, i1, j0), tx),
      mix(hash(seed, i0, j1), hash(seed, i1, j1), tx),
      tz
    );
  }
  function pfbm(seed, u, v, cells, octaves, gain) {
    let amp = 1, sum = 0, norm = 0, c = cells;
    const g = gain === undefined ? 0.5 : gain;
    for (let o = 0; o < octaves; o++) {
      sum += amp * pnoise(seed + o * 101, u, v, c);
      norm += amp;
      amp *= g;
      c *= 2;
    }
    return sum / norm;
  }

  // ---- name tables ---------------------------------------------------------
  const A = ['Bram', 'Alder', 'Thistle', 'Ash', 'Oakh', 'Marl', 'Wen', 'Der', 'Fen', 'Harrow', 'Cald', 'Elm',
    'Rook', 'Sable', 'Tor', 'Dun', 'Mor', 'Gal', 'Lark', 'Elder', 'Briar', 'Crow', 'Dusk', 'Ever', 'Frost',
    'Glen', 'Hazel', 'Iron', 'Kestrel', 'Linden', 'Mist', 'Nettle', 'Orrin', 'Pike', 'Quill', 'Raven', 'Stone',
    'Tarn', 'Umber', 'Vale', 'Wold', 'Yew', 'Amber', 'Birch', 'Cinder', 'Dove', 'Ember', 'Flint', 'Gorse', 'Hollow'];
  const MID = ['', '', '', '', 'en', 'in', 'er', 'al', 'or', 'as', 'un', 'el'];
  const B = ['well', 'ford', 'mere', 'ton', 'by', 'combe', 'stead', 'wick', 'hollow', 'brook', 'field', 'moss',
    'dale', 'ridge', 'moor', 'shire', 'ham', 'ley', 'worth', 'bury', 'croft', 'gate', 'haven', 'mark'];
  const CITY_A = ['Aure', 'Valen', 'High', 'Kor', 'Mor', 'Silver', 'Thorn', 'Dawn', 'Elder', 'Onyx', 'Sol', 'Lumen',
    'Cael', 'Vesper', 'Regal', 'Iron', 'Gold', 'Storm', 'Crown', 'Ember'];
  const CITY_B = ['spire', 'haven', 'reach', 'hold', 'gate', 'crest', 'march', 'crown', 'watch', 'bastion', 'gard',
    'fell', 'port', 'hearth', 'wall'];
  const RUIN_ADJ = ['Silver', 'Grey', 'Mossy', 'Weeping', 'Hollow', 'Amber', 'Dusky', 'Windworn', 'Thistle',
    'Stony', 'Quiet', 'Bramble', 'Gilded', 'Frosted', 'Old', 'Sundered', 'Whispering', 'Cinder', 'Marrow', 'Long'];
  const RUIN_NOUN = ['Ring', 'Barrow', 'Standing Stones', 'Vault', 'Watch', 'Cairn', 'Arch', 'Circle', 'Temple', 'Keep'];
  const INN_NOUN = ['Hart', 'Boar', 'Lantern', 'Wheel', 'Crown', 'Fox', 'Hound', 'Kettle', 'Bell', 'Bridge', 'Sheaf', 'Flagon'];
  const ROAD_NOUN = ['Road', 'Way', 'Reach', 'Trail', 'March', 'Track'];
  const REALM_A = ['Kor', 'Elar', 'Dusk', 'Thal', 'Vor', 'Sable', 'Ily', 'Grim', 'Aure', 'Mor', 'Cael', 'Nym',
    'Orn', 'Syl', 'Dra', 'Fen'];
  const REALM_B = ['vath', 'ion', 'mere', 'yra', 'heim', 'reach', 'thys', 'hold', 'graven', 'moria', 'dorn', 'lune',
    'sara', 'vald', 'rune', 'tir'];
  const DEMON_A = ['Mal', 'Vrak', 'Mor', 'Ash', 'Dus', 'Gor', 'Nyx', 'Bael', 'Khar', 'Zul', 'Ruv', 'Ith'];
  const DEMON_B = ['goroth', 'harrow', 'moor', 'graave', 'drakor', 'thul', 'zir', 'nok', 'vaash', 'rend', 'mor', 'gath'];

  function pick(list, h) { return list[Math.min(list.length - 1, Math.floor(h * list.length))]; }

  // "Hollowhollow" / "Crowncrown" style names: a repeated syllable at the end
  const DOUBLED_END = /([a-z]{3,})\1$/;
  function villageName(h1, h2, h3) {
    const a = pick(A, h1) + pick(MID, h2);
    const i = Math.min(B.length - 1, Math.floor(h3 * B.length));
    for (let n = 0; n < B.length; n++) {
      const cand = B[(i + n) % B.length];
      if (!DOUBLED_END.test((a + cand).toLowerCase())) return a + cand;
    }
    return a + B[i];
  }
  function cityName(h1, h2, h3) {
    const a = pick(CITY_A, h1);
    const i = Math.min(CITY_B.length - 1, Math.floor(h2 * CITY_B.length));
    let b = CITY_B[i];
    for (let n = 0; n < CITY_B.length; n++) {
      const cand = CITY_B[(i + n) % CITY_B.length];
      if (!DOUBLED_END.test((a + cand).toLowerCase())) { b = cand; break; }
    }
    let out = a + b;
    if (h3 > 0.72) {
      const j = Math.min(CITY_B.length - 1, Math.floor(((h3 * 7) % 1) * CITY_B.length));
      for (let n = 0; n < CITY_B.length; n++) {
        const cand = CITY_B[(j + n) % CITY_B.length];
        if (cand !== b && !DOUBLED_END.test((out + cand).toLowerCase())) { out += cand; break; }
      }
    }
    return out;
  }

  // ---- biomes --------------------------------------------------------------
  const PALETTE = {
    ocean:   { id: 'ocean',   label: 'the open sea',      tree: 0,  conifer: 0,    rock: 0,  bush: 0,  grass: [0.32, 0.43, 0.42] },
    beach:   { id: 'beach',   label: 'the shore',         tree: 1,  conifer: 0,    rock: 2,  bush: 2,  grass: [0.72, 0.66, 0.48] },
    meadow:  { id: 'meadow',  label: 'the wide plains',   tree: 7,  conifer: 0.12, rock: 5,  bush: 9,  grass: [0.42, 0.58, 0.26] },
    woodland:{ id: 'woodland',label: 'the deep woods',    tree: 36, conifer: 0.22, rock: 4,  bush: 8,  grass: [0.30, 0.49, 0.22] },
    pinewood:{ id: 'pinewood',label: 'the pine woods',    tree: 32, conifer: 0.86, rock: 7,  bush: 5,  grass: [0.27, 0.43, 0.24] },
    wetland: { id: 'wetland', label: 'the wetlands',      tree: 13, conifer: 0.1,  rock: 2,  bush: 12, grass: [0.30, 0.46, 0.25] },
    highland:{ id: 'highland',label: 'the highlands',     tree: 9,  conifer: 0.9,  rock: 16, bush: 3,  grass: [0.44, 0.47, 0.32] },
    desert:  { id: 'desert',  label: 'the desert',        tree: 1,  conifer: 0,    rock: 7,  bush: 3,  grass: [0.71, 0.60, 0.36] },
    snowy:   { id: 'snowy',   label: 'the snowfields',    tree: 8,  conifer: 0.72, rock: 7,  bush: 2,  grass: [0.76, 0.82, 0.86] },
    swamp:   { id: 'swamp',   label: 'the swamp',         tree: 22, conifer: 0.05, rock: 1,  bush: 16, grass: [0.23, 0.35, 0.22] },
    demon:   { id: 'demon',   label: 'the Demon Realm',   tree: 9,  conifer: 0.55, rock: 18, bush: 5,  grass: [0.27, 0.15, 0.16] }
  };

  // Demon Realm difficulty modifiers. Configurable through world options
  // (`demonModifiers`); neutral = 1 for every other continent.
  const DEMON_MODIFIERS = {
    health: 2.2,        // enemy health multiplier
    damage: 1.8,        // enemy damage multiplier
    speed: 1.35,        // enemy movement speed multiplier
    detection: 1.8,     // how far enemies notice the player
    spawnDensity: 2.4,  // enemy spawn count multiplier
    aggression: 1.6,    // shorter attack/pursuit hesitation
    magic: 1.7          // enemy spell power multiplier
  };
  const NEUTRAL_MODIFIERS = { health: 1, damage: 1, speed: 1, detection: 1, spawnDensity: 1, aggression: 1, magic: 1 };

  const KINDS = {
    home:              { radius: 48, safe: true,  waypoint: true,  tier: 3, inhabited: true },
    village:           { radius: 34, safe: true,  waypoint: true,  tier: 1, inhabited: true },
    town:              { radius: 52, safe: true,  waypoint: true,  tier: 2, inhabited: true },
    city:              { radius: 78, safe: true,  waypoint: true,  tier: 3, inhabited: true },
    inn:               { radius: 17, safe: true,  waypoint: false, tier: 1, inhabited: true },
    abandoned_village: { radius: 32, safe: false, waypoint: false, tier: 1, abandoned: true },
    abandoned_town:    { radius: 48, safe: false, waypoint: false, tier: 2, abandoned: true },
    ruin:              { radius: 16, safe: false, waypoint: false, tier: 0, abandoned: true, ruin: true }
  };
  const SITE_LABELS = {
    home: 'town', village: 'village', town: 'town', city: 'city', inn: 'inn',
    abandoned_village: 'abandoned village', abandoned_town: 'abandoned town', ruin: 'ruins'
  };

  function create(options) {
    const opts = options || {};
    if (!Number.isInteger(opts.seed)) throw Error('Use an integer seed.');
    const s = opts.seed >>> 0;
    const demonMods = Object.assign({}, DEMON_MODIFIERS, opts.demonModifiers || {});

    // ---- five continents on the torus --------------------------------------
    // Home (Vaelwyn) sits at the centre of the coordinate system; the other
    // four are spread through the quadrants, each with a seeded jitter/radius.
    const spots = [[0.2, 0.22], [0.82, 0.2], [0.2, 0.8], [0.8, 0.8]];
    const demonIndex = 1 + Math.floor(hash(s ^ 0xde3a, 7, 13) * 4); // one of the four outer continents
    const usedNames = new Set(['Vaelwyn']);
    function realmName(i, demon) {
      for (let t = 0; t < 8; t++) {
        const a = pick(demon ? DEMON_A : REALM_A, hash(s ^ 0x9e11, i * 5 + t, 3 + i));
        const b = pick(demon ? DEMON_B : REALM_B, hash(s ^ 0x4c2b, 11 + i, i * 7 + t * 3 + 1));
        const nm = a + b;
        if (!usedNames.has(nm)) { usedNames.add(nm); return nm; }
      }
      return (demon ? 'Demon' : 'Realm') + ' ' + (i + 1);
    }
    const continents = [
      { index: 0, name: 'Vaelwyn', home: true, demon: false, u: 0.5, v: 0.5, radius: 0.152 }
    ];
    for (let i = 0; i < 4; i++) {
      const k = i + 1;
      const u = spots[i][0] + (hash(s ^ 0x11a, k, 3) - 0.5) * 0.055;
      const v = spots[i][1] + (hash(s ^ 0x22b, 5, k) - 0.5) * 0.055;
      const radius = 0.108 + hash(s ^ 0x33c, k, 9) * 0.042;
      continents.push({ index: k, name: realmName(k, k === demonIndex), home: false, demon: k === demonIndex, u, v, radius });
    }
    for (const c of continents) c.fieldSeed = (s * 7 + c.index * 977 + 17) >>> 0;

    function continentDistance(c, u, v) {
      let du = (u - c.u) % 1; if (du > 0.5) du -= 1; else if (du < -0.5) du += 1;
      let dv = (v - c.v) % 1; if (dv > 0.5) dv -= 1; else if (dv < -0.5) dv += 1;
      return Math.hypot(du, dv);
    }

    // Landness: > 0.04 is land, <= 0 is open ocean. Five continents plus a
    // high-frequency island field. Positive everywhere inside a landmass.
    function landnessU(u, v) {
      let best = -1, idx = 0;
      for (let i = 0; i < continents.length; i++) {
        const c = continents[i];
        const d = continentDistance(c, u, v);
        if (d > c.radius + 0.14) continue;
        const n = pfbm(c.fieldSeed, u, v, 20, 3, 0.5) - 0.5;
        const q = (c.radius - d) * 7.5 + n * 1.35;
        if (q > best) { best = q; idx = i; }
      }
      // scattered islands (periodic 110-cell noise; 110 divides NCELLS)
      const isl = pfbm(s ^ 0x15f3, u, v, 110, 2, 0.5) - 0.655;
      const qi = isl * 5.2;
      if (qi > best) {
        best = qi;
        let nearD = 9, nearI = 0;   // islands belong to the nearest continent's realm
        for (let i = 0; i < continents.length; i++) {
          const d = continentDistance(continents[i], u, v);
          if (d < nearD) { nearD = d; nearI = i; }
        }
        idx = nearI;
      }
      return { value: best, continent: idx };
    }
    function landness(x, z) { return landnessU(u01(x), u01(z)); }

    function continentAt(x, z) {
      const L = landness(x, z);
      const c = continents[L.continent];
      return {
        index: c.index, name: c.name, demon: c.demon, home: c.home,
        land: L.value > 0.04, landness: L.value
      };
    }

    // ---- global terrain ----------------------------------------------------
    function climateU(u, v) {
      const temp = pfbm(s ^ 0x7e31, u, v, 9, 3, 0.5);
      const moist = pfbm(s ^ 0x3c57, u, v, 11, 3, 0.5);
      return { temp, moist };
    }

    // Height without settlement shelves (so site floors can be measured on it).
    function farHeightU(u, v, L, cont) {
      L = L === undefined ? landnessU(u, v) : L;
      cont = cont || continents[L.continent];
      const val = L.value;
      if (val <= 0.04) {
        let sea = WATER_LEVEL + 0.02 + (val - 0.04) * 55;
        if (sea < -24) sea = -24 + (sea + 24) * 0.04;
        return sea;
      }
      const lt = smooth(clamp((val - 0.04) / 0.10, 0, 1));
      let h = WATER_LEVEL + 0.02 + 3.8 * lt + Math.max(0, val - 0.18) * 11;
      const hillAmp = 0.7 + 5.2 * lt;
      h += (pfbm(s ^ 0x4b21, u, v, 40, 3, 0.5) - 0.5) * 2 * hillAmp;

      // mountain ranges where a slow mask allows
      const mMask = smooth(clamp((pfbm(s ^ 0x6d03, u, v, 13, 2, 0.5) - 0.555) / 0.13, 0, 1));
      const ridge = clamp(1 - Math.abs(2 * pfbm(s ^ 0x6f17, u, v, 46, 2, 0.5) - 1), 0, 1);
      h += mMask * lt * (3.5 + 46 * Math.pow(ridge, 2.2));

      // lakes: broad low basins
      const lakeN = pfbm(s ^ 0x1d05, u, v, 24, 2, 0.5);
      const lakeT = smooth(clamp((lakeN - 0.605) / 0.06, 0, 1)) * (1 - smooth(clamp((h - 4) / 10, 0, 1))) * lt;
      if (lakeT > 0.01) h = mix(h, WATER_LEVEL - 1.9, lakeT);

      // streams: narrow carved channels along the zero set of a noise field
      const ch = Math.abs(2 * pfbm(s ^ 0x7a33, u, v, 26, 2, 0.5) - 1);
      const stream = smooth(clamp((0.0065 - ch) / 0.0055, 0, 1)) * lt;
      if (stream > 0.01) h = mix(h, Math.min(h, WATER_LEVEL - 1.0), stream * 0.94);

      // the Demon Realm is jagged and broken
      if (cont.demon) {
        const jag = clamp(1 - Math.abs(2 * pfbm(s ^ 0xda77, u, v, 34, 2, 0.5) - 1), 0, 1);
        h += lt * (1.4 + 7.5 * Math.pow(jag, 2.5));
      }
      return h;
    }
    function farHeight(x, z) {
      const u = u01(x), v = u01(z);
      const L = landnessU(u, v);
      return farHeightU(u, v, L);
    }

    function farBiomeU(u, v, L, cont) {
      L = L || landnessU(u, v);
      cont = cont || continents[L.continent];
      const val = L.value;
      if (val <= 0.036) return PALETTE.ocean;
      if (cont.demon) return PALETTE.demon;
      if (val <= 0.058) return PALETTE.beach;
      const cl = climateU(u, v);
      const h = farHeightU(u, v, L, cont);
      if (h > 27) return PALETTE.highland;
      if (cl.temp < 0.418) return PALETTE.snowy;
      if (cl.temp > 0.558 && cl.moist < 0.50) return PALETTE.desert;
      if (cl.moist > 0.59 && h < 6) return PALETTE.swamp;
      if (h > 19) return PALETTE.highland;
      if (cl.temp < 0.485 && cl.moist > 0.485) return PALETTE.pinewood;
      if (cl.moist > 0.505) return PALETTE.woodland;
      return PALETTE.meadow;
    }
    function farBiomeAt(x, z) { return farBiomeU(u01(x), u01(z)); }

    // ---- settlement sites on a 1024 m lattice ------------------------------
    // Cells are indexed in [-110, 110); cell (cx, cz) is centred on (cx*1024, cz*1024).
    const siteCache = new Map();
    const HOME_SITE = {
      id: 'home-hollowmere', cx: 0, cz: 0, kind: 'home', label: 'town', x: 0, z: 0,
      radius: KINDS.home.radius, safe: true, waypoint: true, inhabited: true, abandoned: false,
      tier: 3, home: true, continent: 0, continentName: 'Vaelwyn', demon: false, floor: 0.5, wpId: 'wp-home-hollowmere'
    };
    function homeYield() { return { species: 0, ore: 0, arcane: 0 }; }

    function makeSiteName(kind, cx, cz) {
      const h1 = hash(s ^ 0x51c1, cx * 3 + 1, cz * 5 + 7);
      const h2 = hash(s ^ 0x52c2, cx * 7 + 2, cz * 3 + 11);
      const h3 = hash(s ^ 0x53c3, cx * 5 + 9, cz * 11 + 3);
      const h4 = hash(s ^ 0x54c4, cx + 17, cz + 23);
      if (kind === 'ruin') return 'The ' + pick(RUIN_ADJ, h1) + ' ' + pick(RUIN_NOUN, h2);
      if (kind === 'inn') return 'The ' + pick(RUIN_ADJ, h1) + ' ' + pick(INN_NOUN, h2) + ' Inn';
      if (kind === 'city') return cityName(h1, h2, h4);
      if (kind === 'abandoned_town' || kind === 'town') return villageName(h1, h3, h2);
      return villageName(h1, h2, h3);
    }

    function siteInCell(cx, cz) {
      cx = wrapCell(cx); cz = wrapCell(cz);
      const key = cx + ',' + cz;
      if (siteCache.has(key)) return siteCache.get(key);
      let site = null;
      if (cx === 0 && cz === 0) {
        site = HOME_SITE;
      } else if (hash(s ^ 0x51e7, cx, cz) < 0.68) {
        // jittered position inside the cell (cells tile the torus exactly)
        const x = wrap(cx * CELL + (hash(s ^ 0x61a1, cx, cz) - 0.5) * 640);
        const z = wrap(cz * CELL + (hash(s ^ 0x62b2, cx + 5, cz + 9) - 0.5) * 640);
        if (distance(0, 0, x, z) > HOME_CLEAR) {
          const u = u01(x), v = u01(z);
          const L = landnessU(u, v);
          if (L.value > 0.115) {
            const cont = continents[L.continent];
            const r = hash(s ^ 0x73c3, cx * 13 + 3, cz * 7 + 5);
            let kind;
            if (r < 0.30) kind = 'village';
            else if (r < 0.43) kind = 'town';
            else if (r < 0.475) kind = L.value > 0.24 ? 'city' : 'town';
            else if (r < 0.60) kind = 'abandoned_village';
            else if (r < 0.68) kind = 'abandoned_town';
            else if (r < 0.78) kind = 'ruin';
            else if (r < 0.84) kind = 'inn';
            else kind = null;
            if (kind) {
              const def = KINDS[kind];
              // a city cannot sit above the snowline or in a swamp
              if (kind === 'city') {
                const b = farBiomeU(u, v, L, cont);
                if (b.id === 'snowy' || b.id === 'swamp' || b.id === 'desert') kind = 'town';
              }
              const kd = KINDS[kind];
              const biome = farBiomeU(u, v, L, cont);
              site = {
                id: 'site-' + cx + 'x' + cz, cx, cz, x, z, kind, label: SITE_LABELS[kind],
                radius: kd.radius, safe: !!kd.safe, waypoint: !!kd.waypoint, inhabited: !!kd.inhabited,
                abandoned: !!kd.abandoned, ruin: !!kd.ruin, tier: kd.tier,
                continent: cont.index, continentName: cont.name, demon: cont.demon,
                biome: biome.id, name: makeSiteName(kind, cx, cz),
                wpId: kd.waypoint ? 'wp-' + cx + 'x' + cz : null,
                seed: (hash(s ^ 0x8a4d, cx * 11 + 1, cz * 17 + 3) * 4294967296) >>> 0
              };
            }
          }
        }
      }
      siteCache.set(key, site);
      return site;
    }

    // ---- roads: each site links to the next site east and south ------------
    const roadCache = new Map();  // per-cell link lists
    function siteLinks(site) {
      if (!site || site.home) return [];
      const key = site.cx + ',' + site.cz;
      if (roadCache.has(key)) return roadCache.get(key);
      const out = [];
      const east = neighbourSite(site, 1, 0);
      if (east) { const l = makeLink(site, east, 'east'); if (l) out.push(l); }
      const south = neighbourSite(site, 0, 1);
      if (south) { const l = makeLink(site, south, 'south'); if (l) out.push(l); }
      roadCache.set(key, out);
      return out;
    }
    function neighbourSite(site, dx, dz) {
      for (let step = 1; step <= 2; step++) {
        const c = siteInCell(site.cx + dx * step, site.cz + dz * step);
        if (c) return c;
      }
      return null;
    }
    function makeLink(a, b, dir) {
      const bx = a.x + wrapDelta(a.x, b.x);
      const bz = a.z + wrapDelta(a.z, b.z);
      const len = Math.hypot(bx - a.x, bz - a.z);
      if (len < 200 || len > 3300) return null;
      const h = hash(s ^ 0xbe11, a.cx * 2 + (dir === 'east' ? 0 : 1), a.cz * 2 + 5);
      const bend = (h - 0.5) * 0.42 * len;
      const nx = -(bz - a.z) / len, nz = (bx - a.x) / len;
      const cx = (a.x + bx) / 2 + nx * bend, czc = (a.z + bz) / 2 + nz * bend;
      const SEG = 8;
      const pts = [];
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG, w0 = (1 - t) * (1 - t), w1 = 2 * (1 - t) * t, w2 = t * t;
        pts.push([w0 * a.x + w1 * cx + w2 * bx, w0 * a.z + w1 * czc + w2 * bz]);
      }
      // must stay on land and outside the hand-built home region
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (distance(0, 0, wrap(p[0]), wrap(p[1])) < HOME_CLEAR + 160) return null;
        const L = landness(p[0], p[1]);
        if (L.value <= 0.075) return null;
        if (continents[L.continent].demon !== a.demon) return null;
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1];
      }
      const cobbled = a.tier >= 2 && b.tier >= 2;
      const width = cobbled ? 7 : 6;
      const name = 'the ' + pick(RUIN_ADJ, hash(s ^ 0x77f1, a.cx * 3 + (dir === 'east' ? 1 : 2), a.cz * 5 + 3)) +
        ' ' + pick(ROAD_NOUN, hash(s ^ 0x78f2, a.cx + 7, a.cz * 3 + 1));
      return {
        id: 'groad-' + a.cx + 'x' + a.cz + '-' + (dir === 'east' ? 'e' : 's'), name,
        from: { cx: a.cx, cz: a.cz, x: a.x, z: a.z }, to: { cx: b.cx, cz: b.cz, x: b.x, z: b.z },
        pts, length: len, width, surface: cobbled ? 'cobblestone' : 'dirt', dir,
        minX: minX - width, maxX: maxX + width, minZ: minZ - width, maxZ: maxZ + width
      };
    }

    function segDist2(px, pz, ax, az, bx, bz) {
      const vx = bx - ax, vz = bz - az;
      const l2 = vx * vx + vz * vz || 1;
      const t = clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1);
      const qx = ax + vx * t, qz = az + vz * t;
      return (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
    }

    // Nearest global road at a world point, or null when further than 70 m.
    function roadAt(x, z) {
      const cx = cellOf(x), cz = cellOf(z);
      let best = null, bestScore = Infinity;
      let bx = null, bz = null;
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          const site = siteInCell(cx + i, cz + j);
          if (!site || site.home) continue;
          const links = siteLinks(site);
          if (!links.length) continue;
          for (let li = 0; li < links.length; li++) {
            const L = links[li];
            const ax = L.pts[0][0], az = L.pts[0][1];
            // the point's image in this link's unwrapped frame (links are stored
            // around their own cell, possibly a world-width away from x, z)
            const px = ax + wrapDelta(ax, x), pz = az + wrapDelta(az, z);
            if (px < L.minX || px > L.maxX || pz < L.minZ || pz > L.maxZ) continue;
            let d2 = Infinity;
            const pts = L.pts;
            for (let k = 0; k < pts.length - 1; k++) {
              const d = segDist2(px, pz, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
              if (d < d2) d2 = d;
            }
            const d = Math.sqrt(d2);
            const score = d - L.width / 2;
            if (score < bestScore) {
              bestScore = score;
              best = { id: L.id, name: L.name, dist: d, width: L.width, surface: L.surface, kind: 'global', link: L };
            }
          }
        }
      }
      return best && best.dist < 70 ? best : null;
    }

    // ---- clipping a link polyline into a chunk (for the renderer) ----------
    function clipSeg(ax, az, bx, bz, x0, z0, x1, z1) {
      let t0 = 0, t1 = 1;
      const dxs = bx - ax, dzs = bz - az;
      const p = [-dxs, dxs, -dzs, dzs];
      const q = [ax - x0, x1 - ax, az - z0, z1 - az];
      for (let i = 0; i < 4; i++) {
        if (Math.abs(p[i]) < 1e-9) { if (q[i] < 0) return null; continue; }
        const r = q[i] / p[i];
        if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
        else { if (r < t0) return null; if (r < t1) t1 = r; }
      }
      if (t1 - t0 < 1e-5) return null;
      return [t0, t1];
    }

    function roadsForChunk(cx, cz) {
      const x0 = cx * CHUNK, z0 = cz * CHUNK, x1 = x0 + CHUNK, z1 = z0 + CHUNK;
      const mx = x0 + CHUNK / 2, mz = z0 + CHUNK / 2;
      const ccx = cellOf(mx), ccz = cellOf(mz);
      const out = [];
      const seen = new Set();
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          const site = siteInCell(ccx + i, ccz + j);
          if (!site || site.home) continue;
          const links = siteLinks(site);
          for (let li = 0; li < links.length; li++) {
            const L = links[li];
            if (seen.has(L.id)) continue;
            seen.add(L.id);
            const ax = L.pts[0][0], az = L.pts[0][1];
            // image of the polyline nearest to this chunk
            const ox = mx + wrapDelta(mx, ax), oz = mz + wrapDelta(mz, az);
            const sArr = [0];
            for (let k = 1; k < L.pts.length; k++) {
              sArr.push(sArr[k - 1] + Math.hypot(L.pts[k][0] - L.pts[k - 1][0], L.pts[k][1] - L.pts[k - 1][1]));
            }
            const pts = L.pts.map((p) => [ox + (p[0] - ax), oz + (p[1] - az)]);
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            for (const p of pts) { if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1]; }
            if (maxX < x0 - 6 || minX > x1 + 6 || maxZ < z0 - 6 || minZ > z1 + 6) continue;
            // Clip segment by segment to the exact chunk rect (no overlap with the
            // neighbour), merging contiguous pieces into polylines. Each point
            // carries its arc length s along the link so the paving texture lines
            // up across chunk borders, and each line remembers the neighbouring
            // unclipped vertices as lead/trail for matching end cross-sections.
            const lines = [];
            let cur = null;
            for (let k = 0; k < pts.length - 1; k++) {
              const a = pts[k], b = pts[k + 1];
              const cl = clipSeg(a[0], a[1], b[0], b[1], x0, z0, x1, z1);
              if (!cl) { cur = null; continue; }
              const mk = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, sArr[k] + (sArr[k + 1] - sArr[k]) * t];
              const pa = mk(cl[0]), pb = mk(cl[1]);
              const contiguous = cur && cl[0] < 1e-4 && Math.abs(cur.points[cur.points.length - 1][0] - pa[0]) < 1e-3 && Math.abs(cur.points[cur.points.length - 1][1] - pa[1]) < 1e-3;
              if (contiguous) {
                cur.points.push(pb);
              } else {
                const lead = cl[0] > 1e-4 ? [a[0], a[1]] : (k > 0 ? [pts[k - 1][0], pts[k - 1][1]] : null);
                cur = { points: [pa, pb], lead, trail: null };
                lines.push(cur);
              }
              if (cl[1] < 1 - 1e-4) {
                cur.trail = [b[0], b[1]];
                cur = null;
              }
            }
            for (const line of lines) {
              if (line.points.length < 2) continue;
              if (!line.trail) {
                const lastP = line.points[line.points.length - 1];
                for (let k = 0; k < pts.length - 1; k++) {
                  if (Math.abs(pts[k][0] - lastP[0]) < 1e-3 && Math.abs(pts[k][1] - lastP[1]) < 1e-3 && k + 1 < pts.length) {
                    line.trail = [pts[k + 1][0], pts[k + 1][1]];
                    break;
                  }
                }
              }
              out.push({ id: L.id, name: L.name, width: L.width, surface: L.surface, points: line.points, lead: line.lead, trail: line.trail });
            }
          }
        }
      }
      return out;
    }

    // ---- site queries --------------------------------------------------------
    function sitesNear(x, z, range) {
      const out = [];
      const r = Math.max(1, Math.ceil((range + 70) / CELL) + 1);
      const cx = cellOf(x), cz = cellOf(z);
      for (let j = -r; j <= r; j++) {
        for (let i = -r; i <= r; i++) {
          const site = siteInCell(cx + i, cz + j);
          if (!site) continue;
          const d = distance(x, z, site.x, site.z);
          if (d <= range + site.radius) out.push({ site, dist: d });
        }
      }
      out.sort((a, b) => a.dist - b.dist);
      return out;
    }
    function siteAt(x, z, extra) {
      const pad = extra === undefined ? 4 : extra;
      const near = sitesNear(x, z, 0);
      for (const n of near) if (n.dist <= n.site.radius + pad) return n.site;
      return null;
    }
    function nearestSite(x, z, extra) {
      const pad = extra === undefined ? 8 : extra;
      const cx = cellOf(x), cz = cellOf(z);
      let best = null, bestD = Infinity;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const site = siteInCell(cx + i, cz + j);
          if (!site) continue;
          const d = distance(x, z, site.x, site.z);
          if (d < bestD) { bestD = d; best = site; }
        }
      }
      return best && bestD <= best.radius + pad ? { site: best, dist: bestD } : null;
    }
    // nearest inhabited settlement (for no-spawn zones and regional laws)
    function safeSiteAt(x, z, extra) {
      const pad = extra === undefined ? 6 : extra;
      const cx = cellOf(x), cz = cellOf(z);
      let best = null, bestD = Infinity;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const site = siteInCell(cx + i, cz + j);
          if (!site || !site.safe) continue;
          const d = distance(x, z, site.x, site.z);
          if (d < bestD) { bestD = d; best = site; }
        }
      }
      return best && bestD <= best.radius + pad ? { site: best, dist: bestD } : null;
    }

    function difficultyAt(x, z) {
      const cont = continentAt(x, z);
      return cont.demon ? demonMods : NEUTRAL_MODIFIERS;
    }

    const api = {
      seed: opts.seed, SIZE, HALF, CHUNK, CHUNKS_PER_SIDE, NCELLS, CELL, WALK_SPEED, WALK_HOURS, WATER_LEVEL,
      HOME_KEEP, HOME_CLEAR, HOME_BLEND,
      wrap, wrapDelta, dx, dz, distance, wrapChunk, chunkDelta, wrapCell, cellOf, u01,
      pnoise, pfbm, hash, rng,
      continents, demonIndex, demonModifiers: demonMods,
      landness, continentAt, farHeight, farBiomeAt, farBiomeU, climateU, farHeightU,
      PALETTE, KINDS, SITE_LABELS,
      siteInCell, siteAt, nearestSite, safeSiteAt, sitesNear, siteLinks, roadsForChunk, roadAt,
      difficultyAt, homeSite: HOME_SITE
    };
    return api;
  }

  return { create, SIZE, HALF, CHUNK, CHUNKS_PER_SIDE, NCELLS, CELL, WALK_SPEED, WALK_HOURS, WATER_LEVEL,
    HOME_KEEP, HOME_CLEAR, HOME_BLEND, PALETTE, KINDS, DEMON_MODIFIERS, NEUTRAL_MODIFIERS };
});
