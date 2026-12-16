/*
 * Text-only browser check for the full-screen continent map and the rotating
 * minimap. Usage: NODE_PATH="$PWD/node_modules" node tools/map-check.cjs [port]
 *
 * No screenshots: everything is read from the DOM, the game state and pixels
 * sampled off the two canvases. It covers:
 *  - M opens a full-viewport map centred on the traveller, of their continent;
 *  - major cities are revealed without being discovered and fast travel stays
 *    locked to kindled waypoints; towns, villages, hamlets and ruins stay
 *    hidden until walked, charted or atlased;
 *  - wheel zoom about the cursor keeps the point under it fixed and clamps;
 *  - pointer drag pans the view; reopening centres on the traveller again;
 *  - double-click plants a marker, rename / steer / remove work in the side
 *    panel, and markers + destination survive a reload;
 *  - the minimap arrow sits at the centre, and a marker due north turns around
 *    the centre as the view yaw changes (pixel positions checked at 0 and 90);
 *  - the navigation chip and minimap target follow the selected marker;
 *  - the side panel collapses and reopens; Escape closes the map.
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
  // aborted asset fetches are normal here: streamed chunks drop outgoing
  // requests when the traveller teleports and the page reloads mid-stream
  page.on('requestfailed', (r) => { const f = (r.failure() && r.failure().errorText) || ''; if (!/ABORTED/.test(f)) errs.push('REQFAIL ' + r.url() + ' ' + f); });
  page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  let fails = 0;
  const check = (name, cond, extra) => {
    if (!cond) fails++;
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (ms) => page.waitForTimeout(ms);
  const boot = async () => {
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
    if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
  };
  const enterGame = async (fresh) => {
    await page.click('#btnSingle');
    // a fresh save goes through the wardrobe; an existing one resumes straight away
    await page.waitForFunction(() => {
      const S = window.vaelwyn.state;
      return (S.screen === 'wardrobe' && !S.raceRolling && !document.getElementById('wardrobeDone').disabled) || window.vaelwynReady;
    }, {}, { timeout: 60000 });
    if (await ev(() => window.vaelwyn.state.screen === 'wardrobe')) {
      await wait(300);
      if (fresh) {
        const btns = await page.$$('#genderPick button');
        if (btns[1]) await btns[1].click();
        await wait(300);
      }
      await page.click('#wardrobeDone');
    }
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
    await wait(1200);
  };
  // wrapped shortest delta in page context
  const wrapDelta = (a, b) => { let d = b - a; const S = 225280; if (d > S / 2) d -= S; if (d < -S / 2) d += S; return d; };

  await page.goto(BASE, { waitUntil: 'load' });
  await ev(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await boot();
  await enterGame(true);

  // park on the home road with a known facing, clear of the river
  await ev(() => { window.vaelwyn.teleport(6, 70); window.vaelwyn.state.yaw = 0; });
  await wait(500);

  // ---------------------------------------------------------------- map open
  await page.keyboard.press('m');
  await wait(500);
  const opened = await ev(() => {
    const S = window.vaelwyn.state, el = $id('map'), cv = $id('worldMap'), r = el.getBoundingClientRect(), cr = cv.getBoundingClientRect();
    function $id(i) { return document.getElementById(i); }
    const p = S.player.position, v = S.mapView;
    return {
      panel: S.panel, open: el.classList.contains('open'), display: getComputedStyle(el).display,
      w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight,
      cvw: cv.width, cvh: cv.height, crw: Math.round(cr.width), crh: Math.round(cr.height),
      view: v ? { cont: v.cont, x: v.x, z: v.z, scale: v.scale } : null, px: p.x, pz: p.z,
      sub: (document.getElementById('mapSub') || {}).textContent || '',
      cont: S.world.continents[0] ? S.world.continents[0].name : ''
    };
  });
  check('M opens the map panel', opened.panel === 'map' && opened.open && opened.display === 'flex', opened.display);
  check('map fills the whole viewport', Math.abs(opened.w - opened.vw) <= 2 && Math.abs(opened.h - opened.vh) <= 2,
    opened.w + 'x' + opened.h + ' vs ' + opened.vw + 'x' + opened.vh);
  check('map canvas has a real drawing size', opened.cvw >= 600 && opened.cvh >= 400 && Math.abs(opened.crw - opened.cvw) <= 2,
    opened.cvw + 'x' + opened.cvh + ' css ' + opened.crw + 'x' + opened.crh);
  const dOpen = Math.hypot(wrapDelta(opened.px, opened.view.x), wrapDelta(opened.pz, opened.view.z));
  check('map opens centred on the traveller', dOpen < 2, { d: +dOpen.toFixed(3), view: opened.view });
  check('map is of the traveller\'s continent', opened.view.cont === 0 && opened.sub.toLowerCase().includes(opened.cont.toLowerCase()),
    { cont: opened.view.cont, sub: opened.sub });

  // ------------------------------------------------------------- what is known
  const reveal = await ev(() => {
    const W = window.vaelwyn, M = window.VaelwynMap, E = window.VaelwynExploration;
    const S = W.state, ex = S.exp, info = W.mapInfo();
    const disc = S.discovered;
    const out = { total: 0, majorShownUndiscovered: 0, othersKnownUndiscovered: 0, kinds: {}, citySample: null, hiddenSample: null };
    for (const m of info.siteList) {
      out.total++;
      const exploration = E.known(ex, m, disc);
      const shown = M.placeKnown(m, exploration);
      const major = M.isMajor(m.kind);
      if (major && !exploration) {
        out.majorShownUndiscovered++;
        if (m.kind === 'city' && !out.citySample) out.citySample = { id: m.id, name: m.name, wpId: m.wpId };
      } else if (!major && !exploration) {
        out.othersKnownUndiscovered += shown ? 1 : 0;
        out.kinds[m.kind] = (out.kinds[m.kind] || 0) + 1;
        if (!out.hiddenSample && m.kind !== 'city' && m.kind !== 'home') out.hiddenSample = { id: m.id, name: m.name, kind: m.kind, x: m.x, z: m.z, wpId: m.wpId };
      }
    }
    // a city nobody has visited and no waypoint is kindled for
    if (out.citySample) {
      out.cityWaypointKindled = info.waypoints.includes(out.citySample.wpId);
      out.cityFastTravel = W.fastTravel(out.citySample.wpId);
      out.cityInDiscovered = disc.has(out.citySample.name);
    }
    return out;
  });
  check('major cities are revealed without being discovered',
    reveal.majorShownUndiscovered >= 1 && reveal.citySample && reveal.cityInDiscovered === false && reveal.cityWaypointKindled === false,
    { major: reveal.majorShownUndiscovered, sample: reveal.citySample });
  check('revealed cities do not unlock fast travel', reveal.cityFastTravel === false, { wp: reveal.citySample && reveal.citySample.wpId });
  check('towns, villages, hamlets and ruins stay hidden until discovered',
    reveal.othersKnownUndiscovered === 0 && Object.keys(reveal.kinds).length >= 2, { kinds: reveal.kinds, total: reveal.total });

  // walking / charting reveals them through the normal exploration rules
  const afterDiscover = await ev(() => {
    const W = window.vaelwyn, M = window.VaelwynMap, E = window.VaelwynExploration;
    const S = W.state, info = W.mapInfo();
    const town = info.siteList.find((m) => m.kind === 'town');
    const city = info.siteList.find((m) => m.kind === 'city');
    const before = { town: M.placeKnown(town, E.known(S.exp, town, S.discovered)), city: M.placeKnown(city, E.known(S.exp, city, S.discovered)) };
    const add = E.touch(S.exp, town.x, town.z, E.TOUCH_RADIUS);
    const after = { town: M.placeKnown(town, E.known(S.exp, town, S.discovered)) };
    return { town: town.name, city: city.name, before, after, added: add };
  });
  check('walking into a town reveals it on the map', afterDiscover.before.town === false && afterDiscover.after.town === true, afterDiscover);

  // buying a continent chart reveals that continent's sites, but never kindles waypoints
  const chartReveal = await ev(() => {
    const W = window.vaelwyn, M = window.VaelwynMap, E = window.VaelwynExploration;
    const S = W.state, ex = S.exp, info = W.mapInfo();
    // charts are sold by the cartographer of an inhabited settlement: walk into one
    const town = info.siteList.find((m) => m.kind === 'town' && m.continent === 0);
    W.teleport(town.x + 2, town.z + 2);
    ex.coins = 999;
    const ok = W.buyChart('chart', 0);
    W.teleport(6, 70);
    let shown = 0, hiddenElsewhere = 0, unlocked = 0;
    for (const m of info.siteList) {
      const known = E.known(ex, m, S.discovered);
      if (m.continent === 0) { if (M.placeKnown(m, known)) shown++; if (m.waypoint && W.state.waypoints.includes(m.wpId)) unlocked++; }
      else if (!M.placeKnown(m, known)) hiddenElsewhere++;
    }
    const city = info.siteList.find((m) => m.kind === 'city' && m.continent === 0);
    return { ok, shown, hiddenElsewhere, unlocked, fast: W.fastTravel(city.wpId), coins: ex.coins };
  });
  check('a chart reveals its continent only and never unlocks fast travel',
    chartReveal.ok && chartReveal.shown > 500 && chartReveal.unlocked === 0 && chartReveal.fast === false, chartReveal);

  // the canvas itself: continent drawn on open sea, plenty of detail, not blank
  const pix = await ev(() => {
    const cv = document.getElementById('worldMap'), ctx = cv.getContext('2d');
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const seen = new Set();
    let sea = 0, land = 0, unknown = 0, n = 0;
    for (let y = 0; y < cv.height; y += 5) for (let x = 0; x < cv.width; x += 5) {
      const o = (y * cv.width + x) * 4, r = d[o], g = d[o + 1], b = d[o + 2];
      n++;
      seen.add((r >> 3) + ',' + (g >> 3) + ',' + (b >> 3));
      if (r < 30 && g < 50 && b > 30 && b < 70) sea++;
      else if (g > r && g > 50) land++;
      else if (r < 40 && g < 46 && b < 46) unknown++;
    }
    return { w: cv.width, h: cv.height, colours: seen.size, sea: sea / n, land: land / n, unknown: unknown / n };
  });
  check('map draws the continent on open sea with real terrain detail',
    pix.colours > 80 && pix.land > 0.15 && pix.sea + pix.unknown < 0.85 && pix.h > 400,
    { colours: pix.colours, land: +pix.land.toFixed(2), seaOrFog: +(pix.sea + pix.unknown).toFixed(2), size: pix.w + 'x' + pix.h });

  // ---------------------------------------------------------------- wheel zoom
  const cvBox = await ev(() => { const r = document.getElementById('worldMap').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const zoomPt = { x: cvBox.x + cvBox.w * 0.68, y: cvBox.y + cvBox.h * 0.34 };
  const zBefore = await ev(([mx, my]) => {
    const S = window.vaelwyn.state, cv = document.getElementById('worldMap'), r = cv.getBoundingClientRect(), v = S.mapView;
    const sx = (mx - r.left) * (cv.width / r.width), sy = (my - r.top) * (cv.height / r.height);
    return { sx, sy, scale: v.scale, wx: v.x + (sx - cv.width / 2) / v.scale, wz: v.z + (sy - cv.height / 2) / v.scale };
  }, [zoomPt.x, zoomPt.y]);
  await page.mouse.move(zoomPt.x, zoomPt.y);
  await page.mouse.wheel(0, -400);
  await wait(250);
  const zAfter = await ev(([mx, my]) => {
    const S = window.vaelwyn.state, cv = document.getElementById('worldMap'), r = cv.getBoundingClientRect(), v = S.mapView;
    const sx = (mx - r.left) * (cv.width / r.width), sy = (my - r.top) * (cv.height / r.height);
    return { sx, sy, scale: v.scale, wx: v.x + (sx - cv.width / 2) / v.scale, wz: v.z + (sy - cv.height / 2) / v.scale };
  }, [zoomPt.x, zoomPt.y]);
  check('wheel up zooms in', zAfter.scale > zBefore.scale * 1.3, { from: +zBefore.scale.toFixed(5), to: +zAfter.scale.toFixed(5) });
  const anchorErr = Math.hypot(wrapDelta(zBefore.wx, zAfter.wx), wrapDelta(zBefore.wz, zAfter.wz)) * zAfter.scale;   // in screen pixels
  check('zoom keeps the world point under the cursor fixed', anchorErr < 1.2, { err_px: +anchorErr.toFixed(3) });

  // zoom right in and back out to the clamp
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, -400); await wait(40); }
  const zMax = await ev(() => window.vaelwyn.state.mapView.scale);
  for (let i = 0; i < 30; i++) { await page.mouse.wheel(0, 400); await wait(30); }
  const zMin = await ev(() => window.vaelwyn.state.mapView.scale);
  check('zoom clamps at the closest and farthest scales', zMax <= 1.4001 && zMin < zMax * 0.2 && zMin > 0.0002, { max: +zMax.toFixed(4), min: +zMin.toFixed(5) });
  // back to a mid zoom for the pan test
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -400); await wait(40); }
  await wait(150);

  // -------------------------------------------------------------------- pan
  const panBefore = await ev(() => ({ x: window.vaelwyn.state.mapView.x, z: window.vaelwyn.state.mapView.z, scale: window.vaelwyn.state.mapView.scale }));
  await page.mouse.move(cvBox.x + cvBox.w * 0.5, cvBox.y + cvBox.h * 0.55);
  await page.mouse.down();
  await page.mouse.move(cvBox.x + cvBox.w * 0.5 + 160, cvBox.y + cvBox.h * 0.55 + 90, { steps: 8 });
  const draggingCls = await ev(() => document.getElementById('worldMap').classList.contains('dragging'));
  await page.mouse.up();
  await wait(200);
  const panAfter = await ev(() => ({ x: window.vaelwyn.state.mapView.x, z: window.vaelwyn.state.mapView.z, scale: window.vaelwyn.state.mapView.scale }));
  const expDx = -160 / panBefore.scale, expDz = -90 / panBefore.scale;
  const gotDx = wrapDelta(panBefore.x, panAfter.x), gotDz = wrapDelta(panBefore.z, panAfter.z);
  const panOk = Math.abs(gotDx - expDx) < 6 && Math.abs(gotDz - expDz) < 6;
  check('dragging pans the view with the pointer', draggingCls && panOk,
    { got: [Math.round(gotDx), Math.round(gotDz)], want: [Math.round(expDx), Math.round(expDz)] });
  const afterDragCls = await ev(() => document.getElementById('worldMap').classList.contains('dragging'));
  check('drag state clears on release', afterDragCls === false);

  // -------------------------------------------------- marker: plant + select
  const mBefore = await ev(() => window.vaelwyn.markers().list.length);
  await page.mouse.dblclick(cvBox.x + cvBox.w * 0.42, cvBox.y + cvBox.h * 0.46);
  await wait(300);
  const mAfter = await ev(() => {
    const W = window.vaelwyn, st = W.markers(), v = W.state.mapView;
    const m = st.list[st.list.length - 1];
    return { n: st.list.length, m, target: st.target, view: v ? { x: v.x, z: v.z, scale: v.scale } : null };
  });
  check('double-click plants a marker at that spot', mAfter.n === mBefore + 1 && mAfter.m && mAfter.m.name === 'Marker 1', mAfter.m);
  // the planted marker's position vs the double-click point
  const expectWorld = await ev(([mx, my]) => {
    const cv = document.getElementById('worldMap'), r = cv.getBoundingClientRect(), v = window.vaelwyn.state.mapView;
    const sx = (mx - r.left) * (cv.width / r.width), sy = (my - r.top) * (cv.height / r.height);
    return { wx: v.x + (sx - cv.width / 2) / v.scale, wz: v.z + (sy - cv.height / 2) / v.scale };
  }, [cvBox.x + cvBox.w * 0.42, cvBox.y + cvBox.h * 0.46]);
  const mErr = Math.hypot(wrapDelta(mAfter.m.x, expectWorld.wx), wrapDelta(mAfter.m.z, expectWorld.wz)) * mAfter.view.scale;
  check('marker world position matches the clicked pixel', mErr < 1.2, { err_px: +mErr.toFixed(3) });
  check('a new marker becomes the destination', mAfter.target && mAfter.target.kind === 'custom' && mAfter.target.id === mAfter.m.id, mAfter.target);

  // the marker appears in the side panel; rename it through the input
  const rowInfo = await ev(() => {
    const rows = Array.from(document.querySelectorAll('#mapMarkers .mapRow'));
    const inp = document.querySelector('#mapMarkers input[data-rename]');
    return { rows: rows.length, hasInput: !!inp, value: inp ? inp.value : null, hint: (document.querySelector('#mapMarkers') || {}).textContent.slice(0, 60) };
  });
  check('marker row is listed in the side panel', rowInfo.rows >= 2 && rowInfo.hasInput && rowInfo.value === 'Marker 1', rowInfo);
  await page.fill('#mapMarkers input[data-rename="m1"]', 'Camp by the ford');
  await page.keyboard.press('Enter');
  await wait(250);
  const renamed = await ev(() => window.vaelwyn.markers().list.find((m) => m.id === 'm1'));
  check('marker can be renamed', renamed && renamed.name === 'Camp by the ford', renamed);
  const sideLine = await ev(() => (document.querySelector('#mapMarkers .mapWp b') || {}).textContent || '');
  check('side panel shows the destination line with its name', /Camp by the ford/.test(sideLine) && /\d/.test(sideLine), sideLine);

  // ---------------------------------------------------------- collapse panel
  const sideBefore = await ev(() => { const r = document.getElementById('worldMap').getBoundingClientRect(); return { w: r.width, side: getComputedStyle(document.getElementById('mapSide')).display }; });
  await page.click('#mapSideBtn');
  await wait(200);
  const sideCollapsed = await ev(() => ({ cls: document.getElementById('map').classList.contains('sideCollapsed'), side: getComputedStyle(document.getElementById('mapSide')).display, label: document.getElementById('mapSideBtn').textContent, w: document.getElementById('worldMap').getBoundingClientRect().width }));
  await page.click('#mapSideBtn');
  await wait(200);
  const sideShown = await ev(() => ({ cls: document.getElementById('map').classList.contains('sideCollapsed'), side: getComputedStyle(document.getElementById('mapSide')).display, label: document.getElementById('mapSideBtn').textContent, w: document.getElementById('worldMap').getBoundingClientRect().width }));
  check('side panel collapses and grows the map', sideCollapsed.cls && sideCollapsed.side === 'none' && sideCollapsed.w > sideBefore.w + 100 && sideBefore.side !== 'none',
    { before: Math.round(sideBefore.w), collapsed: Math.round(sideCollapsed.w), label: sideCollapsed.label });
  check('side panel reopens', !sideShown.cls && sideShown.side !== 'none' && Math.abs(sideShown.w - sideBefore.w) < 3, { w: Math.round(sideShown.w), label: sideShown.label });

  // --------------------------------------------------- recentre on reopen
  await ev(() => { window.vaelwyn.teleport(320, 260); });
  await page.keyboard.press('Escape');
  await wait(300);
  const closed = await ev(() => ({ panel: window.vaelwyn.state.panel, open: document.getElementById('map').classList.contains('open') }));
  check('Escape closes the map', closed.panel === null && !closed.open, closed);
  await wait(300);
  await page.keyboard.press('m');
  await wait(450);
  const reopened = await ev(() => {
    const S = window.vaelwyn.state, p = S.player.position, v = S.mapView;
    return { x: v.x, z: v.z, scale: v.scale, px: p.x, pz: p.z, chip: !document.getElementById('navChip').hidden, chipText: document.getElementById('navChip').textContent };
  });
  const dRe = Math.hypot(wrapDelta(reopened.px, reopened.x), wrapDelta(reopened.pz, reopened.z));
  check('reopening centres the map on the traveller again', dRe < 2, { d: +dRe.toFixed(2) });
  check('navigation chip is visible for the chosen marker', reopened.chip && /Camp by the ford/.test(reopened.chipText) && /\d/.test(reopened.chipText), reopened.chipText);

  // steer / clear from the side panel
  await page.click('#mapMarkers button[data-steer="m1"]');
  await wait(200);
  const cleared = await ev(() => ({ target: window.vaelwyn.markers().target, chip: !document.getElementById('navChip').hidden }));
  await page.click('#mapMarkers button[data-steer="m1"]');
  await wait(200);
  const resteered = await ev(() => ({ target: window.vaelwyn.markers().target, chip: !document.getElementById('navChip').hidden }));
  check('steer button toggles the destination and the chip', cleared.target === null && !cleared.chip && resteered.target && resteered.target.id === 'm1' && resteered.chip, { cleared: cleared.target, again: resteered.target });

  // plant at centre button
  const planted = await ev(() => {
    const before = window.vaelwyn.markers().list.length, v = window.vaelwyn.state.mapView;
    const btn = document.querySelector('#mapMarkers button[data-plant]');
    if (!btn) return { ok: false };
    btn.click();
    const st = window.vaelwyn.markers();
    return { ok: st.list.length === before + 1, m: st.list[st.list.length - 1], vx: v.x, vz: v.z, target: st.target };
  });
  const plantErr = planted.m ? Math.hypot(wrapDelta(planted.m.x, planted.vx), wrapDelta(planted.m.z, planted.vz)) : 999;
  check('"plant marker at centre" adds one at the view centre', planted.ok && plantErr < 1, { m: planted.m, err: +plantErr.toFixed(2) });
  // remove the second marker through its button
  const removed = await ev(() => {
    const id = window.vaelwyn.markers().list[1].id;
    const btn = document.querySelector('#mapMarkers button[data-remove="' + id + '"]');
    if (btn) btn.click();
    return { list: window.vaelwyn.markers().list.map((m) => m.name), target: window.vaelwyn.markers().target };
  });
  check('remove button deletes the marker', removed.list.length === 1 && removed.list[0] === 'Camp by the ford' && removed.target === null, removed);
  await page.click('#mapMarkers button[data-steer="m1"]');
  await wait(200);

  // small phone-sized viewport: the map stays usable and the panel stacks
  await page.setViewportSize({ width: 430, height: 840 });
  await wait(500);
  await ev(() => window.vaelwyn.state.mapView && (window.vaelwyn.state.mapView.scale = 0.05));
  await page.setViewportSize({ width: 431, height: 840 });   // nudge a resize event
  await wait(500);
  const mobile = await ev(() => {
    const cv = document.getElementById('worldMap'), r = cv.getBoundingClientRect(), side = document.getElementById('mapSide').getBoundingClientRect();
    const m = document.getElementById('map').getBoundingClientRect();
    return { cvw: Math.round(r.width), cvh: Math.round(r.height), crw: cv.width, crh: cv.height, sideY: Math.round(side.top), cvBottom: Math.round(r.bottom), mw: Math.round(m.width), vw: innerWidth };
  });
  check('phone viewport: map keeps its aspect, fills the screen and stacks the side panel',
    mobile.mw <= mobile.vw + 1 && mobile.cvw > 250 && mobile.crh > 200 && mobile.sideY >= mobile.cvBottom - 2 &&
    Math.abs(mobile.crw - mobile.cvw) <= 2 && Math.abs(mobile.crh - mobile.cvh) <= 2,
    mobile);
  await page.setViewportSize({ width: 1280, height: 800 });
  await wait(500);

  // --------------------------------------------------------- reload: persisted
  await page.keyboard.press('Escape');
  await wait(500);
  await page.reload({ waitUntil: 'load' });
  await boot();
  await enterGame(false);
  await wait(400);
  const persisted = await ev(() => { const st = window.vaelwyn.markers(); return { list: st.list, target: st.target, yaw: window.vaelwyn.state.yaw }; });
  check('markers and the chosen destination survive a reload',
    persisted.list.length === 1 && persisted.list[0].name === 'Camp by the ford' && persisted.target && persisted.target.id === 'm1', persisted);

  // -------------------------------------------------------------- minimap
  // fresh marker due north of the traveller, 40 m away; yaw 0 then 90
  const mm = await ev(() => {
    const W = window.vaelwyn, S = W.state;
    W.removeMarker('m1');
    W.teleport(6, 70);
    S.yaw = 0;
    const m = W.addMarkerAt(6, 30);              // 40 m north (world -z)
    return { id: m && m.id, px: S.player.position.x, pz: S.player.position.z, mx: m && m.x, mz: m && m.z };
  });
  await wait(700);
  const sampleMinimap = () => ev(([mx, mz]) => {
    const S = window.vaelwyn.state, cv = document.getElementById('minimap');
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    const img = ctx.getImageData(0, 0, W, H).data;
    const px = (x, y) => { const o = (Math.round(y) * W + Math.round(x)) * 4; return [img[o], img[o + 1], img[o + 2]]; };
    // pennant + target ring colour #ffb46e
    let n = 0, sx = 0, sy = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4, r = img[o], g = img[o + 1], b = img[o + 2];
      if (r > 235 && g > 150 && g < 200 && b > 80 && b < 140) { n++; sx += x; sy += y; }
    }
    // the arrow fill (#fff6dc) at the exact centre
    const c0 = px(W / 2, H / 2), c1 = px(W / 2 - 1, H / 2 + 2), c2 = px(W / 2 + 1, H / 2 + 2);
    // compass N gold (#ffd68c-ish) centroid
    let nn = 0, nx = 0, ny = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4, r = img[o], g = img[o + 1], b = img[o + 2];
      if (r > 235 && g > 195 && g < 230 && b > 115 && b < 165) { nn++; nx += x; ny += y; }
    }
    const yaw = S.yaw, p = S.player.position;
    const R = 130, scale = (W / 2) / R, rad = yaw * Math.PI / 180;
    const dx = mx - p.x, dz = mz - p.z;
    const r = window.VaelwynMap.rotOffset(dx, dz, rad);
    return {
      W, H, yaw, orange: n ? { x: sx / n, y: sy / n, n } : null,
      want: { x: W / 2 + r.u * scale, y: H / 2 + r.v * scale },
      centre: c0, centre2: c1, centre3: c2,
      compass: nn ? { x: nx / nn, y: ny / nn, n: nn } : null
    };
  }, [mm.mx, mm.mz]);

  const m0 = await sampleMinimap();
  check('minimap arrow is drawn at the centre', m0.centre[0] > 215 && m0.centre[1] > 205 && m0.centre[2] > 180, { centre: m0.centre, W: m0.W });
  check('yaw 0: a marker 40 m north sits straight above the centre',
    m0.orange && Math.abs(m0.orange.x - m0.W / 2) < 3 && m0.orange.y < m0.H / 2 - 18 && Math.abs(m0.orange.y - m0.want.y) < 5,
    m0.orange && { got: [Math.round(m0.orange.x), Math.round(m0.orange.y)], want: [Math.round(m0.want.x), Math.round(m0.want.y)] });
  check('yaw 0: compass N sits at the top of the ring', m0.compass && Math.abs(m0.compass.x - m0.W / 2) < 4 && m0.compass.y < m0.H * 0.22,
    m0.compass && { x: Math.round(m0.compass.x), y: Math.round(m0.compass.y) });

  // turn left 90 degrees (facing west): north is now to the right on screen
  await ev(() => { window.vaelwyn.state.yaw = 90; });
  await wait(700);
  const m90 = await sampleMinimap();
  check('yaw 90: the same marker now sits to the right of the centre',
    m90.orange && m90.orange.x > m90.W / 2 + 18 && Math.abs(m90.orange.y - m90.H / 2) < 3 && Math.abs(m90.orange.x - m90.want.x) < 5,
    m90.orange && { got: [Math.round(m90.orange.x), Math.round(m90.orange.y)], want: [Math.round(m90.want.x), Math.round(m90.want.y)] });
  check('yaw 90: compass N rotates to the right of the ring', m90.compass && m90.compass.x > m90.W * 0.75 && Math.abs(m90.compass.y - m90.H / 2) < 5,
    m90.compass && { x: Math.round(m90.compass.x), y: Math.round(m90.compass.y) });
  // the arrow itself stays centred and pointing up at any yaw
  check('arrow stays centred while turned', m90.centre[0] > 215 && m90.centre[1] > 205 && m90.centre[2] > 180, { centre: m90.centre });

  // yaw 180: marker due south (below centre), compass N at the bottom
  await ev(() => { window.vaelwyn.state.yaw = 180; });
  await wait(700);
  const m180 = await sampleMinimap();
  check('yaw 180: marker sits below the centre and compass N at the bottom',
    m180.orange && Math.abs(m180.orange.x - m180.W / 2) < 3 && m180.orange.y > m180.H / 2 + 18 &&
    m180.compass && Math.abs(m180.compass.x - m180.W / 2) < 4 && m180.compass.y > m180.H * 0.78,
    { marker: m180.orange && [Math.round(m180.orange.x), Math.round(m180.orange.y)], N: m180.compass && [Math.round(m180.compass.x), Math.round(m180.compass.y)] });

  // far destination: rim arrow + chip text, chip arrow points ahead at yaw 0
  await ev(() => { window.vaelwyn.state.yaw = 0; window.vaelwyn.removeMarker(window.vaelwyn.markers().list[0].id); window.vaelwyn.addMarkerAt(6, -900); });
  await wait(700);
  const far = await ev(() => {
    const W = window.vaelwyn, S = W.state, cv = document.getElementById('minimap'), ctx = cv.getContext('2d');
    const img = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let n = 0, sx = 0, sy = 0;
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      const o = (y * cv.width + x) * 4;
      if (img[o] > 235 && img[o + 1] > 150 && img[o + 1] < 200 && img[o + 2] > 80 && img[o + 2] < 140) { n++; sx += x; sy += y; }
    }
    return { n, x: n ? sx / n : 0, y: n ? sy / n : 0, chip: document.getElementById('navChip').textContent, hidden: document.getElementById('navChip').hidden };
  });
  check('a destination beyond the minimap is pinned to its rim in that direction',
    far.n > 8 && Math.abs(far.x - 92) < 4 && far.y < 45 && !far.hidden && /↑/.test(far.chip) && /m/.test(far.chip),
    { x: Math.round(far.x), y: Math.round(far.y), n: far.n, chip: far.chip });

  // ---------------------------------------------------------------- summary
  check('no page or console errors', errs.length === 0, errs.slice(0, 6));
  console.log('RESULT fails=' + fails);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
