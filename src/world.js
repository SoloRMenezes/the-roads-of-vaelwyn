/*
 * Vaelwyn region generator.
 * Deterministic: same seed + same config -> identical region, object ids and heights.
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

  const defaults = {
    seed: 14281,
    size: 256,
    step: 2,
    houseCount: 26,
    treeCount: 620,
    rockCount: 90,
    bushCount: 190,
    overrides: {}
  };

  const WATER_LEVEL = -0.62;

  function generate(options) {
    const c = Object.assign({}, defaults, options);
    if (!Number.isInteger(c.seed)) throw Error('Use an integer seed.');
    if (c.size < 128) throw Error('size must be >= 128.');
    if (c.step <= 0 || c.size % c.step) throw Error('step must divide size.');

    const s = c.seed, half = c.size / 2, scale = c.size / 256, step = c.step;
    const rand = rng(s);

    // ---- macro features -------------------------------------------------
    const river = (z) => (62 + 13 * Math.sin(z / 34) + 7 * Math.sin(z / 13 + hash(s, 12, 2) * 5)) * scale;
    const riverDist = (x, z) => Math.abs(x - river(z));

    const townRadius = 46 * scale;
    const plazaRadius = 14 * scale;

    const roads = [
      { id: 'east-west', width: 7 * scale, points: [[-76 * scale, 0], [76 * scale, 0]], surface: 'cobblestone' },
      { id: 'north-south', width: 6 * scale, points: [[0, -76 * scale], [0, 76 * scale]], surface: 'cobblestone' },
      { id: 'market-lane', width: 4 * scale, points: [[-42 * scale, 26 * scale], [42 * scale, 26 * scale]], surface: 'cobblestone' },
      { id: 'west-track', width: 4 * scale, points: [[-42 * scale, 26 * scale], [-92 * scale, 74 * scale]], surface: 'dirt' }
    ];

    function segDist(x, z, a, b) {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / len2, 0, 1);
      return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
    }

    function roadInfo(x, z) {
      let best = { dist: Infinity, width: 0, road: null };
      for (const r of roads) {
        for (let i = 1; i < r.points.length; i++) {
          const d = segDist(x, z, r.points[i - 1], r.points[i]);
          if (d < best.dist) best = { dist: d, width: r.width, road: r };
        }
      }
      return best;
    }
    const roadDist = (x, z) => roadInfo(x, z).dist;

    // ruins sit on a plateau west-north-west of town
    const ruinX = -74 * scale, ruinZ = -86 * scale;
    const ruinRadius = 20 * scale;

    function rawHeight(x, z) {
      // --- macro shape: broad hills, mountain rim, plateaus ---------------
      const h1 = fbm(s * 3 + 1, x / 96, z / 96, 3);
      const h2 = fbm(s * 5 + 7, x / 42, z / 42, 2);
      let base = 0.6 + (h1 - 0.5) * 7.4 + (h2 - 0.5) * 1.5;

      const d = Math.hypot(x, z);
      const edge = smooth(clamp((d - half * 0.6) / (half * 0.4), 0, 1));
      const ridge = 1 - Math.abs(noise(s * 17 + 5, x / 52, z / 52) * 2 - 1);
      base += edge * edge * (7 + 34 * ridge * ridge * ridge);

      // town plateau
      const town = smooth(clamp((townRadius - d) / 30, 0, 1));
      base = mix(base, 0.5 + 0.25 * (noise(s + 41, x / 50, z / 50) - 0.5), town);

      // ruins plateau
      const ruin = smooth(clamp((ruinRadius - Math.hypot(x - ruinX, z - ruinZ)) / 16, 0, 1));
      base = mix(base, 2.0 + 0.3 * (noise(s + 53, x / 30, z / 30) - 0.5), ruin * 0.92);

      // --- fine detail, damped near roads so tracks read as graded earth ---
      const ri = roadInfo(x, z);
      const detailDamp = smooth(clamp((ri.dist - ri.width * 0.5) / (ri.width * 3.2), 0, 1));
      const detail =
        (fbm(s * 5 + 7, x / 17, z / 17, 3) - 0.5) * 2.2 +
        (noise(s * 11 + 3, x / 6.5, z / 6.5) - 0.5) * 0.42;
      let h = base + detail * (0.18 + 0.82 * detailDamp);

      // river valley: broad banks, then the channel
      const rd = riverDist(x, z);
      const carve = 1 - smooth(clamp(rd / (22 * scale), 0, 1));
      h = mix(h, WATER_LEVEL - 1.52, carve * carve);

      // keep dry land out of the water table so there are no invisible pits
      const dry = smooth(clamp((rd - 8 * scale) / (9 * scale), 0, 1));
      if (h < WATER_LEVEL + 0.16) h += (WATER_LEVEL + 0.16 - h) * dry;

      // road surface sits a touch below the banks it passes through
      const roadDamp = smooth(clamp((ri.dist - ri.width * 0.5) / (ri.width * 1.4), 0, 1));
      h -= (1 - roadDamp) * 0.1;
      return h;
    }

    // ---- heightfield grid: render + physics share these samples ---------
    const n = c.size / step + 1;
    const heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        heights[j * n + i] = rawHeight(i * step - half, j * step - half);
      }
    }

    function height(x, z) {
      const fx = clamp((x + half) / step, 0, n - 1.0001);
      const fz = clamp((z + half) / step, 0, n - 1.0001);
      const i = Math.floor(fx), j = Math.floor(fz);
      const u = fx - i, v = fz - j;
      const y00 = heights[j * n + i];
      const y10 = heights[j * n + i + 1];
      const y01 = heights[(j + 1) * n + i];
      const y11 = heights[(j + 1) * n + i + 1];
      if (u + v <= 1) return y00 + u * (y10 - y00) + v * (y01 - y00);
      return y11 + (1 - u) * (y01 - y11) + (1 - v) * (y10 - y11);
    }

    function normal(x, z) {
      const e = step * 0.5;
      const hx = height(x + e, z) - height(x - e, z);
      const hz = height(x, z + e) - height(x, z - e);
      const len = Math.hypot(hx, 2 * e, hz) || 1;
      return { x: -hx / len, y: (2 * e) / len, z: -hz / len };
    }

    const slope = (x, z) => 1 - normal(x, z).y;

    function surface(x, z) {
      const y = height(x, z);
      if (riverDist(x, z) < 6.5 * scale && y < WATER_LEVEL + 0.35) return 'water';
      const ri = roadInfo(x, z);
      if (ri.dist < ri.width * 0.75 || Math.hypot(x, z) < plazaRadius) return 'stone';
      if (riverDist(x, z) < 11 * scale) return 'mud';
      if (y > 7.5 || slope(x, z) > 0.42) return 'rock';
      if (y < WATER_LEVEL + 0.12) return 'water';
      return 'organic';
    }

    // ---- objects --------------------------------------------------------
    const objects = [];
    const buildings = [];
    const markers = [];
    const excluded = [];
    const used = [];

    function add(id, kind, asset, x, z, rotation, sc, extra) {
      const base = { id, kind, asset, x, z, y: height(x, z), rotation: rotation || 0, scale: sc || 1 };
      if (extra) Object.assign(base, extra);
      const o = c.overrides[id];
      if (o && o.disabled) return null;
      const p = Object.assign({}, base, o);
      if (o && (o.x !== undefined || o.z !== undefined) && o.y === undefined) p.y = height(p.x, p.z);
      objects.push(p);
      return p;
    }

    // --- town plots: houses fronting the streets -------------------------
    const plots = [];
    const push = (x, z, rotation) => {
      if (Math.hypot(x, z) < 16.5) return;      // keep the square clear
      if (Math.hypot(x, z) > townRadius - 4) return;
      // leave room for the road plus the house's own depth on either side
      const ri = roadInfo(x, z);
      if (ri.dist < ri.width * 0.5 + 3.0) return;
      plots.push([x, z, rotation]);
    };
    // east-west street, houses on both sides facing the road
    for (let x = -39; x <= 39; x += 8.6) {
      push(x, -6.9, 0);
      push(x, 6.9, 180);
    }
    // north-south street
    for (let z = -39; z <= 39; z += 8.6) {
      push(-6.4, z, 90);
      push(6.4, z, -90);
    }
    // market lane
    for (let x = -34; x <= 34; x += 8.6) {
      push(x, 26 * scale - 5.4, 0);
      push(x, 26 * scale + 5.4, 180);
    }
    // a few second-row cottages so the town has depth
    for (let x = -26; x <= 26; x += 13) {
      push(x, -16.5, 0);
      push(x, 16.5, 180);
    }

    // shuffle within the list so a smaller houseCount still spreads around
    for (let i = plots.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [plots[i], plots[j]] = [plots[j], plots[i]];
    }

    let houseIndex = 0;
    for (const [x, z, rotation] of plots) {
      if (houseIndex >= c.houseCount) break;
      const width = 4.4 + (rand() < 0.3 ? 1.2 : 0);
      const depth = 4.2;
      const id = 'house-' + String(houseIndex + 1).padStart(2, '0');
      const tint = {
        wall: 0.92 + rand() * 0.16,
        roofHue: [
          0.82 + rand() * 0.34,
          0.86 + rand() * 0.3,
          0.8 + rand() * 0.28
        ]
      };
      const p = add(id, 'building', 'house', x, z, rotation, 1, {
        width, depth,
        storeys: rand() < 0.18 ? 2 : 1,
        tint
      });
      if (!p) continue;
      houseIndex++;
      buildings.push(Object.assign({}, p, {
        entrance: {
          x: p.x + Math.sin(((p.rotation || 0) * Math.PI) / 180) * (depth / 2),
          z: p.z + Math.cos(((p.rotation || 0) * Math.PI) / 180) * (depth / 2)
        }
      }));
      excluded.push([p.x, p.z, 7.2]);
    }

    // --- town landmarks --------------------------------------------------
    add('market-well', 'prop', 'well', 0, 0, 0, 1.15);
    excluded.push([0, 0, 3]);
    // lanterns ring the square, offset so none of them stands in a road mouth
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const r = 12.6 * scale;
      const x = Math.cos(t) * r, z = Math.sin(t) * r;
      add('lamp-' + i, 'prop', 'lamp', x, z, (t * 180) / Math.PI + 180, 1.7);
      excluded.push([x, z, 1.2]);
    }

    // --- ruins -----------------------------------------------------------
    markers.push({ id: 'ruins', label: 'The Fallen Ring', kind: 'ruins', x: ruinX, z: ruinZ });
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * Math.PI * 2;
      const r = 11 * scale;
      const x = ruinX + Math.cos(t) * r, z = ruinZ + Math.sin(t) * r;
      add('ruin-wall-' + i, 'ruin', 'Wall_Plaster_Straight', x, z, (t * 180) / Math.PI + 90, 1.15,
        { sink: rand() * 0.9, tilt: (rand() - 0.5) * 12 });
      excluded.push([x, z, 2.6]);
    }
    add('ruin-altar', 'ruin', 'well', ruinX, ruinZ, 0, 0.9, { sink: 0.6 });
    excluded.push([ruinX, ruinZ, 3]);

    // --- bridge ----------------------------------------------------------
    const bridgeX = river(0);
    const bridge = {
      id: 'river-bridge',
      x: bridgeX,
      z: 0,
      y: Math.max(height(bridgeX - 12, 0), height(bridgeX + 12, 0), 0.35),
      width: 7 * scale,
      length: 24 * scale
    };

    // --- scatter ---------------------------------------------------------
    const nearTownOrRoad = (x, z) =>
      Math.hypot(x, z) < townRadius + 4 ||
      roadInfo(x, z).dist < roadInfo(x, z).width * 1.6 ||
      riverDist(x, z) < 9 * scale ||
      Math.hypot(x - ruinX, z - ruinZ) < ruinRadius + 13 ||
      excluded.some((p) => Math.hypot(x - p[0], z - p[1]) < p[2]) ||
      used.some((p) => Math.hypot(x - p[0], z - p[1]) < 2.6);

    function scatter(kind, count, pickAsset, minGap, accept) {
      let placed = 0;
      for (let tries = 0; placed < count && tries < count * 80; tries++) {
        const x = mix(-half + 5, half - 5, rand());
        const z = mix(-half + 5, half - 5, rand());
        if (nearTownOrRoad(x, z)) continue;
        if (accept && !accept(x, z)) continue;
        const asset = pickAsset();
        const p = add(kind + '-' + String(placed).padStart(3, '0'), kind, asset, x, z, rand() * 360, mix(0.82, 1.35, rand()));
        if (!p) continue;
        used.push([x, z]);
        placed++;
      }
      return placed;
    }

    const treeAssets = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'Pine_1', 'Pine_2'];
    const rockAssets = ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'];

    // forests: noise gate keeps trees in groves, plus a dense band north of the river
    scatter('tree', c.treeCount, () => treeAssets[Math.floor(rand() * treeAssets.length)], 3.4, (x, z) => {
      const grove = fbm(s + 61, x / 44, z / 44, 3);
      const pine = x > river(0) ? 0.06 : 0;
      return grove + pine > 0.4;
    });
    scatter('rock', c.rockCount, () => rockAssets[Math.floor(rand() * rockAssets.length)], 2.6, (x, z) => slope(x, z) > 0.08 || rand() < 0.25);
    scatter('bush', c.bushCount, () => (rand() < 0.3 ? 'Bush_Common_Flowers' : 'Bush_Common'), 2.2);

    // --- river path for the water mesh -----------------------------------
    const riverPoints = [];
    for (let z = -half - 4; z <= half + 4; z += step) riverPoints.push([river(z), z]);

    const spawn = {
      x: 2 * scale,
      z: -58 * scale,
      y: height(2 * scale, -58 * scale) + 0.1,
      yaw: 0
    };

    const town = {
      name: 'Hollowmere',
      center: { x: 0, z: 0 },
      radius: townRadius,
      plazaRadius,
      plazaY: height(0, 0)
    };

    return {
      config: c,
      seed: s,
      size: c.size,
      step,
      half,
      scale,
      grid: { n, heights },
      waterLevel: WATER_LEVEL,
      height,
      normal,
      slope,
      surface,
      river,
      riverDist,
      roadDist,
      roads,
      town,
      ruin: { x: ruinX, z: ruinZ, radius: ruinRadius },
      objects,
      buildings,
      markers,
      bridge,
      riverPoints,
      spawn,
      // triangle mesh helpers for renderer/tests
      indices() {
        const idx = [];
        for (let j = 0; j < n - 1; j++) {
          for (let i = 0; i < n - 1; i++) {
            const a = j * n + i;
            idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
          }
        }
        return idx;
      }
    };
  }

  return { generate, defaults, WATER_LEVEL };
});
