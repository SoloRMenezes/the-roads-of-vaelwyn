const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8811/?test=1');
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, {timeout:120000});
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, {timeout:240000});
    const city = await page.evaluate(() => {
      const api = window.vaelwyn, s = api.state;
      const marker = api.mapInfo().siteList.find(m => m.waypoint && s.world.siteAt(m.x, m.z, 1)?.kind === 'city');
      if (!marker) return null;
      const site = s.world.siteAt(marker.x, marker.z, 1);
      const stream = api.streamTo(site.x, site.z + site.radius * 0.4);
      s.yaw = 180; s.pitch = -12;
      return { name: site.name, x: site.x, z: site.z, radius: site.radius, stream };
    });
    assert.ok(city, 'city waypoint found');
    console.log('City:', JSON.stringify(city));
    await page.waitForTimeout(1800);
    if (process.env.SHOT) await page.screenshot({path:process.env.SHOT});
    if (process.env.CASTLE_SHOT) {
      await page.evaluate(({x,z}) => {
        window.vaelwyn.streamTo(x, z + 34);
        window.vaelwyn.state.yaw = 180;
        window.vaelwyn.state.pitch = 4;
      }, city);
      await page.waitForTimeout(1800);
      await page.screenshot({path:process.env.CASTLE_SHOT});
    }
    await page.keyboard.press('i');
    await page.waitForTimeout(700);
    const before = await page.evaluate(() => ({ mode:window.vaelwyn.state.mode, mask:window.vaelwyn.state.model.__fpsMask }));
    await page.evaluate(() => window.vaelwyn.setTestFlight(true));
    await page.waitForTimeout(700);
    const flight = await page.evaluate(() => ({ mode:window.vaelwyn.state.mode, mask:window.vaelwyn.state.model.__fpsMask }));
    assert.equal(flight.mode, 'fps');
    assert.equal(flight.mask, 4);
    if (process.env.FLIGHT_SHOT) await page.screenshot({path:process.env.FLIGHT_SHOT});
    assert.deepEqual(errors, []);
    console.log('PASS: city stream and first-person flight', JSON.stringify({before,flight}));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
