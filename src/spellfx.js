/*
 * Vaelwyn Spell FX — distinct visual language per spell.
 *
 * Every visual is built from the pooled sprite particles in VaelwynVFX: no
 * placeholder spheres, cones or domes. Base spells carry a signature look
 * (kind); combinations mix the motifs of both source elements and take their
 * shape from the spell form (projectile, cone, beam, field, pulse, tether,
 * self). Ranges, radii, durations and elements are read from the spell object
 * so visuals stay in step with the damage rules in VaelwynMagic.
 */
(function (root) {
  'use strict';

  const M = root.VaelwynMagic;
  const FX = {
    pc: null,
    vfx: null,
    emitters: [],
    acc: {},
    heightAt: null,
    enabled: true
  };

  // ------------------------------------------------------------ element motifs
  const EL = {
    fire: {
      tex: ['flame_01', 'flame_02', 'flame_04', 'flame_05', 'flame_06', 'fire_01'],
      hot: 'spark_02', core: 'flame_02', soft: 'smoke_05',
      col: [[1, 0.62, 0.2], [1, 0.44, 0.12], [1, 0.78, 0.32], [0.95, 0.3, 0.08]],
      col1: [0.75, 0.12, 0.04], blend: 'add', light: [1, 0.55, 0.22]
    },
    wind: {
      tex: ['twirl_01', 'twirl_02', 'twirl_03', 'trace_01', 'trace_04', 'trace_06'],
      hot: 'slash_03', core: 'twirl_02', soft: 'smoke_01',
      col: [[0.8, 0.96, 0.9], [0.64, 0.88, 0.82], [0.9, 0.98, 0.95]],
      col1: [0.45, 0.72, 0.68], blend: 'add', light: [0.7, 0.92, 0.86]
    },
    water: {
      tex: ['star_03', 'slash_01', 'slash_03', 'trace_04'],
      hot: 'spark_05', core: 'spark_05', soft: 'smoke_05',
      col: [[0.66, 0.88, 1], [0.42, 0.7, 1], [0.86, 0.96, 1], [0.55, 0.82, 1]],
      col1: [0.22, 0.46, 0.9], blend: 'add', light: [0.5, 0.76, 1]
    },
    earth: {
      tex: ['dirt_01', 'effect_02', 'effect_03'],
      hot: 'spark_01', core: 'effect_02', soft: 'smoke_01',
      col: [[0.68, 0.52, 0.36], [0.52, 0.4, 0.28], [0.8, 0.68, 0.5], [0.58, 0.48, 0.38]],
      col1: [0.36, 0.28, 0.2], blend: 'normal', light: [0.7, 0.55, 0.36]
    },
    plant: {
      tex: ['twirl_02', 'effect_02', 'dirt_01', 'slash_03', 'trace_01'],
      hot: 'star_01', core: 'effect_02', soft: 'smoke_01',
      col: [[0.48, 0.85, 0.38], [0.66, 0.9, 0.42], [0.36, 0.68, 0.3], [0.56, 0.78, 0.34]],
      col1: [0.18, 0.42, 0.2], blend: 'normal', petal: [[1, 0.74, 0.82], [1, 0.9, 0.52], [0.97, 0.96, 0.9], [0.95, 0.6, 0.7]],
      light: [0.5, 0.86, 0.42]
    },
    light: {
      tex: ['flare_01', 'light_01', 'light_02', 'star_01', 'star_08'],
      hot: 'flare_01', core: 'light_02', soft: 'light_01',
      col: [[1, 0.94, 0.68], [1, 0.86, 0.5], [1, 1, 0.86], [1, 0.9, 0.6]],
      col1: [0.95, 0.72, 0.3], blend: 'add', light: [1, 0.93, 0.7]
    },
    arcane: {
      tex: ['magic_01', 'magic_02', 'magic_03', 'twirl_01', 'symbol_02', 'magic_04'],
      hot: 'symbol_02', core: 'magic_01', soft: 'magic_03',
      col: [[0.78, 0.62, 1], [0.62, 0.48, 1], [0.9, 0.8, 1], [0.7, 0.52, 0.98]],
      col1: [0.38, 0.22, 0.85], blend: 'add', light: [0.72, 0.55, 1]
    },
    storm: {
      // Judradjim's lightning: white-blue sparks and slashing forks
      tex: ['spark_01', 'spark_02', 'spark_05', 'slash_01', 'slash_03', 'twirl_01'],
      hot: 'flare_01', core: 'spark_05', soft: 'smoke_05',
      col: [[0.84, 0.9, 1], [0.66, 0.78, 1], [0.96, 0.98, 1], [0.72, 0.82, 1]],
      col1: [0.42, 0.52, 0.95], blend: 'add', light: [0.76, 0.85, 1]
    }
  };
  const RING_TEX = {
    fire: ['circle_02', 'twirl_01'], wind: ['twirl_02', 'circle_01'], water: ['circle_04', 'circle_01'],
    earth: ['circle_02', 'circle_04'], plant: ['twirl_02', 'circle_04'], light: ['circle_01', 'twirl_02'],
    arcane: ['symbol_02', 'circle_01'], storm: ['twirl_01', 'circle_01']
  };

  // ------------------------------------------------------------ init / update
  FX.init = function (opts) {
    opts = opts || {};
    FX.pc = opts.pc || null;
    FX.vfx = opts.vfx || root.VaelwynVFX || null;
    FX.heightAt = opts.heightAt || null;
    FX.playerPos = opts.playerPos || null;
    return FX;
  };
  FX.ready = function () { return !!(FX.enabled && FX.vfx && FX.vfx.ready); };
  FX.clear = function () {
    FX.emitters.length = 0;
    FX.acc = {};
  };
  FX.count = function () { return FX.emitters.length; };
  FX.emitter = function (life, tick) {
    if (!FX.ready()) return null;
    const e = { t: 0, life: Math.max(0.02, life), tick };
    FX.emitters.push(e);
    return e;
  };
  FX.update = function (dt) {
    if (!FX.emitters.length) return;
    for (let i = FX.emitters.length - 1; i >= 0; i--) {
      const e = FX.emitters[i];
      e.t += dt;
      const k = Math.min(1, e.t / e.life);
      try { e.tick(dt, k, e); } catch (err) { /* never let a visual break the frame */ }
      if (e.t >= e.life) FX.emitters.splice(i, 1);
    }
  };

  // ------------------------------------------------------------ primitives
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length) % arr.length]; }
  function rnd(a, b) { return a + (b - a) * Math.random(); }

  function rgba(c, a) { return [c[0], c[1], c[2], a === undefined ? 1 : a]; }

  // One sprite particle created directly (exact size / colour control).
  function sprite(tex, x, y, z, o) {
    const vfx = FX.vfx;
    if (!vfx || !vfx.ready || !vfx.textures[tex]) return;
    o = o || {};
    const c0 = o.c0 || [1, 1, 1, 1];
    const c1 = o.c1 || [c0[0], c0[1], c0[2], 0];
    const s0 = o.s0 === undefined ? 0.5 : o.s0;
    vfx.spawn({
      tex, blend: o.blend || 'add', x, y, z,
      vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
      ax: o.ax || 0, ay: o.ay || 0, az: o.az || 0, drag: o.drag || 0,
      life: o.life || 0.15, s0, s1: o.s1 === undefined ? s0 : o.s1, ease: o.ease || 1,
      c0, c1, rot: o.rot === undefined ? Math.random() * 6.28 : o.rot, rotV: o.rotV || 0,
      flat: !!o.flat, aspect: o.aspect || 1, fadeIn: o.fadeIn || 0
    });
  }

  // Soft ground ring that expands from r0 to r1 (world units).
  function ring(elKey, x, y, z, r0, r1, life, o) {
    const E = EL[elKey] || EL.arcane;
    o = o || {};
    const c = o.color || (E.col ? pick(E.col) : [1, 1, 1]);
    const tex = o.tex || pick(RING_TEX[elKey] || RING_TEX.arcane);
    sprite(tex, x, y + (o.lift === undefined ? 0.1 : o.lift), z, {
      flat: o.flat !== false, blend: o.blend || 'add',
      life, s0: r0 * 2, s1: r1 * 2, ease: o.ease === undefined ? 0.62 : o.ease,
      c0: rgba(c, o.alpha === undefined ? 0.7 : o.alpha), c1: rgba(c, 0),
      rot: o.rot === undefined ? Math.random() * 6.28 : o.rot, rotV: o.rotV || 0,
      fadeIn: o.fadeIn || 0
    });
  }

  // Radial burst of element particles flying out of a point.
  function burst(elKey, x, y, z, n, o) {
    const E = EL[elKey] || EL.arcane;
    o = o || {};
    n = o.raw ? n : FX.vfx.q(n);
    for (let i = 0; i < n; i++) {
      const az = Math.random() * Math.PI * 2;
      const elevRange = o.elev === undefined ? 1.0 : o.elev;
      const elev = Math.max(-1.3, Math.min(1.45, (o.bias || 0.25) + (Math.random() * 2 - 1) * elevRange));
      const ce = Math.cos(elev);
      const dx = Math.cos(az) * ce, dy = Math.sin(elev), dz = Math.sin(az) * ce;
      const u = Math.random();
      const tex = o.tex ? pick(o.tex) : (u < (o.hotMix === undefined ? 0.28 : o.hotMix) ? E.hot : pick(E.tex));
      const sp = o.speed ? rnd(o.speed[0], o.speed[1]) : rnd(2, 5.5);
      const c = o.color || (o.petal && Math.random() < 0.45 ? pick(E.petal) : pick(E.col || [[1, 1, 1]]));
      const spread = o.spread || 0;
      sprite(tex, x + dx * spread * Math.random(), y + Math.max(-0.05, dy * spread * Math.random()), z + dz * spread * Math.random(), {
        blend: o.blend || E.blend || 'add',
        vx: dx * sp, vy: dy * sp + (o.up || 0), vz: dz * sp,
        ay: o.gravity === undefined ? -2.2 : o.gravity, drag: o.drag === undefined ? 1.2 : o.drag,
        life: o.life ? rnd(o.life[0], o.life[1]) : rnd(0.35, 0.8),
        s0: o.size ? rnd(o.size[0], o.size[1]) : rnd(0.35, 0.75),
        s1: o.size1 === undefined ? 0.06 : o.size1, ease: o.ease || 1,
        c0: rgba(c, o.alpha === undefined ? 1 : o.alpha), c1: rgba(c, 0),
        rotV: rnd(-(o.spin || 2.2), o.spin || 2.2), aspect: o.aspect || 1
      });
    }
  }

  // Stream of element particles blown along a direction inside a cone.
  function jet(elKey, x, y, z, dir, n, o) {
    const E = EL[elKey] || EL.arcane;
    o = o || {};
    n = o.raw ? n : FX.vfx.q(n);
    for (let i = 0; i < n; i++) {
      const tex = o.tex ? pick(o.tex) : (Math.random() < (o.hotMix === undefined ? 0.25 : o.hotMix) ? E.hot : pick(E.tex));
      const c = o.color || (o.petal && Math.random() < 0.35 ? pick(E.petal) : pick(E.col || [[1, 1, 1]]));
      const sp = o.speed ? rnd(o.speed[0], o.speed[1]) : rnd(8, 16);
      const ang = o.angle === undefined ? 0.35 : o.angle;
      const dist = o.dist ? rnd(0, o.dist) : 0;
      const spread = ang;
      const px = x + dir.x * dist, py = y + dir.y * dist, pz = z + dir.z * dist;
      sprite(tex, px + rnd(-1, 1) * spread * 0.4, py + rnd(-1, 1) * spread * 0.25, pz + rnd(-1, 1) * spread * 0.4, {
        blend: o.blend || E.blend || 'add',
        vx: dir.x * sp + rnd(-sp, sp) * ang * 0.5,
        vy: dir.y * sp + rnd(-sp, sp) * ang * 0.35 + (o.up || 0),
        vz: dir.z * sp + rnd(-sp, sp) * ang * 0.5,
        ay: o.gravity === undefined ? 0 : o.gravity, drag: o.drag === undefined ? 1.4 : o.drag,
        life: o.life ? rnd(o.life[0], o.life[1]) : rnd(0.25, 0.55),
        s0: o.size ? rnd(o.size[0], o.size[1]) : rnd(0.3, 0.7),
        s1: o.size1 === undefined ? 0.08 : o.size1, ease: o.ease || 1,
        c0: rgba(c, o.alpha === undefined ? 1 : o.alpha), c1: rgba(c, 0),
        rot: Math.random() * 6.28, rotV: rnd(-(o.spin || 3), o.spin || 3),
        aspect: o.aspect || 1
      });
    }
  }

  // Sparse ring of particles around a point (orbiting glyphs, embers, plates).
  function orbiters(elKey, x, y, z, n, radius, o) {
    const E = EL[elKey] || EL.arcane;
    o = o || {};
    n = o.raw ? n : FX.vfx.q(n);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      const tex = o.tex ? pick(o.tex) : (Math.random() < (o.hotMix === undefined ? 0.3 : o.hotMix) ? E.hot : pick(E.tex));
      const c = o.color || pick(E.col || [[1, 1, 1]]);
      const rr = radius * rnd(0.82, 1.12);
      const sp = o.speed ? rnd(o.speed[0], o.speed[1]) : 2.2;
      const dirSign = o.dirSign || 1;
      sprite(tex, x + Math.cos(a) * rr, y + (o.yJitter ? rnd(-o.yJitter, o.yJitter) : 0), z + Math.sin(a) * rr, {
        blend: o.blend || E.blend || 'add',
        vx: -Math.sin(a) * sp * dirSign, vy: o.rise ? rnd(o.rise[0], o.rise[1]) : 0, vz: Math.cos(a) * sp * dirSign,
        drag: o.drag === undefined ? 0.6 : o.drag, ay: o.gravity || 0,
        life: o.life ? rnd(o.life[0], o.life[1]) : 0.7,
        s0: o.size ? rnd(o.size[0], o.size[1]) : rnd(0.25, 0.5), s1: o.size1 === undefined ? 0.05 : o.size1,
        c0: rgba(c, o.alpha === undefined ? 0.95 : o.alpha), c1: rgba(c, 0),
        rotV: rnd(-1.5, 1.5), aspect: o.aspect || 1
      });
    }
  }

  // Smoke / mist puffs in normal blending.
  function mist(x, y, z, n, o) {
    o = o || {};
    n = FX.vfx.q(n);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * (o.radius || 1);
      const c = o.color || [0.82, 0.86, 0.88];
      sprite(pick(o.tex || ['smoke_01', 'smoke_05', 'smoke_07_strong']), x + Math.cos(a) * r, y + rnd(-0.2, 0.4), z + Math.sin(a) * r, {
        blend: 'normal', vx: rnd(-0.7, 0.7) + (o.drift ? o.drift.x : 0), vy: rnd(0.5, 1.4) + (o.rise || 0), vz: rnd(-0.7, 0.7) + (o.drift ? o.drift.z : 0),
        drag: 0.9, life: o.life ? rnd(o.life[0], o.life[1]) : rnd(0.6, 1.2),
        s0: o.size ? rnd(o.size[0], o.size[1]) : rnd(0.6, 1.1), s1: o.size1 === undefined ? 1.7 : o.size1,
        c0: rgba(c, o.alpha === undefined ? 0.5 : o.alpha), c1: rgba(c, 0), rotV: rnd(-0.8, 0.8)
      });
    }
  }

  function throttle(key, dt, interval) {
    const v = (FX.acc[key] || 0) - dt;
    if (v > 0) { FX.acc[key] = v; return false; }
    FX.acc[key] = interval;
    return true;
  }

  // ------------------------------------------------------------ spell profile
  function sources(spell) {
    const d = spell && spell.derivedFrom;
    if (!Array.isArray(d)) return [];
    return d.filter((id) => typeof id === 'string' && M.SPELLS[id]);
  }
  // Elements shown by a spell: its own, then those of its two source spells
  // (recipes mix their ingredients, generic fusions their two elements).
  function elementsOf(spell) {
    const out = [];
    const add = (e) => { if (e && EL[e] && out.indexOf(e) < 0) out.push(e); };
    add(spell.element);
    for (const id of sources(spell)) add(M.SPELLS[id].element);
    if (!out.length) out.push('arcane');
    return out;
  }
  function has(spell, ids) {
    if (spell.id && ids.indexOf(spell.id) >= 0) return true;
    const src = sources(spell);
    for (const id of src) if (ids.indexOf(id) >= 0) return true;
    return false;
  }
  FX.profile = function (spell) {
    const els = elementsOf(spell);
    return {
      el: els[0], sec: els[1] || null, elements: els, form: spell.form || 'self',
      radius: spell.radius || 1.5, range: spell.range || 12, duration: spell.duration || 0,
      power: spell.power || 0, status: spell.status && (spell.status.id || spell.status)
    };
  };
  FX.elementsOf = elementsOf;
  FX.has = has;

  // ------------------------------------------------------------ hand / cast flash
  // Palm motes travel inward during preparation. The caller rate-limits this
  // per hand so frame rate does not change particle density.
  FX.chargeHand = function (spell, pos, intensity, phase) {
    if (!FX.ready()) return;
    const P = FX.profile(spell), E = EL[P.el], n = FX.vfx.q(3);
    const radius = 0.18 + (1 - intensity * 0.45) * 0.22;
    for (let i = 0; i < n; i++) {
      const a = phase + i * Math.PI * 2 / n;
      const dx = Math.cos(a) * radius, dy = Math.sin(a * 1.7) * radius * 0.65, dz = Math.sin(a) * radius;
      const c = pick(E.col);
      sprite(i === 0 ? E.hot : pick(E.tex), pos.x + dx, pos.y + dy, pos.z + dz, {
        blend: E.blend === 'normal' ? 'add' : E.blend,
        vx: -dx * 4, vy: -dy * 4, vz: -dz * 4, life: 0.22,
        s0: 0.07 + intensity * 0.065, s1: 0.025, c0: rgba(c, 0.8), rotV: 3
      });
    }
  };

  // Overlapping short-lived sprites keep a visible core in the charging palm.
  FX.chargeCore = function (spell, pos, intensity, phase) {
    if (!FX.ready()) return;
    const P = FX.profile(spell), E = EL[P.el], size = 0.16 + intensity * 0.28;
    sprite(E.core, pos.x, pos.y + 0.07, pos.z, {
      blend: E.blend === 'normal' ? 'add' : E.blend,
      life: 0.12, s0: size, s1: size * 0.9, c0: rgba(E.col[0], 0.95), rotV: 1.5
    });
    sprite(E.hot, pos.x, pos.y + 0.07, pos.z, {
      blend: 'add', life: 0.1, s0: size * 0.48, s1: size * 0.4,
      c0: [1, 0.92, 0.72, 0.9], rotV: phase
    });
  };

  FX.castFlash = function (spell, origin, dir) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const hx = origin.x + dir.x * 0.08, hy = origin.y + dir.y * 0.08, hz = origin.z + dir.z * 0.08;
    const E = EL[P.el];
    sprite(E.hot, hx, hy, hz, {
      s0: 0.5, s1: 0.12, life: 0.18, c0: rgba(pick(E.col), 0.95), rotV: 4, blend: E.blend === 'normal' ? 'add' : E.blend
    });
    jet(P.el, hx, hy, hz, dir, 5, { speed: [2.5, 5.5], life: [0.16, 0.3], size: [0.14, 0.28], size1: 0.03, angle: 0.5, hotMix: 1, gravity: -1 });
    if (P.sec) jet(P.sec, hx, hy, hz, dir, 3, { speed: [2, 4.5], life: [0.16, 0.3], size: [0.12, 0.24], size1: 0.03, angle: 0.6, hotMix: 1, gravity: -1 });
    // Utility seals and sensing spells leave a brief circular glyph at release.
    if (spell.effect && ['seal', 'unseal', 'scan', 'items', 'rocks', 'heal', 'antidote'].includes(spell.effect)) {
      ring(P.el, hx, hy, hz, 0.12, 0.85, 0.38, {
        flat: false, lift: 0, tex: P.el === 'light' ? 'circle_01' : 'symbol_02',
        alpha: 0.72, rotV: 2.4
      });
    }

  };

  // ------------------------------------------------------------ projectiles
  FX.projectileStart = function (spell, origin, dir) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const hx = origin.x + dir.x * 0.12, hy = origin.y + dir.y * 0.12, hz = origin.z + dir.z * 0.12;
    // a launch puff shaped by the spell's own kind
    if (has(spell, ['fireball'])) {
      jet('fire', hx, hy, hz, dir, 7, { speed: [3, 7], life: [0.22, 0.4], size: [0.3, 0.6], size1: 0.1, angle: 0.55, gravity: -1 });
      jet('fire', hx, hy, hz, dir, 6, { speed: [4, 9], life: [0.2, 0.35], size: [0.14, 0.26], size1: 0.02, angle: 0.4, hotMix: 1 });
    } else if (has(spell, ['frostshard'])) {
      jet('water', hx, hy, hz, dir, 8, { speed: [4, 9], life: [0.2, 0.4], size: [0.2, 0.4], size1: 0.04, angle: 0.3, hotMix: 0.6, gravity: -1.5 });
      ring('water', hx, hy - 0.02, hz, 0.15, 0.7, 0.3, { flat: false, alpha: 0.6 });
    } else if (has(spell, ['ember'])) {
      jet(P.el, hx, hy, hz, dir, 6, { speed: [3, 7], life: [0.18, 0.32], size: [0.14, 0.3], size1: 0.03, angle: 0.4, hotMix: 1 });
    } else if (has(spell, ['judradjim'])) {
      // Judradjim: a hard white-blue snap at the palm, forks of light leaping off
      sprite('flare_01', hx, hy, hz, { s0: 0.85, s1: 0.2, life: 0.16, c0: [0.92, 0.96, 1, 0.95], c1: [0.5, 0.62, 1, 0] });
      for (let i = 0; i < 2; i++) {
        sprite(pick(['slash_01', 'slash_03', 'spark_05']), hx, hy, hz, {
          s0: rnd(0.5, 0.8), s1: 0.1, life: rnd(0.1, 0.18), c0: [0.86, 0.92, 1, 0.9], rot: rnd(-1, 1), rotV: rnd(-8, 8)
        });
      }
      jet('storm', hx, hy, hz, dir, 6, { speed: [5, 11], life: [0.14, 0.26], size: [0.16, 0.3], size1: 0.03, angle: 0.3, hotMix: 1 });
    } else {
      // generic / fused projectile: primary and secondary motifs together
      jet(P.el, hx, hy, hz, dir, 7, { speed: [3, 7], life: [0.2, 0.4], size: [0.22, 0.45], size1: 0.06, angle: 0.45, gravity: -1 });
      if (P.sec) jet(P.sec, hx, hy, hz, dir, 5, { speed: [3, 7], life: [0.2, 0.4], size: [0.2, 0.4], size1: 0.06, angle: 0.5, gravity: -1 });
    }
    // glow at the hand
    sprite(EL[P.el].hot, hx, hy, hz, { s0: 0.7, s1: 0.15, life: 0.16, c0: rgba(pick(EL[P.el].col), 0.95), rotV: 3 });
  };

  FX.projectileTrail = function (spell, x, y, z, dt, vel, age, uid) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    // uid keeps each bolt of a volley on its own throttle clock
    const k = 'trail:' + spell.id + (uid ? ':' + uid : '');
    const vx = vel ? vel.x : 0, vy = vel ? vel.y : 0, vz = vel ? vel.z : 0;
    const back = { x: -vx, y: -vy, z: -vz };

    if (has(spell, ['judradjim'])) {
      // Judradjim: a hard white dart of lightning, small forks shedding behind
      sprite('spark_05', x, y, z, { s0: 0.62, s1: 0.42, life: 0.06, c0: [0.96, 0.98, 1, 1], c1: [0.55, 0.68, 1, 0], rot: Math.random() * 6.28 });
      sprite('flare_01', x, y, z, { s0: 0.5, s1: 0.2, life: 0.08, c0: [0.8, 0.88, 1, 0.75], c1: [0.45, 0.58, 1, 0] });
      if (throttle(k + ':c', dt, 0.018)) {
        sprite('slash_03', x, y, z, {
          s0: rnd(0.35, 0.6), s1: 0.08, life: rnd(0.09, 0.16), c0: [0.82, 0.9, 1, 0.9], c1: [0.5, 0.62, 1, 0],
          rot: Math.atan2(vy, Math.hypot(vx, vz)) + rnd(-0.5, 0.5), rotV: rnd(-6, 6)
        });
        for (let i = 0; i < 2; i++) {
          sprite(Math.random() < 0.5 ? 'spark_01' : 'spark_02', x + rnd(-0.08, 0.08), y + rnd(-0.08, 0.08), z + rnd(-0.08, 0.08), {
            vx: -vx * 0.08 + rnd(-2.4, 2.4), vy: rnd(-1.6, 2.0), vz: -vz * 0.08 + rnd(-2.4, 2.4),
            drag: 2.2, life: rnd(0.12, 0.24), s0: rnd(0.12, 0.24), s1: 0.02,
            c0: rgba(Math.random() < 0.5 ? [0.94, 0.97, 1] : [0.62, 0.74, 1], 0.95), rotV: rnd(-8, 8)
          });
        }
      }
      return;
    }

    if (has(spell, ['ember'])) {
      // Ember: a small hot core, quick snapping sparks, almost no smoke
      sprite('spark_05', x, y, z, { s0: 0.42, s1: 0.34, life: 0.07, c0: [1, 0.86, 0.5, 1], c1: [1, 0.4, 0.1, 0], rot: Math.random() * 6.28 });
      if (throttle(k + ':c', dt, 0.016)) {
        for (let i = 0; i < 2; i++) {
          sprite(Math.random() < 0.5 ? 'spark_02' : 'spark_01', x + rnd(-0.06, 0.06), y + rnd(-0.06, 0.06), z + rnd(-0.06, 0.06), {
            vx: -vx * 0.12 + rnd(-1.2, 1.2), vy: rnd(0.2, 1.8), vz: -vz * 0.12 + rnd(-1.2, 1.2),
            ay: -3.5, drag: 1.2, life: rnd(0.22, 0.42), s0: rnd(0.1, 0.2), s1: 0.02,
            c0: rgba(Math.random() < 0.5 ? [1, 0.68, 0.25] : [1, 0.42, 0.12], 1), rotV: rnd(-6, 6)
          });
        }
      }
      if (throttle(k + ':f', dt, 0.055)) {
        sprite('flame_04', x, y, z, {
          vx: -vx * 0.05 + rnd(-0.4, 0.4), vy: rnd(0.3, 0.9), vz: -vz * 0.05 + rnd(-0.4, 0.4),
          drag: 1.8, life: 0.22, s0: 0.26, s1: 0.04, c0: [1, 0.52, 0.16, 0.8], rotV: rnd(-3, 3)
        });
      }
      return;
    }

    if (has(spell, ['fireball'])) {
      // Fireball: rolling ball of flame with a thick rolling trail and sparks
      const rot = (age || 0) * 7.5;
      sprite(Math.random() < 0.5 ? 'flame_02' : 'fire_01', x, y, z, { s0: 0.95, s1: 0.8, life: 0.08, c0: [1, 0.62, 0.22, 1], rot, rotV: 4 });
      sprite('spark_05', x, y, z, { s0: 0.55, s1: 0.42, life: 0.07, c0: [1, 0.92, 0.62, 1], rot: -rot });
      if (throttle(k + ':t', dt, 0.022)) {
        const n = 2;
        for (let i = 0; i < n; i++) {
          sprite(pick(['flame_01', 'flame_04', 'flame_05', 'flame_06']), x + rnd(-0.16, 0.16), y + rnd(-0.12, 0.16), z + rnd(-0.16, 0.16), {
            vx: -vx * 0.14 + rnd(-0.8, 0.8), vy: rnd(0.2, 1.4), vz: -vz * 0.14 + rnd(-0.8, 0.8),
            drag: 1.6, life: rnd(0.3, 0.55), s0: rnd(0.42, 0.68), s1: 0.1, c0: rgba(pick(EL.fire.col), 0.9), rotV: rnd(-2.5, 2.5)
          });
        }
      }
      if (throttle(k + ':s', dt, 0.03)) {
        for (let i = 0; i < 2; i++) {
          sprite(Math.random() < 0.6 ? 'spark_02' : 'spark_01', x + rnd(-0.2, 0.2), y + rnd(-0.2, 0.2), z + rnd(-0.2, 0.2), {
            vx: -vx * 0.1 + rnd(-2, 2), vy: rnd(0.4, 2.6), vz: -vz * 0.1 + rnd(-2, 2),
            ay: -3, drag: 1, life: rnd(0.3, 0.6), s0: rnd(0.12, 0.26), s1: 0.02,
            c0: rgba(Math.random() < 0.5 ? [1, 0.8, 0.4] : [1, 0.45, 0.14], 1), rotV: rnd(-8, 8)
          });
        }
      }
      if (throttle(k + ':m', dt, 0.085)) {
        mist(x, y + 0.1, z, 1, { radius: 0.2, size: [0.45, 0.65], size1: 1.5, life: [0.45, 0.8], color: [0.32, 0.28, 0.26], alpha: 0.28 });
      }
      return;
    }

    if (has(spell, ['frostshard'])) {
      // Frost Shard: a needle of cold — sharp glint, crystal slivers, cold vapour
      const rot = Math.random() * 6.28;
      sprite('spark_05', x, y, z, { s0: 0.46, s1: 0.38, life: 0.07, c0: [0.9, 0.98, 1, 1], c1: [0.4, 0.7, 1, 0] });
      sprite('slash_01', x, y, z, { s0: 0.62, s1: 0.5, life: 0.06, c0: [0.72, 0.9, 1, 0.9], rot: rot * 0.2, rotV: 9 });
      if (throttle(k + ':t', dt, 0.02)) {
        for (let i = 0; i < 2; i++) {
          sprite(pick(['star_03', 'slash_03', 'slash_01']), x + rnd(-0.12, 0.12), y + rnd(-0.12, 0.12), z + rnd(-0.12, 0.12), {
            vx: -vx * 0.1 + rnd(-1.6, 1.6), vy: rnd(-0.6, 1.8), vz: -vz * 0.1 + rnd(-1.6, 1.6),
            ay: -1.6, drag: 1.5, life: rnd(0.25, 0.5), s0: rnd(0.16, 0.32), s1: 0.03,
            c0: rgba(pick(EL.water.col), 0.95), rotV: rnd(-5, 5)
          });
        }
      }
      if (throttle(k + ':v', dt, 0.05)) {
        sprite('smoke_05', x, y, z, {
          vx: rnd(-0.3, 0.3), vy: rnd(0.1, 0.5), vz: rnd(-0.3, 0.3), drag: 1.2,
          life: 0.5, s0: 0.36, s1: 0.9, c0: [0.68, 0.86, 1, 0.32], c1: [0.6, 0.8, 1, 0], rotV: rnd(-1, 1)
        });
      }
      return;
    }

    // generic / fused projectile: a bright core plus trails of both elements
    const E = EL[P.el];
    const rot = (age || 0) * 6;
    sprite(E.core, x, y, z, { s0: 0.72, s1: 0.56, life: 0.08, c0: rgba(pick(E.col), 1), rot, rotV: 5, blend: 'add' });
    sprite(E.hot, x, y, z, { s0: 0.42, s1: 0.3, life: 0.07, c0: rgba(pick(E.col), 0.95), rot: -rot });
    if (throttle(k + ':t', dt, 0.024)) {
      for (let i = 0; i < 2; i++) {
        const key = (P.sec && i === 1) ? P.sec : P.el;
        const EE = EL[key];
        sprite(pick(EE.tex), x + rnd(-0.1, 0.1), y + rnd(-0.1, 0.1), z + rnd(-0.1, 0.1), {
          blend: EE.blend, vx: -vx * 0.1 + rnd(-0.9, 0.9), vy: rnd(-0.1, 1.2), vz: -vz * 0.1 + rnd(-0.9, 0.9),
          ay: key === 'earth' ? -2.6 : -0.9, drag: 1.5, life: rnd(0.26, 0.5), s0: rnd(0.26, 0.5), s1: 0.07,
          c0: rgba(pick(EE.col), 0.9), rotV: rnd(-3, 3)
        });
      }
      if (P.sec && Math.random() < 0.5) {
        sprite(EL[P.sec].hot, x, y, z, {
          vx: rnd(-1.5, 1.5), vy: rnd(0, 1.8), vz: rnd(-1.5, 1.5), ay: -2.5, drag: 1.2,
          life: rnd(0.25, 0.5), s0: rnd(0.12, 0.22), s1: 0.02, c0: rgba(pick(EL[P.sec].col), 1), rotV: rnd(-6, 6)
        });
      }
    }
  };

  // ------------------------------------------------------------ impact
  // kind-specific impact shapes; generic falls back to the element motif.
  FX.impact = function (spell, x, y, z, radius) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const R = Math.max(0.8, radius || 1.5);
    const gy = FX.heightAt ? FX.heightAt(x, z) : null;

    if (has(spell, ['ember'])) {
      // Ember: tight snapping pop of sparks, no rolling fireball
      burst('fire', x, y, z, 12, { hotMix: 0.92, speed: [2.5, 6.5], life: [0.22, 0.45], size: [0.12, 0.26], gravity: -3.2, drag: 1.8, bias: 0.2 });
      burst('fire', x, y, z, 4, { tex: ['flame_04', 'flame_05'], speed: [1, 2.4], life: [0.2, 0.35], size: [0.24, 0.4], size1: 0.06, gravity: 0.6, blend: 'add' });
      ring('fire', x, gy === null ? y : gy, z, R * 0.3, R * 1.15, 0.28, { alpha: 0.5, lift: 0.12 });
      sprite('spark_05', x, y, z, { s0: 0.9, s1: 1.7, life: 0.16, c0: [1, 0.88, 0.55, 0.95], c1: [1, 0.4, 0.1, 0] });
      return;
    }

    if (has(spell, ['fireball'])) {
      // Fireball: rolling burst — flame cloud, ember spray, dust ring, smoke
      burst('fire', x, y, z, 11, { tex: ['flame_01', 'flame_02', 'flame_05', 'flame_06'], hotMix: 0, speed: [1.2, 4.4], life: [0.4, 0.78], size: [0.7, 1.5], size1: 0.12, gravity: 1.1, drag: 1.9, bias: 0.45, blend: 'add', raw: false });
      burst('fire', x, y, z, 18, { hotMix: 1, speed: [4, 10], life: [0.3, 0.65], size: [0.14, 0.3], gravity: -3.4, drag: 1.4, bias: 0.35 });
      sprite('flare_01', x, y, z, { s0: 1.2, s1: 3.6 + R * 0.5, life: 0.2, c0: [1, 0.82, 0.5, 0.95], c1: [1, 0.35, 0.08, 0] });
      sprite('fire_01', x, y, z, { s0: 1.1, s1: 2.4 + R * 0.35, life: 0.3, c0: [1, 0.6, 0.2, 0.9], c1: [0.9, 0.2, 0.05, 0], rotV: 3 });
      ring('fire', x, gy === null ? y : gy, z, R * 0.35, R * 1.25, 0.5, { alpha: 0.72, lift: 0.14, ease: 0.55 });
      mist(x, y + 0.3, z, 4, { radius: R * 0.45, size: [0.8, 1.3], size1: 2.2, life: [0.7, 1.3], color: [0.26, 0.23, 0.22], alpha: 0.34, rise: 0.6 });
      return;
    }

    if (has(spell, ['frostshard'])) {
      // Frost Shard: crystalline shards and a cold ring, frost mist, no fire
      burst('water', x, y, z, 12, { hotMix: 0.1, speed: [4, 8.5], life: [0.32, 0.62], size: [0.22, 0.44], gravity: -1.8, drag: 2.2, bias: 0.15, tex: ['star_03', 'slash_01', 'slash_03'] });
      burst('water', x, y, z, 8, { hotMix: 1, speed: [2.5, 6], life: [0.25, 0.5], size: [0.12, 0.24], gravity: -2.4, drag: 1.6 });
      sprite('spark_05', x, y, z, { s0: 0.8, s1: 1.8, life: 0.2, c0: [0.88, 0.97, 1, 0.95], c1: [0.4, 0.7, 1, 0] });
      ring('water', x, gy === null ? y : gy, z, R * 0.3, R * 1.2, 0.42, { alpha: 0.7, lift: 0.13, tex: 'circle_04' });
      burst('water', x, y + 0.1, z, 8, { hotMix: 0, speed: [1.6, 3.4], life: [0.45, 0.9], size: [0.18, 0.34], gravity: -0.8, drag: 1.8, tex: ['star_08'], elev: 1.2, bias: 0.5 });
      mist(x, y + 0.2, z, 3, { radius: R * 0.5, size: [0.5, 0.9], size1: 1.6, life: [0.5, 0.9], color: [0.7, 0.86, 1], alpha: 0.3 });
      return;
    }

    if (has(spell, ['judradjim'])) {
      // Judradjim: a bright star-crack with forked streaks thrown outward
      burst('storm', x, y, z, 10, { tex: ['slash_01', 'slash_03', 'spark_05'], hotMix: 0.8, speed: [4, 9.5], life: [0.2, 0.42], size: [0.3, 0.62], gravity: -1.6, drag: 2.0, bias: 0.2 });
      burst('storm', x, y, z, 10, { hotMix: 1, speed: [2.5, 6], life: [0.18, 0.36], size: [0.12, 0.24], gravity: -2.2, drag: 1.8, bias: 0.3 });
      sprite('flare_01', x, y, z, { s0: 1.0, s1: 2.2 + R * 0.3, life: 0.16, c0: [0.95, 0.97, 1, 0.95], c1: [0.5, 0.62, 1, 0] });
      ring('storm', x, gy === null ? y : gy, z, R * 0.25, R * 0.95, 0.34, { alpha: 0.7, lift: 0.12, tex: 'twirl_01', rotV: 4 });
      return;
    }

    // Generic / fused impact: primary motif plus (if fused) a beat of the secondary
    const mix = R > 2.4 ? 1 : 0.7;
    burst(P.el, x, y, z, Math.round((8 + R * 2.2) * mix), {
      hotMix: P.el === 'earth' ? 0.15 : 0.3, petal: P.el === 'plant', speed: [1.6, 4.5 + R * 0.5], life: [0.32, 0.72],
      size: [0.4 + R * 0.08, 0.85 + R * 0.12], size1: 0.1, gravity: P.el === 'earth' ? -3.4 : P.el === 'plant' ? -1.2 : -1.8, drag: 1.5, bias: 0.35
    });
    if (P.sec) burst(P.sec, x, y, z, Math.round(4 + R * 1.2), { petal: P.sec === 'plant', speed: [2, 5], life: [0.3, 0.6], size: [0.3, 0.7], size1: 0.1, gravity: -1.5, drag: 1.5, bias: 0.4 });
    sprite(EL[P.el].hot, x, y, z, { s0: 0.9, s1: 1.6 + R * 0.22, life: 0.2, c0: rgba(pick(EL[P.el].col), 0.9), c1: [1, 1, 1, 0], rotV: 5 });
    if (P.el !== 'earth' && P.el !== 'plant') ring(P.el, x, gy === null ? y : gy, z, R * 0.3, R * 1.18, 0.46, { alpha: 0.62, lift: 0.13, ease: 0.58 });
    if (P.el === 'earth') mist(x, y + 0.15, z, 3, { radius: R * 0.4, size: [0.5, 0.9], size1: 1.6, life: [0.5, 1.0], color: [0.62, 0.52, 0.4], alpha: 0.36 });
    if (P.el === 'wind' && P.sec) ring(P.el, x, gy === null ? y : gy, z, R * 0.3, R * 1.3, 0.5, { alpha: 0.5, lift: 0.11, tex: 'twirl_02', rotV: 2 });
  };

  // Surface reactions get their own small display instead of spheres.
  FX.reaction = function (kind, x, y, z) {
    if (!FX.ready()) return;
    const gy = FX.heightAt ? FX.heightAt(x, z) : y;
    if (kind === 'steam') {
      mist(x, gy + 0.3, z, 6, { radius: 1.4, size: [0.9, 1.6], size1: 2.4, life: [0.9, 1.6], color: [0.9, 0.92, 0.94], alpha: 0.5, rise: 1.2 });
    } else if (kind === 'ignite' || kind === 'scorch') {
      burst('fire', x, gy + 0.2, z, 6, { speed: [0.6, 2.2], life: [0.4, 0.8], size: [0.35, 0.7], gravity: 0.8, bias: 0.6, drag: 1.4 });
    } else if (kind === 'bloom') {
      burst('plant', x, gy + 0.15, z, 7, { petal: true, speed: [0.5, 1.8], life: [0.7, 1.4], size: [0.18, 0.36], gravity: -0.6, bias: 0.8, drag: 1.4, blend: 'add' });
    } else if (kind === 'ripple') {
      ring('water', x, gy, z, 0.4, 2.4, 0.7, { alpha: 0.5, lift: 0.08 });
    } else if (kind === 'sway' || kind === 'gleam') {
      ring('light', x, gy, z, 0.4, 2.2, 0.6, { alpha: 0.4, lift: 0.08 });
    } else if (kind === 'soak' || kind === 'damp') {
      burst('water', x, gy + 0.2, z, 5, { speed: [0.8, 2.2], life: [0.3, 0.6], size: [0.14, 0.26], gravity: -4, bias: 0.7, hotMix: 0.7 });
    } else if (kind === 'raise' || kind === 'mound' || kind === 'crack') {
      burst('earth', x, gy + 0.15, z, 6, { speed: [1, 2.8], life: [0.4, 0.8], size: [0.3, 0.6], gravity: -4, bias: 0.8, hotMix: 0.1 });
    }
  };

  // small scattering of motes / leaves / petals after a surface reaction
  FX.scatter = function (spell, x, y, z, radius, gentle) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const gy = FX.heightAt ? FX.heightAt(x, z) : y;
    const n = gentle ? 7 : 9;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const key = gentle ? 'plant' : P.el;
      const E = EL[key];
      const tex = gentle && Math.random() < 0.45 ? pick(['star_01', 'effect_02', 'dirt_01']) : pick(E.tex);
      const c = gentle && Math.random() < 0.45 ? pick(EL.plant.petal) : pick(E.col);
      sprite(tex, px, gy + 0.12, pz, {
        blend: gentle ? 'add' : E.blend,
        vx: rnd(-0.4, 0.4), vy: rnd(1.2, 2.8), vz: rnd(-0.4, 0.4), ay: -3.2, drag: 0.8,
        life: rnd(0.7, 1.2), s0: rnd(0.14, 0.3), s1: 0.03, c0: rgba(c, 0.95), rotV: rnd(-3, 3)
      });
    }
  };

  // ------------------------------------------------------------ ground helpers
  function gyAt(x, z, fallback) {
    if (FX.heightAt) {
      const h = FX.heightAt(x, z);
      if (Number.isFinite(h)) return h;
    }
    return fallback;
  }
  function playerPos() {
    if (FX.playerPos) {
      const p = FX.playerPos();
      if (p) return p;
    }
    return null;
  }
  // Where a ray from the eye meets the ground (for ground pools / fire rings).
  function groundHit(origin, dir, range) {
    if (!FX.heightAt) return { x: origin.x + dir.x * range, y: origin.y + dir.y * range - 0.4, z: origin.z + dir.z * range, hit: false };
    for (let d = 0.8; d <= range; d += 0.4) {
      const x = origin.x + dir.x * d, y = origin.y + dir.y * d, z = origin.z + dir.z * d;
      const h = FX.heightAt(x, z);
      if (y <= h + 0.15) return { x, y: h, z, hit: true, dist: d };
    }
    return { x: origin.x + dir.x * range, y: origin.y + dir.y * range - 0.4, z: origin.z + dir.z * range, hit: false };
  }

  // ------------------------------------------------------------ cone spells
  FX.cone = function (spell, origin, dir, range, half) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const startX = origin.x + dir.x * 0.5, startY = origin.y - 0.22 + dir.y * 0.5, startZ = origin.z + dir.z * 0.5;
    const flat = new (FX.pc ? FX.pc.Vec3 : Object)(dir.x, 0, dir.z);
    const fl = Math.hypot(flat.x, flat.z) || 1;
    const fdx = flat.x / fl, fdz = flat.z / fl;
    const midX = origin.x + fdx * range * 0.55, midZ = origin.z + fdz * range * 0.55;
    const midY = gyAt(midX, midZ, origin.y - 1.6);

    if (has(spell, ['waldgose'])) {
      // Waldgose: a howling tornado funnel — stacked spinning rings and torn streaks
      for (let i = 0; i < 3; i++) {
        const d = range * (0.22 + i * 0.24);
        ring('wind', origin.x + fdx * d, gyAt(origin.x + fdx * d, origin.z + fdz * d, origin.y - 1.6) + 0.15 + i * 0.25, origin.z + fdz * d,
          0.5 + i * 0.25, half * (0.85 + i * 0.2), 0.55 + i * 0.1,
          { alpha: 0.46 - i * 0.06, lift: 0.06, tex: i % 2 ? 'twirl_01' : 'twirl_02', rotV: i % 2 ? -4 : 4, flat: false });
      }
      jet('wind', startX, startY, startZ, dir, 14, { hotMix: 0.3, speed: [12, 24], life: [0.4, 0.72], size: [0.5, 1.15], size1: 0.12, angle: 0.34, gravity: 0.9, drag: 1.4, alpha: 0.66, aspect: 1.7 });
      FX.emitter(0.62, (dt, k) => {
        if (!throttle('cone:waldgose', dt, 0.024)) return;
        const fade = 1 - k * 0.55;
        for (let i = 0; i < 2; i++) {
          const along = rnd(1.5, range * 0.95);
          const side = rnd(-half * 0.95, half * 0.95);
          const px = origin.x + fdx * along - fdz * side, pz = origin.z + fdz * along + fdx * side;
          const gy = gyAt(px, pz, origin.y - 1.6);
          sprite(pick(['twirl_01', 'twirl_02', 'trace_04', 'trace_06']), px, gy + rnd(0.2, 2.4), pz, {
            vx: fdx * rnd(7, 14) - fdz * rnd(-5, 5), vy: rnd(0.8, 2.6), vz: fdz * rnd(7, 14) + fdx * rnd(-5, 5),
            drag: 1.1, life: rnd(0.32, 0.6), s0: rnd(0.5, 1.05), s1: 0.12,
            c0: [0.8, 0.95, 0.9, 0.62 * fade], c1: [0.6, 0.86, 0.82, 0], rotV: rnd(-5, 5), aspect: 1.4
          });
        }
        if (throttle('cone:waldgose:ring', dt, 0.16)) {
          const d = range * rnd(0.3, 0.8);
          ring('wind', origin.x + fdx * d, gyAt(origin.x + fdx * d, origin.z + fdz * d, origin.y - 1.6) + 0.2, origin.z + fdz * d,
            0.4, half * rnd(0.7, 1.0), 0.5, { alpha: 0.4 * fade, lift: 0.08, tex: 'twirl_02', rotV: rnd(-4, 4), flat: false });
        }
      });
      return;
    }

    if (has(spell, ['daosdorg']) || has(spell, ['vollzanbel'])) {
      // Vollzanbel / Daosdorg: hellfire rolling out in a wide burning wave
      const hell = has(spell, ['daosdorg']);
      ring('fire', midX, midY, midZ, 0.6, half * 1.25, 0.55, { alpha: 0.62, lift: 0.14, tex: 'circle_02', rotV: 2 });
      ring('fire', midX, midY + 0.05, midZ, 0.4, half * 0.9, 0.5, { alpha: 0.5, lift: 0.1, tex: 'twirl_01', rotV: -3 });
      burst('fire', midX, midY + 0.5, midZ, 12, {
        tex: ['flame_01', 'flame_02', 'flame_05', 'flame_06'], hotMix: 0, speed: [2.2, 6.2], life: [0.42, 0.8],
        size: [0.7, 1.5], size1: 0.14, gravity: 1.4, drag: 1.7, bias: 0.45, alpha: 0.92
      });
      jet('fire', startX, startY, startZ, dir, 16, { hotMix: 0.85, speed: [11, 22], life: [0.38, 0.72], size: [0.4, 0.9], size1: 0.1, angle: 0.36, gravity: 1.1, drag: 1.3 });
      mist(midX, midY + 0.8, midZ, hell ? 4 : 3, { radius: half * 0.5, size: [0.8, 1.3], size1: 2.2, life: [0.7, 1.2], color: [0.36, 0.12, 0.08], alpha: 0.36, rise: 0.9 });
      FX.emitter(hell ? 0.4 : 0.3, (dt, k) => {
        if (!throttle('cone:hell', dt, 0.028)) return;
        const fade = 1 - k * 0.5;
        jet('fire', startX, startY, startZ, dir, 4, { tex: ['flame_01', 'flame_02', 'flame_05', 'flame_06'], hotMix: 0.15, speed: [8, 17], life: [0.34, 0.62], size: [0.45, 1.05], size1: 0.12, angle: 0.4, gravity: 1.3, drag: 1.4, dist: k * 2.2, alpha: 0.9 * fade });
        jet('fire', startX, startY, startZ, dir, 3, { hotMix: 1, speed: [11, 21], life: [0.28, 0.52], size: [0.16, 0.32], size1: 0.04, angle: 0.4, gravity: -1.2, drag: 1.2, dist: k * 2.0, alpha: 0.9 * fade });
        if (throttle('cone:hell:ring', dt, 0.12)) {
          const d = range * rnd(0.25, 0.75);
          ring('fire', origin.x + fdx * d, gyAt(origin.x + fdx * d, origin.z + fdz * d, origin.y - 1.6) + 0.2, origin.z + fdz * d,
            0.4, half * rnd(0.6, 0.95), 0.5, { alpha: 0.46 * fade, lift: 0.1, tex: 'circle_02' });
        }
      });
      return;
    }

    if (has(spell, ['emberswarm'])) {
      // Ember Swarm: a cloud of live sparks thrown on the wind
      jet('fire', startX, startY, startZ, dir, 16, { hotMix: 1, speed: [9, 19], life: [0.45, 0.9], size: [0.16, 0.34], size1: 0.04, angle: 0.42, gravity: -1.6, drag: 1.2 });
      ring('fire', midX, midY, midZ, 0.5, half * 1.15, 0.55, { alpha: 0.45, lift: 0.14, tex: 'twirl_01', rotV: 2.4 });
      FX.emitter(0.34, (dt, k) => {
        if (!throttle('cone:emberswarm', dt, 0.02)) return;
        const fade = 1 - k * 0.6;
        jet('fire', startX, startY, startZ, dir, 5, { hotMix: 0.9, speed: [8, 18], life: [0.4, 0.85], size: [0.14, 0.3], size1: 0.03, angle: 0.46, gravity: -1.2, drag: 1.1, dist: k * 2.2, alpha: fade });
        if (Math.random() < 0.5) jet('fire', startX, startY, startZ, dir, 1, { tex: ['flame_04', 'flame_06'], hotMix: 0, speed: [5, 10], life: [0.3, 0.55], size: [0.3, 0.5], size1: 0.08, angle: 0.5, gravity: 0.6, drag: 1.4, dist: k * 2 });
      });
      return;
    }

    if (has(spell, ['sleet'])) {
      // Sleet: shards of freezing rain driven sideways (wind + water)
      ring('water', midX, midY, midZ, 0.6, half * 1.2, 0.55, { alpha: 0.55, lift: 0.14, tex: 'circle_04' });
      burst('wind', origin.x + fdx * range * 0.4, origin.y - 0.6, origin.z + fdz * range * 0.4, 8, {
        tex: ['twirl_02', 'trace_06', 'trace_04'], speed: [4, 9], life: [0.35, 0.6], size: [0.4, 0.8], size1: 0.1, gravity: 0.2, drag: 1.2, alpha: 0.6, bias: 0.1, elev: 0.4
      });
      FX.emitter(0.5, (dt, k) => {
        if (!throttle('cone:sleet', dt, 0.024)) return;
        const spread = 0.5;
        for (let i = 0; i < 4; i++) {
          const along = rnd(1.5, range * 0.9);
          const side = rnd(-half * 0.85, half * 0.85);
          const px = origin.x + fdx * along - fdz * side, pz = origin.z + fdz * along + fdx * side;
          const py = origin.y - 0.3 + rnd(0.2, 2.2);
          if (i < 2) {
            // freezing wind streaks
            sprite(pick(['twirl_02', 'trace_01', 'trace_06']), px, py, pz, {
              vx: fdx * rnd(10, 17) - fdz * rnd(-2, 2), vy: rnd(-0.6, 0.9), vz: fdz * rnd(10, 17) + fdx * rnd(-2, 2),
              drag: 1.3, life: rnd(0.3, 0.55), s0: rnd(0.45, 0.85), s1: 0.1, c0: [0.78, 0.94, 1, 0.55], c1: [0.6, 0.82, 1, 0], rotV: rnd(-3, 3)
            });
          } else {
            // frozen rain / ice shards
            sprite(pick(['slash_01', 'slash_03', 'star_03', 'spark_05']), px, py, pz, {
              vx: fdx * rnd(4, 9) + spread * rnd(-3, 3), vy: rnd(0.4, 2.2), vz: fdz * rnd(4, 9) + spread * rnd(-3, 3),
              ay: -9, drag: 0.4, life: rnd(0.35, 0.6), s0: rnd(0.18, 0.36), s1: 0.04,
              c0: rgba(pick(EL.water.col), 0.95), rot: rnd(-0.5, 0.5), rotV: rnd(-6, 6), aspect: 0.45
            });
          }
        }
      });
      return;
    }

    if (has(spell, ['gust'])) {
      // Wind Gust: arcing streaks and swirls, thin and pale
      jet('wind', startX, startY, startZ, dir, 16, { hotMix: 0.25, speed: [10, 20], life: [0.3, 0.55], size: [0.45, 0.95], size1: 0.12, angle: 0.32, gravity: 0.6, drag: 1.5, alpha: 0.62, aspect: 1.5 });
      ring('wind', midX, midY, midZ, 0.6, half * 1.25, 0.55, { alpha: 0.42, lift: 0.13, tex: 'twirl_02', rotV: 3 });
      FX.emitter(0.3, (dt, k) => {
        if (!throttle('cone:gust', dt, 0.03)) return;
        jet('wind', startX, startY, startZ, dir, 3, { hotMix: 0.3, speed: [11, 21], life: [0.28, 0.5], size: [0.4, 0.85], size1: 0.1, angle: 0.34, gravity: 0.5, drag: 1.5, alpha: 0.55 * (1 - k * 0.5), aspect: 1.6, dist: k * 1.6 });
      });
      return;
    }

    // generic / fused cone: shapes from both elements, aimed along dir
    const E1 = EL[P.el], E2 = P.sec ? EL[P.sec] : null;
    const go = (key, n, o) => jet(key, startX, startY, startZ, dir, n, Object.assign({ gravity: key === 'earth' ? -2.8 : key === 'plant' ? -1 : 0.2, drag: 1.5, alpha: 0.82 }, o));
    go(P.el, 15, { speed: [8, 16], life: [0.38, 0.7], size: [0.42 + half * 0.04, 0.85 + half * 0.05], size1: 0.1, angle: 0.36, dist: half * 0.3 });
    if (E2) go(P.sec, 9, { speed: [7, 15], life: [0.36, 0.65], size: [0.36 + half * 0.04, 0.75 + half * 0.05], size1: 0.1, angle: 0.4, dist: half * 0.25 });
    ring(P.el, midX, midY, midZ, 0.5, half * 1.15, 0.5, { alpha: 0.48, lift: 0.13 });
    if (P.sec) ring(P.sec, midX, midY, midZ, 0.4, half * 0.95, 0.45, { alpha: 0.4, lift: 0.16, rotV: -2.2, tex: pick(RING_TEX[P.sec]) });
    FX.emitter(0.28, (dt, k) => {
      if (!throttle('cone:gen:' + spell.id, dt, 0.035)) return;
      go(P.el, 3, { speed: [9, 17], life: [0.32, 0.6], size: [0.4 + half * 0.04, 0.8 + half * 0.05], size1: 0.1, angle: 0.38, dist: k * 1.8, alpha: 0.75 * (1 - k * 0.4) });
      if (E2) go(P.sec, 2, { speed: [8, 15], life: [0.3, 0.55], size: [0.34 + half * 0.04, 0.7 + half * 0.05], size1: 0.1, angle: 0.4, dist: k * 1.5, alpha: 0.7 * (1 - k * 0.4) });
    });
  };

  // ------------------------------------------------------------ beam spells
  FX.beam = function (spell, origin, dir, range, radius) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const sx = origin.x + dir.x * 0.6, sy = origin.y - 0.2 + dir.y * 0.6, sz = origin.z + dir.z * 0.6;
    const end = groundHit(origin, dir, range);
    const flam = has(spell, ['flamethrower']) || (P.el === 'fire' && P.form === 'beam');
    const fx = { x: dir.x, y: dir.y, z: dir.z };

    if (flam) {
      // Flamethrower: a sustained roaring jet of flame, heat sparks and scorched smoke
      sprite('flare_01', sx, sy, sz, { s0: 0.9, s1: 0.5, life: 0.16, c0: [1, 0.8, 0.45, 0.95], c1: [1, 0.4, 0.1, 0], rotV: 5 });
      ring('fire', end.x, end.y, end.z, 0.3, Math.max(1.4, radius * 0.9), 0.5, { alpha: 0.6, lift: 0.12 });
      // flames crawling on the ground where the jet lands (only when it lands)
      if (end.hit) {
        FX.emitter(0.55, (dt, k) => {
          if (!throttle('beam:flameground', dt, 0.05)) return;
          burst('fire', end.x, end.y + 0.1, end.z, 2, { tex: ['flame_01', 'flame_04', 'flame_06'], hotMix: 0, speed: [0.4, 1.8], life: [0.3, 0.55], size: [0.5, 1.0], size1: 0.12, gravity: 1.4, bias: 0.7, drag: 1.6, raw: true });
        });
      }
      FX.emitter(0.5, (dt, k) => {
        const fade = (1 - k * 0.35);
        if (throttle('beam:flame', dt, 0.014)) {
          for (let i = 0; i < 3; i++) {
            const d0 = rnd(0.2, 1.4) + k * 1.2;
            const c = pick(EL.fire.col);
            sprite(pick(['flame_01', 'flame_02', 'flame_04', 'flame_05', 'flame_06', 'fire_01']), sx + dir.x * d0 + rnd(-0.14, 0.14), sy + dir.y * d0 + rnd(-0.14, 0.14), sz + dir.z * d0 + rnd(-0.14, 0.14), {
              vx: dir.x * rnd(13, 22) + rnd(-1.6, 1.6), vy: dir.y * rnd(13, 22) + rnd(-0.4, 1.8), vz: dir.z * rnd(13, 22) + rnd(-1.6, 1.6),
              ay: 0.9, drag: 1.7, life: rnd(0.32, 0.6), s0: rnd(0.34, 0.56), s1: rnd(0.95, 1.45),
              c0: rgba(c, 0.85 * fade), rotV: rnd(-2.5, 2.5), blend: 'add'
            });
          }
        }
        if (throttle('beam:spark', dt, 0.03)) {
          for (let i = 0; i < 2; i++) {
            sprite(pick(['spark_01', 'spark_02', 'spark_05']), sx + rnd(-0.15, 0.15), sy + rnd(-0.15, 0.15), sz + rnd(-0.15, 0.15), {
              vx: dir.x * rnd(18, 28) + rnd(-3, 3), vy: dir.y * rnd(18, 28) + rnd(0, 3), vz: dir.z * rnd(18, 28) + rnd(-3, 3),
              ay: -1.2, drag: 0.8, life: rnd(0.3, 0.55), s0: rnd(0.12, 0.24), s1: 0.02, c0: rgba([1, 0.76, 0.36], 1), rotV: rnd(-8, 8)
            });
          }
        }
        if (throttle('beam:smoke', dt, 0.09)) {
          sprite('smoke_05', end.x + rnd(-0.4, 0.4), end.y + rnd(0.4, 0.9), end.z + rnd(-0.4, 0.4), {
            vx: rnd(-0.4, 0.4), vy: rnd(0.7, 1.6), vz: rnd(-0.4, 0.4), drag: 1, life: 0.8,
            s0: 0.6, s1: 1.8, blend: 'normal', c0: [0.25, 0.22, 0.2, 0.3], c1: [0.25, 0.22, 0.2, 0], rotV: rnd(-1, 1)
          });
        }
      });
      // a bright heat flare at the mouth of the jet each splash
      ring('fire', sx, sy - 0.1, sz, 0.15, 0.6, 0.25, { flat: false, alpha: 0.6, tex: 'circle_02' });
      return;
    }

    if (has(spell, ['zoltraak'])) {
      // Zoltraak: a thin piercing lance — white-hot core, violet sheath, crackling motes
      const white = [0.96, 0.92, 1], violet = [0.62, 0.42, 1];
      // a small tight flash at the muzzle: it sits right in front of the first-person eye
      sprite('flare_01', sx, sy, sz, { s0: 0.62, s1: 0.24, life: 0.16, c0: [0.92, 0.86, 1, 0.9], c1: [0.5, 0.3, 1, 0], rotV: 6 });
      ring('arcane', sx + dir.x * 0.5, sy - 0.08 + dir.y * 0.5, sz + dir.z * 0.5, 0.08, 0.34, 0.24, { flat: false, alpha: 0.5, tex: 'circle_01', rotV: 4 });
      FX.emitter(0.5, (dt, k) => {
        const fade = 1 - k * 0.45;
        if (throttle('beam:zol', dt, 0.02)) {
          for (let i = 0; i < 4; i++) {
            const d0 = rnd(0.5, range);
            sprite(i % 2 ? 'spark_05' : 'slash_03', sx + dir.x * d0 + rnd(-0.12, 0.12), sy + dir.y * d0 + rnd(-0.12, 0.12), sz + dir.z * d0 + rnd(-0.12, 0.12), {
              s0: i % 2 ? 0.55 : 0.34, s1: 0.05, life: rnd(0.1, 0.2),
              rot: Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) + (i % 2 ? 0.6 : 0),
              c0: rgba(i % 2 ? white : violet, 0.85 * fade), rotV: rnd(-3, 3)
            });
          }
        }
        if (throttle('beam:zolj', dt, 0.035)) {
          jet('arcane', sx, sy, sz, fx, 2, { speed: [22, 32], life: [0.16, 0.28], size: [0.16, 0.3], size1: 0.02, angle: 0.05, gravity: 0, drag: 0.6, hotMix: 0.7, alpha: 0.8 * fade });
        }
      });
      if (end.hit) {
        ring('arcane', end.x, end.y, end.z, 0.2, Math.max(1.0, radius * 1.4), 0.4, { alpha: 0.65, lift: 0.1, tex: 'symbol_02' });
        burst('arcane', end.x, end.y + 0.2, end.z, 6, { speed: [2, 6], life: [0.2, 0.4], size: [0.18, 0.38], gravity: 0.4, bias: 0.45 });
      } else {
        sprite('flare_01', end.x, end.y, end.z, { s0: 0.5, s1: 1.9, life: 0.2, c0: [white[0], white[1], white[2], 0.9], c1: [0.5, 0.3, 1, 0], rotV: 4 });
      }
      return;
    }

    // Generic / fused beam: a lance of element light with drifting particles
    const E = EL[P.el];
    sprite(E.hot, sx, sy, sz, { s0: 1.0, s1: 0.45, life: 0.2, c0: rgba(pick(E.col), 0.95), rotV: 6 });
    FX.emitter(0.42, (dt, k) => {
      const fade = 1 - k * 0.5;
      if (throttle('beam:gen', dt, 0.03)) {
        jet(P.el, sx, sy, sz, fx, 4, { speed: [16, 26], life: [0.28, 0.5], size: [0.36, 0.64], size1: 0.12, angle: 0.08, gravity: 0.1, drag: 0.8, alpha: 0.8 * fade });
        if (P.sec) jet(P.sec, sx, sy, sz, fx, 2, { speed: [14, 24], life: [0.28, 0.5], size: [0.3, 0.56], size1: 0.1, angle: 0.12, gravity: 0.1, drag: 0.8, alpha: 0.75 * fade });
      }
      // core splashes along the ray so the beam reads as a continuous lance
      if (throttle('beam:core', dt, 0.02)) {
        for (let i = 0; i < 3; i++) {
          const d0 = range * ((i + Math.random()) / 3);
          sprite(E.core, sx + dir.x * d0, sy + dir.y * d0, sz + dir.z * d0, {
            s0: 0.5 + (i * 0.12), s1: 0.2, life: 0.09 + i * 0.02, c0: rgba(pick(E.col), 0.75 * fade), rotV: rnd(-4, 4)
          });
        }
      }
    });
    if (end.hit) ring(P.el, end.x, end.y, end.z, 0.3, Math.max(1.2, radius * 0.9), 0.45, { alpha: 0.55, lift: 0.12 });
    else sprite(E.hot, end.x, end.y, end.z, { s0: 0.8, s1: 2.2, life: 0.22, c0: rgba(pick(E.col), 0.9), rotV: 4 });
  };

  // ------------------------------------------------------------ field spells
  FX.field = function (spell, point, radius, duration) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const R = Math.max(1.2, radius || 4);
    const gy = gyAt(point.x, point.z, point.y);
    const x = point.x, z = point.z;
    const dur = Math.max(1, duration || 0) > 0 ? (duration || 3) : 3;

    // soft persistent zone ring (shows the field's real radius and duration)
    ring(P.el, x, gy, z, R * 0.92, R, Math.min(dur, 12), { alpha: 0.34, lift: 0.09, ease: 1, fadeIn: 0.08, rotV: 0.35 });

    if (has(spell, ['growth'])) {
      // Flower Growth: green ring, blossoms and leaves pushing up out of the soil
      ring('plant', x, gy, z, 0.4, R, 0.7, { alpha: 0.62, lift: 0.12, tex: 'twirl_02', rotV: 1.6 });
      ring('plant', x, gy, z, 0.2, R * 0.7, 0.55, { alpha: 0.5, lift: 0.15, tex: 'circle_04', rotV: -1.2 });
      FX.emitter(Math.min(1.4, dur), (dt, k) => {
        if (!throttle('field:growth', dt, 0.07)) return;
        const n = 5;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R * 0.86;
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          const petal = Math.random() < 0.5;
          const c = petal ? pick(EL.plant.petal) : pick(EL.plant.col);
          sprite(pick(petal ? ['star_01', 'effect_02', 'dirt_01'] : ['effect_02', 'dirt_01', 'star_01']), px, gyAt(px, pz, gy) + 0.12, pz, {
            blend: petal ? 'add' : 'normal', vx: rnd(-0.3, 0.3), vy: rnd(1.2, 2.8), vz: rnd(-0.3, 0.3), ay: -2.2, drag: 1.1,
            life: rnd(0.6, 1.1), s0: rnd(0.16, 0.34), s1: 0.05, c0: rgba(c, 0.95), rotV: rnd(-3, 3)
          });
        }
      });
      // sparse blossoms keep surfacing for the lifetime of the bloom
      FX.emitter(dur, (dt, k) => {
        if (!throttle('field:growth2', dt, 0.3)) return;
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R * 0.85;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        burst('plant', px, gyAt(px, pz, gy) + 0.1, pz, 2, { petal: true, speed: [0.3, 1.0], life: [0.8, 1.5], size: [0.16, 0.3], gravity: -0.5, bias: 0.9, drag: 1.2, blend: 'add', raw: true });
      });
      return;
    }

    if (has(spell, ['thornvines'])) {
      // Thorned Vines: dark thicket ring, thorns and shredded leaves
      const dark = [0.28, 0.52, 0.24];
      ring('plant', x, gy, z, 0.5, R, 0.65, { alpha: 0.65, lift: 0.12, tex: 'twirl_02', rotV: -2.2, color: dark });
      burst('plant', x, gy + 0.2, z, 20, { spread: R * 0.7, speed: [3, 7], life: [0.4, 0.85], size: [0.34, 0.62], gravity: -3, drag: 1.8, bias: 0.55, hotMix: 0.2 });
      burst('plant', x, gy + 0.2, z, 12, { spread: R * 0.5, tex: ['slash_03', 'slash_01'], hotMix: 0, speed: [5, 10], life: [0.3, 0.6], size: [0.3, 0.55], gravity: -4, drag: 1.2, color: [0.3, 0.58, 0.26], bias: 0.4 });
      FX.emitter(dur, (dt, k) => {
        if (!throttle('field:thorn', dt, 0.2)) return;
        const rr = R * rnd(0.55, 0.95);
        ring('plant', x, gy, z, rr * 0.8, rr, 0.45, { alpha: 0.42, lift: 0.1 + Math.random() * 0.08, tex: 'twirl_02', rotV: Math.random() < 0.5 ? 2 : -2, color: dark, ease: 1 });
        for (let i = 0; i < 2; i++) {
          const a = Math.random() * Math.PI * 2;
          burst('plant', x + Math.cos(a) * rr * 0.6, gy + 0.2, z + Math.sin(a) * rr * 0.6, 2, { tex: ['slash_03', 'effect_02'], speed: [1, 2.4], life: [0.3, 0.6], size: [0.24, 0.44], gravity: -2.4, bias: 0.6, color: dark, raw: true });
        }
      });
      return;
    }

    if (has(spell, ['sunfield'])) {
      // Sunlit Field: pooled daylight with drifting warm motes and petals
      ring('light', x, gy, z, 0.5, R, 0.8, { alpha: 0.55, lift: 0.12, tex: 'circle_01' });
      ring('light', x, gy + 0.02, z, R * 0.85, R, Math.min(dur, 18), { alpha: 0.32, lift: 0.1, ease: 1, fadeIn: 0.06, tex: 'twirl_02', rotV: 0.25 });
      sprite('flare_01', x, gy + 2.0, z, { s0: R * 0.5, s1: R * 2.0, life: 0.6, c0: [1, 0.95, 0.72, 0.42], c1: [1, 0.9, 0.6, 0] });
      FX.emitter(Math.min(3, dur), (dt, k) => {
        if (!throttle('field:sun', dt, 0.08)) return;
        const n = 4;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R * 0.88;
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          const petal = Math.random() < 0.3;
          const c = petal ? pick(EL.plant.petal) : pick(EL.light.col);
          sprite(petal ? 'star_01' : pick(['light_01', 'light_02', 'star_08', 'flare_01']), px, gyAt(px, pz, gy) + 0.2, pz, {
            blend: 'add', vx: rnd(-0.3, 0.3), vy: rnd(0.5, 1.7), vz: rnd(-0.3, 0.3), drag: 0.8,
            life: rnd(0.9, 1.8), s0: rnd(0.2, 0.42), s1: 0.04, c0: rgba(c, 0.9), rotV: rnd(-1.5, 1.5)
          });
        }
      });
      FX.emitter(dur, (dt, k) => {
        if (!throttle('field:sun2', dt, 0.35)) return;
        ring('light', x, gy, z, R * rnd(0.75, 0.95), R, 0.7, { alpha: 0.28, lift: 0.1, tex: 'circle_01', ease: 1, color: [1, 0.9, 0.62] });
      });
      return;
    }

    // generic / fused field: expanding rings of each element, particles lifting off the soil
    const R2 = R;
    ring(P.el, x, gy, z, 0.5, R, 0.75, { alpha: 0.58, lift: 0.11, tex: pick(RING_TEX[P.el]), rotV: 1.4 });
    if (P.sec) ring(P.sec, x, gy, z, 0.4, R * 0.82, 0.65, { alpha: 0.48, lift: 0.14, tex: pick(RING_TEX[P.sec]), rotV: -1.6 });
    burst(P.el, x, gy + 0.25, z, 10 + Math.round(R * 1.5), { spread: R * 0.7, speed: [1, 3.4], life: [0.5, 1.0], size: [0.3, 0.62], gravity: P.el === 'earth' ? -3.6 : -1.2, drag: 1.4, bias: 0.7, petal: false });
    if (P.sec) burst(P.sec, x, gy + 0.25, z, 8, { spread: R * 0.6, speed: [1, 3], life: [0.5, 0.9], size: [0.26, 0.55], gravity: -1.4, drag: 1.4, bias: 0.7, petal: P.sec === 'plant' });
    FX.emitter(Math.min(dur, 6), (dt, k) => {
      if (!throttle('field:gen:' + spell.id, dt, 0.16)) return;
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R2 * 0.92;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const key = (P.sec && Math.random() < 0.4) ? P.sec : P.el;
      burst(key, px, gyAt(px, pz, gy) + 0.12, pz, 2, { speed: [0.4, 1.6], life: [0.5, 1.0], size: [0.22, 0.44], gravity: key === 'earth' ? -2.8 : -0.8, bias: 0.85, drag: 1.3, raw: true });
    });
  };

  // ------------------------------------------------------------ pulse spells
  FX.pulse = function (spell, point, radius) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const R = Math.max(1.5, radius || 5);
    const gy = gyAt(point.x, point.z, point.y);
    const px = point.x, py = point.y, pz = point.z;

    if (has(spell, ['steamburst'])) {
      // Steam Burst: scalding vapour cloud (fire + water), a few embers and shards in the core
      ring('water', px, gy, pz, 0.5, R, 0.6, { alpha: 0.62, lift: 0.13, tex: 'circle_04', color: [0.9, 0.96, 1] });
      sprite('flare_01', px, py, pz, { s0: 1.0, s1: R * 2.2, life: 0.35, c0: [1, 0.97, 0.92, 0.6], c1: [0.9, 0.94, 1, 0] });
      mist(px, py + 0.3, pz, 16, { radius: R * 0.55, size: [1.1, 2.0], size1: 3.2, life: [0.9, 1.7], color: [0.94, 0.96, 0.98], alpha: 0.46, rise: 1.4 });
      burst('fire', px, py, pz, 6, { hotMix: 1, speed: [3, 7], life: [0.25, 0.5], size: [0.14, 0.26], gravity: -1.5, drag: 2, bias: 0.3 });
      burst('water', px, py, pz, 7, { hotMix: 0.5, tex: ['star_03', 'slash_01'], speed: [3, 7], life: [0.3, 0.55], size: [0.2, 0.4], gravity: -3, drag: 1.6, bias: 0.35 });
      return;
    }

    if (has(spell, ['gleam'])) {
      // Gleam: warm lantern flash and a wide circle of gentle light motes
      sprite('flare_01', px, py, pz, { s0: 1.2, s1: R * 1.1, life: 0.42, c0: [1, 0.96, 0.74, 0.9], c1: [1, 0.85, 0.45, 0], ease: 0.6 });
      sprite('light_02', px, py, pz, { s0: 1.6, s1: R * 1.5, life: 0.55, c0: [1, 0.93, 0.66, 0.55], c1: [1, 0.86, 0.5, 0], ease: 0.7 });
      ring('light', px, gy, pz, 0.6, R, 0.75, { alpha: 0.55, lift: 0.13, tex: 'circle_01' });
      ring('light', px, gy, pz, 0.3, R * 0.75, 0.65, { alpha: 0.42, lift: 0.16, tex: 'twirl_02', rotV: 1.5 });
      burst('light', px, py, pz, 26, { hotMix: 0.35, speed: [2.5, 7.5], life: [0.6, 1.3], size: [0.2, 0.46], gravity: 0.5, drag: 1.5, bias: 0.35, tex: ['light_01', 'light_02', 'star_01', 'star_08', 'flare_01'], alpha: 0.95 });
      burst('light', px, gy + 0.2, pz, 10, { spread: R * 0.7, hotMix: 0.5, speed: [0.5, 1.8], life: [0.9, 1.8], size: [0.16, 0.34], gravity: 0.4, drag: 1.1, bias: 0.9, raw: true });
      return;
    }

    // generic / fused pulse: a shockwave of the primary element with the second riding along
    const E1 = EL[P.el];
    sprite(E1.hot, px, py, pz, { s0: 1.0, s1: R * 0.9, life: 0.32, c0: rgba(pick(E1.col), 0.85), c1: rgba(pick(E1.col), 0), ease: 0.55 });
    ring(P.el, px, gy === null ? py : gy, pz, 0.4, R, 0.55, { alpha: 0.68, lift: 0.13, ease: 0.58 });
    burst(P.el, px, py, pz, 16 + Math.round(R * 1.6), { speed: [4, 9 + R * 0.25], life: [0.35, 0.75], size: [0.32, 0.7], size1: 0.08, gravity: P.el === 'earth' ? -2.6 : -1.4, drag: 2.0, bias: 0.3 });
    if (P.sec) {
      ring(P.sec, px, py === gy ? gy : (gy === null ? py : gy), pz, 0.3, R * 0.84, 0.5, { alpha: 0.52, lift: 0.17, rotV: -1.4, tex: pick(RING_TEX[P.sec]) });
      burst(P.sec, px, py, pz, 10, { speed: [3, 8], life: [0.35, 0.7], size: [0.28, 0.6], size1: 0.08, gravity: -1.6, drag: 1.8, bias: 0.35 });
    }
  };

  // ------------------------------------------------------------ tether spells
  FX.tether = function (spell, from, point, radius, duration) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const R = Math.max(0.8, radius || 2);
    const dx = point.x - from.x, dy = point.y - from.y, dz = point.z - from.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len, uy = dy / len, uz = dz / len;
    const gy = gyAt(point.x, point.z, point.y - 0.9);

    if (has(spell, ['vinebind'])) {
      // Plant Manipulation: a whip of green stems from the hand, then a binding coil
      for (let i = 0; i < 14; i++) {
        const t = i / 13;
        const px = from.x + dx * t + rnd(-0.18, 0.18) * (1 - t * 0.5);
        const py = from.y + dy * t + Math.sin(t * Math.PI) * 0.5 + rnd(-0.14, 0.14);
        const pz = from.z + dz * t + rnd(-0.18, 0.18) * (1 - t * 0.5);
        const c = i % 3 === 0 ? [0.62, 0.86, 0.38] : pick(EL.plant.col);
        sprite(pick(['effect_02', 'dirt_01', 'twirl_02', 'slash_03']), px, py, pz, {
          blend: 'normal', vx: rnd(-0.9, 0.9) - ux * 1.2, vy: rnd(0.2, 1.6), vz: rnd(-0.9, 0.9) - uz * 1.2,
          ay: -1.6, drag: 1.4, life: rnd(0.35, 0.6), s0: rnd(0.34, 0.6), s1: 0.1, c0: rgba(c, 0.95), rotV: rnd(-4, 4)
        });
      }
      ring('plant', point.x, gy, point.z, 0.3, R, 0.5, { alpha: 0.66, lift: 0.1, tex: 'twirl_02', rotV: 2.4 });
      // binding coil that lasts as long as the entangle
      const tLife = Math.min(Math.max(0.8, duration || 2.5), 4);
      FX.emitter(tLife, (dt, k) => {
        if (throttle('tether:vine', dt, 0.14)) {
          orbiters('plant', point.x, point.y - 0.55, point.z, 4, R * 0.55, { tex: ['twirl_02', 'effect_02', 'dirt_01', 'slash_03'], speed: [2.4, 3.2], rise: [0.3, 1.2], gravity: -1.2, life: [0.45, 0.8], size: [0.3, 0.5], alpha: 0.9, hotMix: 0.1 });
        }
        if (throttle('tether:vine2', dt, 0.4)) ring('plant', point.x, gy, point.z, R * 0.7, R, 0.45, { alpha: 0.4 * (1 - k * 0.4), lift: 0.09, tex: 'twirl_02', rotV: -1.8, ease: 1 });
      });
      return;
    }

    // generic / fused tether: strand of both elements lashed to the target, swirl at the end
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      const key = (P.sec && i % 3 === 1) ? P.sec : P.el;
      const EE = EL[key];
      sprite(pick(EE.tex), from.x + dx * t + rnd(-0.14, 0.14), from.y + dy * t + Math.sin(t * Math.PI) * 0.35 + rnd(-0.1, 0.1), from.z + dz * t + rnd(-0.14, 0.14), {
        blend: EE.blend, vx: rnd(-0.7, 0.7) - ux * 1.0, vy: rnd(0.2, 1.4), vz: rnd(-0.7, 0.7) - uz * 1.0,
        ay: key === 'earth' ? -2.4 : -0.9, drag: 1.5, life: rnd(0.32, 0.58), s0: rnd(0.3, 0.56), s1: 0.08, c0: rgba(pick(EE.col), 0.95), rotV: rnd(-4, 4)
      });
    }
    ring(P.el, point.x, gy, point.z, 0.3, R, 0.5, { alpha: 0.6, lift: 0.1, rotV: 2 });
    if (P.sec) ring(P.sec, point.x, gy, point.z, 0.2, R * 0.8, 0.45, { alpha: 0.5, lift: 0.14, rotV: -2.4 });
    const tLife = Math.min(Math.max(0.8, duration || 2), 4);
    FX.emitter(tLife, (dt, k) => {
      if (throttle('tether:gen', dt, 0.18)) {
        orbiters(P.el, point.x, point.y - 0.5, point.z, 3, R * 0.5, { speed: [1.8, 2.6], rise: [0.2, 0.9], gravity: -1, life: [0.4, 0.7], size: [0.24, 0.42], alpha: 0.85 * (1 - k * 0.4) });
        if (P.sec) orbiters(P.sec, point.x, point.y - 0.5, point.z, 2, R * 0.4, { speed: [1.8, 2.6], dirSign: -1, rise: [0.2, 0.9], gravity: -1, life: [0.4, 0.7], size: [0.22, 0.4], alpha: 0.85 * (1 - k * 0.4) });
      }
    });
  };

  // ------------------------------------------------------------ self spells / auras
  FX.self = function (spell, pos, forward) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const x = pos.x, z = pos.z, eye = pos.y;
    const gy = gyAt(x, z, eye - 1.6);
    const dur = P.duration || 0;

    if (has(spell, ['blink']) || has(spell, ['lanternstep'])) {
      // Waystep / Lantern Step: a seam in space folds shut around the caster
      const gold = P.el === 'light';
      const E = gold ? EL.light : EL.arcane;
      const fx = forward ? forward.x : 0, fz = forward ? forward.z : 0;
      // imploding ring
      ring(P.el, x, gy, z, 1.9, 0.15, 0.26, { alpha: 0.8, lift: 0.1, ease: 1, tex: gold ? 'circle_01' : 'symbol_02', rotV: gold ? 4 : -5 });
      ring(P.el, x, gy + 0.6, z, 1.4, 0.1, 0.24, { alpha: 0.6, lift: 0, flat: false, ease: 1, tex: 'twirl_02', rotV: 3 });
      // inward-rushing motes
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2, rr = rnd(1.1, 2.3);
        const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr, py = eye - 0.9 + rnd(-0.7, 1.0);
        const sp = rnd(5, 9);
        sprite(pick(E.tex), px, py, pz, {
          vx: -Math.cos(a) * sp, vy: (gy + 1.0 - py) * 2.2, vz: -Math.sin(a) * sp, drag: 1.4,
          life: rnd(0.2, 0.34), s0: rnd(0.22, 0.5), s1: 0.03, c0: rgba(pick(E.col), 0.95), rotV: rnd(-6, 6)
        });
      }
      // two violet slashes at the torso
      for (let i = 0; i < 2; i++) {
        sprite('slash_03', x, eye - 0.75, z, {
          s0: rnd(0.9, 1.3), s1: 0.2, life: 0.22, c0: rgba(pick(E.col), 0.9), rot: rnd(-0.5, 0.5) + (fx + (i ? 0.4 : -0.4)) * 0.2, rotV: i ? 5 : -5
        });
      }
      sprite(E.hot, x, eye - 0.7, z, { s0: 0.9, s1: 0.2, life: 0.2, c0: rgba(pick(E.col), 0.9), rotV: 6 });
      // lingering light if the spell leaves a lantern glow (Lantern Step)
      if (dur > 0 || gold) {
        ring(P.el, x, gy, z, 0.8, 0.9, Math.min(Math.max(dur, 1.5), 8), { alpha: 0.42, lift: 0.1, tex: 'circle_01', ease: 1, fadeIn: 0.05, rotV: 1.2 });
        if (dur > 0) {
          FX.emitter(Math.min(dur, 10), (dt, k) => {
            if (!throttle('self:lantern', dt, 0.16)) return;
            const p = playerPos() || { x, y: eye - 1.6, z };
            const gy2 = gyAt(p.x, p.z, p.y);
            orbiters(gold ? 'light' : 'arcane', p.x, gy2 + 1.0, p.z, 2, 0.55, { speed: [1.2, 2.0], rise: [0.4, 1.2], life: [0.5, 0.9], size: [0.16, 0.32], alpha: 0.9 * (1 - k * 0.3), gravity: 0.2 });
          });
        }
      }
      return;
    }

    if (has(spell, ['stoneskin'])) {
      // Stone Skin: slabs of rock orbit the caster and settle like armour
      ring('earth', x, gy, z, 0.5, 1.6, 0.45, { alpha: 0.55, lift: 0.1, tex: 'circle_02', blend: 'normal', color: [0.6, 0.5, 0.38] });
      burst('earth', x, gy + 0.15, z, 12, { spread: 0.7, hotMix: 0.1, speed: [1.2, 3.2], life: [0.45, 0.8], size: [0.32, 0.6], gravity: -3.4, drag: 1.6, bias: 0.75, blend: 'normal' });
      burst('earth', x, gy + 0.4, z, 8, { hotMix: 0, tex: ['effect_03', 'dirt_01'], speed: [1, 2.4], life: [0.5, 0.9], size: [0.26, 0.5], gravity: -0.6, drag: 1.2, bias: 0.9, blend: 'normal', color: [0.64, 0.56, 0.46] });
      FX.emitter(Math.max(1, dur || 6), (dt, k) => {
        if (!throttle('self:stone', dt, 0.22)) return;
        const p = playerPos() || { x, y: eye - 1.6, z };
        const g2 = gyAt(p.x, p.z, p.y);
        const fade = k > 0.85 ? (1 - k) / 0.15 : 1;
        orbiters('earth', p.x, g2 + 0.95, p.z, 3, 0.62, { tex: ['effect_03', 'dirt_01', 'effect_02'], speed: [1.1, 1.7], rise: [0.1, 0.7], gravity: -1.4, life: [0.5, 0.9], size: [0.26, 0.48], alpha: 0.9 * fade, hotMix: 0, blend: 'normal', yJitter: 0.6, color: Math.random() < 0.5 ? [0.66, 0.58, 0.48] : [0.52, 0.45, 0.36] });
        if (Math.random() < 0.5) ring('earth', p.x, g2, p.z, 0.55, 0.72, 0.5, { alpha: 0.3 * fade, lift: 0.08, tex: 'circle_02', blend: 'normal', color: [0.62, 0.52, 0.4], ease: 1 });
      });
      return;
    }

    if (has(spell, ['magmaarmour'])) {
      // Magma Armour: cracked rock ringed with heat and drifting embers (earth + fire)
      ring('fire', x, gy, z, 0.5, 1.7, 0.5, { alpha: 0.6, lift: 0.1, tex: 'circle_02' });
      burst('earth', x, gy + 0.2, z, 10, { spread: 0.6, hotMix: 0, speed: [1.4, 3.2], life: [0.45, 0.8], size: [0.34, 0.6], gravity: -3.2, drag: 1.5, bias: 0.6, blend: 'normal', color: [0.32, 0.27, 0.24] });
      burst('fire', x, gy + 0.4, z, 12, { hotMix: 0.7, speed: [1.6, 4.6], life: [0.4, 0.8], size: [0.3, 0.62], gravity: 0.8, drag: 1.5, bias: 0.6 });
      FX.emitter(Math.max(1, dur || 8), (dt, k) => {
        const fade = k > 0.85 ? (1 - k) / 0.15 : 1;
        if (throttle('self:magma', dt, 0.16)) {
          const p = playerPos() || { x, y: eye - 1.6, z };
          const g2 = gyAt(p.x, p.z, p.y);
          orbiters('fire', p.x, g2 + 0.9, p.z, 2, 0.7, { hotMix: 1, speed: [1.3, 2.1], rise: [0.3, 1.4], gravity: 0.4, life: [0.5, 0.9], size: [0.14, 0.28], alpha: 0.95 * fade, yJitter: 0.5 });
          if (Math.random() < 0.55) orbiters('earth', p.x, g2 + 0.7, p.z, 1, 0.66, { tex: ['dirt_01', 'effect_03'], hotMix: 0, speed: [1.0, 1.5], rise: [0.5, 1.2], gravity: 0.3, life: [0.45, 0.8], size: [0.22, 0.4], alpha: 0.95 * fade, blend: 'normal', color: [0.3, 0.25, 0.22], yJitter: 0.4 });
        }
        if (throttle('self:magma2', dt, 0.5)) {
          const p = playerPos() || { x, y: eye - 1.6, z };
          const g2 = gyAt(p.x, p.z, p.y);
          ring('fire', p.x, g2, p.z, 0.7, 0.85, 0.55, { alpha: 0.4 * fade, lift: 0.09, tex: 'circle_02', ease: 1, color: [1, 0.5, 0.16] });
          burst('fire', p.x, g2 + 0.15, p.z, 2, { tex: ['flame_04', 'flame_06', 'flame_01'], hotMix: 0, speed: [0.4, 1.2], life: [0.3, 0.55], size: [0.36, 0.62], gravity: 1.6, bias: 0.9, drag: 1.5, raw: true, alpha: 0.75 * fade });
        }
      });
      return;
    }

    if (has(spell, ['runeward'])) {
      // Rune Ward: two counter-turning glyph rings and orbiting sigils (arcane)
      ring('arcane', x, gy, z, 0.4, 1.35, 0.5, { alpha: 0.8, lift: 0.1, tex: 'symbol_02', rotV: 2.2 });
      ring('arcane', x, gy + 0.03, z, 0.3, 1.05, 0.45, { alpha: 0.62, lift: 0.14, tex: 'circle_01', rotV: -2.8 });
      orbiters('arcane', x, eye - 0.8, z, 9, 1.2, { tex: ['symbol_02', 'magic_01', 'magic_02', 'magic_03'], hotMix: 0.45, speed: [3, 4.4], rise: [0.2, 0.9], gravity: 0.2, life: [0.55, 0.95], size: [0.28, 0.5], alpha: 0.95 });
      FX.emitter(Math.max(1, dur || 8), (dt, k) => {
        const fade = k > 0.85 ? (1 - k) / 0.15 : 1;
        const p = playerPos() || { x, y: eye - 1.6, z };
        const g2 = gyAt(p.x, p.z, p.y);
        if (throttle('self:rune', dt, 0.2)) {
          orbiters('arcane', p.x, g2 + 1.0, p.z, 2, 1.05, { tex: ['symbol_02', 'magic_01', 'magic_04'], hotMix: 0.5, speed: [2.4, 3.4], rise: [0.2, 0.9], gravity: 0.2, life: [0.5, 0.9], size: [0.24, 0.44], alpha: 0.9 * fade, yJitter: 0.5 });
        }
        if (throttle('self:rune2', dt, 0.62)) {
          ring('arcane', p.x, g2, p.z, 0.98, 1.08, 0.5, { alpha: 0.45 * fade, lift: 0.11, tex: 'symbol_02', ease: 1, rotV: 1.4 });
        }
      });
      return;
    }

    if (spell.form === 'flight' || has(spell, ['flight'])) {
      // Wind Flight: a spiral of lifting wind beneath the caster
      ring('wind', x, gy, z, 0.5, 2.2, 0.55, { alpha: 0.62, lift: 0.12, tex: 'twirl_02', rotV: 3.2 });
      ring('wind', x, gy + 0.04, z, 0.35, 1.6, 0.5, { alpha: 0.5, lift: 0.16, tex: 'twirl_01', rotV: -4 });
      ring('wind', x, eye - 0.7, z, 0.9, 0.2, 0.32, { alpha: 0.55, lift: 0, flat: false, ease: 1, tex: 'circle_01', rotV: 3 });
      orbiters('wind', x, eye - 0.9, z, 10, 1.0, { speed: [3, 4.6], rise: [1.2, 3.2], gravity: -1.6, life: [0.45, 0.8], size: [0.24, 0.46], alpha: 0.8, yJitter: 0.5 });
      return;
    }

    if (has(spell, ['jilwer'])) {
      // Jilwer: ribbons of quick wind peeling back past the caster, then a light runner's trail
      const fx = forward ? forward.x : 0, fz = forward ? forward.z : 0;
      ring('wind', x, gy, z, 0.4, 1.5, 0.42, { alpha: 0.55, lift: 0.1, tex: 'twirl_01', rotV: 3.6 });
      for (let i = 0; i < 7; i++) {
        const a = Math.random() * Math.PI * 2;
        sprite(pick(['trace_01', 'trace_04', 'trace_06', 'twirl_02']), x + Math.cos(a) * 0.7, eye - rnd(0.5, 1.3), z + Math.sin(a) * 0.7, {
          vx: -fx * rnd(4, 8) + rnd(-1, 1), vy: rnd(-0.2, 0.6), vz: -fz * rnd(4, 8) + rnd(-1, 1),
          drag: 1.4, life: rnd(0.28, 0.5), s0: rnd(0.4, 0.8), s1: 0.1,
          c0: [0.86, 0.97, 0.86, 0.7], c1: [0.72, 0.93, 0.86, 0], aspect: 1.5, rotV: rnd(-3, 3)
        });
      }
      FX.emitter(Math.min(Math.max(1, dur || 8), 12), (dt, k) => {
        const fade = k > 0.85 ? (1 - k) / 0.15 : 1;
        const p = playerPos() || { x, y: eye - 1.6, z };
        if (throttle('self:jilwer', dt, 0.1)) {
          orbiters('wind', p.x, p.y + 0.55, p.z, 2, 0.6, { tex: ['trace_01', 'trace_04', 'twirl_02', 'twirl_01'], speed: [2.6, 4.0], rise: [-0.4, 0.5], gravity: 0, life: [0.26, 0.46], size: [0.22, 0.46], alpha: 0.72 * fade, yJitter: 0.45 });
        }
        if (throttle('self:jilwer:ring', dt, 0.42)) {
          ring('wind', p.x, p.y - 0.1, p.z, 0.35, 0.85, 0.34, { alpha: 0.34 * fade, lift: 0.06, tex: 'twirl_01', rotV: 4.2, ease: 0.7 });
        }
      });
      return;
    }

    // generic / fused self spell: an aura ring of each element, and a pulse if it lasts
    ring(P.el, x, gy, z, 0.4, 1.5, 0.5, { alpha: 0.62, lift: 0.1, tex: pick(RING_TEX[P.el]), rotV: 1.5 });
    if (P.sec) ring(P.sec, x, gy, z, 0.3, 1.25, 0.45, { alpha: 0.5, lift: 0.14, tex: pick(RING_TEX[P.sec]), rotV: -1.8 });
    orbiters(P.el, x, eye - 0.8, z, 8, 1.0, { speed: [2, 3.4], rise: [0.2, 1.0], gravity: P.el === 'earth' ? -1.6 : 0.2, life: [0.5, 0.95], size: [0.26, 0.48], alpha: 0.92, yJitter: 0.55 });
    if (P.sec) orbiters(P.sec, x, eye - 0.8, z, 5, 1.15, { speed: [2, 3.2], dirSign: -1, rise: [0.2, 1.0], gravity: 0.1, life: [0.5, 0.9], size: [0.24, 0.44], alpha: 0.9, yJitter: 0.55 });
    if (dur > 1) {
      FX.emitter(Math.min(dur, 12), (dt, k) => {
        const fade = k > 0.85 ? (1 - k) / 0.15 : 1;
        if (throttle('self:gen:' + spell.id, dt, 0.26)) {
          const p = playerPos() || { x, y: eye - 1.6, z };
          const g2 = gyAt(p.x, p.z, p.y);
          orbiters(P.el, p.x, g2 + 1.0, p.z, 2, 0.9, { speed: [1.6, 2.6], rise: [0.2, 1.0], gravity: P.el === 'earth' ? -1.2 : 0.2, life: [0.45, 0.85], size: [0.22, 0.42], alpha: 0.88 * fade, yJitter: 0.5 });
        }
        if (throttle('self:gen2:' + spell.id, dt, 0.8)) {
          const p = playerPos() || { x, y: eye - 1.6, z };
          const g2 = gyAt(p.x, p.z, p.y);
          ring(P.el, p.x, g2, p.z, 0.85, 0.98, 0.55, { alpha: 0.36 * fade, lift: 0.09, ease: 1, rotV: 1.2 });
        }
      });
    }
  };

  // Wind Flight: streaming wind rings and curling gusts around the airborne
  // caster. Called every frame while flying; vy shapes the gusts (up on the
  // climb, down in the dive, lazy when hovering).
  FX.flightWind = function (x, y, z, vy, dt) {
    if (!FX.ready()) return;
    const gy = gyAt(x, z, y);
    if (throttle('flight:ring', dt, 0.14)) {
      ring('wind', x, y, z, 0.55, 1.7, 0.46, { alpha: 0.4, lift: 0.05, tex: 'twirl_02', rotV: 2.4, flat: false });
      ring('wind', x, gy, z, 0.6, 1.9, 0.55, { alpha: y - gy > 3 ? 0.26 : 0.38, lift: 0.08, tex: 'twirl_01', rotV: -1.8 });
      orbiters('wind', x, y - 0.7, z, 2, 0.95, {
        speed: [2.2, 3.4],
        rise: vy > 0.6 ? [-1.6, -0.5] : vy < -0.6 ? [0.6, 1.5] : [0.1, 0.6],
        gravity: 0, life: [0.3, 0.55], size: [0.22, 0.42], alpha: 0.72, yJitter: 0.3
      });
    }
    if (vy > 0.5 && throttle('flight:up', dt, 0.07)) {
      burst('wind', x, y - 0.15, z, 1, { raw: true, tex: ['trace_04', 'trace_06', 'spark_05'], speed: [0.6, 1.6], life: [0.22, 0.4], size: [0.22, 0.4], gravity: -2.2, bias: -0.2, drag: 1.2, alpha: 0.7 });
    } else if (vy < -0.5 && throttle('flight:down', dt, 0.07)) {
      burst('wind', x, y + 0.9, z, 1, { raw: true, tex: ['trace_01', 'trace_04', 'spark_05'], speed: [0.6, 1.6], life: [0.22, 0.4], size: [0.22, 0.4], gravity: 0.6, bias: 0.7, drag: 1.2, alpha: 0.7 });
    }
  };

  // Arrival half of a teleport (Waystep / Lantern Step): afterimage strand + opening ring.
  FX.blinkArrive = function (spell, from, to) {
    if (!FX.ready()) return;
    const P = FX.profile(spell);
    const gold = P.el === 'light';
    const E = gold ? EL.light : EL.arcane;
    const gy = gyAt(to.x, to.z, to.y);
    const dx = to.x - from.x, dz = to.z - from.z;
    const len = Math.hypot(dx, dz) || 1;
    // afterimage streak along the seam
    const n = 11;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const px = from.x + dx * t, pz = from.z + dz * t;
      const py = gyAt(px, pz, to.y) + rnd(0.2, 1.5);
      sprite(pick(['trace_04', 'trace_06', 'magic_02', 'twirl_02', gold ? 'trace_01' : 'symbol_02']), px, py, pz, {
        s0: rnd(0.8, 1.3) * (1 - t * 0.4), s1: 0.12, life: 0.34 + t * 0.12,
        c0: rgba(pick(E.col), 0.8 * t + 0.1), c1: rgba(pick(E.col), 0), rot: Math.atan2(dz, dx), rotV: rnd(-1.5, 1.5)
      });
    }
    // opening ring and a spray of motes where the caster lands
    ring(P.el, to.x, gy, to.z, 0.2, 1.5, 0.42, { alpha: 0.8, lift: 0.1, ease: 0.6, tex: gold ? 'circle_01' : 'symbol_02', rotV: gold ? 3 : -3 });
    sprite(E.hot, to.x, to.y + 0.55, to.z, { s0: 0.7, s1: 1.5, life: 0.24, c0: rgba(pick(E.col), 0.9), c1: rgba(pick(E.col), 0), rotV: 5 });
    burst(P.el, to.x, to.y + 0.4, to.z, 9, { tex: ['magic_01', 'magic_02', 'twirl_01', 'trace_01', 'star_08'], hotMix: 0.4, speed: [1.5, 4.2], life: [0.35, 0.7], size: [0.22, 0.46], gravity: 0.3, drag: 1.8, bias: 0.45 });
    if (gold) ring('light', to.x, gy, to.z, 0.6, 1.05, 2.2, { alpha: 0.4, lift: 0.1, tex: 'circle_01', ease: 1, fadeIn: 0.08 });
  };

  // ------------------------------------------------------------ physical combat
  // Steel palette for weapon trails, hit sparks and enemy projectiles.
  const STEEL = [[0.9, 0.95, 1.0], [0.78, 0.86, 0.98], [1, 0.98, 0.92], [0.68, 0.78, 0.92]];

  // A weapon swing: ground reach ring + a swept arc of glints timed to the
  // swing. o = { x, y, z, yaw, reach, arc, dur, motion, heavy, ranged }
  FX.weaponSwing = function (o) {
    if (!FX.ready()) return;
    o = o || {};
    const x = o.x, y = o.y, z = o.z, yaw = o.yaw || 0;
    const reach = Math.max(1, o.reach || 2.4);
    const arc = (o.arc || 90) * Math.PI / 180;
    const dur = Math.max(0.12, o.dur || 0.28);
    const motion = o.motion || 'slash';
    const heavy = !!o.heavy;
    const gy = gyAt(x, z, y);
    // reach ring on the ground so the strike's range and facing read at a glance
    ring('wind', x, gy, z, reach * 0.32, reach * 0.98, Math.min(0.42, dur * 1.4), {
      alpha: motion === 'thrust' ? 0.42 : 0.26, lift: 0.07, tex: 'circle_02', ease: 0.75,
      color: o.color || [0.8, 0.9, 0.95]
    });
    if (o.ranged) return;
    // forward from yaw: (-sin, 0, -cos); right: (cos, 0, -sin)
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const h = o.height === undefined ? 1.05 : o.height;
    const col = o.color || pick(STEEL);
    const steps = motion === 'fist' ? 5 : heavy ? 7 : 9;
    const span = motion === 'thrust' ? 0.06 : motion === 'fist' ? arc * 0.7 : arc;
    FX.emitter(dur, (dt, k, e) => {
      if (e.i === undefined) e.i = 0;
      const lead = Math.min(1, k * 1.12 + 0.06);
      while (e.i < steps && e.i / (steps - 1) <= lead) {
        const t = steps > 1 ? e.i / (steps - 1) : 0;
        e.i++;
        let r, a, py;
        if (motion === 'thrust') {
          r = reach * (0.22 + 0.8 * t);
          a = (t - 0.5) * span;
          py = y + h + (o.side || 0) * 0.12;
        } else {
          a = (t - 0.5) * span;
          r = reach * (motion === 'fist' ? 0.6 + 0.15 * t : 0.82 + 0.14 * Math.sin(t * Math.PI));
          py = y + h + (motion === 'smash' ? 0.85 * (1 - t * 1.6) : (t - 0.5) * 0.3);
        }
        const px = x + fx * Math.cos(a) * r + rx * Math.sin(a) * r;
        const pz = z + fz * Math.cos(a) * r + rz * Math.sin(a) * r;
        const size = (motion === 'fist' ? 0.34 : heavy ? 0.95 : 0.68) * rnd(0.82, 1.16);
        // the bright slash ribbon
        if (motion !== 'fist') {
          sprite(pick(['slash_03', 'slash_01', 'trace_04', 'trace_06']), px, py, pz, {
            s0: size, s1: size * 0.25, life: rnd(0.1, 0.16),
            c0: rgba(col, 0.85), c1: rgba(col, 0), rot: rnd(-0.7, 0.7), rotV: rnd(-5, 5) * (t < 0.5 ? -1 : 1)
          });
        }
        // hot leading edge glint
        sprite(pick(['spark_05', 'spark_02', 'slash_01']), px, py, pz, {
          s0: size * (motion === 'fist' ? 0.55 : 0.42), s1: 0.05, life: rnd(0.08, 0.14),
          c0: rgba([1, 0.98, 0.9], 0.95), c1: rgba(col, 0), rot: rnd(-1.2, 1.2), rotV: rnd(-8, 8)
        });
        if (motion === 'smash' && t > 0.75 && Math.random() < 0.7) {
          mist(px, Math.max(gy + 0.1, py - 0.4), pz, 1, {
            radius: 0.25, size: [0.45, 0.7], size1: 1.2, life: [0.3, 0.55],
            color: [0.66, 0.6, 0.52], alpha: 0.3, rise: 0.2
          });
        }
      }
    });
  };

  // Impact of a physical blow on a creature: slash flash, hot sparks, dust.
  FX.weaponHit = function (x, y, z, o) {
    if (!FX.ready()) return;
    o = o || {};
    const heavy = !!o.heavy;
    sprite('slash_01', x, y, z, {
      s0: heavy ? 1.5 : 1.0, s1: heavy ? 2.3 : 1.5, life: 0.13,
      c0: [1, 0.97, 0.88, 0.95], c1: [1, 0.76, 0.4, 0], rot: Math.random() * 3.14, rotV: 7
    });
    sprite('flare_01', x, y, z, { s0: 0.5, s1: 0.95, life: 0.1, c0: [1, 0.9, 0.65, 0.9], c1: [1, 0.6, 0.25, 0] });
    burst('fire', x, y, z, heavy ? 14 : 8, {
      hotMix: 0.9, tex: ['spark_01', 'spark_02', 'spark_05'], color: [1, 0.82, 0.45],
      speed: [3, heavy ? 9 : 7], life: [0.2, 0.45], size: [0.12, 0.24], gravity: -4, drag: 1.6, bias: 0.25
    });
    burst('fire', x, y, z, heavy ? 5 : 3, {
      hotMix: 0.2, tex: ['spark_05', 'trace_01'], color: [0.9, 0.95, 1],
      speed: [1.5, 4], life: [0.15, 0.3], size: [0.24, 0.42], gravity: -1.2, drag: 2
    });
    if (heavy) {
      mist(x, y, z, 2, { radius: 0.35, size: [0.5, 0.8], size1: 1.3, life: [0.35, 0.6], color: [0.7, 0.66, 0.62], alpha: 0.28 });
    }
  };

  // A blow that meets the ground, water, stone or wood instead of a creature.
  FX.envHit = function (x, y, z, surface, o) {
    if (!FX.ready()) return;
    o = o || {};
    const gy = gyAt(x, z, y);
    if (surface === 'water') {
      ring('water', x, gy + 0.02, z, 0.15, 0.85, 0.42, { alpha: 0.55, lift: 0.02, tex: 'circle_04' });
      burst('water', x, gy + 0.05, z, o.heavy ? 12 : 8, {
        hotMix: 0.3, tex: ['star_03', 'slash_01', 'spark_05'], speed: [2, 5.5],
        life: [0.25, 0.5], size: [0.14, 0.3], gravity: -7, drag: 1.2, bias: 0.75
      });
      return;
    }
    if (surface === 'stone') {
      sprite('flare_01', x, y, z, { s0: 0.3, s1: 0.6, life: 0.09, c0: [1, 0.95, 0.8, 0.85], c1: [1, 0.7, 0.35, 0] });
      burst('fire', x, y, z, o.heavy ? 12 : 7, {
        hotMix: 0.95, tex: ['spark_01', 'spark_02', 'spark_05'], color: [1, 0.86, 0.52],
        speed: [2.5, 7], life: [0.18, 0.42], size: [0.1, 0.2], gravity: -5, drag: 1.5, bias: 0.45
      });
      mist(x, y, z, 1, { radius: 0.2, size: [0.35, 0.55], size1: 0.9, life: [0.25, 0.45], color: [0.72, 0.72, 0.74], alpha: 0.25 });
      return;
    }
    if (surface === 'wood') {
      burst('earth', x, y, z, o.heavy ? 9 : 5, {
        hotMix: 0, tex: ['trace_04', 'star_01', 'dirt_01'], color: [0.72, 0.52, 0.32],
        speed: [1.8, 5], life: [0.25, 0.5], size: [0.16, 0.3], gravity: -6, drag: 1.6, bias: 0.5,
        blend: 'normal'
      });
      return;
    }
    // grass, soil or sand
    mist(x, Math.max(gy + 0.08, y), z, o.heavy ? 3 : 2, {
      radius: 0.25, size: [0.35, 0.6], size1: 1.1, life: [0.3, 0.55],
      color: [0.66, 0.58, 0.46], alpha: 0.32, rise: 0.25
    });
    burst('earth', x, Math.max(gy + 0.08, y), z, o.heavy ? 8 : 4, {
      hotMix: 0, tex: ['dirt_01', 'effect_02'], speed: [1.2, 3.2], life: [0.28, 0.55],
      size: [0.16, 0.34], gravity: -5, drag: 2, bias: 0.75, blend: 'normal', color: [0.62, 0.52, 0.4]
    });
  };

  // Instant bow shot / staff bolt: a bright line from the muzzle to the hit point.
  FX.strikeLine = function (kind, from, to) {
    if (!FX.ready()) return;
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const n = kind === 'bow' ? 10 : 7;
    const bow = kind === 'bow';
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const px = from.x + dx * t, py = from.y + dy * t, pz = from.z + dz * t;
      sprite(bow ? pick(['trace_01', 'trace_04']) : pick(['magic_01', 'trace_06', 'spark_05', 'magic_04']), px, py, pz, {
        s0: (bow ? 0.26 : 0.42) * (1 - t * 0.35), s1: 0.04,
        life: 0.12 + t * 0.08,
        c0: bow ? rgba([1, 0.94, 0.78], 0.8) : rgba([0.8, 0.62, 1], 0.85),
        c1: bow ? rgba([1, 0.78, 0.45], 0) : rgba([0.5, 0.3, 0.95], 0),
        rot: rnd(-0.5, 0.5), rotV: rnd(-4, 4), blend: 'add'
      });
    }
    sprite(bow ? 'spark_05' : 'flare_01', to.x, to.y, to.z, {
      s0: bow ? 0.5 : 0.85, s1: 0.12, life: 0.14,
      c0: bow ? [1, 0.96, 0.85, 0.95] : [0.84, 0.68, 1, 0.95],
      c1: bow ? [1, 0.8, 0.5, 0] : [0.5, 0.3, 0.95, 0]
    });
  };

  // Enemy projectiles in flight: a slim arrow streak or a violet spark trail.
  FX.enemyShotTrail = function (kind, x, y, z, vx, vy, vz) {
    if (!FX.ready()) return;
    if (kind === 'arrow') {
      sprite('trace_01', x, y, z, {
        s0: 0.4, s1: 0.12, life: 0.13,
        c0: rgba([1, 0.94, 0.78], 0.75), c1: rgba([1, 0.78, 0.45], 0),
        rot: Math.atan2(vx || 0, vz || 0) * 0.4, rotV: 0
      });
      sprite('spark_05', x, y, z, { s0: 0.22, s1: 0.05, life: 0.08, c0: [1, 0.96, 0.85, 0.9], c1: [1, 0.8, 0.5, 0] });
      return;
    }
    sprite('magic_01', x, y, z, {
      s0: 0.46, s1: 0.2, life: 0.09, c0: rgba([0.82, 0.58, 1], 0.95), c1: rgba([0.5, 0.25, 0.95], 0),
      rotV: 4
    });
    sprite(pick(['spark_05', 'spark_02', 'magic_04']), x + rnd(-0.08, 0.08), y + rnd(-0.08, 0.08), z + rnd(-0.08, 0.08), {
      s0: rnd(0.16, 0.3), s1: 0.03, life: rnd(0.16, 0.3),
      vx: -(vx || 0) * 0.08 + rnd(-0.7, 0.7), vy: rnd(-0.3, 0.8), vz: -(vz || 0) * 0.08 + rnd(-0.7, 0.7),
      ay: -0.8, drag: 1.4, c0: rgba([0.86, 0.66, 1], 0.95), c1: rgba([0.5, 0.25, 0.95], 0), rotV: rnd(-4, 4)
    });
  };

  FX.enemyShotImpact = function (kind, x, y, z) {
    if (!FX.ready()) return;
    if (kind === 'arrow') {
      burst('fire', x, y, z, 5, {
        hotMix: 0.8, tex: ['spark_02', 'trace_01'], color: [1, 0.9, 0.7],
        speed: [1.5, 4.5], life: [0.15, 0.32], size: [0.1, 0.2], gravity: -4, drag: 1.8, bias: 0.3
      });
      mist(x, y, z, 1, { radius: 0.15, size: [0.3, 0.45], size1: 0.9, life: [0.25, 0.4], color: [0.7, 0.66, 0.6], alpha: 0.25 });
      return;
    }
    sprite('flare_01', x, y, z, { s0: 0.55, s1: 1.0, life: 0.12, c0: rgba([0.86, 0.66, 1], 0.9), c1: rgba([0.5, 0.25, 0.95], 0) });
    burst('arcane', x, y, z, 8, {
      hotMix: 0.55, speed: [2, 5.5], life: [0.22, 0.45], size: [0.18, 0.34], gravity: -1.2, drag: 1.8, bias: 0.3
    });
  };

  root.VaelwynSpellFX = FX;
})(typeof window !== 'undefined' ? window : globalThis);
