/*
 * Sparse, deterministic roaming populations. Each accepted slot owns at most
 * one group or solitary spawn. Fixed settlement residents and ruin guards
 * belong to their sites and use their own population rules.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynWildSpawns = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const CHUNK = 64, WORLD_CHUNKS = 3520, CELL_CHUNKS = 160;
  const CELLS = WORLD_CHUNKS / CELL_CHUNKS;
  const MIN_SPACING = 6500;
  const mod = (n, m) => ((n % m) + m) % m;
  const chunkDelta = (a, b) => {
    const d = Math.abs(mod(a - b, WORLD_CHUNKS));
    return Math.min(d, WORLD_CHUNKS - d);
  };
  function hash(seed, x, z, salt) {
    let n = (seed ^ Math.imul(x + salt, 374761393) ^ Math.imul(z - salt, 668265263)) >>> 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function candidate(seed, x, z) {
    x = mod(x, CELLS); z = mod(z, CELLS);
    return {
      x: x * CELL_CHUNKS + Math.floor(hash(seed, x, z, 17) * CELL_CHUNKS),
      z: z * CELL_CHUNKS + Math.floor(hash(seed, x, z, 43) * CELL_CHUNKS),
      priority: hash(seed, x, z, 79),
      kind: hash(seed, x, z, 113) < 0.46 ? 'wildlife' : 'encounter'
    };
  }
  // Reject a candidate if a higher-priority neighbour is too close. The
  // 10.24 km cells make checking the eight neighbours sufficient.
  function slotFor(seed, cx, cz) {
    const x = mod(cx, WORLD_CHUNKS), z = mod(cz, WORLD_CHUNKS);
    const gx = Math.floor(x / CELL_CHUNKS), gz = Math.floor(z / CELL_CHUNKS);
    const a = candidate(seed, gx, gz);
    if (a.x !== x || a.z !== z) return null;
    // The hand-built Fallen Ring has a fixed guardian near the world origin.
    if (Math.hypot(chunkDelta(a.x, 0), chunkDelta(a.z, 0)) * CHUNK < MIN_SPACING + 200) return null;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const b = candidate(seed, gx + dx, gz + dz);
      const distance = Math.hypot(chunkDelta(a.x, b.x), chunkDelta(a.z, b.z)) * CHUNK;
      const bi = mod(gz + dz, CELLS) * CELLS + mod(gx + dx, CELLS), ai = gz * CELLS + gx;
      if (distance < MIN_SPACING && (b.priority < a.priority || (b.priority === a.priority && bi < ai))) return null;
    }
    return { kind: a.kind, roll: hash(seed, gx, gz, 151) };
  }

  // Enumerate accepted slots for diagnostics without scanning every chunk.
  function slots(seed) {
    const out = [];
    for (let z = 0; z < CELLS; z++) for (let x = 0; x < CELLS; x++) {
      const c = candidate(seed, x, z);
      const cx = mod(c.x + WORLD_CHUNKS / 2, WORLD_CHUNKS) - WORLD_CHUNKS / 2;
      const cz = mod(c.z + WORLD_CHUNKS / 2, WORLD_CHUNKS) - WORLD_CHUNKS / 2;
      const slot = slotFor(seed, cx, cz);
      if (slot) out.push({ cx, cz, kind: slot.kind });
    }
    return out;
  }

  let cachedSeed = null, cachedSlots = [];
  function guardianAllowed(seed, marker, geo) {
    if (marker.id === 'ruin-fallen-ring') return true;
    const distance = (x, z) => Math.hypot(geo.wrapDelta(marker.x, x), geo.wrapDelta(marker.z, z));
    const priority = (x, z) => hash(seed, Math.round(x / CHUNK), Math.round(z / CHUNK), 199);
    const p = priority(marker.x, marker.z);
    if (p >= 0.06 || distance(0, 0) < MIN_SPACING + 200) return false;
    if (cachedSeed !== seed) { cachedSeed = seed; cachedSlots = slots(seed); }
    for (const s of cachedSlots) {
      if (distance((s.cx + 0.5) * CHUNK, (s.cz + 0.5) * CHUNK) < MIN_SPACING + 100) return false;
    }
    const cx = geo.cellOf(marker.x), cz = geo.cellOf(marker.z);
    const reach = Math.ceil((MIN_SPACING + 100 + 2 * geo.CELL) / geo.CELL);
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const site = geo.siteInCell(cx + dx, cz + dz);
      if (!site || !site.ruin || site.id === marker.id || distance(site.x, site.z) >= MIN_SPACING + 100) continue;
      const q = priority(site.x, site.z);
      if (q < p || (q === p && site.id < marker.id)) return false;
    }
    return true;
  }

  function wildlife(seed, cx, cz, biome, life) {
    const slot = slotFor(seed, cx, cz);
    const empty = { animals: [], packs: [] };
    if (!slot || slot.kind !== 'wildlife') return empty;
    const plan = life.planWild(seed, cx, cz, biome);
    // Keep a herd together. Different species and wolf packs are independent
    // encounters, so only one of them may occupy this slot.
    const herds = [];
    for (const a of plan.animals) {
      let herd = herds.find(h => h[0].species === a.species && a.species === 'stag');
      if (!herd) { herd = []; herds.push(herd); }
      herd.push(a);
    }
    const choices = herds.map(animals => ({ animals, packs: [] }))
      .concat(plan.packs.map(pack => ({ animals: [], packs: [pack] })));
    return choices.length ? choices[Math.floor(slot.roll * choices.length)] : empty;
  }
  function encounters(seed, cx, cz, ctx, planner) {
    const slot = slotFor(seed, cx, cz);
    if (!slot || slot.kind !== 'encounter' || ctx.safe) return { groups: [] };
    const plan = planner.planChunk(seed, cx, cz, ctx);
    return { groups: plan.groups.length ? [plan.groups[Math.floor(slot.roll * plan.groups.length)]] : [] };
  }
  return { MIN_SPACING, WORLD_CHUNKS, CELL_CHUNKS, slotFor, slots, guardianAllowed, wildlife, encounters };
});
