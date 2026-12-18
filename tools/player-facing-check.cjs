const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 750 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8933/');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 240000 });
    await page.evaluate(() => { const s = window.vaelwyn.state; s.mode = 'tps'; s.yaw = 0; });
    await page.locator('canvas').first().click({ position: { x: 400, y: 300 } });
    await page.waitForFunction(() => window.vaelwyn.state.locked, {}, { timeout: 15000 });
    for (const key of ['w', 'd', 's', 'a']) {
      await page.keyboard.down(key);
      await page.waitForTimeout(1000);
      const sample = await page.evaluate(() => {
        const s = window.vaelwyn.state, v = s.player.velocity;
        const front = s.body.getRotation().transformVector(new pc.Vec3(0, 0, 1));
        return { speed: Math.hypot(v.x, v.z), dot: (front.x*v.x + front.z*v.z) / (Math.hypot(v.x,v.z) || 1) };
      });
      await page.keyboard.up(key);
      assert.ok(sample.speed > 0.3 && sample.dot > 0.95, key + ': ' + JSON.stringify(sample));
    }
    await page.keyboard.down('f');
    await page.waitForTimeout(300);
    const guard = await page.evaluate(() => { const s = window.vaelwyn.state; return Math.cos((s.bodyYaw - s.yaw) * Math.PI / 180); });
    await page.keyboard.up('f');
    assert.ok(guard > 0.999, 'guard aligns with camera');
    assert.deepEqual(errors, []);
    console.log('PASS locked third-person movement and guard facing');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
