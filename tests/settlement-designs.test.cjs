const assert = require('node:assert/strict');
const S = require('../src/settlements');
const P = require('../src/physics');
const G = require('../src/geography').create({ seed: 14281 });
const sites = {};
for (let z = -22; z <= 8; z++) for (let x = -8; x <= 12; x++) {
  const s = G.siteInCell(x, z);
  if (s && !sites[s.kind]) sites[s.kind] = s;
}
for (const [kind, band, expected] of [['hamlet', [4, 7], {}], ['inn', [4, 7], {}],
  ['village', [100, 150], { village: 20 }], ['town', [300, 500], { town: 50 }],
  ['city', [1000, 1500], { higher: 100, middle: 50, lower: 20 }]]) {
  const objects = [];
  S.build(sites[kind], { height: () => 0, add: (id, kind, asset, x, z, rotation, scale, extra) => {
    const o = Object.assign({ id, kind, asset, x, z, rotation, scale }, extra); objects.push(o); return o;
  } });
  const homes = objects.filter(o => o.residential);
  assert.ok(homes.length >= band[0] && homes.length <= band[1], kind + ' count ' + homes.length);
  if (kind === 'hamlet' || kind === 'inn') assert.equal(objects.filter(o => o.inn).length, 1);
  for (const [district, count] of Object.entries(expected)) {
    const designs = new Set(homes.filter(o => o.district === district && Number.isInteger(o.houseStyle))
      .map(o => o.houseStyle + '/' + o.floorplan));
    assert.equal(designs.size, count, kind + ' ' + district + ' designs');
  }
  for (const o of homes) {
    const l = P.houseLayout(o);
    if (o.width >= 10 && o.depth >= 9) {
      for (const room of ['living', 'kitchen', 'bathroom', 'bedroom'])
        assert.ok(l.rooms.some(r => r.kind === room), o.id + ' missing ' + room);
      assert.equal(l.fixtures.length, 2);
      assert.ok(l.boxesForRooms.length > 0);
    } else {
      assert.equal(l.boxesForRooms.length, 0, o.id + ' keeps small homes open-plan');
      assert.ok(l.furniture.length > 0, o.id + ' has furniture');
    }
  }
  console.log('PASS:', kind, homes.length, 'homes');
}
