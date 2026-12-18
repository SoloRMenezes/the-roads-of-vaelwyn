const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + (process.argv[2] || 8933) + '/index.html');
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
    assert.equal(await page.evaluate(() => window.vaelwynError || null), null);
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady && window.vaelwynTestBench, {}, { timeout: 240000 });
    const result = await page.evaluate(() => {
      const s = window.vaelwyn.state, w = s.world;
      window.vaelwynTestBench.tab('time');
      return { homes: w.chunkData(0, 0).markers.some(m => m.id === 'home-hollowmere' && m.safe),
        stalls: w.objects.filter(o => o.id.startsWith('market-stall-')).length,
        clock: !!s.render.clock };
    });
    assert.deepEqual(result, { homes: true, stalls: 4, clock: true });
    await page.getByRole('button', { name: 'Pause time', exact: true }).click();
    await page.evaluate(() => { window.vaelwyn.streamTo(0, 29); window.vaelwyn.state.yaw = 0; window.vaelwyn.state.pitch = -8; });
    await page.getByRole('button', { name: 'Noon', exact: true }).click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: '/tmp/vaelwyn-noon.png', timeout: 120000 });
    await page.getByRole('button', { name: 'Midnight', exact: true }).click();
    await page.waitForTimeout(1000);
    const hours = await page.evaluate(() => window.vaelwyn.state.render.clock.hour);
    assert.equal(hours, 0);
    await page.screenshot({ path: '/tmp/vaelwyn-midnight.png', timeout: 120000 });
    // Fly above the roofs so buildings cannot occlude the sky check.
    await page.evaluate(() => {
      const s = window.vaelwyn.state;
      s.testFlight = true; s.player.position.y = s.world.height(s.player.position.x, s.player.position.z) + 120;
    });
    // Aim at each body using the same direction as the sky clock.
    for (const [hour, sign, name] of [[9, 1, 'sun'], [21, -1, 'moon']]) {
      await page.evaluate(({ hour, sign }) => {
        const s = window.vaelwyn.state, clock = s.render.clock;
        clock.setHour(hour);
        const d = clock.sample();
        s.yaw = Math.atan2(-sign * d.x, -sign * d.z) * 180 / Math.PI;
        s.pitch = Math.asin(sign * d.y) * 180 / Math.PI;
        window.vaelwynTestBench.close();
      }, { hour, sign });
      await page.waitForTimeout(1000);
      const projected = await page.evaluate((name) => {
        const s = window.vaelwyn.state, body = s.render.root.findByName(name === 'sun' ? 'Sun disc' : 'Moon disc');
        const p = s.camera.camera.worldToScreen(body.getPosition());
        return { enabled: body.enabled, x: p.x, y: p.y, z: p.z };
      }, name);
      assert.ok(projected.enabled && projected.z > 0 && Math.abs(projected.x - 640) < 25 &&
        Math.abs(projected.y - 400) < 25, name + ' should be centred in the sky');
      await page.screenshot({ path: '/tmp/vaelwyn-' + name + '.png', timeout: 120000 });
    }
    const forest = await page.evaluate(() => {
      window.vaelwyn.state.testFlight = false;
      const w = window.vaelwyn.state.world;
      for (let z = 200; z < 2500; z += 100) for (let x = 200; x < 2500; x += 100) {
        if (!['woodland', 'pinewood', 'elderwood'].includes(w.biomeAt(x, z).id)) continue;
        const chunk = w.chunkData(Math.floor(x / 64), Math.floor(z / 64));
        const count = chunk.objects.filter(o => o.kind === 'tree').length;
        if (count < 85) continue;
        window.vaelwyn.streamTo(x, z);
        window.vaelwyn.state.render.clock.setHour(12);
        window.vaelwyn.state.yaw = 0; window.vaelwyn.state.pitch = 0;
        return count;
      }
      return 0;
    });
    assert.ok(forest >= 85, 'dense forest chunk');
    await page.waitForTimeout(1000);
    await page.screenshot({ path: '/tmp/vaelwyn-dense-forest.png', timeout: 120000 });
    assert.deepEqual(errors, []);
    console.log('PASS spawn, market, clock controls, browser errors');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
