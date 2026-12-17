'use strict';
const assert = require('node:assert/strict');
require('../src/renderer.js');
const waterGeometry = globalThis.VaelwynRender.riverWaterGeometry;

// A narrow channel crosses two chunks; clipping should make a continuous strip.
const fake = {
  chunkSize: 64, waterLevel: 0,
  riverAt(x, z) {
    const d = Math.abs(x - 31);
    return d >= 10 ? null : { core: Math.max(0, 1 - d / 10) };
  }
};
const left = waterGeometry(fake, { x0: 0, z0: 0 });
const right = waterGeometry(fake, { x0: 0, z0: 64 });
assert.ok(left.indices.length > 0 && right.indices.length > 0, 'water is generated for rivers in every chunk');
assert.ok(left.indices.length > 100 && right.indices.length > 100, 'the channel is a filled ribbon, not sparse water patches');
for (const g of [left, right]) {
  assert.ok(g.positions.every(Number.isFinite));
  assert.ok(g.uvs.every(Number.isFinite));
  for (let i = 1; i < g.positions.length; i += 3) assert.strictEqual(g.positions[i], 0, 'river surface stays at the waterline');
}
function edgeXs(g, z) {
  const out = new Set();
  for (let i = 0; i < g.positions.length; i += 3) {
    if (Math.abs(g.positions[i + 2] - z) < 1e-5) out.add(g.positions[i].toFixed(4));
  }
  return [...out].sort();
}
assert.deepStrictEqual(edgeXs(left, 64), edgeXs(right, 0), 'adjacent chunks share identical water edges');
const i0 = left.indices[0] * 3, i1 = left.indices[1] * 3, i2 = left.indices[2] * 3;
const ax = left.positions[i1] - left.positions[i0], az = left.positions[i1 + 2] - left.positions[i0 + 2];
const bx = left.positions[i2] - left.positions[i0], bz = left.positions[i2 + 2] - left.positions[i0 + 2];
assert.ok(az * bx - ax * bz > 0, 'water faces point upward');
console.log('PASS river water coverage, surface level, chunk seam and winding');