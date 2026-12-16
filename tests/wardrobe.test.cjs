/*
 * Wardrobe and weapon mounting: every hairstyle (including the procedural
 * afro) is accepted by the look sanitiser, the hood hides hair and beard,
 * every weapon category has a first-person pose tweak and a body/wardrobe
 * mount, and the first-person viewmodel rides the raised hand it mirrors.
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const prog = require('../src/progression.js');

let n = 0;
function check(name, fn) {
  try { fn(); n++; } catch (e) { console.error('FAIL: ' + name + '\n', e); process.exit(1); }
}

const gameSrc = read('src/game.js');
const i18nSrc = read('src/i18n.js');

// --- hairstyles -----------------------------------------------------------
const HAIRS = ['long', 'buns', 'parted', 'short', 'afro', 'none', 'nonsense'];
for (const gender of ['male', 'female']) {
  check('afro is a valid hairstyle for ' + gender, () => {
    const look = prog.sanitiseLook({ gender, hair: 'afro' });
    assert.strictEqual(look.gender, gender);
    assert.strictEqual(look.hair, 'afro');
  });
  check('every hairstyle survives sanitising for ' + gender, () => {
    for (const h of HAIRS.slice(0, 6)) {
      assert.strictEqual(prog.sanitiseLook({ gender, hair: h }).hair, h);
    }
    const fallback = prog.sanitiseLook({ gender, hair: 'nonsense' }).hair;
    assert.ok(['long', 'buns', 'parted', 'short', 'afro', 'none'].includes(fallback), 'invalid hair falls back cleanly');
  });
}

check('afro is wired in the wardrobe UI and the rig', () => {
  assert.ok(/HAIR_NODE_NAMES\s*=\s*\[[^\]]*'hair_Afro'/.test(gameSrc), 'hair_Afro is a hair node');
  assert.ok(/afro:\s*'hair_Afro'/.test(gameSrc), 'afro maps to hair_Afro');
  assert.ok(/hairChoices[\s\S]{0,500}\['afro'/.test(gameSrc), 'the afro appears in the hair picker');
  assert.ok(/function ensureAfro\(/.test(gameSrc) && /hair_Afro/.test(gameSrc), 'the afro mesh is generated on demand');
});

check('the hood hides hair and the female rig never grows a beard', () => {
  const fn = gameSrc.slice(gameSrc.indexOf('function applyHairAndTint('), gameSrc.indexOf('// The Ranger rig ships separate hood'));
  assert.ok(fn.length > 100, 'applyHairAndTint found');
  const hoodGuard = fn.indexOf("look.outfit === 'ranger' && hood === 'ranger_hood'");
  const hairEnable = fn.indexOf('const hn = hairNodeFor');
  assert.ok(hoodGuard > 0 && hairEnable > hoodGuard, 'the hood guard returns before any hair is shown');
  assert.ok(/look\.gender !== 'female'[\s\S]{0,120}hair_Beard/.test(fn), 'beard is skipped for the female rig');
});

check('afro label exists in both languages', () => {
  const hits = i18nSrc.match(/'wardrobe\.hair\.afro'\s*:/g) || [];
  assert.strictEqual(hits.length, 2, 'EN and PT have the afro label');
});

// --- weapon mounting -------------------------------------------------------
check('every weapon category has a first-person pose tweak', () => {
  const tw = prog.VM_TWEAK;
  assert.ok(tw && tw.default, 'VM_TWEAK.default exists');
  assert.deepStrictEqual(tw.default.rot, [0, 180, 0]);
  for (const [id, t] of Object.entries(tw)) {
    assert.ok(Array.isArray(t.pos) && t.pos.length === 3, id + ' tweak pos');
    assert.ok(Array.isArray(t.rot) && t.rot.length === 3, id + ' tweak rot');
    if (t.hand) assert.ok(Array.isArray(t.hand) && t.hand.length === 3, id + ' tweak hand');
    assert.ok(t.scale === undefined || (t.scale > 0 && t.scale <= 1), id + ' tweak scale');
  }
  // long-hafted categories bend the wrist back so their heads stay in frame
  for (const cat of ['axes', 'hammers', 'polearms', 'fighting_staffs', 'wizard_staffs']) {
    assert.ok(tw[cat] && tw[cat].hand && tw[cat].hand[0] <= -25, cat + ' has a wrist pitch tweak');
  }
  assert.ok(tw.wands && tw.wands.hand && tw.wands.hand[0] < 0, 'wands have a dedicated aiming wrist tweak');
  // shields stand on the unmirrored arm, tucked lower-left and scaled down
  assert.strictEqual(tw.shields.mirror, false, 'shield uses the unmirrored arm');
  assert.ok(tw.shields.scale > 0.4 && tw.shields.scale < 0.9, 'shield is scaled down in first person');
  assert.ok(tw.shields.hand && tw.shields.hand[0] === -90 && tw.shields.hand[2] === 180, 'shield faces the camera');
  // every actual weapon category resolves to a tweak (own or default)
  for (const cat of prog.WEAPON_CATS) {
    assert.ok(tw[cat.id] || tw.default, cat.id + ' resolves to a tweak');
  }
});

check('every weapon category has a body mount with a wardrobe pitch', () => {
  for (const cat of prog.WEAPON_CATS) {
    const m = prog.WEAPON_MOUNT[cat.id] || prog.WEAPON_MOUNT.default;
    assert.ok(Array.isArray(m.rot) && m.rot.length === 3, cat.id + ' fps mount rot');
    const tps = m.rotTps || m.rot;
    assert.ok(Array.isArray(tps) && tps.length === 3, cat.id + ' wardrobe mount rot');
    assert.ok(Array.isArray(m.palm) && m.palm.length === 3, cat.id + ' palm offset');
  }
  // relaxed-arm mounts lean the weapon toward the fingers so it stands up
  assert.deepStrictEqual(prog.WEAPON_MOUNT.default.rot, [90, 0, 0]);
  assert.deepStrictEqual(prog.WEAPON_MOUNT.default.rotTps, [125, 0, 0]);
  // bows lie along their long axis: raised hand vs relaxed hand differ
  assert.deepStrictEqual(prog.WEAPON_MOUNT.bows.rot, [0, -90, -90]);
  assert.deepStrictEqual(prog.WEAPON_MOUNT.bows.rotTps, [-90, 0, 90]);
  for (const cat of prog.WEAPON_CATS) {
    for (const id of cat.items) {
      if (!id) continue;
      const fit = prog.weaponFit(id);
      assert.ok(Array.isArray(fit.rotTps) && fit.rotTps.length === 3, id + ' fit exposes rotTps');
    }
  }
});

check('stacked fist weapons are measured by their real GLB span', () => {
  assert.strictEqual(prog.WEAPON_FIT.fistweapon_A_stacked.len, 0.43);
  assert.strictEqual(prog.WEAPON_FIT.fistweapon_B_stacked.len, 0.69);
  assert.ok(prog.weaponFit('fistweapon_A_stacked').scale > 0.25 && prog.weaponFit('fistweapon_A_stacked').scale < 0.95);
  assert.ok(prog.weaponFit('fistweapon_B_stacked').scale > 0.25 && prog.weaponFit('fistweapon_B_stacked').scale < 0.95);
});

// --- first-person viewmodel wiring ---------------------------------------
check('the FPS viewmodel mirrors and mounts on the raised hand', () => {
  const b = gameSrc.slice(gameSrc.indexOf('function buildViewModel('), gameSrc.indexOf('function updateViewModel('));
  assert.ok(/root\.setLocalScale\(-1,\s*1,\s*1\)/.test(b), 'viewmodel is mirrored');
  assert.ok(/model\.__weaponHand\s*=\s*'hand_l'/.test(b), 'weapon mounts on the raised left hand');
  assert.ok(/model\.__weaponHand\s*=\s*'hand_l'[\s\S]*mountWeapon\(model, w, S\.look\.weapon\b/.test(b), 'the hand is set before mounting');
  const m = gameSrc.slice(gameSrc.indexOf('function mountWeapon('), gameSrc.indexOf('// ------------------------------------------------------------------ wardrobe 3D preview'));
  assert.ok(/model\.__weaponHand \|\| 'hand_r'/.test(m), 'mountWeapon honours the chosen hand');
  assert.ok(/fpsMount \? fit\.rot : \(fit\.rotTps \|\| fit\.rot\)/.test(m), 'FPS and body mounts use their own pitch');
});

check('updateViewModel applies the per-category tweak and keeps the hand delta bounded', () => {
  const u = gameSrc.slice(gameSrc.indexOf('function updateViewModel('), gameSrc.indexOf('// Procedural walk / cast pose'));
  assert.ok(/VM_TWEAK\[cat\]/.test(u), 'category tweak is read');
  assert.ok(/tw\.mirror === false \? 1 : -1/.test(u), 'mirror can be turned off for shields');
  assert.ok(/tw\.scale/.test(u) && /tw\.off/.test(u), 'weapon-only scale and offset are applied');
  assert.ok(/hand\.getLocalRotation\(\)\.clone\(\)[\s\S]{0,80}q\.mul\(vm\._twQ\)/.test(u), 'wrist delta multiplies a fresh copy of the animated rotation');
  assert.ok(/setLocalPosition\(bp\.x \+ off\[0\], bp\.y \+ off\[1\], bp\.z \+ off\[2\]\)/.test(u), 'offset is added to the stored base position');
});

// --- truly modular clothing (no majority-vote switching) -----------------
check('modular clothing toggles every slot independently without majority-vote switching', () => {
  assert.strictEqual(prog.outfitForLook, undefined, 'majority-vote outfitForLook is removed');
  const mix1 = prog.sanitiseLook({
    clothes: { top: 'peasant_tunic', trousers: 'ranger_trousers', boots: 'ranger_boots', gloves: 'ranger_bracers', armour: 'ranger_pauldrons', hood: 'none', cloak: 'none' },
    accessories: { belt: 'ranger_belt', neck: 'none', bag: 'none', trinket: 'none' }
  });
  const p1 = prog.rigParts(mix1);
  assert.strictEqual(p1.peasantBody, true, 'peasant top stays peasant even with 4 ranger pieces');
  assert.strictEqual(p1.peasantArms, true, 'peasant sleeves stay peasant');
  assert.strictEqual(p1.rangerBody, false, 'ranger top is hidden');
  assert.strictEqual(p1.rangerLegs, true, 'ranger trousers are shown independently');
  assert.strictEqual(p1.peasantLegs, false, 'peasant trousers are hidden');
  assert.strictEqual(p1.rangerFeet, true, 'ranger boots are shown independently');
  assert.strictEqual(p1.bracer, true, 'bracer shown independently');
  assert.strictEqual(p1.pauldron, true, 'pauldron shown independently');
  assert.strictEqual(p1.belt, true, 'belt shown independently');
  assert.strictEqual(p1.hood, false, 'hood=none is hidden');

  const mix2 = prog.sanitiseLook({
    clothes: { top: 'ranger_jerkin', trousers: 'peasant_trousers', boots: 'none', gloves: 'none', armour: 'none', hood: 'ranger_hood', cloak: 'none' },
    accessories: { belt: 'none', neck: 'none', bag: 'none', trinket: 'none' }
  });
  const p2 = prog.rigParts(mix2);
  assert.strictEqual(p2.rangerBody, true, 'ranger top shown');
  assert.strictEqual(p2.peasantLegs, true, 'peasant trousers shown with ranger top');
  assert.strictEqual(p2.peasantFeet, false, 'boots=none hides peasant shoes');
  assert.strictEqual(p2.rangerFeet, false, 'boots=none hides ranger boots');
  assert.strictEqual(p2.baseFeet, true, 'boots=none reveals bare skin_feet');
  assert.strictEqual(p2.hood, true, 'ranger hood shown');
  assert.strictEqual(p2.bracer, false, 'gloves=none hides bracer');
  assert.strictEqual(p2.pauldron, false, 'armour=none hides pauldron');
  assert.strictEqual(p2.belt, false, 'belt=none hides belt');
});

check('hand grips, paired fist weapons, and per-weapon fitting are defined cleanly', () => {
  assert.ok(prog.HAND_GRIPS && prog.HAND_GRIPS.open && prog.HAND_GRIPS.tight && prog.HAND_GRIPS.medium && prog.HAND_GRIPS.fist, 'HAND_GRIPS presets exported');
  for (const id of ['fistweapon_A', 'fistweapon_A_stacked', 'fistweapon_B', 'fistweapon_B_stacked']) {
    const f = prog.weaponFit(id);
    assert.strictEqual(f.paired, true, id + ' mounts as a left+right pair');
    assert.strictEqual(f.gripStyle, 'fist', id + ' uses fist grip');
  }
  const sw = prog.weaponFit('sword_A');
  assert.ok(sw.thick[0] < 0.8 && sw.armOut > 0, 'sword_A has slimmed blade/handle and outward torso clearance');
  const wand = prog.weaponFit('wand_wooden');
  assert.strictEqual(wand.gripStyle, 'tight', 'wand uses tight grip');
  const staff = prog.weaponFit('staff_ember');
  assert.strictEqual(staff.cat, 'wizard_staffs', 'staff_ember is a wizard staff');
});

console.log('PASS: wardrobe — hairstyles incl. afro + modular clothing, ' + n + ' checks');
