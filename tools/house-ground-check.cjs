const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8924/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 240000 });
    const id = await page.evaluate(() => {
      const v = window.vaelwyn, w = v.state.world, site = w.geo.siteInCell(5, -3);
      const o = w.siteObjects(site).find(o => o.id === 'site-5x-3-b5');
      const L = window.VaelwynPhysics.houseLayout(o), table = L.furniture.find(f => f.asset === 'table');
      const t = (o.rotation || 0) * Math.PI / 180, S = 0.98 * (o.scale || 1);
      const x = table.x * S, z = (table.z + 1.5) * S;
      v.streamTo(o.x + x * Math.cos(t) + z * Math.sin(t), o.z - x * Math.sin(t) + z * Math.cos(t));
      v.state.player.position.y = o.y + L.floorTop * S;
      v.state.yaw = o.rotation || 0; v.state.pitch = -12;
      return o.id;
    });
    await page.waitForFunction(id => [...window.vaelwyn.render().chunks.values()]
      .some(r => r.houseDetails.get(id)?.full), id, { timeout: 120000 });
    const result = await page.evaluate(id => {
      const v = window.vaelwyn, w = v.state.world;
      for (const r of v.render().chunks.values()) {
        const h = r.houseDetails.get(id);
        if (!h) continue;
        const o = h.o, L = window.VaelwynPhysics.houseLayout(o), S = 0.98 * (o.scale || 1);
        const t = (o.rotation || 0) * Math.PI / 180;
        return { full: !!h.full, furniture: L.furniture.length,
          maxGroundAboveFloor: Math.max(...L.furniture.map(f => {
            const x = f.x * S, z = f.z * S;
            return w.height(o.x + x * Math.cos(t) + z * Math.sin(t),
              o.z - x * Math.sin(t) + z * Math.cos(t)) - (o.y + L.floorTop * S);
          })) };
      }
      return null;
    }, id);
    assert.ok(result?.full && result.furniture > 0 && result.maxGroundAboveFloor < 0);
    await page.waitForTimeout(1000);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, timeout: 120000 });
    assert.deepEqual(errors, []);
    console.log('PASS: house interior', JSON.stringify(result));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
