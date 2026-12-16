const assert = require('node:assert');
require('../src/renderer.js');
const { makeRibbon } = globalThis.VaelwynRender;
const { create } = require('../src/geography.js');

// --- chunk seams: a wavy road cut at x = 64 must meet exactly -------------
const road = (x) => 6 * Math.sin(x / 23) + 2.5 * Math.sin(x / 7.1);
const lift = (x, z) => 1.2 + 0.08 * x + 0.3 * Math.sin(z);
function chunkRibbon(x0, x1, withEdge) {
  const pts = [];
  for (let x = x0; x <= x1 + 1e-9; x += 2) pts.push([x, road(x), x]);
  const opts = withEdge ? { lead: [x0 - 2, road(x0 - 2)], trail: [x1 + 2, road(x1 + 2)] } : {};
  return makeRibbon(pts, 7, lift, 2.6, null, opts);
}
const A = chunkRibbon(0, 64, true), B = chunkRibbon(64, 128, true);
const nA = A.positions.length / 3, nB = B.positions.length / 3;
// last two vertices of A = first two vertices of B, in world space
for (let k = 0; k < 2; k++) {
  for (let c = 0; c < 3; c++) {
    assert.ok(Math.abs(A.positions[(nA - 2 + k) * 3 + c] - B.positions[k * 3 + c]) < 1e-6,
      `chunk seam vertex ${k}.${c} differs: ${A.positions[(nA - 2 + k) * 3 + c]} vs ${B.positions[k * 3 + c]}`);
  }
  // and the same V coordinate so the cobble pattern is continuous
  const vA = A.uvs[(nA - 2 + k) * 2 + 1], vB = B.uvs[k * 2 + 1];
  assert.ok(Math.abs(vA - vB) < 1e-6, `chunk seam v differs: ${vA} vs ${vB}`);
}
// without lead/trail the naive cut would disagree at a bend — make sure the
// option is what actually does the work
const Aplain = chunkRibbon(0, 64, false), Bplain = chunkRibbon(64, 128, false);
const pA = Aplain.positions, pB = Bplain.positions;
const dPlain = Math.hypot(pA[pA.length - 6] - pB[0], pA[pA.length - 5] - pB[1], pA[pA.length - 4] - pB[2]);
assert.ok(dPlain > 1e-4, 'test is meaningful: a plain cut would leave a step at the bend');

// --- strips are subdivided so they hug terrain ----------------------------
const long = makeRibbon([[0, 0], [100, 20]], 6, lift, 3, null);
const verts = long.positions.length / 3;
assert.ok(verts >= 100, 'a 102 m segment must be subdivided (got ' + verts + ' vertices)');
let maxSpan = 0;
for (let i = 2; i < verts; i += 2) {
  const d = Math.hypot(long.positions[i * 3] - long.positions[(i - 2) * 3], long.positions[i * 3 + 2] - long.positions[(i - 2) * 3 + 2]);
  if (d > maxSpan) maxSpan = d;
}
assert.ok(maxSpan <= 2.01, 'no straight piece longer than 2 m (got ' + maxSpan.toFixed(2) + ')');

// --- miter joint: shared vertices, no wedge gaps between pieces ----------
const bent = makeRibbon([[0, 0], [10, 0], [10, 10]], 6, () => 0, 2.6, null);
// 10 m + 10 m at 2 m steps = 10 pieces, 11 shared cross-sections -> 22 vertices.
// The old per-piece ribbon emitted 4 vertices per piece (40 vertices) and left
// wedge gaps at the bend; shared cross-sections prove the miter join.
assert.strictEqual(bent.positions.length / 3, 22, 'shared cross-sections at the joint, no duplicated seam pair');
assert.strictEqual(bent.indices.length, 60);
// the joint cross-section (sample 5) sits exactly at the corner (10, 0) +- 3 m
const jl = [bent.positions[10 * 3], bent.positions[10 * 3 + 1], bent.positions[10 * 3 + 2]];
const jr = [bent.positions[11 * 3], bent.positions[11 * 3 + 1], bent.positions[11 * 3 + 2]];
assert.ok(Math.abs(Math.hypot(jl[0] - 10, jl[2]) - 3) < 1e-4 && Math.abs(Math.hypot(jr[0] - 10, jr[2]) - 3) < 1e-4, 'joint cross-section keeps its half width');

// --- keep() splits into separate runs without bridging the gap ------------
const gapped = makeRibbon([[0, 0], [20, 0]], 6, () => 0, 2.6, (mx) => Math.abs(mx - 10) > 3);
// geometry exists, and no triangle spans the kept-out middle
const gp = gapped.positions;
let span = 0;
for (let i = 0; i < gapped.indices.length; i += 3) {
  const xa = gp[gapped.indices[i] * 3], xb = gp[gapped.indices[i + 1] * 3], xc = gp[gapped.indices[i + 2] * 3];
  span = Math.max(span, xa, xb, xc);
  assert.ok(Math.max(xa, xb, xc) - Math.min(xa, xb, xc) < 8, 'no piece jumps the gap');
}

// --- global roads: exact chunk clip, arc length, lead/trail ----------------
const G = create({ seed: 14281 });
let checked = 0, seamOK = 0;
outer:
for (let cx = 8; cx < 60; cx++) {
  for (let cz = 8; cz < 60; cz++) {
    const x0 = cx * 64, z0 = cz * 64;
    const lines = G.roadsForChunk(cx, cz);
    for (const r of lines) {
      checked++;
      for (const p of r.points) {
        assert.ok(p.length >= 3, 'global road points carry arc length');
        assert.ok(p[0] >= x0 - 1e-6 && p[0] <= x0 + 64 + 1e-6 && p[1] >= z0 - 1e-6 && p[1] <= z0 + 64 + 1e-6,
          `point clipped to chunk rect (${p[0]}, ${p[1]}) vs [${x0}, ${z0}]`);
      }
      for (let k = 1; k < r.points.length; k++) {
        assert.ok(r.points[k][2] >= r.points[k - 1][2] - 1e-6, 'arc length monotonic');
      }
      const first = r.points[0], last = r.points[r.points.length - 1];
      if (Math.abs(first[0] - x0) < 1e-4) { assert.ok(r.lead, 'west-border start has lead'); seamOK++; }
      if (Math.abs(first[1] - z0) < 1e-4) { assert.ok(r.lead, 'north-border start has lead'); seamOK++; }
      if (Math.abs(last[0] - (x0 + 64)) < 1e-4) { assert.ok(r.trail, 'east-border end has trail'); seamOK++; }
      if (Math.abs(last[1] - (z0 + 64)) < 1e-4) { assert.ok(r.trail, 'south-border end has trail'); seamOK++; }
    }
    if (checked >= 20) break outer;
  }
}
assert.ok(checked > 0, 'found continental global road lines to inspect');
assert.ok(seamOK > 0, 'checked at least one border-crossing line');

// the two chunk copies of one link agree in world space at their shared border
let pairs = 0, matched = 0;
for (let cx = 8; cx < 60 && matched < 3; cx++) {
  for (let cz = 8; cz < 60 && matched < 3; cz++) {
    const left = G.roadsForChunk(cx, cz), right = G.roadsForChunk(cx + 1, cz);
    for (const L of left) {
      const R = right.find((r) => r.id === L.id);
      if (!R) continue;
      const a = L.points[L.points.length - 1], b = R.points[0];
      if (Math.abs(a[0] - (cx + 1) * 64) > 1e-3 || Math.abs(b[0] - (cx + 1) * 64) > 1e-3) continue;
      if (Math.abs(a[1] - b[1]) > 1e-3) continue;
      pairs++;
      assert.ok(Math.abs(a[2] - b[2]) < 1e-3, 'arc length matches at the chunk border');
      const ra = makeRibbon(L.points, L.width, () => 0, 3, null, { lead: L.lead, trail: L.trail });
      const rb = makeRibbon(R.points, R.width, () => 0, 3, null, { lead: R.lead, trail: R.trail });
      if (!ra || !rb) continue;
      const na = ra.positions.length / 3;
      for (let c = 0; c < 3; c++) {
        assert.ok(Math.abs(ra.positions[(na - 2) * 3 + c] - rb.positions[c]) < 1e-4, 'global road seam vertex matches');
      }
      for (let c = 0; c < 2; c++) {
        // uv of A's last cross-section = uv of B's first cross-section
        assert.ok(Math.abs(ra.uvs[(na - 2 + c) * 2 + 1] - rb.uvs[c * 2 + 1]) < 1e-4, 'global road seam UV matches');
      }
      matched++;
    }
  }
}
assert.ok(matched > 0, 'matched at least one east-border seam between adjacent chunks (pairs=' + pairs + ')');

// --- streamed chunk lifetime + publish hygiene (review notes §B/§C)
{
  const fs = require('fs');
  const path = require('path');
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const renderer = read('src/renderer.js');
  const inst = renderer.slice(renderer.indexOf('function instancedEntity('), renderer.indexOf('function mergeEntity('));
  assert.ok(inst.includes("e.once('destroy'") && inst.includes('vb.destroy()'), 'instanced entity must release its instancing vertex buffer on destroy');
  const audio = read('src/audio.js');
  assert.ok(audio.includes("typeof document === 'undefined' || !document.hidden"), 'audio ambience must tolerate a missing document');
  const pub = read('tools/publish.cjs');
  assert.ok(pub.includes('im.bufferView === undefined') && !pub.includes('im.uri && !im.bufferView'), 'publish must not treat bufferView 0 as absent');
  assert.ok(pub.includes('(bv.byteOffset || 0) % 4'), 'publish must treat a missing byteOffset as aligned');
  const opt = read('tools/optimize-assets.py');
  assert.ok(/key = \(hashlib\.sha1\(data\)\.hexdigest\(\), bool\(normal\), bool\(has_alpha\)\)/.test(opt), 'texture cache key must include normal/alpha role');
  assert.ok(opt.includes('os.path.relpath(self.tex / name, path.parent)'), 'GLB texture URI must be relative to the GLB folder');
  assert.ok(opt.includes('ThreadPoolExecutor') && opt.includes('threading.Lock'), 'optimizer must encode textures in parallel safely');
}

console.log('PASS: roads — chunk seams match in position and UV, miter joins, terrain subdivision, exact global clip (' + checked + ' lines, ' + matched + ' seam pairs + stream/publish hygiene)');
