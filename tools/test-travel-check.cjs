const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto((process.env.BASE || 'http://127.0.0.1:8811/') + '?test=1');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady && window.vaelwynTestBench, {}, { timeout: 240000 });
    await page.evaluate(() => window.vaelwynTestBench.tab('travel'));
    await page.getByText('Load destinations', { exact: true }).click();
    const destinations = await page.evaluate(() => window.vaelwyn.continentDestinations());
    assert.equal(destinations.length, 5);
    for (const p of destinations) assert.ok(await page.locator('.tbBody[data-tab="travel"] option').filter({ hasText: p.name }).count());
    const target = destinations.find(p => !p.demon && p.name !== 'Vaelwyn');
    await page.locator('.tbBody[data-tab="travel"] select').selectOption(JSON.stringify([target.x, target.z]));
    await page.getByText('Teleport', { exact: true }).click();
    const arrived = await page.evaluate(() => {
      const s = window.vaelwyn.state, p = s.player.position;
      return s.world.geo.continentAt(p.x, p.z).name;
    });
    assert.equal(arrived, target.name);
    await page.evaluate(() => window.vaelwynTestBench.tab('travel'));
    await page.getByText('Infinite fast flight', { exact: true }).click();
    assert.equal(await page.evaluate(() => window.vaelwyn.state.testFlight), true);
    await page.evaluate(() => {
      window.vaelwynTestBench.close();
      const s = window.vaelwyn.state;
      s.caster.mana = 0;
      s.keys.add('KeyW'); s.keys.add('Space');
      window.__flightStart = { ...s.player.position };
    });
    await page.waitForTimeout(2000);
    const flight = await page.evaluate(() => {
      const s = window.vaelwyn.state, p = s.player.position, a = window.__flightStart;
      s.keys.clear();
      return { active: s.testFlight, spell: !!s.flight, distance: Math.hypot(p.x - a.x, p.z - a.z), rise: p.y - a.y };
    });
    assert.ok(flight.active && !flight.spell && flight.distance > 20 && flight.rise > 5, JSON.stringify(flight));
    await page.evaluate(() => window.vaelwynTestBench.tab('travel'));
    await page.getByText('Disable infinite fast flight', { exact: true }).click();
    assert.equal(await page.evaluate(() => window.vaelwyn.state.testFlight), false);
    assert.deepEqual(errors, []);
    console.log('PASS: continent menu and infinite flight toggle', JSON.stringify(flight));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
