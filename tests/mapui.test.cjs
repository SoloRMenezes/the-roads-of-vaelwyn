/*
 * Map UI helpers (src/mapui.js): minimap rotation, compass ring, custom
 * markers (add / rename / remove / sanitise), what the map may reveal, view
 * clamping and zoom-about-cursor, and label collision avoidance.
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../src/mapui.js');

let n = 0;
function check(name, fn) {
  try { fn(); n++; } catch (e) { console.error('FAIL: ' + name + '\n', e); process.exit(1); }
}
const near = (a, b, eps) => Math.abs(a - b) <= (eps === undefined ? 1e-9 : eps);

check('world forward always maps to screen up at the minimap', () => {
  for (const yaw of [0, 30, 90, 135, 180, 271, 359]) {
    const rad = yaw * Math.PI / 180;
    // forward in world is (-sin yaw, -cos yaw)
    const p = M.rotOffset(-Math.sin(rad), -Math.cos(rad), rad);
    assert.ok(near(p.u, 0, 1e-9), 'yaw ' + yaw + ' u=' + p.u);
    assert.ok(near(p.v, -1, 1e-9), 'yaw ' + yaw + ' v=' + p.v);
  }
});

check('rotation and its inverse agree', () => {
  for (const rad of [0, 0.4, 1.9, -2.6, Math.PI]) {
    const dx = 13.5, dz = -7.25;
    const r = M.rotOffset(dx, dz, rad);
    const back = M.unrotOffset(r.u, r.v, rad);
    assert.ok(near(back.dx, dx, 1e-9) && near(back.dz, dz, 1e-9));
    assert.ok(near(Math.hypot(r.u, r.v), Math.hypot(dx, dz), 1e-9));
  }
});

check('compass N sits bottom when facing north, right when facing west', () => {
  // facing north (yaw 0): north is ahead, on screen that is up
  let c = M.compassScreen('N', 0, 100);
  assert.ok(near(c.x, 0) && near(c.y, -100));
  // facing west (yaw 90): north lies to the right
  c = M.compassScreen('N', Math.PI / 2, 100);
  assert.ok(near(c.x, 100, 1e-9) && near(c.y, 0, 1e-9));
  // facing east (yaw 270): north lies to the left; east is ahead (up)
  c = M.compassScreen('E', 3 * Math.PI / 2, 100);
  assert.ok(near(c.x, 0, 1e-9) && near(c.y, -100, 1e-9));
  // compass points stay on the ring and opposite points stay opposite
  for (const rad of [0, 0.7, 2.2, 4.4]) {
    const n0 = M.compassScreen('N', rad, 50), s0 = M.compassScreen('S', rad, 50);
    assert.ok(near(Math.hypot(n0.x, n0.y), 50, 1e-9));
    assert.ok(near(n0.x, -s0.x, 1e-9) && near(n0.y, -s0.y, 1e-9));
  }
});

check('custom markers: add, rename, remove, limits and sanitising', () => {
  let list = [];
  let r = M.addMarker(list, 100, -200, '  Camp   by the ford ', 1000);
  assert.strictEqual(r.marker.id, 'm1');
  assert.strictEqual(r.marker.name, 'Camp by the ford');
  list = r.markers;
  r = M.addMarker(list, -50, 60, '', 1000);
  assert.strictEqual(r.marker.id, 'm2');
  assert.strictEqual(r.marker.name, 'Marker 2');
  list = r.markers;
  assert.strictEqual(M.addMarker(list, NaN, 0, 'x', 1000).marker, null);
  assert.strictEqual(M.addMarker(list, 0, 1001, 'x', 1000).reason, 'coords');
  list = M.renameMarker(list, 'm1', 'Watchtower hill');
  assert.strictEqual(M.findMarker(list, 'm1').name, 'Watchtower hill');
  // blank rename keeps the old name
  list = M.renameMarker(list, 'm1', '   ');
  assert.strictEqual(M.findMarker(list, 'm1').name, 'Watchtower hill');
  list = M.removeMarker(list, 'm1');
  assert.strictEqual(M.findMarker(list, 'm1'), null);
  assert.strictEqual(list.length, 1);
  // a new marker never reuses a living id
  assert.strictEqual(M.addMarker(list, 1, 2, 'x', 1000).marker.id, 'm3');

  // names are trimmed to the maximum and stripped of control characters
  const long = M.cleanName('a\u0007b  ' + 'x'.repeat(80), 'fb');
  assert.ok(long.length <= M.MAX_NAME && !/[\u0000-\u001f]/.test(long));

  // round trip through storage: malformed entries dropped, valid kept
  const saved = M.sanitizeMarkers([
    { id: 'm7', x: 10, z: 20, name: 'Gate' },
    { id: 'm7', x: 1, z: 2, name: 'dup' },
    { id: 'bad id!', x: 3, z: 4, name: 'Ok' },
    { id: 'm9', x: 'no', z: 4, name: 'bad' },
    null, 42
  ], 500);
  assert.deepStrictEqual(saved, [
    { id: 'm7', x: 10, z: 20, name: 'Gate' },
    { id: 'badid', x: 3, z: 4, name: 'Ok' }
  ]);
  assert.deepStrictEqual(M.sanitizeMarkers('nope', 500), []);

  // cap
  let many = [];
  for (let i = 0; i < M.MAX_MARKERS; i++) many = M.addMarker(many, i, i, 'p' + i, 1e9).markers;
  assert.strictEqual(many.length, M.MAX_MARKERS);
  const over = M.addMarker(many, 0, 0, 'over', 1e9);
  assert.strictEqual(over.marker, null);
  assert.strictEqual(over.reason, 'full');
  assert.strictEqual(over.markers.length, M.MAX_MARKERS);
});

check('nearest marker uses the caller distance (wrapped)', () => {
  const list = [{ id: 'm1', x: 0, z: 0, name: 'a' }, { id: 'm2', x: 900, z: 0, name: 'b' }];
  const dfn = (ax, az, bx, bz) => { let d = bx - ax; if (d > 500) d -= 1000; if (d < -500) d += 1000; return Math.abs(d); };
  assert.strictEqual(M.nearestMarker(list, 20, 0, 50, dfn).marker.id, 'm1');
  assert.strictEqual(M.nearestMarker(list, 200, 0, 50, dfn), null);
  assert.strictEqual(M.nearestMarker(list, 200, 0, 50), null);
  assert.strictEqual(M.nearestMarker(list, 880, 0, 50).dist, 20);
  assert.strictEqual(M.nearestMarker(list, 880, 0, 50, dfn).marker.id, 'm2');
});

check('map reveal: major cities always, everything else through knowledge', () => {
  assert.strictEqual(M.isMajor('city'), true);
  assert.strictEqual(M.isMajor('home'), true);
  assert.strictEqual(M.isMajor('town'), false);
  assert.strictEqual(M.isMajor('village'), false);
  assert.strictEqual(M.isMajor('hamlet'), false);
  assert.strictEqual(M.isMajor('ruins'), false);
  assert.strictEqual(M.isMajor('abandoned village'), false);
  assert.strictEqual(M.placeKnown({ kind: 'city' }, false), true);
  assert.strictEqual(M.placeKnown({ kind: 'home' }, false), true);
  for (const k of ['town', 'village', 'hamlet', 'ruins', 'abandoned town', 'abandoned village', 'dungeon', 'inn']) {
    assert.strictEqual(M.placeKnown({ kind: k }, false), false, k);
    assert.strictEqual(M.placeKnown({ kind: k }, true), true, k);
  }
  assert.strictEqual(M.placeKnown(null, true), false);
});

check('scale and centre clamp to the continent bounds', () => {
  const bounds = { minX: -40000, maxX: 40000, minZ: -30000, maxZ: 30000 };
  const W = 960, H = 640;
  const fit = Math.min(W / 80000, H / 60000);
  const lo = M.clampScale(0, bounds, W, H, 1.4);
  const hi = M.clampScale(99, bounds, W, H, 1.4);
  assert.ok(lo <= fit && lo > fit * 0.9, 'lo=' + lo + ' fit=' + fit);
  assert.ok(near(hi, 1.4));
  assert.ok(M.clampScale(0.05, bounds, W, H, 1.4) >= fit);
  // zoomed out past the continent: centred on the bounds
  const far = M.clampCenter(999999, -999999, lo, bounds, W, H, 0);
  assert.ok(near(far.x, 0, 1e-6) && near(far.z, 0, 1e-6));
  // zoomed in: the view never leaves the continent's neighbourhood
  const s = 0.2;                       // half-width 2400 m, half-height 1600 m
  const c1 = M.clampCenter(999999, 999999, s, bounds, W, H, 50);
  assert.ok(near(c1.x, 40000 + 50 - 2400, 1e-6));
  assert.ok(near(c1.z, 30000 + 50 - 1600, 1e-6));
  const c2 = M.clampCenter(100, -200, s, bounds, W, H, 50);
  assert.ok(near(c2.x, 100) && near(c2.z, -200));
});

check('zoom about a cursor keeps the world point under it fixed', () => {
  const W = 800, H = 600;
  const view = { x: 24, z: -12, scale: 0.04 };   // view.x/z relative frame = centre
  const ax = 600, ay = 150, ns = 0.1;
  const wx = view.x + (ax - W / 2) / view.scale, wz = view.z + (ay - H / 2) / view.scale;
  const z = M.zoomAt(view, ax, ay, W, H, ns);
  assert.strictEqual(z.scale, ns);
  assert.ok(near(z.x + (ax - W / 2) / ns, wx, 1e-9));
  assert.ok(near(z.z + (ay - H / 2) / ns, wz, 1e-9));
  // zoom about the centre leaves the centre unchanged
  const zc = M.zoomAt(view, W / 2, H / 2, W, H, 0.02);
  assert.ok(near(zc.x, view.x) && near(zc.z, view.z));
});

check('label layout: labels never overlap each other, icons or the frame', () => {
  const W = 900, H = 600;
  const items = [];
  // a dense cluster of 30 sites inside 40 px, the worst case at zoomed-out scales
  for (let i = 0; i < 30; i++) {
    items.push({
      id: 's' + i, text: 'Settlement ' + i, px: 450 + (i % 6) * 7, py: 300 + Math.floor(i / 6) * 7,
      w: 84, h: 15, priority: 10 + (i % 5), force: i === 0
    });
  }
  items.push({ id: 'player', text: 'You', px: 300, py: 500, w: 30, h: 15, priority: 99, force: true });
  const blocked = items.map((it) => ({ x: it.px - 7, y: it.py - 7, w: 14, h: 14 }));
  const placed = M.layoutLabels(items, W, H, blocked, 2);
  assert.ok(placed.length >= 1 && placed.length < items.length, 'placed ' + placed.length);
  // the forced labels are always present
  assert.ok(placed.find((l) => l.id === 's0'));
  assert.ok(placed.find((l) => l.id === 'player'));
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    assert.ok(a.x >= 2 && a.y >= 2 && a.x + a.w <= W - 2 && a.y + a.h <= H - 2, 'in frame ' + a.id);
    for (let j = i + 1; j < placed.length; j++) {
      assert.strictEqual(M.rectsOverlap(a, placed[j], 2), false, a.id + ' overlaps ' + placed[j].id);
    }
    // every unforced label is clear of every icon
    if (a.id !== 's0' && a.id !== 'player') {
      for (const b of blocked) {
        assert.strictEqual(M.rectsOverlap(a, b, 2), false, a.id + ' overlaps an icon');
      }
    }
  }
  // the forced label in the crowded cluster takes the least-crowded side
  const s0 = placed.find((l) => l.id === 's0');
  let s0Hits = 0;
  for (const b of blocked) if (M.rectsOverlap(s0, b, 2)) s0Hits++;
  assert.ok(s0Hits <= 8, 'forced label hits ' + s0Hits);
  // sparse map: every label fits
  const sparse = [
    { id: 'a', text: 'Alpha', px: 100, py: 100, w: 40, h: 14, priority: 1 },
    { id: 'b', text: 'Beta', px: 500, py: 300, w: 40, h: 14, priority: 1 },
    { id: 'c', text: 'Gamma', px: 850, py: 560, w: 46, h: 14, priority: 1 }
  ];
  const sp = M.layoutLabels(sparse, W, H, [], 2);
  assert.strictEqual(sp.length, 3);
  // a label near the right edge moves to the left side of its icon
  const edge = M.layoutLabels([{ id: 'e', text: 'Edge', px: 892, py: 200, w: 60, h: 14, priority: 1 }], W, H, [], 2);
  assert.strictEqual(edge.length, 1);
  assert.ok(edge[0].x + edge[0].w <= W - 2);
});

check('destination targets round-trip through storage', () => {
  assert.deepStrictEqual(M.serializeTarget({ kind: 'custom', id: 'm3' }), { kind: 'custom', id: 'm3' });
  assert.deepStrictEqual(M.sanitizeTarget({ kind: 'site', id: 'home-hollowmere', extra: 1 }), { kind: 'site', id: 'home-hollowmere' });
  assert.strictEqual(M.sanitizeTarget({ kind: 'other', id: 'm1' }), null);
  assert.strictEqual(M.sanitizeTarget({ kind: 'custom', id: '' }), null);
  assert.strictEqual(M.sanitizeTarget(null), null);
  assert.strictEqual(M.serializeTarget({ kind: 'nope', id: 'x' }), null);
});

check('mapui is engine-free and loaded before game.js', () => {
  const root = path.join(__dirname, '..');
  const src = fs.readFileSync(path.join(root, 'src', 'mapui.js'), 'utf8');
  assert.ok(!/\bpc\.|document\b|window\.(?!VaelwynMap)/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const files = /var files = \[([^\]]+)\]/.exec(html);
  assert.ok(files);
  const order = files[1].split(',').map((s) => s.trim().replace(/['"]/g, ''));
  assert.ok(order.indexOf('mapui') >= 0, 'mapui in module list');
  assert.ok(order.indexOf('mapui') < order.indexOf('game'), 'mapui loads before game');
});

console.log('mapui: ' + n + ' checks passed');
