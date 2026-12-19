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
    await page.evaluate(() => {
      const s = window.vaelwyn.state;
      s.items = ['food', 'sword_A', 'food', 'axe_B']; s.itemSlot = 0;
    });
    await page.keyboard.press('Digit1');
    const read = () => page.evaluate(() => ({
      items: [...window.vaelwyn.state.items], slot: window.vaelwyn.state.itemSlot,
      weapon: window.vaelwyn.state.look.weapon,
      labels: [...document.querySelectorAll('#hotbar .slot .nm')].map(e => e.textContent),
      keys: [...document.querySelectorAll('#hotbar .slot .key')].map(e => e.textContent)
    }));
    let state = await read();
    assert.deepEqual(state.items, ['fists', 'sword_A', 'axe_B', 'food', 'food']);
    assert.deepEqual(state.keys, ['1','2','3','4','5']);
    assert.equal(state.labels.length, 5);
    await page.keyboard.press('Digit2');
    state = await read(); assert.equal(state.weapon, 'sword_A'); assert.equal(state.slot, 1);
    await page.keyboard.press('Digit1');
    state = await read(); assert.equal(state.weapon, ''); assert.equal(state.slot, 0);
    await page.keyboard.press('Digit9');
    assert.equal((await read()).slot, 0);
    await page.keyboard.press('KeyQ');
    assert.deepEqual((await read()).items, ['fists','sword_A','axe_B','food','food']);
    assert.deepEqual(errors, []);
    if (process.env.SHOT) await page.screenshot({path: process.env.SHOT});
    console.log('PASS: ordered visible slots, selection, fists and protected slot');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
