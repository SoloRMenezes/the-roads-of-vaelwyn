/*
 * Vaelwyn intact fortification masonry — engine-free geometry builder.
 *
 * Turns the `kind: 'wall'` objects from src/settlements.js into chunk-local
 * triangle buffers the renderer uploads as one mesh per wall class per chunk.
 * No pc / DOM access here, so the geometry is covered by Node tests:
 *   - every straight wall piece is a box of exactly `length` x `thickness`
 *     (plus a 2 cm shingle at each end so neighbours never show a hairline),
 *     standing `height` above its foot with `merlon` crenellations on top;
 *   - its foot sinks `embed` below the foot so sloping terrain cannot open a
 *     slot beneath it;
 *   - gatehouses are two solid piers, an arched spandrel with a real curved
 *     intrados, and a keystone; nothing but the arch ring sits below
 *     `clearance` inside the clear opening, so the lane stays passable;
 *   - UVs are world-scale (TILE metres per texture repeat on every face), so
 *     texel density is identical on walls, piers, merlons and arches.
 *
 * Local frame of a piece: +x along the wall, +z across its thickness, +y up.
 * World placement follows PlayCanvas' Y euler: local (lx, lz) maps to
 * (lx cos r + lz sin r, -lx sin r + lz cos r), exactly the frame the physics
 * colliders use (yaw = -rotation).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynWallMesh = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const TILE = 2.4;                       // metres of wall per texture repeat (4 courses)
  const CLASSES = ['town', 'city', 'inner', 'divide'];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function newBatch() {
    return { positions: [], normals: [], uvs: [], colors: [], indices: [], verts: 0 };
  }

  function makeFrame(o, ox, oz) {
    const r = ((o.rotation || 0) * Math.PI) / 180;
    return {
      cs: Math.cos(r), sn: Math.sin(r),
      x: o.x - ox, z: o.z - oz, baseY: o.y || 0,
      // per-piece brightness (0.9..1.0) so neighbouring segments read as
      // separately quarried stone rather than one flat-shaded extrusion
      b: 0.9 + 0.1 * (((hashStr(o.id || 'wall') >>> 8) & 1023) / 1023)
    };
  }

  function pushVertex(B, fr, lx, h, lz, nx, ny, nz, u, v, brightness) {
    // height shading: darker where the wall meets the ground, full light above
    const hs = 0.72 + 0.28 * clamp(h / 1.8, 0, 1);
    const c = Math.round(255 * clamp(fr.b * hs * brightness, 0, 1));
    // rotate the local normal into the chunk frame (Y rotation preserves y)
    const wnx = nx * fr.cs + nz * fr.sn;
    const wnz = -nx * fr.sn + nz * fr.cs;
    B.positions.push(fr.x + lx * fr.cs + lz * fr.sn, fr.baseY + h, fr.z - lx * fr.sn + lz * fr.cs);
    B.normals.push(wnx, ny, wnz);
    B.uvs.push(u, v);
    B.colors.push(c, c, c, 255);
    return B.verts++;
  }

  // corners: 4 x [lx, h, lz] wound counter-clockwise seen from outside;
  // uv: 4 x [u, v]; n: local face normal [nx, ny, nz]
  function quad(B, fr, corners, uv, n) {
    const first = B.verts;
    for (let i = 0; i < 4; i++) {
      pushVertex(B, fr, corners[i][0], corners[i][1], corners[i][2], n[0], n[1], n[2], uv[i][0], uv[i][1], 1);
    }
    B.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  // A solid box in the piece frame: x in [cx-sx/2, cx+sx/2], z in [cz-sz/2, cz+sz/2],
  // h in [h0, h1] above the wall foot. UVs derive from local metres / TILE.
  function box(B, fr, cx, h0, h1, cz, sx, sz) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2;
    const z0 = cz - sz / 2, z1 = cz + sz / 2;
    const T = TILE;
    // +x
    quad(B, fr, [[x1, h0, z1], [x1, h0, z0], [x1, h1, z0], [x1, h1, z1]],
      [[z1 / T, h0 / T], [z0 / T, h0 / T], [z0 / T, h1 / T], [z1 / T, h1 / T]], [1, 0, 0]);
    // -x
    quad(B, fr, [[x0, h0, z0], [x0, h0, z1], [x0, h1, z1], [x0, h1, z0]],
      [[z0 / T, h0 / T], [z1 / T, h0 / T], [z1 / T, h1 / T], [z0 / T, h1 / T]], [-1, 0, 0]);
    // +z
    quad(B, fr, [[x0, h0, z1], [x1, h0, z1], [x1, h1, z1], [x0, h1, z1]],
      [[x0 / T, h0 / T], [x1 / T, h0 / T], [x1 / T, h1 / T], [x0 / T, h1 / T]], [0, 0, 1]);
    // -z
    quad(B, fr, [[x1, h0, z0], [x0, h0, z0], [x0, h1, z0], [x1, h1, z0]],
      [[x1 / T, h0 / T], [x0 / T, h0 / T], [x0 / T, h1 / T], [x1 / T, h1 / T]], [0, 0, -1]);
    // +y (top)
    quad(B, fr, [[x0, h1, z0], [x0, h1, z1], [x1, h1, z1], [x1, h1, z0]],
      [[x0 / T, z0 / T], [x0 / T, z1 / T], [x1 / T, z1 / T], [x1 / T, z0 / T]], [0, 1, 0]);
  }

  // A row of crenellations on top of a slab ending at hTop: alternating merlon
  // and gap, with the same rhythm on walls and gatehouses.
  function merlons(B, fr, L, hTop, mer, thickness, cellLen, offset = 0) {
    const n = Math.max(1, Math.round(L / cellLen));
    const cell = L / n;
    for (let i = 0; i < n; i++) {
      box(B, fr, -L / 2 + (i + 0.5) * cell, hTop, hTop + mer, offset, cell * 0.62, thickness);
    }
  }

  function wallPiece(B, fr, o) {
    const L = o.length || 5.4, T = o.thickness || 1.4, H = o.height || 7;
    const emb = o.embed === undefined ? 2 : o.embed;
    const mer = o.merlon || 0.8;
    // body: runs the full chord between the piece's end points (2 cm shingle
    // at each end so adjoining pieces never show a hairline crack)
    box(B, fr, 0, -emb, H, 0, L + 0.04, T);
    // splayed base course: wide footing, sunk into the ground
    box(B, fr, 0, -emb, 0.95, 0, L + 0.1, T + 0.36);
    // string course under the parapet walk
    box(B, fr, 0, H - 0.3, H + 0.08, 0, L + 0.06, T + 0.28);
    // battlements
    merlons(B, fr, L, H + 0.08, mer, T * 0.32, 1.35, -T * 0.32);
  }

  function gatePiece(B, fr, o) {
    const L = o.length || 10, T = o.thickness || 1.9, H = o.height || 8.1;
    const emb = o.embed === undefined ? 2.4 : o.embed;
    const mer = o.merlon || 0.9, clr = o.clearance || 4.8;
    const pier = o.pier || 1.45;
    const clearHalf = o.openHalf !== undefined ? o.openHalf : L / 2 - pier;
    const halfP = L / 2;
    const TILE_ = TILE;

    // solid piers, each with a plinth and an impost band at the spring line
    // (plinth and impost project outward only, never into the opening)
    for (const sgn of [-1, 1]) {
      const px = sgn * (halfP - pier / 2);
      box(B, fr, px, -emb, H, 0, pier + 0.04, T);
      box(B, fr, px + sgn * 0.04, -emb, 1.0, 0, pier + 0.08, T + 0.36);
      box(B, fr, px + sgn * 0.08, clr + 0.02, clr + 0.24, 0, pier + 0.16, T + 0.22);
    }

    // segmental arch: spring line just above the clearance, apex `rise` higher.
    // The spandrel hangs from the arch curve up to the gatehouse top; each
    // strip carries a front face, a back face and its share of the intrados.
    const K = 8;
    const spring = clr + 0.16;
    const rise = Math.min(1.1, clearHalf * 0.36);
    const zf = -T / 2, zb = T / 2;
    let arc = 0;
    for (let i = 0; i < K; i++) {
      const t0 = (Math.PI * i) / K, t1 = (Math.PI * (i + 1)) / K;
      const xa = -clearHalf * Math.cos(t0), xb = -clearHalf * Math.cos(t1);
      const ya = spring + rise * Math.sin(t0), yb = spring + rise * Math.sin(t1);
      const dx = xb - xa, dy = yb - ya, dl = Math.hypot(dx, dy) || 1;
      arc += dl;
      // front (-z)
      quad(B, fr, [[xb, yb, zf], [xa, ya, zf], [xa, H, zf], [xb, H, zf]],
        [[xb / TILE_, yb / TILE_], [xa / TILE_, ya / TILE_], [xa / TILE_, H / TILE_], [xb / TILE_, H / TILE_]], [0, 0, -1]);
      // back (+z)
      quad(B, fr, [[xa, ya, zb], [xb, yb, zb], [xb, H, zb], [xa, H, zb]],
        [[xa / TILE_, ya / TILE_], [xb / TILE_, yb / TILE_], [xb / TILE_, H / TILE_], [xa / TILE_, H / TILE_]], [0, 0, 1]);
      // intrados: underside of the arch, visible walking through the gate
      const nx = dy / dl, ny = -dx / dl;
      quad(B, fr, [[xa, ya, zb], [xa, ya, zf], [xb, yb, zf], [xb, yb, zb]],
        [[zb / TILE_, arc / TILE_], [zf / TILE_, arc / TILE_], [zf / TILE_, (arc + dl) / TILE_], [zb / TILE_, (arc + dl) / TILE_]],
        [nx, ny, 0]);
    }
    // keystone straddling the apex on both faces
    const apex = spring + rise;
    box(B, fr, 0, apex - 0.18, apex + 0.8, 0, 0.72, T + 0.24);
    // cornice and battlements
    box(B, fr, 0, H - 0.3, H + 0.12, 0, L + 0.04, T + 0.34);
    merlons(B, fr, L, H + 0.12, mer, T * 0.86, 1.5);
  }

  // Tapered round towers with a projecting crown and radial merlons.
  function towerPiece(B, fr, o) {
    const R = o.radius, H = o.height, emb = o.embed || 2, N = 16;
    function band(y0, y1, r0, r1) {
      for (let i = 0; i < N; i++) {
        const a = i * Math.PI * 2 / N, b = (i + 1) * Math.PI * 2 / N;
        const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
        const mid = (a + b) / 2, slope = (r0 - r1) / (y1 - y0);
        const n = Math.hypot(1, slope);
        quad(B, fr, [[r0 * ca, y0, r0 * sa], [r1 * ca, y1, r1 * sa],
          [r1 * cb, y1, r1 * sb], [r0 * cb, y0, r0 * sb]],
          [[a * R / TILE, y0 / TILE], [a * R / TILE, y1 / TILE],
            [b * R / TILE, y1 / TILE], [b * R / TILE, y0 / TILE]],
          [Math.cos(mid) / n, slope / n, Math.sin(mid) / n]);
      }
    }
    function deck(y, r) {
      for (let i = 0; i < N; i++) {
        const a = i * Math.PI * 2 / N, b = (i + 1) * Math.PI * 2 / N;
        const x0 = r * Math.cos(a), z0 = r * Math.sin(a);
        const x1 = r * Math.cos(b), z1 = r * Math.sin(b);
        quad(B, fr, [[0, y, 0], [x1, y, z1], [x0, y, z0], [0, y, 0]],
          [[0, 0], [x1 / TILE, z1 / TILE], [x0 / TILE, z0 / TILE], [0, 0]], [0, 1, 0]);
      }
    }
    band(-emb, 1.2, R + 0.4, R + 0.2);
    band(1.2, H - 0.8, R, R * 0.82);
    band(H - 0.8, H - 0.2, R * 0.82, R);
    band(H - 0.2, H, R, R);
    deck(H, R);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI * 2 / 12;
      const sub = { ...fr, x: fr.x + R * 0.84 * Math.cos(a), z: fr.z + R * 0.84 * Math.sin(a),
        cs: Math.cos(a + Math.PI / 2), sn: -Math.sin(a + Math.PI / 2) };
      box(B, sub, 0, H, H + 0.95, 0, R * 0.29, R * 0.25);
    }
  }

  // objects: the chunk's object list; (ox, oz) chunk origin (geometry is
  // emitted chunk-local so large world coordinates never lose precision).
  // Returns { byClass: { [cls]: {positions, normals, uvs, colors, indices, verts} }, batches, count }.
  function build(objects, ox, oz) {
    ox = ox || 0; oz = oz || 0;
    const acc = {};
    let count = 0;
    for (const o of objects) {
      if (!o || (o.kind !== 'wall' && o.kind !== 'fortTower')) continue;
      const cls = o.kind === 'fortTower' ? 'inner' : CLASSES.indexOf(o.wallClass) >= 0 ? o.wallClass : 'town';
      const B = acc[cls] || (acc[cls] = newBatch());
      const fr = makeFrame(o, ox, oz);
      if (o.kind === 'fortTower') towerPiece(B, fr, o);
      else if (o.gate) gatePiece(B, fr, o); else wallPiece(B, fr, o);
      count++;
    }
    const byClass = {};
    let batches = 0;
    for (const cls of Object.keys(acc)) {
      const B = acc[cls];
      if (!B.verts) continue;
      byClass[cls] = {
        positions: new Float32Array(B.positions),
        normals: new Float32Array(B.normals),
        uvs: new Float32Array(B.uvs),
        colors: new Uint8Array(B.colors),
        indices: new Uint32Array(B.indices),
        verts: B.verts
      };
      batches++;
    }
    return { byClass, batches, count };
  }

  // Detect a crossing of a wall crest. Points are relative to the wall's
  // centre in X/Z and use world-space Y. Gate openings are handled separately.
  function crossesCrest(wall, a, b) {
    if (wall.gate || !['town', 'city', 'inner'].includes(wall.wallClass)) return false;
    const r = (wall.rotation || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    const local = p => ({ x: p.x * c - p.z * s, z: p.x * s + p.z * c });
    const u = local(a), v = local(b);
    if (u.z * v.z > 0 || Math.abs(u.z - v.z) < 1e-6) return false;
    const t = u.z / (u.z - v.z);
    const x = u.x + (v.x - u.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const crest = (wall.y || 0) + wall.height;
    return Math.abs(x) <= wall.length / 2 + 0.1 && y >= crest - 1.5 && y <= crest + 45;
  }

  return { build, crossesCrest, TILE, CLASSES };
});
