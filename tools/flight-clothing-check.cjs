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
          if (part.startsWith('@')) {
            checks.push({ piece: slot.id + '/' + piece.id, ok: shown.some(n => n.startsWith('wear-' + piece.id + '-')) });
            continue;
          }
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
    if (process.env.WEARSHOT) {
      await page.evaluate(async () => {
        const V = window.vaelwyn;
        V.state.look.clothes = { ...window.VaelwynProgression.defaultClothes(), top: 'mage_robe', trousers: 'mage_skirt', hood: 'mage_hood', cloak: 'royal_mantle', armour: 'none' };
        V.state.look.accessories = { neck: 'rune_torque', belt: 'studded_belt', bag: 'scholar_satchel', trinket: 'star_locket' };
        await V.dressPlayer();
      });
      await page.keyboard.press('KeyV');
      await page.waitForTimeout(1200);
      await page.screenshot({ path: process.env.WEARSHOT, timeout: 120000 });
      const front = await page.evaluate(() => {
        const s = window.vaelwyn.state, p = s.player.position, a = s.yaw * Math.PI / 180;
        s.camera.setPosition(p.x - Math.sin(a)*2.5, p.y+1.35, p.z - Math.cos(a)*2.5);
        s.camera.lookAt(p.x, p.y+1.05, p.z);
        s.app.render();
        return s.app.graphicsDevice.canvas.toDataURL('image/png').split(',')[1];
      });
      require('node:fs').writeFileSync(process.env.WEARSHOT.replace('.png','-front.png'), Buffer.from(front,'base64'));
    }
    if (process.env.WEARSETS) {
      await page.keyboard.press('KeyV');
      for (const [name, clothes, accessories] of [
        ['plate', { armour: 'plate_cuirass', hood: 'iron_helm', gloves: 'plate_gauntlets', trousers: 'plate_greaves', boots: 'plate_sabatons' }, { neck: 'copper_amulet', bag: 'traveller_satchel' }],
        ['mail', { armour: 'chain_hauberk', hood: 'horned_helm', gloves: 'leather_gloves', cloak: 'fur_cloak' }, { belt: 'leather_belt', trinket: 'feather_charm' }],
        ['rune', { armour: 'rune_plate', hood: 'mage_hood', cloak: 'shadow_mantle' }, { neck: 'rune_torque', bag: 'herb_pouch', trinket: 'star_locket' }]
      ]) {
        await page.evaluate(async ({ clothes, accessories }) => {
          const V = window.vaelwyn, P = window.VaelwynProgression;
          V.state.look.clothes = { ...P.defaultClothes(), ...clothes };
          V.state.look.accessories = { ...P.defaultAccessories(), ...accessories };
          await V.dressPlayer();
        }, { clothes, accessories });
        const front = await page.evaluate(() => {
          const s = window.vaelwyn.state, p = s.player.position, a = s.yaw * Math.PI / 180;
          s.camera.setPosition(p.x - Math.sin(a)*2.5, p.y+1.35, p.z - Math.cos(a)*2.5);
          s.camera.lookAt(p.x, p.y+1.05, p.z); s.app.render();
          return s.app.graphicsDevice.canvas.toDataURL('image/png').split(',')[1];
        });
        require('node:fs').writeFileSync('/tmp/vaelwyn-' + name + '.png', Buffer.from(front,'base64'));
      }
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
    console.log('PASS flight pose responds and resets', pose);
    await page.evaluate(() => {
      const V = window.vaelwyn;
      V.state.exp.coins = 20;
      V.state.wardrobeReturn = 'options';
      V.openWardrobe();
    });
    await page.locator('#secAcc > summary').click();
    await page.locator('#accPick details summary').click();
    await page.locator('#accPick button').filter({ hasText: 'Unlock Mage' }).click();
    const purchase = await page.evaluate(() => {
      const V = window.vaelwyn, save = JSON.parse(localStorage.getItem('vaelwyn.save.v1'));
      return { coins: V.state.exp.coins, unlocked: V.state.look.unlocked.includes('mage'),
        saved: save.look.unlocked.includes('mage'), ready: window.VaelwynProgression.pieceUnlocked(V.state.look, 'top', 'mage_robe') };
    });
    assert.deepEqual(purchase, { coins: 0, unlocked: true, saved: true, ready: true });
    assert.deepEqual(errors, []);
    console.log('PASS wardrobe set purchase and persistence');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
