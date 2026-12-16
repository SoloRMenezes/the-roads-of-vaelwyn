/*
 * Asset catalogue: every downloaded ArtStation pack has a stable id and an
 * explicit state; preview entries point at local lab GLBs, pending entries
 * never claim a loadable model. The tracked registry stays engine-free and
 * carries no raw filesystem paths. Local-only checks (catalog.json, manifest,
 * raw folders) run only when test-assets/ is present.
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const C = require('../src/asset-catalog.js');

let n = 0;
function check(name, fn) {
  try { fn(); n++; } catch (e) { console.error('FAIL: ' + name + '\n', e.message); process.exit(1); }
}

const catalogSrc = read('src/asset-catalog.js');
const packs = C.packs();
const staged = packs.filter((p) => p.id !== 'nJzW');

check('42 staged packs plus the link-only food pack are registered', () => {
  assert.strictEqual(staged.length, 42, '42 extracted packs in the registry');
  assert.strictEqual(C.pack('nJzW').entries[0].state, 'unavailable-source');
  const ids = packs.map((p) => p.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'pack ids are unique');
});

check('every pack carries source, unverified licence and at least one entry', () => {
  for (const p of packs) {
    assert.ok(p.id && p.title && p.category, 'pack fields for ' + p.id);
    assert.strictEqual(p.licence, 'unverified', p.id + ' licence must stay unverified until terms are checked');
    assert.ok(/^https:\/\/www\.artstation\.com\/marketplace\/p\//.test(p.source || ''), p.id + ' has its ArtStation source URL');
    assert.ok(Array.isArray(p.entries) && p.entries.length > 0, p.id + ' has entries');
    assert.strictEqual(typeof p.files, 'number', p.id + ' files count');
  }
});

check('entry ids are unique and use a valid state', () => {
  const all = C.entries();
  assert.strictEqual(new Set(all.map((e) => e.id)).size, all.length, 'entry ids unique');
  for (const e of all) {
    assert.ok(e.id.indexOf(e.packId + '/') === 0, e.id + ' is namespaced by pack');
    assert.ok(C.STATES[e.state], e.id + ' state ' + e.state + ' known');
    assert.ok(Array.isArray(e.slots), e.id + ' slots array');
    assert.ok(e.tier && (e.tier === 'prop' || e.tier === 'ref' || C.TIERS.some((t) => t.id === e.tier)), e.id + ' tier ' + e.tier);
    if (e.state === 'preview') assert.ok(e.labId, e.id + ' preview entry has a lab id');
    else assert.strictEqual(e.labId, null, e.id + ' non-preview entry must not point at a lab model');
    if (e.state === 'preview') assert.ok(C.FIT_STATES[e.fitState], e.id + ' has a known fit state (' + e.fitState + ')');
  }
});

check('try-on anchors are valid bones and only single-bone rigid pieces', () => {
  const BONES = ['Head', 'neck_01', 'spine_03', 'spine_02', 'spine_01', 'pelvis', 'Feet'];
  const rigid = C.entries().filter((e) => e.fitState === 'rigid-attach');
  assert.ok(rigid.length >= 10 && rigid.length <= 16, 'a small set of rigid try-on candidates (' + rigid.length + ')');
  for (const e of rigid) {
    assert.ok(e.fit && BONES.includes(e.fit.bone), e.id + ' anchor bone ' + (e.fit && e.fit.bone));
    assert.ok(e.state === 'preview', e.id + ' rigid try-on entries must be loadable previews');
  }
  for (const e of C.entries()) {
    if (e.fitState && e.fitState !== 'rigid-attach' && !C.previewEntries().includes(e)) continue;
  }
  // garments with skin weights pending must not advertise an anchor
  for (const id of ['drxqk/tunic-medieval', 'wj95g/armor-dw02', 'tunic/thin', 'basic-clothes/women-38']) {
    const e = C.entry(id);
    assert.ok(e && !e.fit && ['pending-skinning', 'pending-fit'].includes(e.fitState), id + ' stays pending');
  }
});

check('states split into preview, pending and unavailable without overlap', () => {
  const prev = C.previewEntries(), pend = C.pendingEntries();
  assert.strictEqual(prev.length + pend.length + C.byState('duplicate').length, C.entries().length);
  assert.ok(prev.length >= 42, 'at least the 42 converted previews are registered');
  assert.ok(pend.length >= 20, 'pending + unavailable entries are registered');
  for (const st of ['pending-rig', 'pending-poly', 'pending-materials', 'pending-textures', 'unavailable-tool', 'unavailable-source']) {
    assert.ok(C.byState(st).length > 0, 'at least one ' + st + ' entry');
  }
});

check('NPC outfit pools and wardrobe tiers only reference registered entries', () => {
  for (const [role, ids] of Object.entries(C.NPC_OUTFIT_POOLS)) {
    assert.ok(ids.length > 0, role + ' pool is not empty');
    for (const id of ids) assert.ok(C.entry(id), role + ' -> ' + id + ' exists');
  }
  const starters = C.TIERS.filter((t) => t.starter).map((t) => t.id).sort();
  assert.deepStrictEqual(starters, ['peasant', 'ranger'], 'only peasant and ranger start unlocked');
  // nothing in the catalogue is auto-unlocked or merged into the live wardrobe
  assert.strictEqual(C.byTier('royal').length + C.byTier('noble').length > 0, true, 'noble/royal candidates registered');
});

check('summary counts match the pack entries', () => {
  const s = C.summary();
  assert.strictEqual(s.packs, packs.length);
  assert.strictEqual(s.entries, C.entries().length);
  assert.strictEqual(s.notDownloaded, C.NOT_DOWNLOADED.length);
});

check('tracked registry is public-safe: no raw paths or engine globals', () => {
  for (const bad of ['test-assets/', 'New Assets to Check Out', 'file://', '.glb', 'raw/', '.extracted']) {
    assert.strictEqual(catalogSrc.indexOf(bad), -1, 'registry must not mention ' + bad);
  }
  assert.ok(!/\bpc\./.test(catalogSrc), 'no PlayCanvas reference');
  assert.ok(!/\bdocument\./.test(catalogSrc), 'no DOM reference');
});

// ---- local-only verification (skipped on a clean checkout without test-assets/)
const catPath = path.join(root, 'test-assets/catalog.json');
const manPath = path.join(root, 'test-assets/lab/manifest.json');
if (fs.existsSync(catPath)) {
  const cat = JSON.parse(read('test-assets/catalog.json'));
  const man = fs.existsSync(manPath) ? JSON.parse(read('test-assets/lab/manifest.json')) : { items: [] };

  check('local catalogue indexes 42 packs and every file found on disk', () => {
    assert.strictEqual(cat.packs.length, 42);
    const rawDirs = fs.readdirSync(path.join(root, 'test-assets/raw')).filter((d) => fs.statSync(path.join(root, 'test-assets/raw', d)).isDirectory()).sort();
    assert.deepStrictEqual(cat.packs.map((p) => p.id).sort(), rawDirs, 'every test-assets/raw folder is catalogued');
    let disk = 0;
    for (const p of cat.packs) {
      let count = 0;
      (function walk(d) {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          if (e.name === '.extracted' || e.name === '__MACOSX' || e.name.startsWith('._')) continue;
          if (e.isDirectory()) walk(path.join(d, e.name)); else count++;
        }
      })(path.join(root, p.rawDir));
      assert.strictEqual(p.files.length, count, p.id + ' indexes every extracted file (' + count + ')');
      assert.strictEqual(p.fileCount, count);
      disk += count;
    }
    assert.ok(disk >= 540, 'at least 540 files indexed (' + disk + ')');
    const entries = cat.packs.flatMap((p) => p.entries);
    for (const e of entries) {
      assert.ok(e.state in cat.states, e.id + ' has a documented state');
      if (e.state === 'preview') {
        assert.ok(e.mesh, e.id + ' preview entry records its source mesh');
        assert.ok(e.rig, e.id + ' preview entry records rig status');
      } else {
        assert.ok(e.note && e.note.length > 12, e.id + ' pending entry explains its state');
      }
    }
  });

  check('every preview entry points at an existing GLB and the manifest agrees', () => {
    const items = man.items || [];
    const previews = cat.packs.flatMap((p) => p.entries).filter((e) => e.state === 'preview');
    for (const e of previews) {
      const it = items.find((i) => i.id === e.labId);
      assert.ok(it, e.labId + ' is in test-assets/lab/manifest.json');
      assert.ok(fs.existsSync(path.join(root, 'test-assets/lab', it.glb)), it.glb + ' exists');
      for (const k of ['albedo', 'normal']) {
        if (it[k]) assert.ok(fs.existsSync(path.join(root, 'test-assets/lab', it[k])), it[k] + ' exists');
      }
      assert.ok(it.category && it.packId, it.id + ' has category + packId for Bench filters');
      assert.ok(it.unit > 0, it.id + ' has a display unit');
    }
    const real = items.filter((i) => i.kind !== 'texture' && i.glb && !/\.(png|jpe?g)$/i.test(i.glb));
    assert.strictEqual(real.length, previews.length, 'manifest candidates and catalogue previews match one-to-one');
    for (const it of real) assert.ok(previews.some((e) => e.labId === it.id), it.id + ' is registered in the catalogue');
  });

  check('converted GLBs record a positive tri count (optionally cross-checked with bench rows)', () => {
    // VAELWYN_LAB_ROWS may point at the Test Bench load-all probe output
    // ([{id, tris}, ...]) to verify the loaded mesh keeps the recorded count.
    const rowsPath = process.env.VAELWYN_LAB_ROWS;
    const rows = rowsPath && fs.existsSync(rowsPath) ? JSON.parse(fs.readFileSync(rowsPath, 'utf8')) : null;
    for (const it of (man.items || [])) {
      if (it.kind === 'texture') continue;
      assert.ok(it.tris > 0, it.id + ' records its tri count');
      if (rows) {
        const r = rows.find((x) => x.id === it.id);
        if (r && r.tris) assert.strictEqual(r.tris, it.tris, it.id + ' keeps original poly count');
      }
    }
  });
}

if (!process.exitCode) console.log('PASS: asset catalogue — ' + packs.length + ' packs, ' + C.entries().length + ' entries (' + C.previewEntries().length + ' preview, ' + C.pendingEntries().length + ' pending/unavailable)');
