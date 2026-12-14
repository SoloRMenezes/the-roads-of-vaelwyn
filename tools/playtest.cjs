/*
 * Headless playtest: boots the game, walks, casts, switches camera, edits an object.
 * Usage: node tools/playtest.cjs [port]
 */
const { chromium } = require('playwright-core');
const port = process.argv[2] || 8811;
const base = 'http://127.0.0.1:' + port;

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
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 90000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));

    await page.screenshot({ path: 'shots/00-title.png' });

    await page.click('#enter');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 120000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
    await page.waitForTimeout(1600);

    const info = await page.evaluate(() => {
      const s = window.vaelwyn.state;
      const app = s.app;
      return {
        objects: s.world.objects.length,
        houses: s.world.objects.filter(o => o.kind === 'building').length,
        trees: s.world.objects.filter(o => o.kind === 'tree').length,
        enemies: s.enemies.length,
        batches: s.render.stats.batches,
        instances: s.render.stats.instances,
        drawCalls: app.stats.drawCalls,
        tris: app.stats.triangles,
        pos: { x: +s.player.position.x.toFixed(2), y: +s.player.position.y.toFixed(2), z: +s.player.position.z.toFixed(2) },
        grounded: s.player.grounded
      };
    });
    console.log('world:', JSON.stringify(info));

    await page.screenshot({ path: 'shots/01-spawn.png' });

    // walk toward town
    await page.evaluate(() => {
      const s = window.vaelwyn.state;
      s.player.position.x = 0; s.player.position.z = -26;
      s.player.position.y = s.world.height(0, -26) + 0.1;
      s.yaw = 0;
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: 'shots/02-town-road.png' });

    // town square
    await page.evaluate(() => {
      const s = window.vaelwyn.state;
      s.player.position.x = 0; s.player.position.z = -16;
      s.player.position.y = s.world.height(0, -16) + 0.1;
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

    // cast the woven spell at an enemy
    const enemyShot = await page.evaluate(async () => {
      const s = window.vaelwyn.state;
      const e = s.enemies[0];
      if (!e) return null;
      const p = e.root.getPosition();
      s.player.position.x = p.x; s.player.position.z = p.z + 9;
      s.player.position.y = s.world.height(s.player.position.x, s.player.position.z) + 0.1;
      s.yaw = 180;
      return { hp: e.hp, x: +p.x.toFixed(1), z: +p.z.toFixed(1) };
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.vaelwyn.state.app.fire('x'));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: 'shots/09-enemies.png' });

    // progression panel
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'shots/10-paths.png' });
    const treeState = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('.node')];
      const avail = nodes.filter(n => n.classList.contains('avail'));
      if (avail.length) avail[0].click();
      return { nodes: nodes.length, avail: avail.length, cls: document.getElementById('className').textContent };
    });
    console.log('tree:', JSON.stringify(treeState));
    await page.keyboard.press('Escape');

    // save/export
    const exported = await page.evaluate(() => window.vaelwyn.exportOverrides().length);
    console.log('override export chars:', exported);

    const health = await page.evaluate(() => {
      const s = window.vaelwyn.state;
      return { hp: Math.round(s.caster.health), mana: Math.round(s.caster.mana), enemies: s.enemies.length, points: s.progress.points };
    });
    console.log('state:', JSON.stringify(health));

    await page.waitForTimeout(500);
    const perf = await page.evaluate(() => {
      const a = window.vaelwyn.state.app.stats;
      return { drawCalls: a.drawCalls, tris: a.triangles, frames: a.frame };
    });
    console.log('perf:', JSON.stringify(perf));

    if (errors.length) {
      console.log('--- console errors ---');
      for (const e of errors.slice(0, 12)) console.log(e);
    }
    console.log(errors.length ? 'FAIL: ' + errors.length + ' runtime errors' : 'PASS: boots, walks, casts, weaves, edits UI with no runtime errors');
    process.exitCode = errors.length ? 1 : 0;
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
