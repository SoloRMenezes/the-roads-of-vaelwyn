const assert = require('node:assert/strict');
const W = require('../src/world.js').generate({ seed: 14281, radius: 1, auto: false });
const P = require('../src/physics.js');
// Include the home-valley transition and Caldalbrook, where a road used to
// grade through houses after their settlement shelf had been flattened.
let checked = 0;
for (let cz = -5; cz <= 5; cz++) for (let cx = -5; cx <= 5; cx++) {
  const site = W.geo.siteInCell(cx, cz);
  if (!site || !['hamlet', 'village', 'town'].includes(site.kind) || site.home) continue;
  for (const o of W.siteObjects(site)) {
    if (o.kind !== 'building' || o.abandoned) continue;
    const L = P.houseLayout(o), scale = P.HOUSE_SCALE * (o.scale || 1);
    const floor = o.y + L.floorTop * scale;
    const a = (o.rotation || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    for (const u of [-0.4, 0, 0.4]) for (const v of [-0.4, 0, 0.4]) {
      const dx = u * L.W * scale, dz = v * L.D * scale;
      const ground = W.height(o.x + dx * c + dz * s, o.z - dx * s + dz * c);
      assert.ok(ground <= floor + 0.025, o.id + ' terrain through floor: ' + (ground - floor).toFixed(2));
    }
    checked++;
  }
}
assert.ok(checked > 1000);
console.log('PASS: house floors clear terrain in ' + checked + ' buildings');
