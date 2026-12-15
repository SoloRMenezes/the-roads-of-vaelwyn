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
      if (d < clear) return false;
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
      buildingAt(0, 0, site.seed % 2 ? 0 : 90, {
        width: 8.4, depth: 6.2, storeys: 2, extra: { inn: true, balconies: true }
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

    // ------------------------------------------------------------ ruins ring
    if (site.kind === 'ruin') {
      const count = 9 + Math.floor(r() * 4);
      for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 2 + r() * 0.18;
        const rad = R * (0.52 + r() * 0.16);
        ruinAt(Math.cos(t) * rad, Math.sin(t) * rad, (t * 180) / Math.PI + 90, 1.0 + r() * 0.25);
      }
      const stones = 4 + Math.floor(r() * 3);
      for (let i = 0; i < stones; i++) {
        const t = (i / stones) * Math.PI * 2 + 0.6;
        add(tag + '-stone-' + i, 'ruin', pick(['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'], r()),
          cx + Math.cos(t) * 4.6, cz + Math.sin(t) * 4.6, r() * 360, 1.4 + r() * 0.7, { sink: 0.3, site: name });
      }
      add(tag + '-altar', 'ruin', 'well', cx, cz, 0, 0.9, { sink: 0.6, site: name });
      return;
    }

    // ------------------------------------------------------------ village / town / city / abandoned
    const abandoned = !!site.abandoned;
    const isCity = site.kind === 'city';
    const isTown = site.kind === 'town' || site.kind === 'abandoned_town';
    const twoStoreyP = site.kind === 'village' ? 0.14 : isTown ? 0.72 : 0.85;
    const threeStoreyP = isCity ? 0.22 : 0;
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
      if (!chiefPlaced && placed >= Math.min(3, want - 1)) {
        // the chief's residence / prefecture: the largest house nearest the green
        chiefPlaced = true;
        placedList.push([ox, oz]);
        buildingAt(ox, oz, rot, {
          width: 7.2, depth: 4.8, storeys: 2,
          tint: { wall: 1.06, roofHue: [0.92, 0.9, 0.86] },
          extra: { chief: true, settlement: site.kind }
        });
        placed++;
        continue;
      }
      placedList.push([ox, oz]);
      const st = r() < threeStoreyP ? 3 : r() < twoStoreyP ? 2 : 1;
      buildingAt(ox, oz, rot, { storeys: st });
      placed++;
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
        // villages have a small weekly market: two light stalls on the diagonal
        for (let i = 0; i < 2; i++) {
          const t = Math.PI * 0.25 + i * Math.PI;
          const rr = clear * 0.6;
          const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
          add(tag + '-stall-' + i, 'prop', 'stall_small', cx + ox, cz + oz,
            (t * 180) / Math.PI + 90, 1, { site: name, stall: i });
          reserve(ox, oz, 1.7);
        }
      } else {
        const stalls = isCity ? 8 : 4;
        for (let i = 0; i < stalls; i++) {
          const t = (i / stalls) * Math.PI * 2 + 0.5;
          const rr = clear * 0.62;
          const ox = Math.cos(t) * rr, oz = Math.sin(t) * rr;
          add(tag + '-stall-' + i, 'prop', 'stall', cx + ox, cz + oz,
            (t * 180) / Math.PI + 90, 1, { site: name, stall: i });
          reserve(ox, oz, 2.2);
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
