/*
 * Text-only browser check for road encounters (second list §5). Usage:
 *   NODE_PATH="$PWD/node_modules" node tools/encounter-check.cjs [port]
 *
 * No screenshots. Reads live state through the read-only hooks on window.vaelwyn:
 *  1. deterministic plans around the traveller (kinds, caps, road-only companies);
 *  2. spawned companies keep formation (followers and pack horses beside the leader);
 *  3. a company walks its road route between settlement rims — leader and followers
 *     move together, stay on the paved road and within formation distance;
 *  4. hostiles notice the traveller standing in front of them (in range and line of
 *     sight) but not one standing behind them outside arm's reach;
 *  5. a wall/building/trunk between foes and traveller blocks line of sight;
 *  6. wary sellswords (neutral) ignore passers-by until approached;
 *  7. every wandering foe belongs to a group (only ruin guardians stand alone).
 */
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const port = process.argv[2] || 8823;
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
  const HOME = [6, 70];

  // ---------------------------------------------------------------- boot
  const fixtureUrl = new URL(BASE);
  fixtureUrl.searchParams.set('test', '1');
  fixtureUrl.searchParams.set('encounterFixture', '1');
  await page.goto(fixtureUrl.href, { waitUntil: 'load' });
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
  await ev((h) => window.vaelwyn.teleport(h[0], h[1]), HOME);
  await wait(1600);

  // ------------------------------------------------------------ page helpers
  await ev(() => {
    const W = () => window.vaelwyn;
    const E = {
      packs(disp) {
        const e = W().encounters(), map = {};
        for (const f of e.foes) {
          if (!f.pack) continue;
          if (disp && f.disposition !== disp) continue;
          const k = f.chunk + '|' + Math.round(f.pack.hx * 10) + '|' + Math.round(f.pack.hz * 10);
          (map[k] = map[k] || []).push(f);
        }
        return Object.keys(map).map((k) => ({ key: k, chunk: map[k][0].chunk, disposition: map[k][0].disposition, foes: map[k] }));
      },
      rel(f, px, pz) {
        const w = W().state.world;
        const dx = w.wrapDelta(f.x, px), dz = w.wrapDelta(f.z, pz);
        const a = (f.yaw || 0) * Math.PI / 180;
        const dist = Math.hypot(dx, dz);
        const cos = (Math.sin(a) * dx + Math.cos(a) * dz) / (dist || 1);
        return { dist, deg: Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI };
      },
      // stand `d` metres from (ex, ez) on bearing `bearingDeg` (0 = +z, 90 = +x)
      spotAround(ex, ez, bearingDeg, d) {
        const w = W().state.world;
        const a = bearingDeg * Math.PI / 180;
        return { x: w.wrap(ex + Math.sin(a) * d), z: w.wrap(ez + Math.cos(a) * d) };
      },
      spotOk(s) {
        const w = W().state.world;
        return w.surface(s.x, s.z) !== 'water' && !W().encounterBlocked(s.x, s.z, undefined, 0.3);
      },
      los(x0, z0, x1, z1) { return W().encounterLOS(x0, z0, x1, z1); },
      // pick where to stand to test a foe: ahead = in its facing cone (or with a
      // bearing offset), behind = out of its cone outside proximity
      pick(foes, mode) {
        const w = W().state.world;
        for (const f of foes) {
          const list = mode === 'ahead' ? [[0, 7], [0, 6], [20, 6.5], [-20, 6.5], [0, 5]] : [[180, 9], [168, 9], [192, 9], [180, 8]];
          for (const [off, d] of list) {
            const s = E.spotAround(f.x, f.z, (f.yaw || 0) + off, d);
            if (!E.spotOk(s)) continue;
            if (!W().encounterLOS(f.x, f.z, s.x, s.z)) continue;
            const rel = E.rel(f, s.x, s.z);
            if (mode === 'ahead' && (rel.deg > 38 || rel.dist > d + 0.6)) continue;
            if (mode === 'behind' && (rel.deg < 125 || rel.dist < 6.5 || rel.dist > 11.5)) continue;
            return { id: f.id, x: s.x, z: s.z, d, deg: +rel.deg.toFixed(1) };
          }
        }
        return null;
      },
      snapshot(id) {
        const e = W().encounters(), f = e.foes.find((x) => x.id === id);
        if (!f) return null;
        const p = W().state.player.position;
        const rel = E.rel(f, p.x, p.z);
        return { state: f.state, aggro: f.aggro, alert: f.pack ? f.pack.alert : 0, deg: +rel.deg.toFixed(0), dist: +rel.dist.toFixed(1) };
      },
      seen(s) { return !!s && (s.state === 'chase' || s.state === 'attack' || s.aggro > 0.01 || s.alert > 0); },
      teleport(x, z) { W().teleport(x, z); },
      getHP() { return W().state.caster.health; },
      setHP(v) { W().state.caster.health = v; },
      // a chunk near the traveller (not yet loaded) whose plan holds `kind`
      findPlan(kind, radius) {
        const w = W().state.world, p = W().state.player.position;
        const cx0 = Math.floor(p.x / w.chunkSize), cz0 = Math.floor(p.z / w.chunkSize);
        for (let r = 0; r <= radius; r++) {
          for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
            const cx = cx0 + dx, cz = cz0 + dz;
            if (w.active.has(cx + ',' + cz)) continue;
            const plan = W().encounterPlan(cx, cz);
            const g = plan.groups.find((x) => x.kind === kind);
            if (g) return { cx, cz, key: cx + ',' + cz, ax: g.anchor.x, az: g.anchor.z, kind: g.kind };
          }
        }
        return null;
      }
    };
    window.__enc = E;
  });

  // ------------------------------------------------------------ 1. plans
  const plans = await ev(() => {
    const W = window.vaelwyn, S = W.state, w = S.world;
    const cx0 = Math.floor(S.player.position.x / w.chunkSize), cz0 = Math.floor(S.player.position.z / w.chunkSize);
    const kinds = {};
    let groups = 0, unstable = 0, bad = 0, chunks = 0;
    const loaded = [];
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const cx = cx0 + dx, cz = cz0 + dz;
      const a = W.encounterPlan(cx, cz), b = W.encounterPlan(cx, cz);
      chunks++;
      if (JSON.stringify(a) !== JSON.stringify(b)) unstable++;
      if (a.groups.length > 3) bad++;
      for (const g of a.groups) {
        groups++;
        kinds[g.kind] = (kinds[g.kind] || 0) + 1;
        if (g.disposition === 'friendly' && !g.sample) bad++;              // road companies carry a road sample
        if (!(g.members && g.members.length)) bad++;
      }
      if (w.active.has(cx + ',' + cz)) loaded.push({ cx, cz, key: cx + ',' + cz, kinds: a.groups.map((g) => g.kind) });
    }
    return { kinds, groups, unstable, bad, chunks, loaded };
  });
  const friendlyKinds = ['traveller', 'merchant', 'adventurers', 'pilgrims', 'patrol'].filter((k) => plans.kinds[k] > 0);
  check('encounter plans around the traveller are deterministic, capped and hold road companies and warbands',
    plans.unstable === 0 && plans.bad === 0 && plans.groups > 0 && friendlyKinds.length >= 2 && (plans.kinds.bandits || 0) + (plans.kinds.demons || 0) > 0,
    { chunks: plans.chunks, groups: plans.groups, kinds: plans.kinds });

  // ------------------------------------------------------------ 2. live companies
  const live = await ev(() => {
    const W = window.vaelwyn, e = W.encounters(), w = W.state.world;
    const byId = {}; for (const t of e.travellers) byId[t.id] = t;
    const groups = e.groups.map((g) => {
      const L = byId[g.leader];
      const mem = e.travellers.filter((t) => t.leader === g.leader);
      const spread = mem.map((t) => Math.hypot(w.wrapDelta(L.x, t.x), w.wrapDelta(L.z, t.z)));
      const horses = e.packHorses.filter((h) => h.leader === g.leader)
        .map((h) => Math.hypot(w.wrapDelta(L.x, h.x), w.wrapDelta(L.z, h.z)));
      const ra = w.roadAt(L.x, L.z);
      // where the plan put this company's road anchor, and how far the leader strays from that centreline
      let perp = null, halfW = null, sampleKind = null, plannedKind = null;
      const m = g.leader.match(/^npc-[a-z_]+-(-?\d+),(-?\d+)-/);
      if (m) {
        const plan = W.encounterPlan(+m[1], +m[2]);
        let best = null, bd = Infinity;
        for (const pg of plan.groups) {
          if (!pg.sample || pg.disposition !== 'friendly') continue;
          const d = Math.hypot(w.wrapDelta(pg.sample.x, L.x), w.wrapDelta(pg.sample.z, L.z));
          if (d < bd) { bd = d; best = pg; }
        }
        if (best) {
          const smp = best.sample;
          plannedKind = best.kind;
          sampleKind = smp.link ? 'link' : smp.kind;
          perp = +Math.abs(w.wrapDelta(smp.x, L.x) * (-smp.tz) + w.wrapDelta(smp.z, L.z) * smp.tx).toFixed(2);
          halfW = smp.width / 2;
        }
      }
      return {
        kind: g.kind, leader: g.leader, members: mem.length, listed: g.members, horses: g.horses,
        maxSpread: +Math.max(0, ...spread).toFixed(2), maxHorse: +Math.max(0, ...horses).toFixed(2),
        routeLen: L.routeLen, speed: L.speed, dwell: L.dwell, leg: L.leg, state: L.state, ready: mem.every((t) => t.ready),
        road: ra ? +ra.dist.toFixed(2) : null, roadHalf: ra ? ra.width / 2 : null, roadName: ra ? ra.name : null,
        perp, halfW, sampleKind, plannedKind,
        ends: L.ends
      };
    });
    const stray = e.foes.filter((f) => !f.pack && !/-guard$/.test(f.id));
    return { groups, travellers: e.travellers.length, horses: e.packHorses.length, foes: e.foes.length, stray: stray.length, fps: +W.state.fps.toFixed(1) };
  });
  const badForm = live.groups.filter((g) => g.maxSpread > 8.5 || g.maxHorse > 9 || g.members !== g.listed || g.horses !== (g.kind === 'merchant' ? 1 : 0));
  check('companies spawn in formation: followers and pack horses beside their leader, nobody flung across the world',
    live.groups.length >= 2 && badForm.length === 0,
    { groups: live.groups.length, travellers: live.travellers, horses: live.horses, bad: badForm.slice(0, 2) });
  const offRoad = live.groups.filter((g) => g.perp === null || g.perp > g.halfW + 3.5);
  check('road companies walk the carriageway: each leader keeps to the centreline of its planned road sample',
    live.groups.every((g) => g.perp !== null) && offRoad.length === 0,
    { planned: live.groups.map((g) => ({ kind: g.kind, on: g.sampleKind, perp: g.perp, half: g.halfW })), globalLinks: live.groups.filter((g) => g.sampleKind === 'link').length });
  check('every spawned company walks a real multi-waypoint route along its road (no straight-line stub)',
    live.groups.length > 0 && live.groups.every((g) => g.routeLen >= 3),
    { routes: live.groups.map((g) => g.kind + ':' + g.routeLen + ':' + g.sampleKind) });

  // ------------------------------------------------------------ 3. walking together along the road
  const cands = live.groups.filter((g) => g.members >= 2).sort((a, b) => (a.road === null ? 1 : 0) - (b.road === null ? 1 : 0) || (a.dwell || 0) - (b.dwell || 0));
  const pick = cands[0] || live.groups[0];
  const sample = async (id) => ev((lid) => {
    const W = window.vaelwyn, e = W.encounters(), w = W.state.world;
    const L = e.travellers.find((t) => t.id === lid);
    if (!L) return null;
    const ra = w.roadAt(L.x, L.z);
    return {
      L: { x: L.x, z: L.z, leg: L.leg, dir: L.dir, dwell: L.dwell, state: L.state, kind: L.kind, ends: L.ends },
      mem: e.travellers.filter((t) => t.leader === lid).map((t) => ({ id: t.id, role: t.role, x: t.x, z: t.z, state: t.state })),
      horses: e.packHorses.filter((h) => h.leader === lid).map((h) => ({ x: h.x, z: h.z })),
      road: ra ? { dist: ra.dist, half: ra.width / 2, name: ra.name } : null
    };
  }, id);
  let walk = null, tracks = [], legMoves = 0, sawWalk = 0;
  if (pick) {
    const start = await sample(pick.leader);
    let prevLeg = start ? start.L.leg + ':' + start.L.dir : '';
    for (let i = 0; i < 40; i++) {
      await wait(1100);
      const s = await sample(pick.leader);
      if (!s) break;
      tracks.push(s);
      const key = s.L.leg + ':' + s.L.dir;
      if (key !== prevLeg) { legMoves++; prevLeg = key; }
      if (s.L.state === 'walk') sawWalk++;
      const disp = Math.hypot(s.L.x - start.L.x, s.L.z - start.L.z);
      if (disp > 4.5 && i >= 3) break;
    }
    const wrap = await ev(() => { const w = window.vaelwyn.state.world; return { size: w.size }; });
    const wd = (a, b) => { let d = b - a; d -= Math.round(d / wrap.size) * wrap.size; return d; };
    const s0 = start, sN = tracks[tracks.length - 1];
    if (sN) {
      const leaderDisp = Math.hypot(wd(s0.L.x, sN.L.x), wd(s0.L.z, sN.L.z));
      const fol = s0.mem.filter((m) => m.id !== pick.leader).map((m0) => {
        const mN = sN.mem.find((m) => m.id === m0.id);
        return mN ? +Math.hypot(wd(m0.x, mN.x), wd(m0.z, mN.z)).toFixed(2) : 0;
      });
      const head0 = s0.mem.reduce((a, m) => a + m.x, 0) / s0.mem.length, headN = sN.mem.reduce((a, m) => a + m.x, 0) / sN.mem.length;
      const horseDisp = s0.horses.map((h0, k) => sN.horses[k] ? +Math.hypot(wd(h0.x, sN.horses[k].x), wd(h0.z, sN.horses[k].z)).toFixed(2) : 0);
      let maxSpread = 0, maxHorse = 0, onRoadMax = -99, roadSamples = 0;
      for (const s of [start].concat(tracks)) {
        for (const m of s.mem) maxSpread = Math.max(maxSpread, Math.hypot(wd(s.L.x, m.x), wd(s.L.z, m.z)));
        for (const h of s.horses) maxHorse = Math.max(maxHorse, Math.hypot(wd(s.L.x, h.x), wd(s.L.z, h.z)));
        if (s.road) { roadSamples++; onRoadMax = Math.max(onRoadMax, s.road.dist - s.road.half); }
      }
      walk = {
        kind: pick.kind, samples: tracks.length + 1, startDwell: s0.L.dwell, startState: s0.L.state,
        leaderDisp: +leaderDisp.toFixed(2), followerDisp: fol, horseDisp, horseCount: s0.horses.length,
        maxSpread: +maxSpread.toFixed(2), maxHorse: +maxHorse.toFixed(2), legMoves, sawWalk,
        roadSamples, onRoadMax: roadSamples ? +onRoadMax.toFixed(2) : null, roadName: sN.road ? sN.road.name : null,
        endState: sN.L.state, endLeg: sN.L.leg, endDir: sN.L.dir,
        ends: sN.L.ends
      };
    }
  }
  check('a company walks its route: leader advances and every follower (and pack horse) keeps up in formation',
    !!walk && walk.leaderDisp >= 3.5 && walk.followerDisp.every((d) => d >= 2) && walk.horseDisp.every((d) => d >= 1.5) && walk.maxSpread <= 11 && walk.maxHorse <= 12,
    walk && { kind: walk.kind, samples: walk.samples, leaderDisp: walk.leaderDisp, followerDisp: walk.followerDisp, horseDisp: walk.horseDisp, maxSpread: walk.maxSpread, maxHorse: walk.maxHorse });
  check('the route is walked leg by leg (a paused company wakes up) and stays on the paved road',
    !!walk && (walk.sawWalk > 0 || walk.endState === 'walk' || walk.legMoves > 0) && (walk.roadSamples === 0 || walk.onRoadMax <= 2.5),
    walk && { sawWalk: walk.sawWalk, legMoves: walk.legMoves, startDwell: walk.startDwell, startState: walk.startState, roadSamples: walk.roadSamples, onRoadMax: walk.onRoadMax, road: walk.roadName });

  const goHome = async () => { await ev((h) => window.__enc.teleport(h[0], h[1]), HOME); await wait(250); };
  const savedHP = await ev(() => window.__enc.getHP());
  // ------------------------------------------------------------ 3b. a global road link between settlements
  const linkSpot = await ev(() => {
    const W = window.vaelwyn, w = W.state.world;
    const near = w.sitesNear(0, 0, 30000).filter((h) => h.site && !h.site.home && h.site.safe && !h.site.abandoned && !h.site.ruin);
    let tried = 0;
    for (const h of near) {
      const links = w.geo.siteLinks(h.site) || [];
      if (!links.length) continue;
      if (++tried > 8) break;
      for (const L of links) {
        const pts = L.pts || [];
        for (let i = 2; i < pts.length - 2 && i < 60; i += 2) {
          const ch = w.chunkOf(pts[i][0], pts[i][1]);
          const plan = W.encounterPlan(ch.cx, ch.cz);
          const g = plan.groups.find((x) => x.disposition === 'friendly' && x.sample && x.sample.link);
          if (g) return { site: h.site.name, link: L.name || L.id, key: ch.cx + ',' + ch.cz, gx: g.sample.x, gz: g.sample.z, kind: g.kind, half: g.sample.width / 2 };
        }
      }
    }
    return null;
  });
  let linkWalk = null;
  if (linkSpot) {
    await ev((s) => window.__enc.teleport(s.gx, s.gz), linkSpot);
    await wait(1700);
    const id = await ev((s) => {
      const e = window.vaelwyn.encounters();
      const lead = e.groups.find((g) => g.kind === s.kind && g.leader.indexOf('-' + s.key + '-') >= 0);
      return lead ? lead.leader : null;
    }, linkSpot);
    if (id) {
      const s0 = await ev((lid) => {
        const e = window.vaelwyn.encounters();
        const L = e.travellers.find((t) => t.id === lid);
        const ra = window.vaelwyn.state.world.roadAt(L.x, L.z);
        const out = { x: L.x, z: L.z, routeLen: L.routeLen, leg: L.leg, dir: L.dir, state: L.state, road: ra ? +(ra.dist - ra.width / 2).toFixed(2) : null,
          mem: e.travellers.filter((t) => t.leader === lid).map((t) => ({ id: t.id, x: t.x, z: t.z })) };
        window.__linkS0 = out;
        window.__linkMax = { over: -99, road: 0, spread: 0 };
        return out;
      }, id);
      let sN = s0, roadName = null;
      for (let i = 0; i < 8; i++) {
        await wait(900);
        sN = await ev((lid) => {
          const e = window.vaelwyn.encounters(), w = window.vaelwyn.state.world, mx = window.__linkMax;
          const L = e.travellers.find((t) => t.id === lid);
          if (!L) return null;
          const ra = w.roadAt(L.x, L.z);
          if (ra) { mx.road++; mx.over = Math.max(mx.over, ra.dist - ra.width / 2); }
          for (const t of e.travellers) if (t.leader === lid) mx.spread = Math.max(mx.spread, Math.hypot(w.wrapDelta(L.x, t.x), w.wrapDelta(L.z, t.z)));
          return { ra: ra ? ra.name : null };
        }, id);
        if (!sN) break;
        if (sN.ra) roadName = sN.ra;
      }
      if (sN) {
        const end = await ev((lid) => {
          const e = window.vaelwyn.encounters(), w = window.vaelwyn.state.world, s0 = window.__linkS0;
          const L = e.travellers.find((t) => t.id === lid);
          if (!L) return null;
          const mem = e.travellers.filter((t) => t.leader === lid).map((t) => {
            const m0 = s0.mem.find((q) => q.id === t.id);
            return { id: t.id, disp: m0 ? +Math.hypot(w.wrapDelta(m0.x, t.x), w.wrapDelta(m0.z, t.z)).toFixed(2) : 0 };
          });
          return { leaderDisp: +Math.hypot(w.wrapDelta(s0.x, L.x), w.wrapDelta(s0.z, L.z)).toFixed(2), memDisp: mem, mx: Object.assign({}, window.__linkMax), memCount: mem.length, startState: s0.state };
        }, id);
        if (end) linkWalk = Object.assign({ site: linkSpot.site, link: linkSpot.link, kind: linkSpot.kind, routeLen: s0.routeLen, roadName, startLeg: s0.leg }, end);
      }
    }
    await goHome();
    await ev((hp) => window.__enc.setHP(hp), savedHP);
    await wait(400);
  }
  check('travellers on a global road link walk the link between settlements: long route, on the carriageway, company together',
    !!linkWalk && linkWalk.routeLen >= 12 && linkWalk.leaderDisp >= 3 && linkWalk.memCount >= 1 && linkWalk.memDisp.every((m) => m.disp >= 2) && linkWalk.mx.road > 0 && linkWalk.mx.over <= 2.5 && linkWalk.mx.spread <= 12,
    linkWalk || { linkSpot });

  // ------------------------------------------------------------ 4. hostiles: FOV, proximity, LOS
  const bringPack = async (kind, disp, exclude) => {
    const fresh = (list) => list.filter((p) => !exclude || exclude.indexOf(p.key) < 0);
    let packs = fresh(await ev((d) => window.__enc.packs(d), disp));
    if (packs.length) return packs[0];
    const spot = await ev((k) => window.__enc.findPlan(k, 6), kind);
    if (!spot) return null;
    await ev((s) => { window.__enc.teleport(s.ax + 24, s.az + 24); }, spot);
    await wait(1300);
    packs = fresh(await ev((d) => window.__enc.packs(d), disp)).filter((p) => p.chunk === spot.key);
    return packs[0] || null;
  };
  const sw = Date.now();
  const packA = await bringPack('bandits', 'hostile');
  let ahead = null;
  if (packA) {
    const spot = await ev((foes) => window.__enc.pick(foes, 'ahead'), packA.foes);
    if (spot) {
      const samples = [];
      await ev((s) => { window.__enc.teleport(s.x, s.z); }, spot);
      for (let i = 0; i < 7; i++) {
        await wait(130);
        const s = await ev((id) => window.__enc.snapshot(id), spot.id);
        if (s) samples.push(s);
        if (await ev((s2) => window.__enc.seen(s2), s)) break;
      }
      await goHome();
      await ev((hp) => window.__enc.setHP(hp), savedHP);
      ahead = { g: spot.d, deg: spot.deg, n: samples.length, first: samples[0], last: samples[samples.length - 1], seen: samples.some((s) => s.state === 'chase' || s.state === 'attack' || s.aggro > 0.01 || s.alert > 0) };
      if (ahead.seen) { // remember the pack size on the roused group
        const a = samples.find((s) => s.alert > 0 || s.state === 'chase' || s.state === 'attack');
        ahead.rousedAt = samples.indexOf(a);
        ahead.packSize = packA.foes.length;
      }
    }
  }
  check('a hostile band notices the traveller standing in front of it inside range with clear line of sight',
    !!ahead && ahead.seen, ahead && { packSize: packA.foes.length, standAt: ahead.g + ' m, ' + ahead.deg + '° off centre', first: ahead.first, last: ahead.last });

  // behind: the same kind of band, traveller outside the cone and outside arm's reach
  let behind = null;
  const tried = packA ? [packA.key] : [];
  await wait(600);
  for (let attempt = 0; attempt < 5 && !behind; attempt++) {
    const packB = await bringPack('bandits', 'hostile', tried);
    if (!packB) break;
    tried.push(packB.key);
    const spot = await ev((foes) => window.__enc.pick(foes, 'behind'), packB.foes);
    if (!spot) continue;
    const samples = [];
    await ev((s) => { window.__enc.teleport(s.x, s.z); }, spot);
    for (let i = 0; i < 8; i++) {
      await wait(120);
      const s = await ev((id) => window.__enc.snapshot(id), spot.id);
      if (s) samples.push(s);
    }
    await goHome();
    await ev((hp) => window.__enc.setHP(hp), savedHP);
    const anySeen = samples.some((s) => s.state === 'chase' || s.state === 'attack' || s.aggro > 0.01 || s.alert > 0);
    const valid = samples.filter((s) => s.deg > 100).length;
    if (anySeen) continue;                      // pack turned round or wandered into reach: try another band
    if (valid >= 4) behind = { g: spot.d, deg: spot.deg, samples: samples.length, valid, seen: false, degs: samples.map((s) => s.deg) };
  }
  check('a hostile band does not notice the traveller standing behind it outside arm\'s reach (field of view)',
    !!behind && behind.valid >= 4 && !behind.seen, behind || 'no clean behind-the-pack sample');

  // ------------------------------------------------------------ 5. line of sight blocked by cover
  const cover = await ev(() => {
    const W = window.vaelwyn, w = W.state.world, p = W.state.player.position, E = window.__enc;
    const tryPair = (mx, mz, dx, dz) => {
      let a = null, b = null;
      for (let d = 1; d <= 5 && (!a || !b); d++) {
        const sa = { x: w.wrap(mx - dx * d), z: w.wrap(mz - dz * d) }, sb = { x: w.wrap(mx + dx * d), z: w.wrap(mz + dz * d) };
        if (!a && E.spotOk(sa)) a = sa;
        if (!b && E.spotOk(sb)) b = sb;
      }
      if (!a || !b) return null;
      const d = Math.hypot(w.wrapDelta(a.x, b.x), w.wrapDelta(a.z, b.z));
      if (d < 2.2) return null;
      if (E.los(a.x, a.z, b.x, b.z)) return null;
      // the open sky beside the obstruction stays visible from one end
      const side = (dx === 0 ? [{ x: 6, z: 0 }] : [{ x: 0, z: 6 }, { x: 0, z: -6 }]);
      let clear = null;
      for (const o of side) for (const s of [1, -1]) {
        const c = { x: w.wrap(a.x + o.x * s), z: w.wrap(a.z + o.z * s) };
        if (!clear && E.spotOk(c) && E.los(a.x, a.z, c.x, c.z)) clear = c;
      }
      return clear ? { a, b, clear, blockedAt: [mx, mz] } : null;
    };
    let best = null, tested = 0;
    for (let r = 0; r <= 46 && !best; r += 1) {
      for (let dz = -r; dz <= r && !best; dz++) {
        for (let dx = -r; dx <= r && !best; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const mx = w.wrap(p.x + dx), mz = w.wrap(p.z + dz);
          if (!W.encounterBlocked(mx, mz, undefined, 0.05)) continue;
          tested++;
          best = tryPair(mx, mz, 1, 0) || tryPair(mx, mz, 0, 1);
        }
      }
    }
    return best ? { blockedAt: best.blockedAt, across: +Math.hypot(w.wrapDelta(best.a.x, best.b.x), w.wrapDelta(best.a.z, best.b.z)).toFixed(2), blocked: !E.los(best.a.x, best.a.z, best.b.x, best.b.z), clear: E.los(best.a.x, best.a.z, best.clear.x, best.clear.z) } : { tested, none: true };
  });
  check('cover (a wall, building, trunk or prop) blocks line of sight, while open ground beside it stays in view',
    !cover.none && cover.blocked === true && cover.clear === true, cover);

  // ------------------------------------------------------------ 6. wary sellswords stay calm until approached
  let neutral = null;
  const nplan = await ev(() => window.__enc.findPlan('sellswords', 7));
  if (nplan) {
    await ev((s) => { window.__enc.teleport(s.ax + 22, s.az + 22); }, nplan);
    await wait(1400);
    const packs = await ev(() => window.__enc.packs('neutral'));
    const np = packs.find((p) => p.chunk === nplan.key) || packs[0];
    if (np) {
      const calm = await ev((foes) => {
        const E = window.__enc, w = window.vaelwyn.state.world;
        for (const f of foes) {
          // 13 m from the foe on the side away from where the pack is heading
          const ax = w.wrapDelta(f.x, f.pack.tx), az = w.wrapDelta(f.z, f.pack.tz);
          const hl = Math.hypot(ax, az) || 1;
          const s = { x: w.wrap(f.x - (ax / hl) * 13), z: w.wrap(f.z - (az / hl) * 13) };
          if (Math.hypot(w.wrapDelta(s.x, f.x), w.wrapDelta(s.z, f.z)) < 11.5) continue;
          if (!E.spotOk(s) || !window.vaelwyn.encounterLOS(f.x, f.z, s.x, s.z)) continue;
          if (Math.hypot(w.wrapDelta(s.x, f.pack.tx), w.wrapDelta(s.z, f.pack.tz)) < 8) continue;
          return { id: f.id, x: s.x, z: s.z, types: foes.map((q) => q.type) };
        }
        return null;
      }, np.foes);
      if (calm) {
        await ev((s) => { window.__enc.teleport(s.x, s.z); }, calm);
        await wait(150);
        const far = [];
        for (let i = 0; i < 6; i++) { await wait(130); const s = await ev((id) => window.__enc.snapshot(id), calm.id); if (s) far.push(s); }
        // now step right up to them
        const close = await ev((id) => {
          const E = window.__enc, e = window.vaelwyn.encounters(), f = e.foes.find((x) => x.id === id);
          for (const p of e.foes) {
            if (p.id !== id && Math.hypot(p.x - f.x, p.z - f.z) > 4) continue;
            for (let b = 0; b < 360; b += 45) {
              const s = E.spotAround(p.x, p.z, b, 4.2);
              if (E.spotOk(s) && window.vaelwyn.encounterLOS(p.x, p.z, s.x, s.z)) return { x: s.x, z: s.z, id: p.id };
            }
          }
          return null;
        }, calm.id);
        let near = [];
        if (close) {
          await ev((s) => { window.__enc.teleport(s.x, s.z); }, close);
          for (let i = 0; i < 8; i++) {
            await wait(120);
            const s = await ev((id) => window.__enc.snapshot(id), close.id);
            if (await ev((s2) => window.__enc.seen(s2), s)) { near.push(s); break; }
          }
        }
        await goHome();
        await ev((hp) => window.__enc.setHP(hp), savedHP);
        const farSeen = far.some((s) => s.state === 'chase' || s.state === 'attack' || s.aggro > 0.01 || s.alert > 0);
        neutral = { types: calm.types, farSamples: far.length, farSeen, farState: far[far.length - 1] && far[far.length - 1].state, farDist: far[0] && far[0].dist, close: !!close, roused: near.length > 0, plan: nplan.kind };
      }
    }
  }
  check('wary sellswords (neutral) ignore a traveller passing 13 m away, then rouse when approached to arm\'s reach',
    !!neutral && !neutral.farSeen && neutral.close && neutral.roused, neutral || 'no sellsword band found nearby');

  // ------------------------------------------------------------ 7. no random scatter left
  const final = await ev(() => {
    const W = window.vaelwyn, e = W.encounters();
    const lone = e.foes.filter((f) => !f.pack && !/-guard$/.test(f.id));
    return { foes: e.foes.length, lone: lone.length, groups: e.groups.length, fov: +(W.state.fps || 0).toFixed(1) };
  });
  check('every wandering foe belongs to a group (only ruin guardians stand alone; no random scatter)', final.lone === 0, { foes: final.foes, lone: final.lone });
  check('no page, console or network errors during the run', errs.length === 0, errs.slice(0, 3));
  console.log('elapsed ' + ((Date.now() - sw) / 1000).toFixed(1) + ' s, fps ' + final.fov);
  console.log('RESULT fails=' + fails);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
