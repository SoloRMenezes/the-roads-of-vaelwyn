const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');

(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8811/');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 120000 });
    await page.click('#btnOptions');
    await page.click('#optMenu-video');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => vaelwyn.state.optionsPage), 'main');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => vaelwyn.state.screen), 'title');
    await page.click('#btnSingle');
    await page.waitForFunction(() => vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.waitForFunction(() => window.vaelwyn.state.previewReady, {}, { timeout: 60000 });
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 240000 });
    await page.keyboard.press('Escape');
    await page.click('#pauseOptions');
    await page.click('#optMenu-controls');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => vaelwyn.state.optionsPage), 'main');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => vaelwyn.state.screen), 'pause');
    await page.click('#pauseResume');
    const world = await page.evaluate(() => {
      const v = vaelwyn, s = v.state;
      const house = s.world.objects.find(o => o.kind === 'building' && VaelwynPhysics.doorInfo(o));
      const d = VaelwynPhysics.doorInfo(house);
      v.streamTo(d.outside.x, d.outside.z);
      const leaf = v.render().objectEntity(house.id)?.findByName('interactive-door');
      const shell = v.render().objectEntity(house.id);
      const glass = shell?.findComponents('render').some(c => c.meshInstances.some(m => Math.abs(m.material.opacity - 0.68) < 0.01));
      window.doorProbe = { id: house.id, yaw: Math.atan2(d.out.x, d.out.z) * 180 / Math.PI };
      v.streamTo(d.sill.x + d.out.x * 2, d.sill.z + d.out.z * 2);
      return { closed: !s.openDoors.has(house.id), leaf: !!leaf, glass, rotation: leaf?.getLocalEulerAngles().y,
        lamps: s.world.objects.filter(o => o.asset === 'lamp').length };
    });
    assert.ok(world.closed && world.leaf && world.glass && Math.abs(world.rotation) < 0.1 && world.lamps > 8, JSON.stringify(world));
    if (await page.evaluate(() => vaelwyn.state.mode !== 'fps')) await page.keyboard.press('KeyV');
    await page.waitForTimeout(400);
    await page.mouse.click(640, 400);
    await page.waitForFunction(() => !!document.pointerLockElement, {}, { timeout: 10000 });
    await page.evaluate(() => { vaelwyn.state.yaw = doorProbe.yaw; vaelwyn.state.pitch = 0; });
    await page.waitForTimeout(300);
    await page.mouse.click(640, 400, { button: 'right' });
    await page.waitForFunction(() => vaelwyn.state.openDoors.has(doorProbe.id));
    await page.mouse.click(640, 400, { button: 'right' });
    await page.waitForFunction(() => !vaelwyn.state.openDoors.has(doorProbe.id));
    await page.evaluate(() => vaelwyn.streamTo(0, -70));
    await page.keyboard.press('Digit9');
    await page.waitForTimeout(1200);
    const hand = await page.evaluate(() => {
      const s = vaelwyn.state, b = s.model.findByName('hand_r');
      const p = s.camera.camera.worldToScreen(b.getPosition());
      return { mode: s.mode, x: p.x, y: p.y, w: s.app.graphicsDevice.canvas.width, h: s.app.graphicsDevice.canvas.height,
        icon: !!document.querySelector('#hotbar .slot.active svg') };
    });
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.equal(hand.mode, 'fps');
    assert.ok(hand.icon && hand.x > 0 && hand.x < hand.w && hand.y > 0 && hand.y < hand.h, JSON.stringify(hand));
    assert.deepEqual(errors, []);
    console.log('PASS: options back, closed house doors, street lamps, empty hand', world, hand);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
