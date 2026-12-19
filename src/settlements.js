/*
 * Vaelwyn settlements — deterministic layouts for the global settlement lattice.
 *
 * Given a site from src/geography.js (kind, position, radius, seed, continent,
 * demon flag) this builds the settlement's objects: houses, the chief's house,
 * the market green, wells, lamps, ruins, and the waypoint. It is pure data: the
 * world adds objects through `add()` (which applies overrides, terrain height and
 * chunk filtering), and the renderer turns them into geometry.
 *
 * Engine-free: browser (globalThis.VaelwynSettlements) and node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynSettlements = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // street furniture sized against the tallest traveller (2.08 m): the 1.25 m
  // Procedural furniture uses the original scale convention. The larger well
  // has a wider stone basin and roof. Colliders follow the same scale.
  const LAMP_SCALE = 2.78, WELL_SCALE = 2.6;
  const WATER = -0.62;
  const mix = (a, b, t) => a + (b - a) * t;

  function rng(seed) {
    let n = seed >>> 0;
    return function () {
      n = (n + 0x6d2b79f5) | 0;
      let t = Math.imul(n ^ (n >>> 15), 1 | n);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

  // scratch: [ox, oz] of buildings placed during the current build
  let placedList = [];

  // ---------------------------------------------------------------- geometry
  // House footprints, lanes and fences all share one frame: local +x maps to
  // (cos r, −sin r) and local +z (the door side) maps to (sin r, cos r), which
  // is the renderer's PlayCanvas Y euler and the collider's yaw = −rotation.
  const HOUSE_S = 0.98;                 // houses render at 0.98 scale
  const STEP_REACH = 1.0;               // door point sits 1.0 m past the front wall
  const FENCE_LEN = 2.90;               // sw_fence mesh length at scale 1 (1.0 m tall)
  const FENCE_SCALE = 1.18;             // 1.18 m tall, 3.42 m long: taller, still under the 1.53 m jump apex
  const FENCE_PITCH = FENCE_LEN * FENCE_SCALE;   // 3.422 m: one piece, laid end to end
  const FENCE_HW = 1.45 * FENCE_SCALE;  // collider half length (mesh half length 1.45 m at scale 1)
  const FENCE_HD = 0.14 * FENCE_SCALE;  // collider half depth
  const FENCE_SINK = 0.08;              // sunk slightly so slopes never open a gap under a run

  // Street-grid parameters per settlement kind. `half` is half the lane width,
  // `off` how far a frontage row's house centres stand from the street centre
  // (lane edge + ~0.7 m verge + 1.0 m door steps + half the deepest house),
  // `pitch` the spacing of parallel back streets (two house depths + front
  // verges + a 0.45 m gap between back walls) and `front` the frontage slot pitch.
  const STREETS = {
    hamlet:            { half: 1.5, off: 10.8, pitch: 32, front: 16 },
    abandoned_hamlet:  { half: 1.8, off: 6.3,  pitch: 16.2, front: 6.4 },
    village:           { half: 1.8, off: 10.8, pitch: 33, front: 16 },
    abandoned_village: { half: 1.8, off: 6.3,  pitch: 20.8, front: 8.0 },
    town:              { half: 2.3, off: 11.2, pitch: 34, front: 16 },
    abandoned_town:    { half: 2.3, off: 6.8,  pitch: 19.2, front: 6.4 },
    city:              { half: 2.6, off: 11.5, pitch: 34, front: 16 },
    abandoned_city:    { half: 2.6, off: 7.1,  pitch: 19.8, front: 6.4 }
  };

  function hashU32(n) {
    n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0;
    n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); n = n ^ (n >>> 15);
    return n >>> 0;
  }
  // Which way a settlement's back streets run: 'x' = streets parallel to the
  // x lane (doors face ±z), 'z' = parallel to the z lane (doors face ±x). The
  // two main cross lanes still get frontage in both cases, so every settlement
  // has houses facing all four cardinal directions. Derived from the seed
  // alone so siteLanes() and build() always agree.
  function rowAxisFor(site) {
    return (hashU32(((site.seed || 1) >>> 0) ^ 0x9e3779b9) & 1) ? 'z' : 'x';
  }

  // Main cross lane half-lengths, shared by siteLanes() and the frontage grid.
  function mainLaneHalves(site) {
    const R = site.radius, ab = !!site.abandoned, k = site.kind;
    const walled = (k === 'town' || k === 'abandoned_town') ? 0.86 : (k === 'city' || k === 'abandoned_city') ? 0.93 : 0.9;
    const cityGate = k === 'city' ? R * 0.94 + 5.2 : null;
    return {
      x: k === 'inn' ? 7 : ab ? R * 0.55 : cityGate || R * walled,
      z: k === 'inn' ? 0 : ab ? R * 0.5 : cityGate || R * walled
    };
  }

  function streetPlan(site) {
    const S = STREETS[site.kind];
    if (!S) return null;
    const L = LAYOUT[site.kind] || LAYOUT.village;
    const R = site.radius, wallR = R * L.wallFrac, maxR = wallR - L.edge;
    const isTown = site.kind === 'town' || site.kind === 'abandoned_town';
    const isCity = site.kind === 'city' || site.kind === 'abandoned_city';
    const thick = isCity ? WALLS.city.thickness : isTown ? WALLS.town.thickness : 0;
    const walledFamily = isTown || isCity;
    const limitR = walledFamily ? maxR + 3.6 - 1.4 : wallR - 1.2;   // no footprint reaches nearer than 1.2 m to a fence ring / 1.2 m inside a stone wall face
    return {
      S, L, axis: rowAxisFor(site), maxR, wallR, limitR,
      laneLimit: walledFamily ? limitR : wallR - 0.7,
      innerMidR: isCity ? R * 0.3 + 0.4 : 0, cityInner: isCity ? R * 0.3 : 0,
      higherR: isCity ? R * 0.5 : 0, divX: isCity ? R * 0.22 : 0, isCity, isTown
    };
  }

  // Intervals along the row axis where a street at perpendicular offset p has
  // a continuous carriageway (a city street is cut by its inner ring and
  // dividing walls, and a street running along a dividing wall is dropped).
  function streetRuns(plan, p, halfLen) {
    let runs = [[-halfLen, halfLen]];
    if (!plan.isCity) return runs;
    const cut = (c0, c1) => {
      const out = [];
      for (const iv of runs) {
        if (c1 <= iv[0] || c0 >= iv[1]) { out.push(iv); continue; }
        if (c0 > iv[0]) out.push([iv[0], Math.min(iv[1], c0)]);
        if (c1 < iv[1]) out.push([Math.max(iv[0], c1), iv[1]]);
      }
      runs = out;
    };
    const { innerMidR, divX } = plan;
    if (Math.abs(p) < innerMidR + 7.6) {
      const xo = Math.sqrt(Math.max(0, (innerMidR + 7.6) ** 2 - p * p));
      const xi = Math.abs(p) < innerMidR - 7.6 ? Math.sqrt((innerMidR - 7.6) ** 2 - p * p) : 0;
      cut(-xo, -xi); cut(xi, xo);
    }
    const higherR = plan.higherR;
    if (higherR && Math.abs(p) < higherR + 7.6) {
      const xo = Math.sqrt(Math.max(0, (higherR + 7.6) ** 2 - p * p));
      const xi = Math.abs(p) < higherR - 7.6 ? Math.sqrt((higherR - 7.6) ** 2 - p * p) : 0;
      cut(-xo, -xi); cut(xi, xo);
    }
    return runs.filter((iv) => iv[1] - iv[0] >= 7.0);
  }

  // ------------------------------------------------------- footprint helpers
  // A footprint is a house's wall rectangle plus its front step strip, both as
  // oriented rectangles in settlement-local coordinates.
  function makeFoot(ox, oz, rot, W, D, step) {
    const r = ((rot || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const hx = (W * HOUSE_S) / 2, hz = (D * HOUSE_S) / 2;
    const L = step === undefined ? STEP_REACH : step;
    const f = { x: ox, z: oz, cos: c, sin: s, hx, hz, rot: rot || 0, W: W * HOUSE_S, D: D * HOUSE_S };
    f.rects = [{ x: ox, z: oz, cos: c, sin: s, hx, hz }];
    if (L > 0) {
      const lz = hz + L / 2;
      f.rects.push({ x: ox + lz * s, z: oz + lz * c, cos: c, sin: s, hx, hz: L / 2 });
    }
    return f;
  }

  // Separating-axis test for two oriented rectangles (optional pad around each).
  function obbOverlap(a, b, pad) {
    pad = pad || 0;
    const dx = b.x - a.x, dz = b.z - a.z;
    const axes = [[a.cos, -a.sin], [a.sin, a.cos], [b.cos, -b.sin], [b.sin, b.cos]];
    for (const ax of axes) {
      const ux = ax[0], uz = ax[1];
      const ra = a.hx * Math.abs(a.cos * ux - a.sin * uz) + a.hz * Math.abs(a.sin * ux + a.cos * uz) + pad;
      const rb = b.hx * Math.abs(b.cos * ux - b.sin * uz) + b.hz * Math.abs(b.sin * ux + b.cos * uz) + pad;
      if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
    }
    return true;
  }

  function housesOverlap(f, g, pad) {
    for (const a of f.rects) for (const b of g.rects) if (obbOverlap(a, b, pad || 0)) return true;
    return false;
  }

  // Is a point inside the house (walls or front steps) grown by pad?
  function pointInFoot(px, pz, f, pad) {
    pad = pad || 0;
    const dx = px - f.x, dz = pz - f.z;
    const lx = dx * f.cos - dz * f.sin, lz = dx * f.sin + dz * f.cos;
    return Math.abs(lx) <= f.hx + pad && lz >= -f.hz - pad && lz <= f.hz + STEP_REACH + pad;
  }

  // Distance from a point to a footprint (walls + steps); 0 when inside.
  function rectPointDist(rc, px, pz) {
    const dx = px - rc.x, dz = pz - rc.z;
    const lx = dx * rc.cos - dz * rc.sin, lz = dx * rc.sin + dz * rc.cos;
    const qx = Math.max(Math.abs(lx) - rc.hx, 0), qz = Math.max(Math.abs(lz) - rc.hz, 0);
    return Math.hypot(qx, qz);
  }
  function footPointDist(f, px, pz) {
    let d = Infinity;
    for (const rc of f.rects) d = Math.min(d, rectPointDist(rc, px, pz));
    return d;
  }

  // Does segment a→b touch the house (walls or front steps) grown by pad?
  function segHitsFoot(ax, az, bx, bz, f, pad) {
    pad = pad || 0;
    const dxa = ax - f.x, dza = az - f.z, dxb = bx - f.x, dzb = bz - f.z;
    const p0x = dxa * f.cos - dza * f.sin, p0z = dxa * f.sin + dza * f.cos;
    const p1x = dxb * f.cos - dzb * f.sin, p1z = dxb * f.sin + dzb * f.cos;
    const x0 = -f.hx - pad, x1 = f.hx + pad, z0 = -f.hz - pad, z1 = f.hz + STEP_REACH + pad;
    let t0 = 0, t1 = 1;
    const ddx = p1x - p0x, ddz = p1z - p0z;
    const p = [-ddx, ddx, -ddz, ddz], q = [p0x - x0, x1 - p0x, p0z - z0, z1 - p0z];
    for (let i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-9) { if (q[i] < 0) return false; continue; }
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t1 - t0 >= 0;
  }

  // Farthest corner of the house (with front steps) from the settlement centre.
  function footInside(f, limitR) {
    const lim2 = limitR * limitR;
    for (const rc of f.rects) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const lx = sx * rc.hx, lz = sz * rc.hz;
        const x = rc.x + lx * rc.cos + lz * rc.sin, z = rc.z - lx * rc.sin + lz * rc.cos;
        if (x * x + z * z > lim2) return false;
      }
    }
    return true;
  }

  // A lane as an oriented rectangle (all settlement lanes are axis-aligned).
  function laneRect(lane, pad) {
    const ax = lane.a[0], az = lane.a[1], bx = lane.b[0], bz = lane.b[1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
    return { x: (ax + bx) / 2, z: (az + bz) / 2, cos: dx / len, sin: -dz / len,
      hx: len / 2 + (pad || 0), hz: lane.width / 2 + (pad || 0) };
  }
  function footHitsLane(f, lane, pad) {
    const lr = laneRect(lane, 0);
    for (const rc of f.rects) if (obbOverlap(rc, lr, pad || 0)) return true;
    return false;
  }
  function pointLaneDist(px, pz, lane) {
    const ax = lane.a[0], az = lane.a[1], bx = lane.b[0], bz = lane.b[1];
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
    const t = clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1);
    return Math.hypot(px - (ax + vx * t), pz - (az + vz * t)) - lane.width / 2;
  }
  function lanesHitPoint(px, pz, lanes, pad) {
    for (const l of lanes) if (pointLaneDist(px, pz, l) < (pad || 0)) return true;
    return false;
  }
  // Does segment a→b pass through an oriented rectangle grown by pad?
  function segHitsRect(ax, az, bx, bz, rc, pad) {
    pad = pad || 0;
    const dxa = ax - rc.x, dza = az - rc.z, dxb = bx - rc.x, dzb = bz - rc.z;
    const p0x = dxa * rc.cos - dza * rc.sin, p0z = dxa * rc.sin + dza * rc.cos;
    const p1x = dxb * rc.cos - dzb * rc.sin, p1z = dxb * rc.sin + dzb * rc.cos;
    const x0 = -rc.hx - pad, x1 = rc.hx + pad, z0 = -rc.hz - pad, z1 = rc.hz + pad;
    let t0 = 0, t1 = 1;
    const ddx = p1x - p0x, ddz = p1z - p0z;
    const p = [-ddx, ddx, -ddz, ddz], q = [p0x - x0, x1 - p0x, p0z - z0, z1 - p0z];
    for (let i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-9) { if (q[i] < 0) return false; continue; }
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t1 - t0 >= 0;
  }
  // does segment a→b pass through a lane corridor (grown by pad)?
  function segHitsLane(ax, az, bx, bz, lane, pad) {
    return segHitsRect(ax, az, bx, bz, laneRect(lane, 0), pad || 0);
  }

  // plaza/green clearing radius by kind
  const CLEAR = {
    home: 16.5, hamlet: 7, village: 10.5, town: 14, city: 19, inn: 4.5,
    abandoned_hamlet: 6.5, abandoned_village: 9, abandoned_town: 12, abandoned_city: 16, ruin: 12
  };

  // Residential house bands (commercial and public buildings are extra and
  // never counted). Geography also carries these on each site as
  // `site.residential`; this fallback keeps hand-built test sites working.
  const RES_BANDS = {
    hamlet: [4, 7], village: [100, 150], town: [300, 500], city: [1000, 1500],
    abandoned_hamlet: [5, 15], abandoned_village: [24, 40], abandoned_town: [300, 500], abandoned_city: [1000, 1300]
  };
  // House-plot lattices by settlement kind. Rows run east-west and every other
  // row is offset by half a pitch, so detached houses (smallest footprint the
  // house layout allows: 5.2 x 4.4 m, plus front steps) sit in staggered rows
  // with alleys between. `lane` is the half-width kept clear of houses beside
  // the cross lanes, `edge` the clearance to the wall / shelf edge, and
  // `wallFrac` the boundary radius as a fraction of the site radius. The
  // lattices always yield more plots than the top of the residential band, so
  // every site deterministically lands inside its band.
  // `lane` is half the widest house (3.15 m) plus half the lane width, rounded
  // up, so walls never intrude on the cross lanes. Largest house: 6.3 x 5.05 m
  // with its two entry steps reaching 0.76 m from the front wall; pz minus the
  // deepest house keeps at least 0.4 m between rows.
  const LAYOUT = {
    hamlet:            { px: 6.6, pz: 6.2, edge: 3.8, lane: 4.8, wallFrac: 0.94, two: 0.08, three: 0 },
    abandoned_hamlet:  { px: 6.6, pz: 6.2, edge: 3.8, lane: 4.8, wallFrac: 0.94, two: 0.05, three: 0 },
    village:           { px: 8.2, pz: 7.2, edge: 3.8, lane: 5.0, wallFrac: 0.84, two: 0.28, three: 0 },
    abandoned_village: { px: 8.2, pz: 7.2, edge: 3.8, lane: 5.0, wallFrac: 0.84, two: 0.16, three: 0 },
    town:              { px: 7.6, pz: 6.8, edge: 3.8, lane: 5.6, wallFrac: 0.89, two: 0.72, three: 0 },
    abandoned_town:    { px: 7.6, pz: 6.8, edge: 3.8, lane: 5.6, wallFrac: 0.89, two: 0.43, three: 0 },
    city:              { px: 8.0, pz: 7.2, edge: 3.9, lane: 5.9, wallFrac: 0.94, two: 0.85, three: 0.22 },
    abandoned_city:    { px: 7.8, pz: 7.2, edge: 3.9, lane: 5.9, wallFrac: 0.94, two: 0.51, three: 0.13 }
  };
  // Reserved landmark clearances (barn, windmill) by settlement size
  // `rad` is the centre-to-centre exclusion against a house plot (largest
  // house half-width 3.15 m + barn scaled half-width 3.2 m = 6.35 m).
  const LANDMARKS = {
    barn:     { clearance: 5.8, rad: 6.4, minR: 0.5,  maxR: 0.68, scale: 0.7 },
    windmill: { clearance: 4.6, rad: 5.2, minR: 0.58, maxR: 0.78, scale: 0.72 }
  };

  // Intact fortification masonry for inhabited towns and cities. Every wall is
  // a continuous polyline of straight segments with shared endpoints (no cracks
  // to slip through at any approach angle), built procedurally by the renderer
  // from these dimensions. `height` is the wall body above its foot, `merlon`
  // the battlement above that, `embed` how deep the foot is sunk below the
  // sampled terrain so slopes never open a gap, `clearance` the headroom under
  // a gatehouse arch, and `towerScale` the town's gate lookout scale.
  // Cities use round masonry towers. Damaged `kk_wall_*` models stay
  // reserved for ruins and abandoned settlements.
  const BAILEY_X = 23, BAILEY_Z = 20;
  const WALLS = {
    town:   { height: 4.2, thickness: 1.2, seg: 5.6, embed: 1.8, merlon: 0.45, clearance: 2.9, towerScale: 0.65 },
    city:   { height: 18.0, thickness: 3.2, seg: 6.4, embed: 3.0, merlon: 1.2,  clearance: 5.8, towerScale: 1.4 },
    inner:  { height: 24.0, thickness: 4.2, seg: 5.8, embed: 2.6, merlon: 1.05, clearance: 5.2, towerScale: 0.95 },
    divide: { height: 8.8,  thickness: 1.3, seg: 5.6, embed: 2.2, merlon: 0.95, clearance: 4.4, towerScale: 0 }
  };
  // Gate directions (quarter turns, 0 = +x) of a site's outer wall: towns get
  // the seed's 1–3 gates, cities all four, everything else none.
  function gateDirsFor(site) {
    if (!site) return [];
    if (site.lakeTown) return [1];
    if (site.kind === 'town') return townGateDirs(site.seed);
    if (site.kind === 'city') return [0, 1, 2, 3];
    return [];
  }

  function residentialBand(site) {
    const base = RES_BANDS[site.kind];
    if (site.residential && site.residential.length === 2) return site.residential;
    return base || null;
  }

  // A town's 1–3 wall gates as directions in quarter turns: 0 = +x (east),
  // 1 = +z (south), 2 = -x (west), 3 = -z (north). At least one gate always
  // opens onto the cross lanes; the other lane mouths end at the wall.
  function townGateDirs(seed) {
    const r = rng(((seed >>> 0) ^ 0x6a7e) >>> 0);
    const count = 1 + Math.floor(r() * 3);              // 1, 2 or 3 gates
    const dirs = [0, 1, 2, 3];
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = dirs[i]; dirs[i] = dirs[j]; dirs[j] = tmp;
    }
    return dirs.slice(0, count).sort((a, b) => a - b);
  }

  // Street lanes through a settlement: a cross (x and z axes) for inhabited
  // settlements, a broken lane for abandoned ones, plus the back streets the
  // frontage rows stand along. Returned in world coords. The cross lanes keep
  // their `-lane-x` / `-lane-z` ids (they carry the gates/road mouths); back
  // streets are `-lane-b<n>` and never link to the continental roads.
  function baseSiteLanes(site) {
    const out = [];
    if (site.kind === 'ruin') return out;
    if (site.home) return out; // Hollowmere keeps its own lanes
    const cobbled = ['village', 'town', 'city'].includes(site.kind);
    const surface = cobbled ? 'cobblestone' : 'dirt';
    const width = site.kind === 'city' ? 5.2 : site.kind === 'town' ? 4.6 : site.kind === 'hamlet' ? 3.0 : site.kind === 'inn' ? 3.2 : 3.6;
    const len = mainLaneHalves(site);
    const lenX = len.x, lenZ = len.z;
    const tag = site.id;
    const plan = streetPlan(site);
    // An intact city keeps the castle at its heart: the main cross lanes stop
    // at the square of streets round the castle green (the first back streets,
    // at ±pitch) instead of running through the keep. The spokes still cross
    // the inner wall gates and reach the ring lanes on all four sides.
    const ring = (site.kind === 'city' && !site.abandoned && plan) ? plan.S.pitch : 0;
    const cutX = ring && lenX > ring + 4 ? ring : 0;
    const cutZ = ring && lenZ > ring + 4 ? ring : 0;
    if (cutX) {
      out.push({ id: tag + '-lane-x', a: [site.x - lenX, site.z], b: [site.x - cutX, site.z], width, surface });
      out.push({ id: tag + '-lane-x2', a: [site.x + cutX, site.z], b: [site.x + lenX, site.z], width, surface });
    } else {
      out.push({ id: tag + '-lane-x', a: [site.x - lenX, site.z], b: [site.x + lenX, site.z], width, surface });
    }
    if (lenZ > 0) {
      if (cutZ) {
        out.push({ id: tag + '-lane-z', a: [site.x, site.z - lenZ], b: [site.x, site.z - cutZ], width, surface });
        out.push({ id: tag + '-lane-z2', a: [site.x, site.z + cutZ], b: [site.x, site.z + lenZ], width, surface });
      } else {
        out.push({ id: tag + '-lane-z', a: [site.x, site.z - lenZ], b: [site.x, site.z + lenZ], width, surface });
      }
    }
    if (site.kind === 'inn') return out;      // one road through the inn's yard, in front of its door
    // back streets: parallel to the settlement's row axis, laid out by the
    // same street plan the house plots use, cut by city walls and corridors
    if (!plan) return out;
    const S = plan.S;
    let n = 0;
    if (ring) {
      // the castle approach: a spur from the ring across the green to the
      // keep's front steps (the keep's door faces +z), so the keep opens onto
      // the lane network like every other door
      if (cutZ) out.push({ id: tag + '-lane-keep', back: true, a: [site.x, site.z + 12.5], b: [site.x, site.z + ring], width, surface });
      // the two sides of the castle ring the back streets do not already lay
      // (row axis 'x' → back streets run along x at z = ±pitch, so add the x = ±pitch sides)
      for (const sgn of [-1, 1]) {
        if (plan.axis === 'x') {
          out.push({ id: tag + '-lane-b' + (n++), back: true, a: [site.x + sgn * ring, site.z - ring], b: [site.x + sgn * ring, site.z + ring], width, surface });
        } else {
          out.push({ id: tag + '-lane-b' + (n++), back: true, a: [site.x - ring, site.z + sgn * ring], b: [site.x + ring, site.z + sgn * ring], width, surface });
        }
      }
    }
    for (let s = 1; s * S.pitch - S.off <= plan.maxR + 0.5; s++) {
      const p = s * S.pitch;
      const halfLen = Math.sqrt(Math.max(0, plan.laneLimit * plan.laneLimit - p * p));
      if (halfLen < 5) break;
      for (const sgn of [-1, 1]) {
        const pp = sgn * p;
        const runs = streetRuns(plan, pp, halfLen);
        for (const run of runs) {
          const id = tag + '-lane-b' + (n++);
          if (plan.axis === 'x') out.push({ id, back: true, a: [site.x + run[0], site.z + pp], b: [site.x + run[1], site.z + pp], width, surface });
          else out.push({ id, back: true, a: [site.x + pp, site.z + run[0]], b: [site.x + pp, site.z + run[1]], width, surface });
        }
      }
    }
    return out;
  }

  // Bend the street network and its plots together. Keep the centre, gates
  // and city inner wall fixed so their connections remain exact.
  function bend(site, x, z) {
    if (!['village', 'town', 'city'].includes(site.kind)) return [x, z];
    const R = site.radius, r = Math.hypot(x, z);
    const fade = Math.min(1, r / 30, Math.max(0, (R * 0.80 - r) / 30),
      site.kind === 'city' ? Math.abs(r - R * 0.5) / 22 : 1);
    const phase = ((site.seed || 1) % 628) / 100;
    // Town streets curve around the centre as they approach the wall.
    // Apply the same mapping to plots and lanes, with fixed gate positions.
    if (site.kind === 'town') {
      const turn = 0.08 * Math.sin(Math.PI * Math.min(1, r / (R * 0.80)));
      const c = Math.cos(turn), s = Math.sin(turn);
      [x, z] = [x * c - z * s, x * s + z * c];
    }
    return [x + 5.5 * fade * Math.sin(z / 27 + phase),
      z + 5.5 * fade * Math.sin(x / 31 + phase * 1.7)];
  }

  function computeSiteLanes(site) {
    if (site.kind === 'inn') site = Object.assign({}, site, { kind: 'hamlet' });
    let lanes = baseSiteLanes(site);
    // Two approaches join the main street at staggered junctions around the
    // market. Keep the outer endpoints fixed for fences and wall gates.
    if (['hamlet', 'village', 'town'].includes(site.kind) && !site.abandoned) {
      const cross = lanes.find(l => l.id === site.id + '-lane-z');
      if (cross) {
        const j = Math.min(20, site.radius * 0.26);
        const sign = (site.seed & 1) ? 1 : -1;
        const mid = site.z;
        const parts = [];
        for (const side of [-1, 1]) {
          const start = side < 0 ? cross.a : cross.b;
          const join = [site.x + side * sign * j, mid];
          const elbow = [site.x + side * sign * j * 0.30, mid + side * j * 0.70];
          parts.push(Object.assign({}, cross, { id: cross.id + '-outer' + side, a: start, b: elbow, ends: ['a'] }));
          parts.push(Object.assign({}, cross, { id: cross.id + '-join' + side, a: elbow, b: join, ends: [] }));
        }
        lanes = lanes.filter(l => l !== cross).concat(parts);
      }
    }
    if (!['village', 'town', 'city'].includes(site.kind)) {
      return lanes.map(l => Object.assign({}, l, { mouths: l.back ? [] : (l.ends || ['a', 'b']) }));
    }
    const out = [];
    for (const l of lanes) {
      const dx = l.b[0] - l.a[0], dz = l.b[1] - l.a[1];
      const cuts = [0, 1], len2 = dx * dx + dz * dz;
      for (const other of lanes) {
        const vx = other.b[0] - other.a[0], vz = other.b[1] - other.a[1];
        const den = dx * vz - dz * vx;
        if (Math.abs(den) < 1e-8) continue;
        const ax = other.a[0] - l.a[0], az = other.a[1] - l.a[1];
        const t = (ax * vz - az * vx) / den, u = (ax * dz - az * dx) / den;
        if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) cuts.push(t);
      }
      cuts.sort((a, b) => a - b);
      let part = 0;
      const at = (t) => {
        const p = bend(site, l.a[0] - site.x + dx * t, l.a[1] - site.z + dz * t);
        return [site.x + p[0], site.z + p[1]];
      };
      for (let k = 1; k < cuts.length; k++) {
        const a = cuts[k - 1], b = cuts[k];
        if (b - a < 1e-8) continue;
        const n = Math.max(1, Math.ceil(Math.sqrt(len2) * (b - a) / 24));
        for (let j = 0; j < n; j++) {
          const t0 = a + (b - a) * j / n, t1 = a + (b - a) * (j + 1) / n;
          out.push(Object.assign({}, l, {
            id: l.id + '-part' + (part++), a: at(t0), b: at(t1), back: !!l.back,
            mouths: l.back ? [] : [...(t0 < 1e-8 && (!l.ends || l.ends.includes('a')) ? ['a'] : []), ...(t1 > 1 - 1e-8 && (!l.ends || l.ends.includes('b')) ? ['b'] : [])]
          }));
        }
      }
    }
    // Carry village exits through the fields before linking them to the
    // continental roads. Only the outer ends are road-link mouths.
    if (site.kind === 'village' && !site.abandoned) {
      const exits = [];
      for (const l of out) {
        for (const key of l.mouths || []) {
          const p = l[key], dx = p[0] - site.x, dz = p[1] - site.z;
          const d = Math.hypot(dx, dz), reach = site.radius * 1.025;
          if (!d || d >= reach) continue;
          const end = [site.x + dx * reach / d, site.z + dz * reach / d];
          exits.push({ id: l.id + '-field-exit-' + key, a: p, b: end,
            width: l.width, surface: l.surface, back: false, mouths: ['b'] });
        }
        l.mouths = [];
      }
      out.push(...exits);
    }
    return out;
  }

  const laneCache = new WeakMap();
  function siteLanes(site) {
    let lanes = laneCache.get(site);
    if (!lanes) { lanes = computeSiteLanes(site); laneCache.set(site, lanes); }
    return lanes;
  }

  // Every frontage slot the street plan offers, in settlement-local coords:
  // { ox, oz, rot, rr }. Rows line both sides of the main cross lanes and of
  // every back street; their doors face the street (rot 0 +z, 90 +x, 180 −z,
  // 270 −x). A strip beside the perpendicular main lane is left to houses
  // fronting that lane instead, so the two grids never collide.
  function frontageCandidates(site) {
    const plan = streetPlan(site);
    if (!plan) return [];
    const { S, axis, maxR, laneLimit } = plan;
    const halves = mainLaneHalves(site);
    const mainU = axis === 'x' ? halves.x : halves.z;
    const mainV = axis === 'x' ? halves.z : halves.x;
    const off = S.off, front = S.front, pitch = S.pitch;
    const rotFacePlus = axis === 'x' ? 0 : 90;        // door toward +v
    const rotFaceMinus = axis === 'x' ? 180 : 270;    // door toward −v
    const toSite = (u, v) => (axis === 'x' ? [u, v] : [v, u]);
    const out = [];
    // Slots sit at whole multiples of the frontage pitch either side of the
    // perpendicular lane, so the street junction itself always stays open and
    // no house intrudes on the carriageway.
    const addRow = (p, halfLen, rot, runCheck) => {
      const n = Math.floor((halfLen - 0.3) / front);
      for (let k = 1; k <= n; k++) {
        for (const sgn of [-1, 1]) {
          const u = sgn * k * front;
          if (runCheck && !runCheck(u)) continue;
          const [ox, oz] = toSite(u, p);
          const rr = Math.hypot(ox, oz);
          if (rr > maxR + 3) continue;
          out.push({ ox, oz, rot, rr });
        }
      }
    };
    // rows along the main row-axis lane (z = 0 for axis x, x = 0 for axis z)
    addRow(-off, mainU, rotFacePlus);     // nearer the centre than the lane, faces +v
    addRow(off, mainU, rotFaceMinus);     // beyond the lane, faces −v
    // rows along every back street
    for (let s = 1; s * pitch - off <= maxR + 0.5; s++) {
      const p = s * pitch;
      const halfLen = Math.sqrt(Math.max(0, laneLimit * laneLimit - p * p));
      if (halfLen < 5.2) break;
      for (const sgn of [-1, 1]) {
        const pp = sgn * p;
        const runs = streetRuns(plan, pp, halfLen);
        if (!runs.length) continue;
        const inRuns = (u) => runs.some((iv) => u >= iv[0] && u <= iv[1]);
        addRow(pp - off, halfLen, rotFacePlus, inRuns);
        addRow(pp + off, halfLen, rotFaceMinus, inRuns);
      }
    }
    // houses fronting the perpendicular main lane at u = ±off
    const rotPerpPlusU = axis === 'x' ? 270 : 180;    // at u = +off, door toward −u
    const rotPerpMinusU = axis === 'x' ? 90 : 0;      // at u = −off, door toward +u
    const nPerp = Math.floor((mainV - front * 0.5) / front);
    for (let k = 1; k <= nPerp; k++) {
      for (const vsgn of [-1, 1]) {
        const v = vsgn * k * front;
        for (const sgn of [-1, 1]) {
          const u = sgn * off;
          const [ox, oz] = toSite(u, v);
          const rr = Math.hypot(ox, oz);
          if (rr > maxR + 3) continue;
          out.push({ ox, oz, rot: sgn > 0 ? rotPerpPlusU : rotPerpMinusU, rr });
        }
      }
    }
    // deterministic near-centre-first order (ties by position)
    out.sort((a, b) => (a.rr - b.rr) || (a.ox - b.ox) || (a.oz - b.oz));
    return out;
  }

  // Build one settlement. `add(id, kind, asset, x, z, rotation, scale, extra)` is
  // supplied by the world; positions are world coordinates.
  function build(site, helpers) {
    if (site.kind === 'inn') site = Object.assign({}, site, { kind: 'hamlet', roadside: true });
    const riverAt = site.riverVillage && helpers.riverAt;
    const wet = (x, z) => {
      const r = riverAt && riverAt(x, z);
      return !!(r && r.core > 0.035);
    };
    const dryCircle = (x, z, radius) => {
      if (!riverAt) return true;
      if (wet(x, z)) return false;
      for (let d = 2; d <= radius + 1; d += 2) {
        const n = Math.max(8, Math.ceil(d * Math.PI));
        for (let i = 0; i < n; i++) {
          const a = i * 2 * Math.PI / n;
          if (wet(x + Math.cos(a) * d, z + Math.sin(a) * d)) return false;
        }
      }
      return true;
    };
    const streetProps = [];
    const add = (id, kind, asset, x, z, rotation, scale, extra) => {
      if (riverAt && kind !== 'bridge' && kind !== 'building' && kind !== 'wall' && kind !== 'fortTower') {
        const radius = kind === 'crop' ? (extra.fieldHalf || 4.5) * 1.42 : 1.8;
        if (!dryCircle(x, z, radius)) return null;
      }
      const obj = helpers.add(id, kind, asset, x, z, rotation, scale, extra);
      if (obj && kind === 'prop') streetProps.push([x - site.x, z - site.z]);
      return obj;
    };
    const r = rng(site.seed || 1);
    const cx = site.x, cz = site.z;
    const R = site.radius;
    const clear = CLEAR[site.kind] || 10;
    const tag = site.id;
    const demon = !!site.demon;
    let n = 0;
    const name = site.name;

    const buildingAt = (ox, oz, rot, opts) => {
      opts = opts || {};
      const d = Math.hypot(ox, oz);
      if (d > R - 3.4) return false;
      if (d < clear && !opts.centre) return false;
      const width = opts.width || (4.2 + (r() < 0.4 ? 1.2 : 0) + (r() < 0.15 ? 0.6 : 0));
      const depth = opts.depth || (4.2 + (r() < 0.35 ? 0.8 : 0));
      const storeys = opts.storeys || 1;
      const tint = opts.tint || {
        wall: 0.9 + r() * 0.2,
        roofHue: [0.82 + r() * 0.34, 0.84 + r() * 0.3, 0.78 + r() * 0.3]
      };
      const p = add(tag + '-b' + (n++), 'building', 'house', cx + ox, cz + oz, rot, 1, Object.assign({
        width, depth, storeys, tint, site: name, siteId: tag, settlement: site.kind,
        tier: site.tier, abandoned: !!site.abandoned
      }, opts.extra || {}));
      return !!p;
    };
    const ruinAt = (ox, oz, rot, sc) => {
      add(tag + '-r' + (n++), 'ruin', 'Wall_Plaster_Straight', cx + ox, cz + oz, rot, sc || 1.05,
        { sink: r() * 1.0, tilt: (r() - 0.5) * 16, site: name, siteId: tag, residential: true });
    };

    // ------------------------------------------------------------ inn: one big house by the road
    // ------------------------------------------------------------ ruined sites
    // A broken ring of real ruin masonry (KayKit dungeon walls, pillars, columns
    // and rubble) around a ruined chapel and shrine altar, with standing stones,
    // a treasure chest and fallen blocks. No intact plaster walls.
    if (site.kind === 'ruin') {
      const count = 10 + Math.floor(r() * 4);
      const wallPool = ['kk_wall_broken', 'kk_wall_broken', 'kk_wall_cracked', 'kk_wall_half'];
      for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 2 + (r() - 0.5) * 0.12;
        const rad = R * (0.54 + r() * 0.14);
        const asset = pick(wallPool, r());
        const sc = 0.8 + r() * 0.3;
        add(tag + '-r' + (n++), 'ruin', asset, cx + Math.cos(t) * rad, cz + Math.sin(t) * rad,
          -((t * 180) / Math.PI) + 90 + (r() - 0.5) * 14, sc,
          { sink: 0.12 + r() * 0.35, tilt: (r() - 0.5) * 12, site: name, siteId: tag });
      }
      // pillars and broken columns at the cardinal points inside the ring
      for (let i = 0; i < 6; i++) {
        const t = (i / 6) * Math.PI * 2 + 0.4;
        const rad = R * 0.34;
        add(tag + '-pillar-' + i, 'ruin', r() < 0.6 ? 'kk_pillar' : 'kk_column',
          cx + Math.cos(t) * rad, cz + Math.sin(t) * rad, r() * 360, 0.85 + r() * 0.25,
          { sink: 0.08 + r() * 0.22, tilt: (r() - 0.5) * 8, site: name });
      }
      // fallen rubble and blocks
      const rub = 4 + Math.floor(r() * 3);
      for (let i = 0; i < rub; i++) {
        const t = r() * Math.PI * 2, rad = R * (0.22 + r() * 0.45);
        add(tag + '-rubble-' + i, 'ruin', r() < 0.5 ? 'kk_rubble_half' : 'kk_rubble_large',
          cx + Math.cos(t) * rad, cz + Math.sin(t) * rad, r() * 360, 0.55 + r() * 0.35,
          { sink: 0.1 + r() * 0.25, tilt: (r() - 0.5) * 14, site: name });
      }
      // the ruined chapel on the far side of the circle, shrine altar at the heart
      add(tag + '-chapel', 'ruin', 'sw_chapel', cx + R * 0.26, cz - R * 0.3, 35 + r() * 30, 0.72,
        { sink: 0.2, tilt: 3, site: name });
      add(tag + '-altar', 'ruin', 'sw_shrine', cx, cz, r() * 60, 1.35, { sink: 0.05, site: name });
      // standing stones
      const stones = 5 + Math.floor(r() * 3);
      for (let i = 0; i < stones; i++) {
        const t = (i / stones) * Math.PI * 2 + 0.6;
        add(tag + '-stone-' + i, 'ruin', pick(['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'], r()),
          cx + Math.cos(t) * 4.4, cz + Math.sin(t) * 4.4, r() * 360, 1.3 + r() * 0.6, { sink: 0.3, site: name });
      }
      // a forgotten chest among the rubble
      {
        const t = 0.9 + r() * 1.2;
        add(tag + '-chest', 'ruin', 'kk_chest', cx + Math.cos(t) * R * 0.4, cz + Math.sin(t) * R * 0.4,
          r() * 360, 1.05, { sink: 0.05, site: name });
      }
      return;
    }

    // ------------------------------------------------------------ hamlet / village / town / city / abandoned
    const abandoned = !!site.abandoned;
    const isCity = site.kind === 'city' || site.kind === 'abandoned_city';
    const isTown = site.kind === 'town' || site.kind === 'abandoned_town';
    const isVillage = site.kind === 'village' || site.kind === 'abandoned_village';
    const isHamlet = site.kind === 'hamlet' || site.kind === 'abandoned_hamlet';
    const L = LAYOUT[site.kind] || LAYOUT.village;
    const twoStoreyP = L.two, threeStoreyP = L.three;
    // Each settlement has its own identity, derived from its seed: a trade and
    // a palette. It decides what the people do and what the lanes are dressed
    // with, so no two villages or towns read the same.
    const TRADES = ['pastoral', 'timber', 'quarry', 'weaver', 'orchard', 'ferry'];
    const trade = TRADES[Math.floor(r() * TRADES.length)];
    const band = residentialBand(site) || [5, 15];
    const wantDrawn = band[0] + Math.floor(r() * (band[1] - band[0] + 1));
    const cityInner = isCity ? R * 0.3 : 0;   // castle wall radius
    const higherR = R * 0.5;
    // In a city the outer ring is split by two fortified walls running parallel
    // to the z lane into a merchant quarter (east, +x) and a workers' quarter
    // (west, -x), each entered through a gate beside the x lane.
    const divX = isCity ? R * 0.22 : 0;
    const divGateHalf = (isCity ? 3.4 : 0) + 1.4;
    const wallR = R * L.wallFrac;             // boundary (fence / shelf edge)
    const maxR = wallR - L.edge;
    const gates = isTown ? gateDirsFor(site) : [0, 1, 2, 3];
    // Outer stone wall centre line: 0.34 m clear of the front edge of the
    // outermost row of houses (front wall + entry steps), so the ring can
    // never pinch a doorway.
    const outerCls = isCity ? 'city' : 'town';
    const wallMidR = (isCity || isTown) ? maxR + 3.6 + WALLS[outerCls].thickness / 2 : wallR;
    const innerMidR = isCity ? cityInner + 0.4 : 0;    // city castle-ring centre line
    const plan = streetPlan(site);
    const limitR = plan ? plan.limitR : wallR - 1.2;   // no footprint corner passes this radius
    // which city district (or which single rural district) a local point is in
    const districtOf = (ox, oz) => {
      if (!isCity) return isTown ? 'town' : isHamlet ? 'hamlet' : 'village';
      const d = Math.hypot(ox, oz);
      if (d < cityInner) return 'castle';
      if (d < higherR) return 'higher';
      return d < R * 0.76 ? 'middle' : 'lower';
    };
    const roadHalf = site.kind === 'city' ? 3.2 : isTown ? 2.9 : isVillage ? 2.4 : 2.2;

    // ---- street skeleton first: lanes in local coords drive every house plot
    const lanesLocal = siteLanes(site).map((l) => ({
      id: l.id, back: !!l.back, width: l.width, surface: l.surface,
      a: [l.a[0] - cx, l.a[1] - cz], b: [l.b[0] - cx, l.b[1] - cz]
    }));

    // ---- reserved ground: croft fields and landmarks chosen before houses
    const reserved = [];                      // [ox, oz, radius] kept clear of houses
    const isReserved = (ox, oz) => {
      for (const u of reserved) if (Math.hypot(ox - u[0], oz - u[1]) < u[2]) return true;
      return false;
    };

    // The village's fields occupy the band outside the croft fence. Tiles
    // share one orientation and leave narrow tracks between them. The same
    // lane rectangles used for houses keep every exit clear of crops.
    const cropFields = [];
    if (site.kind === 'village' && !abandoned) {
      const angle = ((site.seed || 1) % 360) * Math.PI / 180;
      const co = Math.cos(angle), si = Math.sin(angle), step = 5.2, half = 2.55;
      const extent = Math.ceil(R / step);
      for (let iz = -extent; iz <= extent; iz++) for (let ix = -extent; ix <= extent; ix++) {
        const x = ix * step * co + iz * step * si;
        const z = -ix * step * si + iz * step * co;
        const rc = { x, z, cos: co, sin: si, hx: half, hz: half };
        if (rectPointDist(rc, 0, 0) < R * 0.85) continue;
        let outside = false;
        for (const u of [-half, half]) for (const v of [-half, half]) {
          if (Math.hypot(x + u * co + v * si, z - u * si + v * co) > R * 0.99) outside = true;
        }
        if (outside || lanesLocal.some(l => obbOverlap(rc, laneRect(l, 0), 1.0))) continue;
        cropFields.push([x, z, angle * 180 / Math.PI]);
      }
    }
    // Reserve room for working livestock yards before laying out houses.
    // The barn, fence and animal bounds all use these same coordinates.
    const livestockYards = [];
    if (!abandoned && !site.roadside && (isHamlet || isVillage || isTown || isCity)) {
      const yr = rng(((site.seed || 1) ^ 0x59415244) >>> 0);
      const count = isCity ? 3 : isTown ? 2 : 1;
      const limit = isCity || isTown ? wallMidR - 5 : R * (isHamlet ? 0.90 : 0.84) - 1;
      for (let attempt = 0; attempt < 100 && livestockYards.length < count; attempt++) {
        const a = yr() * Math.PI * 2;
        const rad = isHamlet ? R * (0.50 + yr() * 0.18) :
          isCity ? R * (0.78 + yr() * 0.10) : R * (0.59 + yr() * 0.22);
        const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
        if (rad + 12 > limit || rad < clear + 14) continue;
        if (isCity && Math.abs(rad - innerMidR) < 20) continue;
        if (lanesHitPoint(x, z, lanesLocal, 12.5)) continue;
        if (reserved.some(u => Math.hypot(x - u[0], z - u[1]) < 13 + u[2])) continue;
        livestockYards.push([x, z]);
        reserved.push([x, z, 13]);
      }
    }
    const landmarkRes = { barn: null, windmill: null };
    const reserveSpot = (minR, maxRf, clearance) => {
      for (let t = 0; t < 140; t++) {
        const a = r() * Math.PI * 2, rad = R * (minR + r() * (maxRf - minR));
        const ox = Math.cos(a) * rad, oz = Math.sin(a) * rad;
        if (lanesHitPoint(ox, oz, lanesLocal, 2.6)) continue;
        if (Math.hypot(ox, oz) < clear + 2.2) continue;
        if (isCity) {
          const cr = Math.hypot(ox, oz);
          if (Math.abs(cr - innerMidR) < 8.5) continue;

        }
        if ((isCity || isTown) && Math.abs(Math.hypot(ox, oz) - wallMidR) < 7.0) continue;
        let free = true;
        for (const u of reserved) if (Math.hypot(ox - u[0], oz - u[1]) < clearance + u[2] - 0.4) { free = false; break; }
        if (free) return [ox, oz];
      }
      return null;
    };
    // Hamlets are too small to give ground away before the houses are in:
    // their plots are all needed to reach the bottom of the 5–15 band, so
    // their barn and windmill (if any) are fitted into gaps afterwards.
    if (!abandoned && !isHamlet) {
      // a barn: every inhabited village, town and city edge
      const bs = livestockYards.length ? null : reserveSpot(isVillage ? 0.70 : LANDMARKS.barn.minR, isVillage ? 0.80 : LANDMARKS.barn.maxR, LANDMARKS.barn.clearance - 0.4);
      if (bs) { landmarkRes.barn = bs; reserved.push([bs[0], bs[1], 3.65]); }   // barn collider reach 3.2 + margin
      // a windmill: on the windward edge of most rural sites (not cities)
      if (!isCity && (isVillage || trade === 'pastoral' || trade === 'orchard' || trade === 'weaver' || r() < 0.55)) {
        const ws = reserveSpot(isVillage ? 0.70 : LANDMARKS.windmill.minR, isVillage ? 0.80 : LANDMARKS.windmill.maxR, LANDMARKS.windmill.clearance - 0.4);
        if (ws) { landmarkRes.windmill = ws; reserved.push([ws[0], ws[1], 2.45]); }   // windmill radius 1.95 + margin
      }
    }

    // Decks follow the same lane segments used for paving and routing.
    // The full segment is raised when it crosses a channel, joining the
    // adjacent dry bank at the common settlement floor.
    if (riverAt && Number.isFinite(helpers.bridgeY)) {
      for (let i = 0; i < lanesLocal.length; i++) {
        const l = lanesLocal[i], dx = l.b[0] - l.a[0], dz = l.b[1] - l.a[1];
        const len = Math.hypot(dx, dz), steps = Math.ceil(len / 2);
        let crosses = false;
        for (let j = 0; j <= steps; j++) {
          if (wet(cx + l.a[0] + dx * j / steps, cz + l.a[1] + dz * j / steps)) crosses = true;
        }
        if (!crosses || len < 0.1) continue;
        const yaw = Math.atan2(dz, dx), rot = -yaw * 180 / Math.PI;
        helpers.add(tag + '-river-deck-' + i, 'bridge', 'stone',
          cx + (l.a[0] + l.b[0]) / 2, cz + (l.a[1] + l.b[1]) / 2, rot, 1,
          { length: len + 0.12, width: l.width + 0.3, yaw, rot, y: helpers.bridgeY, site: name });
      }
    }

    // ---- residential plots along the streets -------------------------------
    // Footprints placed so far (walls + front steps): chief, keep and every
    // house. Every candidate slot is checked against them with a separating
    // axis test, so neither houses nor later fences can ever intersect.
    const footprints = [];
    const footFits = (f, pad) => {
      if (isCity && !abandoned) {
        const bailey = { x: 0, z: 0, cos: 1, sin: 0, hx: BAILEY_X + 5, hz: BAILEY_Z + 5 };
        if (f.rects.some((rc) => obbOverlap(rc, bailey, 0.3))) return false;
      }
      if (riverAt) for (const rc of f.rects) {
        if (!dryCircle(cx + rc.x, cz + rc.z, Math.hypot(rc.hx, rc.hz) + 1)) return false;
      }
      if (!footInside(f, limitR)) return false;
      for (const lane of lanesLocal) if (footHitsLane(f, lane, 0.2)) return false;
      for (const g of footprints) if (housesOverlap(f, g, pad === undefined ? 0.08 : pad)) return false;
      return true;
    };
    // Does a footprint touch reserved ground (crofts, barn, windmill)?
    const segHitsReserved = (f) => {
      for (const u of reserved) for (const rc of f.rects) if (rectPointDist(rc, u[0], u[1]) < u[2] + 0.3) return true;
      return false;
    };
    const plots = [];
    if (plan) {
      for (const c of frontageCandidates(site)) {
        const [ox, oz] = bend(site, c.ox, c.oz), rr = Math.hypot(ox, oz);
        const turn = site.kind === 'town' ? 0.08 * Math.sin(Math.PI * Math.min(1, Math.hypot(c.ox, c.oz) / (R * 0.80))) : 0;
        const rot = c.rot - turn * 180 / Math.PI;
        if (rr > maxR + 1.5) continue;
        if (isCity) {
          if (Math.abs(rr - innerMidR) < 7.6 || Math.abs(rr - higherR) < 7.6) continue;

        }
        if (isReserved(ox, oz)) continue;
        // conservative probe: the largest house the layout can draw. Walls and
        // front steps stay outside the green (all green dressing sits within
        // `clear`), inside the boundary, and off every lane and reservation.
        const probe = makeFoot(ox, oz, rot, abandoned ? 6.3 : 13.5, abandoned ? 5.05 : 11.5);
        if (footPointDist(probe, 0, 0) < clear + 0.35) continue;
        if (!footInside(probe, limitR)) continue;
        if (segHitsReserved(probe)) continue;
        let clearOfLanes = true;
        for (const lane of lanesLocal) if (footHitsLane(probe, lane, 0.2)) { clearOfLanes = false; break; }
        if (!clearOfLanes) continue;
        plots.push([ox, oz, rot, rr, probe]);
      }
    }

    // public buildings come first: the guarded castle keep at a city's heart
    if (!abandoned) {
      if (isCity) {
        placedList.push([0, 0, 13]);
        buildingAt(0, 0, 0, {
          width: 20, depth: 17, storeys: 4, centre: true,
          tint: { wall: 1.06, roofHue: [0.92, 0.9, 0.86] },
          extra: {
            chief: true, prefecture: false, castleKeep: true, public: true,
            settlement: site.kind, district: 'castle', trade
          }
        });
        footprints.push(makeFoot(0, 0, 0, 20, 17));
      }
    }

    // the chief's residence (hamlet/village) or the prefecture (town): the
    // largest house, on a street close to the green. Cities put the keep at
    // the centre.
    let chiefPlot = null, chiefFoot = null;
    if (!abandoned && !isCity && plots.length) {
      let best = -1, bestScore = Infinity;
      const reach = isTown ? clear + 34 : clear + 34;
      for (let i = 0; i < plots.length; i++) {
        const p = plots[i];
        if (p[3] <= reach && p[3] < bestScore) { bestScore = p[3]; best = i; }
      }
      if (best >= 0) {
        chiefPlot = plots.splice(best, 1)[0];
        const cf = makeFoot(chiefPlot[0], chiefPlot[1], chiefPlot[2], 14, 11.5);
        // the chief's house is wider (7.2 x 4.8): clear its immediate neighbours
        for (let i = plots.length - 1; i >= 0; i--) {
          const p = plots[i];
          if (housesOverlap(cf, p[4], 0.12)) plots.splice(i, 1);
        }
        placedList.push([chiefPlot[0], chiefPlot[1], 3.6]);
        buildingAt(chiefPlot[0], chiefPlot[1], chiefPlot[2], {
          width: 14, depth: 11.5, storeys: 2,
          tint: { wall: 1.06, roofHue: [0.92, 0.9, 0.86] },
          extra: {
            chief: true, prefecture: isTown, public: isTown,
            // the hamlet/village chief lives in a home (counted in the band);
            // the town's prefecture is a public building and is not counted
            residential: !isTown && !isHamlet, inn: isHamlet, public: isTown || isHamlet,
            settlement: site.kind, district: districtOf(chiefPlot[0], chiefPlot[1]), trade
          }
        });
        footprints.push(cf);
        chiefFoot = cf;
      }
    }

    // The entrance must reach a street in front of the house without
    // crossing its own wall. Bends can move a street away from a frontage.
    const doorFacesLane = (ox, oz, rot, depth) => {
      const a = rot * Math.PI / 180, dx = Math.sin(a), dz = Math.cos(a);
      const x = ox + dx * (depth * HOUSE_S / 2 + 1.5);
      const z = oz + dz * (depth * HOUSE_S / 2 + 1.5);
      let best = Infinity, facing = -1;
      for (const l of lanesLocal) {
        const vx = l.b[0] - l.a[0], vz = l.b[1] - l.a[1];
        const t = clamp(((x - l.a[0]) * vx + (z - l.a[1]) * vz) / (vx * vx + vz * vz || 1), 0, 1);
        const qx = l.a[0] + t * vx - x, qz = l.a[1] + t * vz - z;
        const d = Math.hypot(qx, qz);
        if (d < best) { best = d; facing = qx * dx + qz * dz; }
      }
      return best <= 7 && facing >= -0.1;
    };
    // only slots whose largest possible house clears every building, lane and
    // boundary already placed are available; then fill up to a target inside
    // the residential band (public buildings are extra and not counted)
    const valid = [];
    for (const p of plots) if (footFits(p[4], 0.05)) valid.push(p);
    const avail = valid.length + ((chiefPlot && !isTown && !isHamlet) ? 1 : 0);
    const want = Math.min(band[1], Math.max(band[0], Math.min(wantDrawn, avail)));
    let placed = (chiefPlot && !isTown && !isHamlet) ? 1 : 0;
    for (const [ox, oz, rot] of valid) {
      if (placed >= want) break;
      if (abandoned) {
        const roll = r();
        const w = 5.2 + (r() < 0.45 ? 0.5 : 0) + (r() < 0.18 ? 0.6 : 0);
        const dp = 4.4 + (r() < 0.35 ? 0.35 : 0) + (r() < 0.12 ? 0.3 : 0);
        if (roll < 0.42) {
          const rf = makeFoot(ox, oz, rot, 5.2, 2.4, 0.2);
          if (!footFits(rf, 0.05)) continue;
          ruinAt(ox, oz, rot, 0.95 + r() * 0.25);
          footprints.push(rf);
          placedList.push([ox, oz, 2.6]);
          placed++;
          continue;
        }
        const f = makeFoot(ox, oz, rot, w, dp);
        if (!footFits(f, 0.05)) continue;
        placedList.push([ox, oz, 2.6]);
        buildingAt(ox, oz, rot, {
          width: w, depth: dp,
          storeys: r() < twoStoreyP * 0.6 ? 2 : 1,
          extra: { damaged: 0.25 + r() * 0.55, residential: true, district: districtOf(ox, oz) }
        });
        footprints.push(f);
        placed++;
        continue;
      }
      const dist = districtOf(ox, oz);
      const w = 10 + Math.floor(r() * 8) * 0.5;
      const dp = 9 + Math.floor(r() * 6) * 0.5;
      const f = makeFoot(ox, oz, rot, w, dp);
      if (!doorFacesLane(ox, oz, rot, dp) || !footFits(f, 0.05)) continue;
      // district character: the castle quarter is tall and pale, the merchant
      // quarter two-storey with warm roofs, the workers' quarter low cottages
      let st;
      if (isCity) {
        if (dist === 'higher' || dist === 'castle') st = r() < 0.55 ? 3 : 2;
        else if (dist === 'middle') st = r() < 0.35 ? 3 : 2;
        else st = r() < 0.25 ? 2 : 1;
      } else {
        st = r() < threeStoreyP ? 3 : r() < twoStoreyP ? 2 : 1;
      }
      const tint = isCity && (dist === 'higher' || dist === 'castle')
        ? { wall: 1.02 + r() * 0.1, roofHue: [0.78 + r() * 0.1, 0.8 + r() * 0.1, 0.86 + r() * 0.1] }
        : undefined;
      const styles = dist === 'higher' || dist === 'castle' ? 20 : (dist === 'middle' || isTown) ? 10 : 5;
      const plans = dist === 'higher' || dist === 'castle' || dist === 'middle' || isTown ? 5 : 4;
      const design = (placed + (site.seed >>> 0)) % (styles * plans);
      placedList.push([ox, oz, Math.max(w, dp) / 2]);
      buildingAt(ox, oz, rot, { width: w, depth: dp, storeys: st, tint,
        extra: { district: dist, trade, residential: true, houseStyle: Math.floor(design / plans), floorplan: design % plans } });
      footprints.push(f);
      placed++;
    }

    // ------------------------------------------------------------ settlement identity dressing
    // Walls and fences use the same ring helper: segments follow the circle and
    // leave a gap at each open lane mouth. `opts.gates` lists which of the four
    // quarter-turn directions (0 +x, 1 +z, 2 -x, 3 -z) have a gate; fences
    // default to all four mouths open.
    const ring = (radius, asset, segLen, gapHalf, opts) => {
      opts = opts || {};
      const gateDirs = opts.gates || [0, 1, 2, 3];
      const count = Math.max(8, Math.round((2 * Math.PI * radius) / segLen));
      for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 2;
        const x = Math.cos(t) * radius, z = Math.sin(t) * radius;
        // keep only the gated lane mouths open
        if (gateDirs.includes(0) && x > 0 && Math.abs(z) < gapHalf) continue;
        if (gateDirs.includes(2) && x < 0 && Math.abs(z) < gapHalf) continue;
        if (gateDirs.includes(1) && z > 0 && Math.abs(x) < gapHalf) continue;
        if (gateDirs.includes(3) && z < 0 && Math.abs(x) < gapHalf) continue;
        if (opts.skip && opts.skip(x, z, t)) continue;
        if (opts.missing && r() < opts.missing) continue;
        const yaw = (-t * 180) / Math.PI + 90;
        add(tag + (opts.prefix || '-ring-') + i, opts.kind || 'prop', opts.vary ? pick(opts.vary, r()) : asset,
          cx + x, cz + z, yaw, opts.scale || 1,
          { site: name, sink: opts.sink || 0, sy: opts.sy || 1, wall: opts.wall || null, district: opts.district });
      }
    };
    // Intact stone fortifications (inhabited towns and cities only). The ring
    // is a polyline of straight `kind: 'wall'` segments: neighbouring boxes
    // share their end points exactly, so the ring is continuous at every
    // approach angle (and physics gives each box a matching collider). Gate
    // mouths on the gated lane directions stay fully open below a gatehouse
    // arch, flanked by two watchtowers. Gatehouse and wall roofs carry `gate`
    // so tests and the collider builder can tell them apart.
    const stoneRing = (radius, clsName, opts) => {
      const cls = WALLS[clsName];
      const gateAngles = (opts.gates || []).slice().sort((a, b) => a - b).map((d) => (d * Math.PI) / 2);
      const halfOpen = opts.openHalf ? Math.asin(Math.min(0.5, (opts.openHalf + 0.45) / radius)) : 0;
      const arcs = [];
      if (!gateAngles.length) arcs.push([0, Math.PI * 2]);
      else {
        for (let i = 0; i < gateAngles.length; i++) {
          const a0 = gateAngles[i] + halfOpen;
          const a1 = gateAngles[(i + 1) % gateAngles.length] + (i === gateAngles.length - 1 ? Math.PI * 2 : 0) - halfOpen;
          arcs.push([a0, a1]);
        }
      }
      let seg = 0;
      const segExtra = (len) => ({
        site: name, wall: 'stone', wallClass: clsName, length: len, height: cls.height,
        thickness: cls.thickness, embed: cls.embed, merlon: cls.merlon, district: opts.district
      });
      for (const arc of arcs) {
        const count = Math.max(1, Math.round(((arc[1] - arc[0]) * radius) / cls.seg));
        for (let i = 0; i < count; i++) {
          const t0 = arc[0] + ((arc[1] - arc[0]) * i) / count;
          const t1 = arc[0] + ((arc[1] - arc[0]) * (i + 1)) / count;
          const p0x = Math.cos(t0) * radius, p0z = Math.sin(t0) * radius;
          const p1x = Math.cos(t1) * radius, p1z = Math.sin(t1) * radius;
          const ddx = p1x - p0x, ddz = p1z - p0z;
          add(tag + opts.prefix + (seg++), 'wall', 'rov_wall', cx + (p0x + p1x) / 2, cz + (p0z + p1z) / 2,
            (Math.atan2(-ddz, ddx) * 180) / Math.PI, 1, segExtra(Math.hypot(ddx, ddz)));
        }
      }
      for (const d of (opts.gates || [])) {
        const a = (d * Math.PI) / 2;
        const gx = Math.cos(a), gz = Math.sin(a);
        const sx = Math.cos(a + Math.PI / 2), sz = Math.sin(a + Math.PI / 2);
        const openHalf = opts.openHalf;
        // Gatehouse: two solid piers flank the lane and the arch spans between
        // them. Its ends run 0.45 m onto the last wall segments so the masonry
        // is continuous, and `openHalf` on the gatehouse is the clear half
        // width under the arch (the passable opening); the piers then sit
        // just outside the lane edge, under the flanking towers.
        const pierW = clsName === 'city' ? 1.7 : clsName === 'inner' ? 1.6 : 1.45;
        const gateLen = 2 * (openHalf + pierW + 0.45);
        add(tag + opts.prefix + 'gate-' + d, 'wall', 'rov_gate', cx + gx * radius, cz + gz * radius,
          (Math.atan2(-sz, sx) * 180) / Math.PI, 1, Object.assign(segExtra(gateLen), {
            gate: true, height: cls.height + 1.1, thickness: cls.thickness + 0.5,
            clearance: cls.clearance, pier: pierW, openHalf: gateLen / 2 - pierW, gateDir: d
          }));
        if (clsName !== 'town' && !opts.noTowers) {
          const towerRadius = clsName === 'inner' ? 4.4 : 4;
          const lat = openHalf + towerRadius + 0.6;
          const tr = opts.towerR || radius;
          for (const side of [-1, 1]) {
            add(tag + opts.prefix + 'tower-' + d + (side < 0 ? 'a' : 'b'), 'fortTower', 'rov_tower',
              cx + gx * tr + sx * lat * side, cz + gz * tr + sz * lat * side, 0, 1,
              { site: name, gate: true, gateDir: d, district: opts.district,
                radius: towerRadius, height: cls.height + 3.5, embed: cls.embed });
          }
        } else if (cls.towerScale > 0 && !opts.noTowers) {
          const tw = 2.5 * cls.towerScale;              // sw_watchtower half width at this scale
          const lat = openHalf + tw + 0.25;
          // gate towers bulge out of the wall line: on the outer rings their
          // inner face stays just outside the front line of the last house row
          const tr = opts.towerR || radius;
          for (const side of [-1, 1]) {
            add(tag + opts.prefix + 'tower-' + d + (side < 0 ? 'a' : 'b'), 'prop', 'sw_watchtower',
              cx + gx * tr + sx * lat * side, cz + gz * tr + sz * lat * side, -(d * 90), cls.towerScale,
              { site: name, gate: true, gateDir: d, district: opts.district, sy: 0.9 });
          }
        }
      }
    };

    // free ground on the green margin for small trade props: keeps clear of
    // the lane cross, houses, the well/lamps/stalls placed later, and each other
    const greenUsed = [];                    // [ox, oz, radius]
    const greenFixed = [[0, 0, site.waypoint ? 1.8 : 0.6], [clear * 0.52, -clear * 0.4, 1.7]];
    for (let i = 0; i < 4; i++) {
      const t = (i / 4) * Math.PI * 2 + Math.PI / 4;
      greenFixed.push([Math.cos(t) * clear * 0.86, Math.sin(t) * clear * 0.86, 0.75]);   // lamps
    }
    const stallTurns = site.kind === 'village' ? [Math.PI * 0.25, Math.PI * 1.25] : [Math.PI * 0.25, Math.PI * 1.25];
    for (const t of stallTurns) greenFixed.push([Math.cos(t) * clear * 0.62, Math.sin(t) * clear * 0.62, 2.1]);
    const greenSpot = (pad, minF, maxF) => {
      for (let t = 0; t < 60; t++) {
        const a = r() * Math.PI * 2, rr = clear * (minF + r() * (maxF - minF));
        const ox = Math.cos(a) * rr, oz = Math.sin(a) * rr;
        if (Math.abs(ox) < roadHalf + 0.9 || Math.abs(oz) < roadHalf + 0.9) continue;
        let free = true;
        for (const u of greenUsed) if (Math.hypot(ox - u[0], oz - u[1]) < pad + u[2]) { free = false; break; }
        if (free) for (const u of greenFixed) if (Math.hypot(ox - u[0], oz - u[1]) < pad + u[2]) { free = false; break; }
        if (free) for (const b of placedList) if (Math.hypot(ox - b[0], oz - b[1]) < pad + (b[2] || 2.6)) { free = false; break; }
        if (free) for (const f of footprints) if (footPointDist(f, ox, oz) < pad + 0.3) { free = false; break; }
        if (free) return [ox, oz];
      }
      return null;
    };
    // Free ground for fixed district dressing (town forecourt, city quarter
    // props). The nominal offset is tried first, then a small spiral around
    // it, so a cart, bench or hay stack is nudged clear of houses — including
    // their front steps and door approaches — lanes and wall corridors rather
    // than parked in a doorway on some seeds' layouts.
    const districtUsed = [];                 // [ox, oz, radius]
    const spotClear = (ox, oz, clearance) => {
      for (let ring = 0; ring <= 4; ring++) {
        const rad = ring * 2.2;
        const n = ring === 0 ? 1 : 8;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + ring * 0.39;
          const x = ox + Math.cos(a) * rad, z = oz + Math.sin(a) * rad;
          const rr = Math.hypot(x, z);
          if (rr > R * 0.82 || rr < clear + 1.2) continue;
          if (lanesHitPoint(x, z, lanesLocal, clearance * 0.55)) continue;
          if (isCity && Math.abs(Math.abs(x) - divX) < 3.8) continue;
          if (isCity && Math.abs(rr - innerMidR) < 3.8) continue;
          if ((isTown || isCity) && Math.abs(rr - wallMidR) < 5.0) continue;
          let free = true;
          for (const f of footprints) if (footPointDist(f, x, z) < clearance) { free = false; break; }
          if (free) for (const u of districtUsed) if (Math.hypot(x - u[0], z - u[1]) < clearance * 0.7 + u[2]) { free = false; break; }
          if (free) { districtUsed.push([x, z, clearance * 0.5]); return [x, z]; }
        }
      }
      return null;
    };
    // ------------------------------------------------------------- fences
    // A fence piece is the unit sw_fence mesh scaled by FENCE_SCALE: 3.422 m
    // long, 1.18 m tall, collider half extents (FENCE_HW, FENCE_HD) * nothing
    // extra (physics multiplies PROP_COLLIDERS.sw_fence by o.scale). Rotations
    // follow the renderer convention (Y euler = rotation, local +x → (cos, −sin)).
    const fenceRect = (x, z, rotDeg) => {
      const rr = ((rotDeg || 0) * Math.PI) / 180;
      return { x, z, cos: Math.cos(rr), sin: Math.sin(rr), hx: FENCE_HW + 0.03, hz: FENCE_HD + 0.05 };
    };
    // A piece may not cut through a building, its front steps, a lane, the
    // green, reserved crofts/landmarks, or the middle of another fence piece
    // already laid (`core` is the piece shortened by a joint allowance at both
    // ends, so runs can meet in T- and L-corners without being refused).
    const laidFences = [];
    const fenceCore = (rc) => {
      const k = FENCE_HD + 0.20;
      return { x: rc.x, z: rc.z, cos: rc.cos, sin: rc.sin, hx: rc.hx - k, hz: rc.hz };
    };
    const fenceBlocked = (x, z, rotDeg, o) => {
      o = o || {};
      const rc = fenceRect(x, z, rotDeg);
      for (const f of footprints) {
        if (f === o.ignore) continue;
        for (const g of f.rects) if (obbOverlap(rc, g, 0.12)) return true;
      }
      for (const lane of lanesLocal) if (obbOverlap(rc, laneRect(lane, 0), 0.18)) return true;
      if (!o.skipReserved) {
        for (const u of reserved) if (rectPointDist(rc, u[0], u[1]) < u[2] + 0.05) return true;
      }
      if (rectPointDist(rc, 0, 0) < clear + 0.25) return true;
      if (o.checkLaid !== false) {
        const core = fenceCore(rc);
        for (const q of laidFences) if (obbOverlap(core, q, 0.02)) return true;
      }
      return false;
    };
    const layFence = (x, z, rotDeg, scale, opts) => {
      const rc = fenceRect(x, z, rotDeg);
      laidFences.push(rc);
      add(tag + '-' + (opts.prefix || 'fence') + (n++), 'prop', opts.asset || 'sw_fence',
        cx + x, cz + z, rotDeg, scale, { site: name, sink: FENCE_SINK });
    };
    // A straight run from (x0,z0) to (x1,z1), laid as whole pieces centred on
    // the run and overlapping evenly (left to right), each one collision
    // checked; runs that are multiples of FENCE_PITCH meet corner to corner.
    const fenceLine = (x0, z0, x1, z1, opts) => {
      opts = opts || {};
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.05) return;
      const sc = opts.scale || FENCE_SCALE;
      const pitch = FENCE_LEN * sc;
      const nSeg = Math.max(1, Math.ceil(len / pitch - 1e-6));
      const cover = nSeg * pitch;
      const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
      const rot = (-Math.atan2(uz, ux) * 180) / Math.PI;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      for (let i = 0; i < nSeg; i++) {
        const off = (i + 0.5) * pitch - cover / 2;
        const x = mx + ux * off, z = mz + uz * off;
        if (fenceBlocked(x, z, rot, opts)) continue;
        layFence(x, z, rot, sc, opts);
      }
    };
    // The chief's croft: a fenced front yard attached to the chief's house,
    // aligned with the house so the two front runs flank a 1.9 m walkway from
    // the door steps and the two side runs close the yard back to the house
    // walls. Every piece is collision checked against everything but the
    // chief's own house, so a neighbour can never be fenced into.
    const chiefYard = (cf) => {
      const rot = cf.rot;
      const rr = (rot * Math.PI) / 180, c = Math.cos(rr), s = Math.sin(rr);
      const yz = cf.hz + 4.0;                         // front fence line, m in front of the house centre
      const gateHalf = 0.95;                   // 1.9 m walkway matching the paved door path
      const sideX = cf.hx + 1.0;    // outer end of a front piece = line of the side runs
      const put = (lx, lz, prot, prefix) => {
        const x = cf.x + lx * c + lz * s, z = cf.z - lx * s + lz * c;
        const rdeg = rot + prot;
        if (fenceBlocked(x, z, rdeg, { ignore: cf })) return;
        layFence(x, z, rdeg, FENCE_SCALE, { prefix: prefix || 'yard' });
      };
      for (const sgn of [-1, 1]) {
        for (let x = gateHalf + FENCE_PITCH / 2; x <= sideX + 0.1; x += FENCE_PITCH) put(sgn * x, yz, 0, 'yard');                      // front run beside the walkway
        put(sgn * sideX, yz - FENCE_PITCH / 2, 90, 'yard');                          // side run, front piece: laps into the front run
        put(sgn * sideX, yz - FENCE_PITCH * 1.5 + 0.06, 90, 'yard');                 // side run, back piece: 6 cm lap on the front piece
      }
    };
    for (let i = 0; i < livestockYards.length; i++) {
      const [x, z] = livestockYards[i], h = 8;
      const opts = { prefix: 'livestock-fence-', skipReserved: true };
      fenceLine(x - h, z - h, x + h, z - h, opts);
      fenceLine(x - h, z - h, x - h, z + h, opts);
      fenceLine(x + h, z - h, x + h, z + h, opts);
      // A four-metre opening faces the settlement's open yard.
      fenceLine(x - h, z + h, x - 2, z + h, opts);
      fenceLine(x + 2, z + h, x + h, z + h, opts);
      add(tag + '-livestock-barn-' + i, 'prop', 'sw_barn', cx + x, cz + z - 6, 0, 0.7,
        { site: name, landmark: 'livestock-barn', livestockYard: { id: tag + '-yard-' + i, x: cx + x, z: cz + z + 1.5, hx: 5.8, hz: 4.5 } });
      add(tag + '-livestock-trough-' + i, 'prop', 'sw_trough', cx + x - 6.7, cz + z - 1, 90, 0.85, { site: name });
      add(tag + '-livestock-hay-' + i, 'ruin', 'sw_hay', cx + x + 6.6, cz + z - 4.5, 0, 0.8, { site: name });
    }
    if (abandoned) {
      // abandoned sites: broken masonry, rubble and fallen blocks on the green
      const debris = isCity ? 16 : isTown ? 12 : isVillage ? 8 : 5;
      for (let i = 0; i < debris; i++) {
        const t = r() * Math.PI * 2, rad = R * (0.34 + r() * 0.5);
        add(tag + '-debris-' + i, 'ruin', pick(['kk_wall_broken', 'kk_rubble_half', 'kk_rubble_large', 'kk_column'], r()),
          cx + Math.cos(t) * rad, cz + Math.sin(t) * rad, r() * 360, 0.6 + r() * 0.3,
          { sink: 0.15 + r() * 0.3, tilt: (r() - 0.5) * 16, site: name });
      }
      if (isTown || isCity) {
        // the shell of the old chapel, still standing at the edge
        add(tag + '-chapel', 'ruin', 'sw_chapel', cx + R * 0.38, cz - R * 0.34, 20 + r() * 40, 0.7,
          { sink: 0.25, tilt: 2, site: name });
        add(tag + '-shrine', 'ruin', 'sw_shrine', cx - R * 0.3, cz + R * 0.28, r() * 90, 1.2, { sink: 0.06, site: name });
        if (isCity) {
          // broken stretches of the old outer and inner walls
          ring(R * 0.94, 'kk_wall_broken', 5.8, 7.0, {
            kind: 'ruin', missing: 0.38, vary: ['kk_wall_broken', 'kk_wall_cracked', 'kk_wall_half'],
            prefix: '-oldwall-', sink: 0.3, scale: 1.02
          });
          ring(cityInner, 'kk_wall_broken', 5.8, 6.5, {
            kind: 'ruin', missing: 0.48, vary: ['kk_wall_broken', 'kk_wall_cracked', 'kk_wall_half'],
            prefix: '-oldinner-', sink: 0.28, scale: 0.95
          });
        } else {
          // broken stretches of the old town wall
          ring(R * 0.86, 'kk_wall_broken', 5.6, 6.5, {
            kind: 'ruin', missing: 0.45, vary: ['kk_wall_broken', 'kk_wall_cracked', 'kk_wall_half'],
            prefix: '-oldwall-', sink: 0.25, scale: 0.95
          });
        }
      }
    } else if (isVillage) {
      // villages: continuous 1.18 m wooden fences around the crofts. The ring
      // is laid piece after piece along the circle with openings only where a
      // lane passes through, and no piece may cut into a house, lane or the green.
      const ringPitch = FENCE_PITCH - 0.045;   // tiny overlap so the ring is unbroken along curves
      ring(R * 0.84, 'sw_fence', ringPitch, roadHalf + 1.5, {
        prefix: '-yardfence-', scale: FENCE_SCALE, sink: FENCE_SINK,
        skip: (x, z, t) => {
          const rd = (-t * 180) / Math.PI + 90;
          if (fenceBlocked(x, z, rd, { checkLaid: false })) return true;
          laidFences.push(fenceRect(x, z, rd));
          return false;
        }
      });
      for (let i = 0; i < cropFields.length; i++) {
        const [x, z, rotation] = cropFields[i];
        add(tag + '-crop-field-' + i, 'crop', 'grain', cx + x, cz + z, rotation, 1,
          { site: name, fieldHalf: 2.55 });
      }
      // A few working markers sit just inside the fence, away from doors.
      if (cropFields.length) {
        const marker = reserveSpot(0.70, 0.79, 2.8);
        if (marker) {
          add(tag + '-scarecrow-0', 'prop', 'sw_scarecrow', cx + marker[0], cz + marker[1], 0, 1, { site: name });
          add(tag + '-hay-p-0', 'ruin', 'sw_hay', cx + marker[0] + 1, cz + marker[1], 0, 0.8, { site: name });
        }
      }
      if (chiefFoot && !isHamlet) chiefYard(chiefFoot);
      // village trade dressing on the green margin
      const putTrade = (id, asset, rot, sc) => {
        const s = greenSpot(1.5, 0.42, 0.8);
        if (!s) return false;
        greenUsed.push([s[0], s[1], 1.35]);
        add(tag + '-' + id, 'prop', asset, cx + s[0], cz + s[1], rot, sc || 1, { site: name });
        return true;
      };
      if (trade === 'pastoral') {
        putTrade('coop', 'sw_coop', 90, 1);
        putTrade('trough-b', 'sw_trough', 0, 1);
      } else if (trade === 'timber' || trade === 'quarry') {
        putTrade('cart', 'sw_cart', 90, 1);
        putTrade('barrow', 'sw_wheelbarrow', 130, 1);
        putTrade('bench', 'sw_bench', 90, 1);
      } else {
        putTrade('cart', 'sw_cart', -90, 1);
        putTrade('coop', 'sw_coop', -90, 1);
        putTrade('bench', 'sw_bench', 90, 1);
      }
    } else if (isHamlet) {
      if (!abandoned && !site.roadside) {
        const rr = R * 0.90;
        ring(rr, 'sw_fence', FENCE_PITCH - 0.045, roadHalf + 1.5, {
          prefix: '-hamlet-palisade-', scale: FENCE_SCALE, sink: FENCE_SINK, sy: 1.8,
          skip: (x, z, t) => {
            const rd = (-t * 180) / Math.PI + 90;
            if (fenceBlocked(x, z, rd, { checkLaid: false })) return true;
            laidFences.push(fenceRect(x, z, rd));
            return false;
          }
        });
        // Place the lookout in an open corner, away from doors and lanes.
        for (let i = 0; i < 16; i++) {
          const a = i * Math.PI / 8 + 0.2, x = Math.cos(a) * R * 0.78, z = Math.sin(a) * R * 0.78;
          if (lanesHitPoint(x, z, lanesLocal, 4) || isReserved(x, z)) continue;
          if (footprints.some(f => f.rects.some(q => rectPointDist(q, x, z) < 3.5))) continue;
          add(tag + '-lookout', 'prop', 'sw_watchtower', cx + x, cz + z, 0, 0.72, { site: name });
          break;
        }
      }
      // hamlets: a low fenced hay croft beside the green and a resting bench
      const putHamlet = (id, asset, rot, sc) => {
        const s = greenSpot(1.5, 0.42, 0.8);
        if (!s) return false;
        greenUsed.push([s[0], s[1], 1.35]);
        add(tag + '-' + id, 'prop', asset, cx + s[0], cz + s[1], rot, sc || 1, { site: name });
        return true;
      };
      putHamlet('hay-h', 'sw_hay', r() * 360, 1.0);
      putHamlet('coop-h', 'sw_coop', 90, 0.95);
      if (r() < 0.6) putHamlet('bench-h', 'sw_bench', 90, 1);
    } else if (isTown) {
      // towns: an intact stone wall ring with 1–3 gated mouths, a gatehouse
      // arch and two flanking watchtowers per gate, a siege emplacement beside
      // each gate, and the central prefecture
      const townOpen = roadHalf + 1.9;
      const townTowerR = maxR + 3.45 + 2.6 * WALLS.town.towerScale;
      stoneRing(wallMidR, 'town', { prefix: '-townwall-', gates, openHalf: townOpen, district: 'town', towerR: townTowerR });
      for (let i = 0; i < gates.length; i++) {
        const a = gates[i] * Math.PI / 2;
        const sideX = Math.cos(a + Math.PI / 2), sideZ = Math.sin(a + Math.PI / 2);
        const rr = wallMidR;
        // siege emplacement beside each gate: a railed launcher aimed down the road
        add(tag + '-gate-siege-' + i, 'prop', 'siege_launcher',
          cx + Math.cos(a) * (rr - 3.2) + sideX * (roadHalf + 2.0),
          cz + Math.sin(a) * (rr - 3.2) + sideZ * (roadHalf + 2.0),
          -(a * 180 / Math.PI) + 180, 1, { site: name, gate: true });
        add(tag + '-gate-bricks-' + i, 'prop', pick(['siege_brick', 'siege_brick', 'siege_ball'], r()),
          cx + Math.cos(a) * (rr - 4.6) + sideX * (roadHalf + 1.3),
          cz + Math.sin(a) * (rr - 4.6) + sideZ * (roadHalf + 1.3),
          r() * 360, 1, { site: name, gate: true });
      }
      // prefecture forecourt: a training dummy, a cart, hay and benches, each
      // nudged clear of house doorways by spotClear
      const putTown = (id, kind, asset, ox, oz, rot, sc, cl) => {
        const p = spotClear(ox, oz, cl || 2.4);
        if (p) add(tag + '-' + id, kind, asset, cx + p[0], cz + p[1], rot, sc, { site: name });
      };
      putTown('dummy', 'prop', 'sw_dummy', clear * 0.62, -clear * 0.58, 170, 1, 2.4);
      putTown('cart-b', 'prop', 'sw_cart', -clear * 0.66, clear * 0.52, 40, 1, 2.6);
      putTown('hay-t', 'ruin', 'sw_hay', -clear * 0.74, -clear * 0.62, 15, 1.1, 2.6);
      putTown('bench-a', 'prop', 'sw_bench', roadHalf + 3.9, R * 0.24, 90, 1, 2.2);
      putTown('bench-b', 'prop', 'sw_bench', -roadHalf - 3.9, -R * 0.24, -90, 1, 2.2);
    } else if (isCity) {
      // cities: an intact outer wall (WALLS.city height + battlements, four gated mouths
      // with gatehouse arches and twin towers), a taller-ringed inner wall
      // around the castle quarter with its own four gated mouths, and two
      // dividing walls between the merchant and workers' quarters, each with a
      // gatehouse arch beside the x lane; three socioeconomic districts
      const cityOpen = roadHalf + 2.0;
      const cityTowerR = maxR + 3.45 + 2.6 * WALLS.city.towerScale;
      stoneRing(wallMidR, 'city', { prefix: '-outerwall-', gates, openHalf: cityOpen, district: 'outer', towerR: cityTowerR });
      stoneRing(higherR, 'town', { prefix: '-higherwall-', gates: [0, 1, 2, 3], openHalf: roadHalf + 1.6, district: 'higher' });
      stoneRing(innerMidR, 'inner', { prefix: '-innerwall-', gates: [0, 1, 2, 3], openHalf: roadHalf + 3, district: 'castle' });
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + i * Math.PI / 2;
        add(tag + '-city-bastion-' + i, 'fortTower', 'rov_tower',
          cx + Math.cos(a) * wallMidR, cz + Math.sin(a) * wallMidR, 0, 1,
          { site: name, district: 'outer', radius: 4.8, height: WALLS.city.height + 2.5, embed: 3 });
      }
      // siege emplacement and masonry stores just inside each outer gate
      for (let gi = 0; gi < gates.length; gi++) {
        const a = gates[gi] * Math.PI / 2;
        const sideX = Math.cos(a + Math.PI / 2), sideZ = Math.sin(a + Math.PI / 2);
        const rr = wallMidR;
        add(tag + '-gate-siege-' + gi, 'prop', 'siege_launcher',
          cx + Math.cos(a) * (rr - 5.0) + sideX * (roadHalf + 2.6),
          cz + Math.sin(a) * (rr - 5.0) + sideZ * (roadHalf + 2.6),
          -(a * 180 / Math.PI) + 180, 1, { site: name, gate: true });
        add(tag + '-gate-bricks-' + gi, 'prop', pick(['siege_brick', 'siege_ball', 'siege_brick'], r()),
          cx + Math.cos(a) * (rr - 6.6) + sideX * (roadHalf + 1.8),
          cz + Math.sin(a) * (rr - 6.6) + sideZ * (roadHalf + 1.8),
          r() * 360, 1, { site: name, gate: true });
      }
      // A rectangular bailey encloses the keep and an open courtyard.
      // Round masonry towers anchor the corners.
      const bx = BAILEY_X, bz = BAILEY_Z;
      const baileySide = (i, x, z, rotation, length) => {
        const opening = 4.1, pier = 1.5, gateLen = 2 * (opening + pier);
        const halfRun = (length - gateLen) / 2;
        const a = rotation * Math.PI / 180, tx = Math.cos(a), tz = -Math.sin(a);
        const common = { site: name, wall: 'stone', wallClass: 'inner', height: 10,
          thickness: 2.2, embed: 2, merlon: 0.85, district: 'castle' };
        for (const sign of [-1, 1]) {
          const off = sign * (gateLen / 2 + halfRun / 2);
          add(tag + '-bailey-' + i + '-' + sign, 'wall', 'rov_wall',
            cx + x + tx * off, cz + z + tz * off, rotation, 1, { ...common, length: halfRun });
        }
        add(tag + '-bailey-gate-' + i, 'wall', 'rov_gate', cx + x, cz + z, rotation, 1,
          { ...common, length: gateLen, gate: true, pier, openHalf: opening, clearance: 3.4 });
      };
      baileySide(0, 0, bz, 0, bx * 2);
      baileySide(1, bx, 0, 90, bz * 2);
      baileySide(2, 0, -bz, 180, bx * 2);
      baileySide(3, -bx, 0, 270, bz * 2);
      for (let i = 0; i < 4; i++) {
        add(tag + '-castle-tower-' + i, 'fortTower', 'rov_tower',
          cx + (i & 1 ? bx : -bx), cz + (i & 2 ? bz : -bz), 0, 1,
          { site: name, district: 'castle', radius: 4.1, height: 18, embed: 2 });
      }
      // district dressing: merchant stalls on the east green, workers' carts
      // and hay on the west, banners and benches around the castle green;
      // each is nudged clear of house doorways by spotClear
      const putDistrict = (id, kind, asset, ox, oz, rot, sc, district, cl) => {
        const p = spotClear(ox, oz, cl || 2.5);
        if (p) add(tag + '-' + id, kind, asset, cx + p[0], cz + p[1], rot, sc, { site: name, district });
      };
      putDistrict('bench-c1', 'prop', 'sw_bench', clear * 0.5, clear * 0.62, 30, 1, 'castle', 2.2);
      putDistrict('bench-c2', 'prop', 'sw_bench', -clear * 0.5, clear * 0.62, -30, 1, 'castle', 2.2);
      putDistrict('cart-w', 'prop', 'sw_cart', -divX - 4.6, R * 0.31, 0, 1, 'worker', 2.8);
      putDistrict('hay-w', 'ruin', 'sw_hay', -divX - 4.2, -R * 0.33, 12, 1.1, 'worker', 2.6);
      putDistrict('trough-w', 'prop', 'sw_trough', -divX - 4.6, -R * 0.42, 90, 1, 'worker', 2.4);
      putDistrict('tent-m', 'prop', 'sw_tent', divX + 4.8, R * 0.4, 90, 0.45, 'merchant', 2.6);
      putDistrict('tent-m2', 'prop', 'sw_tent', divX + 4.8, -R * 0.4, 90, 0.45, 'merchant', 2.6);
      putDistrict('coop-w', 'prop', 'sw_coop', -divX - 4.8, R * 0.5, 90, 1, 'worker', 2.4);
    }

    // ------------------------------------------------------------ barns, windmills, hedges, quay
    // Landmarks that give each inhabited settlement a readable silhouette and
    // trade: barns and windmills on the edge, hedge rows beside the crofts, and
    // a timber harbour (bridge pier, rowboat, dock posts, anchor, rope, flag,
    // cannon) where the site's land meets open water.
    if (!abandoned) {
      const land = [];                                  // [ox, oz, radius] taken by landmarks
      const onLane = (ox, oz, pad) => lanesHitPoint(ox, oz, lanesLocal, pad);
      // keep landmarks off the wall corridors (outer, city inner, dividing)
      const onCityWall = (ox, oz) => {
        const rr = Math.hypot(ox, oz);
        if ((isCity || isTown) && Math.abs(rr - wallMidR) < 7.0) return true;
        if (!isCity) return false;
        if (Math.abs(rr - innerMidR) < 7.0) return true;
        return false;
      };
      const landmarkSpot = (minR, maxR, clearance, want, tries) => {
        for (let t = 0; t < (tries || 80); t++) {
          const a = r() * Math.PI * 2, rad = R * (minR + r() * (maxR - minR));
          const ox = Math.cos(a) * rad, oz = Math.sin(a) * rad;
          if (onLane(ox, oz, 5.0)) continue;
          if (onCityWall(ox, oz)) continue;
          let free = true;
          for (const b of placedList) if (Math.hypot(ox - b[0], oz - b[1]) < clearance + (b[2] || 2.6) - 2.6) { free = false; break; }
          if (free) for (const u of land) if (Math.hypot(ox - u[0], oz - u[1]) < clearance * 0.85 + u[2]) { free = false; break; }
          if (free) return [ox, oz];
        }
        return null;
      };
      let lm = 0;
      const placeBarn = (s) => {
        if (!s) return;
        const a = Math.atan2(s[1], s[0]);
        add(tag + '-barn', 'prop', 'sw_barn', cx + s[0], cz + s[1],
          -(a * 180 / Math.PI) + 90, isVillage ? 0.78 : 0.7, { site: name, landmark: 'barn' });
        land.push([s[0], s[1], 4.4]); lm++;
      };
      const placeWindmill = (s) => {
        if (!s) return;
        const a = Math.atan2(s[1], s[0]);
        add(tag + '-windmill', 'prop', 'sw_windmill', cx + s[0], cz + s[1],
          -(a * 180 / Math.PI) + 90, LANDMARKS.windmill.scale, { site: name, landmark: 'windmill' });
        land.push([s[0], s[1], 3.2]); lm++;
      };
      // a barn: every inhabited settlement (a farmstead on the edge). Villages
      // and up reserved their spot before the houses went in; a hamlet's barn
      // is fitted into whatever gap its handful of houses left.
      const barnClear = isHamlet ? 5.6 : 6.3;
      const millClear = isHamlet ? 4.6 : 5.1;
      if (landmarkRes.barn) placeBarn(landmarkRes.barn);
      else if (false && isHamlet) {
        placeBarn(landmarkSpot(0.44, 0.76, barnClear, null, 80));
      } else if (!isVillage) {
        placeBarn(landmarkSpot(0.56, 0.68, barnClear));
      }
      // a windmill: on the windward edge of most rural sites (not cities)
      if (landmarkRes.windmill) placeWindmill(landmarkRes.windmill);
      else if (!isCity && !isVillage && !isHamlet && (trade === 'pastoral' || trade === 'orchard' || trade === 'weaver' || r() < 0.55)) {
        placeWindmill(landmarkSpot(0.68, 0.78, millClear));
      } else if (false && isHamlet && (trade === 'pastoral' || trade === 'orchard' || r() < 0.35)) {
        placeWindmill(landmarkSpot(0.6, 0.82, millClear, null, 60));
      }
      // fair tents on the green diagonals of towns (cities have theirs already)
      if (isTown) {
        for (let i = 0; i < 2; i++) {
          const t = Math.PI * 0.25 + i * Math.PI, rr = clear * 0.72;
          const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
          let free = true;
          for (const b of placedList) if (Math.hypot(ox - b[0], oz - b[1]) < 3.6) { free = false; break; }
          if (free) {
            add(tag + '-fair-tent-' + i, 'prop', 'sw_tent', cx + ox, cz + oz,
              (t * 180) / Math.PI + 90, 0.42, { site: name, landmark: 'tent' });
            land.push([ox, oz, 2.2]); lm++;
          }
        }
      }
      // hedge rows: a low planted border beside the village yard and town green
      const hedgeLine = (x0, z0, x1, z1) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const nSeg = Math.max(1, Math.round(len / 1.9));
        const yaw = (Math.atan2(z1 - z0, x1 - x0) * 180) / Math.PI;
        let put = 0;
        for (let i = 0; i < nSeg; i++) {
          const k = (i + 0.5) / nSeg;
          const ox = x0 + (x1 - x0) * k, oz = z0 + (z1 - z0) * k;
          if (onLane(ox, oz, 1.6)) continue;
          let free = true;
          // hedges are 2.2 m wide: keep clear of every house footprint (walls + steps) and landmark
          for (const f of footprints) if (footPointDist(f, ox, oz) < 1.35) { free = false; break; }
          if (free && rectPointDist({ x: ox, z: oz, cos: Math.cos(yaw * Math.PI / 180), sin: Math.sin(yaw * Math.PI / 180), hx: 1.0, hz: 0.5 }, 0, 0) < clear + 0.2) free = false;
          for (const b of placedList) if (Math.hypot(ox - b[0], oz - b[1]) < 1.6 + (b[2] || 2.6)) { free = false; break; }
          if (free) for (const u of land) if (Math.hypot(ox - u[0], oz - u[1]) < 1.4 + u[2]) { free = false; break; }
          if (!free) continue;
          add(tag + '-hedge-' + (lm++), 'prop', 'sw_hedge', cx + ox, cz + oz, -yaw, 0.95, { site: name });
          land.push([ox, oz, 1.0]);
          put++;
        }
        return put;
      };
      // try a few bearings so a hedge border always finds a clear stretch
      if (isVillage || isTown) {
        const zs = isVillage ? [clear * 0.7, -clear * 0.7, clear * 0.95] : [-clear * 0.78, clear * 0.78, -clear * 0.96];
        const x0 = roadHalf + 3.2, x1 = clear * 1.3;
        let put = 0;
        for (const zH of zs) {
          put += hedgeLine(x0, zH, x1, zH);
          put += hedgeLine(-x0, zH, -x1, zH);
          if (put >= 2) break;
        }
      }

      // ---- coastal / riverside harbour ---------------------------------
      // Scan 16 bearings from the built edge to find where the land first
      // meets open water. Only sites with a helper height field can do this
      // (engine-free tests pass a flat 0, so no harbour is invented there).
      let shore = null;
      if (typeof helpers.height === 'function') {
        const H = helpers.height;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
          if (H(cx + dx * R * 0.9, cz + dz * R * 0.9) < WATER + 0.35) continue;
          for (let d = R * 0.99; d <= R + 74; d += 5) {
            const h = H(cx + dx * d, cz + dz * d);
            if (h < WATER - 0.02) {
              if (!shore || d < shore.d) shore = { a, dx, dz, d };
              break;
            }
          }
        }
      }
      if (shore) {
        const { dx, dz, d } = shore;
        const tx = -dz, tz = dx;                        // along-shore tangent
        const yaw = Math.atan2(dx, dz) * 180 / Math.PI; // local +z points out to sea
        const quayY = WATER + 0.08;
        // footbridge landing from the shore onto the jetty
        add(tag + '-pier', 'prop', 'sw_bridge', cx + dx * (d - 3.6), cz + dz * (d - 3.6), yaw, 0.86,
          { site: name, y: WATER - 0.28, landmark: 'pier' });
        // jetty: a flat deck of 2 m dock planks reaching out past the shallows
        const deck = 5;
        for (let j = 0; j < deck; j++) {
          const rr = d - 1.4 + j * 2.0;
          const lift = j === deck - 1 ? 0.04 : 0;
          for (const k of [-1, 1]) {
            add(tag + '-quay-' + j + '-' + k, 'prop', 'harbour_plank',
              cx + dx * rr + tx * k * 1.0, cz + dz * rr + tz * k * 1.0, yaw, 1,
              { site: name, y: quayY + lift, landmark: 'quay' });
          }
        }
        // mooring posts down both sides of the jetty
        for (const j of [0, 2, 4]) {
          const rr = d - 0.2 + j * 2.0;
          for (const k of [-1, 1]) {
            add(tag + '-post-' + j + '-' + k, 'prop', 'harbour_post',
              cx + dx * rr + tx * k * 1.25, cz + dz * rr + tz * k * 1.25, yaw, 1.05,
              { site: name, y: WATER - 0.55, landmark: 'quay' });
          }
        }
        // a rowboat moored at the jetty head, and sometimes a second pulled up on the beach
        add(tag + '-boat', 'prop', 'sw_rowboat',
          cx + dx * (d + 9.6) + tx * 1.9, cz + dz * (d + 9.6) + tz * 1.9, yaw + 96, 1,
          { site: name, y: WATER - 0.1, landmark: 'boat' });
        if (r() < 0.65) {
          add(tag + '-boat-b', 'ruin', 'sw_rowboat',
            cx + dx * (d - 5.6) - tx * 3.2, cz + dz * (d - 5.6) - tz * 3.2, yaw + 22, 1,
            { site: name, y: WATER - 0.12, sink: 0.18, tilt: 16, landmark: 'boat' });
        }
        // quay cargo on the shore: anchor, coiled rope, flag post, cannon, crate, chest
        const qr = d - 7.4;
        const qx = cx + dx * qr, qz = cz + dz * qr;
        add(tag + '-anchor', 'prop', 'harbour_anchor', qx + tx * 2.6, qz + tz * 2.6, yaw + 35, 1, { site: name, landmark: 'quay' });
        add(tag + '-rope', 'prop', 'harbour_rope', qx - tx * 2.2, qz - tz * 2.2, r() * 360, 1, { site: name, landmark: 'quay' });
        add(tag + '-flag', 'prop', 'harbour_flag', qx + tx * 4.2, qz + tz * 4.2, yaw, 1, { site: name, landmark: 'quay' });
        add(tag + '-cannon', 'prop', 'harbour_cannon', qx - tx * 4.0, qz - tz * 4.0, yaw + 160, 1, { site: name, landmark: 'quay' });
        add(tag + '-crate', 'prop', 'crate', qx + tx * 0.6 + dx * 1.4, qz + tz * 0.6 + dz * 1.4, r() * 360, 1, { site: name, landmark: 'quay' });
        if (r() < 0.5) add(tag + '-chest', 'prop', 'harbour_chest', qx - tx * 1.0 + dx * 2.2, qz - tz * 1.0 + dz * 2.2, yaw + 18, 1, { site: name, landmark: 'quay' });
        if (site.kind !== 'village') add(tag + '-rum', 'prop', 'harbour_rum', qx + tx * 1.5, qz + tz * 1.5, r() * 360, 1, { site: name, landmark: 'quay' });
      }
    }

    // the market green: well, lamps and stalls on the corners of the plaza,
    // plus the keep-free bookkeeping that lets the market dressing scatter
    // between them without overlapping anything or blocking the lane cross.
    if (!abandoned && !isHamlet) {
      const used = [];                                   // [ox, oz, radius] already on the green
      const reserve = (ox, oz, rad) => used.push([ox, oz, rad || 1]);
      reserve(0, 0, site.waypoint ? 1.6 : 0.5);          // the waypoint / centre
      const wellOx = clear * 0.52, wellOz = -clear * 0.4;
      add(tag + '-well', 'prop', 'well', cx + wellOx, cz + wellOz, 0, WELL_SCALE, { site: name });
      reserve(wellOx, wellOz, 2.0);
      const lamps = isCity ? 8 : 4;
      for (let i = 0; i < lamps; i++) {
        const t = (i / lamps) * Math.PI * 2 + Math.PI / lamps;
        const rr = clear * 0.86;
        const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
        add(tag + '-lamp-' + i, 'prop', 'lamp', cx + ox, cz + oz,
          -t * 180 / Math.PI + 180, LAMP_SCALE, { site: name });
        reserve(ox, oz, 0.7);
      }
      if (site.kind === 'village') {
        // villages have a small weekly market: two light stalls and one
        // covered stall on the diagonal
        for (let i = 0; i < 2; i++) {
          const t = Math.PI * 0.25 + i * Math.PI;
          const rr = clear * 0.6;
          const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
          add(tag + '-stall-' + i, 'prop', 'stall_small', cx + ox, cz + oz,
            (t * 180) / Math.PI + 90, 1, { site: name, stall: i });
          reserve(ox, oz, 1.7);
        }
        {
          const t = Math.PI * 1.25, rr = clear * 0.62;
          const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
          add(tag + '-mstall-0', 'prop', 'sw_market', cx + ox, cz + oz, (t * 180) / Math.PI + 90, 0.95, { site: name });
          reserve(ox, oz, 1.9);
        }
      } else if (isHamlet) {
        // hamlets: one small stall on the green diagonal, no covered market
        const t = Math.PI * 0.25, rr = clear * 0.6;
        const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
        add(tag + '-stall-0', 'prop', 'stall_small', cx + ox, cz + oz,
          (t * 180) / Math.PI + 90, 0.9, { site: name, stall: 0 });
        reserve(ox, oz, 1.7);
      } else {
        // towns and cities: a larger market with covered stalls around the green
        const stalls = isCity ? 8 : 4;
        const covered = isCity ? 4 : 2;
        for (let i = 0; i < stalls; i++) {
          const t = (i / stalls) * Math.PI * 2 + 0.5;
          const rr = clear * 0.62;
          const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
          const isCovered = i % Math.max(1, Math.floor(stalls / covered)) === 0;
          add(tag + '-stall-' + i, 'prop', isCovered ? 'sw_market' : 'stall', cx + ox, cz + oz,
            (t * 180) / Math.PI + 90, isCovered ? 0.95 : 1, { site: name, stall: i });
          reserve(ox, oz, isCovered ? 2.2 : 2.0);
        }
      }

      // ---- market goods: deterministic scatter in the four green quadrants
      const laneGap = roadHalf + 0.75;
      const spot = (minR, maxR, clearance) => {
        for (let tries = 0; tries < 90; tries++) {
          const a = r() * Math.PI * 2;
          const rr = clear * (minR + r() * (maxR - minR));
          const ox = Math.cos(a) * rr, oz = Math.sin(a) * rr;
          // keep the cross lanes through the green clear of clutter
          if (Math.abs(ox) < laneGap || Math.abs(oz) < laneGap) continue;
          if (rr > R - 3) continue;
          let free = true;
          for (const u of used) {
            if (Math.hypot(ox - u[0], oz - u[1]) < clearance + u[2]) { free = false; break; }
          }
          if (free) return [ox, oz];
        }
        return null;
      };
      let goods = 0;
      const goodsAdd = (asset, count, minR, maxR, clearance, rad, extra, scale) => {
        for (let i = 0; i < count; i++) {
          const s = spot(minR, maxR, clearance);
          if (!s) return;
          add(tag + '-goods-' + (goods++), 'prop', asset, cx + s[0], cz + s[1],
            Math.round(r() * 360), scale || 1, Object.assign({ site: name }, extra || {}));
          reserve(s[0], s[1], rad);
        }
      };
      const big = isCity ? 1.6 : isHamlet ? 0.5 : 1;
      // produce and storage ring around the stalls
      goodsAdd('basket', Math.round(2 * big), 0.4, 0.82, 0.5, 0.55, null, 1);
      goodsAdd('crate', Math.round(2 * big), 0.42, 0.86, 0.5, 0.5, null, 1);
      goodsAdd('sack', Math.round(1.5 * big), 0.44, 0.84, 0.55, 0.5, null, 1);
      goodsAdd('barrel', Math.round(1.5 * big), 0.45, 0.86, 0.6, 0.55, null, 1);
      goodsAdd('pot', Math.round(1 * big), 0.4, 0.8, 0.5, 0.45, null, 1);
      goodsAdd('cauldron', 1, 0.45, 0.74, 0.8, 0.6, null, 1);
      if (isTown || isCity) {
        // market tables with a display shelf, plus town notices and farm stock
        for (let i = 0; i < Math.round(1.5 * big); i++) {
          const s = spot(0.56, 0.82, 1.25);
          if (!s) break;
          const rot = Math.round(r() * 360);
          add(tag + '-mktable-' + i, 'prop', 'mktable', cx + s[0], cz + s[1], rot, 1, { site: name });
          add(tag + '-shelf-' + i, 'prop', 'shelf', cx + s[0], cz + s[1], rot + 180, 1, { site: name, lift: 0.57 });
          reserve(s[0], s[1], 1.5);
        }
        goodsAdd('haybale', isCity ? 3 : 2, 0.55, 0.86, 0.8, 0.8, null, 1);
        goodsAdd('firewood', 1, 0.5, 0.84, 0.7, 0.75, null, 1);
        // notice board facing the green
        {
          const s = spot(0.58, 0.86, 1.35);
          if (s) {
            const ang = Math.atan2(-s[1], -s[0]) * 180 / Math.PI + 90;   // face the centre
            add(tag + '-notice', 'prop', 'noticeboard', cx + s[0], cz + s[1], ang, 1, { site: name });
            reserve(s[0], s[1], 1.2);
          }
        }
      } else {
        goodsAdd('haybale', 1, 0.54, 0.84, 0.8, 0.8, null, 1);
        goodsAdd('firewood', 1, 0.5, 0.84, 0.7, 0.75, null, 1);
      }
      // signpost at the eastern mouth of the lane, on the grass verge
      add(tag + '-signpost', 'prop', 'signpost', cx + R * 0.84, cz + roadHalf + 1.35, 0, 1, { site: name });
    } else if (abandoned) {
      // overgrown abandoned settlements: a dry well, toppled lamps, rubble
      add(tag + '-well', 'ruin', 'well', cx + clear * 0.42, cz - clear * 0.3, r() * 360, WELL_SCALE, { sink: 0.35, site: name });
      const rubble = 5 + Math.floor(r() * 4);
      for (let i = 0; i < rubble; i++) {
        const t = r() * Math.PI * 2, rr = clear * (0.4 + r() * 1.5);
        add(tag + '-rubble-' + i, 'ruin', pick(['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'], r()),
          cx + Math.cos(t) * rr, cz + Math.sin(t) * rr, r() * 360, 0.8 + r() * 0.7, { sink: 0.35, site: name });
      }
      // looted leftovers: a few crates, sacks and pots the scavengers missed
      const leftovers = ['crate', 'sack', 'barrel', 'pot', 'basket'];
      const lc = 2 + Math.floor(r() * 3);
      for (let i = 0; i < lc; i++) {
        const t = r() * Math.PI * 2, rr = clear * (0.42 + r() * 0.55);
        add(tag + '-left-' + i, 'ruin', pick(leftovers, r()),
          cx + Math.cos(t) * rr, cz + Math.sin(t) * rr, r() * 360, 1, { sink: 0.04 + r() * 0.1, site: name });
      }
      // abandoned furniture: furniture left to rot where the house once stood
      const furn = ['table', 'chair', 'stool', 'bookshelf', 'wardrobe', 'bench', 'crate'];
      const fc = 3 + Math.floor(r() * 3);
      for (let i = 0; i < fc; i++) {
        const t = r() * Math.PI * 2, rr = clear * (0.36 + r() * 0.62);
        add(tag + '-furn-' + i, 'prop', pick(furn, r()),
          cx + Math.cos(t) * rr, cz + Math.sin(t) * rr, r() * 360, 1,
          { sink: 0.05 + r() * 0.12, tilt: (r() - 0.5) * 34, site: name, abandonedFurniture: true });
      }
      // an untouched chest tucked among the ruins
      {
        const t = r() * Math.PI * 2, rr = R * 0.5;
        add(tag + '-chest', 'prop', r() < 0.5 ? 'kk_chest' : 'harbour_chest',
          cx + Math.cos(t) * rr, cz + Math.sin(t) * rr, r() * 360, 1, { sink: 0.06, site: name });
      }
    }
    // Place lights on alternating verges along the residential lanes.
    if (!abandoned && plan) {
      let lampIndex = 0;
      // Keep the entire walk from each front step to its nearest lane clear.
      const approaches = footprints.map(f => {
        const x = f.x + f.sin * (f.hz + 1), z = f.z + f.cos * (f.hz + 1);
        let best = Infinity, qx = x, qz = z;
        for (const l of lanesLocal) {
          const dx = l.b[0] - l.a[0], dz = l.b[1] - l.a[1];
          const t = clamp(((x - l.a[0]) * dx + (z - l.a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          const ax = l.a[0] + t * dx, az = l.a[1] + t * dz, d = Math.hypot(ax - x, az - z);
          if (d < best) { best = d; qx = ax; qz = az; }
        }
        return [x, z, qx, qz];
      });
      const blocksApproach = (x, z, a) => {
        const dx = a[2] - a[0], dz = a[3] - a[1];
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz) < 1.6;
      };
      for (const lane of lanesLocal) {
        const dx = lane.b[0] - lane.a[0], dz = lane.b[1] - lane.a[1];
        const len = Math.hypot(dx, dz);
        if (len < 12) continue;
        const nx = -dz / len, nz = dx / len;
        const count = Math.max(1, Math.floor(len / 25));
        for (let j = 0; j < count; j++) {
          const t = (j + 0.5) / count, side = (j + lampIndex) % 2 ? 1 : -1;
          const mx = lane.a[0] + dx * t, mz = lane.a[1] + dz * t;
          const off = (lane.width / 2 + 0.85) * side;
          const x = mx + nx * off, z = mz + nz * off, rad = Math.hypot(x, z);
          if (rad > maxR || (isCity || isTown) && Math.abs(rad - wallMidR) < 6 ||
              isCity && Math.abs(rad - innerMidR) < 6) continue;
          if (lanesHitPoint(x, z, lanesLocal, 0.35) ||
              footprints.some(f => footPointDist(f, x, z) < 0.8) ||
              approaches.some(a => blocksApproach(x, z, a)) ||
              reserved.some(u => Math.hypot(x - u[0], z - u[1]) < u[2] + 0.7) ||
              streetProps.some(u => Math.hypot(x - u[0], z - u[1]) < 2)) continue;
          const yaw = Math.atan2(-(mz - z), mx - x) * 180 / Math.PI;
          add(tag + '-streetlamp-' + lampIndex++, 'prop', 'lamp', cx + x, cz + z, yaw, LAMP_SCALE, { site: name });
        }
      }
    }
    if (site.waypoint) {
      add(tag + '-waypoint', 'waypoint', 'waypoint', cx, cz + (isCity ? R * 0.4 : 0), 0, site.kind === 'city' ? 1.35 : 1.1, {
        site: name, siteId: tag, wpId: site.wpId, continent: site.continentName, demon: site.demon
      });
    }
  }

  function buildSite(site, helpers) {
    placedList = [];
    // up to three passes: if the first pass cannot place the target count the
    // offsets are reused with a new random order (rare, cramped sites)
    build(site, helpers);
  }

  function waypointPosition(site) {
    return { x: site.x, z: site.z + (site.kind === 'city' ? site.radius * 0.4 : 0) };
  }
  return { build: buildSite, siteLanes, waypointPosition, CLEAR, WALLS, gateDirs: gateDirsFor };
});
