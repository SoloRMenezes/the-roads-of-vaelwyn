/*
 * Open-world integration check: the torus, continental sites, global roads,
 * waypoints, the Demon Realm and far streaming, all in the real runtime.
 * Usage: node tools/world-check.cjs [port]
 *
 * Covers: home waypoint -> global village (safe ground, waypoint kindled,
 * HUD place/biome labels) -> continental road surface -> Demon Realm
 * (atmosphere, difficulty modifiers, toast) -> walking across the torus seam ->
 * minimap draws everywhere -> waypoints survive a reload + continue.
 */
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const fs = require('fs');
const port = process.argv[2] || 8811;
const BASE = process.env.BASE || ('http://127.0.0.1:' + port + '/index.html');
const SHOTS = process.env.SHOTS || 'shots';
fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const browser = await launch(chromium);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  let reloading = false;
  page.on('pageerror', (e) => errs.push('PAGE ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 240)); });
  // media elements report ERR_ABORTED when paused, replaced or the page reloads mid-clip: harmless
  page.on('requestfailed', (r) => { const f = (r.failure() && r.failure().errorText) || ''; if (!(/ABORTED/.test(f) && (reloading || /\/assets\/audio\//.test(r.url())))) errs.push('REQFAIL ' + r.url() + ' ' + f); });
  page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  let fails = 0;
  const check = (name, cond, extra) => {
    if (!cond) fails++;
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (ms) => page.waitForTimeout(ms);
  const toasts = () => ev(() => Array.from(document.querySelectorAll('#toasts .toast')).map((e) => e.textContent));
  const boot = async () => {
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
    if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
  };

  // Exercise difficulty modifiers with a deterministic encounter fixture.
  // Production spacing is checked separately by wild-spawns-check.cjs.
  const testUrl = new URL(BASE);
  testUrl.searchParams.set('test', '1');
  testUrl.searchParams.set('encounterFixture', '1');
  await page.goto(testUrl.href, { waitUntil: 'load' });
  await ev(() => { try { localStorage.clear(); } catch (e) {} });
  reloading = true;
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 240000 });
  await boot();
  reloading = false;
  await page.click('#btnSingle');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 30000 });
  await wait(300);
  await page.click('#wardrobeDone');
  await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
  if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
  await wait(1200);

  // ------------------------------------------------------------ streaming shape
  const home = await ev(() => {
    const c = window.vaelwyn.chunks();
    return { active: c.active, rendered: c.rendered, farActive: c.farActive, farRendered: c.farRendered, objects: c.objects, waypoints: c.waypoints, draws: window.vaelwyn.state.app.stats.drawCalls.total };
  });
  check('home streams near + far ring', home.active === 25 && home.rendered === 25 && home.farActive === 56 && home.farRendered === 56 && home.objects > 300, home);
  check('spawn starts with no waypoints', Array.isArray(home.waypoints) && home.waypoints.length === 0, home.waypoints);
  const houseDim = await ev(() => {
    const R = window.VaelwynRender;
    const tallest = 1.84 * 1.045 * 1.08; // tallest hair + tallest race + height slider
    const scale = 0.98;                  // buildHouse root scale
    return { storey: R.HOUSE_STOREY_H, doorTop: R.HOUSE_DOOR_TOP, doorWorld: R.HOUSE_DOOR_TOP * scale, tallest, clear: R.HOUSE_DOOR_TOP * scale - tallest };
  });
  check('doorways clear the tallest traveller by a comfortable margin', houseDim.clear >= 0.25 && houseDim.storey >= 3.5, houseDim);

  // ------------------------------------------------------------ home waypoint
  await ev(() => { window.vaelwyn.streamTo(0, -30); });
  await wait(600);
  const town = await ev(() => ({ wps: window.vaelwyn.state.waypoints.slice(), place: document.getElementById('placeName').textContent }));
  const townToasts = await toasts();
  check('walking into Hollowmere kindles its waypoint', town.wps.includes('wp-home-hollowmere') && townToasts.some((s) => /Waypoint kindled: Hollowmere/.test(s)), { wps: town.wps, toasts: townToasts, place: town.place });

  // ------------------------------------------------------------ global village
  const village = await ev(() => {
    const w = window.vaelwyn.state.world, G = w.geo;
    const cx0 = G.cellOf(0), cz0 = G.cellOf(0);
    for (let j = -30; j <= 30; j++) for (let i = -30; i <= 30; i++) {
      const s = G.siteInCell(cx0 + i, cz0 + j);
      if (!s || s.home || s.kind !== 'village' || s.demon) continue;
      const d = w.torusDistance(0, 0, s.x, s.z);
      if (d > 2500 && d < 20000) return { id: s.id, name: s.name, x: s.x, z: s.z, r: s.radius, wp: s.wpId };
    }
    return null;
  });
  check('found a global village site', !!village, village);
  const atVillage = await ev((v) => {
    const S = window.vaelwyn.state, w = S.world;
    window.vaelwyn.streamTo(v.x + 2, v.z + 2);
    return new Promise((res) => setTimeout(() => {
      const lab = { place: document.getElementById('placeName').textContent, where: document.getElementById('where').textContent };
      const c = window.vaelwyn.chunks();
      const near = S.enemies.filter((e) => {
        const p = e.root.getPosition();
        return w.torusDistance(p.x, p.z, v.x, v.z) < v.r;
      }).length;
      res({
        wps: S.waypoints.slice(), lab, near, active: c.active, far: c.farRendered,
        markers: c.markers.map((m) => m.kind + ':' + m.label), objects: c.objects,
        biome: (w.biomeAt(S.player.position.x, S.player.position.z) || {}).id,
        map: document.getElementById('minimap').toDataURL().length,
        toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((e) => e.textContent)
      });
    }, 700));
  }, village);
  check('village is discovered with its own name', atVillage.lab.place === village.name, atVillage.lab);
  check('village waypoint is kindled', atVillage.wps.includes(village.wp) && atVillage.toasts.some((s) => s.includes(village.name) && /Waypoint kindled/.test(s)), { wp: village.wp, wps: atVillage.wps, toasts: atVillage.toasts });
  check('global biome label is used in the HUD', / · /.test(atVillage.lab.where) && !/Vaelwyn/.test(atVillage.lab.where), atVillage.lab.where);
  check('inhabited village is safe ground (no shades inside)', atVillage.near === 0, { near: atVillage.near });
  check('village chunks + far ring stream', atVillage.active === 25 && atVillage.far === 56 && atVillage.markers.some((m) => m.startsWith('village:')), { active: atVillage.active, far: atVillage.far, markers: atVillage.markers });
  check('minimap renders at a far site', atVillage.map > 4000, atVillage.map);
  await page.screenshot({ path: SHOTS + '/world-village.png' });

  // ------------------------------------------------------------ continental road
  const road = await ev(() => {
    const S = window.vaelwyn.state, w = S.world, G = w.geo, p = S.player.position;
    // find the nearest global road bed within a few hundred metres
    let hit = null;
    for (let r = 20; r <= 400 && !hit; r += 15) for (let a = 0; a < 16 && !hit; a++) {
      for (const sgn of [-1, 1]) {
        const x = p.x + Math.cos(a / 16 * 6.283) * r * sgn, z = p.z + Math.sin(a / 16 * 6.283) * r * sgn;
        const ri = w.roadAt(x, z);
        if (ri && ri.dist <= ri.width * 0.4 && w.height(x, z) > w.waterLevel + 0.05) { hit = { x, z, ri }; break; }
      }
    }
    return hit ? { x: hit.x, z: hit.z, width: hit.ri.width, kind: hit.ri.kind } : null;
  });
  if (road) {
    const onRoad = await ev((pt) => {
      const S = window.vaelwyn.state, w = S.world;
      window.vaelwyn.streamTo(pt.x, pt.z);
      return new Promise((res) => setTimeout(() => res({ surf: w.surface(S.player.position.x, S.player.position.z), where: document.getElementById('where').textContent }), 500));
    }, road);
    check('continental roads are cobbled ground', onRoad.surf === 'stone', { road, surf: onRoad.surf, where: onRoad.where });
  } else {
    console.log('SKIP continental road sample (none within 400 m)');
  }

  // ------------------------------------------------------------ the Demon Realm
  const demonPt = await ev(() => {
    const S = window.vaelwyn.state, w = S.world, G = w.geo;
    for (let j = -110; j <= 110; j++) for (let i = -110; i <= 110; i++) {
      const s = G.siteInCell(i, j);
      if (!s || !s.demon || s.home) continue;
      for (const [dx, dz] of [[300, 0], [0, 300], [-300, 0], [0, -300], [260, 260], [-260, 260], [150, 0], [0, 150]]) {
        const x = w.wrap(s.x + dx), z = w.wrap(s.z + dz);
        if (w.surface(x, z) !== 'water' && w.continentAt(x, z).demon && !w.safeSiteAt(x, z, 25) && !w.nearestSite(x, z, 25)) return { x, z, name: s.name };
      }
    }
    return null;
  });
  check('found demon continent frontier', !!demonPt, demonPt);
  await ev(() => {
    window.__worldToasts = [];
    new MutationObserver(() => {
      for (const e of document.querySelectorAll('#toasts .toast')) window.__worldToasts.push(e.textContent);
    }).observe(document.getElementById('toasts'), { childList: true, subtree: true });
  });
  await ev((pt) => window.vaelwyn.streamTo(pt.x, pt.z), demonPt);
  await page.waitForFunction(() => window.vaelwyn.state.inDemon &&
    /Demon Realm/.test(document.getElementById('where').textContent) &&
    window.__worldToasts.some(s => /Demon Realm/.test(s)), {}, { timeout: 240000 });
  const demon = await ev(() => {
    const S = window.vaelwyn.state, w = S.world;
    return new Promise((res) => setTimeout(() => {
      const fog = S.app.scene.fog.color;
      const diff = w.difficultyAt(S.player.position.x, S.player.position.z);
      const T = (window.VaelwynLife && window.VaelwynLife.ENEMY_TYPES) || {};
      const en = S.enemies.map((e) => {
        const b = T[e.type] || {};
        const el = !!e.elite;
        return {
          type: e.type, baseHp: b.hp || 0, hp: e.hp, max: e.maxHp, dmg: e.dmg, speed: e.speed, detect: e.detect, aggr: e.aggression, demon: !!e.demon, elite: el,
          exp: { hp: (b.hp || 0) * diff.health * (el ? 1.7 : 1), dmg: (b.dmg || 0) * diff.damage * (el ? 1.35 : 1), speed: diff.speed * (el ? 1.05 : 1), detect: (b.detect || 0) * diff.detection, aggr: diff.aggression * (el ? 1.12 : 1) }
        };
      });
      res({
        cont: w.continentAt(S.player.position.x, S.player.position.z), inDemon: S.inDemon,
        fog: [+fog.r.toFixed(2), +fog.g.toFixed(2), +fog.b.toFixed(2)],
        where: document.getElementById('where').textContent,
        toasts: window.__worldToasts,
        en, draws: S.app.stats.drawCalls.total, fps: Math.round(S.fps || 0)
      });
    }, 1300));
  });
  const regular = demon.en.filter((e) => e.demon && !e.elite);
  const elites = demon.en.filter((e) => e.demon && e.elite);
  check('Demon Realm continent detected + toast', demon.cont && demon.cont.demon && demon.inDemon && demon.toasts.some((s) => /Demon Realm/.test(s)), { cont: demon.cont && demon.cont.name, toasts: demon.toasts });
  check('Demon Realm atmosphere is applied', demon.fog[0] > demon.fog[1] + 0.1 && /Demon Realm/.test(demon.where), { fog: demon.fog, where: demon.where });
  const near = (a, b) => Math.abs(a - b) < 0.02;
  const demonStatsMatch = (e) => !!e.exp && e.exp.hp > 0 && near(e.max, e.exp.hp) && near(e.dmg, e.exp.dmg) && near(e.speed, e.exp.speed) && near(e.detect, e.exp.detect) && near(e.aggr, e.exp.aggr);
  check('demon shades are tougher, faster and quicker to anger', regular.length > 0 && regular.every(demonStatsMatch) && elites.every(demonStatsMatch) && regular.every((e) => e.baseHp > 0 && e.max > e.baseHp * 1.5 && e.speed >= 1.3 && e.aggr >= 1.5), { n: demon.en.length, sample: regular[0], elite: elites[0] });
  await page.screenshot({ path: SHOTS + '/world-demon.png' });
  // and leaving it restores the daylight fog
  const back = await ev(() => {
    window.vaelwyn.streamTo(600, -400);
    return new Promise((res) => setTimeout(() => {
      const S = window.vaelwyn.state, fog = S.app.scene.fog.color;
      res({ fog: [+fog.r.toFixed(2), +fog.g.toFixed(2), +fog.b.toFixed(2)], inDemon: S.inDemon });
    }, 600));
  });
  check('leaving the Demon Realm restores the normal sky', back.fog[0] < 0.8 && back.fog[1] > 0.7 && back.inDemon === false, back);

  // ------------------------------------------------------------ torus seam walk
  const seamZ = await ev(() => {
    const w = window.vaelwyn.state.world, H = w.half;
    for (let z = -H + 300; z < H - 300; z += 37) {
      if (w.surface(H - 8, z) === 'organic' && w.surface(H + 6, z) === 'organic' && w.slope(H - 4, z) < 0.25 && w.slope(H + 4, z) < 0.25) { window.vaelwyn.streamTo(H - 6, z); return z; }
    }
    return null;
  });
  check('found a walkable spot on the east seam', seamZ !== null, seamZ);
  await page.keyboard.down('KeyD'); await page.keyboard.down('Shift');
  await wait(1500);
  await page.keyboard.up('KeyD'); await page.keyboard.up('Shift');
  await wait(300);
  const seam = await ev(() => {
    const S = window.vaelwyn.state, w = S.world, c = window.vaelwyn.chunks();
    return { x: S.player.position.x, z: S.player.position.z, half: w.half, active: c.active, rendered: c.rendered, far: c.farRendered, objects: c.objects, place: document.getElementById('placeName').textContent, where: document.getElementById('where').textContent };
  });
  check('walking east over the seam arrives on the west edge', seam.x < -seam.half + 40 && seam.x > -seam.half, seam);
  check('world stays streamed across the seam', seam.active === 25 && seam.rendered === seam.active && seam.far === 56, { active: seam.active, rendered: seam.rendered, far: seam.far, objects: seam.objects });
  await page.screenshot({ path: SHOTS + '/world-seam.png' });

  // ------------------------------------------------------------ persistence
  await ev(() => window.vaelwyn.exitToTitle());
  await wait(400);
  const saved = await ev(() => { try { return JSON.parse(localStorage.getItem('vaelwyn.save.v1') || '{}').waypoints || []; } catch (e) { return []; } });
  check('waypoints are written to the save', saved.includes('wp-home-hollowmere') && saved.includes(village.wp), saved);
  reloading = true;
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 240000 });
  await boot();
  reloading = false;
  const restored = await ev(() => window.vaelwyn.state.waypoints.slice());
  check('waypoints return after a reload', restored.includes('wp-home-hollowmere') && restored.includes(village.wp), restored);
  // a saved traveller now goes straight from Singleplayer into the world
  await page.click('#btnSingle');
  await wait(250);
  const skipped = await ev(() => ({ screen: window.vaelwyn.state.screen, wardrobeOpen: document.getElementById('screen-wardrobe').classList.contains('active') }));
  await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
  await wait(900);
  const cont = await ev(() => ({ wps: window.vaelwyn.chunks().waypoints, ready: window.vaelwynReady, screen: window.vaelwyn.state.screen }));
  check('Singleplayer with a saved traveller skips the wardrobe', !skipped.wardrobeOpen && skipped.screen !== 'wardrobe', skipped);
  check('continuing a saved traveller keeps waypoints', cont.ready && cont.screen === '__game' && cont.wps.includes('wp-home-hollowmere') && cont.wps.includes(village.wp), cont.wps);

  console.log('ERRORS', errs.length ? errs.slice(0, 15) : 'none');
  console.log('RESULT fails=' + fails);
  await browser.close();
  process.exit(fails || errs.length ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
