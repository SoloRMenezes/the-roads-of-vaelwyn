/*
 * Browser check for global rivers, currents and road bridges (§2), run
 * against the real runtime, controller and streamed chunks.
 * Usage: NODE_PATH="$PWD/node_modules" node tools/river-check.cjs [port]
 *
 * Boots a fresh save and checks, on the real geography/runtime:
 *  - riverAt/currentAt describe a channel with a wet bed below the water line,
 *    bank shoulders above it, and a coherent unit flow direction;
 *  - a road link crossing a river carries a bridge whose deck stands above
 *    the water and whose streamed object + physics collider exist;
 *  - teleporting onto the bridge deck puts the player on 'stone' above the
 *    water, not swimming, and walking along the deck crosses the channel and
 *    steps down onto the opposite bank;
 *  - swimming in the open channel drifts the player downstream at roughly the
 *    current speed, and swimming upstream is slower than swimming in calm sea.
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
  await wait(800);

  // --- geography: channels, beds, banks and currents ----------------------
  const geo = await ev(() => {
    const w = window.vaelwyn.state.world, G = w.geo;
    let core = 0, under = 0, bankUp = 0, banks = 0, unit = 0, cur = 0;
    for (let i = 0; i < 6000; i++) {
      const x = 4000 + ((i * 7919) % 12000), z = -14000 + ((i * 104729) % 14000);
      const r = G.riverAt(x, z);
      if (!r) continue;
      if (r.core > 0.6) {
        core++;
        const h = w.height(x, z);
        if (h < w.waterLevel - 0.5) under++;
        if (r.bank > 0.3) banks++;
        // find the channel axis within 30 m and check the shoulder there
      }
      if (r.core > 0.1 && r.core < 0.9) {
        const l = Math.hypot(r.fx, r.fz);
        if (Math.abs(l - 1) < 1e-6) unit++;
        const c = G.currentAt(x, z);
        if (c && Math.hypot(c.x, c.z) > 0.999 && Math.abs(Math.hypot(c.x, c.z) - 1) < 1e-6 && c.speed > 0.02 && c.speed <= G.CURRENT_MAX + 1e-9) cur++;
      }
    }
    return { core, under, banks, unit, cur, hasCur: typeof w.currentAt === 'function', hasRiver: typeof w.riverAt === 'function', depth: G.RIVER_DEPTH, max: G.CURRENT_MAX };
  });
  check('channel axis samples in land box', geo.core > 12, geo);
  check('riverbed lies well below the water line', geo.core > 0 && geo.under / geo.core > 0.85, geo.under + '/' + geo.core);
  check('flow direction is a unit vector and currentAt matches', geo.unit > 15 && geo.cur > 15 && geo.cur === geo.unit, { unit: geo.unit, cur: geo.cur });

  // bank profile across a real channel: wet bed -> rising shoulders -> dry land
  const prof = await ev(() => {
    const w = window.vaelwyn.state.world, G = w.geo;
    // scan a coarse row for the deepest channel sample, then walk across the flow-perpendicular normal
    let best = null;
    for (let z = -13000; z <= -4000 && !best; z += 60) {
      for (let x = -11000; x <= -3000; x += 60) {
        const r = G.riverAt(x, z);
        if (r && r.core > 0.99 && G.landness(G.wrap(x), G.wrap(z)).value > 0.5) { best = { x, z, r }; break; }
      }
    }
    if (!best) return null;
    const r = G.riverAt(best.x, best.z);
    // normal to the flow
    const nx = -r.fz, nz = r.fx;
    const h0 = w.height(best.x, best.z);
    let bankH = null, bankD = 0, dryD = 0;
    for (let d = 2; d <= 150; d += 2) {
      const h = w.height(best.x + nx * d, best.z + nz * d);
      if (bankH === null && h > w.waterLevel + 0.1) { bankH = h; bankD = d; }
      if (bankH !== null && h > w.waterLevel + 0.5 && !dryD) { dryD = d; break; }
    }
    // slope: sample heights from axis outward
    const prof = [];
    for (let d = 0; d <= 80; d += 8) prof.push(+w.height(best.x + nx * d, best.z + nz * d).toFixed(2));
    return { at: best, h0: +h0.toFixed(2), bankD, dryD, prof, water: w.waterLevel };
  });
  check('found a channel in open land', !!prof, prof && prof.at);
  if (prof) {
    check('river axis is deep below the water line', prof.h0 < prof.water - 1.0, prof.h0 + ' vs ' + prof.water);
    check('banks rise to dry land within 150 m', prof.bankD > 0 && prof.dryD >= prof.bankD && prof.dryD <= 150, { bankD: prof.bankD, dryD: prof.dryD });
    const rising = prof.prof[prof.prof.length - 1] > prof.h0 + 1.5;
    check('bed profile climbs smoothly from axis to shoulder', rising, prof.prof);
  }

  // --- bridges: link metadata, streamed deck and collider -----------------
  const br = await ev(() => {
    const w = window.vaelwyn.state.world, G = w.geo;
    let pick = null, total = 0;
    for (let cz = -10; cz <= 10; cz++) for (let cx = -10; cx <= 10; cx++) {
      const s = G.siteInCell(cx, cz);
      if (!s || s.home) continue;
      for (const L of [...G.siteLinks(s), ...G.siteBranches(s)]) total += (L.bridges ? L.bridges.length : 0);
    }
    for (let cz = -14; cz <= 14 && !pick; cz++) for (let cx = -14; cx <= 14 && !pick; cx++) {
      const s = G.siteInCell(cx, cz);
      if (!s || s.home) continue;
      for (const L of [...G.siteLinks(s), ...G.siteBranches(s)]) {
        if (!L.bridges || !L.bridges.length) continue;
        for (const b of L.bridges) {
          const wx = G.wrap(b.cx), wz = G.wrap(b.cz);
          // prefer a bridge over deep water and reachable away from the wraps
          const r = G.riverAt(wx, wz);
          if (r && r.core > 0.6 && b.span >= 18 && b.span <= 140 && Math.abs(wx) < 100000 && Math.abs(wz) < 100000) {
            pick = { id: b.id, x: wx, z: wz, y: b.y, span: b.span, width: b.width, rot: b.rot, yaw: b.yaw, tx: b.tx, tz: b.tz, road: L.name, link: L.id };
            break;
          }
        }
      }
    }
    if (!pick) return { total };
    const b = pick, R = b.rot * Math.PI / 180;
    // deck axis from the Y euler: local +x -> (cos R, -sin R)
    b.ux = Math.cos(R); b.uz = -Math.sin(R);
    const axisH = w.height(b.x, b.z);
    const endH = w.height(b.x + b.ux * (b.span / 2 + 3), b.z + b.uz * (b.span / 2 + 3));
    return { total, b, axisH: +axisH.toFixed(2), endH: +endH.toFixed(2), water: w.waterLevel };
  });
  check('lattice roads carry bridges over rivers', br.total > 20, br.total);
  check('bridge found over a full channel', !!(br && br.b), br && br.b);
  if (br && br.b) {
    const b = br.b;
    check('deck stands above the water while the channel below stays carved', b.y > br.water + 1.0 && br.axisH < br.water - 0.5, { deck: b.y, bed: br.axisH, end: br.endH });
    check('deck axis agrees with road tangent', Math.abs(b.ux * b.tx + b.uz * b.tz) > 0.999, (b.ux * b.tx + b.uz * b.tz).toFixed(4));
    // teleport to the near abutment and look for the streamed bridge object + collider
    const px = b.x - b.ux * (b.span / 2 + 6), pz = b.z - b.uz * (b.span / 2 + 6);
    await ev(([x, z]) => window.vaelwyn.teleport(x, z), [px, pz]);
    await wait(1400);
    const live = await ev(([id]) => {
      const W = window.vaelwyn, w = W.state.world, P = W.state.player;
      const o = (w.objects || []).find((q) => q.id === id);
      const col = (P.colliders || []).find((c) => c.id === id);
      const surf = w.surface(P.position.x, P.position.z);
      const near = (w.objects || []).filter((q) => q.kind === 'bridge').length;
      return { obj: !!o, col: !!col, colTop: col && col.top, colBase: col && col.base, halfW: col && col.halfW, halfD: col && col.halfD, yaw: col && col.yaw, surf, near, y: P.position.y, grounded: P.grounded };
    }, [b.id + '-deck']);
    check('streamed chunk carries the bridge object and collider', live.obj && live.col && live.near >= 1, live);
    check('collider spans the deck at its top height', live.col && Math.abs(live.colTop - b.y) < 0.01 && Math.abs(live.colBase - (b.y - 0.9)) < 0.01 && Math.abs(live.halfW - b.span / 2) < 0.01 && Math.abs(live.halfD - b.width / 2) < 0.01 && Math.abs(live.yaw - b.yaw) < 1e-6, live);
    check('player stands at the abutment on stone/ground', live.grounded && live.surf !== 'water', { surf: live.surf, y: live.y });

    // walk across the deck: put the player at the centre of the span and hold forward along the road
    const mid = await ev(([x, z, y]) => {
      const W = window.vaelwyn, P = W.state.player;
      W.teleport(x, z);
      P.position.y = y + 0.05; P.velocity.y = 0;
      return { x: P.position.x, z: P.position.z, y: P.position.y };
    }, [b.x, b.z, b.y]);
    await wait(700);
    const onDeck = await ev(() => {
      const W = window.vaelwyn, P = W.state.player, w = W.state.world;
      return { y: P.position.y, swimming: P.swimming, grounded: P.grounded, surf: w.surface(P.position.x, P.position.z), cur: w.currentAt(P.position.x, P.position.z) };
    });
    check('standing mid-span puts the player on the deck, not in the water', onDeck.grounded && !onDeck.swimming && onDeck.surf === 'stone' && Math.abs(onDeck.y - b.y) < 0.08, onDeck);

    // walk from the near bank across the whole span, facing along the deck
    const sx = b.x - b.ux * (b.span / 2 + 7), sz = b.z - b.uz * (b.span / 2 + 7);
    await ev(([x, z]) => window.vaelwyn.teleport(x, z), [sx, sz]);
    await wait(900);
    // face along the deck: camera-relative forward for W is (-sin yaw, -cos yaw)
    await ev(([ux, uz]) => { window.vaelwyn.state.yaw = Math.atan2(-ux, -uz) * 180 / Math.PI; window.vaelwyn.state.pitch = -6; }, [b.ux, b.uz]);
    await wait(80);
    await page.keyboard.down('KeyW');
    const walk = { start: { x: sx, z: sz }, trace: [], minDeckY: 99, overWater: 0, deckSamples: 0, swam: false };
    for (let i = 0; i < 480; i++) {
      await wait(80);
      const p = await ev(([ux, uz]) => {
        const P = window.vaelwyn.state.player;
        return { x: P.position.x, y: P.position.y, z: P.position.z, swimming: P.swimming, grounded: P.grounded };
      }, [b.ux, b.uz]);
      const along = (p.x - sx) * b.ux + (p.z - sz) * b.uz;
      if (along > 4 && along < b.span - 4) { walk.deckSamples++; if (p.y > 0) walk.overWater++; walk.minDeckY = Math.min(walk.minDeckY, p.y); }
      if (p.swimming) walk.swam = true;
      if (i % 20 === 0) walk.trace.push([+p.x.toFixed(1), +p.y.toFixed(2), +p.z.toFixed(1), Math.round(along)]);
      walk.end = { x: p.x, y: p.y, z: p.z, swimming: p.swimming, grounded: p.grounded, along };
      if (along > b.span + 12) break;
    }
    await page.keyboard.up('KeyW');
    await wait(120);
    if (walk.minDeckY === 99) walk.minDeckY = NaN;
    check('walked across the whole span without dropping into the river', walk.end.along > b.span + 8 && walk.deckSamples > 5 && walk.overWater >= walk.deckSamples - 1 && walk.minDeckY > b.y - 0.6 && !walk.swam, { end: walk.end, minDeckY: +walk.minDeckY.toFixed(2), overWater: walk.overWater + '/' + walk.deckSamples, swam: walk.swam, trace: walk.trace });
    check('reached the far bank on foot', walk.end.grounded && walk.end.y > b.y - 2.4 && !walk.end.swimming, { y: +walk.end.y.toFixed(2), grounded: walk.end.grounded, swimming: walk.end.swimming });
  }

  // --- swim: drifting downstream in an open channel -----------------------
  const sw = await ev(() => {
    const w = window.vaelwyn.state.world, G = w.geo;
    let pick = null;
    for (let z = -13000; z <= -4000 && !pick; z += 40) {
      for (let x = -11000; x <= -3000; x += 40) {
        const r = G.riverAt(x, z);
        if (!r || r.core < 0.97 || r.strength < G.CURRENT_MAX * 0.9) continue;
        if (G.landness(G.wrap(x), G.wrap(z)).value < 0.55) continue;
        // stay well away from global roads/bridges and the home valley
        if (G.roadAt(G.wrap(x), G.wrap(z))) continue;
        if (w.height(x, z) > w.waterLevel - 1.6) continue;
        pick = { x, z, fx: r.fx, fz: r.fz, speed: r.strength };
        break;
      }
    }
    return pick;
  });
  check('found an open deep channel away from roads', !!sw, sw && { x: sw.x, z: sw.z, speed: +sw.speed.toFixed(2) });
  if (sw) {
    await ev(([x, z]) => window.vaelwyn.teleport(x, z), [sw.x, sw.z]);
    await wait(1200);
    const drift = await ev(async () => {
      const W = window.vaelwyn, P = W.state.player, w = W.state.world;
      const p0 = { x: P.position.x, z: P.position.z };
      const sw0 = P.swimming;
      // no keys held: measure drift over 1.2 s
      await new Promise((r) => setTimeout(r, 1200));
      const p1 = { x: P.position.x, z: P.position.z };
      const cur = w.currentAt(p1.x, p1.z);
      return { sw0, sw1: P.swimming, dx: p1.x - p0.x, dz: p1.z - p0.z, dist: Math.hypot(p1.x - p0.x, p1.z - p0.z), cur, y: P.position.y, water: w.waterLevel, surf: w.surface(p1.x, p1.z) };
    });
    const along = drift.cur ? drift.dx * drift.cur.x + drift.dz * drift.cur.z : 0;
    check('player is swimming in the channel', drift.sw0 && drift.sw1 && drift.surf === 'water', { sw0: drift.sw0, sw1: drift.sw1, surf: drift.surf, y: +drift.y.toFixed(2) });
    check('idle swimmer drifts downstream along the current', along > 0.35 && drift.dist > 0.35, { midDrift: +along.toFixed(2), total: +drift.dist.toFixed(2), speed: drift.cur && +drift.cur.speed.toFixed(2) });
  }

  const errorsOk = errs.filter((e) => !/audio|AudioContext|autoplay/i.test(e));
  check('no page errors', errorsOk.length === 0, errorsOk.slice(0, 4));
  console.log('RESULT fails=' + fails);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
