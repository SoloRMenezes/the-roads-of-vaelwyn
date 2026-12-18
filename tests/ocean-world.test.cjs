'use strict';
const assert = require('node:assert/strict');
const W = require('../src/world.js').generate({ seed: 14281, radius: 0, auto: false });
const G = W.geo;
const names = new Set();
let wetChunks = 0, deep = 0;
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  let found = 0;
  for (let i = 1; i < 16 && found < 4; i++) for (let j = 1; j < 16 && found < 4; j++) {
    const x = sx * i * 6500, z = sz * j * 6500;
    if (G.landness(x, z).value > -0.15) continue;
    const r = W.regionAt(x, z);
    assert.equal(r.kind, 'ocean');
    assert.equal(W.regionAt(x + 10, z + 10).name, r.name);
    names.add(r.name);
    if (G.farHeight(x, z) < G.WATER_LEVEL - 60) deep++;
    if (found === 0) {
      const ch = W.chunkData(Math.floor(x / 64), Math.floor(z / 64));
      assert.ok(!ch.objects.some(o => o.kind === 'tree' || o.kind === 'bush'), 'no offshore vegetation');
      wetChunks++;
    }
    found++;
  }
  assert.ok(found > 0, 'each ocean quadrant contains open water');
}
assert.equal(names.size, 4);
const labels = W.oceanRegions();
assert.equal(labels.length, 4);
for (const label of labels) {
  assert.equal(W.regionAt(label.x, label.z).name, label.name);
  assert.equal(W.regionAt(label.x, label.z).kind, 'ocean');
}
assert.ok(deep > 0 && wetChunks === 4);
require('../src/renderer.js');
const water = globalThis.VaelwynRender.riverWaterGeometry;
const world = { chunkSize: 64, grid: 2, waterLevel: 0 };
assert.equal(water(world, { x0: 0, z0: 0, grid: { heights: [1, 1, 1, 1] } }).indices.length, 0);
assert.equal(water(world, { x0: 0, z0: 0, grid: { heights: [-1, -1, -1, -1] } }).indices.length, 6);
assert.ok(water(world, { x0: 0, z0: 0, grid: { heights: [1, -1, -1, 1] } }).indices.length > 0);
console.log('PASS four ocean regions, deep seabeds, offshore vegetation and clipped water');

// Far chunks use a smaller grid than near chunks. Clip against every sample.
const coarse = { chunkSize: 64, grid: 33, waterLevel: 0 };
const heights = Array.from({length: 81}, (_, i) => i % 9 < 4 ? -1 : 1);
const shore = water(coarse, { x0: 64, z0: 0, grid: { heights } });
assert.equal(shore.cells, 8);
assert.ok(shore.indices.length > 0);
for (let i = 0; i < shore.positions.length; i += 3) {
  assert.ok(shore.positions[i] <= 28 && shore.positions[i + 2] <= 64);
}
