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
  // lamp GLB at 2.78 -> 3.475 m, the 1.514 m well GLB at 1.98 -> 3.0 m
  // (colliders in physics.js already match these heights)
  const LAMP_SCALE = 2.78, WELL_SCALE = 1.98;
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

  // plaza/green clearing radius by kind
  const CLEAR = {
    home: 16.5, hamlet: 7, village: 10.5, town: 14, city: 19, inn: 4.5,
    abandoned_hamlet: 6.5, abandoned_village: 9, abandoned_town: 12, abandoned_city: 16, ruin: 12
  };

  // Residential house bands (commercial and public buildings are extra and
  // never counted). Geography also carries these on each site as
  // `site.residential`; this fallback keeps hand-built test sites working.
  const RES_BANDS = {
    hamlet: [5, 15], village: [50, 100], town: [300, 500], city: [1000, 1500],
    abandoned_hamlet: [5, 15], abandoned_village: [50, 100], abandoned_town: [300, 500], abandoned_city: [1000, 1300]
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
    village:           { px: 6.8, pz: 6.4, edge: 3.8, lane: 5.0, wallFrac: 0.84, two: 0.14, three: 0 },
    abandoned_village: { px: 6.8, pz: 6.4, edge: 3.8, lane: 5.0, wallFrac: 0.84, two: 0.09, three: 0 },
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
  // a gatehouse arch, and `towerScale` the watchtower flanking each gate
  // (0 = no towers). Damaged `kk_wall_*` models stay reserved for ruins and
  // abandoned settlements.
  const WALLS = {
    town:   { height: 7.0,  thickness: 1.4, seg: 5.6, embed: 2.4, merlon: 0.85, clearance: 4.8, towerScale: 0.9 },
    city:   { height: 11.4, thickness: 2.0, seg: 6.4, embed: 3.0, merlon: 1.0,  clearance: 5.8, towerScale: 1.4 },
    inner:  { height: 7.8,  thickness: 1.7, seg: 5.8, embed: 2.6, merlon: 0.9,  clearance: 5.2, towerScale: 0.95 },
    divide: { height: 6.8,  thickness: 1.3, seg: 5.6, embed: 2.2, merlon: 0.8,  clearance: 4.4, towerScale: 0 }
  };
  // Gate directions (quarter turns, 0 = +x) of a site's outer wall: towns get
  // the seed's 1–3 gates, cities all four, everything else none.
  function gateDirsFor(site) {
    if (!site) return [];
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
  // settlements, a broken lane for abandoned ones. Returned in world coords.
  function siteLanes(site) {
    const R = site.radius;
    const out = [];
    if (site.kind === 'ruin') return out;
    if (site.home) return out; // Hollowmere keeps its own lanes
    const cobbled = site.kind === 'town' || site.kind === 'city';
    const surface = cobbled ? 'cobblestone' : 'dirt';
    const width = site.kind === 'city' ? 5.2 : site.kind === 'town' ? 4.6 : site.kind === 'hamlet' ? 3.0 : site.kind === 'inn' ? 3.2 : 3.6;
    const ab = !!site.abandoned;
    // town lanes end inside the wall (0.89 R); city lanes just inside the outer wall (0.94 R)
    const walled = (site.kind === 'town' || site.kind === 'abandoned_town') ? 0.86 : (site.kind === 'city' || site.kind === 'abandoned_city') ? 0.93 : 0.9;
    const lenX = site.kind === 'inn' ? 7 : ab ? R * 0.55 : R * walled;
    const lenZ = site.kind === 'inn' ? 0 : ab ? R * 0.5 : R * walled;
    const tag = site.id;
    out.push({ id: tag + '-lane-x', a: [site.x - lenX, site.z], b: [site.x + lenX, site.z], width, surface });
    if (lenZ > 0) out.push({ id: tag + '-lane-z', a: [site.x, site.z - lenZ], b: [site.x, site.z + lenZ], width, surface });
    if (site.kind === 'inn') out.push({ id: tag + '-lane-link', a: [site.x, site.z - 4], b: [site.x, site.z + 4], width: 2.6, surface: 'dirt' });
    return out;
  }

  // Build one settlement. `add(id, kind, asset, x, z, rotation, scale, extra)` is
  // supplied by the world; positions are world coordinates.
  function build(site, helpers) {
    const add = helpers.add;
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
    if (site.kind === 'inn') {
      // the inn stands on the site centre, inside the clear green
      buildingAt(0, 0, site.seed % 2 ? 0 : 90, {
        width: 8.4, depth: 6.2, storeys: 2, centre: true,
        extra: { inn: true, balconies: true, settlement: 'inn', trade: 'ferry', district: 'inn' }
      });
      add(tag + '-well', 'prop', 'well', cx + 6.2, cz + 2.4, 0, WELL_SCALE, { site: name });
      add(tag + '-lamp-a', 'prop', 'lamp', cx - 5.4, cz + 3.4, 0, LAMP_SCALE, { site: name });
      add(tag + '-lamp-b', 'prop', 'lamp', cx + 5.6, cz - 3.6, 180, LAMP_SCALE, { site: name });
      // a trestle table, barrels and sacks beside the inn (clear of the house footprint)
      add(tag + '-table', 'prop', 'itable', cx - 6.6, cz - 3.0, 15, 1, { site: name });
      add(tag + '-sack', 'prop', 'sack', cx - 7.5, cz - 0.9, 72, 1, { site: name });
      add(tag + '-barrel', 'prop', 'barrel', cx + 6.6, cz - 0.8, 0, 1, { site: name });
      add(tag + '-crate', 'prop', 'crate', cx + 5.6, cz + 4.9, 18, 1, { site: name });
      add(tag + '-pot', 'prop', 'pot', cx - 3.5, cz - 5.6, 0, 1, { site: name });
      add(tag + '-signpost', 'prop', 'signpost', cx + 9.0, cz - 1.8, 8, 1, { site: name });
      return;
    }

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
    const cityInner = isCity ? R * 0.5 : 0;   // inner (castle) wall radius in a city
    // In a city the outer ring is split by two fortified walls running parallel
    // to the z lane into a merchant quarter (east, +x) and a workers' quarter
    // (west, -x), each entered through a gate beside the x lane.
    const divX = isCity ? R * 0.22 : 0;
    const divGateHalf = (isCity ? 3.4 : 0) + 1.4;
    const wallR = R * L.wallFrac;             // boundary (fence / shelf edge)
    const maxR = wallR - L.edge;              // farthest house centre
    const gates = isTown ? townGateDirs(site.seed) : [0, 1, 2, 3];
    // Outer stone wall centre line: 0.34 m clear of the front edge of the
    // outermost row of houses (front wall + entry steps), so the ring can
    // never pinch a doorway.
    const outerCls = isCity ? 'city' : 'town';
    const wallMidR = (isCity || isTown) ? maxR + 3.6 + WALLS[outerCls].thickness / 2 : wallR;
    const innerMidR = isCity ? cityInner + 0.4 : 0;    // city castle-ring centre line
    // which city district (or which single rural district) a local point is in
    const districtOf = (ox, oz) => {
      if (!isCity) return isTown ? 'town' : isHamlet ? 'hamlet' : 'village';
      if (Math.hypot(ox, oz) < cityInner) return 'castle';
      return ox >= 0 ? 'merchant' : 'worker';
    };
    const roadHalf = site.kind === 'city' ? 3.2 : isTown ? 2.9 : isVillage ? 2.4 : 2.2;

    // ---- reserved ground: croft fields and landmarks chosen before houses
    const reserved = [];                      // [ox, oz, radius] kept clear of houses
    const isReserved = (ox, oz) => {
      for (const u of reserved) if (Math.hypot(ox - u[0], oz - u[1]) < u[2]) return true;
      return false;
    };
    const fields = [[R * 0.56, R * 0.56], [-R * 0.56, R * 0.56], [R * 0.56, -R * 0.56], [-R * 0.56, -R * 0.56]];
    const fieldKeep = [true, true, true, true];
    if (isVillage && !abandoned) {
      for (let i = 0; i < fields.length; i++) {
        fieldKeep[i] = i === 0 ? true : r() >= 0.65;   // one field is always farmed
        reserved.push([fields[i][0], fields[i][1], 6.2]);
      }
    }
    const landmarkRes = { barn: null, windmill: null };
    const reserveSpot = (minR, maxRf, clearance) => {
      for (let t = 0; t < 140; t++) {
        const a = r() * Math.PI * 2, rad = R * (minR + r() * (maxRf - minR));
        const ox = Math.cos(a) * rad, oz = Math.sin(a) * rad;
        if (Math.abs(ox) < L.lane + 2.6 || Math.abs(oz) < L.lane + 2.6) continue;
        if (Math.hypot(ox, oz) < clear + 2.2) continue;
        if (isCity) {
          const cr = Math.hypot(ox, oz);
          if (Math.abs(cr - innerMidR) < 8.5) continue;
          if (cr > innerMidR && (Math.abs(ox - divX) < 6.5 || Math.abs(ox + divX) < 6.5)) continue;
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
      const bs = reserveSpot(LANDMARKS.barn.minR, LANDMARKS.barn.maxR, LANDMARKS.barn.clearance - 0.4);
      if (bs) { landmarkRes.barn = bs; reserved.push([bs[0], bs[1], LANDMARKS.barn.rad]); }
      // a windmill: on the windward edge of most rural sites (not cities)
      if (!isCity && (trade === 'pastoral' || trade === 'orchard' || trade === 'weaver' || r() < 0.55)) {
        const ws = reserveSpot(LANDMARKS.windmill.minR, LANDMARKS.windmill.maxR, LANDMARKS.windmill.clearance - 0.4);
        if (ws) { landmarkRes.windmill = ws; reserved.push([ws[0], ws[1], LANDMARKS.windmill.rad]); }
      }
    }

    // ---- staggered lattice of residential plots ---------------------------
    const plots = [];
    {
      const rows = Math.ceil(maxR / L.pz);
      for (let j = -rows; j <= rows; j++) {
        const oz = j * L.pz;
        if (Math.abs(oz) > maxR) continue;
        const shift = (j & 1) ? L.px * 0.5 : 0;
        const span = Math.sqrt(Math.max(0, maxR * maxR - oz * oz));
        const cols = Math.ceil(span / L.px);
        for (let i = -cols; i <= cols; i++) {
          const ox = i * L.px + shift;
          const rr = Math.hypot(ox, oz);
          if (rr > maxR) continue;
          if (rr < clear + 2.7) continue;                              // green and house frontage
          if (Math.abs(ox) < L.lane || Math.abs(oz) < L.lane) continue; // cross lanes stay open
          if (isCity) {
            if (Math.abs(rr - innerMidR) < 7.6) continue;              // inner wall corridor
            if (rr > cityInner && (Math.abs(ox - divX) < 6.8 || Math.abs(ox + divX) < 6.8)) continue;
          }
          if (isReserved(ox, oz)) continue;
          // all doors face +z: front steps reach 0.76 m past the front wall, so
          // rows that face each other would collide at this pitch
          plots.push([ox, oz, 0, rr]);
        }
      }
      // deterministic shuffle
      for (let i = plots.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        const tmp = plots[i]; plots[i] = plots[j]; plots[j] = tmp;
      }
    }

    // the chief's residence (hamlet/village) or the prefecture (town): the
    // largest house, close to the green. Cities put the castle keep at the centre.
    let chiefPlot = null;
    if (!abandoned && !isCity && plots.length) {
      let best = -1, bestScore = Infinity;
      const reach = isTown ? clear + 16 : clear + 12;
      for (let i = 0; i < plots.length; i++) {
        const p = plots[i];
        if (p[3] <= reach && p[3] < bestScore) { bestScore = p[3]; best = i; }
      }
      if (best >= 0) {
        chiefPlot = plots.splice(best, 1)[0];
        // the chief's house is wider (7.2 x 4.8): clear its immediate neighbours
        for (let i = plots.length - 1; i >= 0; i--) {
          const p = plots[i];
          if (Math.abs(p[0] - chiefPlot[0]) < 7.1 && Math.abs(p[1] - chiefPlot[1]) < 5.6) plots.splice(i, 1);
        }
      }
    }

    // public buildings come first: the guarded castle keep at a city's heart
    if (!abandoned) {
      if (isCity) {
        placedList.push([0, 0, 5.2]);
        buildingAt(0, 0, 0, {
          width: 8.6, depth: 6.4, storeys: 3, centre: true,
          tint: { wall: 1.06, roofHue: [0.92, 0.9, 0.86] },
          extra: {
            chief: true, prefecture: false, castleKeep: true, public: true,
            settlement: site.kind, district: 'castle', trade
          }
        });
      }
      if (chiefPlot) {
        placedList.push([chiefPlot[0], chiefPlot[1], 3.6]);
        buildingAt(chiefPlot[0], chiefPlot[1], chiefPlot[2], {
          width: 7.2, depth: 4.8, storeys: 2,
          tint: { wall: 1.06, roofHue: [0.92, 0.9, 0.86] },
          extra: {
            chief: true, prefecture: isTown, public: isTown,
            // the hamlet/village chief lives in a home (counted in the band);
            // the town's prefecture is a public building and is not
            residential: !isTown,
            settlement: site.kind, district: districtOf(chiefPlot[0], chiefPlot[1]), trade
          }
        });
      }
    }

    // fill plots up to a target inside the residential band (public buildings
    // such as the prefecture and the castle keep are extra and not counted)
    const avail = plots.length + ((chiefPlot && !isTown) ? 1 : 0);
    const want = Math.min(band[1], Math.max(band[0], Math.min(wantDrawn, avail)));
    let placed = (chiefPlot && !isTown) ? 1 : 0;
    for (const [ox, oz, rot] of plots) {
      if (placed >= want) break;
      if (abandoned) {
        const roll = r();
        if (roll < 0.42) {
          ruinAt(ox, oz, rot, 0.95 + r() * 0.25);
          placedList.push([ox, oz, 2.6]);
          placed++;
          continue;
        }
        placedList.push([ox, oz, 2.6]);
        buildingAt(ox, oz, rot, {
          storeys: r() < twoStoreyP * 0.6 ? 2 : 1,
          extra: { damaged: 0.25 + r() * 0.55, residential: true, district: districtOf(ox, oz) }
        });
        placed++;
        continue;
      }
      const dist = districtOf(ox, oz);
      const w = 5.2 + (r() < 0.45 ? 0.5 : 0) + (r() < 0.18 ? 0.6 : 0);
      const dp = 4.4 + (r() < 0.35 ? 0.35 : 0) + (r() < 0.12 ? 0.3 : 0);
      // district character: the castle quarter is tall and pale, the merchant
      // quarter two-storey with warm roofs, the workers' quarter low cottages
      let st;
      if (isCity) {
        if (dist === 'castle') st = r() < 0.55 ? 3 : 2;
        else if (dist === 'merchant') st = r() < 0.35 ? 3 : 2;
        else st = r() < 0.25 ? 2 : 1;
      } else {
        st = r() < threeStoreyP ? 3 : r() < twoStoreyP ? 2 : 1;
      }
      const tint = isCity && dist === 'castle'
        ? { wall: 1.02 + r() * 0.1, roofHue: [0.78 + r() * 0.1, 0.8 + r() * 0.1, 0.86 + r() * 0.1] }
        : undefined;
      placedList.push([ox, oz, 2.6]);
      buildingAt(ox, oz, rot, { width: w, depth: dp, storeys: st, tint, extra: { district: dist, trade, residential: true } });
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
          { site: name, sink: opts.sink || 0, wall: opts.wall || null, district: opts.district });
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
      const halfOpen = opts.openHalf ? Math.asin(Math.min(0.5, opts.openHalf / radius)) : 0;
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
        const gateLen = 2 * (openHalf + 0.45);
        add(tag + opts.prefix + 'gate-' + d, 'wall', 'rov_gate', cx + gx * radius, cz + gz * radius,
          (Math.atan2(-sz, sx) * 180) / Math.PI, 1, Object.assign(segExtra(gateLen), {
            gate: true, height: cls.height + 1.1, thickness: cls.thickness + 0.5,
            clearance: cls.clearance, pier: pierW, openHalf: gateLen / 2 - pierW, gateDir: d
          }));
        if (cls.towerScale > 0 && !opts.noTowers) {
          const tw = 2.5 * cls.towerScale;              // sw_watchtower half width at this scale
          const lat = openHalf + tw + 0.25;
          // gate towers bulge out of the wall line: on the outer rings their
          // inner face stays just outside the front line of the last house row
          const tr = opts.towerR || radius;
          for (const side of [-1, 1]) {
            add(tag + opts.prefix + 'tower-' + d + (side < 0 ? 'a' : 'b'), 'prop', 'sw_watchtower',
              cx + gx * tr + sx * lat * side, cz + gz * tr + sz * lat * side, -(d * 90), cls.towerScale,
              { site: name, gate: true, gateDir: d, district: opts.district });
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
        if (free) return [ox, oz];
      }
      return null;
    };
    // a short fence line between two local points (for yards and plots)
    const fenceLine = (x0, z0, x1, z1, opts) => {
      opts = opts || {};
      const len = Math.hypot(x1 - x0, z1 - z0);
      const nSeg = Math.max(1, Math.round(len / 2.85));
      const yaw = (Math.atan2(z1 - z0, x1 - x0) * 180) / Math.PI;
      for (let i = 0; i < nSeg; i++) {
        const k = (i + 0.5) / nSeg;
        add(tag + '-' + (opts.prefix || 'fence') + (n++), 'prop', opts.asset || 'sw_fence',
          cx + x0 + (x1 - x0) * k, cz + z0 + (z1 - z0) * k, -yaw, opts.scale || 1, { site: name });
      }
    };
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
      // villages: low jumpable wooden fences around the crofts, with gaps at the lanes
      ring(R * 0.84, 'sw_fence', 2.86, roadHalf + 1.5, {
        prefix: '-yardfence-', missing: 0.12, scale: 1.0
      });
      // the chief's croft: a fenced yard beside the chief's residence
      const cr = 3.4;
      fenceLine(cr, cr, -cr, cr, { prefix: 'yard' });
      fenceLine(cr, -cr, cr, cr - 1.6, { prefix: 'yard' });
      // crops and livestock pens in the farmed fields around the village
      for (let i = 0; i < fields.length; i++) {
        if (!fieldKeep[i]) continue;
        const [fx, fz] = fields[i];
        if (Math.hypot(fx, fz) > R - 3) continue;
        // small fenced plot with a crop row: hay sheaves, a scarecrow, a trough
        fenceLine(fx - 2.4, fz + 1.8, fx + 2.4, fz + 1.8, { prefix: 'plot' });
        fenceLine(fx - 2.4, fz - 1.8, fx - 2.4, fz + 1.8, { prefix: 'plot' });
        add(tag + '-scarecrow', 'prop', 'sw_scarecrow', cx + fx, cz + fz, Math.round(r() * 60) - 30, 1, { site: name });
        add(tag + '-hay-p', 'ruin', 'sw_hay', cx + fx + 1.6, cz + fz + 0.6, r() * 360, 1.05, { site: name });
        add(tag + '-hay-q', 'ruin', 'sw_hay', cx + fx + 1.2, cz + fz - 0.9, r() * 360, 0.95, { site: name });
        if (r() < 0.6) add(tag + '-trough', 'prop', 'sw_trough', cx + fx - 1.4, cz + fz - 0.4, r() * 360, 1, { site: name });
      }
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
      // prefecture forecourt: a fenced green, a training dummy and a cart
      add(tag + '-dummy', 'prop', 'sw_dummy', cx + clear * 0.62, cz - clear * 0.58, 170, 1, { site: name });
      add(tag + '-cart-b', 'prop', 'sw_cart', cx - clear * 0.66, cz + clear * 0.52, 40, 1, { site: name });
      add(tag + '-hay-t', 'ruin', 'sw_hay', cx - clear * 0.74, cz - clear * 0.62, 15, 1.1, { site: name });
      add(tag + '-bench-a', 'prop', 'sw_bench', cx + roadHalf + 3.9, cz + R * 0.24, 90, 1, { site: name });
      add(tag + '-bench-b', 'prop', 'sw_bench', cx - roadHalf - 3.9, cz - R * 0.24, -90, 1, { site: name });
    } else if (isCity) {
      // cities: an intact outer wall (11.4 m + battlements, four gated mouths
      // with gatehouse arches and twin towers), a taller-ringed inner wall
      // around the castle quarter with its own four gated mouths, and two
      // dividing walls between the merchant and workers' quarters, each with a
      // gatehouse arch beside the x lane; three socioeconomic districts
      const cityOpen = roadHalf + 2.0;
      const cityTowerR = maxR + 3.45 + 2.6 * WALLS.city.towerScale;
      stoneRing(wallMidR, 'city', { prefix: '-outerwall-', gates, openHalf: cityOpen, district: 'outer', towerR: cityTowerR });
      stoneRing(innerMidR, 'inner', { prefix: '-innerwall-', gates: [0, 1, 2, 3], openHalf: roadHalf + 1.6, district: 'castle' });
      // dividing walls at x = ±divX run from the inner ring out to the outer
      // wall (never through the castle quarter): straight continuous runs of
      // intact wall segments overlapping both rings at their ends
      const divCls = WALLS.divide;
      for (const sgn of [-1, 1]) {
        const x = sgn * divX;
        const dir = sgn;                                   // +z arm on the east side, -z on the west
        const z0 = Math.sqrt(Math.max(1, innerMidR * innerMidR - x * x)) - 0.4;
        const z1 = Math.sqrt(Math.max(1, wallMidR * wallMidR - x * x)) + 0.35;
        const span = z1 - z0;
        const nSeg = Math.max(1, Math.round(span / divCls.seg));
        const len = span / nSeg;
        for (let i = 0; i < nSeg; i++) {
          const z = dir * (z0 + (i + 0.5) * len);
          add(tag + '-divwall-' + sgn + '-' + i, 'wall', 'rov_wall', cx + x, cz + z, -90, 1, {
            site: name, wall: 'stone', wallClass: 'divide', length: len, height: divCls.height,
            thickness: divCls.thickness, embed: divCls.embed, merlon: divCls.merlon,
            district: sgn > 0 ? 'merchant' : 'worker'
          });
        }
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
      // the castle at the very centre: four corner towers around the keep.
      // The keep itself is the chief building placed inside the inner ring.
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        const rr = 9.2;
        add(tag + '-castle-tower-' + i, 'prop', 'sw_watchtower',
          cx + Math.cos(a) * rr, cz + Math.sin(a) * rr, -(a * 180 / Math.PI) + 45, 0.72,
          { site: name, district: 'castle', castle: true });
      }
      // district dressing: merchant stalls on the east green, workers' carts
      // and hay on the west, banners and benches around the castle green
      add(tag + '-bench-c1', 'prop', 'sw_bench', cx + clear * 0.5, cz + clear * 0.62, 30, 1, { site: name, district: 'castle' });
      add(tag + '-bench-c2', 'prop', 'sw_bench', cx - clear * 0.5, cz + clear * 0.62, -30, 1, { site: name, district: 'castle' });
      add(tag + '-cart-w', 'prop', 'sw_cart', cx - divX - 4.6, cz + R * 0.31, 0, 1, { site: name, district: 'worker' });
      add(tag + '-hay-w', 'ruin', 'sw_hay', cx - divX - 4.2, cz - R * 0.33, 12, 1.1, { site: name, district: 'worker' });
      add(tag + '-trough-w', 'prop', 'sw_trough', cx - divX - 4.6, cz - R * 0.42, 90, 1, { site: name, district: 'worker' });
      add(tag + '-tent-m', 'prop', 'sw_tent', cx + divX + 4.8, cz + R * 0.4, 90, 0.45, { site: name, district: 'merchant' });
      add(tag + '-tent-m2', 'prop', 'sw_tent', cx + divX + 4.8, cz - R * 0.4, 90, 0.45, { site: name, district: 'merchant' });
      add(tag + '-coop-w', 'prop', 'sw_coop', cx - divX - 4.8, cz + R * 0.5, 90, 1, { site: name, district: 'worker' });
    }

    // ------------------------------------------------------------ barns, windmills, hedges, quay
    // Landmarks that give each inhabited settlement a readable silhouette and
    // trade: barns and windmills on the edge, hedge rows beside the crofts, and
    // a timber harbour (bridge pier, rowboat, dock posts, anchor, rope, flag,
    // cannon) where the site's land meets open water.
    if (!abandoned) {
      const land = [];                                  // [ox, oz, radius] taken by landmarks
      const onLane = (ox, oz, pad) =>
        (Math.abs(oz) < roadHalf + pad && Math.abs(ox) < R * 0.96) ||
        (Math.abs(ox) < roadHalf + pad && Math.abs(oz) < R * 0.96);
      // keep landmarks off the wall corridors (outer, city inner, dividing)
      const onCityWall = (ox, oz) => {
        const rr = Math.hypot(ox, oz);
        if ((isCity || isTown) && Math.abs(rr - wallMidR) < 7.0) return true;
        if (!isCity) return false;
        if (Math.abs(rr - innerMidR) < 7.0) return true;
        return rr > innerMidR && (Math.abs(ox - divX) < 5.4 || Math.abs(ox + divX) < 5.4);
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
      else if (isHamlet) {
        placeBarn(landmarkSpot(0.44, 0.76, barnClear, null, 80));
      } else if (!isVillage) {
        placeBarn(landmarkSpot(0.56, 0.68, barnClear));
      }
      // a windmill: on the windward edge of most rural sites (not cities)
      if (landmarkRes.windmill) placeWindmill(landmarkRes.windmill);
      else if (!isCity && !isVillage && !isHamlet && (trade === 'pastoral' || trade === 'orchard' || trade === 'weaver' || r() < 0.55)) {
        placeWindmill(landmarkSpot(0.68, 0.78, millClear));
      } else if (isHamlet && (trade === 'pastoral' || trade === 'orchard' || r() < 0.35)) {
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
          if (onLane(ox, oz, 2.0)) continue;
          let free = true;
          // hedges are 2.2 m wide: keep 4.2 m from a plot centre / 6.4 from a barn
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
          for (let d = R * 0.98; d <= R + 74; d += 5) {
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
    if (!abandoned) {
      const used = [];                                   // [ox, oz, radius] already on the green
      const reserve = (ox, oz, rad) => used.push([ox, oz, rad || 1]);
      reserve(0, 0, site.waypoint ? 1.6 : 0.5);          // the waypoint / centre
      const wellOx = clear * 0.52, wellOz = -clear * 0.4;
      add(tag + '-well', 'prop', 'well', cx + wellOx, cz + wellOz, 0, WELL_SCALE, { site: name });
      reserve(wellOx, wellOz, 1.6);
      const lamps = isCity ? 8 : 4;
      for (let i = 0; i < lamps; i++) {
        const t = (i / lamps) * Math.PI * 2 + Math.PI / lamps;
        const rr = clear * 0.86;
        const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
        add(tag + '-lamp-' + i, 'prop', 'lamp', cx + ox, cz + oz,
          (t * 180) / Math.PI + 180, LAMP_SCALE, { site: name });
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
    } else {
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
    if (site.waypoint) {
      add(tag + '-waypoint', 'waypoint', 'waypoint', cx, cz, 0, site.kind === 'city' ? 1.35 : 1.1, {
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

  return { build: buildSite, siteLanes, CLEAR, WALLS, gateDirs: gateDirsFor };
});
