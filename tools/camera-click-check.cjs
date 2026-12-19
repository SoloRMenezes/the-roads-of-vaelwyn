const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');

(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8811/');
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 120000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.waitForFunction(() => window.vaelwyn.state.previewReady, {}, { timeout: 60000 });
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    await page.waitForTimeout(1000);
    await page.mouse.click(640, 400);
    await page.waitForTimeout(300);
    console.log('locked', await page.evaluate(() => !!document.pointerLockElement));
    for (const mode of ['fps', 'tps']) {
      for (const pitch of [-75, -4, 55]) {
        await page.evaluate(({ mode, pitch }) => {
          const s = window.vaelwyn.state;
          s.mode = mode; s.camDist = 4.2; s.pitch = pitch;
          s.itemSlot = 8; s.attackCd = 0;
        }, { mode, pitch });
        await page.waitForTimeout(400);
        const before = await page.evaluate(() => window.vaelwyn.state.attackKick);
        const sample = page.evaluate(() => new Promise(resolve => {
          const s = window.vaelwyn.state, samples = [], start = performance.now();
          function frame() {
            const c = s.camera.getPosition(), p = s.player.position;
            samples.push({ clearance: c.y - s.world.height(c.x, c.z),
              distance: Math.hypot(c.x-p.x,c.y-p.y,c.z-p.z), pitch: s.pitch,
              click: s.attackKick, blocked: s.camBlockedNow });
            if (performance.now() - start < 1200) requestAnimationFrame(frame);
            else resolve(samples);
          }
          requestAnimationFrame(frame);
        }));
        await page.mouse.click(640, 400);
        const samples = await sample;
        const summary = { mode, pitch, minClearance: Math.min(...samples.map(s => s.clearance)),
          maxDistance: Math.max(...samples.map(s => s.distance)), blocked: samples.filter(s => s.blocked).length,
          kicks: [...new Set(samples.map(s => s.click))] };
        console.log(summary);
        assert.ok(summary.kicks.some(kick => kick > before), 'Click did not trigger an attack');
        assert.ok(summary.minClearance >= 0.19, JSON.stringify(summary));
        if (mode === 'tps' && pitch === 55) {
          assert.ok(summary.minClearance >= 0.8, JSON.stringify(summary));
        }
        assert.ok(summary.maxDistance < 9, JSON.stringify(summary));
      }
    }
    assert.deepEqual(errors, []);
    console.log('PASS: camera clearance during clicks in both views');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
