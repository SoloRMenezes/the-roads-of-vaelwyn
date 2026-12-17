const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto((process.env.BASE || 'http://127.0.0.1:8931/') + '?test=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady && window.vaelwyn.state.model, {}, { timeout: 240000 });
    for (const gender of ['male', 'female']) {
      const result = await page.evaluate(async gender => {
        const V = window.vaelwyn, P = window.VaelwynProgression;
        V.state.look.gender = gender;
        await V.dressPlayer();
        const checks = [];
        const groups = [[P.CLOTH_SLOTS, P.CLOTH_PIECES, 'clothes'], [P.ACCESSORY_SLOTS, P.ACCESSORY_PIECES, 'accessories']];
        for (const [slots, pieces, group] of groups) for (const slot of slots) for (const piece of pieces[slot.id]) {
          const part = P.visualPart(slot.id, piece.id);
          if (!part) continue;
          const look = P.defaultLook();
          look[group][slot.id] = piece.id;
          const shown = V.testClothes(look);
          const suffix = { peasantBody: '_Peasant_Body', rangerBody: '_Ranger_Body', peasantLegs: '_Peasant_Legs',
            rangerLegs: '_Ranger_Legs', peasantFeet: '_Peasant_Feet', rangerFeet: '_Ranger_Feet_Boots',
            bracer: '_Ranger_Arms_Bracer', pauldron: '_Ranger_Acc_Pauldrons?', hood: '_Ranger_Head_Hood', belt: '_Ranger_Body_Belts',
            baseFeet: 'skin_feet' }[part];
          checks.push({ piece: slot.id + '/' + piece.id, ok: shown.some(n => new RegExp(suffix + '$').test(n)) });
        }
        V.testClothes(V.state.look);
        return checks;
      }, gender);
      assert.ok(result.length >= 10);
      assert.deepEqual(result.filter(c => !c.ok), []);
      console.log('PASS', gender, result.length, 'fitted mesh selections');
    }
    await page.evaluate(() => window.vaelwyn.setTestFlight(true));
    await page.keyboard.down('Space');
    await page.waitForFunction(() => {
      const s = window.vaelwyn.state, p = s.player.position;
      return p.y - s.world.height(p.x, p.z) > 4;
    }, {}, { timeout: 30000 });
    await page.keyboard.up('Space');
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => window.vaelwyn.state.model.__flightPose?.pitch > 3, {}, { timeout: 30000 });
    if (process.env.SHOT) {
      await page.keyboard.press('KeyV');
      await page.waitForTimeout(1000);
      await page.screenshot({ path: process.env.SHOT, timeout: 120000 });
    }
    const pose = await page.evaluate(() => ({ ...window.vaelwyn.state.model.__flightPose }));
    assert.ok(pose.weight > 0 && pose.pitch > 3);
    await page.keyboard.up('KeyW');
    await page.evaluate(() => window.vaelwyn.setTestFlight(false));
    await page.waitForFunction(() => window.vaelwyn.state.model.__flightPose.weight < 0.02, {}, { timeout: 30000 });
    assert.deepEqual(errors, []);
    console.log('PASS flight pose responds and resets', pose);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
