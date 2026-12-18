const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8933/');
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    const ids = await page.evaluate(() => Object.keys(VaelwynMagic.LEARNABLE));
    for (const id of ids) {
      const ok = await page.evaluate(id => {
        const s = window.vaelwyn.state;
        s.caster.mana = s.mods.maxMana;
        return window.vaelwyn.cast(id);
      }, id);
      assert.ok(ok, id);
      await page.waitForFunction(() => !window.vaelwyn.state.pendingSpell, {}, { timeout: 15000 });
      assert.equal(await page.evaluate(() => window.vaelwyn.state.lastCast.id), id);
      await page.waitForFunction(() => window.vaelwyn.state.caster.cooldown <= 0, {}, { timeout: 15000 });
    }
    await page.waitForTimeout(1000);
    // Seal and unseal a real doorway in the streamed world.
    const doorId = await page.evaluate(() => {
      const v = window.vaelwyn, o = v.state.world.objects.find(o => o.kind === 'building' && VaelwynPhysics.doorInfo(o));
      const d = VaelwynPhysics.doorInfo(o);
      v.teleport(d.outside.x + d.out.x * 2, d.outside.z + d.out.z * 2);
      const p = v.state.player.position;
      v.state.yaw = Math.atan2(-(d.sill.x - p.x), -(d.sill.z - p.z)) * 180 / Math.PI;
      v.state.pitch = 0;
      return o.id;
    });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const v = window.vaelwyn; v.state.caster.mana = v.state.mods.maxMana;
      if (!v.cast('doorseal')) throw Error('doorseal cast rejected');
    });
    await page.waitForFunction(() => !window.vaelwyn.state.pendingSpell);
    const sealed = await page.evaluate(id => window.vaelwyn.state.sealedDoors.has(id), doorId);
    assert.ok(sealed, 'door seal targets a real doorway');
    await page.waitForFunction(() => window.vaelwyn.state.caster.cooldown <= 0);
    await page.evaluate(() => {
      const v = window.vaelwyn; v.state.caster.mana = v.state.mods.maxMana;
      if (!v.cast('unseal')) throw Error('unseal cast rejected');
    });
    await page.waitForFunction(() => !window.vaelwyn.state.pendingSpell);
    const unsealed = await page.evaluate(id => !window.vaelwyn.state.sealedDoors.has(id), doorId);
    assert.ok(unsealed, 'door seal can be removed');
    assert.deepEqual(errors, []);
    console.log('PASS: cast ' + ids.length + ' learnable spells in browser');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
