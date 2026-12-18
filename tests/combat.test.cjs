/*
 * Physical combat feedback: weapon archetypes and their pure rules
 * (src/combat.js — damage, knockback, hit-stop, trauma shake, strike arc),
 * swing trails and hit effects, enemy projectile trails (no primitive shot
 * meshes), camera shake capability + accessibility slider, hit-stop bounds,
 * first-person viewmodel and the key/help wiring.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const C = require('../src/combat.js');

let n = 0;
function check(name, fn) {
  try { fn(); n++; } catch (e) { console.error('FAIL: ' + name + '\n', e); process.exit(1); }
}

const gameSrc = read('src/game.js');
const combatSrc = read('src/combat.js');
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
const CATS = catsBlock ? Array.from(catsBlock[1].matchAll(/id:\s*'([a-z_]+)'/g)).map((m) => m[1]) : [];
const PROFILES = C.WEAPON_COMBAT;

check('combat rules module is engine-free and listed before game.js', () => {
  assert.ok(!/\bpc\.|\bdocument\s*\.|window\./.test(combatSrc.replace(/globalThis/g, '')), 'combat.js must stay engine-free');
  assert.ok(/root\.VaelwynCombat\s*=/.test(combatSrc), 'combat.js must export window.VaelwynCombat');
  const order = html.match(/var files = \[([\s\S]*?)\];/);
  const list = order ? Array.from(order[1].matchAll(/'([a-z]+)'/g)).map((m) => m[1]) : [];
  const iC = list.indexOf('combat'), iG = list.indexOf('game');
  assert.ok(iC >= 0 && iG >= 0 && iC < iG, 'combat.js must load before game.js');
  assert.ok(/VaelwynCombat\.WEAPON_COMBAT/.test(gameSrc), 'game.js must read the shared weapon table');
});

check('weapon categories are discovered from progression.js', () => {
  assert.ok(CATS.length >= 8, 'expected weapon categories in WEAPON_CATS');
  for (const c of ['swords', 'axes', 'hammers', 'polearms', 'bows', 'fighting_staffs', 'wizard_staffs', 'wands', 'daggers', 'shields', 'fists']) {
    assert.ok(CATS.includes(c), 'WEAPON_CATS missing ' + c);
  }
  assert.ok(PROFILES.fighting_staffs.dmg > PROFILES.wizard_staffs.dmg, 'fighting staffs hit harder in melee than wizard staffs');
  assert.ok(C.spellFocus('wizard_staffs').spellPower > 1.15, 'wizard staffs amplify spell power');
  assert.ok(C.spellFocus('wands').castSpeed > 1.1, 'wands accelerate spell casting');
  assert.strictEqual(C.spellFocus('fists').style, 'bare', 'bare hands remain usable for magic');
  assert.strictEqual(C.spellFocus('fighting_staffs').spellPower, 1.0, 'fighting staffs are melee, not arcane amplifiers');
});

check('every weapon category has a sane physical combat profile', () => {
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

check('strike rules: damage scaling, knockback, arc and point-blank', () => {
  const sword = PROFILES.swords;
  assert.strictEqual(C.strikeDamage(sword, {}, false), sword.dmg, 'unmodified strike is base damage');
  assert.strictEqual(C.strikeDamage(sword, { power: 1.5 }, false), Math.round(sword.dmg * 1.5 * 10) / 10, 'power scales damage');
  assert.ok(C.strikeDamage(sword, { power: 1, meleeSpell: 0.5 }, true) > C.strikeDamage(sword, { power: 1 }, false), 'Spellblade charge boosts the strike');
  assert.strictEqual(C.strikeDamage(sword, { meleeSpell: 1 }, false), sword.dmg, 'Spellblade only applies when charged');
  // facing forward (-z at yaw 0)
  assert.ok(C.inStrike(sword, 0, -1, 0, -2, 2, 0.6), 'target straight ahead in reach is hit');
  assert.ok(!C.inStrike(sword, 0, -1, 0, 2, 2, 0.6), 'target behind is not hit');
  assert.ok(!C.inStrike(sword, 0, -1, 0, -5, 5, 0.6), 'target beyond reach is not hit');
  assert.ok(C.inStrike(sword, 0, -1, 0, 1, 1, 0.6), 'point-blank target behind still connects');
  const pole = PROFILES.polearms;
  assert.ok(!C.inStrike(pole, 0, -1, 1.6, -1.6, Math.hypot(1.6, 1.6), 0.5), 'narrow polearm thrust misses a wide side target');
  assert.ok(C.inStrike(pole, 0, -1, 0, -3.2, 3.2, 0.5), 'polearm reaches 3.2 m ahead');
  // knockback: Strength node scales it; elites resist
  const k0 = C.knockbackFor(sword, {}, false), k1 = C.knockbackFor(sword, { knockback: 0.5 }, false);
  assert.ok(k1 > k0, 'knockback node pushes further');
  assert.ok(C.knockbackFor(PROFILES.hammers, {}, false) > C.knockbackFor(PROFILES.swords, {}, false), 'hammers shove harder than swords');
  assert.ok(C.knockbackFor(sword, {}, true) < k0, 'elites resist knockback');
});

check('trauma shake rules: pool caps at 1, real-time decay, squared amplitude, sines only', () => {
  let t = 0;
  for (let i = 0; i < 20; i++) t = C.addTrauma(t, 0.3);
  assert.strictEqual(t, C.MAX_SHAKE, 'trauma pool is capped');
  const after = C.decayTrauma(t, 0.1);
  assert.ok(Math.abs(after - (t - C.SHAKE_DECAY * 0.1)) < 1e-9, 'decay is linear in real time');
  assert.strictEqual(C.decayTrauma(0.05, 10), 0, 'trauma never goes negative');
  // squared amplitude: 0.5 trauma at 111 ms is not double the offset of 0.5 at 55 ms
  const a = C.shakeOffset(0.5, 1.1, 100), b = C.shakeOffset(0.25, 1.1, 100);
  assert.ok(Math.abs(a.x - 4 * b.x) < 1e-9 && Math.abs(a.roll - 4 * b.roll) < 1e-9, 'offset scales with trauma squared');
  const off = C.shakeOffset(0.5, 1.1, 0);
  assert.strictEqual(off.x, 0); assert.strictEqual(off.roll, 0); assert.strictEqual(off.pitch, 0);
  assert.strictEqual(C.shakeOffset(0.5, 1.1, 50).x, a.x / 2, 'setting scales amplitude linearly');
  // deterministic in time (no per-frame randomness) and bounded
  for (let i = 0; i < 50; i++) {
    const tt = i * 0.37, o1 = C.shakeOffset(1, tt, 100), o2 = C.shakeOffset(1, tt, 100);
    assert.deepStrictEqual(o1, o2);
    assert.ok(Math.abs(o1.x) < 0.09 && Math.abs(o1.y) < 0.08 && Math.abs(o1.roll) < 3, 'shake amplitude stays subtle');
  }
  // small steps converge to the analytic value (summed sines, not noise)
  const eps = 0.002;
  assert.ok(Math.abs((C.shakeOffset(1, 1 + eps, 100).x - C.shakeOffset(1, 1, 100).x) / eps) < 60, 'shake is smooth in time');
});

check('game wiring: shake + hit-stop driven by rules, bounds respected', () => {
  assert.ok(/VaelwynCombat\.addTrauma\(S\.shake, amount\)/.test(gameSrc), 'addShake must use the shared trauma pool');
  assert.ok(/VaelwynCombat\.decayTrauma\(S\.shake, rdt\)/.test(gameSrc), 'camera must decay trauma in real time');
  assert.ok(/VaelwynCombat\.shakeOffset\(S\.shake, S\.shakeT/.test(gameSrc), 'camera must use the shared summed-sine offset');
  const camBlock = gameSrc.slice(gameSrc.indexOf('function updateCamera'), gameSrc.indexOf('function moveEnemy'));
  assert.ok(!/Math\.random\(/.test(camBlock), 'camera shake must not use per-frame random jitter');
  assert.ok(/settings\.shake/.test(camBlock), 'shake must honour the settings.shake slider');
  assert.ok(/DEFAULT_SETTINGS = \{[\s\S]*?shake:\s*100/.test(gameSrc), 'DEFAULT_SETTINGS needs shake: 100');
  assert.ok(/clamp\(settings\.shake === undefined \? 100 : settings\.shake, 0, 100\)/.test(gameSrc), 'normalizeSettings must clamp shake 0..100');
  assert.ok(/OPTION_ROWS = \[[\s\S]*?id:\s*'shake'[\s\S]*?page:\s*'accessibility'/.test(gameSrc), 'options need an accessibility shake row');
  assert.ok(/S\.shake = 0;/.test(gameSrc), 'shake should reset on a new run');
  assert.ok(C.HITSTOP.max <= 0.15, 'hit-stop stays subtle');
  for (const k of ['light', 'heavy', 'ground']) assert.ok(C.HITSTOP[k] <= C.HITSTOP.max && C.HITSTOP[k] > 0, 'hit-stop ' + k + ' in range');
  assert.ok(/VaelwynCombat\.HITSTOP\.heavy/.test(gameSrc) && /VaelwynCombat\.HITSTOP\.ground/.test(gameSrc), 'hit-stop values come from the shared table');
});

check('weapon strike is wired to input, resolves hits and effects', () => {
  assert.ok(/function attackWeapon\(/.test(gameSrc), 'attackWeapon missing');
  assert.ok(/e\.button === 2[\s\S]{0,260}interact\(\)/.test(gameSrc), 'right mouse must interact');
  assert.ok(/e\.button === 0[\s\S]{0,260}attackWeapon\(\)/.test(gameSrc), 'left mouse must strike');
  assert.ok(/KeyF[\s\S]{0,160}S.guard/.test(gameSrc), 'F must start guarding');
  const a = gameSrc.indexOf('function resolveMeleeHit');
  const b = gameSrc.indexOf('function resolveBowShot', a);
  const block = gameSrc.slice(a, b);
  assert.ok(/VaelwynCombat\.inStrike\(/.test(block), 'melee hit test must use the shared reach/arc rule');
  assert.ok(/hurtEnemy\(en, dmg/.test(block), 'melee hit must damage enemies');
  assert.ok(/VaelwynCombat\.knockbackFor|knock: cfg\.knock/.test(gameSrc), 'knockback must use the profile + Strength node');
  assert.ok(/SFXV\.weaponHit/.test(block) && /SFXV\.envHit/.test(block), 'hits must call weaponHit and envHit effects');
  const bow = gameSrc.slice(b, gameSrc.indexOf('function updateSwing', b));
  assert.ok(/SFXV\.strikeLine\('bow'/.test(bow) && /SFXV\.weaponHit/.test(bow), 'bow shot draws a line and hit flash');
  assert.ok(/npcBlocked\(x, z, gy, 0\.15\)/.test(bow), 'arrows stop at walls before hitting creatures behind them');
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

check('first-person viewmodel is built from the rig and driven by attack/cast clips', () => {
  assert.ok(/function buildViewModel\(/.test(gameSrc), 'buildViewModel missing');
  assert.ok(/S\.camera\.addChild\(root\)/.test(gameSrc), 'viewmodel must hang off the camera');
  assert.ok(/function updateViewModel\(/.test(gameSrc), 'updateViewModel missing');
  assert.ok(/updateViewModel\(dt\)/.test(gameSrc), 'tick must update the viewmodel');
  const a = gameSrc.indexOf('function updateViewModel');
  const block = gameSrc.slice(a, a + 2800);
  assert.ok(/S\.mode === 'fps'/.test(block), 'viewmodel only shows in first person');
  assert.ok(/Idle_Torch_Loop/.test(block), 'idle pose should hold the arm up in front');
  assert.ok(/S\.attackClip/.test(block), 'attack one-shots must play on the viewmodel');
  assert.ok(/Spell_Simple_Shoot/.test(block), 'casting must still play on the viewmodel');
  assert.ok(/mountWeapon\(model, w, S\.look\.weapon\b/.test(gameSrc), 'viewmodel must carry the held weapon');
});

check('help, i18n and docs cover the strike binding and shake option', () => {
  assert.ok(html.includes('data-i18n="help.strike"'), 'help panel needs a strike row');
  for (const k of ['help.strike', 'options.shake']) {
    const hits = (i18n.match(new RegExp("'" + k.replace('.', '\\.') + "'", 'g')) || []).length;
    assert.ok(hits >= 2, 'i18n key ' + k + ' must exist in EN and PT');
  }
  assert.ok(/left click/i.test(readme) && /right click/i.test(readme), 'README controls must document interaction and strike');
  assert.ok(/camera shake strength/i.test(readme), 'README options must document shake strength');
  assert.ok(/Physical combat/.test(handover), 'HANDOVER must record the physical combat milestone');
  assert.ok(/VaelwynCombat|WEAPON_COMBAT/.test(handover), 'HANDOVER must describe combat rules');
});

console.log('PASS: combat — ' + n + ' checks (rules, weapon profiles, FX, shake, viewmodel, wiring)');
