const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');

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
    await page.waitForFunction(() => window.vaelwynReady && window.vaelwyn.state.model, {}, { timeout: 240000 });
    for (const mode of ['fps', 'tps']) {
      if (await page.evaluate(() => window.vaelwyn.state.mode) !== mode) {
        await page.keyboard.press(mode === 'tps' ? 'KeyI' : 'KeyO');
        await page.waitForTimeout(300);
      }
      const result = await page.evaluate(async () => {
        const v = window.vaelwyn, s = v.state;
        s.caster.mana = s.mods.maxMana;
        s.lastCast = null;
        const accepted = v.cast('fireball');
        const pending = !!s.pendingSpell && !s.lastCast;
        let distance = null, aimDot = null;
        for (let i = 0; i < 180 && !s.lastCast; i++) {
          await new Promise(requestAnimationFrame);
          if (s.lastCast) {
            const model = s.mode === 'fps' && s.vm && s.vm.root.enabled ? s.vm.model : s.model;
            const hand = model.findByName(model === s.model ? 'hand_r' : 'hand_l');
            const p = hand.getPosition().clone(), o = s.lastCast.origin;
            if (s.mode === 'tps') {
              const upper = model.findByName('upperarm_r');
              aimDot = p.clone().sub(upper.getPosition()).normalize().dot(s.camera.forward);
            }
            if (s.castAnim.hands >= 2 && model === s.model) {
              p.add(model.findByName('hand_l').getPosition()).mulScalar(0.5);
            }
            distance = Math.hypot(p.x - o[0], p.y - o[1], p.z - o[2]);
          }
        }
        return { mode: s.mode, accepted, pending, distance, aimDot, id: s.lastCast && s.lastCast.id };
      });
      assert.equal(result.mode, mode);
      assert.ok(result.accepted && result.pending, mode + ' must prepare before release');
      assert.equal(result.id, 'fireball');
      assert.ok(result.distance < 0.6, mode + ' release must originate near the casting hand: ' + result.distance);
      if (mode === 'tps') assert.ok(result.aimDot > 0.65, 'release arm must point toward aim: ' + result.aimDot);
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-' + mode + '.png' });
      await page.waitForFunction(() => window.vaelwyn.state.caster.cooldown <= 0);
    }
    assert.deepEqual(errors, []);
    console.log('PASS: cast preparation and hand-aligned release in FPS and TPS');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
