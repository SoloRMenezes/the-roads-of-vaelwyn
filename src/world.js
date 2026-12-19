/*
 * Vaelwyn open-world generator.
 * Finite, wrapping, chunked and deterministic: terrain, roads, settlements and scatter are
 * pure functions of (seed, x, z) on a torus (see src/geography.js for the size, the five
 * continents, biomes and global settlement lattice). A chunk is 64 m; its 17x17 height
 * grid (4 m cells) is shared by physics and the renderer. Near Hollowmere the original
 * hand-shaped valley (river, great roads, town, hamlets, ruins) is preserved, and it
 * blends into the continental terrain between 2.8 and 4.6 km from the origin.
 * `update()` streams nearby chunks (`active`) and a low-detail outer ring (`farActive`)
 * around the player, wrapping across the seam.
 * Runs in the browser (globalThis.VaelwynWorld) and in node (module.exports) for tests.
 */
(function (root, factory) {
  let geo = null, setl = null;
  if (typeof module === 'object' && module.exports) { geo = require('./geography.js'); setl = require('./settlements.js'); }
  else { geo = root.VaelwynGeography; setl = root.VaelwynSettlements; }
  const api = factory(geo, setl);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynWorld = api;
})(typeof globalThis === 'object' ? globalThis : this, function (Geo, Settlements) {
  'use strict';
  if (!Geo || !Settlements) throw new Error('VaelwynGeography and VaelwynSettlements must load before VaelwynWorld');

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
  const RIVER_END = 2950;               // the home river fades out beyond this |z|
  const RIVER_FADE = 420;               // ...over this distance, blending into the continental terrain
  const LOCAL_ROAD_REACH = 2900;        // the great roads only exist within the home region
  const SITE_CLEAR = 6;                 // metres of scatter-free ground around a settlement's edge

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
    town: ['Vale', 'Reach', 'March'],
    desert: ['Dunes', 'Sands', 'Waste', 'Expanse'],
    snowy: ['Snowfields', 'Frostlands', 'Tundra', 'Reach'],
    swamp: ['Mires', 'Bog', 'Marsh', 'Fen'],
    demon: ['Crags', 'Ashlands', 'Scar', 'Realm'],
    ocean: ['Sea', 'Wide Water', 'Deep', 'Main'],
    beach: ['Shoals', 'Shore', 'Strand', 'Coast']
  };
  const HAMLET_A = ['Bram', 'Alder', 'Thistle', 'Ash', 'Oakh', 'Marl', 'Wen', 'Der', 'Fen', 'Harrow', 'Cald', 'Elm', 'Rook', 'Sable', 'Tor'];
  const HAMLET_B = ['well', 'ford', 'mere', 'ton', 'by', 'combe', 'stead', 'wick', 'hollow', 'brook', 'field', 'moss'];
  const RUIN_NOUNS = ['Ring', 'Barrow', 'Standing Stones', 'Vault', 'Watch', 'Cairn', 'Arch', 'Circle'];

  const BIOMES = {
    town:     { id: 'town',     label: 'Hollowmere',          tree: 2,  conifer: 0.2,  rock: 2,  bush: 4,  grass: [0.36, 0.56, 0.24] },
    meadow:   { id: 'meadow',   label: 'the Vaelwyn meadows', tree: 8,  conifer: 0.15, rock: 5,  bush: 9,  grass: [0.40, 0.58, 0.25] },
    woodland: { id: 'woodland', label: 'the Vaelwyn woods',   tree: 92, conifer: 0.24, rock: 4,  bush: 8,  grass: [0.31, 0.50, 0.22] },
    pinewood: { id: 'pinewood', label: 'the Vaelwyn pines',   tree: 80, conifer: 0.86, rock: 7,  bush: 5,  grass: [0.28, 0.44, 0.24] },
    wetland:  { id: 'wetland',  label: 'the Vaelwyn fens',    tree: 13, conifer: 0.1,  rock: 2,  bush: 12, grass: [0.30, 0.46, 0.25] },
    highland: { id: 'highland', label: 'the Vaelwyn heights', tree: 10, conifer: 0.9,  rock: 15, bush: 3,  grass: [0.42, 0.46, 0.30] }
  };

  function create(options) {
    const c = Object.assign({}, defaults, options || {});
    if (!Number.isInteger(c.seed)) throw Error('Use an integer seed.');
    const s = c.seed >>> 0;

    // ---- the finite world: torus helpers + global geography -----------------
    const G = Geo.create({ seed: c.seed, demonModifiers: c.demonModifiers });
    const SIZE = G.SIZE, HALF = G.HALF, NCH = G.CHUNKS_PER_SIDE, NCELLS = G.NCELLS, CELL = G.CELL;
    const wrap = G.wrap, wrapDelta = G.wrapDelta, wrapChunk = G.wrapChunk, chunkDelta = G.chunkDelta;
    const wrapCell = G.wrapCell, cellOf = G.cellOf;
    const torusDist = G.distance;

    // ---- macro curves (home region) ----------------------------------------
    // The river runs north-south east of Hollowmere; far from town it swings widely.
    // It is periodic in z and fades out beyond RIVER_END so the home valley blends
    // into the continental terrain. `x` is wrapped first, so the seam is invisible.
    const riverRaw = (z) => {
      const ph = hash(s, 12, 2) * 5;
      const az = Math.abs(z);
      const far = smooth(clamp((Math.abs(z) - 140) / 180, 0, 1));
      return 62 + 13 * Math.sin(z / 34) + 7 * Math.sin(z / 13 + ph) +
        far * 42 * Math.sin(z / 230 + hash(s, 3, 9) * 6);
    };
    const river = (z) => riverRaw(wrap(z));
    const riverAmp = (z) => 1 - smooth(clamp((Math.abs(wrap(z)) - RIVER_END) / RIVER_FADE, 0, 1));
    const riverDist = (x, z) => {
      const wx = wrap(x), wz = wrap(z);
      if (Math.abs(wz) > RIVER_END + RIVER_FADE) return 1e6;
      const amp = riverAmp(wz);
      const r = riverRaw(wz);
      // a river that fades out reads as distance from the water: the carve vanishes smoothly
      return Math.hypot(wx - r, (1 - amp) * 90);
    };

    // Great roads leave Hollowmere straight, wander after 64 m, and end where the
    // home valley blends into the continents.
    const roadEWAmp = (x) => 1 - smooth(clamp((Math.abs(wrap(x)) - LOCAL_ROAD_REACH) / 400, 0, 1));
    const roadEW = (x) => {
      const wx = wrap(x);
      const damp = smooth(clamp((Math.abs(wx) - 64) / 90, 0, 1));
      return damp * (11 * Math.sin(wx / 86 + s * 0.31) + 4 * Math.sin(wx / 31 + s * 0.17));
    };
    const roadNS = (z) => {
      const wz = wrap(z);
      const damp = smooth(clamp((Math.abs(wz) - 64) / 90, 0, 1));
      const base = damp * (9 * Math.sin(wz / 92 + s * 0.23) + 3.5 * Math.sin(wz / 37 + s * 0.11));
      // Far from town the river swings west across this road. Instead of diving
      // into the channel the road yields: it bends to keep RIVER_CLEARANCE from
      // the water, blending smoothly (a rounded minimum) so the detour has no
      // kink. The only river crossing left is the great east road's bridge.
      const limit = river(wz) - RIVER_CLEARANCE;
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
      const wx = wrap(x), wz = wrap(z);
      if (roadEWAmp(wx) <= 0 || Math.abs(wx) > LOCAL_ROAD_REACH + 420) return 1e6;
      let best = Infinity;
      for (let k = -2; k <= 2; k++) {
        const t = wx + k * 7;
        const dx = wx - t, dz = wz - roadEW(t);
        const d = dx * dx + dz * dz;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    }
    function curveDistNS(x, z) {
      const wx = wrap(x), wz = wrap(z);
      if (roadEWAmp(wz) <= 0 || Math.abs(wz) > LOCAL_ROAD_REACH + 420) return 1e6;
      let best = Infinity;
      for (let k = -2; k <= 2; k++) {
        const t = wz + k * 7;
        const dx = wx - roadNS(t), dz = wz - t;
        const d = dx * dx + dz * dz;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    }

    function roadInfo(x, z) {
      const wx = wrap(x), wz = wrap(z);
      if (wx !== x || wz !== z) { x = wx; z = wz; }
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
      // global roads: when the home road has faded out (or is further away) the
      // continental road network takes over
      const faded = best.kind === 'lane' ? 0 : (best.kind === 'ew' ? roadEWAmp(x) : roadEWAmp(z));
      if (faded < 0.999 || best.dist > 24) {
        const gr = G.roadAt(x, z);
        if (gr && gr.dist - gr.width / 2 < best.dist - best.width / 2 - (1 - faded) * 20) best = gr;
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
      if (Math.hypot(cxw, czw) > G.HOME_KEEP + 100) { hamletCache.set(key, null); return null; }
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
      if (Math.hypot(cxw, czw) > G.HOME_KEEP + 100) { ruinCache.set(key, null); return null; }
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

    // ---- global settlement shelves and continental terrain -----------------
    const siteFloorCache = new Map();
    function siteFloor(site) {
      if (site.home) return site.floor;
      if (site.lakeTown) return G.lake.floor;
      let f = siteFloorCache.get(site.id);
      if (f !== undefined) return f;
      f = G.farHeight(site.x, site.z);
      // a settlement never drowns: coastal towns are raised onto low headlands
      f = Math.max(f, WATER_LEVEL + (site.demon ? 2.2 : 1.6));
      siteFloorCache.set(site.id, f);
      return f;
    }

    // Settlement shelf blend: 1 inside the levelled core, fading to 0 in the
    // ring of hillside around it. Shared by the terrain and the road bed so
    // roads into a settlement meet its level instead of cutting through it.
    function shelfBlend(x, z) {
      const ns = G.nearestSite(x, z, 32);
      if (!ns) return { t: 0, site: null };
      const site = ns.site;
      const flatR = Math.max(9, site.radius + 4);
      const outer = site.radius + 32;
      const t = ns.dist <= flatR ? 1 : smooth(clamp((outer - ns.dist) / (outer - flatR), 0, 1));
      return { t, site };
    }

    // A global bridge's frame at a wrapped point: the nearest bridge on the
    // road link (if the point lies within its padded footprint), with the
    // signed distance along the deck (`along`) and across it (`lat`).
    function bridgeFrame(link, x, z) {
      if (!link || !link.bridges || !link.bridges.length) return null;
      const ax = link.pts[0][0], az = link.pts[0][1];
      const px = ax + wrapDelta(ax, x), pz = az + wrapDelta(az, z);
      for (let i = 0; i < link.bridges.length; i++) {
        const b = link.bridges[i];
        const dx = px - b.cx, dz = pz - b.cz;
        const along = dx * b.tx + dz * b.tz;
        const lat = -dx * b.tz + dz * b.tx;
        if (Math.abs(lat) <= b.width / 2 + 4.2 && Math.abs(along) <= b.span / 2 + 14) {
          return { b, along, lat, inside: Math.abs(along) <= b.span / 2 + 0.4 && Math.abs(lat) <= b.width / 2 + 0.4 };
        }
      }
      return null;
    }
    function bridgeDeckAt(link, x, z) {
      const f = bridgeFrame(link, x, z);
      return !!(f && f.inside);
    }

    // Height of the continental world at a wrapped point: continents, oceans,
    // mountain ranges, lakes, rivers, settlement shelves and graded road beds.
    function globalHeight(x, z) {
      const u = G.u01(x), v = G.u01(z);
      let h = G.farHeight(x, z);

      // settlement shelves: completely level across the built-up area so houses,
      // interiors and door thresholds sit on the same ground
      const shelf = shelfBlend(x, z);
      // The final terrain inside a settlement must stay at its foundation
      // level, including where a continental road passes through it.
      if (shelf.t >= 1) {
        const floor = siteFloor(shelf.site);
        const river = shelf.site.riverVillage && G.riverAt ? G.riverAt(x, z) : null;
        return river && river.core > 0
          ? mix(floor, WATER_LEVEL - 2.35, smooth(clamp(river.core / 0.55, 0, 1))) : floor;
      }
      if (shelf.t > 0) h = mix(h, siteFloor(shelf.site), shelf.t);

      // roads: grade the bed toward the road's centre line and keep it dry —
      // except under a bridge deck, where the river channel stays open below
      const gr = G.roadAt(x, z);
      const bf = gr && gr.link ? bridgeFrame(gr.link, x, z) : null;
      const onBridge = !!(bf && bf.inside);
      let detailDamp = 1;
      if (gr) {
        const half = gr.width * 0.5;
        detailDamp = smooth(clamp((gr.dist - half) / (gr.width * 1.5), 0, 1));
        if (!onBridge) {
          // height along the road's own centre line (the bed), weighted by distance
          const bed = roadBedHeight(gr.link, x, z);
          if (bed !== null) {
            const cut = 1 - smooth(clamp((gr.dist - half * 0.6) / (gr.width * 1.6), 0, 1));
            // Follow the hillside. Large cuts here create continuous walls
            // beside a road when its centre crosses a valley or ridge.
            const adjustment = clamp(Math.max(bed, WATER_LEVEL + 0.42) - h, -0.4, 0.4);
            h += adjustment * cut * 0.85;
          }
        }
      }

      // rivers: calm the fine detail near channels so the deep bed and the
      // sloping bank shoulders read cleanly
      const river = G.riverAt ? G.riverAt(x, z) : null;
      if (river) {
        const calm = smooth(clamp((river.ch - 0.003) / 0.014, 0, 1));
        detailDamp = Math.min(detailDamp, calm);
      }

      // fine detail, damped near roads/rivers and faded out on settlement shelves
      const detail =
        (G.pfbm(s ^ 0x5d11, u, v, 11856, 2, 0.5) - 0.5) * 2.6 +
        (G.pfbm(s ^ 0x6e22, u, v, 34658, 1, 0.5) - 0.5) * 0.44;
      h += detail * (0.18 + 0.82 * detailDamp) * (1 - shelf.t);

      // keep the river channel carved below the water line after detail and
      // shelf blending (settlement shelves stay levelled above it); the deep
      // cut starts where farHeightU's does so road grading cannot bury a river
      if (river && river.core > 0.01 && shelf.t < 1 && !(shelf.site && shelf.site.riverVillage)) {
        const dry = 1 - shelf.t;
        h = mix(h, Math.min(h, WATER_LEVEL - 2.35), river.core * 0.55 * dry);
        const cut = smooth(clamp((river.core - 0.48) / 0.12, 0, 1)) * dry;
        if (cut > 0.01) h = mix(h, WATER_LEVEL - 2.35, cut);
      }

      // never carve dry land into the water table (no invisible pits), and let
      // the deep sea floor stay deep — but leave the wet riverbed alone
      if ((!river || river.core < 0.02) && h > WATER_LEVEL - 0.4 && h < WATER_LEVEL + 0.16) h = WATER_LEVEL + 0.16;
      if (gr) {
        const half = gr.width * 0.5;
        const roadDamp = smooth(clamp((gr.dist - half) / (gr.width * 1.4), 0, 1));
        h -= (1 - roadDamp) * 0.06;
        if (!onBridge && (!river || river.core < 0.35) && gr.dist < half + 1.5 && h < WATER_LEVEL + 0.32) h = WATER_LEVEL + 0.32;
      }
      // bridge approach ramps: grade the road ends up to the deck abutments
      if (bf && !onBridge) {
        const dEnd = Math.abs(bf.along) - bf.b.span / 2;
        if (dEnd < 14 && Math.abs(bf.lat) <= bf.b.width / 2 + 2.6) {
          const t = smooth(clamp(1 - dEnd / 14, 0, 1));
          h = mix(h, bf.b.y - 0.22, t);
        }
      }
      // A level island, a submerged lake bed and a gently blended outer shore.
      // Apply after road grading so the causeway remains above open water.
      const lake = G.lake;
      const d = torusDist(x, z, lake.x, lake.z);
      if (d < lake.rim) {
        const bed = WATER_LEVEL - 4.2;
        if (d < 274) h = lake.floor;
        else if (d < 315) h = mix(lake.floor, bed, smooth((d - 274) / 41));
        else if (d < 510) h = bed;
        else if (d < 560) h = mix(bed, lake.floor, smooth((d - 510) / 50));
        else h = mix(lake.floor, h, smooth((d - 560) / (lake.rim - 560)));
      }
      if (shelf.site && shelf.site.riverVillage && river && river.core > 0 && shelf.t > 0) {
        h = mix(h, WATER_LEVEL - 2.35, smooth(clamp(river.core / 0.55, 0, 1)) * shelf.t);
      }
      return h;
    }

    // Road bed height: the global terrain height at the nearest point on the
    // link's centre line (settlement shelves included, fine detail excluded).
    function roadBedHeight(link, x, z) {
      if (!link || !link.pts) return null;
      const ax = link.pts[0][0], az = link.pts[0][1];
      const px = x + wrapDelta(x, ax), pz = z + wrapDelta(z, ax);
      let bestD = Infinity, bx = px, bz = pz;
      const pts = link.pts;
      for (let k = 0; k < pts.length - 1; k++) {
        const ax2 = pts[k][0], az2 = pts[k][1], bx2 = pts[k + 1][0], bz2 = pts[k + 1][1];
        const vx = bx2 - ax2, vz = bz2 - az2;
        const l2 = vx * vx + vz * vz || 1;
        const t = clamp(((px - ax2) * vx + (pz - az2) * vz) / l2, 0, 1);
        const qx = ax2 + vx * t, qz = az2 + vz * t;
        const d = (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
        if (d < bestD) { bestD = d; bx = qx; bz = qz; }
      }
      // include the settlement shelf in the bed height, so a road that enters
      // a settlement climbs to the shelf level rather than carving below it
      const wx = wrap(bx), wz = wrap(bz);
      let bedH = G.farHeight(wx, wz);
      const shelf = shelfBlend(wx, wz);
      if (shelf.t > 0) bedH = mix(bedH, siteFloor(shelf.site), shelf.t);
      return bedH;
    }

    // Height of the hand-shaped home valley (Hollowmere, its river, great roads,
    // hamlets and ruins) — unchanged from the original generator.
    function homeHeight(x, z) {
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

    // Terrain height at a world point: home valley -> continental terrain blend.
    function rawHeight(x, z) {
      x = wrap(x); z = wrap(z);
      const dHome = torusDist(0, 0, x, z);
      if (dHome <= G.HOME_KEEP) return homeHeight(x, z);
      const gw = smooth(clamp((dHome - G.HOME_KEEP) / G.HOME_BLEND, 0, 1));
      if (gw >= 1) return globalHeight(x, z);
      const h = mix(homeHeight(x, z), globalHeight(x, z), gw);
      // Preserve the shelf through the home-valley transition as well.
      const shelf = shelfBlend(x, z);
      return shelf.t >= 1 && !shelf.site.riverVillage ? siteFloor(shelf.site) : h;
    }

    // ---- biome + region naming ---------------------------------------------
    function homeBiome(x, z) {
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

    function biomeAt(x, z) {
      x = wrap(x); z = wrap(z);
      const dHome = torusDist(0, 0, x, z);
      if (dHome < TOWN_RADIUS + 6) return BIOMES.town;
      if (dHome < G.HOME_KEEP + 700) return homeBiome(x, z);
      return G.farBiomeAt(x, z);
    }

    const REGION_CELLS = SIZE / REGION_CELL;   // 352, exact
    function regionInCell(gx, gz) {
      gx = ((gx % REGION_CELLS) + REGION_CELLS) % REGION_CELLS;
      gz = ((gz % REGION_CELLS) + REGION_CELLS) % REGION_CELLS;
      const key = gx + ',' + gz;
      if (regionCache.has(key)) return regionCache.get(key);
      const x = wrap((gx + 0.5) * REGION_CELL), z = wrap((gz + 0.5) * REGION_CELL);
      const biome = biomeAt(x, z);
      const adj = ADJECTIVES[Math.floor(hash(s ^ 0x5a17, gx, gz) * ADJECTIVES.length)];
      const nouns = NOUNS[biome.id] || NOUNS.meadow;
      const noun = nouns[Math.floor(hash(s ^ 0x3c09, gx * 3 + 1, gz * 5 + 2) * nouns.length)];
      const cont = G.continentAt(x, z);
      const region = {
        name: 'the ' + adj + ' ' + noun, biome: biome.id, x, z,
        continent: cont.index, continentName: cont.name, demon: cont.demon
      };
      regionCache.set(key, region);
      return region;
    }

    // Four broad ocean basins between Vaelwyn and the outer continents.
    // The wrapped quadrant keeps names independent of the region-cell grid.
    const OCEAN_NAMES = ['the Mossy Sea', 'the Quiet Deep', 'the Silver Expanse', 'the Ember Sea'];
    function oceanRegionAt(x, z) {
      const index = (x < 0 ? 0 : 1) + (z < 0 ? 0 : 2);
      return { name: OCEAN_NAMES[index], kind: 'ocean', biome: 'ocean', continent: null, demon: false };
    }

    let oceanLabels = null;
    function oceanRegions() {
      if (oceanLabels) return oceanLabels;
      oceanLabels = [];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        let best = null, bestScore = Infinity;
        for (let i = 0; i <= 12; i++) for (let j = 0; j < 24; j++) {
          const a = j * Math.PI / 12;
          const x = sx * (SIZE * 0.16 + i * 900 * Math.cos(a));
          const z = sz * (SIZE * 0.16 + i * 900 * Math.sin(a));
          const L = G.landness(x, z).value;
          if (L > -0.08) continue;
          const score = i * 900 + Math.max(0, L + 0.25) * 10000;
          if (score < bestScore) { bestScore = score; best = { x, z, name: oceanRegionAt(x, z).name }; }
        }
        if (best) oceanLabels.push(best);
      }
      return oceanLabels;
    }

    // What the HUD calls the place you are standing in.
    function regionAt(x, z) {
      x = wrap(x); z = wrap(z);
      const dHome = torusDist(0, 0, x, z);
      if (dHome < TOWN_RADIUS + 2) return { name: 'Hollowmere', kind: 'town', siteId: 'home-hollowmere' };
      if (dHome < G.HOME_CLEAR + 400) {
        const hs = nearestHamlet(x, z);
        if (hs && Math.hypot(x - hs.x, z - hs.z) < hs.radius + 2) return { name: hs.name, kind: 'hamlet' };
        const rs = nearestRuin(x, z);
        if (rs && Math.hypot(x - rs.x, z - rs.z) < rs.radius + 4) return { name: rs.name, kind: 'ruins' };
      }
      const st = G.siteAt(x, z, 3);
      if (st) return { name: st.name, kind: st.label, siteId: st.id, site: st, continent: st.continentName, demon: st.demon };
      // Open water has a stable basin name, even when the cell centre is land.
      if (dHome >= G.HOME_KEEP + G.HOME_BLEND && G.landness(x, z).value <= 0.04) return oceanRegionAt(x, z);
      const gx = Math.floor(x / REGION_CELL), gz = Math.floor(z / REGION_CELL);
      const r = regionInCell(gx, gz);
      // A cell centre can lie in the sea while this point is on land.
      const local = biomeAt(x, z);
      if (local.id !== r.biome && r.biome === 'ocean') {
        const adj = ADJECTIVES[Math.floor(hash(s ^ 0x5a17, gx, gz) * ADJECTIVES.length)];
        const nouns = NOUNS[local.id] || NOUNS.meadow;
        const noun = nouns[Math.floor(hash(s ^ 0x3c09, gx * 3 + 1, gz * 5 + 2) * nouns.length)];
        const cont = G.continentAt(x, z);
        return { name: 'the ' + adj + ' ' + noun, kind: 'wild', biome: local.id, continent: cont.name, demon: cont.demon };
      }
      return { name: r.name, kind: 'wild', biome: r.biome, continent: r.continentName, demon: r.demon };
    }

    // ---- heightfield sampling ---------------------------------------------
    const gridCache = new Map();
    function sampleGrid(cx, cz) {
      cx = wrapChunk(cx); cz = wrapChunk(cz);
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

    // Coarse height grid for low-detail outer-ring chunks: 9x9 samples at 8 m.
    const COARSE = 9, COARSE_STEP = CHUNK / (COARSE - 1);
    const coarseCache = new Map();
    function sampleCoarse(cx, cz) {
      cx = wrapChunk(cx); cz = wrapChunk(cz);
      const key = cx + ',' + cz;
      let g = coarseCache.get(key);
      if (g) return g;
      const heights = new Float32Array(COARSE * COARSE);
      const x0 = cx * CHUNK, z0 = cz * CHUNK;
      for (let j = 0; j < COARSE; j++) {
        for (let i = 0; i < COARSE; i++) heights[j * COARSE + i] = rawHeight(x0 + i * COARSE_STEP, z0 + j * COARSE_STEP);
      }
      g = { cx, cz, x0, z0, heights };
      if (coarseCache.size > 4000) coarseCache.delete(coarseCache.keys().next().value);
      coarseCache.set(key, g);
      return g;
    }

    // Height on the shared triangle mesh (same diagonal split as the renderer).
    let autoStream = false, streaming = false;
    let lastPCX = null, lastPCZ = null;

    function height(x, z) {
      x = wrap(x); z = wrap(z);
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
      x = wrap(x); z = wrap(z);
      const y = height(x, z);
      const dHome = torusDist(0, 0, x, z);
      const ri = roadInfo(x, z);
      if (dHome < G.HOME_CLEAR + 500) {
        if (riverDist(x, z) < 6.5 && y < WATER_LEVEL + 0.35) return 'water';
        if (ri.dist < ri.width * 0.75 || Math.hypot(x, z) < PLAZA_RADIUS) return 'stone';
        if (laneDist(x, z) < 2.2) return 'stone';
        if (pavingAt(x, z)) return 'stone';
        if (riverDist(x, z) < 11) return 'mud';
        if (slope(x, z) > 0.42) return 'rock';
        if (y > 22) return 'rock';
        if (y < WATER_LEVEL + 0.12) return 'water';
        return 'organic';
      }
      // Village bridge decks remain walkable over the carved channel.
      if (y < WATER_LEVEL + 0.08 && G.riverAt) {
        const ns = G.nearestSite(x, z, 0);
        if (ns && ns.site.riverVillage) {
          for (const b of siteObjects(ns.site)) {
            if (b.kind !== 'bridge') continue;
            const dx = wrapDelta(b.x, x), dz = wrapDelta(b.z, z);
            const c = Math.cos(b.yaw), sn = Math.sin(b.yaw);
            if (Math.abs(dx * c + dz * sn) <= b.length / 2 &&
                Math.abs(-dx * sn + dz * c) <= b.width / 2) return 'stone';
          }
        }
      }
      // a global bridge deck stands over the water: it is paved, not water
      if (ri.kind === 'global' && ri.link && ri.link.bridges && ri.link.bridges.length && bridgeDeckAt(ri.link, x, z)) return 'stone';
      if (y < WATER_LEVEL + 0.08) return 'water';
      if (ri.dist < ri.width * 0.75) return 'stone';
      if (pavingAt(x, z)) return 'stone';
      if (slope(x, z) > 0.42) return 'rock';
      if (y > 22) return 'rock';
      const b = biomeAt(x, z);
      if (b.id === 'beach' && y < WATER_LEVEL + 1.5) return 'mud';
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

      // Larger homes use the furnished five-plan layouts. Reserve their
      // footprints first, then fill the remaining street frontage with cottages.
      const large = [];
      for (const x of [-38, -25, -12, 12, 25, 38]) for (const z of [-38, -25, -12, 12, 25, 38]) {
        if (Math.hypot(x, z) > TOWN_RADIUS - 5) continue;
        let best = null;
        for (const [dx, dz, rot] of [[0, 1, 0], [1, 0, 90], [0, -1, 180], [-1, 0, -90]]) {
          const ri = roadInfo(x + dx * 6, z + dz * 6);
          const score = ri.dist - ri.width / 2;
          if (!best || score < best.score) best = { rot, score };
        }
        large.push([x, z, best.rot, 10.2, 9.2]);
      }
      for (let i = large.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [large[i], large[j]] = [large[j], large[i]];
      }
      const infill = [];
      for (let x = -43; x <= 43; x += 3.5) for (let z = -43; z <= 43; z += 3.5) {
        if (Math.hypot(x, z) > TOWN_RADIUS - 4) continue;
        let best = null;
        for (const [dx, dz, rot] of [[0, 1, 0], [1, 0, 90], [0, -1, 180], [-1, 0, -90]]) {
          const ri = roadInfo(x + dx * 3.5, z + dz * 3.5);
          const score = Math.abs(ri.dist - ri.width / 2);
          if (!best || score < best.score) best = { rot, score };
        }
        infill.push({ plot: [x, z, best.rot], score: best.score });
      }
      infill.sort((a, b) => a.score - b.score);
      const occupied = [];
      let houseIndex = 0;
      for (const [x, z, rotation, bigW, bigD] of large.concat(plots, infill.map(p => p.plot))) {
        if (houseIndex >= c.houseCount) break;
        const width = bigW || 5.2 + (rand() < 0.3 ? 0.6 : 0);
        const depth = bigD || 4.4;
        const side = Math.abs(rotation % 180) === 90;
        const hw = (side ? depth : width) / 2, hd = (side ? width : depth) / 2;
        if (occupied.some(p => Math.abs(x - p.x) < hw + p.hw + 0.8 && Math.abs(z - p.z) < hd + p.hd + 0.8)) continue;
        if (Math.hypot(Math.max(0, Math.abs(x) - hw), Math.max(0, Math.abs(z) - hd)) < PLAZA_RADIUS + 0.5) continue;
        let roadClear = true;
        for (const ax of [-1, 0, 1]) for (const az of [-1, 0, 1]) {
          const ri = roadInfo(x + ax * hw, z + az * hd);
          if (ri.dist < ri.width / 2 + 0.3) roadClear = false;
        }
        if (!roadClear) continue;
        const id = 'house-' + String(houseIndex + 1).padStart(2, '0');
        const tint = {
          wall: 0.92 + rand() * 0.16,
          roofHue: [0.82 + rand() * 0.34, 0.86 + rand() * 0.3, 0.8 + rand() * 0.28]
        };
        const p = add(id, 'building', 'house', x, z, rotation, 1, {
          width, depth, storeys: rand() < 0.28 ? 2 : 1, tint, site: 'Hollowmere',
          residential: true, houseStyle: houseIndex % 10, floorplan: houseIndex % 5
        });
        houseIndex++;
        if (p) occupied.push({ x, z, hw, hd });
      }

      // The market square keeps the road mouths open.
      add('market-well', 'prop', 'well', 0, 0, 0, 2.6);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + i * Math.PI / 2;
        add('market-stall-' + i, 'prop', i % 2 ? 'sw_market' : 'stall_small',
          Math.cos(a) * 9.5, Math.sin(a) * 9.5, a * 180 / Math.PI + 90, 1, { site: 'Hollowmere' });
      }
      for (let i = 0; i < 8; i++) {
        const t = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const r = 12.6;
        const x = Math.cos(t) * r, z = Math.sin(t) * r;
        add('lamp-' + i, 'prop', 'lamp', x, z, 180 - t * 180 / Math.PI, 2.78);
      }

      // Light the residential approaches as well as the market square.
      let streetLamp = 0;
      const vergeLamp = (x, z, mx, mz) => {
        if (Math.hypot(x, z) > TOWN_RADIUS - 2 || Math.hypot(x, z) < 15) return;
        for (const p of occupied) {
          if (Math.abs(x - p.x) < p.hw + 0.8 && Math.abs(z - p.z) < p.hd + 0.8) return;
        }
        if (out.some(o => o.kind === 'prop' && Math.hypot(x - o.x, z - o.z) < 2)) return;
        const ri = roadInfo(x, z);
        if (ri.dist < ri.width / 2 + 0.25) return;
        const yaw = Math.atan2(-(mz - z), mx - x) * 180 / Math.PI;
        add('street-lamp-' + streetLamp++, 'prop', 'lamp', x, z, yaw, 2.78, { site: 'Hollowmere' });
      };
      for (let d = -36; d <= 36; d += 12) {
        const side = Math.round(d / 12) % 2 ? 1 : -1;
        vergeLamp(d, side * 3.5, d, 0);
        vergeLamp(side * 3.0, d, 0, d);
        vergeLamp(d, 26 + side * 3.0, d, 26);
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
      add(tag + '-well', 'prop', 'well', site.x + 23.4, site.z + 0.2, 0, 1.98, { site: site.name });
      for (const sx of [-1, 1]) {
        add(tag + '-lamp-a' + sx, 'prop', 'lamp', site.x + sx * 20.5, site.z - 2.3, 270, 2.78, { site: site.name });
        add(tag + '-lamp-b' + sx, 'prop', 'lamp', site.x + sx * 20.5, site.z + 2.3, 90, 2.78, { site: site.name });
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

    // ---- global settlements (the 1024 m lattice from src/geography.js) -------
    // How far (edge distance beyond a site's radius) a chunk can be from a
    // settlement centre and still contain some of its objects: 45 m (chunk
    // centre to corner) + ~100 m (harbour pier and boats) rounded up.
    const SITE_REACH = 150;
    const siteObjCache = new Map();
    function siteObjects(site) {
      if (!site || site.home) return [];
      const hit = siteObjCache.get(site.id);
      if (hit) return hit;
      const out = [];
      const add = (id, kind, asset, x, z, rotation, sc, extra) => {
        const p = makeObj(id, kind, asset, wrap(x), wrap(z), rotation, sc, extra);
        if (p) out.push(p);
        return p;
      };
      Settlements.build(site, { add, height, riverAt: G.riverAt, bridgeY: siteFloor(site) + 0.25 });
      if (siteObjCache.size > 600) siteObjCache.delete(siteObjCache.keys().next().value);
      siteObjCache.set(site.id, out);
      return out;
    }
    function siteMarker(site) {
      const wp = Settlements.waypointPosition(site);
      return {
        id: site.id, label: site.name, kind: site.label, x: site.x, z: site.z, radius: site.radius,
        siteId: site.id, continent: site.continent, continentName: site.continentName, demon: !!site.demon,
        safe: !!site.safe, waypoint: !!site.waypoint, wpId: site.wpId || null,
        wpX: wp.x, wpZ: wp.z, abandoned: !!site.abandoned,
        ruin: !!site.ruin, tier: site.tier, biome: site.biome || null, cx: site.cx, cz: site.cz,
        lakeTown: !!site.lakeTown, examSite: site.examSite || null,
        livestockYards: site.home ? undefined : siteObjects(site).filter(o => o.livestockYard).map(o => o.livestockYard),
        residential: site.residential ? site.residential.slice() : null,
        seed: site.seed
      };
    }

    // ---- settlement paving: lanes, door→street paths, lane-mouth → road links ----
    // All procedural: derived from each settlement's own lanes
    // (Settlements.siteLanes), its houses (siteObjects) and the continental
    // road links (G.siteLinks). The renderer draws these as ribbons and
    // surface() reports them as stone, so grass tufts never grow through paving.
    const PAVE_TILE = 32;
    const pavingTileCache = new Map();
    const sitePavingCache = new Map();
    let homeTownPaths = null;
    // Paving material and reach per settlement kind: cobblestone in towns and
    // cities, dirt/gravel in smaller and abandoned sites (mirrors siteLanes).
    const PAVING_RULES = {
      city:              { maxDoor: 20, doorW: 2.0, surface: 'cobblestone' },
      town:              { maxDoor: 20, doorW: 1.9, surface: 'cobblestone' },
      village:           { maxDoor: 18, doorW: 1.6, surface: 'cobblestone' },
      hamlet:            { maxDoor: 8,  doorW: 1.4, surface: 'dirt' },
      inn:               { maxDoor: 8,  doorW: 1.5, surface: 'dirt' },
      abandoned_city:    { maxDoor: 11, doorW: 1.6, surface: 'dirt' },
      abandoned_town:    { maxDoor: 10, doorW: 1.5, surface: 'dirt' },
      abandoned_village: { maxDoor: 9,  doorW: 1.4, surface: 'dirt' },
      abandoned_hamlet:  { maxDoor: 8,  doorW: 1.3, surface: 'dirt' }
    };

    function nearestOnSegment(px, pz, ax, az, bx, bz) {
      const vx = bx - ax, vz = bz - az;
      const l2 = vx * vx + vz * vz || 1;
      const t = clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1);
      return { x: ax + vx * t, z: az + vz * t };
    }

    // Liang–Barsky: the portion [t0, t1] of segment a→b inside the rect, or null.
    function clipSegRect(ax, az, bx, bz, x0, z0, x1, z1) {
      let t0 = 0, t1 = 1;
      const dx = bx - ax, dz = bz - az;
      const p = [-dx, dx, -dz, dz], q = [ax - x0, x1 - ax, az - z0, z1 - az];
      for (let i = 0; i < 4; i++) {
        if (Math.abs(p[i]) < 1e-9) { if (q[i] < 0) return null; continue; }
        const r = q[i] / p[i];
        if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
        else { if (r < t0) return null; if (r < t1) t1 = r; }
      }
      return t1 - t0 < 1e-9 ? null : [t0, t1];
    }

    // Does segment a→b pass through a house footprint (rotated box grown by pad)?
    // Footprint frame matches the renderer's Y rotation: world = (x + lx·cos + lz·sin, z − lx·sin + lz·cos).
    function segHitsFoot(ax, az, bx, bz, f, pad) {
      const dx0 = ax - f.x, dz0 = az - f.z, dx1 = bx - f.x, dz1 = bz - f.z;
      const lax = dx0 * f.cos - dz0 * f.sin, laz = dx0 * f.sin + dz0 * f.cos;
      const lbx = dx1 * f.cos - dz1 * f.sin, lbz = dx1 * f.sin + dz1 * f.cos;
      const hx = f.hx + pad, hz = f.hz + pad;
      let t0 = 0, t1 = 1;
      const ddx = lbx - lax, ddz = lbz - laz;
      const p = [-ddx, ddx, -ddz, ddz], q = [lax + hx, hx - lax, laz + hz, hz - laz];
      for (let i = 0; i < 4; i++) {
        if (Math.abs(p[i]) < 1e-9) { if (q[i] < 0) return false; continue; }
        const r = q[i] / p[i];
        if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
        else { if (r < t0) return false; if (r < t1) t1 = r; }
      }
      return t1 - t0 >= 0;
    }

    // Door→street paths. Each house door (local +z face, at rotation r the world
    // direction is (sin r, cos r)) connects to the nearest lane point that a
    // straight footpath can reach without crossing another house. Paths stop at
    // the lane edge so they never z-fight with the street ribbon.
    function doorPathsFor(buildings, lanes, maxDoor, doorW, surface, tag) {
      const out = [];
      if (!buildings.length || !lanes.length) return out;
      const S = 0.98;
      const feet = [];
      for (const o of buildings) {
        if (!o || o.kind !== 'building' || o.abandoned) continue;
        const W = Math.max(5.2, o.width || 6), D = Math.max(4.4, o.depth || 4.8);
        const r = ((o.rotation || 0) * Math.PI) / 180;
        const c = Math.cos(r), s = Math.sin(r);
        feet.push({
          o, x: o.x, z: o.z, cos: c, sin: s,
          hx: (W * S) / 2 + 0.35, hz: (D * S) / 2 + 0.3,
          px: o.x + s * (D * S / 2 + 1.0), pz: o.z + c * (D * S / 2 + 1.0),
          dx: s, dz: c
        });
      }
      if (!feet.length) return out;
      const CELL = 12, grid = new Map();
      for (const f of feet) {
        const gx0 = Math.floor((f.x - f.hx - 1.2) / CELL), gx1 = Math.floor((f.x + f.hx + 1.2) / CELL);
        const gz0 = Math.floor((f.z - f.hz - 1.2) / CELL), gz1 = Math.floor((f.z + f.hz + 1.2) / CELL);
        for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
          const k = gx + ',' + gz;
          let a = grid.get(k);
          if (!a) { a = []; grid.set(k, a); }
          a.push(f);
        }
      }
      const hits = (ax, az, bx, bz, self) => {
        const gx0 = Math.floor((Math.min(ax, bx) - 1.2) / CELL), gx1 = Math.floor((Math.max(ax, bx) + 1.2) / CELL);
        const gz0 = Math.floor((Math.min(az, bz) - 1.2) / CELL), gz1 = Math.floor((Math.max(az, bz) + 1.2) / CELL);
        for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
          const a = grid.get(gx + ',' + gz);
          if (!a) continue;
          for (let i = 0; i < a.length; i++) {
            const f = a[i];
            if (segHitsFoot(ax, az, bx, bz, f, f === self ? 0.12 : 0.7)) return true;
          }
        }
        return false;
      };
      for (const f of feet) {
        const cands = [];
        for (const L of lanes) {
          const clip = clipSegRect(L.a[0], L.a[1], L.b[0], L.b[1],
            f.px - maxDoor, f.pz - maxDoor, f.px + maxDoor, f.pz + maxDoor);
          if (!clip) continue;
          const ax = L.a[0], az = L.a[1], vx = L.b[0] - ax, vz = L.b[1] - az;
          const x0 = ax + vx * clip[0], z0 = az + vz * clip[0];
          const x1 = ax + vx * clip[1], z1 = az + vz * clip[1];
          const piece = Math.hypot(x1 - x0, z1 - z0);
          const n = Math.max(1, Math.ceil(piece / 1.5));
          for (let i = 0; i <= n; i++) {
            const t = i / n;
            cands.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, hw: L.width / 2 });
          }
        }
        if (!cands.length) continue;
        cands.sort((a, b) => ((a.x - f.px) ** 2 + (a.z - f.pz) ** 2) - ((b.x - f.px) ** 2 + (b.z - f.pz) ** 2));
        let front = null, any = null;
        for (const c of cands) {
          const d = Math.hypot(c.x - f.px, c.z - f.pz);
          if (d > maxDoor) break;
          const ux = (c.x - f.px) / (d || 1), uz = (c.z - f.pz) / (d || 1);
          const len = d - c.hw * 0.9;                 // stop at the street edge
          if (len < 0.45) continue;
          const ex = f.px + ux * len, ez = f.pz + uz * len;
          if (hits(f.px, f.pz, ex, ez, f)) continue;
          const rec = { ux, uz, len, ex, ez };
          if (ux * f.dx + uz * f.dz >= 0.25) { front = rec; break; }
          if (!any) any = rec;
        }
        const pick = front || any;
        if (!pick) continue;
        out.push({
          id: (tag || 'door') + '-door-' + out.length, surface,
          a: [wrap(f.px), wrap(f.pz)], b: [wrap(pick.ex), wrap(pick.ez)],
          width: doorW, door: true, building: f.o.id
        });
      }
      return out;
    }

    // Lane-mouth → external-road links, in the site's unwrapped frame. Each
    // lane endpoint near the settlement edge finds where a road link that
    // touches the site crosses the lane's own circle; if that crossing lies in
    // the same direction (within ~70°) and at most 46 m away, a connector of
    // the settlement's paving material joins the lane mouth to the road.
    function siteConnectors(site, lanes, buildings) {
      const out = [];
      if (!lanes.length) return out;
      const sx = site.x, sz = site.z;
      // house footprints, so a connector never has to cut through a home
      const S = 0.98, feet = [];
      for (const o of (buildings || [])) {
        if (!o || o.kind !== 'building') continue;
        const W = Math.max(5.2, o.width || 6), D = Math.max(4.4, o.depth || 4.8);
        const r = ((o.rotation || 0) * Math.PI) / 180;
        feet.push({ x: o.x, z: o.z, cos: Math.cos(r), sin: Math.sin(r), hx: (W * S) / 2 + 0.35, hz: (D * S) / 2 + 0.3 });
      }
      const clear = (ax, az, bx, bz) => {
        const x0 = Math.min(ax, bx) - 1.5, x1 = Math.max(ax, bx) + 1.5;
        const z0 = Math.min(az, bz) - 1.5, z1 = Math.max(az, bz) + 1.5;
        for (let i = 0; i < feet.length; i++) {
          const f = feet[i];
          if (f.x + f.hx < x0 || f.x - f.hx > x1 || f.z + f.hz < z0 || f.z - f.hz > z1) continue;
          if (segHitsFoot(ax, az, bx, bz, f, 0.6)) return false;
        }
        return true;
      };
      // road links that touch this site: its own links plus neighbours' links
      // ending or starting here (roads are stored centre-to-centre)
      const links = [];
      const addLink = (L) => { if (L && links.indexOf(L) < 0) links.push(L); };
      for (const L of G.siteLinks(site)) addLink(L);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nb = G.siteInCell(site.cx + dx, site.cz + dz);
        if (!nb || nb.home) continue;
        for (const L of G.siteLinks(nb)) addLink(L);
      }
      // branch roads end at their target site (usually a corner cell): join
      // their arrival point to the settlement's lane network like any road
      if (G.siteBranches) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const nb = G.siteInCell(site.cx + dx, site.cz + dz);
          if (!nb || nb.home) continue;
          for (const L of G.siteBranches(nb)) {
            if (L.to && L.to.cx === site.cx && L.to.cz === site.cz) addLink(L);
          }
        }
      }
      if (!links.length) return out;
      const polys = [];
      for (const L of links) {
        const p0 = L.pts[0];
        const ox = sx + wrapDelta(sx, p0[0]), oz = sz + wrapDelta(sz, p0[1]);
        polys.push(L.pts.map((p) => [ox + (p[0] - p0[0]) - sx, oz + (p[1] - p0[1]) - sz]));
      }
      // where the road network crosses the circle of radius R around the site,
      // in the half-plane of the unit axis (ax, az) and within cosMin of it
      const crossings = (R, ax, az, cosMin) => {
        const arr = [];
        for (const pts of polys) {
          for (let i = 0; i < pts.length - 1; i++) {
            const x0 = pts[i][0], z0 = pts[i][1];
            const vx = pts[i + 1][0] - x0, vz = pts[i + 1][1] - z0;
            const A = vx * vx + vz * vz;
            if (A < 1e-9) continue;
            const B = 2 * (x0 * vx + z0 * vz);
            const C = x0 * x0 + z0 * z0 - R * R;
            const disc = B * B - 4 * A * C;
            if (disc < 0) continue;
            const sq = Math.sqrt(disc);
            for (const sgn of [-1, 1]) {
              const t = (-B + sgn * sq) / (2 * A);
              if (t < -1e-6 || t > 1 + 1e-6) continue;
              const hx = x0 + vx * t, hz = z0 + vz * t;
              if ((hx * ax + hz * az) / R < cosMin) continue;
              arr.push({ x: hx, z: hz, ang: Math.atan2(hx * az - hz * ax, hx * ax + hz * az) });
            }
          }
        }
        return arr;
      };
      // only lane ends at the settlement's edge link to a road; interior
      // junctions (e.g. an inn's short forecourt link) are left alone
      const edgeR = site.kind === 'inn' ? 6 : site.radius * 0.62;
      // Walled towns and cities: a lane mouth only leads out if it sits on a
      // gate (quarter turns 0=+x, 1=+z, 2=-x, 3=-z). Its link runs straight
      // through the gate opening and then follows an apron just outside the
      // wall round to the point where the external road leaves the settlement.
      const walled = site.kind === 'town' || site.kind === 'city';
      const gateDirs = walled ? Settlements.gateDirs(site) : null;
      const gateR = walled ? site.radius * (site.kind === 'city' ? 0.94 : 0.89) + (site.kind === 'city' ? 5.2 : 4.8) : 0;
      const roadR = gateR + 2.6;
      const emit = (id, a, b, width, surface) => {
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.2) return;
        out.push({ id, surface, link: true, width, a: [wrap(a[0]), wrap(a[1])], b: [wrap(b[0]), wrap(b[1])] });
      };
      for (const lane of lanes) {
        if (lane.back) continue;                             // back streets stay inside the settlement
        for (const key of lane.mouths || ['a', 'b']) {
          const ex = lane[key][0], ez = lane[key][1];        // site frame
          const ux = ex - sx, uz = ez - sz;
          const ul = Math.hypot(ux, uz);
          if (ul < edgeR) continue;
          const id = lane.id + '-mouth-' + key;
          const width = Math.max(2.4, Math.min(lane.width, 3.8));
          if (walled) {
            const q = ((Math.round(Math.atan2(uz, ux) / (Math.PI / 2)) % 4) + 4) % 4;
            if (gateDirs.indexOf(q) < 0) continue;
            const axu = ux / ul, azu = uz / ul;
            let best = null;
            for (const c of crossings(roadR, axu, azu, 0.72)) {
              if (!best || Math.abs(c.ang) < Math.abs(best.ang)) best = c;
            }
            if (!best || Math.abs(best.ang) > 0.7) continue;   // road only leaves far round the wall
            const pts = [[ex, ez], [sx + axu * gateR, sz + azu * gateR]];
            const steps = Math.max(1, Math.ceil(Math.abs(best.ang) / 0.2));
            const a0 = Math.atan2(azu, axu);
            for (let i = 1; i <= steps; i++) {
              const a2 = a0 + (best.ang * i) / steps;
              pts.push([sx + Math.cos(a2) * gateR, sz + Math.sin(a2) * gateR]);
            }
            pts.push([sx + best.x, sz + best.z]);
            let ok = true;
            for (let i = 0; i < pts.length - 1; i++) {
              if (!clear(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])) { ok = false; break; }
            }
            if (!ok) continue;
            for (let i = 0; i < pts.length - 1; i++) emit(id + '-' + i, pts[i], pts[i + 1], width, lane.surface);
            continue;
          }
          // open settlements: lane mouth → nearest point where a road crosses the lane's circle
          const R = ul + 1.5;
          let best = null, bestD = Infinity;
          for (const c of crossings(R, ux / ul, uz / ul, 0.35)) {
            const d = Math.hypot(c.x - ux, c.z - uz);
            if (d <= 46 && d < bestD) { bestD = d; best = [sx + c.x, sz + c.z]; }
          }
          if (!best || bestD <= 0.6) continue;
          let via = null;
          if (!clear(ex, ez, best[0], best[1])) {
            // a home is in the way: bend the path outward around the house ring
            const base = Math.atan2(ez - sz, ex - sx);
            const rr = ul + 2.5;
            for (const da of [22, -22, 40, -40, 62, -62]) {
              const a2 = base + (da * Math.PI) / 180;
              const vx = sx + Math.cos(a2) * rr, vz = sz + Math.sin(a2) * rr;
              if (clear(ex, ez, vx, vz) && clear(vx, vz, best[0], best[1])) { via = [vx, vz]; break; }
            }
            if (!via) continue;
          }
          if (via) {
            emit(id + '-0', [ex, ez], via, width, lane.surface);
            emit(id + '-1', via, best, width, lane.surface);
          } else emit(id, [ex, ez], best, width, lane.surface);
        }
      }
      return out;
    }

    // Hollowmere's own houses: door paths to the great roads and Market Lane.
    function homeTownPaving() {
      if (homeTownPaths) return homeTownPaths;
      const lanes = townLanes.map((l) => ({ a: [l.a[0], l.a[1]], b: [l.b[0], l.b[1]], width: l.width }));
      const ew = [], ns = [];
      for (let x = -66; x <= 66; x += 4) ew.push([x, roadEW(x)]);
      for (let z = -66; z <= 66; z += 4) ns.push([roadNS(z), z]);
      for (let i = 0; i < ew.length - 1; i++) lanes.push({ a: ew[i], b: ew[i + 1], width: 7 });
      for (let i = 0; i < ns.length - 1; i++) lanes.push({ a: ns[i], b: ns[i + 1], width: 6 });
      const blds = townObjects().filter((o) => o.kind === 'building');
      homeTownPaths = doorPathsFor(blds, lanes, 14, 1.9, 'cobblestone', 'home');
      return homeTownPaths;
    }

    // All paving of a global site in world coordinates: its street lanes,
    // door→street paths and lane-mouth → road links.
    function siteAllPaving(site) {
      if (!site || site.home) return [];
      const hit = sitePavingCache.get(site.id);
      if (hit) return hit;
      const sx = site.x, sz = site.z;
      const lanes = Settlements.siteLanes(site).map((l) => ({
        id: l.id, width: l.width, surface: l.surface, back: !!l.back, mouths: l.mouths,
        a: [sx + wrapDelta(sx, l.a[0]), sz + wrapDelta(sz, l.a[1])],
        b: [sx + wrapDelta(sx, l.b[0]), sz + wrapDelta(sz, l.b[1])]
      }));
      const out = lanes.map((l) => ({
        id: l.id, a: [wrap(l.a[0]), wrap(l.a[1])], b: [wrap(l.b[0]), wrap(l.b[1])],
        width: l.width, surface: l.surface
      }));
      const rule = PAVING_RULES[site.kind] || PAVING_RULES.village;
      const allBlds = [], blds = [];
      for (const o of siteObjects(site)) {
        if (o.kind !== 'building') continue;
        const rec = Object.assign({}, o, { x: sx + wrapDelta(sx, o.x), z: sz + wrapDelta(sz, o.z) });
        allBlds.push(rec);
        if (!o.abandoned) blds.push(rec);
      }
      for (const p of doorPathsFor(blds, lanes, rule.maxDoor, rule.doorW, rule.surface, site.id)) out.push(p);
      for (const c of siteConnectors(site, lanes, allBlds)) out.push(c);
      if (sitePavingCache.size > 96) sitePavingCache.delete(sitePavingCache.keys().next().value);
      sitePavingCache.set(site.id, out);
      return out;
    }

    // Paving segments near a 32 m tile, cached so surface() stays cheap.
    function pavingTile(tx, tz) {
      const key = tx + ',' + tz;
      let list = pavingTileCache.get(key);
      if (list) return list;
      list = [];
      const cx = (tx + 0.5) * PAVE_TILE, cz = (tz + 0.5) * PAVE_TILE;
      const half = PAVE_TILE * 0.7072 + 2;
      const add = (segs) => {
        for (const s of segs) {
          const ax = wrapDelta(cx, s.a[0]), az = wrapDelta(cz, s.a[1]);
          const bx = wrapDelta(cx, s.b[0]), bz = wrapDelta(cz, s.b[1]);
          // reject the far-side image on the torus
          if (Math.abs(ax) > 600 || Math.abs(bx) > 600 || Math.abs(az) > 600 || Math.abs(bz) > 600) continue;
          const hw = s.width / 2;
          if (Math.max(ax, bx) + hw < -half || Math.min(ax, bx) - hw > half ||
              Math.max(az, bz) + hw < -half || Math.min(az, bz) - hw > half) continue;
          list.push({ ax, az, bx, bz, hw, surface: s.surface });
        }
      };
      const wx = wrap(cx), wz = wrap(cz);
      const ns = G.nearestSite(wx, wz, half + 3);
      if (ns && !ns.site.home) add(siteAllPaving(ns.site));
      if (torusDist(0, 0, wx, wz) < TOWN_RADIUS + half + 8) add(homeTownPaving());
      if (pavingTileCache.size > 5000) pavingTileCache.delete(pavingTileCache.keys().next().value);
      pavingTileCache.set(key, list);
      return list;
    }

    // Paving segment covering (x, z), or null. Drives surface() → 'stone', which
    // keeps grass tufts, footsteps and spell impacts consistent with the paving.
    function pavingAt(x, z) {
      x = wrap(x); z = wrap(z);
      const tx = Math.floor(x / PAVE_TILE), tz = Math.floor(z / PAVE_TILE);
      const list = pavingTile(tx, tz);
      if (!list.length) return null;
      const lx = x - (tx + 0.5) * PAVE_TILE, lz = z - (tz + 0.5) * PAVE_TILE;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const vx = s.bx - s.ax, vz = s.bz - s.az;
        const l2 = vx * vx + vz * vz || 1;
        let t = ((lx - s.ax) * vx + (lz - s.az) * vz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = lx - (s.ax + vx * t), dz = lz - (s.az + vz * t);
        if (dx * dx + dz * dz <= s.hw * s.hw) return s;
      }
      return null;
    }

    // Should wild scatter stay out of this point?
    function wildBlocked(x, z) {
      if (Math.hypot(x, z) < TOWN_RADIUS + 7) return true;
      const hs = nearestHamlet(x, z);
      if (hs && Math.hypot(x - hs.x, z - hs.z) < hs.radius + 5) return true;
      const rs = nearestRuin(x, z);
      if (rs && Math.hypot(x - rs.x, z - rs.z) < rs.radius + 7) return true;
      const ns = G.nearestSite(x, z, SITE_CLEAR + 6);
      if (ns) {
        // every built site (hamlet to city, inn, ruin, abandoned town) keeps
        // wild scatter out to its edge plus a small grass margin; the plots
        // now fill the whole footprint, so overgrown abandoned sites get their
        // growth from the builder, not from trees growing through walls
        return true;
      }
      const ri = roadInfo(x, z);
      if (ri.dist < ri.width * 0.5 + 1.8) return true;
      if (riverDist(x, z) < 8.5) return true;
      return false;
    }

    // Deterministic scatter inside one chunk: forests, rocks, bushes by biome.
    function scatterChunk(cx, cz, x0, z0, biome, out) {
      const rand = rng((Math.imul(s ^ 0x51ed, 2654435761) ^ Math.imul(cx + 7919, 73856093) ^ Math.imul(cz - 104729, 19349663)) >>> 0);
      const dens = (0.62 + 0.76 * noise(s + 13, x0 / 96, z0 / 96)) * (0.85 + 0.3 * hash(s ^ 0x2f, cx, cz));
      const used = [];
      const tryPlace = (kind, count, pick, minGap, accept) => {
        let placed = 0;
        const tries = Math.max(10, Math.ceil(count * 7 + 12));
        for (let i = 0; i < tries && placed < count; i++) {
          const x = x0 + 1.8 + rand() * (CHUNK - 3.6);
          const z = z0 + 1.8 + rand() * (CHUNK - 3.6);
          const asset = pick();
          const rot = rand() * 360, roll = rand();
          const sc = mix(0.82, 1.35, roll);
          if (wildBlocked(x, z)) continue;
          if ((kind === 'tree' || kind === 'bush') &&
              (height(x, z) < WATER_LEVEL + 0.35 ||
               height(x - sc, z) < WATER_LEVEL + 0.12 || height(x + sc, z) < WATER_LEVEL + 0.12 ||
               height(x, z - sc) < WATER_LEVEL + 0.12 || height(x, z + sc) < WATER_LEVEL + 0.12)) continue;
          if (accept && !accept(x, z)) continue;
          if (used.some(p => Math.hypot(x - p[0], z - p[1]) < minGap)) continue;
          const o = makeObj('w-' + cx + '-' + cz + '-' + kind + '-' + placed, kind, asset, x, z, rot, sc,
            kind === 'bush' ? { biome: biome.id } : null);
          if (o) out.push(o);
          used.push([x, z]);
          placed++;
        }
      };
      // Jittered cells share the same spacing across chunk edges. Sample the
      // biome at each tree so a chunk centre cannot create square forest gaps.
      const cells = 12, spacing = CHUNK / cells;
      for (let iz = 0; iz < cells; iz++) for (let ix = 0; ix < cells; ix++) {
        const x = x0 + (ix + 0.5 + (rand() - 0.5) * 0.34) * spacing;
        const z = z0 + (iz + 0.5 + (rand() - 0.5) * 0.34) * spacing;
        const local = biomeAt(x, z);
        const forest = local.id === 'woodland' || local.id === 'pinewood' || local.id === 'elderwood';
        const chance = forest ? 0.96 : (local.tree || 0) / (cells * cells);
        if (local.id === 'town' || local.id === 'ocean' || rand() >= chance || wildBlocked(x, z)) continue;
        const sf = surface(x, z);
        if (!(sf === 'organic' || (local.id === 'wetland' && sf === 'mud')) || slope(x, z) >= 0.5) continue;
        const sc = forest ? mix(1.9, 2.85, rand()) : mix(0.95, 1.65, rand());
        if (height(x, z) < WATER_LEVEL + 0.35 ||
            height(x - sc, z) < WATER_LEVEL + 0.12 || height(x + sc, z) < WATER_LEVEL + 0.12 ||
            height(x, z - sc) < WATER_LEVEL + 0.12 || height(x, z + sc) < WATER_LEVEL + 0.12) continue;
        const assets = rand() < local.conifer ? PINE_ASSETS : LEAF_ASSETS;
        const asset = assets[Math.floor(rand() * assets.length)];
        const o = makeObj('w-' + cx + '-' + cz + '-tree-' + (iz * cells + ix), 'tree', asset,
          x, z, rand() * 360, sc, { biome: local.id });
        if (o) out.push(o);
        used.push([x, z]);
      }
      if (biome.id === 'town' || biome.id === 'ocean') return;
      const wet = biome.id === 'swamp' || biome.id === 'wetland';
      tryPlace('rock', Math.round(biome.rock * (biome.id === 'highland' ? 0.22 : 0.55) *
        (0.55 + 0.9 * noise(s + 17, x0 / 70, z0 / 70))),
        () => ROCK_ASSETS[Math.floor(rand() * ROCK_ASSETS.length)], 5.5,
        (x, z) => surface(x, z) !== 'water' && (slope(x, z) > 0.12 || rand() < 0.3));
      tryPlace('bush', Math.round(biome.bush * dens),
        () => (rand() < 0.3 ? 'Bush_Common_Flowers' : 'Bush_Common'), 2.2,
        (x, z) => { const sf = surface(x, z); return sf === 'organic' || sf === 'mud'; });
    }

    // ---- chunk records (cached; pure data shared by logic and renderer) ------
    const chunkCache = new Map();
    function chunkData(cx, cz) {
      cx = wrapChunk(cx); cz = wrapChunk(cz);
      const key = cx + ',' + cz;
      let ch = chunkCache.get(key);
      if (ch) return ch;
      const x0 = cx * CHUNK, z0 = cz * CHUNK;
      const grid = sampleGrid(cx, cz);
      const biome = biomeAt(x0 + CHUNK / 2, z0 + CHUNK / 2);
      const objects = [], markers = [], livestockYards = [];
      const seen = new Set();
      const inChunk = (x, z) => x >= x0 && x < x0 + CHUNK && z >= z0 && z < z0 + CHUNK;
      const put = (o) => {
        if (o && inChunk(o.x, o.z) && !seen.has(o.id)) { seen.add(o.id); objects.push(o); }
      };

      for (const o of townObjects()) put(o);
      if (inChunk(0, 0)) markers.push({ id: 'home-hollowmere', siteId: 'home-hollowmere', safe: true, label: 'Hollowmere', kind: 'town', x: 0, z: 0, radius: TOWN_RADIUS, livestockYards: [], waypoint: true, wpId: 'wp-home-hollowmere', continent: 0, continentName: 'Vaelwyn', demon: false });
      if (inChunk(FIXED_RUIN.x, FIXED_RUIN.z)) {
        markers.push({ id: FIXED_RUIN.id, label: FIXED_RUIN.name, kind: 'ruins', x: FIXED_RUIN.x, z: FIXED_RUIN.z, radius: FIXED_RUIN.radius });
      }

      const midX = x0 + CHUNK / 2, midZ = z0 + CHUNK / 2;
      if (torusDist(0, 0, midX, midZ) < 4500) {
        const cgx = Math.floor(midX / HAMLET_CELL), cgz = Math.floor(midZ / HAMLET_CELL);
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
        const rgx = Math.floor(midX / RUIN_CELL), rgz = Math.floor(midZ / RUIN_CELL);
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
      }

      // global settlements from the lattice (villages, towns, cities, inns, abandoned sites, ruins)
      // range 150 covers every object of a site that can reach this chunk:
      // cities are 212 m across, their harbour can reach ~100 m beyond the
      // shelf, and the chunk centre is at most 45 m from any object inside it.
      for (const near of G.sitesNear(midX, midZ, SITE_REACH)) {
        const site = near.site;
        if (site.home) continue;
        for (const o of siteObjects(site)) {
          put(o);
          if (o.livestockYard && inChunk(o.livestockYard.x, o.livestockYard.z)) livestockYards.push(o.livestockYard);
        }
        // the marker belongs to the chunk holding the site's centre
        if (inChunk(site.x, site.z)) markers.push(siteMarker(site));
      }

      // global bridge decks (one object, owned by the chunk holding its centre)
      if (G.bridgesForChunk) {
        for (const b of G.bridgesForChunk(cx, cz)) {
          if (b.length <= CHUNK) {
            put({ id: b.id, kind: 'bridge', x: b.x, z: b.z, y: b.y, length: b.length, width: b.width, rot: b.rot, yaw: b.yaw });
          } else {
            // Stream long bridge colliders with each intersecting chunk.
            const bx = x0 + wrapDelta(x0, b.x), bz = z0 + wrapDelta(z0, b.z);
            let lo = -b.length / 2, hi = b.length / 2;
            for (const [center, dir, min] of [[bx, b.tx, x0], [bz, b.tz, z0]]) {
              if (Math.abs(dir) < 1e-8) {
                if (center < min || center >= min + CHUNK) { hi = lo; break; }
              } else {
                const a = (min - center) / dir, c = (min + CHUNK - center) / dir;
                lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
              }
            }
            if (hi - lo > 0.01) {
              const t = (lo + hi) / 2;
              objects.push({ id: b.id + '-' + key, kind: 'bridge', x: wrap(bx + b.tx * t),
                z: wrap(bz + b.tz * t), y: b.y, length: hi - lo, width: b.width, rot: b.rot, yaw: b.yaw });
            }
          }
        }
      }

      scatterChunk(cx, cz, x0, z0, biome, objects);

      ch = { key, cx, cz, x0, z0, biome, grid, objects, markers, livestockYards };
      if (chunkCache.size > 1600) chunkCache.delete(chunkCache.keys().next().value);
      chunkCache.set(key, ch);
      return ch;
    }

    // Paving lanes that cross this chunk: continental site lanes, door→street
    // paths and lane-mouth → road links (outside the home valley), plus the
    // home hamlets' dirt lanes and Hollowmere's door paths (inside it). Every
    // lane, axis-aligned or diagonal, is clipped to the chunk rect (padded so
    // the renderer's own clip still has the full ribbon across the seam).
    function lanesForChunk(cx, cz) {
      cx = wrapChunk(cx); cz = wrapChunk(cz);
      const x0 = cx * CHUNK, x1 = x0 + CHUNK, z0 = cz * CHUNK, z1 = z0 + CHUNK;
      const out = [];
      const midX = x0 + CHUNK / 2, midZ = z0 + CHUNK / 2;
      const push = (lane) => {
        const ax = midX + wrapDelta(midX, lane.a[0]), az = midZ + wrapDelta(midZ, lane.a[1]);
        const bx = midX + wrapDelta(midX, lane.b[0]), bz = midZ + wrapDelta(midZ, lane.b[1]);
        if (Math.abs(bx - ax) > 900 || Math.abs(bz - az) > 900) return;      // far-side torus image
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) return;
        const pad = lane.width * 0.5 + 4;
        const clip = clipSegRect(ax, az, bx, bz, x0 - pad, z0 - pad, x1 + pad, z1 + pad);
        if (!clip) return;
        const vx = bx - ax, vz = bz - az;
        const sA0 = Number.isFinite(lane.sA) ? lane.sA : 0;
        const sB0 = Number.isFinite(lane.sB) ? lane.sB : len;
        out.push({
          id: lane.id + '@' + cx + ',' + cz,
          a: [ax + vx * clip[0], az + vz * clip[0]], b: [ax + vx * clip[1], az + vz * clip[1]],
          width: lane.width, surface: lane.surface, door: !!lane.door, link: !!lane.link,
          sA: sA0 + (sB0 - sA0) * clip[0], sB: sA0 + (sB0 - sA0) * clip[1]
        });
      };
      // continental settlements always deliver their paving (paving stays inside
      // the site radius + 2 m, so 60 m beyond the radius covers the chunk
      // centre, at most 45 m from any paving point). Sites inside the 4.2 km
      // home radius still exist and are rendered, so this runs before the
      // home-only extras below rather than only beyond 4.2 km.
      for (const near of G.sitesNear(midX, midZ, 60)) {
        const site = near.site;
        if (site.home) continue;
        for (const lane of siteAllPaving(site)) push(lane);
      }
      if (torusDist(0, 0, midX, midZ) > 4200) return out;
      const cgx = Math.floor(midX / HAMLET_CELL), cgz = Math.floor(midZ / HAMLET_CELL);
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const hs = hamletInCell(cgx + i, cgz + j);
          if (!hs) continue;
          push({ id: 'lane-' + hs.gx + 'x' + hs.gz, a: [hs.x - 22, hs.z], b: [hs.x + 22, hs.z], width: 3.6, surface: 'dirt' });
        }
      }
      for (const lane of homeTownPaving()) push(lane);
      return out;
    }

    // ---- streaming: near chunks are fully live; an outer ring is low-detail ----
    const objects = [];
    const markers = [];
    const active = new Map();           // near chunks: 'cx,cz' → { cx, cz, lod: 0 }
    const farActive = new Map();        // outer ring:    'cx,cz' → { cx, cz, lod: 1 }
    const streamRadius = c.radius === undefined ? 2 : c.radius;
    const farRadiusCfg = c.farRadius === undefined ? 4 : c.farRadius;
    let lastFocus = { x: 2, z: -58, r: streamRadius, fr: farRadiusCfg };

    function addChunk(cx, cz) {
      const key = cx + ',' + cz;
      if (active.has(key)) return null;
      const ch = chunkData(cx, cz);
      for (const o of ch.objects) objects.push(o);
      for (const m of ch.markers) markers.push(m);
      active.set(key, { cx, cz, lod: 0 });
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
    function addFar(cx, cz) {
      const key = cx + ',' + cz;
      if (farActive.has(key) || active.has(key)) return;
      farActive.set(key, { cx, cz, lod: 1 });
    }
    function removeFar(cx, cz) {
      farActive.delete(cx + ',' + cz);
    }

    // Keep a (2r+1)^2 square of full-detail chunks around x,z (nearest first) and
    // a (2fr+1)^2 outer ring of low-detail chunks. Both wrap seamlessly around
    // the torus, so walking off one edge arrives among the far side's chunks.
    function update(x, z, radius, farRadius) {
      x = wrap(x); z = wrap(z);
      const r = radius === undefined ? streamRadius : radius;
      const fr = farRadius === undefined ? Math.max(r + 2, farRadiusCfg) : farRadius;
      lastFocus = { x, z, r, fr };
      const pcx = wrapChunk(Math.floor(x / CHUNK)), pcz = wrapChunk(Math.floor(z / CHUNK));
      lastPCX = pcx; lastPCZ = pcz;
      const loaded = [], removed = [], farLoaded = [], farRemoved = [];
      streaming = true;
      try {
        for (const a of Array.from(active.values())) {
          if (Math.abs(chunkDelta(a.cx, pcx)) > r || Math.abs(chunkDelta(a.cz, pcz)) > r) {
            removeChunk(a.cx, a.cz);
            removed.push({ cx: a.cx, cz: a.cz });
          }
        }
        const offsets = [];
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) offsets.push([dx, dz, dx * dx + dz * dz]);
        offsets.sort((a, b) => a[2] - b[2]);
        for (const o of offsets) {
          const cx = wrapChunk(pcx + o[0]), cz = wrapChunk(pcz + o[1]);
          if (!active.has(cx + ',' + cz)) {
            addChunk(cx, cz);
            loaded.push({ cx, cz });
          }
        }
        if (fr > r) {
          const live = new Set();
          for (let dz = -fr; dz <= fr; dz++) {
            for (let dx = -fr; dx <= fr; dx++) {
              if (Math.max(Math.abs(dx), Math.abs(dz)) <= r) continue;
              const cx = wrapChunk(pcx + dx), cz = wrapChunk(pcz + dz);
              const key = cx + ',' + cz;
              if (!active.has(key)) live.add(key);
            }
          }
          for (const a of Array.from(farActive.values())) {
            if (!live.has(a.cx + ',' + a.cz)) { removeFar(a.cx, a.cz); farRemoved.push({ cx: a.cx, cz: a.cz }); }
          }
          for (const key of live) {
            if (farActive.has(key)) continue;
            const parts = key.split(',');
            const cx = Number(parts[0]), cz = Number(parts[1]);
            addFar(cx, cz);
            farLoaded.push({ cx, cz });
          }
        } else {
          for (const a of Array.from(farActive.values())) { removeFar(a.cx, a.cz); farRemoved.push({ cx: a.cx, cz: a.cz }); }
        }
      } finally {
        streaming = false;
      }
      return { loaded, removed, farLoaded, farRemoved, active: active.size, farActive: farActive.size, objects: objects.length };
    }

    // Drop cached chunk records (after an override changes) and rebuild what is live.
    function reload() {
      streaming = true;
      try {
        for (const a of Array.from(active.values())) removeChunk(a.cx, a.cz);
        farActive.clear();
        chunkCache.clear();
        townCache = null;
        hamletObjCache.clear();
        ruinObjCache.clear();
        siteObjCache.clear();
        sitePavingCache.clear();
        pavingTileCache.clear();
        homeTownPaths = null;
      } finally {
        streaming = false;
      }
      return update(lastFocus.x, lastFocus.z, lastFocus.r, lastFocus.fr);
    }

    const spawn = { x: 2, z: -58, y: height(2, -58) + 0.1, yaw: 0 };
    const town = {
      name: 'Hollowmere', center: { x: 0, z: 0 }, radius: TOWN_RADIUS, plazaRadius: PLAZA_RADIUS,
      plazaY: height(0, 0), lanes: townLanes
    };

    const world = {
      config: c, seed: c.seed, waterLevel: WATER_LEVEL,
      chunkSize: CHUNK, grid: GRID, step: STEP, half: HALF, size: SIZE, chunksPerSide: NCH,
      wrap, wrapDelta, torusDistance: torusDist, wrapChunk, chunkDelta, wrapCell, cellOf,
      river, riverDist, roadEW, roadNS, roadEWAmp, roadInfo, roadDist, surface,
      homeBiome,
      height, normal, slope, sampledHeight: height,
      biomeAt, regionAt, regionInCell, oceanRegions, macroHeight, nearestHamlet, nearestRuin,
      bridge: { id: 'river-bridge', x: bridgeX, z: bridgeZ, y: bridgeY, width: 7, length: BRIDGE_HALF * 2 },
      town, ruin: { x: FIXED_RUIN.x, z: FIXED_RUIN.z, radius: FIXED_RUIN.radius, name: FIXED_RUIN.name },
      spawn,
      roads: [
        { id: 'great-east', name: 'The King\'s Reach', surface: 'cobblestone', width: 7, kind: 'ew', at: roadEW, along: 'x' },
        { id: 'great-north', name: 'The North Way', surface: 'cobblestone', width: 6, kind: 'ns', at: roadNS, along: 'z' },
        { id: 'market-lane', name: 'Market Lane', surface: 'cobblestone', width: 4.2, kind: 'lane', points: [townLanes[0].a, townLanes[0].b] }
      ],
      objects, markers, active, farActive, chunkSizeM: CHUNK,
      stride: CHUNK,
      // global geography (src/geography.js): the five continents, the biome palette,
      // the settlement lattice, global roads and the Demon Realm's modifiers
      geo: G, continents: G.continents, demonIndex: G.demonIndex, demonModifiers: G.demonModifiers,
      palette: G.PALETTE, continentAt: G.continentAt, landness: G.landness, difficultyAt: G.difficultyAt,
      farHeight: G.farHeight, farBiomeAt: G.farBiomeAt,
      siteInCell: G.siteInCell, siteAt: G.siteAt, nearestSite: G.nearestSite, safeSiteAt: G.safeSiteAt, sitesNear: G.sitesNear,
      siteObjects, siteMarker, siteFloor, homeHeight, globalHeight, rawHeight,
      pavingAt, sitePaving: siteAllPaving, doorPathsFor,
      roadAt: (x, z) => G.roadAt(wrap(x), wrap(z)),
      roadsForChunk: (cx, cz) => G.roadsForChunk(wrapChunk(cx), wrapChunk(cz)),
      bridgesForChunk: (cx, cz) => G.bridgesForChunk(wrapChunk(cx), wrapChunk(cz)),
      riverAt: (x, z) => G.riverAt(wrap(x), wrap(z)),
      currentAt: (x, z) => G.currentAt(wrap(x), wrap(z)),
      chunkData, sampleGrid, sampleCoarse, coarseGrid: COARSE, coarseStep: COARSE_STEP,
      lanesForChunk, update, reload, invalidate: reload,
      chunkOf: (x, z) => ({ cx: wrapChunk(Math.floor(wrap(x) / CHUNK)), cz: wrapChunk(Math.floor(wrap(z) / CHUNK)) }),
      // terrain grid helpers for the renderer
      chunkCount: () => active.size + farActive.size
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
