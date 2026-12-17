/*
 * Browser check for intact fortifications (the 20:25 Birchalhaven feedback),
 * run against the real runtime, controller and keyboard input.
 * Usage: NODE_PATH="$PWD/node_modules" node tools/fort-check.cjs [port]
 *
 * Boots a fresh save, finds the regular town and walled city nearest home on
 * the seed, then checks:
 *  - intact masonry entities with the ashlar map and material tint are built
 *    in the right place (world bounds at the settlement, not at the origin),
 *    and no damaged kk_wall_* model is streamed into an inhabited town/city;
 *  - walking and sprinting into the wall ring at non-cardinal angles from
 *    both outside and inside is stopped at the masonry (never penetrates);
 *  - repeated sprint-jumping cannot top the wall (apex stays far below it);
 *  - the gate opening lets the player walk/sprint through from both sides;
 *  - a city outer and inner gate pass, and the taller outer ring holds;
 *  - saves screenshots (shots/fort-*.png) for visual review of the masonry.
 *
 * Walks are frame-rate independent: headless Chrome can dip to ~10 fps, and the
 * game clamps dt to 0.05 s, so instead of a fixed duration each walk ends when
 * the player settles against the wall or crosses the tested threshold.
 * Corridors for the non-cardinal approaches are picked in-page where the
 * streamed colliders confirm the way to the wall is free of houses, lamps and
 * trees (a walker blocked by a house 5 m inside the ring proves nothing).
 */
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const fs = require('fs');
const port = process.argv[2] || 8811;
const BASE = process.env.BASE || ('http://127.0.0.1:' + port + '/index.html');
const SHOTS = process.env.SHOTS || 'shots';
fs.mkdirSync(SHOTS, { recursive: true });
const DEG = Math.PI / 180;

(async () => {
  const browser = await launch(chromium);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGE ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 240)); });
  // media elements report ERR_ABORTED when paused, replaced or the page reloads mid-clip: harmless
  page.on('requestfailed', (r) => { const f = (r.failure() && r.failure().errorText) || ''; if (!(/\/assets\/audio\//.test(r.url()) && /ABORTED/.test(f))) errs.push('REQFAIL ' + r.url() + ' ' + f); });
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

  await page.goto(BASE, { waitUntil: 'load' });
  await ev(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await boot();
  await page.click('#btnSingle');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 30000 });
  await wait(300);
  await page.click('#wardrobeDone');
  await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
  if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
  await wait(1200);

  // ---------------------------------------------------------------- helpers
  const player = () => ev(() => {
    const S = window.vaelwyn.state, p = S.player.position;
    return { x: p.x, y: p.y, z: p.z, above: p.y - S.world.height(p.x, p.z), ground: S.player.grounded, screen: S.screen };
  });
  const faceTo = (dx, dz) => ev((d) => { window.vaelwyn.state.yaw = Math.atan2(-d[0], -d[1]) * 180 / Math.PI; window.vaelwyn.state.pitch = -6; }, [dx, dz]);
  const place = async (x, z, dir, settle) => {
    await ev((s) => { window.vaelwyn.teleport(s.x, s.z); }, { x, z });
    if (dir) await faceTo(dir.x, dir.z);
    await wait(settle === undefined ? 900 : settle);
  };
  const releaseKeys = async () => {
    for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Shift', 'Space']) { try { await page.keyboard.up(k); } catch (e) {} }
    await wait(120);
  };
  // Hold W (optionally Shift/Space) along `dir` and sample the player.
  // Ends on opts.stop(sample, samples), when the walker settles for ~0.4 s,
  // or at opts.maxMs. Returns the samples (with `above` = height over ground).
  const walk = async (dir, opts) => {
    opts = opts || {};
    await faceTo(dir.x, dir.z);
    await wait(60);
    if (opts.jump) await page.keyboard.down('Space');
    if (opts.sprint) await page.keyboard.down('Shift');
    await page.keyboard.down('KeyW');
    const samples = [];
    const t0 = Date.now();
    let still = 0;
    while (Date.now() - t0 < (opts.maxMs || 6000)) {
      await wait(70);
      const p = await player();
      samples.push(p);
      if (opts.stop && opts.stop(p, samples)) break;
      const n = samples.length;
      if (!opts.noSettle && n >= 7) {
        const d = Math.hypot(p.x - samples[n - 7].x, p.z - samples[n - 7].z);
        if (d < 0.05) still++; else still = 0;
        if (still >= 5) break;
      }
    }
    await page.keyboard.up('KeyW');
    if (opts.sprint) await page.keyboard.up('Shift');
    if (opts.jump) await page.keyboard.up('Space');
    await wait(120);
    samples.push(await player());
    return samples;
  };
  const radial = (site, p) => ({ d: Math.hypot(p.x - site.x, p.z - site.z), dx: p.x - site.x, dz: p.z - site.z });

  // ---------------------------------------------------------------- sites
  const sites = await ev(() => {
    const G = window.vaelwyn.state.world.geo;
    let town = null, city = null, td = Infinity, cd = Infinity;
    for (let cz = -110; cz < 110; cz++) for (let cx = -110; cx < 110; cx++) {
      const s = G.siteInCell(cx, cz);
      if (!s || s.home || s.abandoned) continue;
      const d = Math.hypot(s.x, s.z);
      if (s.kind === 'town' && !s.demon && d < td) { td = d; town = s; }
      if (s.kind === 'city' && !s.demon && d < cd) { cd = d; city = s; }
    }
    const pick = (s) => s && ({ id: s.id, name: s.name, kind: s.kind, x: s.x, z: s.z, radius: s.radius, seed: s.seed });
    return { town: pick(town), city: pick(city) };
  });
  check('found a regular town and a walled city on this seed', !!(sites.town && sites.city), sites);
  const town = sites.town, city = sites.city;

  // Ring summary from the wall objects the game has streamed so far.
  const ringInfo = (site, prefix) => ev(({ id, prefix, x, z, rad }) => {
    const w = window.vaelwyn.state.world;
    const walls = w.objects.filter((o) => o.kind === 'wall' && o.id.startsWith(id + prefix));
    const seg = walls.filter((o) => !o.gate);
    const gates = walls.filter((o) => o.gate);
    if (!seg.length) return null;
    return {
      walls: seg.length, R: seg.reduce((s, o) => s + Math.hypot(o.x - x, o.z - z), 0) / seg.length,
      thickness: seg[0].thickness, height: seg[0].height, merlon: seg[0].merlon,
      gates: gates.map((g) => ({ id: g.id, dir: g.gateDir, openHalf: g.openHalf, clearance: g.clearance, height: g.height, r: Math.hypot(g.x - x, g.z - z) })),
      kk: w.objects.filter((o) => /^kk_wall/.test(o.asset) && Math.hypot(o.x - x, o.z - z) < rad + 4).length
    };
  }, { id: site.id, prefix, x: site.x, z: site.z, rad: site.radius });

  // Masonry entities in the scene: material, vertex count and world bounds.
  const masonry = () => ev(() => {
    const S = window.vaelwyn.state, out = [];
    (function walkNode(n) {
      if (n.name && /^walls-(town|city|inner|divide)-/.test(n.name) && n.render) {
        const mi = n.render.meshInstances && n.render.meshInstances[0];
        const m = mi && mi.material;
        const wp = n.getPosition();
        let cx = null, cz = null, cy = null;
        try {
          const a = mi.mesh.aabb;
          // the mesh entity is a direct child of the positioned group
          const ep = mi.node.getPosition();
          cx = ep.x + (a.center.x - 0); cz = ep.z + a.center.z; cy = ep.y + a.center.y;
        } catch (e) {}
        out.push({
          name: n.name, enabled: !!n.enabled, cast: !!(mi && mi.castShadow),
          verts: mi && mi.mesh ? mi.mesh.vertexBuffer.numVertices : 0,
          hasMap: !!(m && m.diffuseMap), vertexColor: !!(m && m.diffuseVertexColor),
          tint: m ? [m.diffuse.r, m.diffuse.g, m.diffuse.b].map((v) => +v.toFixed(2)) : null,
          pos: [wp.x, wp.y, wp.z].map((v) => +v.toFixed(1)), cx, cz, cy
        });
      }
      const ch = n.children || [];
      for (let i = 0; i < ch.length; i++) walkNode(ch[i]);
    })(S.app.root);
    return out;
  });

  // Candidate non-cardinal approach angles (degrees, kept off the cross lanes
  // and away from gates) whose corridor from 8.6 m out to 1.45 m from the ring
  // radius is clear of every streamed collider except the ring itself. Only
  // the currently streamed half of the ring is scanned, so callers keep the
  // player on that side before calling this.
  const clearAngles = (site, prefix, R, side, gateDirs) => ev(({ x, z, id, prefix, R, side, gates }) => {
    const S = window.vaelwyn.state, w = S.world;
    if (!S.player.colliders) return [];
    const blockers = S.player.colliders.filter((c) => !String(c.id).startsWith(id + prefix) && !(c.kind === 'wall'));
    const pr = 0.38 + 0.45;
    const blocked = (px, pz) => {
      const fy = w.height(px, pz);
      for (let i = 0; i < blockers.length; i++) {
        const c = blockers[i];
        if (c.top < fy + 0.45 || c.base > fy + 1.3) continue;
        if (c.type === 'box') {
          const cs = Math.cos(-c.yaw), sn = Math.sin(-c.yaw);
          const dx = px - c.x, dz = pz - c.z;
          const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
          const qx = Math.max(-c.halfW, Math.min(c.halfW, lx)), qz = Math.max(-c.halfD, Math.min(c.halfD, lz));
          if (Math.hypot(lx - qx, lz - qz) < pr) return true;
        } else if (c.type === 'cylinder') {
          if (Math.hypot(px - c.x, pz - c.z) < c.radius + pr) return true;
        }
      }
      return false;
    };
    const out = [];
    for (let deg = -82; deg <= 82; deg += 2) {
      // stay off the axis lanes (and so off any gate on them)
      const offAxis = Math.min(...gates.map((g) => {
        const ga = g * 90;
        let d = Math.abs(((deg - ga) % 360 + 360) % 360);
        if (d > 180) d = 360 - d;
        return d;
      }));
      if (offAxis < 14) continue;
      const a = deg * Math.PI / 180, ux = Math.cos(a), uz = Math.sin(a);
      let ok = true;
      if (side > 0) {
        for (let rr = R + 1.5; rr <= R + 8.6; rr += 0.55) if (blocked(x + ux * rr, z + uz * rr)) { ok = false; break; }
      } else {
        for (let rr = R - 8.6; rr <= R - 1.5; rr += 0.55) if (blocked(x + ux * rr, z + uz * rr)) { ok = false; break; }
      }
      if (ok) out.push(deg);
    }
    return out;
  }, { x: site.x, z: site.z, id: site.id, prefix, R, side, gates: gateDirs });

  // Pick up to n angles spread across a clear list.
  const pickAngles = (list, n) => {
    if (list.length <= n) return list.slice();
    const out = [];
    for (let i = 0; i < n; i++) out.push(list[Math.floor((i + 0.5) * list.length / n)]);
    return out;
  };

  // ================================================================ town
  await place(town.x + town.radius + 20, town.z);
  const t0 = await ringInfo(town, '-townwall-');
  check('town ring streams as intact masonry', !!t0 && t0.walls >= 30 && t0.gates.length >= 1, t0 && { walls: t0.walls, R: +t0.R.toFixed(1), gates: t0.gates.map((g) => g.dir) });
  const townR = t0.R, townT = t0.thickness;
  const townMeshes = await masonry();
  const townWallEnts = townMeshes.filter((m) => /^walls-(town|inner|divide)-/.test(m.name));
  const townDist = townWallEnts.filter((m) => m.cx !== null).map((m) => Math.hypot(m.cx - town.x, m.cz - town.z));
  check('town chunk builds merged masonry entities with the ashlar map, vertex colours and a tint',
    townWallEnts.some((m) => /^walls-town-/.test(m.name) && m.enabled && m.hasMap && m.vertexColor && m.verts > 1000 && m.cast),
    { entities: townWallEnts.length, sample: townWallEnts[0] && { name: townWallEnts[0].name, verts: townWallEnts[0].verts, tint: townWallEnts[0].tint, hasMap: townWallEnts[0].hasMap } });
  check('town masonry is drawn at the town (not displaced to the chunk-local origin)', townDist.length > 0 && townDist.every((d) => d < town.radius + 6),
    'mesh centres ' + Math.min(...townDist).toFixed(0) + '–' + Math.max(...townDist).toFixed(0) + ' m from the town centre');
  check('no damaged kk_wall_* model is streamed inside the town footprint', t0.kk === 0, t0.kk);

  // Every quarter-turn gate direction that exists on this town.
  const townGates = [];
  for (const d of [0, 1, 2, 3]) {
    const a = d * Math.PI / 2, ux = Math.cos(a), uz = Math.sin(a);
    await place(town.x + ux * (townR + 2), town.z + uz * (townR + 2));
    await wait(450);
    const ri = await ringInfo(town, '-townwall-');
    const g = ri && ri.gates.find((x) => x.dir === d);
    if (g) townGates.push(g);
  }
  const gateDirs = townGates.map((g) => g.dir);
  check('town has one to three arched gatehouses', townGates.length >= 1 && townGates.length <= 3 && townGates.every((g) => g.clearance >= 4.2 && g.openHalf > 2.5),
    townGates.map((g) => ({ dir: g.dir, openHalf: +g.openHalf.toFixed(2), clearance: g.clearance, height: g.height })));

  // ---- non-cardinal approaches from outside and inside, walking + sprinting
  await place(town.x + townR + 30, town.z);
  const clearOut = await clearAngles(town, '-townwall-', townR, +1, gateDirs);
  const clearIn = await clearAngles(town, '-townwall-', townR, -1, gateDirs);
  const approachAngles = pickAngles(clearOut.filter((d) => clearIn.includes(d)), 4);
  check('town has clear non-cardinal approach corridors on the streamed side', approachAngles.length >= 3, { outside: clearOut.length, inside: clearIn.length, picked: approachAngles });
  let approachRuns = 0;
  for (const deg of approachAngles) {
    const a = deg * DEG, ux = Math.cos(a), uz = Math.sin(a);
    for (const sprint of [false, true]) {
      await place(town.x + ux * (townR + 7.5), town.z + uz * (townR + 7.5), { x: -ux, z: -uz });
      let s = await walk({ x: -ux, z: -uz }, { sprint, maxMs: sprint ? 3500 : 4500 });
      let minR = Math.min(...s.map((p) => radial(town, p).d));
      let rest = radial(town, s[s.length - 1]).d;
      check('town outside ' + deg + '° ' + (sprint ? 'sprint' : 'walk') + ' stops at the wall',
        minR > townR - townT / 2 + 0.05 && rest < townR + 4.5 && rest > townR + townT / 2 + 0.15,
        'min r ' + minR.toFixed(2) + ', rest r ' + rest.toFixed(2) + ' (ring ' + townR.toFixed(1) + ', face ' + (townR + townT / 2).toFixed(1) + ')');
      await place(town.x + ux * (townR - 7.0), town.z + uz * (townR - 7.0), { x: ux, z: uz });
      s = await walk({ x: ux, z: uz }, { sprint, maxMs: sprint ? 3500 : 4500 });
      let maxR = Math.max(...s.map((p) => radial(town, p).d));
      rest = radial(town, s[s.length - 1]).d;
      check('town inside ' + deg + '° ' + (sprint ? 'sprint' : 'walk') + ' stops at the wall',
        maxR < townR + 0.35 && rest > townR - 4.5 && rest < townR - townT / 2 - 0.15,
        'max r ' + maxR.toFixed(2) + ', rest r ' + rest.toFixed(2) + ' (ring ' + townR.toFixed(1) + ', face ' + (townR - townT / 2).toFixed(1) + ')');
      approachRuns += 2;
    }
  }
  check('town non-cardinal approach runs', approachRuns >= 12, approachRuns);

  // ---- repeated sprint-jumping at the wall never tops it
  {
    const a = approachAngles[0] * DEG, ux = Math.cos(a), uz = Math.sin(a);
    await place(town.x + ux * (townR + 7.5), town.z + uz * (townR + 7.5), { x: -ux, z: -uz });
    const s = await walk({ x: -ux, z: -uz }, { sprint: true, jump: true, maxMs: 5000 });
    const minR = Math.min(...s.map((p) => radial(town, p).d));
    const maxAbove = Math.max(...s.map((p) => p.above));
    check('town sprint-jumping cannot cross the wall', minR > townR - townT / 2, 'min r ' + minR.toFixed(2));
    check('jump apex stays far below the wall crest', maxAbove < t0.height + t0.merlon - 3.5 && maxAbove < 2.5,
      'max feet above ground ' + maxAbove.toFixed(2) + ' m vs crest ' + (t0.height + t0.merlon).toFixed(2) + ' m');
  }

  // ---- every town gate passes in both directions
  for (const g of townGates) {
    const a = g.dir * Math.PI / 2, ux = Math.cos(a), uz = Math.sin(a);
    const tx = Math.cos(a + Math.PI / 2), tz = Math.sin(a + Math.PI / 2);
    // outside -> in, walking 1.2 m off the centre line
    await place(town.x + ux * (townR + 12) + tx * 1.2, town.z + uz * (townR + 12) + tz * 1.2, { x: -ux, z: -uz });
    let s = await walk({ x: -ux, z: -uz }, { maxMs: 30000, stop: (p) => (p.x - town.x) * ux + (p.z - town.z) * uz < -(townR - 7) });
    let rel = radial(town, s[s.length - 1]);
    // inside the ring on the gate's side: the signed offset from the centre
    // is below the ring radius by a clear margin (it stays positive while the
    // walker is still on the +x half of the town)
    let along = rel.dx * ux + rel.dz * uz;
    const across = Math.abs(rel.dx * -uz + rel.dz * ux);
    check('town gate dir ' + g.dir + ' passes walking inside', along < townR - 6 && Math.abs(along) < townR - 4 && across < 20,
      'radial ' + along.toFixed(1) + ' (ring ' + townR.toFixed(1) + ', lateral ' + across.toFixed(1) + ') in ' + s.length + ' samples');
    // inside -> out, sprinting 1.2 m off the centre line on the other side
    await place(town.x + ux * (townR - 11) - tx * 1.2, town.z + uz * (townR - 11) - tz * 1.2, { x: ux, z: uz });
    s = await walk({ x: ux, z: uz }, { sprint: true, maxMs: 24000, stop: (p) => (p.x - town.x) * ux + (p.z - town.z) * uz > townR + 6 });
    rel = radial(town, s[s.length - 1]);
    check('town gate dir ' + g.dir + ' passes sprinting outside', rel.dx * ux + rel.dz * uz > townR + 5,
      'radial ' + (rel.dx * ux + rel.dz * uz).toFixed(1) + ' (ring ' + townR.toFixed(1) + ')');
  }

  // ---- screenshots: wall face at a non-cardinal angle, a gate outside / inside
  {
    const a = approachAngles[0] * DEG, ux = Math.cos(a), uz = Math.sin(a);
    await place(town.x + ux * (townR + 15), town.z + uz * (townR + 15), { x: -ux, z: -uz }, 1500);
    await page.screenshot({ path: SHOTS + '/fort-town-wall.png' });
    const g = townGates[0], ga = g.dir * Math.PI / 2, gx = Math.cos(ga), gz = Math.sin(ga);
    await place(town.x + gx * (townR + 24), town.z + gz * (townR + 24), { x: -gx, z: -gz }, 1500);
    await page.screenshot({ path: SHOTS + '/fort-town-gate.png' });
    await place(town.x + gx * (townR - 26), town.z + gz * (townR - 26), { x: gx, z: gz }, 1500);
    await page.screenshot({ path: SHOTS + '/fort-town-gate-inside.png' });
  }

  // ================================================================ city
  await place(city.x + city.radius + 20, city.z);
  const co = await ringInfo(city, '-outerwall-');
  check('city outer ring streams as intact, taller masonry', !!co && co.walls >= 30 && co.height >= t0.height + 3 && co.gates.length >= 1,
    co && { walls: co.walls, R: +co.R.toFixed(1), height: co.height, merlon: co.merlon, townHeight: t0.height, gates: co.gates.map((g) => g.dir) });
  const cityR = co.R, cityT = co.thickness;
  check('city outer clearance above every town wall', co.height + co.merlon >= t0.height + t0.merlon + 4,
    (co.height + co.merlon).toFixed(2) + ' vs ' + (t0.height + t0.merlon).toFixed(2));
  const cityMeshes = await masonry();
  const cityEnts = cityMeshes.filter((m) => /^walls-city-/.test(m.name));
  const cityDist = cityEnts.filter((m) => m.cx !== null).map((m) => Math.hypot(m.cx - city.x, m.cz - city.z));
  check('city chunk builds merged outer-ring masonry with the ashlar map at the city',
    cityEnts.some((m) => m.enabled && m.hasMap && m.vertexColor && m.verts > 1000) && cityDist.length > 0 && cityDist.every((d) => d < city.radius + 8),
    { entities: cityEnts.length, dist: cityDist.length ? [Math.min(...cityDist).toFixed(0), Math.max(...cityDist).toFixed(0)] : null,
      tint: cityEnts[0] && cityEnts[0].tint, townTint: townWallEnts[0] && townWallEnts[0].tint });
  check('no damaged kk_wall_* model is streamed inside the city footprint', co.kk === 0, co.kk);

  // outer ring: non-cardinal approaches, walk + sprint, both sides (gates are on the axes)
  {
    const dirs = co.gates.map((g) => g.dir);
    await place(city.x + cityR + 30, city.z);
    const coOut = await clearAngles(city, '-outerwall-', cityR, +1, dirs);
    const coIn = await clearAngles(city, '-outerwall-', cityR, -1, dirs);
    const anglesC = pickAngles(coOut.filter((d) => coIn.includes(d)), 3);
    check('city has clear non-cardinal approach corridors', anglesC.length >= 2, { outside: coOut.length, inside: coIn.length, picked: anglesC });
    let runs = 0;
    for (const deg of anglesC) {
      const a = deg * DEG, ux = Math.cos(a), uz = Math.sin(a);
      for (const sprint of [false, true]) {
        await place(city.x + ux * (cityR + 7.5), city.z + uz * (cityR + 7.5), { x: -ux, z: -uz });
        let s = await walk({ x: -ux, z: -uz }, { sprint, maxMs: sprint ? 3500 : 4500 });
        let minR = Math.min(...s.map((p) => radial(city, p).d));
        let rest = radial(city, s[s.length - 1]).d;
        check('city outside ' + deg + '° ' + (sprint ? 'sprint' : 'walk') + ' stops at the wall',
          minR > cityR - cityT / 2 + 0.05 && rest < cityR + 4.5 && rest > cityR + cityT / 2 + 0.15,
          'min r ' + minR.toFixed(2) + ', rest r ' + rest.toFixed(2) + ' (ring ' + cityR.toFixed(1) + ')');
        await place(city.x + ux * (cityR - 7.5), city.z + uz * (cityR - 7.5), { x: ux, z: uz });
        s = await walk({ x: ux, z: uz }, { sprint, maxMs: sprint ? 3500 : 4500 });
        let maxR = Math.max(...s.map((p) => radial(city, p).d));
        rest = radial(city, s[s.length - 1]).d;
        check('city inside ' + deg + '° ' + (sprint ? 'sprint' : 'walk') + ' stops at the wall',
          maxR < cityR + 0.4 && rest > cityR - 4.5 && rest < cityR - cityT / 2 - 0.15,
          'max r ' + maxR.toFixed(2) + ', rest r ' + rest.toFixed(2) + ' (ring ' + cityR.toFixed(1) + ')');
        runs += 2;
      }
    }
    check('city non-cardinal approach runs', runs >= 8, runs);

    // outer gate on the east lane: walk in, sprint out
    await place(city.x + cityR + 13, city.z, { x: -1, z: 0 });
    let s = await walk({ x: -1, z: 0 }, { maxMs: 36000, stop: (p) => p.x - city.x < cityR - 18 });
    check('city outer gate passes walking inside', (s[s.length - 1].x - city.x) < cityR - 12, 'dx ' + (s[s.length - 1].x - city.x).toFixed(1) + ' (ring ' + cityR.toFixed(1) + ')');
    await place(city.x + cityR - 16, city.z, { x: 1, z: 0 });
    s = await walk({ x: 1, z: 0 }, { sprint: true, maxMs: 24000, stop: (p) => p.x - city.x > cityR + 6 });
    check('city outer gate passes sprinting outside', (s[s.length - 1].x - city.x) > cityR + 5, 'dx ' + (s[s.length - 1].x - city.x).toFixed(1) + ' (ring ' + cityR.toFixed(1) + ')');
    // screenshot of the outer gate from outside
    await place(city.x + cityR + 26, city.z, { x: -1, z: 0 }, 1600);
    await page.screenshot({ path: SHOTS + '/fort-city-gate.png' });
  }

  // inner ring (on the east lane): ring intact, a non-cardinal approach holds, the gate passes
  {
    await place(city.x + 126, city.z, { x: -1, z: 0 });
    const ci = await ringInfo(city, '-innerwall-');
    check('city inner ring streams as intact masonry with its gates', !!ci && ci.walls >= 20 && ci.gates.length >= 1, ci && { walls: ci.walls, R: +ci.R.toFixed(1), gates: ci.gates.map((g) => g.dir) });
    if (ci) {
      const iR = ci.R, iT = ci.thickness;
      const dirs = ci.gates.map((g) => g.dir);
      const iOut = await clearAngles(city, '-innerwall-', iR, +1, dirs);
      const iIn = await clearAngles(city, '-innerwall-', iR, -1, dirs);
      const both = iOut.filter((d) => iIn.includes(d));
      const deg = both.length ? both[Math.floor(both.length / 2)] : null;
      check('city inner ring has a clear non-cardinal corridor', deg !== null, { outside: iOut.length, inside: iIn.length, picked: deg });
      if (deg !== null) {
        const a = deg * DEG, ux = Math.cos(a), uz = Math.sin(a);
        await place(city.x + ux * (iR + 7.5), city.z + uz * (iR + 7.5), { x: -ux, z: -uz });
        let s = await walk({ x: -ux, z: -uz }, { sprint: true, maxMs: 3500 });
        let minR = Math.min(...s.map((p) => radial(city, p).d));
        let rest = radial(city, s[s.length - 1]).d;
        check('city inner ring outside ' + deg + '° sprint stops at the wall', minR > iR - iT / 2 + 0.05 && rest < iR + 4.5,
          'min r ' + minR.toFixed(2) + ', rest r ' + rest.toFixed(2) + ' (ring ' + iR.toFixed(1) + ')');
        await place(city.x + ux * (iR - 7.0), city.z + uz * (iR - 7.0), { x: ux, z: uz });
        s = await walk({ x: ux, z: uz }, { maxMs: 4500 });
        let maxR = Math.max(...s.map((p) => radial(city, p).d));
        rest = radial(city, s[s.length - 1]).d;
        check('city inner ring inside ' + deg + '° walk stops at the wall', maxR < iR + 0.35 && rest < iR - iT / 2 - 0.15,
          'max r ' + maxR.toFixed(2) + ', rest r ' + rest.toFixed(2) + ' (ring ' + iR.toFixed(1) + ')');
      }
      // walk in through the inner gate dir 0 toward the castle quarter
      await place(city.x + iR + 9, city.z, { x: -1, z: 0 });
      const g2 = await walk({ x: -1, z: 0 }, { maxMs: 30000, stop: (p) => p.x - city.x < iR - 8 });
      check('city inner gate passes walking inside', (g2[g2.length - 1].x - city.x) < iR - 6, 'dx ' + (g2[g2.length - 1].x - city.x).toFixed(1) + ' (ring ' + iR.toFixed(1) + ')');
      // screenshot looking out through the inner gate from inside the castle quarter
      await place(city.x + iR - 30, city.z, { x: 1, z: 0 }, 1500);
      await page.screenshot({ path: SHOTS + '/fort-city-inner-gate.png' });
    }
  }

  // ---------------------------------------------------------------- wrap up
  await releaseKeys();
  const fatal = errs.filter((e) => !/aborted|ERR_ABORTED/i.test(e));
  check('no page or console errors', fatal.length === 0, fatal.slice(0, 6));
  if (errs.length && fatal.length !== errs.length) console.log('note: ' + (errs.length - fatal.length) + ' benign aborted-request log line(s) ignored');
  await browser.close();
  console.log('RESULT fails=' + fails);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('fort-check crashed:', e && e.stack || e); process.exit(1); });
