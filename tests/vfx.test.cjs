/*
 * Spell VFX: the pooled sprite engine (src/vfx.js) and the per-spell visual
 * library (src/spellfx.js) must agree on the CC0 Brackeys sprites on disk, be
 * wired into the game in the right order, expose the VFX quality option, and
 * replace the old primitive cone/sphere/disc cast placeholders.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let n = 0;
function check(name, fn) {
  try { fn(); n++; } catch (e) { console.error('FAIL: ' + name + '\n', e); process.exit(1); }
}

const vfxSrc = read('src/vfx.js');
const fxSrc = read('src/spellfx.js');
const gameSrc = read('src/game.js');
const html = read('index.html');

const keysMatch = vfxSrc.match(/const TEX_KEYS = \[([\s\S]*?)\];/);
const TEX_KEYS = keysMatch
  ? Array.from(keysMatch[1].matchAll(/'([a-z0-9_]+)'/g)).map((m) => m[1])
  : [];

check('sprite key list is complete and unique', () => {
  assert.ok(TEX_KEYS.length >= 30, 'expected at least 30 sprite keys');
  assert.strictEqual(new Set(TEX_KEYS).size, TEX_KEYS.length, 'duplicate sprite key');
});

check('every shipped sprite is declared and every declared sprite has a PNG', () => {
  const dir = path.join(root, 'assets/vfx');
  if (!fs.existsSync(dir)) return; // extracted assets are git-ignored
  const pngs = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4));
  for (const k of TEX_KEYS) assert.ok(pngs.includes(k), 'missing sprite PNG: ' + k);
  for (const p of pngs) assert.ok(TEX_KEYS.includes(p), 'sprite PNG not in TEX_KEYS: ' + p);
});

check('spell FX only reference declared sprite keys', () => {
  const used = new Set(Array.from(fxSrc.matchAll(/'([a-z]+_\d{2}[a-z_0-9]*)'/g)).map((m) => m[1]));
  const ringBlock = fxSrc.match(/const RING_TEX = \{([\s\S]*?)\};/);
  if (ringBlock) {
    for (const m of ringBlock[1].matchAll(/'([a-z]+_\d{2}[a-z_0-9]*)'/g)) used.add(m[1]);
  }
  assert.ok(used.size > 20, 'expected the spell FX library to use many sprites');
  for (const k of used) assert.ok(TEX_KEYS.includes(k), 'spellfx.js uses undeclared sprite: ' + k);
});

check('engine-coupled VFX modules stay off the DOM', () => {
  for (const [name, src] of [['vfx.js', vfxSrc], ['spellfx.js', fxSrc]]) {
    assert.ok(!/\bdocument\s*\./.test(src), name + ' must not touch document');
    assert.ok(!/localStorage/.test(src), name + ' must not touch localStorage');
  }
  assert.ok(/root\.VaelwynVFX\s*=/.test(vfxSrc), 'vfx.js must export window.VaelwynVFX');
  assert.ok(/root\.VaelwynSpellFX\s*=/.test(fxSrc), 'spellfx.js must export window.VaelwynSpellFX');
});

check('scripts are registered before game.js', () => {
  const order = html.match(/var files = \[([\s\S]*?)\];/);
  assert.ok(order, 'script list not found in index.html');
  const list = Array.from(order[1].matchAll(/'([a-z]+)'/g)).map((m) => m[1]);
  const iVfx = list.indexOf('vfx'), iFx = list.indexOf('spellfx'), iGame = list.indexOf('game');
  assert.ok(iVfx >= 0 && iFx >= 0 && iGame >= 0, 'vfx, spellfx and game must be listed: ' + list.join(','));
  assert.ok(iVfx < iGame && iFx < iGame, 'vfx/spellfx must load before game');
});

check('VFX quality option is wired through settings, presets and i18n', () => {
  assert.ok(/DEFAULT_SETTINGS = \{[\s\S]*?vfx:\s*2/.test(gameSrc), 'default vfx quality missing');
  const presets = gameSrc.match(/QUALITY_PRESETS = \{([\s\S]*?)\n  \};/) || gameSrc.match(/QUALITY_PRESETS = \{([\s\S]*?)\};/);
  assert.ok(presets, 'QUALITY_PRESETS not found');
  const values = Array.from(presets[1].matchAll(/vfx:\s*(\d)/g)).map((m) => m[1]);
  assert.deepStrictEqual(values.sort(), ['0', '1', '2'], 'each quality preset needs a vfx level');
  assert.ok(/VFX\.setQuality\(settings\.vfx\)/.test(gameSrc), 'applySettings must pass vfx quality to VFX');
  assert.ok(/OPTION_ROWS[\s\S]*?id:\s*'vfx'/.test(gameSrc), 'options panel needs a vfx row');
  for (const k of ['options.vfx', 'options.vfx.0', 'options.vfx.1', 'options.vfx.2']) {
    assert.ok(read('src/i18n.js').includes("'" + k + "'"), 'missing i18n key ' + k);
  }
});

check('spell casting uses the FX library instead of primitive placeholders', () => {
  const start = gameSrc.indexOf('function castSpell(spell, free, chargedRelease)');
  const end = gameSrc.indexOf('// ------------------------------------------------------------------ character rig');
  assert.ok(start > 0 && end > start, 'casting block not found');
  const block = gameSrc.slice(start, end);
  for (const call of ['castFlash(', 'projectileStart(', 'projectileTrail(', 'impact(', 'cone(', 'beam(', 'field(', 'pulse(', 'tether(', 'self(', 'scatter(', 'reaction(']) {
    assert.ok(block.includes('SFXV.' + call), 'casting code must call SFXV.' + call);
  }
  assert.ok(gameSrc.includes('SFXV.blinkArrive('), 'Waystep transition must use blink FX');
  for (const geo of ['sphereGeo(', 'coneGeo(', 'discGeo(']) {
    assert.ok(!block.includes(geo), 'casting still builds placeholder geometry: ' + geo);
  }
  assert.ok(gameSrc.includes('SFXV.update(dt)') && gameSrc.includes('VFX.update(dt)'), 'tick must update VFX');
  assert.ok(/VFX\.init\(/.test(gameSrc) && /VFX\.load\(/.test(gameSrc) && /SFXV\.init\(/.test(gameSrc), 'boot must initialise VFX');
});

check('publish copies and validates the spell sprites', () => {
  const pub = read('tools/publish.cjs');
  assert.ok(pub.includes("assets/vfx"), 'publish must copy assets/vfx');
  assert.ok(/TEX_KEYS/.test(pub), 'publish must validate TEX_KEYS');
  assert.ok(fs.existsSync(path.join(root, 'tools/extract-vfx.py')), 'extract script missing');
});

check('spell gestures and hand energy are wired for first and third person', () => {
  const magic = require('../src/magic.js');
  const m = gameSrc.match(/const SPELL_GESTURES = \{([\s\S]*?)\n  \};/);
  assert.ok(m, 'SPELL_GESTURES table missing');
  const defined = new Set(Array.from(m[1].matchAll(/^    ([a-z_]+): \{/gm)).map((x) => x[1]));
  for (const [id, a] of Object.entries({ ...magic.SPELL_ANIMS, ...magic.LEARNED_ANIMS })) {
    assert.ok(defined.has(a.gesture), 'no pose for gesture ' + a.gesture + ' (' + id + ')');
    for (const key of ['prep', 'release']) {
      const g = m[1].match(new RegExp('^    ' + a.gesture + ': \\{[\\s\\S]*?' + key + ':\\s*\\{([^}]*)\\}', 'm'));
      assert.ok(g, a.gesture + ' missing ' + key);
      const vals = (g[1].match(/\[[^\]]+\]/g) || []).length;
      assert.ok(vals >= 3, a.gesture + ' ' + key + ' pose looks empty');
    }
  }
  const vmFn = gameSrc.slice(gameSrc.indexOf('function updateViewModel(dt)'), gameSrc.indexOf('function updateBodyPose(dt)'));
  const tpFn = gameSrc.slice(gameSrc.indexOf('function updatePlayerAnim('), gameSrc.indexOf('function updatePlayerAnim(') + 4200);
  assert.ok(vmFn.includes('applySpellGesture(vm.model, dt, true)'), 'FPS must layer the cast gesture on the viewmodel');
  assert.ok(tpFn.includes('applySpellGesture(model, dt, false)'), 'TPS must layer the cast gesture on the body');
  assert.ok(/if \(!fps\) \{[\s\S]*?spine_02[\s\S]*?spine_03/.test(gameSrc), 'gesture must keep lower-body locomotion (upper-body blend)');
  assert.ok(gameSrc.includes('updateCastOrbs(dt);') && /function updateCastOrbs\(dt\)/.test(gameSrc), 'hand energy orbs must update each frame');
  assert.ok(gameSrc.includes('castInfo: () => castInfo()'), 'castInfo probe hook missing');
  assert.ok(!/\bsaveState\(/.test(gameSrc), 'saveState is not defined; use persist()');
});

console.log('PASS: vfx — ' + n + ' checks (' + TEX_KEYS.length + ' sprites, pooling, quality, casting hooks, gestures)');
