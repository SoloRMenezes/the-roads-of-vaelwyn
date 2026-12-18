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
    await page.evaluate(() => window.vaelwyn.summonTestEntity('animal:dog:hp_dog'));
    await page.waitForFunction(() => window.vaelwyn.state.animals.some(a => a.model === 'hp_dog' && a.ready), {}, { timeout: 120000 });
    const samples = await page.evaluate(async () => {
      const s = window.vaelwyn.state;
      const dog = s.animals.find(a => a.model === 'hp_dog' && a.ready);
      // Put the dog on the ground within follow range, facing the player.
      const p = s.player.position;
      dog.x = p.x + 7; dog.z = p.z; dog.y = s.world.height(dog.x, dog.z);
      dog.yaw = -90; dog.yard = null;
      const out = [];
      for (let i = 0; i < 12; i++) {
        await new Promise(resolve => setTimeout(resolve, 120));
        const head = dog.modelRoot.findByName('head').getPosition();
        const tail = dog.modelRoot.findByName('tail.1').getPosition();
        const leg = dog.modelRoot.findByName('thigh.fl').getLocalRotation();
        out.push({ x: dog.x, z: dog.z, clip: dog.st.cur,
          forwardX: head.x - tail.x, forwardZ: head.z - tail.z,
          leg: [leg.x, leg.y, leg.z, leg.w] });
      }
      return out;
    });
    const moving = samples.filter(s => s.clip === 'trot' || s.clip === 'walk');
    assert.ok(moving.length >= 3, 'expected a walking or trotting dog: ' + JSON.stringify(samples));
    assert.ok(samples.at(-1).x < samples[0].x, 'dog should move toward the player');
    assert.ok(moving.every(s => s.forwardX < 0), 'dog should face travel direction: ' + JSON.stringify(moving));
    assert.ok(moving.some(s => s.leg.some((v, i) => Math.abs(v - moving[0].leg[i]) > 0.02)), 'leg rotation should change');
    assert.deepEqual(errors, []);
    console.log('PASS: dog faces movement and animates its legs');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
