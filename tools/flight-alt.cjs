/*
 * Text-only browser check for unlimited flight altitude and high-altitude
 * streaming (second list §4). Usage: NODE_PATH="$PWD/node_modules" node tools/flight-alt.cjs [port]
 *
 * No screenshots. Uses the real keyboard (Space climbs, C dives) and the real
 * Wind Flight spell ('flight'):
 *  - holding Space while flying climbs straight through the old 36 m ceiling
 *    and keeps going as long as the working lasts (no altitude cap);
 *  - letting go hovers; C dives;
 *  - casting Wind Flight again while still aloft starts a fresh climb higher
 *    than any single cast could reach (altitude is only limited by the working);
 *  - high above the ground the low-detail far ring widens (farActive grows,
 *    full-detail near chunks stay at 25) and the ground keeps streaming;
 *  - the flight expires / is ended and the traveller lands normally.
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

  const st = () => ev(() => {
    const W = window.vaelwyn, S = W.state, p = S.player.position, w = S.world, r = S.render.stats;
    return {
      x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2),
      ground: +w.height(p.x, p.z).toFixed(2), agl: +(p.y - w.height(p.x, p.z)).toFixed(2),
      grounded: !!S.player.grounded, flying: !!S.flight, t: S.flight ? +S.flight.t.toFixed(2) : 0,
      mana: +S.caster.mana.toFixed(1), maxMana: S.mods ? S.mods.maxMana : null,
      chunks: r.chunks, farChunks: r.farChunks, farActive: w.farActive.size, objects: w.objects.length,
      fps: +S.fps.toFixed(1)
    };
  });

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
  await wait(1200);

  // stand in the open on the home road, full mana
  await ev(() => {
    const S = window.vaelwyn.state;
    window.vaelwyn.teleport(6, 70);
    S.caster.mana = S.mods.maxMana;
  });
  await wait(600);
  const ground = await st();
  check('starts on the ground with the baseline stream around the traveller',
    ground.grounded && !ground.flying && ground.chunks === 25 && ground.farChunks === 56,
    { chunks: ground.chunks, farChunks: ground.farChunks, agl: ground.agl });

  // ---------------------------------------------- first cast: climb past 36 m
  const cast1 = await ev(() => window.vaelwyn.cast('flight'));
  await wait(250);
  let s0 = await st();
  check('Wind Flight starts', cast1 === true && s0.flying, { cast1, flying: s0.flying, t: s0.t });

  await page.keyboard.down('Space');
  let peak1 = s0, passedCap = false, samples = [];
  for (let i = 0; i < 160; i++) {                 // up to ~40 s real (headless runs at ~half sim speed)
    await wait(250);
    const s = await st();
    samples.push(s.agl);
    if (s.agl > peak1.agl) peak1 = s;
    if (s.agl > 36) { passedCap = true; if (!s.flying) break; }
    if (!s.flying && s.agl > 36) break;
    if (s.agl > 62 || !s.flying) break;
  }
  await page.keyboard.up('Space');
  const afterCap = await st();
  check('holding Space climbs straight through the old 36 m ceiling', passedCap && peak1.agl > 40,
    { peakAgl: peak1.agl, flying: peak1.flying, y: peak1.y, samples: samples.length });
  check('the climb is not stopped or clipped at 36 m', peak1.agl > 36 && !(Math.abs(peak1.agl - 36) < 0.6),
    { maxAgl: peak1.agl });

  // hover with Space released (still flying)
  const hoverA = await st();
  if (hoverA.flying) {
    await wait(1200);
    const hoverB = await st();
    check('releasing Space hovers at altitude', Math.abs(hoverB.y - hoverA.y) < 0.8 && hoverB.agl > 30,
      { from: hoverA.y, to: hoverB.y, agl: hoverB.agl });
    // dive with C
    await page.keyboard.down('KeyC');
    await wait(2200);
    await page.keyboard.up('KeyC');
    const dove = await st();
    check('C dives while flying', dove.y < hoverB.y - 4, { from: hoverB.y, to: dove.y });
  } else {
    check('releasing Space hovers at altitude', false, 'flight had already ended: ' + JSON.stringify(hoverA));
    check('C dives while flying', false, 'flight had already ended');
  }

  // far ring growth at height (sampled at the peak of the climb)
  const high = peak1;
  check('high altitude streams a wider low-detail ring around the same near chunks',
    high.farChunks > 56 && high.farActive === high.farChunks && high.chunks === 25 && high.objects > 0,
    { near: high.chunks, far: high.farChunks, farActive: high.farActive, objects: high.objects, agl: high.agl });

  // ------------------------------------ second cast while aloft: no ceiling
  // wait for the first working to lapse (or end it with a recast only after it has expired)
  for (let i = 0; i < 120; i++) { const s = await st(); if (!s.flying) break; await wait(250); }
  const falling = await st();
  check('the working lapses while still high and gravity takes over', !falling.flying && falling.agl > 30 && !falling.grounded,
    { agl: falling.agl, grounded: falling.grounded });

  const cast2 = await ev(() => {
    const S = window.vaelwyn.state;
    S.caster.mana = S.mods.maxMana;
    return window.vaelwyn.cast('flight');
  });
  await wait(200);
  const s2 = await st();
  check('Wind Flight can be cast again in mid-air', cast2 === true && s2.flying, { cast2, agl: s2.agl, flying: s2.flying });

  await page.keyboard.down('Space');
  let peak2 = s2;
  for (let i = 0; i < 160; i++) {
    await wait(250);
    const s = await st();
    if (s.agl > peak2.agl) peak2 = s;
    if (s.agl > peak1.agl + 45 || !s.flying) break;
  }
  await page.keyboard.up('Space');
  const top2 = await st();
  check('a second cast climbs higher than the first could: no overall altitude cap',
    peak2.agl > peak1.agl + 35 && peak2.y > 90,
    { peak1Agl: peak1.agl, peak2Agl: peak2.agl, y: peak2.y, flying: peak2.flying });
  check('the wide far ring at very high altitude stays consistent',
    peak2.farChunks >= high.farChunks && peak2.farChunks > 100 && peak2.farActive === peak2.farChunks && peak2.chunks === 25,
    { near: peak2.chunks, far: peak2.farChunks, farActive: peak2.farActive, agl: peak2.agl, fps: peak2.fps });

  // -------------------------------------------- end flight: fall and land
  if (top2.flying) await ev(() => window.vaelwyn.cast('flight'));   // recast while flying ends it
  let landed = await st();
  for (let i = 0; i < 240; i++) {
    await wait(250);
    landed = await st();
    if (!landed.flying && landed.grounded) break;
  }
  check('ending the flight drops the traveller back to the ground',
    !landed.flying && landed.grounded && landed.agl < 0.3, { y: landed.y, ground: landed.ground, agl: landed.agl });
  // the stream returns to the walking ring on the ground
  for (let i = 0; i < 16; i++) { await wait(250); const s = await st(); if (s.farChunks === 56) break; }
  const home = await st();
  check('back on the ground the far ring shrinks to the walking baseline',
    home.farChunks === 56 && home.farActive === 56, { far: home.farChunks, farActive: home.farActive });

  check('no page or console errors', errs.length === 0, errs.slice(0, 6));
  console.log('RESULT fails=' + fails);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
