const assert = require('node:assert/strict');
const { create } = require('../src/geography.js');
const g = create({ seed: 14281 });
let peak = -Infinity, low = Infinity, snow = 0;
for (let x = -110000; x < 110000; x += 1460) {
  for (let z = -110000; z < 110000; z += 1460) {
    const h = g.farHeight(x, z);
    assert.ok(Number.isFinite(h));
    peak = Math.max(peak, h);
    low = Math.min(low, h);
    if (h > 350) snow++;
  }
}
assert.ok(peak > 500 && snow > 10, 'ranges reach snowy elevations');
assert.ok(low < g.WATER_LEVEL || low < 0, 'lowlands remain below peaks');
console.log('PASS mountain relief', Math.round(peak), 'm peak,', snow, 'snow samples');
