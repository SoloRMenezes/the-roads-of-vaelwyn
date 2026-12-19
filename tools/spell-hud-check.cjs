const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');

(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8811/');
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 120000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.waitForFunction(() => window.vaelwyn.state.previewReady, {}, { timeout: 60000 });
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    const hud = page.locator('#spellBindsHud');
    assert.equal(await hud.locator('.bindHudRow').count(), 5);
    assert.equal(await hud.locator('[aria-current="page"]').textContent(), '1');
    assert.equal(await hud.locator('kbd').first().textContent(), 'Z');
    if (process.env.SHOT_DESKTOP) { await page.waitForTimeout(2500); await page.screenshot({ path: process.env.SHOT_DESKTOP }); }
    const first = await hud.innerText();
    for (const n of ['2', '3', '4', '1']) {
      await page.keyboard.press('Tab');
      assert.equal(await hud.locator('[aria-current="page"]').textContent(), n);
    }
    assert.equal(await hud.innerText(), first);
    await page.keyboard.press('Tab');
    await page.keyboard.press('h');
    await page.locator('#bindContent select[data-slot="5"]').selectOption('fireball');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => /Fireball/i.test(document.querySelector('#spellBindsHud .bindHudRow').textContent));
    assert.match(await hud.locator('.bindHudRow').first().innerText(), /Fireball/i);
    await page.keyboard.press('Escape');
    await page.click('#pauseOptions');
    await page.click('#optMenu-controls');
    await page.click('[data-keybind="KeyZ"]');
    await page.keyboard.press('j');
    await page.click('#optionsBack');
    await page.click('#optionsBack');
    await page.click('#pauseResume');
    await page.waitForFunction(() => document.querySelector('#spellBindsHud kbd').textContent === 'J');
    assert.equal(await hud.locator('kbd').first().textContent(), 'J');
    await page.setViewportSize({ width: 390, height: 844 });
    const box = await hud.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844);
    await page.waitForTimeout(1800);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.deepEqual(errors, []);
    console.log('PASS: spell pages, assignment, remapping and narrow HUD');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
