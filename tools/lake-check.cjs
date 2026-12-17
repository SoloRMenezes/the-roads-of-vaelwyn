const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');

(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto((process.env.BASE || 'http://127.0.0.1:8922/').replace(/\?.*$/, '') + '?test=1');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 240000 });
    await page.evaluate(() => window.vaelwynTestBench.tab('travel'));
    await page.getByText('Merehold · lake town', { exact: true }).click();
    assert.ok(await page.evaluate(() => {
      const s = window.vaelwyn.state, l = s.world.geo.lake;
      return Math.abs(s.player.position.x - l.x) < 1 && Math.abs(s.player.position.z - l.z - 215) < 1;
    }), 'test menu teleports to the town');
    const result = await page.evaluate(() => {
      const v = window.vaelwyn, w = v.state.world, lake = w.geo.lake;
      v.streamTo(lake.x, lake.z + 585);
      v.state.yaw = 0;
      v.state.pitch = -8;
      return { name: w.regionAt(lake.x, lake.z).name, water: w.surface(lake.x + 400, lake.z),
        bridge: w.surface(lake.x, lake.z + 417), chunks: v.chunks().rendered };
    });
    assert.equal(result.name, 'Merehold');
    assert.equal(result.water, 'water');
    assert.equal(result.bridge, 'stone');
    assert.ok(result.chunks > 0);
    await page.waitForTimeout(1500);
    const deck = await page.evaluate(() => {
      const v = window.vaelwyn, w = v.state.world, lake = w.geo.lake;
      v.streamTo(lake.x, lake.z + 320);
      v.state.player.position.y = lake.floor + 0.32;
      v.state.yaw = 0; v.state.pitch = 0;
      return w.bridgesForChunk(Math.floor(lake.x / 64), Math.floor((lake.z + 417) / 64))
        .some(b => b.bridge === 'merehold-causeway');
    });
    assert.ok(deck, 'causeway is streamed');
    await page.waitForTimeout(2000);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, timeout: 120000 });
    assert.deepEqual(errors, []);
    console.log('PASS: lake town browser check', JSON.stringify(result));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
