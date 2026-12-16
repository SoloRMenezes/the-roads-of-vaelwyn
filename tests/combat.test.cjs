/*
 * Physical combat feedback: weapon archetypes, swing trails and hit effects,
 * enemy projectile trails (no primitive shot meshes), trauma-based camera shake
 * with an accessibility slider, hit-stop bounds, first-person viewmodel and the
 * key/help wiring.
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

const gameSrc = read('src/game.js');
const fxSrc = read('src/spellfx.js');
const vfxSrc = read('src/vfx.js');
const progSrc = read('src/progression.js');
const i18n = read('src/i18n.js');
const html = read('index.html');
const readme = read('README.md');
const handover = read('HANDOVER.md');

const animPath = path.join(root, 'assets/anim/anim.json');
const clips = fs.existsSync(animPath) ? Object.keys(JSON.parse(fs.readFileSync(animPath, 'utf8')).clips) : ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Sword_Attack', 'Spell_Simple_Shoot', 'Punch_Jab', 'Idle_Torch_Loop'];

const catsBlock = progSrc.match(/const WEAPON_CATS = \[([\s\S]*?)\];/);
const CATS = catsBlock ? Array.from(catsBlock[1].matchAll(/id:\s*'([a-z]+)'/g)).map((m) => m[1]) : [];
const combatBlock = gameSrc.match(/const WEAPON_COMBAT = \{([\s\S]*?)\n  \};/);
const PROFILES = {};
if (combatBlock) {
  const re = /(\w+):\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(combatBlock[1]))) {
    const p = {};
    for (const kv of m[2].split(',')) {
      const mm = kv.match(/(\w+):\s*('[^']*'|true|false|-?[\d.]+)/);
      if (mm) p[mm[1]] = mm[2] === 'true' ? true : mm[2] === 'false' ? false : /^'/.test(mm[2]) ? mm[2].slice(1, -1) : Number(mm[2]);
    }
    PROFILES[m[1]] = p;
  }
}

check('weapon categories are discovered from progression.js', () => {
  assert.ok(CATS.length >= 8, 'expected weapon categories in WEAPON_CATS');
  for (const c of ['swords', 'axes', 'hammers', 'polearms', 'bows', 'staves', 'daggers', 'shields', 'fists']) {
    assert.ok(CATS.includes(c), 'WEAPON_CATS missing ' + c);
  }
});

check('every weapon category has a sane physical combat profile', () => {
  assert.ok(combatBlock, 'WEAPON_COMBAT not found in src/game.js');
  const motions = ['slash', 'thrust', 'smash', 'fist', 'ranged'];
  for (const c of CATS) {
    const p = PROFILES[c];
    assert.ok(p, 'missing combat profile for ' + c);
    assert.ok(p.dmg > 0, c + ' needs positive damage');
    assert.ok(p.reach > 0 && p.reach <= 45, c + ' reach out of range');
    assert.ok(p.arc >= 0 && p.arc <= 180, c + ' arc out of range');
    assert.ok(p.cd >= p.hitAt && p.dur >= p.hitAt, c + ' hit timing exceeds swing duration');
    assert.ok(motions.includes(p.motion), c + ' has unknown motion ' + p.motion);
    assert.ok(clips.includes(p.clip), c + ' uses missing animation clip ' + p.clip);
    assert.ok(p.rate > 0 && p.rate <= 2.5, c + ' swing rate out of range');
  }
  assert.strictEqual(PROFILES.bows.ranged, true, 'bows should fire a ranged shot');
  assert.ok(PROFILES.polearms.reach > PROFILES.daggers.reach, 'polearms reach farther than daggers');
  assert.ok(PROFILES.hammers.dmg > PROFILES.fists.dmg, 'hammers hit harder than fists');
  assert.ok(PROFILES.fists.hitAt <= 0.15, 'bare-hand punch lands quickly');
});

check('physical combat effects exist in spellfx.js and use declared sprites', () => {
  for (const fn of ['weaponSwing', 'weaponHit', 'envHit', 'strikeLine', 'enemyShotTrail', 'enemyShotImpact']) {
    assert.ok(new RegExp('FX\\.' + fn + '\\s*=\\s*function').test(fxSrc), 'spellfx.js missing FX.' + fn);
  }
  const keysMatch = vfxSrc.match(/const TEX_KEYS = \[([\s\S]*?)\];/);
  const TEX = keysMatch ? Array.from(keysMatch[1].matchAll(/'([a-z0-9_]+)'/g)).map((m) => m[1]) : [];
  const combatFx = fxSrc.slice(fxSrc.indexOf('// ------------------------------------------------------------ physical combat'));
  assert.ok(combatFx.length > 2000, 'physical combat FX block not found');
  const used = new Set(Array.from(combatFx.matchAll(/'([a-z]+_\d{2}[a-z_0-9]*)'/g)).map((m) => m[1]));
  assert.ok(used.size >= 8, 'expected combat FX to reuse the sprite library');
  for (const k of used) assert.ok(TEX.includes(k), 'combat FX uses undeclared sprite: ' + k);
});

check('enemy projectiles use FX trails, not primitive meshes', () => {
  const a = gameSrc.indexOf('function fireEnemyShot');
  const b = gameSrc.indexOf('function damagePlayer', a);
  assert.ok(a > 0 && b > a, 'enemy shot block not found');
  const block = gameSrc.slice(a, b);
  assert.ok(/SFXV\.enemyShotTrail/.test(block), 'enemy shots must emit a trail');
  assert.ok(/SFXV\.enemyShotImpact/.test(block), 'enemy shots need an impact effect');
  assert.ok(!/sphereGeo|coneGeo|shotMaterial|SHOT_MATS/.test(block), 'primitive enemy shot geometry must be gone');
});

check('weapon strike is wired to input, resolves hits with mods and knockback', () => {
  assert.ok(/function attackWeapon\(/.test(gameSrc), 'attackWeapon missing');
  assert.ok(/e\.button === 2[\s\S]{0,220}attackWeapon\(\)/.test(gameSrc), 'right mouse must trigger a weapon strike');
  assert.ok(/KeyF[\s\S]{0,80}attackWeapon\(\)/.test(gameSrc), 'F must trigger a weapon strike');
  const a = gameSrc.indexOf('function resolveMeleeHit');
  const b = gameSrc.indexOf('function resolveBowShot', a);
  const block = gameSrc.slice(a, b);
  assert.ok(/cfg\.reach/.test(block) && /cosHalf/.test(block), 'melee hit test must use reach and facing arc');
  assert.ok(/hurtEnemy\(en, dmg/.test(block), 'melee hit must damage enemies');
  assert.ok(/mods\.knockback/.test(gameSrc.slice(gameSrc.indexOf('function hurtEnemy'), gameSrc.indexOf('function killEnemy'))), 'knockback must scale with the Strength knockback node');
  assert.ok(/SFXV\.weaponHit/.test(block) && /SFXV\.envHit/.test(block), 'hits must call weaponHit and envHit effects');
  assert.ok(/mods\.power/.test(gameSrc.slice(gameSrc.indexOf('function meleeDamage') - 20, gameSrc.indexOf('function resolveMeleeHit'))), 'melee damage must scale with mods.power');
  const hp = gameSrc.indexOf('function hitStop') >= 0 || /S\.hitStop = Math\.max\(/.test(gameSrc);
  assert.ok(hp, 'hit-stop assignments missing');
  for (const m of gameSrc.matchAll(/S\.hitStop = Math\.max\([^)]*,\s*([\d.]+)\)/g)) {
    assert.ok(Number(m[1]) <= 0.15, 'hit-stop must stay subtle (<= 0.15 s)');
  }
});

check('camera shake is trauma-based, accessibility-tunable and resets', () => {
  assert.ok(/function addShake\(/.test(gameSrc), 'addShake helper missing');
  assert.ok(/S\.shake = Math\.min\(1, \(S\.shake \|\| 0\) \+ amount\)/.test(gameSrc), 'trauma pool must be capped at 1');
  const a = gameSrc.indexOf('function updateCamera');
  const b = gameSrc.indexOf('function ', a + 20);
  const block = gameSrc.slice(a, gameSrc.length);
  const end = block.search(/\n  function [a-zA-Z_]+\(/);
  const fn = end > 0 ? block.slice(0, end) : block;
  assert.ok(/S\.shake = Math\.max\(0, S\.shake - rdt \*/.test(fn), 'trauma must decay in real time');
  assert.ok(/Math\.sin\(/.test(fn), 'shake must use summed sines');
  assert.ok(!/Math\.random\(/.test(fn), 'shake must not use per-frame random jitter');
  assert.ok(/S\.shake \* S\.shake/.test(fn), 'amplitude should be squared trauma');
  assert.ok(/settings\.shake/.test(fn), 'shake must honour the settings.shake slider');
  assert.ok(/DEFAULT_SETTINGS = \{[\s\S]*?shake:\s*100/.test(gameSrc), 'DEFAULT_SETTINGS needs shake: 100');
  assert.ok(/clamp\(settings\.shake === undefined \? 100 : settings\.shake, 0, 100\)/.test(gameSrc), 'normalizeSettings must clamp shake 0..100');
  assert.ok(/OPTION_ROWS = \[[\s\S]*?id:\s*'shake'[\s\S]*?page:\s*'accessibility'/.test(gameSrc), 'options need an accessibility shake row');
  assert.ok(/S\.shake = 0;/.test(gameSrc), 'shake should reset on a new run');
});

check('first-person viewmodel is built from the rig and driven by attack/cast clips', () => {
  assert.ok(/function buildViewModel\(/.test(gameSrc), 'buildViewModel missing');
  assert.ok(/S\.camera\.addChild\(root\)/.test(gameSrc), 'viewmodel must hang off the camera');
  assert.ok(/function updateViewModel\(/.test(gameSrc), 'updateViewModel missing');
  assert.ok(/updateViewModel\(dt\)/.test(gameSrc), 'tick must update the viewmodel');
  const a = gameSrc.indexOf('function updateViewModel');
  const block = gameSrc.slice(a, a + 2600);
  assert.ok(/S\.mode === 'fps'/.test(block), 'viewmodel only shows in first person');
  assert.ok(/Idle_Torch_Loop/.test(block), 'idle pose should hold the arm up in front');
  assert.ok(/S\.attackClip/.test(block), 'attack one-shots must play on the viewmodel');
  assert.ok(/Spell_Simple_Shoot/.test(block), 'casting must still play on the viewmodel');
  assert.ok(/mountWeapon\(model, w, S\.look\.weapon\)/.test(gameSrc), 'viewmodel must carry the held weapon');
});

check('help, i18n and docs cover the strike binding and shake option', () => {
  assert.ok(html.includes('data-i18n="help.strike"'), 'help panel needs a strike row');
  for (const k of ['help.strike', 'options.shake']) {
    const hits = (i18n.match(new RegExp("'" + k.replace('.', '\\.') + "'", 'g')) || []).length;
    assert.ok(hits >= 2, 'i18n key ' + k + ' must exist in EN and PT');
  }
  assert.ok(/right click or `F`/.test(readme), 'README controls must document weapon strike');
  assert.ok(/camera shake strength/i.test(readme), 'README options must document shake strength');
  assert.ok(/Physical combat/.test(handover), 'HANDOVER must record the physical combat milestone');
  assert.ok(/WEAPON_COMBAT|weaponSwing|viewmodel/.test(handover), 'HANDOVER must describe combat implementation');
});

console.log('PASS: combat — ' + n + ' checks (weapon profiles, FX, shake, viewmodel, wiring)');
