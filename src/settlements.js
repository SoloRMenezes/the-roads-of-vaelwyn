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
  const CLEAR = { home: 16.5, village: 10.5, town: 14, city: 19, inn: 4.5, abandoned_village: 9, abandoned_town: 12, ruin: 12 };

  // Street lanes through a settlement: a cross (x and z axes) for inhabited
  // settlements, a broken lane for abandoned ones. Returned in world coords.
  function siteLanes(site) {
    const R = site.radius;
    const out = [];
    if (site.kind === 'ruin') return out;
    if (site.home) return out; // Hollowmere keeps its own lanes
    const cobbled = site.kind === 'town' || site.kind === 'city';
    const surface = cobbled ? 'cobblestone' : 'dirt';
    const width = site.kind === 'city' ? 5.2 : site.kind === 'town' ? 4.6 : site.kind === 'inn' ? 3.2 : 3.6;
    const ab = !!site.abandoned;
    const lenX = site.kind === 'inn' ? 7 : ab ? R * 0.55 : R * 0.92;
    const lenZ = site.kind === 'inn' ? 0 : ab ? R * 0.5 : R * 0.92;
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
      if (d > R - 5) return false;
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
        { sink: r() * 1.0, tilt: (r() - 0.5) * 16, site: name, siteId: tag });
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

    // ------------------------------------------------------------ village / town / city / abandoned
    const abandoned = !!site.abandoned;
    const isCity = site.kind === 'city';
    const isTown = site.kind === 'town' || site.kind === 'abandoned_town';
    const isVillage = site.kind === 'village' || site.kind === 'abandoned_village';
    const twoStoreyP = site.kind === 'village' ? 0.14 : isTown ? 0.72 : 0.85;
    const threeStoreyP = isCity ? 0.22 : 0;
    // Each settlement has its own identity, derived from its seed: a trade and
    // a palette. It decides what the people do and what the lanes are dressed
    // with, so no two villages or towns read the same.
    const TRADES = ['pastoral', 'timber', 'quarry', 'weaver', 'orchard', 'ferry'];
    const trade = TRADES[Math.floor(r() * TRADES.length)];
    const cityInner = isCity ? R * 0.5 : 0;   // inner (castle) wall radius in a city
    // In a city the outer ring is split by two fortified walls running parallel
    // to the z lane into a merchant quarter (east, +x) and a workers' quarter
    // (west, -x), each entered through a gate beside the x lane.
    const divX = isCity ? R * 0.22 : 0;
    const divGateHalf = (isCity ? 3.4 : 0) + 1.4;
    // which of the three city districts a local point belongs to
    const districtOf = (ox, oz) => {
      if (!isCity) return isTown ? 'town' : 'village';
      if (Math.hypot(ox, oz) < cityInner) return 'castle';
      return ox >= 0 ? 'merchant' : 'worker';
    };
    // loose lanes: rows of houses on both sides of the cross lanes and a ring road
    const roadHalf = site.kind === 'city' ? 3.2 : isTown ? 2.9 : 2.4;
    const spacing = isCity ? 8.4 : isTown ? 8.2 : 8.4;
    const offsets = [];
    const rowMax = Math.round((R * 0.82) / spacing);
    for (let k = -rowMax; k <= rowMax; k++) {
      const along = k * spacing;
      for (const side of [-1, 1]) {
        // rows parallel to the x lane (houses face the lane along z)
        if (Math.abs(along) > clear * 0.55) offsets.push([along, side * (roadHalf + 5.0), side > 0 ? 180 : 0]);
        // rows parallel to the z lane
        if (Math.abs(along) > clear * 0.55) offsets.push([side * (roadHalf + 5.0), along, side > 0 ? -90 : 90]);
      }
    }
    // outer ring for towns and cities
    if (isTown || isCity) {
      const rings = isCity ? 2 : 1;
      for (let ring = 0; ring < rings; ring++) {
        const rad = R * (0.74 + ring * 0.13);
        const count = Math.max(8, Math.round((2 * Math.PI * rad) / spacing));
        for (let i = 0; i < count; i++) {
          const t = (i / count) * Math.PI * 2 + ring * 0.3;
          const rot = Math.atan2(Math.cos(t), Math.sin(t)) * 180 / Math.PI; // faces the centre
          offsets.push([Math.cos(t) * rad, Math.sin(t) * rad, rot]);
        }
      }
    }
    // deterministic shuffle
    for (let i = offsets.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = offsets[i]; offsets[i] = offsets[j]; offsets[j] = tmp;
    }
    const want = site.kind === 'village' ? 16 : site.kind === 'abandoned_village' ? 13 : isTown ? 34 : 64;
    let placed = 0;
    let chiefPlaced = false;
    for (const [ox, oz, rot] of offsets) {
      if (placed >= want) break;
      const d = Math.hypot(ox, oz);
      if (d < clear || d > R - 4.5) continue;
      // keep the lane cross clear of buildings
      if (Math.abs(ox) < roadHalf + 3.0 && Math.abs(oz) < R * 0.9) continue;
      if (Math.abs(oz) < roadHalf + 3.0 && Math.abs(ox) < R * 0.9) continue;
      // keep buildings from crowding each other
      let crowd = false;
      for (const b of placedList) {
        if (Math.hypot(ox - b[0], oz - b[1]) < 6.4) { crowd = true; break; }
      }
      if (crowd) continue;
      if (abandoned) {
        const roll = r();
        if (roll < 0.42) { ruinAt(ox, oz, rot, 0.95 + r() * 0.25); placedList.push([ox, oz]); placed++; continue; }
        placedList.push([ox, oz]);
        buildingAt(ox, oz, rot, { storeys: r() < twoStoreyP * 0.6 ? 2 : 1, extra: { damaged: 0.25 + r() * 0.55 } });
        placed++;
        continue;
      }
      const dist = districtOf(ox, oz);
      if (!chiefPlaced && placed >= Math.min(3, want - 1) &&
          (!isCity || dist === 'castle')) {
        // the chief's residence (village), prefecture (town) or keep (city):
        // the largest house, close to the green and away from the lanes
        chiefPlaced = true;
        placedList.push([ox, oz]);
        buildingAt(ox, oz, rot, {
          width: isCity ? 8.6 : 7.2, depth: isCity ? 6.4 : 4.8,
          storeys: isCity ? 3 : 2,
          tint: { wall: 1.06, roofHue: [0.92, 0.9, 0.86] },
          extra: {
            chief: true, prefecture: isTown, castleKeep: isCity,
            settlement: site.kind, district: dist, trade
          }
        });
        placed++;
        continue;
      }
      placedList.push([ox, oz]);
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
      buildingAt(ox, oz, rot, { storeys: st, tint, extra: { district: dist, trade } });
      placed++;
    }

    // ------------------------------------------------------------ settlement identity dressing
    // Walls and fences use the same ring helper: segments follow the circle and
    // leave a gap at each of the four lane mouths so the lanes stay open.
    const ring = (radius, asset, segLen, gapHalf, opts) => {
      opts = opts || {};
      const count = Math.max(8, Math.round((2 * Math.PI * radius) / segLen));
      for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 2;
        const x = Math.cos(t) * radius, z = Math.sin(t) * radius;
        // keep the lane mouths (along ±x and ±z) open
        if (Math.min(Math.abs(x), Math.abs(z)) < gapHalf) continue;
        if (opts.skip && opts.skip(x, z, t)) continue;
        if (opts.missing && r() < opts.missing) continue;
        const yaw = (-t * 180) / Math.PI + 90;
        add(tag + (opts.prefix || '-ring-') + i, opts.kind || 'prop', opts.vary ? pick(opts.vary, r()) : asset,
          cx + x, cz + z, yaw, opts.scale || 1,
          { site: name, sink: opts.sink || 0, wall: opts.wall || null, district: opts.district });
      }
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
      const debris = isTown ? 12 : 7;
      for (let i = 0; i < debris; i++) {
        const t = r() * Math.PI * 2, rad = R * (0.34 + r() * 0.5);
        add(tag + '-debris-' + i, 'ruin', pick(['kk_wall_broken', 'kk_rubble_half', 'kk_rubble_large', 'kk_column'], r()),
          cx + Math.cos(t) * rad, cz + Math.sin(t) * rad, r() * 360, 0.6 + r() * 0.3,
          { sink: 0.15 + r() * 0.3, tilt: (r() - 0.5) * 16, site: name });
      }
      if (isTown) {
        // the shell of the old chapel, still standing at the edge
        add(tag + '-chapel', 'ruin', 'sw_chapel', cx + R * 0.38, cz - R * 0.34, 20 + r() * 40, 0.7,
          { sink: 0.25, tilt: 2, site: name });
        add(tag + '-shrine', 'ruin', 'sw_shrine', cx - R * 0.3, cz + R * 0.28, r() * 90, 1.2, { sink: 0.06, site: name });
        // broken stretches of the old town wall
        ring(R * 0.86, 'kk_wall_broken', 5.6, 6.5, {
          kind: 'ruin', missing: 0.45, vary: ['kk_wall_broken', 'kk_wall_cracked', 'kk_wall_half'],
          prefix: '-oldwall-', sink: 0.25, scale: 0.95
        });
      }
    } else if (isVillage) {
      // villages: low wooden fences around the crofts, with gaps at the lanes
      ring(R * 0.84, 'sw_fence', 2.86, roadHalf + 1.5, {
        prefix: '-yardfence-', missing: 0.12, scale: 1.0
      });
      // the chief's croft: a fenced yard beside the chief's residence
      const cr = 3.4;
      fenceLine(cr, cr, -cr, cr, { prefix: 'yard' });
      fenceLine(cr, -cr, cr, cr - 1.6, { prefix: 'yard' });
      // crops and livestock pens in the four fields around the village
      const fields = [
        [R * 0.56, R * 0.56], [-R * 0.56, R * 0.56], [R * 0.56, -R * 0.56], [-R * 0.56, -R * 0.56]
      ];
      const cropProps = ['sw_hay', 'sw_scarecrow', 'sw_trough', 'sw_coop', 'sw_cart', 'sw_wheelbarrow'];
      for (let i = 0; i < fields.length; i++) {
        const [fx, fz] = fields[i];
        if (Math.hypot(fx, fz) > R - 3) continue;
        const keep = i === 0 ? 0.2 : 0.65; // one field is always farmed
        if (r() < keep) continue;
        // small fenced plot with a crop row: hay sheaves, a scarecrow, a trough
        fenceLine(fx - 2.4, fz + 1.8, fx + 2.4, fz + 1.8, { prefix: 'plot' });
        fenceLine(fx - 2.4, fz - 1.8, fx - 2.4, fz + 1.8, { prefix: 'plot' });
        add(tag + '-scarecrow', 'prop', 'sw_scarecrow', cx + fx, cz + fz, Math.round(r() * 60) - 30, 1, { site: name });
        add(tag + '-hay-p', 'ruin', 'sw_hay', cx + fx + 1.6, cz + fz + 0.6, r() * 360, 1.05, { site: name });
        add(tag + '-hay-q', 'ruin', 'sw_hay', cx + fx + 1.2, cz + fz - 0.9, r() * 360, 0.95, { site: name });
        if (r() < 0.6) add(tag + '-trough', 'prop', 'sw_trough', cx + fx - 1.4, cz + fz - 0.4, r() * 360, 1, { site: name });
      }
      // village trade dressing along the lanes
      if (trade === 'pastoral') {
        add(tag + '-coop', 'prop', 'sw_coop', cx + roadHalf + 4.6, cz + R * 0.3, 90, 1, { site: name });
        add(tag + '-trough-b', 'prop', 'sw_trough', cx + roadHalf + 4.3, cz - R * 0.26, 0, 1, { site: name });
      } else if (trade === 'timber' || trade === 'quarry') {
        add(tag + '-cart', 'prop', 'sw_cart', cx + roadHalf + 4.6, cz - R * 0.32, 90, 1, { site: name });
        add(tag + '-barrow', 'prop', 'sw_wheelbarrow', cx + roadHalf + 4.1, cz + R * 0.3, 130, 1, { site: name });
        add(tag + '-bench', 'prop', 'sw_bench', cx - roadHalf - 4.1, cz + R * 0.28, 90, 1, { site: name });
      } else {
        add(tag + '-cart', 'prop', 'sw_cart', cx - roadHalf - 4.4, cz + R * 0.3, -90, 1, { site: name });
        add(tag + '-coop', 'prop', 'sw_coop', cx - roadHalf - 4.6, cz - R * 0.3, -90, 1, { site: name });
        add(tag + '-bench', 'prop', 'sw_bench', cx + roadHalf + 4.1, cz + R * 0.3, 90, 1, { site: name });
      }
    } else if (isTown) {
      // towns: a stone wall ring with four lane gates, a gate watchtower and
      // the central prefecture's banner; the market is twice the village size
      ring(R * 0.89, 'kk_wall_cracked', 4.05, roadHalf + 2.6, {
        prefix: '-townwall-', vary: ['kk_wall_cracked', 'kk_wall_cracked', 'kk_wall_broken'],
        wall: 'stone', scale: 1.05
      });
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        const sideX = Math.cos(a + Math.PI / 2), sideZ = Math.sin(a + Math.PI / 2);
        const rr = R * 0.89;
        const gx = Math.cos(a) * rr + sideX * (roadHalf + 4.3);
        const gz = Math.sin(a) * rr + sideZ * (roadHalf + 4.3);
        add(tag + '-gate-tower-' + i, 'prop', 'sw_watchtower', cx + gx, cz + gz,
          -(a * 180 / Math.PI), 0.62, { site: name, gate: true });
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
      // cities: an outer wall, an inner wall around the castle quarter, two
      // dividing walls between the merchant and workers' quarters, and gate
      // towers; three distinct socioeconomic districts
      ring(R * 0.94, 'kk_wall_cracked', 4.05, roadHalf + 2.8, {
        prefix: '-outerwall-', vary: ['kk_wall_cracked', 'kk_wall_cracked', 'kk_wall_broken'],
        wall: 'stone', scale: 1.12, district: 'outer'
      });
      ring(cityInner, 'kk_wall_cracked', 4.05, roadHalf + 2.4, {
        prefix: '-innerwall-', vary: ['kk_wall_cracked', 'kk_wall_cracked', 'kk_wall_broken'],
        wall: 'stone', scale: 1.0, district: 'castle'
      });
      // dividing walls at x = ±divX, from the inner wall out to the outer wall,
      // with a gate beside the x lane (|z| < divGateHalf stays open)
      for (const sgn of [-1, 1]) {
        const x = sgn * divX;
        const z0 = divGateHalf, z1 = Math.sqrt(Math.max(1, Math.pow(R * 0.94, 2) - x * x));
        const zs = sgn > 0 ? [z0, z1] : [-z1, -z0];
        const zi0 = Math.max(sgn > 0 ? z0 : -z1, -Math.sqrt(Math.max(0, cityInner * cityInner - x * x)));
        const zi1 = Math.min(sgn > 0 ? z1 : -z0, Math.sqrt(Math.max(0, cityInner * cityInner - x * x)));
        const ranges = [];
        // northern/southern arm from the inner wall to the outer wall
        const nSeg = Math.max(1, Math.round(Math.abs(zs[1] - zs[0]) / 4.0));
        for (let i = 0; i < nSeg; i++) {
          const k = (i + 0.5) / nSeg;
          const z = zs[0] + (zs[1] - zs[0]) * k;
          if (Math.abs(z) < divGateHalf) continue;
          add(tag + '-divwall-' + sgn + '-' + i, 'prop', i % 5 === 3 ? 'kk_wall_broken' : 'kk_wall_cracked',
            cx + x, cz + z, 0, 1.02, { site: name, wall: 'stone', district: sgn > 0 ? 'merchant' : 'worker' });
        }
      }
      // gate towers: four on the outer ring and two flanking the inner gates
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        const sideX = Math.cos(a + Math.PI / 2), sideZ = Math.sin(a + Math.PI / 2);
        const rr = R * 0.94, gw = roadHalf + 4.8;
        add(tag + '-gate-tower-' + i, 'prop', 'sw_watchtower',
          cx + Math.cos(a) * rr + sideX * gw, cz + Math.sin(a) * rr + sideZ * gw,
          -(a * 180 / Math.PI), 0.68, { site: name, gate: true });
        add(tag + '-gate-siege-' + i, 'prop', 'siege_launcher',
          cx + Math.cos(a) * (rr - 3.6) + sideX * (roadHalf + 2.4),
          cz + Math.sin(a) * (rr - 3.6) + sideZ * (roadHalf + 2.4),
          -(a * 180 / Math.PI) + 180, 1, { site: name, gate: true });
        add(tag + '-gate-bricks-' + i, 'prop', pick(['siege_brick', 'siege_ball', 'siege_brick'], r()),
          cx + Math.cos(a) * (rr - 5.0) + sideX * (roadHalf + 1.6),
          cz + Math.sin(a) * (rr - 5.0) + sideZ * (roadHalf + 1.6),
          r() * 360, 1, { site: name, gate: true });
      }
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        add(tag + '-inner-tower-' + i, 'prop', 'sw_watchtower',
          cx + Math.cos(a) * cityInner + Math.cos(a + Math.PI / 2) * (roadHalf + 3.6),
          cz + Math.sin(a) * cityInner + Math.sin(a + Math.PI / 2) * (roadHalf + 3.6),
          -(a * 180 / Math.PI), 0.5, { site: name, gate: true, district: 'castle' });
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
      const landmarkSpot = (minR, maxR, clearance, want, tries) => {
        for (let t = 0; t < (tries || 80); t++) {
          const a = r() * Math.PI * 2, rad = R * (minR + r() * (maxR - minR));
          const ox = Math.cos(a) * rad, oz = Math.sin(a) * rad;
          if (onLane(ox, oz, 5.0)) continue;
          let free = true;
          for (const b of placedList) if (Math.hypot(ox - b[0], oz - b[1]) < clearance) { free = false; break; }
          if (free) for (const u of land) if (Math.hypot(ox - u[0], oz - u[1]) < clearance * 0.85 + u[2]) { free = false; break; }
          if (free) return [ox, oz];
        }
        return null;
      };
      let lm = 0;
      // a barn: every inhabited settlement (a farmstead on the edge)
      {
        const s = landmarkSpot(isVillage ? 0.5 : 0.56, isVillage ? 0.64 : 0.68, isVillage ? 5.4 : 6.0) ||
          landmarkSpot(0.46, 0.72, 4.4);
        if (s) {
          const a = Math.atan2(s[1], s[0]);
          add(tag + '-barn', 'prop', 'sw_barn', cx + s[0], cz + s[1],
            -(a * 180 / Math.PI) + 90, isVillage ? 0.78 : 0.7, { site: name, landmark: 'barn' });
          land.push([s[0], s[1], 4.4]); lm++;
        }
      }
      // a windmill: on the windward edge of most rural sites (not cities)
      if (!isCity && (trade === 'pastoral' || trade === 'orchard' || trade === 'weaver' || r() < 0.55)) {
        const s = landmarkSpot(isVillage ? 0.58 : 0.68, isVillage ? 0.72 : 0.78, 5.0) ||
          landmarkSpot(0.5, 0.78, 4.0);
        if (s) {
          const a = Math.atan2(s[1], s[0]);
          add(tag + '-windmill', 'prop', 'sw_windmill', cx + s[0], cz + s[1],
            -(a * 180 / Math.PI) + 90, 0.72, { site: name, landmark: 'windmill' });
          land.push([s[0], s[1], 3.2]); lm++;
        }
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
          for (const b of placedList) if (Math.hypot(ox - b[0], oz - b[1]) < 2.5) { free = false; break; }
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
      const big = isCity ? 1.6 : 1;
      // produce and storage ring around the stalls
      goodsAdd('basket', Math.round(2 * big), 0.4, 0.82, 0.5, 0.55, null, 1);
      goodsAdd('crate', Math.round(2 * big), 0.42, 0.86, 0.5, 0.5, null, 1);
      goodsAdd('sack', Math.round(1.5 * big), 0.44, 0.84, 0.55, 0.5, null, 1);
      goodsAdd('barrel', Math.round(1.5 * big), 0.45, 0.86, 0.6, 0.55, null, 1);
      goodsAdd('pot', Math.round(1 * big), 0.4, 0.8, 0.5, 0.45, null, 1);
      goodsAdd('cauldron', 1, 0.45, 0.74, 0.8, 0.6, null, 1);
      if (site.kind !== 'village') {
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

  return { build: buildSite, siteLanes, CLEAR };
});
