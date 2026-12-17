const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8923/');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 240000 });
    const yard = await page.evaluate(() => {
      const v = window.vaelwyn, w = v.state.world;
      for (let z = -10; z <= 10; z++) for (let x = -10; x <= 10; x++) {
        const s = w.geo.siteInCell(x, z);
        if (!s || s.kind !== 'hamlet') continue;
        const y = w.siteMarker(s).livestockYards[0];
        if (!y) continue;
        v.streamTo(y.x, y.z + 13);
        v.state.yaw = 0; v.state.pitch = -12;
        return y;
      }
      return null;
    });
    assert.ok(yard);
    await page.waitForTimeout(2000);
    const animals = await page.evaluate(id => window.vaelwyn.state.animals
      .filter(a => a.yard && a.yard.id === id).map(a => a.species), yard.id);
    for (const species of ['cow', 'sheep', 'pig', 'goat', 'rooster'])
      assert.ok(animals.filter(a => a === species).length >= 2, species + ': ' + JSON.stringify(animals));
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, timeout: 120000 });
    assert.deepEqual(errors, []);
    console.log('PASS: livestock browser check', JSON.stringify(animals));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
