/*
 * Browser integration check for the summoned horse and carriage mounts.
 * Usage: node tools/mount-check.cjs [port]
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
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling, {}, { timeout: 30000 });
    await page.waitForFunction(() => !document.getElementById('wardrobeDone').disabled, {}, { timeout: 30000 });
    await page.fill('#charName', 'Elowen');
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
    await page.waitForTimeout(1400);
    check('animation assets loaded', (await page.evaluate(() => window.vaelwyn.anim())).ready);

    const mount = (type) => page.evaluate((t) => window.vaelwyn.mount(t), type);
    const read = () => page.evaluate(() => {
      const s = window.vaelwyn.state, m = s.mount, p = s.player;
      return {
        type: m && m.type, ready: !!(m && m.ready), horse: !!(m && m.horse), cart: !!(m && m.cartRoot),
        rootY: m && +m.root.getPosition().y.toFixed(2), ground: +s.world.height(p.position.x, p.position.z).toFixed(2),
        radius: +p.radius.toFixed(2), eye: +p.eye.toFixed(2), speed: +p.speed.toFixed(2), sprintSpeed: +p.sprintSpeed.toFixed(2), baseSpeed: +s.mods.moveSpeed.toFixed(2),
        jump: !!(m && window.VaelwynMounts.get(m.type).jump), gait: m && m.st && m.st.base, velocity: +Math.hypot(p.velocity.x, p.velocity.z).toFixed(2)
      };
    });

    check('mount shortcut G summons a horse', await page.keyboard.press('KeyG').then(() => true));
    await page.waitForFunction(() => window.vaelwyn.state.mount && window.vaelwyn.state.mount.ready && window.vaelwyn.state.player.speed > window.vaelwyn.state.mods.moveSpeed, {}, { timeout: 30000 });
    let state = await read();
    check('horse model and animation rig loaded', state.type === 'horse' && state.ready && state.horse, state);
    check('horse stays on the terrain and uses jump rules', state.jump && Math.abs(state.rootY - state.ground) < 0.02, state);
    check('horse adjusts movement speed and collision radius', state.speed > state.baseSpeed && state.sprintSpeed > 8.2 && state.radius > 0.38, state);
    const clock0 = await page.evaluate(() => window.vaelwyn.state.mount.st.t);
    await page.waitForTimeout(250);
    const clock1 = await page.evaluate(() => window.vaelwyn.state.mount.st.t);
    check('horse animation clock advances', clock1 > clock0, { clock0, clock1 });
    await page.evaluate(() => window.vaelwyn.cast('zoltraak'));
    await page.waitForTimeout(70);
    check('casting keeps rider seated', await page.evaluate(() => {
      const s = window.vaelwyn.state;
      return !!s.mount && !!s.model && !!s.model.__anim && s.model.__anim.cur === 'Sitting_Idle_Loop' && !s.model.__anim.one && s.castT > 0;
    }));
    await page.keyboard.press('Space');
    await page.waitForTimeout(120);
    state = await read();
    check('horse can jump in the live physics controller', !await page.evaluate(() => window.vaelwyn.state.player.grounded), state);
    await page.waitForTimeout(650);

    await page.keyboard.press('Shift+KeyG');
    await page.waitForFunction(() => window.vaelwyn.state.mount && window.vaelwyn.state.mount.type === 'carriage' && window.vaelwyn.state.mount.ready && window.vaelwyn.state.player.speed < window.vaelwyn.state.mods.moveSpeed * 1.55 && window.vaelwyn.state.player.grounded, {}, { timeout: 30000 });
    state = await read();
    check('Shift+G switches to horse and carriage', state.type === 'carriage' && state.ready && state.horse && state.cart, state);
    check('carriage is slower, grounded, and cannot jump', !state.jump && state.speed < state.baseSpeed * 1.55 && Math.abs(state.rootY - state.ground) < 0.02, state);
    check('carriage radius adapts to its wider footprint', state.radius > 0.62, state);
    await page.keyboard.press('Space');
    await page.waitForTimeout(120);
    state = await read();
    check('carriage blocks jumping in live physics', await page.evaluate(() => window.vaelwyn.state.player.grounded), state);

    await page.keyboard.press('Shift+KeyG');
    await page.waitForFunction(() => window.vaelwyn.state.mount === null && Math.abs(window.vaelwyn.state.player.speed - window.vaelwyn.state.mods.moveSpeed) < 0.01, {}, { timeout: 5000 });
    state = await read();
    check('repeat shortcut dismounts and restores movement', state.type === null && state.radius === 0.38 && Math.abs(state.speed - state.baseSpeed) < 0.01, state);
    check('no page or console errors', errs.length === 0, errs.slice(0, 8));
  } catch (e) {
    fails++;
    console.log('FAIL exception :: ' + e.message);
  }
  await browser.close();
  console.log(fails ? 'FAIL (' + fails + ')' : 'ok');
  process.exit(fails ? 1 : 0);
})();