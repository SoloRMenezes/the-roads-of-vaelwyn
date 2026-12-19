const assert = require('node:assert/strict');
const G = require('../src/geography.js').create({ seed: 14281 });
const S = require('../src/settlements.js');
const P = require('../src/physics.js');
const M = require('../src/wallmesh.js');

let city, town;
for (let z = -26; z <= 12 && (!city || !town); z++) {
  for (let x = -12; x <= 16; x++) {
    const site = G.siteInCell(x, z);
    if (site?.kind === 'city' && !city) city = site;
    if (site?.kind === 'town' && !town) town = site;
  }
}
assert.ok(city && town);
function objects(site) {
  const out = [];
  S.build(site, { height: () => 0, add: (id, kind, asset, x, z, rotation, scale, extra) => {
    const o = { id, kind, asset, x, z, rotation, scale, y: 0, ...extra };
    out.push(o);
    return o;
  } });
  return out;
}
assert.ok(S.WALLS.town.height <= 5 && S.WALLS.city.height >= 3 * S.WALLS.town.height);
const t = objects(town), c = objects(city);
const districts = new Set(c.filter(o => o.kind === 'building').map(o => o.district));
for (const district of ['lower', 'middle', 'higher', 'castle'])
  assert.ok(districts.has(district), 'city has a ' + district + ' district');
const wp = S.waypointPosition(city);
const stone = c.find(o => o.kind === 'waypoint');
if (stone) {
  assert.equal(stone.x, wp.x);
  assert.equal(stone.z, wp.z);
  const houses = P.collidersFor({ objects: c.filter(o => o.kind === 'building') });
  assert.ok(!houses.some(b => b.type === 'box' && P.collideCircleBox(wp.x, wp.z, 1, b)),
    'waypoint is clear of buildings');
}
const lanes = S.siteLanes(city);
for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
  const gx = city.x + dx * (city.radius * 0.94 + 5.2);
  const gz = city.z + dz * (city.radius * 0.94 + 5.2);
  assert.ok(lanes.some(l => Math.hypot(l.a[0] - gx, l.a[1] - gz) < 0.01 ||
    Math.hypot(l.b[0] - gx, l.b[1] - gz) < 0.01), 'main road reaches each gate');
}
assert.equal(t.filter(o => o.kind === 'fortTower').length, 0);
const towers = c.filter(o => o.kind === 'fortTower');
assert.ok(towers.length >= 8);
for (const tower of towers.filter(o => o.id.includes('-innerwall-'))) {
  assert.ok(Math.abs(Math.hypot(tower.x - city.x, tower.z - city.z) - city.radius * 0.3) < 20,
    'inner gate towers sit on the inner ring');
}
assert.equal(towers.filter(o => o.id.includes('-castle-tower-')).length, 4);
const gates = c.filter(o => o.id.includes('-bailey-gate-'));
assert.equal(gates.length, 4);
const cols = P.collidersFor({ objects: c });
for (const tower of towers) {
  const col = cols.find(o => o.id === tower.id);
  assert.equal(col.type, 'cylinder');
  assert.ok(col.radius >= tower.radius && col.top > tower.height);
  const mesh = M.build([tower], 0, 0).byClass.inner;
  assert.ok(mesh.verts > 200 && mesh.positions.every(Number.isFinite));
}
for (const gate of gates) {
  const own = cols.filter(o => o.id.startsWith(gate.id + ':'));
  assert.equal(own.length, 3);
  assert.ok(!own.some(o => o.base < 1 && P.collideCircleBox(gate.x, gate.z, 0.38, o)));
}
console.log('PASS: town scale, castle towers, masonry mesh and bailey gate clearance');
