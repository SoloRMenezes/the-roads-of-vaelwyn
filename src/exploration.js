/*
 * Vaelwyn exploration — fog of knowledge, charts and fast travel rules.
 *
 * Engine-free: runs in the browser (globalThis.VaelwynExploration) and in node
 * (module.exports) for the rule tests. Nothing here touches PlayCanvas or the
 * DOM; src/game.js only draws the map and performs the teleport.
 *
 * The world is the finite torus defined by src/geography.js (225,280 m a
 * side). Walking marks the cells you pass through as explored; every other
 * cell stays under fog until you walk there or buy a chart of that continent
 * (or the grand atlas) from a cartographer at an inhabited settlement.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynExploration = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const SIZE = 225280;
  const HALF = SIZE / 2;
  const GRID = 128;                 // exploration squares per side
  const CELL = SIZE / GRID;         // 1760 m per square
  const TOUCH_RADIUS = 2;           // squares revealed around the traveller
  const CHART_PRICE = 60;           // crowns for one continent's chart
  const ATLAS_PRICE = 180;          // crowns for all five continents
  const REWARD_SHADE = 2;
  const REWARD_ELITE = 8;

  const wrap = (v) => {
    let r = (v + HALF) % SIZE;
    if (r < 0) r += SIZE;
    return r - HALF;
  };
  const clampCell = (i) => ((i % GRID) + GRID) % GRID;

  function cellOf(x, z) {
    return {
      ix: clampCell(Math.floor((wrap(x) + HALF) / CELL)),
      iz: clampCell(Math.floor((wrap(z) + HALF) / CELL))
    };
  }
  function keyOfCell(ix, iz) { return clampCell(iz) * GRID + clampCell(ix); }
  function keyOf(x, z) { const c = cellOf(x, z); return c.iz * GRID + c.ix; }
  function cellCenter(ix, iz) {
    return {
      x: clampCell(ix) * CELL - HALF + CELL / 2,
      z: clampCell(iz) * CELL - HALF + CELL / 2
    };
  }

  function newState() {
    return { explored: new Set(), coins: 0, charts: new Set(), atlas: false };
  }

  // Mark every square within `radius` (Chebyshev, wrapped) of the traveller as
  // explored. Returns the number of newly revealed squares.
  function touch(exp, x, z, radius) {
    if (!exp) return 0;
    if (!exp.explored) exp.explored = new Set();
    const r = radius === undefined ? TOUCH_RADIUS : Math.max(0, Math.min(4, radius));
    const c = cellOf(x, z);
    let added = 0;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r + 0.5) continue;
        const k = keyOfCell(c.ix + dx, c.iz + dz);
        if (!exp.explored.has(k)) { exp.explored.add(k); added++; }
      }
    }
    return added;
  }

  // 0..1 share of the world walked by the traveller.
  function exploredFraction(exp) {
    if (!exp || !exp.explored) return 0;
    return Math.min(1, exp.explored.size / (GRID * GRID));
  }

  // A map square is revealed when walked, when its continent is charted, or
  // when the grand atlas is owned. `cont` is -1 for open ocean.
  function revealed(exp, ix, iz, cont) {
    if (!exp) return false;
    if (exp.atlas) return true;
    if (exp.explored && exp.explored.has(keyOfCell(ix, iz))) return true;
    if (cont >= 0 && exp.charts && exp.charts.has(cont)) return true;
    return false;
  }

  // Whether a place (site marker) is known on the map.
  // `place` needs { x, z, name, continent }. `discovered` is a Set of names.
  function known(exp, place, discovered) {
    if (!place) return false;
    if (exp && exp.atlas) return true;
    if (exp && exp.charts && exp.charts.has(place.continent)) return true;
    if (discovered && place.name && discovered.has(place.name)) return true;
    if (exp && exp.explored && exp.explored.has(keyOf(place.x, place.z))) return true;
    return false;
  }

  // --- cartographer / charts ------------------------------------------------
  function price(kind) { return kind === 'atlas' ? ATLAS_PRICE : CHART_PRICE; }
  function owns(exp, kind, continent) {
    if (!exp) return false;
    if (exp.atlas) return true;
    if (kind === 'atlas') return false;
    return !!(exp.charts && exp.charts.has(continent));
  }
  // Can the traveller buy this at a cartographer right now?
  function canBuy(exp, kind, continent) {
    if (!exp) return false;
    if (owns(exp, kind, continent)) return false;
    return (exp.coins || 0) >= price(kind);
  }
  // Buy a continent chart or the grand atlas. Returns what happened; never
  // goes negative and never charges for something already owned.
  function buy(exp, kind, continent) {
    if (!exp) return { ok: false, reason: 'no-state' };
    if (owns(exp, kind, continent)) return { ok: false, reason: 'owned' };
    const cost = price(kind);
    if ((exp.coins || 0) < cost) return { ok: false, reason: 'coins', cost, coins: exp.coins || 0 };
    exp.coins -= cost;
    if (kind === 'atlas') exp.atlas = true;
    else {
      if (!exp.charts) exp.charts = new Set();
      exp.charts.add(continent);
    }
    return { ok: true, cost, coins: exp.coins };
  }

  // The cartographer is available at any inhabited settlement (a safe site).
  // `world` is the world object created by src/world.js (world.geo exists).
  function cartographerAt(world, x, z) {
    if (!world || !world.siteAt) return null;
    const site = world.siteAt(x, z, 6);
    if (!site || !site.inhabited || !site.safe) return null;
    return {
      site, continent: site.continent, continentName: site.continentName,
      chartPrice: CHART_PRICE, atlasPrice: ATLAS_PRICE
    };
  }

  function rewardFor(enemy) {
    if (!enemy) return 0;
    return enemy.elite ? REWARD_ELITE : REWARD_SHADE;
  }

  // --- waypoints ------------------------------------------------------------
  // Kindled waypoints in marker form, de-duplicated, with their distance from
  // (x, z) using the torus wrap. Sorted nearest first.
  function kindledWaypoints(markers, wpIds, x, z) {
    const set = wpIds instanceof Set ? wpIds : new Set(wpIds || []);
    const seen = new Set();
    const out = [];
    for (const m of markers || []) {
      if (!m || !m.waypoint || !m.wpId) continue;
      if (!set.has(m.wpId) || seen.has(m.wpId)) continue;
      seen.add(m.wpId);
      const dx = wrap((m.x - x));
      const dz = wrap((m.z - z));
      out.push({ id: m.id, wpId: m.wpId, label: m.label, x: m.x, z: m.z, continent: m.continent, continentName: m.continentName, dist: Math.hypot(dx, dz) });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }

  // A candidate free teleport spot around a waypoint stone: the stone itself
  // is solid, so test a ring of offsets (nearest first) and return the first
  // one the caller's `isFree(x, z)` accepts. `isFree` receives the wrapped
  // point; returns null when nothing fits.
  function travelSpot(x, z, isFree) {
    const rings = [2.6, 3.4, 4.2, 5.2, 6.4, 7.6];
    const steps = 12;
    for (const r of rings) {
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2 + 0.3;
        const tx = wrap(x + Math.cos(a) * r), tz = wrap(z + Math.sin(a) * r);
        if (isFree(tx, tz)) return { x: tx, z: tz, r };
      }
    }
    return null;
  }

  // --- persistence ----------------------------------------------------------
  function serialize(exp) {
    if (!exp) return null;
    return {
      explored: Array.from(exp.explored || []),
      coins: Math.max(0, Math.floor(exp.coins || 0)),
      charts: Array.from(exp.charts || []).filter((c) => Number.isInteger(c) && c >= 0 && c < 8),
      atlas: !!exp.atlas
    };
  }
  function deserialize(raw) {
    const exp = newState();
    if (!raw || typeof raw !== 'object') return exp;
    if (Array.isArray(raw.explored)) {
      for (const k of raw.explored) {
        if (Number.isInteger(k) && k >= 0 && k < GRID * GRID) exp.explored.add(k);
      }
    }
    if (Number.isFinite(raw.coins)) exp.coins = Math.max(0, Math.floor(raw.coins));
    if (Array.isArray(raw.charts)) {
      for (const c of raw.charts) if (Number.isInteger(c) && c >= 0 && c < 8) exp.charts.add(c);
    }
    exp.atlas = !!raw.atlas;
    return exp;
  }

  return {
    SIZE, HALF, GRID, CELL, TOUCH_RADIUS, CHART_PRICE, ATLAS_PRICE, REWARD_SHADE, REWARD_ELITE,
    wrap, cellOf, keyOfCell, keyOf, cellCenter, newState, touch, exploredFraction,
    revealed, known, price, owns, canBuy, buy, cartographerAt, rewardFor,
    kindledWaypoints, travelSpot, serialize, deserialize
  };
});
