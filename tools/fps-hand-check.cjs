// Browser check for first-person hand placement. Usage: BASE=http://127.0.0.1:8933/ node tools/fps-hand-check.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');

(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(process.env.BASE || 'http://127.0.0.1:8811/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 90000 });
    await page.click('#btnSingle');
    await page.waitForTimeout(5000);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady && window.vaelwyn.state.model, {}, { timeout: 90000 });
    for (let i = 0; i < 4; i++) {
      if (await page.evaluate(() => window.vaelwyn.state.mode === 'fps')) break;
      await page.keyboard.press('KeyV');
      await page.waitForTimeout(300);
    }
    const result = await page.evaluate(async () => {
      const s = window.vaelwyn.state;
      window.vaelwyn.cast('fireball');
      const samples = [];
      for (let i = 0; i < 28; i++) {
        await new Promise(requestAnimationFrame);
        const hand = s.model.findByName('hand_l');
        if (!hand) continue;
        const p = s.camera.camera.worldToScreen(hand.getPosition());
        if (p.x > 0 && p.x < 1280 && p.y > 0 && p.y < 800) samples.push(p.x);
      }
      return { mode: s.mode, samples };
    });
    assert.equal(result.mode, 'fps');
    assert.ok(result.samples.some(x => x < 1280 * 0.44), 'raised hand should sit left of the crosshair');
    await page.keyboard.press('KeyV');
    await page.waitForTimeout(300);
    assert.notEqual(await page.evaluate(() => window.vaelwyn.state.mode), 'fps');
    console.log('PASS: first-person hand sits outside centre and view toggles back');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
