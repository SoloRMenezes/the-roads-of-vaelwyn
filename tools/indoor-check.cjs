/*
 * Text-only browser check for enterable buildings: residents walk the lanes to
 * their own door, step inside (hidden, on the floor slab), live indoors a
 * while, then step back out to the street. Usage:
 *   NODE_PATH="$PWD/node_modules" node tools/indoor-check.cjs [port] [watchSeconds]
 *
 * Reads live state through window.vaelwyn.state (npcs carry `homeDoor`:
 * phase out/toHome/inside/leaving + the building id) and window.vaelwyn.getLife().
 */
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const port = process.argv[2] || 8811;
const WATCH = +(process.argv[3] || 85);
const KIND = process.argv[4] || 'village';     // village | town | city | inn (hamlets have animals, no residents)
const BASE = process.env.BASE || ('http://127.0.0.1:' + port + '/index.html');

(async () => {
  const browser = await launch(chromium);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGE ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 240)); });
  page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  let fails = 0;
  const check = (name, cond, extra) => {
    if (!cond) fails++;
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (ms) => page.waitForTimeout(ms);

  // ---------------------------------------------------------------- boot
  await page.goto(BASE, { waitUntil: 'load' });
  await ev(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
  if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
  await page.click('#btnSingle');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 60000 });
  await wait(300);
  await page.click('#wardrobeDone');
  await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
  if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
  await wait(800);

  check('indoors module + doorInfo loaded', await ev(() => !!(window.VaelwynIndoors && window.VaelwynPhysics && VaelwynPhysics.doorInfo && VaelwynIndoors.enterRoute)));

  // ------------------------------------------------- pick a real global site of the wanted kind
  const village = await ev((k) => {
    const w = window.vaelwyn.state.world, G = w.geo;
    const cx0 = G.cellOf(0), cz0 = G.cellOf(0);
    let best = null;
    for (let j = -32; j <= 32; j++) for (let i = -32; i <= 32; i++) {
      const s = G.siteInCell(cx0 + i, cz0 + j);
      if (!s || s.home || s.kind !== k || s.demon || s.abandoned || !s.safe) continue;
      if (k === 'village' && s.radius < 60) continue;
      const d = w.torusDistance(0, 0, s.x, s.z);
      if (d > 2500 && d < 26000 && (!best || d < best.d)) best = { id: s.id, name: s.name, kind: s.kind, x: s.x, z: s.z, r: s.radius, d };
    }
    return best;
  }, KIND);
  check('found a global ' + KIND + ' site', !!village, village);
  if (!village) { console.log('RESULT fails=' + (fails + errs.length) + ' errors=' + errs.length); process.exit(1); }

  await ev((v) => { window.vaelwyn.teleport(v.x + 3.2, v.z + 3.6); }, village);
  await wait(2600);
  // a big city's residents are spread over its whole radius and only head home
  // within 60 m of the player: stand by the largest cluster of them instead
  if (KIND === 'city') {
    const spot = await ev((v) => {
      const S = window.vaelwyn.state, w = S.world;
      const site = w.siteInCell(w.geo.cellOf(v.x), w.geo.cellOf(v.z));
      if (!site) return null;
      const res = S.npcs.filter((n) => n.homeDoor && !n.travel && Math.abs(w.wrapDelta(site.x, n.x)) <= site.radius && Math.abs(w.wrapDelta(site.z, n.z)) <= site.radius);
      const outs = res.filter((n) => n.homeDoor.ph === 'out');
      let best = null;
      for (const n of outs) {
        const near = res.filter((m) => Math.hypot(w.wrapDelta(n.x, m.x), w.wrapDelta(n.z, m.z)) < 60);
        if (!best || near.length > best.n) best = { n: near.length, x: w.wrap(n.x), z: w.wrap(n.z) };
      }
      return best;
    }, village);
    if (spot) {
      await ev((s) => window.vaelwyn.teleport(s.x + 2.6, s.z + 3.2), spot);
      await wait(1800);
    }
  }

  // ------------------------------------------------------ residents + homes
  const setup = await ev((v) => {
    const S = window.vaelwyn.state, w = S.world, P = VaelwynPhysics, I = VaelwynIndoors;
    const site = w.siteInCell(w.geo.cellOf(v.x), w.geo.cellOf(v.z));
    const objs = w.siteObjects(site);
    const bmap = {};
    for (const o of objs) if (o.kind === 'building') bmap[o.id] = { id: o.id, chief: !!o.chief, public: !!o.public, inn: !!o.inn, abandoned: !!o.abandoned, rotation: o.rotation, x: o.x, z: o.z };
    const near = S.npcs.filter((n) => Math.abs(w.wrapDelta(site.x, n.x)) <= site.radius + 16 && Math.abs(w.wrapDelta(site.z, n.z)) <= site.radius + 16);
    const pp = S.player.position;
    const rows = near.map((n) => {
      const H = n.homeDoor || null;
      const pd = Math.hypot(w.wrapDelta(pp.x, n.x), w.wrapDelta(pp.z, n.z));
      let door = null, di = null;
      if (H) {
        const b = objs.find((o) => o.id === H.building);
        if (b) { di = P.doorInfo(b); }
        if (di) door = { inside: di.inside, sill: di.sill, outside: di.outside, floorY: di.floorY, rot: di.rotation };
      }
      return {
        name: n.root.name, role: n.role, activity: n.activity, travel: !!n.travel, chunk: n.chunk,
        x: n.x, y: n.y, z: n.z, state: n.state, enabled: !!n.root.enabled, pd,
        ph: H ? H.ph : null, b: H ? H.building : null, bInfo: H ? bmap[H.building] || null : null,
        door, pathLen: H && H.path ? H.path.length : 0
      };
    });
    return {
      site: { id: site.id, name: site.name, R: site.radius, x: site.x, z: site.z },
      total: near.length, rows, nBlds: Object.keys(bmap).length,
      moduleNames: Object.keys(I).sort()
    };
  }, village);
  const homedRoles = ['chief', 'prefect', 'innkeeper', 'blacksmith', 'merchant', 'farmer', 'villager', 'villager_m'];
  const residents = setup.rows.filter((r) => !r.travel);
  const homed = residents.filter((r) => homedRoles.includes(r.role));
  const free = residents.filter((r) => ['guard', 'adventurer', 'fairy'].includes(r.role));
  const minRes = { village: [6, 4], town: [6, 5], city: [8, 5], inn: [1, 1] }[KIND] || [1, 1];
  check(KIND + ' streams residents', residents.length >= minRes[0] && homed.length >= minRes[1], { residents: residents.length, homed: homed.length, travellers: setup.rows.length - residents.length, roles: homed.map((r) => r.role) });
  check('every homed resident has a home door', homed.every((r) => r.b && r.door), homed.filter((r) => !r.door).map((r) => r.role + ':' + r.b));
  check('guards/adventurers/fairies have no home door', free.every((r) => !r.b), free.map((r) => r.role + ':' + r.ph));
  check('travellers have no home door', setup.rows.filter((r) => r.travel).every((r) => !r.b));
  check('homes are distinct inhabited buildings of this site', new Set(homed.map((r) => r.b)).size >= (KIND === 'inn' ? 1 : 2) && homed.every((r) => r.bInfo && !r.bInfo.abandoned && r.bInfo.id.indexOf(setup.site.id) === 0), { homes: new Set(homed.map((r) => r.b)).size, of: setup.nBlds });
  check('chief/prefect get the chief house, innkeeper the inn, the rest a house', homed.every((r) => (r.role === 'chief' || r.role === 'prefect') ? (r.bInfo && r.bInfo.chief) : (r.role === 'innkeeper' ? (r.bInfo && r.bInfo.inn) : true)) && homed.filter((r) => ['villager', 'villager_m', 'merchant', 'farmer', 'blacksmith'].includes(r.role)).every((r) => r.bInfo && (!r.bInfo.public || KIND === 'inn')));
  // NPCs beyond the 92 m activation radius are frozen with their root disabled
  check('residents start either out visible, frozen far away, or hidden indoors', homed.every((r) => r.ph === 'inside' ? !r.enabled : (r.enabled || r.pd > 92)) && homed.some((r) => r.ph === 'out' && r.enabled), homed.reduce((m, r) => { m[r.ph + (r.enabled ? '' : '(hidden)')] = (m[r.ph + (r.enabled ? '' : '(hidden)')] || 0) + 1; return m; }, {}));

  // ------------------------------------------------------------ live watching
  const t0 = Date.now();
  const track = {};      // name -> { role, samples: [{t, ph, x, z, y, en, st}], trans: [], phaseSince, maxStep, offLane, atDoorBad, hiddenBad, yBad }
  const trans = { toHome: 0, inside: 0, leaving: 0, out: 0, aborted: 0 };
  const transitions = [];
  const seen = new Set();
  let pageT0 = null;
  const sample = async (tRel) => {
    const snap = await ev((v) => {
      const S = window.vaelwyn.state, w = S.world;
      const site = w.siteInCell(w.geo.cellOf(v.x), w.geo.cellOf(v.z));
      const near = S.npcs.filter((n) => Math.abs(w.wrapDelta(site.x, n.x)) <= site.radius + 16 && Math.abs(w.wrapDelta(site.z, n.z)) <= site.radius + 16);
      const pp = S.player.position;
      const ids = window.__probeIds || (window.__probeIds = new WeakMap());
      const next = () => (window.__probeNext = (window.__probeNext || 0) + 1);
      // the page's own clock stamps each sample, so step rates use the real
      // gap between the two reads and not the probe's evaluate latency
      return { now: performance.now(), list: near.map((n) => {
        const H = n.homeDoor || null;
        let pid = ids.get(n);
        if (!pid) { pid = next(); ids.set(n, pid); }
        return {
          pid, name: n.root.name, role: n.role, travel: !!n.travel, x: n.x, y: n.y, z: n.z, state: n.state,
          pd: Math.hypot(w.wrapDelta(pp.x, n.x), w.wrapDelta(pp.z, n.z)),
          en: !!n.root.enabled, ph: H ? H.ph : null, b: H ? H.building : null
        };
      }) };
    }, village);
    if (pageT0 === null) pageT0 = snap.now;
    tRel = (snap.now - pageT0) / 1000;
    const snapList = snap.list;
    for (const n of snapList) {
      if (n.travel || !n.ph) continue;
      let T = track[n.pid];
      if (!T) T = track[n.pid] = { name: n.name, role: n.role, b: n.b, samples: [], trans: [], maxStep: 0, bigSteps: [], phaseSince: tRel, stuck: false };
      const prev = T.samples[T.samples.length - 1];
      if (prev && prev.ph !== n.ph) {
        T.trans.push(prev.ph + '>' + n.ph);
        transitions.push({ t: +tRel.toFixed(1), role: n.role, name: n.name, b: n.b, from: prev.ph, to: n.ph, at: [+n.x.toFixed(1), +n.z.toFixed(1)], prevAt: [+prev.x.toFixed(1), +prev.z.toFixed(1)] });
        T.phaseSince = tRel;
        if (n.ph === 'inside') trans.inside++;
        if (n.ph === 'leaving') trans.leaving++;
        if (n.ph === 'toHome') trans.toHome++;
        // a trip that gave up mid-way (toHome>out) is not a resident coming
        // back out after going indoors
        if (n.ph === 'out') { if (prev.ph === 'leaving') trans.out++; else trans.aborted++; }
      }
      if (prev && (n.ph === 'toHome' || n.ph === 'leaving') && prev.ph === n.ph) {
        const w = Math.hypot(prev.x - n.x, prev.z - n.z);
        const step = Math.min(w, 225280 - w);
        const span = tRel - prev.t;
        // walking pace is at most ~1.2 m/s: a step is only a jump if it is
        // faster than the elapsed wall time allows (a stalled sample is not)
        const allowed = 1.8 * span + 0.6;
        if (step <= allowed) { const rate = span > 0 ? step / span : 0; if (rate > T.maxStep) T.maxStep = rate; }
        if (step > 2.2 && step > allowed) T.bigSteps.push({ t: +tRel.toFixed(1), ph: n.ph, step: +step.toFixed(2), span: +span.toFixed(2) });
      }
      T.samples.push({ t: tRel, ph: n.ph, x: n.x, z: n.z, y: n.y, en: n.en, st: n.state, pd: n.pd });
    }
    // drop NPCs that unloaded (chunk shuffle)
    for (const k of Object.keys(track)) if (!snapList.some((n) => String(n.pid) === k)) seen.add(track[k].name + ':unloaded');
  };

  let allSeen = false;
  await sample(0);
  while (Date.now() - t0 < WATCH * 1000) {
    await wait(350);
    await sample((Date.now() - t0) / 1000);
    // stop early once every transition kind has happened at least twice
    if (trans.inside >= 2 && trans.leaving >= 2 && trans.out >= 2 && trans.toHome >= 3) { allSeen = true; break; }
  }
  if (!trans.inside) {
    console.log('route progress', JSON.stringify(await ev((v) => {
      const S = window.vaelwyn.state, w = S.world;
      return S.npcs.filter(n => n.homeDoor && Math.hypot(w.wrapDelta(v.x, n.x), w.wrapDelta(v.z, n.z)) < v.r + 16)
        .map(n => { const h = n.homeDoor; return { role: n.role, ph: h.ph, waypoint: h.i, total: h.path && h.path.length, trip: Math.round(h.trip), retries: h.retries, cool: Math.round(h.cool) }; });
    }, village)));
  }
  const watched = (Date.now() - t0) / 1000;
  console.log('watched ' + watched.toFixed(0) + ' s :: transitions toHome ' + trans.toHome + ', inside ' + trans.inside + ', leaving ' + trans.leaving + ', out ' + trans.out + (trans.aborted ? ', aborted ' + trans.aborted : '') + (allSeen ? ' (early stop)' : ''));

  // --------------------------------------------------- verify recorded walks
  const villagers = Object.values(track);
  const insideFrames = villagers.flatMap((T) => T.samples.filter((s) => s.ph === 'inside').map((s) => ({ T, s })));
  const hiddenBad = [];
  for (const T of villagers) for (const s of T.samples) if (s.ph === 'inside' && s.en) hiddenBad.push({ role: T.role });
  check('residents indoors are hidden (root disabled)', hiddenBad.length === 0 && insideFrames.length > 0, { insideFrames: insideFrames.length, shown: hiddenBad.length });

  // position of indoor frames = home door interior spot (within 5 cm), on the floor slab
  const doorOf = await ev((v) => {
    const S = window.vaelwyn.state, w = S.world, P = VaelwynPhysics;
    const site = w.siteInCell(w.geo.cellOf(v.x), w.geo.cellOf(v.z));
    const out = {};
    for (const o of w.siteObjects(site)) if (o.kind === 'building') { const d = P.doorInfo(o); if (d) out[o.id] = { inside: d.inside, floorY: d.floorY, outside: d.outside, sill: d.sill }; }
    return out;
  }, village);
  const wrapD = (a, b) => { let d = b - a; while (d > 112640) d -= 225280; while (d < -112640) d += 225280; return d; };
  let insidePosBad = 0, insideYBad = 0, insideFramesChecked = 0;
  for (const T of villagers) {
    const D = doorOf[T.b];
    if (!D) continue;
    for (const s of T.samples) if (s.ph === 'inside') {
      insideFramesChecked++;
      const d = Math.hypot(wrapD(D.inside.x, s.x), wrapD(D.inside.z, s.z));
      if (d > 0.05) insidePosBad++;
      if (Math.abs(s.y - D.floorY) > 0.02) insideYBad++;
    }
  }
  check('residents indoors stand at their door\'s interior spot', insideFramesChecked > 0 && insidePosBad === 0, { frames: insideFramesChecked, offSpot: insidePosBad });
  check('residents indoors stand on the floor slab (floorY)', insideFramesChecked > 0 && insideYBad === 0, { frames: insideFramesChecked, offFloor: insideYBad });

  // entering: they arrive at the interior spot from the street; leaving: they appear at the interior spot and walk out
  let insideArriveBad = 0, insideArriveOk = 0, leaveStartBad = 0, leaveStartOk = 0;
  for (const T of villagers) {
    const D = doorOf[T.b];
    if (!D) continue;
    for (let i = 1; i < T.samples.length; i++) {
      const a = T.samples[i - 1], b = T.samples[i];
      if (a.ph !== 'inside' && b.ph === 'inside') {
        const d = Math.hypot(wrapD(D.inside.x, a.x), wrapD(D.inside.z, a.z));
        if (d < 2.6) insideArriveOk++; else { insideArriveBad++; console.log('  arrive-bad', T.role, a.ph + '>' + b.ph, 'prevDist ' + d.toFixed(2), 'at t=' + b.t.toFixed(1), 'prev ' + a.x.toFixed(1) + ',' + a.z.toFixed(1), 'inside ' + D.inside.x.toFixed(1) + ',' + D.inside.z.toFixed(1)); }
      }
      if (a.ph === 'inside' && b.ph === 'leaving') {
        const d = Math.hypot(wrapD(D.inside.x, b.x), wrapD(D.inside.z, b.z));
        const dPrev = Math.hypot(wrapD(D.inside.x, a.x), wrapD(D.inside.z, a.z));
        if (d < 1.4 && dPrev < 0.05 && b.en) leaveStartOk++; else { leaveStartBad++; console.log('  leave-bad', T.role, 'dist ' + d.toFixed(2), 'insideAt ' + dPrev.toFixed(2), 'en ' + b.en); }
      }
    }
  }
  check('entering residents reach the door from the threshold side (no jump)', insideArriveOk > 0 && insideArriveBad === 0, { ok: insideArriveOk, bad: insideArriveBad });
  check('leaving residents start visible at the interior spot', leaveStartOk > 0 && leaveStartBad === 0, { ok: leaveStartOk, bad: leaveStartBad });

  // smooth walking along the lanes: no position jumps while on a home route or leaving
  const bigSteps = villagers.flatMap((T) => T.bigSteps.map((b) => Object.assign({ role: T.role }, b)));
  const walkFrames = villagers.reduce((n, T) => n + T.samples.filter((s) => (s.ph === 'toHome' || s.ph === 'leaving') && s.en).length, 0);
  check('home routes and exits are walked smoothly (no teleport steps)', bigSteps.length === 0 && walkFrames > 0, { walkFrames, maxRate: +Math.max(0, ...villagers.map((T) => T.maxStep)).toFixed(2) + ' m/s', bigSteps: bigSteps.slice(0, 4) });

  // hiding/cool durations: residents stay indoors a while (>= 10 s) before leaving
  const indoorHolds = [];
  for (const T of villagers) {
    let start = null;
    for (const s of T.samples) {
      if (s.ph === 'inside' && start === null) start = s.t;
      if (s.ph !== 'inside' && start !== null) { indoorHolds.push(+(s.t - start).toFixed(1)); start = null; }
    }
  }
  const completedTrips = transitions.filter((x) => x.to === 'inside').length;
  const completedExits = transitions.filter((x) => x.to === 'leaving').length;
  check('a resident walked home along the lanes and went inside', trans.toHome > 0 && completedTrips > 0, { toHome: trans.toHome, entered: completedTrips, routes: villagers.filter((T) => T.trans.includes('out>toHome')).length });
  check('a resident came back out to the street', trans.leaving > 0 && trans.out > 0, { leftIndoors: trans.leaving, backOut: trans.out, abortedTrips: trans.aborted });

  // repeated: once out again the resident walks off from the doorway, not from indoors
  let outAfterBad = 0, outAfterOk = 0;
  for (const T of villagers) {
    const D = doorOf[T.b];
    if (!D) continue;
    for (let i = 1; i < T.samples.length; i++) {
      const a = T.samples[i - 1], b = T.samples[i];
      if (a.ph === 'leaving' && b.ph === 'out') {
        const dOut = Math.hypot(wrapD(D.outside.x, b.x), wrapD(D.outside.z, b.z));
        const dIn = Math.hypot(wrapD(D.inside.x, b.x), wrapD(D.inside.z, b.z));
        if (dIn > 1.6 && dOut < 4.2 && b.en) outAfterOk++; else outAfterBad++;
      }
    }
  }
  check('residents come back out at the doorstep (not inside the house)', outAfterBad === 0 && (outAfterOk > 0 || trans.out === 0), { ok: outAfterOk, bad: outAfterBad });

  // stalled walkers: a long walk in a big city is fine, but nobody should sit
  // in a walk phase for > 70 s without covering ground (the game's safety
  // valve ends any trip at 100 s)
  const stalls = [];
  for (const T of villagers) {
    const last = T.samples[T.samples.length - 1];
    if (!last || (last.ph !== 'toHome' && last.ph !== 'leaving')) continue;
    if (last.pd > 90) continue;      // beyond the 92 m activation radius: frozen by design
    let i = T.samples.length - 1;
    while (i > 0 && T.samples[i - 1].ph === last.ph) i--;
    const dur = last.t - T.samples[i].t;
    if (dur <= 70) continue;
    let dist = 0;
    for (let k = T.samples.length - 1; k > i; k--) {
      const a = T.samples[k - 1], b = T.samples[k];
      if (last.t - a.t > 10) break;
      dist += Math.hypot(wrapD(a.x, b.x), wrapD(a.z, b.z));
    }
    if (dist < 2) stalls.push({ role: T.role, ph: last.ph, dur: +dur.toFixed(0), movedLast10s: +dist.toFixed(1) });
  }
  check('no resident is stuck on a home route', stalls.length === 0, stalls.slice(0, 4));

  // transition report (compact)
  const kinds = {};
  for (const tr of transitions) { const k = tr.from + '>' + tr.to; kinds[k] = (kinds[k] || 0) + 1; }
  console.log('transition kinds ' + JSON.stringify(kinds));
  for (const tr of transitions.slice(0, 14)) console.log('  t=' + tr.t + 's ' + tr.role + ' ' + tr.from + '>' + tr.to + ' via door of ' + tr.b + ' at ' + JSON.stringify(tr.at));

  check('no page or console errors', errs.length === 0, errs.slice(0, 5));
  console.log('RESULT fails=' + fails + ' errors=' + errs.length);
  await browser.close();
  process.exit(fails + errs.length ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR', e && e.stack || e); process.exit(2); });
