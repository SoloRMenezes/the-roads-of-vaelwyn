/*
 * Headless playtest: creates a character on the title screen, streams the open
 * world, walks, casts, weaves, switches camera, opens paths and checks state.
 * Usage: node tools/playtest.cjs [port]
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const port = process.argv[2] || 8811;
const base = 'http://127.0.0.1:' + port;
fs.mkdirSync('shots', { recursive: true });

(async () => {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--enable-webgl', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => { errors.push('PAGE: ' + e.message); });
    page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 240)); });

    await page.goto(base + '/index.html', { waitUntil: 'load' });
    await page.evaluate(() => { try { localStorage.removeItem('vaelwyn.save.v1'); } catch (e) {} });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 90000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));

    await page.screenshot({ path: 'shots/00-title.png' });

    // character creation: pick a race and a calling, name the traveller
    await page.click('.card[data-race="sylvani"]');
    await page.click('.card[data-calling="druid"]');
    await page.fill('#charName', 'Elowen');
    const create = await page.evaluate(() => ({
      raceSel: document.querySelector('.card[data-race].sel')?.dataset.race,
      clsSel: document.querySelector('.card[data-calling].sel')?.dataset.calling,
      races: document.querySelectorAll('#raceList .card').length,
      callings: document.querySelectorAll('#callingList .card').length,
      summary: document.getElementById('buildSummary').innerText.replace(/\s+/g, ' ').slice(0, 160),
      enter: document.getElementById('enter').textContent
    }));
    console.log('create:', JSON.stringify(create));
    if (create.raceSel !== 'sylvani' || create.clsSel !== 'druid') throw Error('creation selection did not stick');
    await page.screenshot({ path: 'shots/00b-create.png' });

    await page.click('#enter');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 120000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
    await page.waitForTimeout(1600);

    const info = await page.evaluate(() => {
      const s = window.vaelwyn.state;
      const app = s.app;
      const c = window.vaelwyn.chunks();
      return {
        character: s.progress.name + ' / ' + s.progress.race + ' / ' + s.progress.cls,
        hp: Math.round(s.caster.health), mana: Math.round(s.caster.mana), points: s.progress.points,
        objects: c.objects, active: c.active, rendered: c.rendered,
        houses: s.world.objects.filter(o => o.kind === 'building').length,
        trees: s.world.objects.filter(o => o.kind === 'tree').length,
        enemies: s.enemies.length,
        batches: c.stats.batches, instances: c.stats.instances, tufts: c.stats.tufts,
        drawCalls: app.stats.drawCalls.total, tris: app.stats.frame.triangles,
        minimap: (() => { const cv = document.getElementById('minimap'); return cv ? cv.width + 'x' + cv.height : 'none'; })(),
        badge: document.getElementById('charBadge').innerText.replace(/\s+/g, ' '),
        pos: { x: +s.player.position.x.toFixed(2), y: +s.player.position.y.toFixed(2), z: +s.player.position.z.toFixed(2) },
        grounded: s.player.grounded
      };
    });
    console.log('world:', JSON.stringify(info));

    await page.screenshot({ path: 'shots/01-spawn.png' });

    // streaming: walk the world far away and back; chunks must swap in and out
    const stream = await page.evaluate(() => {
      const home = window.vaelwyn.chunks();
      const far = window.vaelwyn.streamTo(600, -400);
      const farChunks = window.vaelwyn.chunks();
      const farEnemies = window.vaelwyn.getEnemies();
      const after = window.vaelwyn.streamTo(0, -58);
      const back = window.vaelwyn.chunks();
      const badEnemies = window.vaelwyn.getEnemies().filter(e => !window.vaelwyn.world().active.has(e.chunk) && e.chunk !== undefined);
      return {
        homeMarkers: home.markers.map(m => m.label),
        farRegion: far.region, farObjects: far.objects, farActive: far.active, farChunks: farChunks.rendered,
        farMarkers: farChunks.markers.map(m => m.label).slice(0, 6),
        farEnemyChunksOk: farEnemies.every(e => farChunks.rendered === 25),
        backActive: back.active, backRendered: back.rendered, backObjects: back.objects,
        changed: far.objects !== home.objects || farChunks.markers.length !== home.markers.length,
        staleEnemies: badEnemies.length
      };
    });
    console.log('stream:', JSON.stringify(stream));
    if (!stream.changed) throw Error('streaming did not change the loaded world');
    if (stream.farChunks !== 25 || stream.backRendered !== 25) throw Error('chunk count wrong after streaming');
    if (stream.staleEnemies) throw Error('enemies left behind after streaming');

    await page.evaluate(() => window.vaelwyn.streamTo(0, -34));
    await page.waitForTimeout(900);
    await page.screenshot({ path: 'shots/02-town-road.png' });

    // town square
    await page.evaluate(() => {
      window.vaelwyn.streamTo(0, -16);
      const s = window.vaelwyn.state;
      s.yaw = 0; s.pitch = -6;
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: 'shots/03-square.png' });

    // third person
    await page.keyboard.press('KeyV');
    await page.waitForTimeout(700);
    await page.screenshot({ path: 'shots/04-third-person.png' });
    await page.keyboard.press('KeyV');

    // cast a fireball at the ground and a field spell
    await page.evaluate(() => {
      const s = window.vaelwyn.state;
      s.pitch = -22;
      window.vaelwyn.cast('fireball');
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'shots/05-fireball.png' });

    await page.evaluate(() => window.vaelwyn.cast('growth'));
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'shots/06-growth.png' });

    // weave two spells
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/07-weave.png' });

    const weave = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('#spellList button')];
      const a = buttons.find(b => b.textContent.startsWith('Fireball'));
      const b = buttons.find(b => b.textContent.startsWith('Wind Gust'));
      a.click(); b.click();
      return document.getElementById('weaveResult').innerText;
    });
    console.log('weave result:', JSON.stringify(weave.slice(0, 120)));
    if (!/Flamethrower/i.test(weave)) throw Error('expected Fireball + Wind Gust to weave Flamethrower');
    await page.screenshot({ path: 'shots/08-weave-result.png' });
    await page.click('#weaveMake');
    await page.waitForTimeout(400);

    const woven = await page.evaluate(() => {
      const s = window.vaelwyn.state;
      return { slots: s.slots.length, active: s.active, spell: s.slots[s.active] && s.slots[s.active].spell.name };
    });
    console.log('woven:', JSON.stringify(woven));

    await page.evaluate(() => { window.vaelwyn.state.pitch = -4; });
    await page.waitForTimeout(200);

    // cast the woven spell at a shade: stream near one first, then aim at it
    const enemyShot = await page.evaluate(async () => {
      const s = window.vaelwyn.state;
      const w = window.vaelwyn.world();
      const e = s.enemies.find(en => w.active.has(en.chunk)) || s.enemies[0];
      if (!e) return null;
      const p = e.root.getPosition();
      const gx = p.x, gz = p.z + 9;
      window.vaelwyn.streamTo(gx, gz);
      const near = s.enemies.slice().sort((a, b) => {
        const pa = a.root.getPosition(), pb = b.root.getPosition();
        return Math.hypot(pa.x - gx, pa.z - gz) - Math.hypot(pb.x - gx, pb.z - gz);
      })[0];
      const np = near.root.getPosition();
      s.yaw = Math.atan2(-(np.x - gx), -(np.z - gz)) * 180 / Math.PI;
      return { hp: near.hp, x: +np.x.toFixed(1), z: +np.z.toFixed(1), id: near.id };
    });
    console.log('enemy target:', JSON.stringify(enemyShot));
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'shots/09-enemies.png' });

    // fire the woven spell a few times
    await page.evaluate(() => window.vaelwyn.state.app.fire('x'));
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(260);
      await page.mouse.click(720, 450);
    }
    await page.waitForTimeout(900);
    await page.evaluate(() => window.vaelwyn.cast('fireball'));
    await page.waitForTimeout(1000);
    await page.screenshot({ path: 'shots/09b-enemy-fight.png' });

    // progression panel
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'shots/10-paths.png' });
    const treeState = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('.node')];
      const avail = nodes.filter(n => n.classList.contains('avail'));
      if (avail.length) avail[0].click();
      return {
        nodes: nodes.length, avail: avail.length,
        cls: document.getElementById('className').textContent,
        points: document.getElementById('treePoints').textContent,
        calling: document.getElementById('treeRace').innerText.replace(/\s+/g, ' '),
        branches: document.querySelectorAll('#branchList .branch').length
      };
    });
    console.log('tree:', JSON.stringify(treeState));
    await page.screenshot({ path: 'shots/11-paths-after.png' });
    await page.keyboard.press('Escape');

    // help panel
    await page.keyboard.press('KeyH');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/12-help.png' });
    await page.keyboard.press('Escape');

    // save/export
    const exported = await page.evaluate(() => window.vaelwyn.exportOverrides().length);
    console.log('override export chars:', exported);

    const health = await page.evaluate(() => {
      const s = window.vaelwyn.state;
      const saved = JSON.parse(localStorage.getItem('vaelwyn.save.v1') || 'null');
      return {
        hp: Math.round(s.caster.health), mana: Math.round(s.caster.mana), enemies: s.enemies.length,
        points: s.progress.points, savedRace: saved && saved.race, savedName: saved && saved.name,
        discovered: saved && saved.discovered && saved.discovered.length
      };
    });
    console.log('state:', JSON.stringify(health));
    if (health.savedName !== 'Elowen' || health.savedRace !== 'sylvani') throw Error('character did not persist');

    await page.waitForTimeout(500);
    const perf = await page.evaluate(() => {
      const s = window.vaelwyn.state;
      const a = s.app.stats;
      return { drawCalls: a.drawCalls.total, tris: a.frame.triangles, stats: a.frame, fps: Math.round(s.fps), chunks: s.render.stats.chunks, perfText: document.getElementById('perf').innerText };
    });
    console.log('perf:', JSON.stringify({ drawCalls: perf.drawCalls, tris: perf.tris, fps: perf.fps, chunks: perf.chunks, perfText: perf.perfText }));

    if (errors.length) {
      console.log('--- console errors ---');
      for (const e of errors.slice(0, 12)) console.log(e);
    }
    console.log(errors.length ? 'FAIL: ' + errors.length + ' runtime errors' : 'PASS: creates a character, streams the world, walks, casts, weaves, grows paths with no runtime errors');
    process.exitCode = errors.length ? 1 : 0;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
