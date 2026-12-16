/*
 * Physical combat rules — engine-free. Loaded in the browser (globalThis.
 * VaelwynCombat) and in node (module.exports) for tests.
 *
 * One table drives every weapon category: damage, reach, swing arc, cooldown,
 * hit timing, animation clip and motion. The runtime reads it (attackWeapon /
 * resolveMeleeHit) and VaelwynSpellFX uses the same reach/arc/motion for the
 * swing trail, so what you see is the real strike volume.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynCombat = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const WEAPON_COMBAT = {
    swords:          { dmg: 15, reach: 2.7,  arc: 100, cd: 0.46, dur: 0.46, hitAt: 0.17, clip: 'Sword_Regular_A', altClip: 'Sword_Regular_B', idleClip: 'Sword_Idle',       motion: 'slash',  rate: 1.35, knock: 0.6 },
    axes:            { dmg: 19, reach: 2.6,  arc: 100, cd: 0.6,  dur: 0.52, hitAt: 0.21, clip: 'Sword_Attack',    altClip: 'Sword_Regular_C', idleClip: 'Sword_Idle',       motion: 'slash',  rate: 1.2,  knock: 0.8,  heavy: true },
    hammers:         { dmg: 23, reach: 2.45, arc: 85,  cd: 0.72, dur: 0.6,  hitAt: 0.26, clip: 'Sword_Attack',    altClip: 'OverhandThrow',   idleClip: 'Sword_Idle',       motion: 'smash',  rate: 1.05, knock: 1.15, heavy: true },
    daggers:         { dmg: 10, reach: 2.0,  arc: 80,  cd: 0.3,  dur: 0.32, hitAt: 0.1,  clip: 'Sword_Regular_B', altClip: 'Punch_Jab',       idleClip: 'Idle_Loop',        motion: 'slash',  rate: 1.75, knock: 0.35 },
    polearms:        { dmg: 18, reach: 3.4,  arc: 55,  cd: 0.62, dur: 0.52, hitAt: 0.2,  clip: 'Sword_Regular_C', altClip: 'Sword_Attack',    idleClip: 'Sword_Idle',       motion: 'thrust', rate: 1.25, knock: 0.9,  heavy: true },
    bows:            { dmg: 14, reach: 40,   arc: 0,   cd: 0.62, dur: 0.42, hitAt: 0.06, clip: 'Spell_Simple_Shoot',                         idleClip: 'Idle_Loop',        motion: 'ranged', rate: 1.4,  knock: 0.3,  ranged: true, speed: 55 },
    fighting_staffs: { dmg: 14, reach: 2.95, arc: 105, cd: 0.48, dur: 0.46, hitAt: 0.18, clip: 'Sword_Regular_A', altClip: 'Sword_Regular_B', idleClip: 'Sword_Idle',       motion: 'slash',  rate: 1.4,  knock: 0.85 },
    wizard_staffs:   { dmg: 8,  reach: 2.5,  arc: 75,  cd: 0.58, dur: 0.48, hitAt: 0.21, clip: 'Sword_Attack',                               idleClip: 'Idle_Loop',        motion: 'smash',  rate: 1.2,  knock: 0.65, spellPower: 1.22, castSpeed: 1.0 },
    wands:           { dmg: 6,  reach: 1.75, arc: 70,  cd: 0.30, dur: 0.30, hitAt: 0.10, clip: 'Punch_Jab',                                  idleClip: 'Idle_Loop',        motion: 'thrust', rate: 1.65, knock: 0.25, spellPower: 1.12, castSpeed: 1.18 },
    shields:         { dmg: 8,  reach: 2.0,  arc: 80,  cd: 0.5,  dur: 0.38, hitAt: 0.14, clip: 'Shield_OneShot',                             idleClip: 'Idle_Shield_Loop', motion: 'fist',   rate: 1.4,  knock: 0.9,  heavy: true },
    fists:           { dmg: 7,  reach: 1.9,  arc: 75,  cd: 0.28, dur: 0.3,  hitAt: 0.1,  clip: 'Punch_Jab',       altClip: 'Punch_Cross',     idleClip: 'Idle_Loop',        motion: 'fist',   rate: 1.55, knock: 0.5 }
  };

  // Steel tints for swing arcs: a cooler blade for swords/daggers, warmer for
  // axes/hammers, wood/amber for fighting staffs, violet/gold for wizard staffs and wands.
  const WEAPON_COLOURS = {
    swords: [0.86, 0.93, 1], axes: [0.95, 0.9, 0.82], hammers: [0.9, 0.86, 0.8],
    daggers: [0.9, 0.95, 1], polearms: [0.9, 0.95, 1],
    fighting_staffs: [0.92, 0.84, 0.68], wizard_staffs: [0.82, 0.72, 1], wands: [0.96, 0.86, 1],
    shields: [0.92, 0.88, 0.8], fists: [1, 0.94, 0.84]
  };

  function spellFocus(category) {
    const cfg = WEAPON_COMBAT[category];
    if (category === 'wizard_staffs') return { spellPower: cfg.spellPower || 1.22, castSpeed: cfg.castSpeed || 1.0, style: 'wizard_staff' };
    if (category === 'wands') return { spellPower: cfg.spellPower || 1.12, castSpeed: cfg.castSpeed || 1.18, style: 'wand' };
    if (!category || category === 'fists') return { spellPower: 1.0, castSpeed: 1.0, style: 'bare' };
    return { spellPower: 1.0, castSpeed: 1.0, style: category === 'fighting_staffs' ? 'fighting_staff' : 'weapon' };
  }

  // Hit-stop is kept short and bounded: a landed strike only needs a breath
  // of weight, not a freeze.
  const HITSTOP = { light: 0.045, heavy: 0.075, ground: 0.025, max: 0.15 };
  const MAX_SHAKE = 1;
  const SHAKE_DECAY = 2.1;      // trauma units per second

  function profile(category) {
    return WEAPON_COMBAT[category] || WEAPON_COMBAT.fists;
  }

  // Physical strike damage: base × path power, doubled for Spellblade's charge.
  function strikeDamage(cfg, mods, charged) {
    mods = mods || {};
    let dmg = cfg.dmg * (mods.power || 1);
    if (charged && mods.meleeSpell) dmg *= 1 + mods.meleeSpell * 2;
    return Math.round(dmg * 10) / 10;
  }

  // Push distance applied by a strike: per-profile knockback × Strength's
  // knockback node; elites resist more than half.
  function knockbackFor(cfg, mods, elite) {
    mods = mods || {};
    const base = cfg.knock === undefined ? 0.6 : cfg.knock;
    return base * (1 + (mods.knockback || 0) * 2) * (elite ? 0.55 : 1);
  }

  // 0..1 trauma pool: calls add, the pool is capped and decays in real time.
  function addTrauma(trauma, amount) {
    return Math.min(MAX_SHAKE, Math.max(0, trauma || 0) + amount);
  }
  function decayTrauma(trauma, realDt) {
    return Math.max(0, trauma - realDt * SHAKE_DECAY);
  }

  // Summed-sine camera offset for a trauma level (amp = trauma² × setting).
  // Pure: returns the position offsets and the yaw/pitch/roll degrees so the
  // rule can be checked headlessly without a camera.
  function shakeOffset(trauma, t, strength) {
    const s = (strength === undefined ? 100 : strength) / 100;
    const amp = trauma > 0 && s > 0 ? trauma * trauma * s : 0;
    if (amp === 0) return { x: 0, y: 0, pitch: 0, yaw: 0, roll: 0 };
    const ox = Math.sin(t * 47.0) * 0.55 + Math.sin(t * 31.7 + 0.8) * 0.45;
    const oy = Math.sin(t * 53.3 + 1.3) * 0.55 + Math.sin(t * 37.1) * 0.45;
    return {
      x: ox * amp * 0.075, y: oy * amp * 0.07,
      pitch: oy * amp * 0.9, yaw: ox * amp * 0.9, roll: Math.sin(t * 41.0 + 0.4) * amp * 2.4
    };
  }

  // Is a point (dx, dz, dist) inside the strike's reach and facing arc?
  function inStrike(cfg, fx, fz, dx, dz, dist, radius) {
    if (dist - radius > cfg.reach) return false;
    const arc = cfg.arc === undefined ? 90 : cfg.arc;
    if (arc >= 180) return true;
    const cosHalf = Math.cos(arc * Math.PI / 360);
    if (dist <= radius + 0.45) return true;         // point-blank: always connects
    if (dist < 0.01) return true;
    return (dx * fx + dz * fz) / dist >= cosHalf;
  }

  return {
    WEAPON_COMBAT, WEAPON_COLOURS, HITSTOP, MAX_SHAKE, SHAKE_DECAY,
    profile, spellFocus, strikeDamage, knockbackFor, addTrauma, decayTrauma, shakeOffset, inStrike
  };
});
