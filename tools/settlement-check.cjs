const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + (process.argv[2] || 8812) + '/index.html');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 240000 });
    for (const kind of ['village', 'town', 'city']) {
      const result = await page.evaluate((kind) => {
        const w = window.vaelwyn.state.world, g = w.geo;
        for (let z = -24; z <= 24; z++) for (let x = -24; x <= 24; x++) {
          const s = g.siteInCell(x, z);
          if (!s || s.kind !== kind || s.demon || s.home) continue;
          const lanes = window.VaelwynSettlements.siteLanes(s);
          const tx = s.x + s.radius * 0.62, tz = s.z + s.radius * 0.12;
          const lane = lanes.reduce((best, l) => {
            const d = Math.hypot((l.a[0] + l.b[0]) / 2 - tx, (l.a[1] + l.b[1]) / 2 - tz);
            return !best || d < best.d ? { l, d } : best;
          }, null).l;
          const px = (lane.a[0] + lane.b[0]) / 2, pz = (lane.a[1] + lane.b[1]) / 2;
          window.vaelwyn.streamTo(px, pz);
          window.vaelwyn.state.yaw = Math.atan2(-(lane.b[0] - lane.a[0]), -(lane.b[1] - lane.a[1])) * 180 / Math.PI;
          window.vaelwyn.state.pitch = -5;
          const objects = w.siteObjects(s);
          return { name: s.name, homes: objects.filter(o => o.residential).length,
            crops: objects.filter(o => o.kind === 'crop').length,
            rendered: window.vaelwyn.chunks().rendered };
        }
        return null;
      }, kind);
      assert.ok(result && result.rendered === 25);
      await page.waitForTimeout(1000);
      await page.screenshot({ path: 'shots/settlement-' + kind + '.png', timeout: 120000 });
      console.log('PASS', kind, JSON.stringify(result));
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
