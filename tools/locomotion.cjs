/*
 * Player locomotion clips in both camera views: default travel must play
 * Walk_Loop at a stride-matched rate, Shift must keep Sprint_Loop, releasing
 * returns to Walk_Loop and stopping settles on an idle clip. Samples the live
 * anim state machine of the player's body rig (which drives the same model in
 * first and third person).
 * Usage: node tools/locomotion.cjs [port]   (exit code 1 on failure)
 */
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const port = process.argv[2] || 8811;
const base = 'http://127.0.0.1:' + port;

(async () => {
  const browser = await launch(chromium);
  const errs = [];
  let fails = 0;
  const check = (name, cond, extra) => {
    if (!cond) fails++;
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  };
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('pageerror', (e) => errs.push('PAGE ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 200)); });

    await page.goto(base + '/index.html', { waitUntil: 'load' });
    await page.evaluate(() => { try { localStorage.removeItem('vaelwyn.save.v1'); } catch (e) {} });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 120000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling, {}, { timeout: 30000 });
    await page.waitForFunction(() => !document.getElementById('wardrobeDone').disabled, {}, { timeout: 30000 });
    await page.fill('#charName', 'Elowen');
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
    await page.waitForTimeout(1400);
    const bank = await page.evaluate(() => window.vaelwyn.anim());
    check('animation bank loaded', bank.ready && !bank.failed, bank);
    if (!bank.ready) throw Error('anim bank not ready');

    const sample = () => page.evaluate(() => {
      const s = window.vaelwyn.state;
      const p = s.player;
      const st = s.model && s.model.__anim;
      return {
        cur: st ? st.cur : null, prev: st ? st.prev : null, rate: st ? +st.rate.toFixed(3) : null,
        one: st ? st.one : null,
        speed: +Math.hypot(p.velocity.x, p.velocity.z).toFixed(2),
        mode: s.mode, grounded: p.grounded, sprint: !!s.locoSprint
      };
    });
    const watch = async (ms) => {
      const out = [];
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        out.push(await sample());
        await page.waitForTimeout(90);
      }
      return out;
    };

    // settle on the ground at spawn
    const idle = await watch(500);
    check('idle at rest', idle.every((s) => /^Idle/.test(s.cur || '')), idle.map((s) => s.cur));

    for (const view of ['fps', 'tps']) {
      if (await page.evaluate(() => window.vaelwyn.state.mode) !== view) {
        await page.keyboard.press('KeyV');
        await page.waitForFunction((v) => window.vaelwyn.state.mode === v, view, { timeout: 5000 });
        await page.waitForTimeout(400);
      }
      // default travel: walk cycle, never Jog, playback matched to stride speed
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(450);
      const walk = await watch(600);
      const walking = walk.filter((s) => s.speed > 4.5);
      check(view + ': default travel uses Walk_Loop', walk.every((s) => s.cur === 'Walk_Loop'), walk.slice(0, 4).map((s) => [s.cur, s.speed, s.rate]));
      check(view + ': default travel never picks Jog', walk.every((s) => s.cur !== 'Jog_Fwd_Loop'));
      check(view + ': walk rate follows speed / 1.6', walking.length > 0 && walking.every((s) => Math.abs(s.rate - s.speed / 1.6) < 0.08), walking.slice(0, 3).map((s) => [s.speed, s.rate]));

      // Shift sprint: existing sprint clip
      await page.keyboard.down('ShiftLeft');
      await page.waitForTimeout(500);
      const run = await watch(500);
      const sprinting = run.filter((s) => s.speed > 7.6);
      check(view + ': Shift sprint uses Sprint_Loop', run.every((s) => s.cur === 'Sprint_Loop'), run.slice(0, 4).map((s) => [s.cur, s.speed, s.rate]));
      check(view + ': sprint rate follows speed / 7.6', sprinting.length > 0 && sprinting.every((s) => Math.abs(s.rate - s.speed / 7.6) < 0.06), sprinting.slice(0, 3).map((s) => [s.speed, s.rate]));

      // release Shift: back to the walk cycle while still moving
      await page.keyboard.up('ShiftLeft');
      await page.waitForTimeout(450);
      const back = await sample();
      check(view + ': releasing Shift returns to Walk_Loop', back.cur === 'Walk_Loop' && back.speed > 4.5, back);

      // stop: settle to an idle clip
      await page.keyboard.up('KeyW');
      await page.waitForTimeout(700);
      const stop = await watch(300);
      check(view + ': stopping settles on idle', stop.every((s) => /^Idle/.test(s.cur || '')), stop.map((s) => s.cur));
    }
    check('no page errors', errs.length === 0, errs.slice(0, 6));
  } catch (e) {
    fails++;
    console.log('FAIL exception :: ' + e.message);
  }
  await browser.close();
  console.log(fails ? 'FAIL (' + fails + ')' : 'ok');
  process.exit(fails ? 1 : 0);
})();
