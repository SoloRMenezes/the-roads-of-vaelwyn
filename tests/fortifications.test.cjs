// Intact fortifications — geometry, colliders and real walker simulation.
// Covers the 20:25 feedback: inhabited towns/cities use intact procedural
// masonry (no damaged kk_wall_* models), walls are too tall to jump, gatehouses
// have a real arched opening, rotated prop colliders match the renderer's yaw,
// and the stone rings have continuous coverage at every approach angle, from
// both sides, across chunk boundaries and across the torus seam — while the
// gated lane mouths stay passable and flight can still cross above the walls.
const assert = require('node:assert');
const G = require('../src/geography.js').create({ seed: 14281 });
const S = require('../src/settlements.js');
const P = require('../src/physics.js');
const WM = require('../src/wallmesh.js');
const { ashlarPixels } = require('../src/textures.js');
const { CHUNK } = require('../src/world.js');

const PLAYER_R = 0.38;
const TILE = WM.TILE;
const DEG = Math.PI / 180;

function build(site) {
  const out = [];
  S.build(site, {
    height: () => 0,
    add: (id, kind, asset, x, z, rotation, scale, extra) => {
      const o = Object.assign({ id, kind, asset, x, z, rotation: rotation || 0, scale: scale || 1, y: 0 }, extra || {});
      out.push(o);
      return o;
    }
  });
  return out;
}

// flat, endless test world (optionally a torus so the seam wrap is exercised)
function flatWorld(objs, torus) {
  const w = {
    half: 1e7, waterLevel: -1000, spawn: { x: 0, y: 0, z: 0 }, objects: objs,
    height: () => 0, slope: () => 0, surface: () => 'organic'
  };
  if (torus) { w.wrap = G.wrap; w.wrapDelta = G.wrapDelta; }
  return w;
}

// local frame of a straight piece (renderer frame: local +x = (cos r, −sin r))
const toLocal = (piece, x, z) => {
  const r = piece.rotation * DEG, cs = Math.cos(r), sn = Math.sin(r);
  const dx = x - piece.x, dz = z - piece.z;
  return [dx * cs - dz * sn, dx * sn + dz * cs];
};

// --- find one town and one city on the seed's lattice ---------------------
let town = null, city = null;
for (let cz = -26; cz <= 12 && (!town || !city); cz++) {
  for (let cx = -12; cx <= 16; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s) continue;
    if (s.kind === 'town' && !town) town = s;
    if (s.kind === 'city' && !city) city = s;
  }
}
assert.ok(town && city, 'seed has a town and a city');

// =========================================================================
// 1. Intact masonry is what inhabited towns and cities emit
// =========================================================================
for (const site of [town, city]) {
  const o = build(site);
  assert.strictEqual(o.filter((x) => /^kk_wall/.test(x.asset)).length, 0, site.name + ': no damaged dungeon walls in an inhabited ' + site.kind);
  assert.ok(o.filter((x) => x.kind === 'wall').every((w) => w.wall === 'stone' && w.asset === (w.gate ? 'rov_gate' : 'rov_wall')), site.name + ': walls are intact stone');
  assert.strictEqual(o.filter((x) => x.kind === 'prop' && x.wall === 'stone').length, 0, site.name + ': no stone wall is emitted as an old prop');
}

// =========================================================================
// 2. Mesh geometry (src/wallmesh.js): footprint, height, UV density, arch
// =========================================================================
{
  const townObjs = build(town), cityObjs = build(city);
  for (const [site, objs] of [[town, townObjs], [city, cityObjs]]) {
    const walls = objs.filter((x) => x.kind === 'wall');
    const res = WM.build(walls, 0, 0);
    assert.strictEqual(res.count, walls.length, 'every wall object becomes mesh geometry');
    assert.strictEqual(res.batches, Object.keys(res.byClass).length, 'one batch per wall class');
    for (const cls of Object.keys(res.byClass)) {
      const g = res.byClass[cls];
      assert.strictEqual(g.positions.length, g.verts * 3);
      assert.strictEqual(g.normals.length, g.verts * 3);
      assert.strictEqual(g.uvs.length, g.verts * 2);
      assert.strictEqual(g.colors.length, g.verts * 4);
      assert.ok(g.indices.length % 6 === 0 && g.indices.length > 0, 'triangles in quads');
      for (const a of [g.positions, g.normals, g.uvs]) for (let i = 0; i < a.length; i++) assert.ok(Number.isFinite(a[i]), cls + ' geometry finite');
      for (let i = 0; i < g.normals.length; i += 3) {
        const len = Math.hypot(g.normals[i], g.normals[i + 1], g.normals[i + 2]);
        assert.ok(Math.abs(len - 1) < 0.01, cls + ' unit normals, got ' + len.toFixed(3));
      }
    }
    // per-piece bounds, UV density and gate arch opening
    for (const w of walls) {
      const single = WM.build([w], 0, 0);
      const g = single.byClass[w.wallClass];
      assert.ok(g, w.id + ' produced geometry');
      const emb = w.embed, mer = w.merlon, H = w.height, L = w.length, T = w.thickness;
      let maxLx = 0, maxLz = 0, minY = 1e9, maxY = -1e9, corridorMinY = 1e9;
      for (let i = 0; i < g.positions.length; i += 3) {
        const [lx, lz] = toLocal(w, g.positions[i], g.positions[i + 2]);
        const ly = g.positions[i + 1] - w.y;
        maxLx = Math.max(maxLx, Math.abs(lx)); maxLz = Math.max(maxLz, Math.abs(lz));
        minY = Math.min(minY, ly); maxY = Math.max(maxY, ly);
        if (w.gate && Math.abs(lx) <= w.openHalf - 0.05) corridorMinY = Math.min(corridorMinY, ly);
      }
      // gatehouse plinth and impost bands flare 0.16 m outward onto the end segments
      assert.ok(maxLx <= L / 2 + (w.gate ? 0.2 : 0.13), w.id + ' stays within its segment length (' + maxLx.toFixed(2) + ' vs ' + (L / 2).toFixed(2) + ')');
      assert.ok(maxLz <= T / 2 + 0.2, w.id + ' stays within its thickness (' + maxLz.toFixed(2) + ' vs ' + (T / 2).toFixed(2) + ')');
      assert.ok(Math.abs(minY + emb) < 0.01, w.id + ' foot is sunk ' + emb + ' m into the ground, got ' + minY.toFixed(2));
      const wantTop = H + (w.gate ? 0.12 : 0.08) + mer;
      assert.ok(Math.abs(maxY - wantTop) < 0.01, w.id + ' battlement top ' + maxY.toFixed(2) + ' vs ' + wantTop.toFixed(2));
      if (!w.gate) {
        // first quad is the +x face of the body: u spans thickness, v spans the wall above the foot
        const u = g.uvs, p = g.positions;
        assert.ok(Math.abs(Math.abs(u[2] - u[0]) - T / TILE) < 1e-4, w.id + ' side-face u is thickness/TILE (got ' + Math.abs(u[2] - u[0]).toFixed(3) + ')');
        assert.ok(Math.abs((u[5] - u[1]) - (H + emb) / TILE) < 1e-3, w.id + ' side-face v is height/TILE');
        // world-scale: every UV coordinate on the piece is within a small multiple of the piece size / TILE
        let uMax = 0;
        for (let i = 0; i < u.length; i++) uMax = Math.max(uMax, Math.abs(u[i]));
        assert.ok(uMax <= Math.max(L, H + emb, T) / TILE + 1.2, w.id + ' UVs stay world-scale (' + uMax.toFixed(2) + ')');
        // battlements exist: geometry above the parapet slab
        assert.ok(maxY > H + 0.3, w.id + ' has crenellations above the wall walk');
      } else {
        // the clear opening under the arch is unobstructed below the clearance
        assert.ok(corridorMinY >= w.clearance + 0.1, w.id + ' arch underside starts above clearance (' + corridorMinY.toFixed(2) + ' vs ' + w.clearance + ')');
        // the curved arch rises above the clearance at the centre
        let apex = -1e9;
        for (let i = 0; i < g.positions.length; i += 3) {
          const [lx] = toLocal(w, g.positions[i], g.positions[i + 2]);
          const ly = g.positions[i + 1] - w.y;
          if (Math.abs(lx) < 0.02 && ly < H - 0.4 && ly > w.clearance) apex = Math.max(apex, ly);
        }
        assert.ok(apex > w.clearance + 0.2, w.id + ' has a curved arch under the gatehouse (' + apex.toFixed(2) + ')');
        // solid piers stand below the clearance at both ends of the gatehouse
        for (const sgn of [-1, 1]) {
          const pcLx = sgn * (L / 2 - w.pier / 2);
          let below = 0;
          for (let i = 0; i < g.positions.length; i += 3) {
            const [lx] = toLocal(w, g.positions[i], g.positions[i + 2]);
            const ly = g.positions[i + 1] - w.y;
            if (Math.abs(lx - pcLx) <= w.pier / 2 + 0.05 && ly <= w.clearance) below++;
          }
          assert.ok(below >= 4, w.id + ' has a solid pier beside the opening (side ' + sgn + ', ' + below + ' verts)');
        }
      }
    }
  }
  // procedural ashlar texture: deterministic, opaque, mid-light, full of real variation
  const a = ashlarPixels(256), b = ashlarPixels(256);
  assert.strictEqual(a.length, 256 * 256 * 4);
  assert.ok(a.every((v, i) => v === b[i]), 'ashlar texture is deterministic');
  let minL = 255, maxL = 0, sum = 0, opaque = true;
  const hist = new Array(16).fill(0);
  for (let i = 0; i < a.length; i += 4) {
    const l = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2];
    minL = Math.min(minL, l); maxL = Math.max(maxL, l); sum += l;
    if (a[i + 3] !== 255) opaque = false;
    hist[Math.min(15, Math.floor(l / 16))]++;
  }
  assert.ok(opaque, 'ashlar opaque');
  assert.ok(minL < 105 && maxL > 195, 'ashlar has dark mortar and lit stone faces (range ' + minL.toFixed(0) + '..' + maxL.toFixed(0) + ')');
  const mean = sum / (a.length / 4);
  assert.ok(mean > 135 && mean < 205, 'ashlar stays mid-light for honest material tinting, mean ' + mean.toFixed(1));
  const usedBins = hist.filter((n) => n > 256 * 256 * 0.01).length;
  assert.ok(usedBins >= 5, 'ashlar has real tonal variation across blocks and joints (' + usedBins + ' significant bins)');
}

// =========================================================================
// 3. Colliders: rotated prop yaw audit + wall/gate collider shapes
// =========================================================================
{
  // the 45° wall probe from the feedback: a 45°-rotated box must be solid
  // along the renderer's tangent (1, −1) and empty on the old mirrored axis
  const cols45 = P.collidersFor({ objects: [{ id: 'probe45', kind: 'prop', asset: 'sw_fence', x: 0, z: 0, y: 0, rotation: 45, scale: 1 }] });
  assert.strictEqual(cols45.length, 1);
  assert.ok(Math.abs(cols45[0].yaw - (-Math.PI / 4)) < 1e-9, 'prop box yaw = −rotation');
  assert.ok(P.collideCircleBox(1.2, -1.2, 0.38, cols45[0]), '45° wall probe at (1.2, −1.2) hits');
  assert.ok(P.collideCircleBox(-1.2, 1.2, 0.38, cols45[0]), '45° wall probe at (−1.2, 1.2) hits');
  assert.ok(!P.collideCircleBox(1.2, 1.2, 0.38, cols45[0]), '45° wall probe at (1.2, 1.2) misses');
  assert.ok(!P.collideCircleBox(-1.2, -1.2, 0.38, cols45[0]), '45° wall probe at (−1.2, −1.2) misses');

  for (const site of [town, city, G.siteInCell(-6, -21)]) {
    const objs = build(site);
    const cols = P.collidersFor({ objects: objs });
    const byId = new Map(objs.map((o) => [o.id, o]));
    let boxes = 0, rotated = 0;
    for (const c of cols) {
      const base = byId.get(c.id) || byId.get(String(c.id).split(':')[0]);
      if (!base || base.kind !== 'prop' && base.kind !== 'ruin') continue;
      if (base.kind === 'prop' && !P.PROP_COLLIDERS[base.asset]) continue;
      if (c.type !== 'box') continue;
      boxes++;
      const r = (base.rotation || 0) * DEG;
      assert.ok(Math.abs(c.yaw + r) < 1e-9 || Math.abs(Math.abs(c.yaw + r) - 2 * Math.PI) < 1e-9, site.name + ': ' + c.id + ' yaw must be −rotation');
      if (Math.abs(Math.sin(r)) > 0.1) {
        rotated++;
        // a probe along the renderer's local +x sits on the box's long axis
        const hw = c.halfW - PLAYER_R - 0.02;
        assert.ok(hw > 0, 'long enough for an axis probe');
        const along = (sgn) => P.collideCircleBox(c.x + sgn * Math.cos(r) * hw, c.z - sgn * Math.sin(r) * hw, 0.05, c);
        assert.ok(along(1) && along(-1), site.name + ': ' + c.id + ' is solid along the renderer tangent');
        if (c.halfW - c.halfD > 0.6) {
          const side = P.collideCircleBox(c.x + Math.sin(r) * (c.halfD + 0.35), c.z + Math.cos(r) * (c.halfD + 0.35), 0.1, c);
          assert.ok(!side, site.name + ': ' + c.id + ' does not extend along the wrong (mirrored) axis');
        }
      }
    }
    assert.ok(boxes > 10 && rotated > 3, site.name + ': audited ' + boxes + ' prop boxes (' + rotated + ' rotated)');
  }

  // wall + gatehouse colliders
  for (const site of [town, city]) {
    const objs = build(site);
    const cols = P.collidersFor({ objects: objs });
    const walls = objs.filter((o) => o.kind === 'wall');
    const jumpApex = ControllerApex();
    for (const w of walls) {
      const r = w.rotation * DEG;
      const own = cols.filter((c) => c.id === w.id || String(c.id).startsWith(w.id + ':'));
      if (!w.gate) {
        assert.strictEqual(own.length, 1, w.id + ' one collider');
        const c = own[0];
        assert.ok(Math.abs(c.yaw + r) < 1e-9, w.id + ' collider yaw = −rotation');
        assert.strictEqual(c.x, w.x); assert.strictEqual(c.z, w.z);
        assert.ok(c.halfW >= w.length / 2 + 0.1, w.id + ' collider overlaps its neighbours\' shared end points');
        assert.ok(Math.abs(c.halfD - w.thickness / 2) < 1e-9, w.id + ' collider thickness matches the mesh');
        assert.ok(c.top - w.y >= w.height + w.merlon, w.id + ' collider covers the battlements');
        assert.ok(c.base <= w.y - w.embed + 1e-9, w.id + ' collider reaches its embedded foot');
        assert.ok(c.top - w.y > jumpApex + 0.55 + 1.5, w.id + ' is far too tall to jump (' + (c.top - w.y).toFixed(1) + ' m)');
      } else {
        assert.strictEqual(own.length, 3, w.id + ' gatehouse has two pier boxes and one arch box');
        const arch = own.find((c) => c.id.endsWith(':arch'));
        const piers = own.filter((c) => c.id.includes(':pier'));
        assert.ok(arch && piers.length === 2, w.id + ' gatehouse parts');
        assert.ok(arch.base - w.y >= w.clearance && arch.base - w.y <= w.clearance + 0.3, w.id + ' arch collider starts at the clearance');
        assert.ok(arch.top - w.y > jumpApex + 3, w.id + ' gatehouse top is tall');
        for (const p of piers) {
          const [lx, lz] = toLocal(w, p.x, p.z);
          assert.ok(Math.abs(Math.abs(lx) - (w.length / 2 - w.pier / 2)) < 1e-6 && Math.abs(lz) < 1e-6, w.id + ' pier sits at the gatehouse end');
          assert.ok(p.top - w.y >= w.height + w.merlon - 0.05, w.id + ' pier rises to the battlements');
          assert.ok(p.base <= w.y - w.embed + 1e-9, w.id + ' pier foot embedded');
          assert.ok(Math.abs(p.yaw + r) < 1e-9, w.id + ' pier yaw = −rotation');
          // the pier's inner face never crosses into the clear opening
          const inner = Math.abs(lx) - p.halfW;
          assert.ok(inner >= w.openHalf - 0.25, w.id + ' pier inner face is at the clear opening (' + inner.toFixed(2) + ' vs ' + w.openHalf.toFixed(2) + ')');
        }
        // walker at the gate centre is not blocked at ground level; a walker in the middle of a pier is
        const at = (lat) => {
          const tx = Math.cos(r), tz = -Math.sin(r);
          const px = w.x + tx * lat, pz = w.z + tz * lat;
          return own.some((c) => c.base < 1.0 && P.collideCircleBox(px, pz, PLAYER_R, c));
        };
        assert.ok(!at(0), w.id + ' centre of the opening is walkable');
        assert.ok(!at(w.openHalf - PLAYER_R - 0.15), w.id + ' opening is clear up to its stated width');
        assert.ok(!at(-(w.openHalf - PLAYER_R - 0.15)), w.id + ' opening is clear on both sides');
        const pierLat = w.length / 2 - w.pier / 2;
        assert.ok(at(pierLat) && at(-pierLat), w.id + ' piers are solid');
      }
    }
  }
}
function ControllerApex() { return 8.2 * 8.2 / (2 * 22); }   // Controller.jumpSpeed² / (2·gravity) = 1.53 m

// =========================================================================
// 4. Radial coverage of every stone ring: 720 rays at 0.5° around the
//    whole circle, from outside to inside (and so from both sides). A ray is
//    expected to pass only through a gatehouse's clear opening; every other
//    ray must hit stone — no gaps, no approach angle left open.
// =========================================================================
function ringData(site, objs, prefix) {
  const cols = P.collidersFor({ objects: objs });
  const ringCols = cols.filter((c) => c.type === 'box' && String(c.id).startsWith(site.id + prefix));
  const blockers = ringCols.filter((c) => c.base <= 0.6 && c.top > 1.2).map((c) => ({ x: c.x, z: c.z, yaw: c.yaw, halfW: c.halfW, halfD: c.halfD, cs: Math.cos(-c.yaw), sn: Math.sin(-c.yaw) }));
  const walls = objs.filter((o) => o.kind === 'wall' && !o.gate && o.id.startsWith(site.id + prefix));
  const gates = objs.filter((o) => o.kind === 'wall' && o.gate && o.id.startsWith(site.id + prefix));
  assert.ok(walls.length >= 30 && gates.length >= 1, prefix + ' ring present');
  const ringR = walls.reduce((s, w) => s + Math.hypot(w.x - site.x, w.z - site.z), 0) / walls.length;
  const spread = Math.max(...walls.map((w) => Math.abs(Math.hypot(w.x - site.x, w.z - site.z) - ringR)));
  assert.ok(spread < 0.6, prefix + ' ring lies on one circle (spread ' + spread.toFixed(2) + ' m)');
  return { blockers, walls, gates, ringR, cols, ringCols };
}
function hitBlocker(blockers, px, pz, r) {
  for (let i = 0; i < blockers.length; i++) {
    const b = blockers[i];
    const dx = px - b.x, dz = pz - b.z;
    if (dx * dx + dz * dz > 400) continue;
    const lx = dx * b.cs - dz * b.sn, lz = dx * b.sn + dz * b.cs;
    if (Math.abs(lx) >= b.halfW + r || Math.abs(lz) >= b.halfD + r) {
      // outside the slab of the box: check the rounded corners
      const cx = Math.max(-b.halfW, Math.min(b.halfW, lx)), cz = Math.max(-b.halfD, Math.min(b.halfD, lz));
      if (Math.hypot(lx - cx, lz - cz) >= r) continue;
    }
    return true;
  }
  return false;
}
function scanRing(site, ring, label) {
  const { blockers, gates, ringR } = ring;
  let clearOk = 0, clearBad = 0, blockedOk = 0, blockedBad = 0, zone = 0;
  const RAYS = 3600, STEP = (Math.PI * 2) / RAYS;
  for (let k = 0; k < RAYS; k++) {
    const th = k * STEP, ux = Math.cos(th), uz = Math.sin(th);
    // perpendicular distance from a gate's axis, only on the side that gate sits on
    const lat = gates.map((g) => {
      const ga = g.gateDir * Math.PI / 2;
      if (Math.cos(th - ga) <= 0) return Infinity;
      const gr = Math.hypot(g.x - site.x, g.z - site.z);
      return Math.abs(gr * Math.sin(th - ga));
    });
    const inZone = lat.some((l, i) => Math.abs(l - gates[i].openHalf) <= PLAYER_R + 0.35);
    const inClear = lat.some((l, i) => l <= gates[i].openHalf - PLAYER_R - 0.32);
    if (inZone) { zone++; continue; }
    let hit = false;
    for (let r = ringR + 8; r >= ringR - 8; r -= 0.12) {
      if (hitBlocker(blockers, site.x + ux * r, site.z + uz * r, PLAYER_R)) { hit = true; break; }
    }
    if (inClear) { if (!hit) clearOk++; else clearBad++; }
    else { if (hit) blockedOk++; else blockedBad++; }
  }
  assert.strictEqual(clearBad, 0, label + ': ' + clearBad + ' rays inside a gate opening were wrongly blocked');
  assert.strictEqual(blockedBad, 0, label + ': ' + blockedBad + ' rays found a gap in the stone ring');
  assert.ok(clearOk >= 12 && blockedOk >= 2500, label + ': sampled ' + clearOk + ' clear + ' + blockedOk + ' blocked rays (' + zone + ' on the pier edge)');
  return { clearOk, blockedOk, zone };
}

const townObjs = build(town), cityObjs = build(city);
const townRing = ringData(town, townObjs, '-townwall-');
const cityOuter = ringData(city, cityObjs, '-outerwall-');
const cityInner = ringData(city, cityObjs, '-innerwall-');
const scans = [
  scanRing(town, townRing, 'town outer ring'),
  scanRing(city, cityOuter, 'city outer ring'),
  scanRing(city, cityInner, 'city inner ring')
];

// add the rest of the settlement (houses, towers, props) too: a ray must
// never slip between wall pieces because a non-wall collider covers the hole
for (const [site, ring, prefix] of [[town, townRing, '-townwall-'], [city, cityOuter, '-outerwall-']]) {
  const full = P.collidersFor({ objects: build(site) });
  const blockers = full.filter((c) => c.type === 'box' && c.base <= 0.6 && c.top > 1.2)
    .map((c) => ({ x: c.x, z: c.z, yaw: c.yaw, halfW: c.halfW, halfD: c.halfD, cs: Math.cos(-c.yaw), sn: Math.sin(-c.yaw) }));
  const rays = 360;
  for (let k = 0; k < rays; k++) {
    const th = (k * Math.PI * 2) / rays;
    // skip only the immediate gate corridors; test the rest against the real full collider set
    const lat = ring.gates.map((g) => {
      const ga = g.gateDir * Math.PI / 2;
      if (Math.cos(th - ga) <= 0) return Infinity;
      return Math.abs(Math.hypot(g.x - site.x, g.z - site.z) * Math.sin(th - ga));
    });
    if (lat.some((l, i) => l <= ring.gates[i].openHalf + PLAYER_R + 0.5)) continue;
    let hit = false;
    for (let r = ring.ringR + 9; r >= ring.ringR - 9; r -= 0.15) {
      if (hitBlocker(blockers, site.x + Math.cos(th) * r, site.z + Math.sin(th) * r, PLAYER_R)) { hit = true; break; }
    }
    assert.ok(hit, prefix + ' full collider set: ray at ' + (th / DEG).toFixed(0) + '° reaches the settlement without hitting anything');
  }
}

// =========================================================================
// 5. Real walker simulation (Controller) at non-cardinal angles, from both
//    sides, walking and sprinting: stopped by the ring; through a gate: passes.
//    Jumping repeatedly never tops a wall; flying climbs over it.
// =========================================================================
function fortOnly(site, objs, prefix) {
  return objs.filter((o) => o.kind === 'wall' && o.id.startsWith(site.id + prefix) ||
    (o.kind === 'prop' && o.asset === 'sw_watchtower' && o.id.startsWith(site.id + prefix)));
}
function simulate(objs, start, wish, opts) {
  opts = opts || {};
  const torus = !!opts.torus;
  const c = new P.Controller(flatWorld(objs, torus), {});
  c.position.x = start.x; c.position.z = start.z; c.position.y = 0; c.grounded = true;
  const frames = Math.round((opts.seconds || 4) * 60);
  for (let i = 0; i < frames; i++) {
    const inp = { wish: { x: wish.x, z: wish.z }, sprint: !!opts.sprint };
    if (opts.fly) { inp.fly = true; inp.ascend = c.position.y < (opts.ascendTo || 12); }
    if (opts.jump && c.grounded) inp.jump = true;
    c.update(1 / 60, inp);
  }
  return c;
}
const relTo = (site, c, torus) => torus
  ? { dx: G.wrapDelta(site.x, c.position.x), dz: G.wrapDelta(site.z, c.position.z) }
  : { dx: c.position.x - site.x, dz: c.position.z - site.z };

for (const [site, ring, prefix, label] of [[town, townRing, '-townwall-', 'town'], [city, cityOuter, '-outerwall-', 'city outer'], [city, cityInner, '-innerwall-', 'city inner']]) {
  const objs = fortOnly(site, city === site ? cityObjs : townObjs, prefix);
  const R0 = ring.ringR, T = ring.walls[0].thickness;
  const gateAngles = ring.gates.map((g) => g.gateDir * Math.PI / 2);
  // non-cardinal angles well away from any gate
  const angles = [17, 37, 47, 63, 128, 217, 311, 339].map((d) => d * DEG)
    .filter((a) => gateAngles.every((ga) => Math.abs(Math.sin(a - ga)) * R0 > 9));
  let blockedRuns = 0;
  for (const a of angles) {
    const ux = Math.cos(a), uz = Math.sin(a);
    for (const sprint of [false, true]) {
      // from outside, walking in
      const t = sprint ? 3.0 : 4.2;
      const cOut = simulate(objs, { x: site.x + ux * (R0 + 5.5), z: site.z + uz * (R0 + 5.5) }, { x: -ux, z: -uz }, { sprint, seconds: t });
      const rOut = Math.hypot(cOut.position.x - site.x, cOut.position.z - site.z);
      assert.ok(rOut > R0 - T / 2 - 0.05, label + ' ' + (a / DEG).toFixed(0) + '° outside→in' + (sprint ? ' sprint' : '') + ' must not penetrate the wall, r=' + rOut.toFixed(2));
      assert.ok(rOut < R0 + 5.0, label + ' ' + (a / DEG).toFixed(0) + '° walker reaches the wall, r=' + rOut.toFixed(2));
      // from inside, walking out
      const cIn = simulate(objs, { x: site.x + ux * (R0 - 5.5), z: site.z + uz * (R0 - 5.5) }, { x: ux, z: uz }, { sprint, seconds: t });
      const rIn = Math.hypot(cIn.position.x - site.x, cIn.position.z - site.z);
      assert.ok(rIn < R0 + T / 2 + 0.05, label + ' ' + (a / DEG).toFixed(0) + '° inside→out' + (sprint ? ' sprint' : '') + ' must not penetrate the wall, r=' + rIn.toFixed(2));
      assert.ok(rIn > R0 - 5.0, label + ' ' + (a / DEG).toFixed(0) + '° walker reaches the wall from inside, r=' + rIn.toFixed(2));
      blockedRuns += 2;
    }
  }
  assert.ok(blockedRuns >= 24, label + ': non-cardinal approach runs');

  // through each gate: walking in, sprinting out, offset from the centre line
  let gateRuns = 0;
  for (const ga of gateAngles) {
    const ux = Math.cos(ga), uz = Math.sin(ga), tx = Math.cos(ga + Math.PI / 2), tz = Math.sin(ga + Math.PI / 2);
    const g = ring.gates.find((x) => x.gateDir * Math.PI / 2 === ga);
    const off = Math.min(1.6, g.openHalf - PLAYER_R - 0.8);
    const cIn = simulate(objs, { x: site.x + ux * (R0 + 8) + tx * off, z: site.z + uz * (R0 + 8) + tz * off }, { x: -ux, z: -uz }, { seconds: 4.2 });
    const rel1 = { x: cIn.position.x - site.x, z: cIn.position.z - site.z };
    assert.ok(rel1.x * ux + rel1.z * uz < R0 - 4, label + ' gate ' + g.gateDir + ': walker passes inside through the arch (radial ' + (rel1.x * ux + rel1.z * uz).toFixed(1) + ' vs ' + R0.toFixed(1) + ')');
    const cOut = simulate(objs, { x: site.x + ux * (R0 - 8) - tx * off, z: site.z + uz * (R0 - 8) - tz * off }, { x: ux, z: uz }, { sprint: true, seconds: 3.0 });
    const rel2 = { x: cOut.position.x - site.x, z: cOut.position.z - site.z };
    assert.ok(rel2.x * ux + rel2.z * uz > R0 + 3, label + ' gate ' + g.gateDir + ': sprint passes outside through the arch (radial ' + (rel2.x * ux + rel2.z * uz).toFixed(1) + ')');
    gateRuns += 2;
  }

  // jumping at a wall never gets a walker over it
  const a = angles[0], ux = Math.cos(a), uz = Math.sin(a);
  const jumpC = simulate(objs, { x: site.x + ux * (R0 + 4.5), z: site.z + uz * (R0 + 4.5) }, { x: -ux, z: -uz }, { jump: true, seconds: 5, sprint: true });
  assert.ok(Math.hypot(jumpC.position.x - site.x, jumpC.position.z - site.z) > R0 - T / 2 - 0.05, label + ': repeated sprint-jumping cannot cross the wall');
  assert.ok(jumpC.position.y < 2.2, label + ': jump apex stays under 2.2 m');

  // wind flight can still cross above the battlements
  const wallTop = ring.walls[0].height + ring.walls[0].merlon;
  const flyC = simulate(objs, { x: site.x + ux * (R0 + 7), z: site.z + uz * (R0 + 7) }, { x: -ux, z: -uz }, { fly: true, ascendTo: wallTop + 1.6, seconds: 10 });
  const fr = Math.hypot(flyC.position.x - site.x, flyC.position.z - site.z);
  assert.ok(fr < R0 - 1, label + ': flight passes over the wall once above it, r=' + fr.toFixed(1) + ' y=' + flyC.position.y.toFixed(1));
  assert.ok(flyC.position.y > wallTop, label + ': flight was above the wall top (' + flyC.position.y.toFixed(1) + ' > ' + wallTop.toFixed(1) + ')');
  // low flight (no ascend, below the crest) is stopped by the wall itself
  const low = new P.Controller(flatWorld(objs), {});
  low.position.x = site.x + ux * (R0 + 5.5); low.position.z = site.z + uz * (R0 + 5.5); low.position.y = 3.0;
  for (let i = 0; i < 180; i++) low.update(1 / 60, { fly: true, wish: { x: -ux, z: -uz } });
  assert.ok(Math.hypot(low.position.x - site.x, low.position.z - site.z) > R0 - T / 2 - 0.05, label + ': low flight is stopped by the masonry, not by an invisible wall');
  gateRuns += 0;
  void gateRuns; void relTo;
}
assert.ok(Math.abs(ControllerApex() - 1.528) < 0.01, 'Controller jump apex 1.53 m');

// =========================================================================
// 6. Chunk boundaries: adjacent wall segments in different chunks overlap
//    their colliders at the shared end point, and a walker aiming at that
//    exact point with both chunks loaded is blocked from both sides.
// =========================================================================
{
  const chunkOf = (o) => Math.floor(G.wrap(o.x) / CHUNK) + ',' + Math.floor(G.wrap(o.z) / CHUNK);
  const walls = townRing.walls;
  const ends = walls.map((w) => {
    const r = w.rotation * DEG, hx = Math.cos(r) * w.length / 2, hz = -Math.sin(r) * w.length / 2;
    return [[w.x - hx, w.z - hz], [w.x + hx, w.z + hz]];
  });
  const seams = [];
  for (let i = 0; i < walls.length; i++) {
    for (let j = i + 1; j < walls.length; j++) {
      if (chunkOf(walls[i]) === chunkOf(walls[j])) continue;
      for (const e of ends[i]) for (const f of ends[j]) {
        if (Math.hypot(e[0] - f[0], e[1] - f[1]) < 0.08) seams.push({ a: walls[i], b: walls[j], x: (e[0] + f[0]) / 2, z: (e[1] + f[1]) / 2, ka: chunkOf(walls[i]), kb: chunkOf(walls[j]) });
      }
    }
  }
  assert.ok(seams.length >= 2, 'town ring crosses chunk boundaries (' + seams.length + ' seams)');
  for (const s of seams.slice(0, 4)) {
    // both chunks' fortification objects loaded (normal play at a chunk border)
    const both = townRing.walls.concat(townRing.gates, townObjs.filter((o) => o.kind === 'prop' && o.asset === 'sw_watchtower' && o.id.includes('-townwall-')))
      .filter((o) => chunkOf(o) === s.ka || chunkOf(o) === s.kb);
    const cols = P.collidersFor({ objects: both }).filter((c) => c.type === 'box');
    assert.ok(cols.some((c) => P.collideCircleBox(s.x, s.z, 0.2, c)), 'shared end point across the chunk border is covered by stone');
    // walker aiming exactly at the chunk-border joint from outside and inside
    for (const sgn of [1, -1]) {
      const ux = (s.x - town.x) / Math.hypot(s.x - town.x, s.z - town.z), uz = (s.z - town.z) / Math.hypot(s.x - town.x, s.z - town.z);
      const R0 = Math.hypot(s.x - town.x, s.z - town.z);
      const start = { x: s.x + sgn * ux * 4.5, z: s.z + sgn * uz * 4.5 };
      const c = simulate(both, start, { x: -sgn * ux, z: -sgn * uz }, { sprint: true, seconds: 2.2 });
      const rr = Math.hypot(c.position.x - town.x, c.position.z - town.z);
      if (sgn > 0) assert.ok(rr > R0 - townRing.walls[0].thickness / 2 - 0.05, 'chunk seam approach from outside is blocked');
      else assert.ok(rr < R0 + townRing.walls[0].thickness / 2 + 0.05, 'chunk seam approach from inside is blocked');
    }
  }
  void seams;
}

// =========================================================================
// 7. Torus seam: shift a real town so its ring straddles x = ±HALF, wrap the
//    masonry into the world, and walk across the seam — through a gate
//    (passes) and into the wall at an angle (blocked from both sides).
// =========================================================================
{
  const seamSite = Object.assign({}, town, { x: G.HALF });
  const seamObjs = fortOnly(seamSite, build(seamSite), '-townwall-');
  for (const o of seamObjs) o.x = G.wrap(o.x);
  // the ring's gate at dir 0 sits exactly on the seam line
  const g0 = seamObjs.find((o) => o.kind === 'wall' && o.gate && o.gateDir === 0);
  assert.ok(g0, 'seam town has its +x gate');
  const gx = G.wrapDelta(seamSite.x, g0.x);       // signed delta from the (wrapped) centre to the gate
  const R0 = Math.abs(gx);
  const sign = Math.sign(gx);
  // walk through the gate across the seam: start outside (beyond the gate), end inside
  const sgx = G.wrap(seamSite.x), sgz = seamSite.z;
  const startX = G.wrap(sgx + sign * (R0 + 8));
  const cGate = simulate(seamObjs, { x: startX, z: sgz }, { x: -sign, z: 0 }, { torus: true, seconds: 4.2 });
  const rg = relTo(seamSite, cGate, true);
  assert.ok(rg.dx * sign > 0 && rg.dx * sign < R0 - 4, 'torus seam: walking through the gate on the seam passes inside (radial ' + (rg.dx * sign).toFixed(1) + ' vs ' + R0.toFixed(1) + ')');
  // blocked at a non-cardinal angle from the outside, crossing near the seam
  const a = 37 * DEG, ux = Math.cos(a), uz = Math.sin(a);
  const s2 = { x: G.wrap(sgx + ux * (R0 + 6)), z: G.wrap(sgz + uz * (R0 + 6)) };
  const cOut = simulate(seamObjs, s2, { x: -ux, z: -uz }, { torus: true, seconds: 4.2, sprint: true });
  const r1 = relTo(seamSite, cOut, true);
  const rr1 = Math.hypot(r1.dx, r1.dz);
  assert.ok(rr1 > R0 - 0.75 - 0.05, 'torus seam: outside approach at 37° is blocked, r=' + rr1.toFixed(2));
  assert.ok(rr1 < R0 + 5.5, 'torus seam: walker reaches the wall, r=' + rr1.toFixed(2));
  // blocked from the inside as well
  const s3 = { x: G.wrap(sgx + ux * (R0 - 6)), z: G.wrap(sgz + uz * (R0 - 6)) };
  const cIn = simulate(seamObjs, s3, { x: ux, z: uz }, { torus: true, seconds: 4.2, sprint: true });
  const r2 = relTo(seamSite, cIn, true);
  const rr2 = Math.hypot(r2.dx, r2.dz);
  assert.ok(rr2 < R0 + 0.75 + 0.05, 'torus seam: inside approach at 37° is blocked, r=' + rr2.toFixed(2));
  assert.ok(rr2 > R0 - 5.5, 'torus seam: walker reaches the wall from inside, r=' + rr2.toFixed(2));
}

console.log('PASS: fortifications — intact masonry mesh/UVs, arch clearance, collider yaw audit, 720-ray ring coverage (' +
  scans.map((s) => s.clearOk + '+' + s.blockedOk).join(', ') + '), non-cardinal walks/sprints both sides, gates, jump vs flight, chunk + torus seams');
