/*
 * Vaelwyn sound: small pooled HTMLAudio player for the curated clips in
 * assets/audio/ (built by extract-more.py). No engine dependency, no decode
 * cost at boot — clips are fetched lazily the first time they are played.
 */
(function (root) {
  'use strict';

  const BASE = 'assets/audio/';
  const POOL = 4;
  const SURFACES = {
    organic: 'step_grass', stone: 'step_stone', mud: 'step_mud', rock: 'step_gravel'
  };

  const A = {
    vols: { master: 0.8, sfx: 0.8, ambience: 0.6 },
    pools: {},         // key -> { list:[Audio], i, last }
    log: [],           // recent plays, for debugging and tests
    unlocked: false,
    wantAmbient: false,
    amb: null,
    ambTimer: null,
    ambSfx: null
  };

  const hasAudio = () => typeof Audio !== 'undefined';

  function level(kind) {
    return Math.max(0, Math.min(1, A.vols.master * (kind === 'amb' ? A.vols.ambience : A.vols.sfx)));
  }

  function pool(key) {
    let p = A.pools[key];
    if (!p) {
      p = A.pools[key] = { list: [], i: 0, last: 0 };
    }
    return p;
  }

  function makeClip(key) {
    const a = new Audio(BASE + key + '.mp3');
    a.preload = 'auto';
    return a;
  }

  // Play a one-shot (or looped) clip. opts: { vol, rate, kind:'sfx'|'amb', loop }
  function play(key, opts) {
    opts = opts || {};
    const kind = opts.kind || 'sfx';
    const gain = level(kind) * (opts.vol === undefined ? 1 : opts.vol);
    A.log.push({ key, t: Date.now(), gain });
    if (A.log.length > 80) A.log.shift();
    if (!hasAudio() || gain <= 0.001) return null;
    const p = pool(key);
    // avoid stacking the same clip many times inside one frame burst
    const now = Date.now();
    if (!opts.loop && now - p.last < 35) return null;
    p.last = now;

    let a;
    if (opts.loop) {
      a = p.list[0] || (p.list[0] = makeClip(key));
      a.loop = true;
    } else {
      if (p.list.length < POOL) p.list.push(makeClip(key));
      a = p.list[p.i % p.list.length];
      p.i++;
      a.loop = false;
    }
    try {
      a.volume = gain;
      a.playbackRate = opts.rate || 1;
      a.currentTime = 0;
      const pr = a.play();
      if (pr && pr.catch) pr.catch(() => {});
    } catch (e) { /* audio device unavailable */ }
    return a;
  }

  function stop(key) {
    const p = A.pools[key];
    if (!p) return;
    for (const a of p.list) { try { a.pause(); a.currentTime = 0; } catch (e) { /* ignore */ } }
  }

  function stopAll() {
    for (const key of Object.keys(A.pools)) stop(key);
  }

  const rand = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function footstep(surface, wading) {
    if (wading || surface === 'water') { play('step_water', { vol: 0.85 }); return; }
    const base = SURFACES[surface] || 'step_grass';
    const n = 1 + Math.floor(Math.random() * 4);
    const vol = base === 'step_grass' ? 0.62 : 0.66;
    play(base + '_' + n, { vol, rate: 0.94 + Math.random() * 0.12 });
  }

  // Ambience: a soft wind loop plus occasional birdsong / crows.
  function scheduleAmbience() {
    if (A.ambTimer) clearTimeout(A.ambTimer);
    if (!A.wantAmbient) return;
    const wait = 6500 + Math.random() * 11000;
    A.ambTimer = setTimeout(() => {
      if (!A.wantAmbient) return;
      if ((typeof document === 'undefined' || !document.hidden) && level('amb') > 0.01) {
        play(Math.random() < 0.68 ? 'amb_bird' : 'amb_crow', { kind: 'amb', vol: 0.75, rate: 0.9 + Math.random() * 0.2 });
      }
      scheduleAmbience();
    }, wait);
  }

  function startAmbience() {
    A.wantAmbient = true;
    if (!hasAudio() || !A.unlocked) { scheduleAmbience(); return; }
    if (!A.amb) A.amb = play('amb_wind', { kind: 'amb', loop: true, vol: 0.9 });
    else { try { A.amb.volume = level('amb') * 0.9; A.amb.play().catch(() => {}); } catch (e) { /* ignore */ } }
    scheduleAmbience();
  }

  function stopAmbience() {
    A.wantAmbient = false;
    if (A.ambTimer) { clearTimeout(A.ambTimer); A.ambTimer = null; }
    if (A.amb) { try { A.amb.pause(); } catch (e) { /* ignore */ } }
  }

  function unlock() {
    if (A.unlocked) return;
    A.unlocked = true;
    if (A.wantAmbient) startAmbience();
  }

  function setVolumes(v) {
    Object.assign(A.vols, v || {});
    if (A.amb) { try { A.amb.volume = level('amb') * 0.9; } catch (e) { /* ignore */ } }
  }

  // Test / debug helpers
  function count(key) {
    let n = 0;
    for (const l of A.log) if (l.key === key) n++;
    return n;
  }
  function recent(ms) {
    const cut = Date.now() - (ms || 1500);
    return A.log.filter((l) => l.t >= cut);
  }

  root.VaelwynAudio = {
    play, stop, stopAll, footstep, unlock, setVolumes, startAmbience, stopAmbience,
    count, recent, state: A, SURFACES
  };
})(typeof globalThis === 'object' ? globalThis : this);
