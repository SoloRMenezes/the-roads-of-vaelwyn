/*
 * UI screenshots: main menu, options, achievements, wardrobe, HUD, paths and
 * weave — desktop and phone.
 * Usage: node tools/ui.cjs [port]
 */
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const fs = require('fs');
const port = process.argv[2] || 8811;
const base = 'http://127.0.0.1:' + port + '/index.html';
fs.mkdirSync('shots', { recursive: true });

async function boot(browser, viewport, opts) {
  const page = await browser.newPage(Object.assign({ viewport }, opts || {}));
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGE ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 200)); });
  await page.goto(base, { waitUntil: 'load' });
  await page.evaluate(() => {
    try {
      localStorage.removeItem('vaelwyn.save.v1');
      localStorage.removeItem('vaelwyn.settings.v1');
      localStorage.removeItem('vaelwyn.achievements.v1');
    } catch (e) { /* ignore */ }
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 90000 });
  if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
  return { page, errs };
}

async function openWardrobe(page) {
  await page.click('#btnSingle');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 30000 });
  await page.waitForFunction(() => window.vaelwyn.state.previewReady, {}, { timeout: 30000 }).catch(() => {});
}
async function openSec(page, id) {
  const open = await page.evaluate((id) => document.getElementById(id).open, id);
  if (!open) { await page.click('#' + id + ' > summary'); await page.waitForTimeout(200); }
}

(async () => {
  const browser = await launch(chromium);
  try {
    // ---------- desktop ----------
    const { page, errs } = await boot(browser, { width: 1440, height: 900 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/ui-title.png' });
    const fit = await page.evaluate(() => {
      const menu = document.getElementById('menu');
      const single = document.getElementById('btnSingle').getBoundingClientRect();
      const foot = document.querySelector('.titleFoot').getBoundingClientRect();
      return {
        screen: window.vaelwyn.state.screen,
        overflowY: menu.scrollHeight - menu.clientHeight,
        overflowX: document.documentElement.scrollWidth - innerWidth,
        fits: menu.scrollHeight <= menu.clientHeight + 2 && single.top >= 0 && foot.bottom <= innerHeight + 2,
        multiDisabled: document.getElementById('btnMulti').disabled,
        buttons: [...document.querySelectorAll('.menuList .mc-btn')].map((b) => b.querySelector('span').textContent)
      };
    });
    console.log('title fit:', JSON.stringify(fit));
    if (!fit.fits || fit.screen !== 'title' || !fit.multiDisabled) throw Error('title screen layout/menu state wrong');

    // options + achievements from the title menu
    await page.click('#btnOptions');
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'shots/ui-options.png' });
    await page.click('#optionsBack');
    await page.waitForTimeout(250);
    await page.click('#btnAchievements');
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'shots/ui-achievements.png' });
    await page.click('#achBack');
    await page.waitForTimeout(250);

    // wardrobe (first Singleplayer): fate roll, look edits, 3D preview
    await openWardrobe(page);
    await page.fill('#charName', 'Aeris');
    await page.click('#genderPick button[data-gender="female"]');
    await openSec(page, 'secClothes');
    await page.click('#clothesPick [data-cloth-slot="top"][data-cloth="ranger_jerkin"]');
    await page.locator('#secWeapons summary').click();
    await page.click('#weaponCat button[data-cat="bows"]');
    await page.waitForTimeout(900);
    const wardrobe = await page.evaluate(() => {
      const sw = document.querySelector('#screen-wardrobe .subWrap');
      const done = document.getElementById('wardrobeDone').getBoundingClientRect();
      return {
        race: window.vaelwyn.state.look.race,
        card: document.getElementById('raceCard').dataset.race,
        preview: window.vaelwyn.state.previewReady,
        overflowX: document.documentElement.scrollWidth - innerWidth,
        doneVisible: done.bottom <= innerHeight && done.top >= 0,
        doneDisabled: document.getElementById('wardrobeDone').disabled,
        callingPickHere: !!document.querySelector('#callingBox [data-call]'),
        scrollable: sw.scrollHeight > sw.clientHeight
      };
    });
    console.log('wardrobe:', JSON.stringify(wardrobe));
    if (wardrobe.race !== wardrobe.card || !wardrobe.preview || wardrobe.doneDisabled || wardrobe.overflowX > 0) throw Error('wardrobe state wrong');
    await page.screenshot({ path: 'shots/ui-wardrobe.png' });

    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
    await page.waitForTimeout(1800);
    await page.screenshot({ path: 'shots/ui-hud.png' });

    await page.keyboard.press('KeyP');
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'shots/ui-paths.png' });
    const calls = await page.evaluate(() => document.querySelectorAll('#callingBox .callCard').length);
    if (!calls) { await page.keyboard.press('Escape'); throw Error('no calling cards shown in Paths'); }
    await page.click('#callingBox .callCard');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/ui-paths-called.png' });
    await page.keyboard.press('Escape');

    await page.keyboard.press('KeyR');
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const bs = [...document.querySelectorAll('#spellList button')];
      const a = bs.find(b => b.textContent.startsWith('Fireball'));
      const c = bs.find(b => b.textContent.startsWith('Wind Gust'));
      a.click(); c.click();
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/ui-weave.png' });
    await page.keyboard.press('Escape');

    await page.keyboard.press('KeyH');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/ui-help.png' });
    await page.keyboard.press('Escape');
    if (errs.length) console.log('desktop errors:', errs.slice(0, 5));

    // ---------- phone ----------
    const m = await boot(browser, { width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await m.page.waitForTimeout(300);
    await m.page.screenshot({ path: 'shots/ui-title-mobile.png' });
    const mobileTitle = await m.page.evaluate(() => {
      const menu = document.getElementById('menu');
      const foot = document.querySelector('.titleFoot').getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth - innerWidth,
        menuScroll: menu.scrollHeight, inner: innerHeight,
        fits: menu.scrollHeight <= menu.clientHeight + 2 && foot.bottom <= innerHeight + 2
      };
    });
    console.log('mobile title:', JSON.stringify(mobileTitle));
    if (mobileTitle.overflowX > 0) throw Error('mobile title overflows horizontally');

    await m.page.click('#btnSingle');
    await m.page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 30000 });
    await m.page.waitForFunction(() => window.vaelwyn.state.previewReady, {}, { timeout: 30000 }).catch(() => {});
    await m.page.waitForTimeout(500);
    await m.page.screenshot({ path: 'shots/ui-wardrobe-mobile.png' });
    const mobileWardrobe = await m.page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - innerWidth,
      menuOverflowX: document.getElementById('menu').scrollWidth - document.getElementById('menu').clientWidth,
      race: window.vaelwyn.state.look.race,
      preview: window.vaelwyn.state.previewReady
    }));
    console.log('mobile wardrobe:', JSON.stringify(mobileWardrobe));
    if (mobileWardrobe.overflowX > 0 || mobileWardrobe.menuOverflowX > 0) throw Error('mobile wardrobe overflows horizontally');
    // open the clothes section and scroll to it so the phone shot shows pieces + stat bars
    await m.page.evaluate(() => { const d = document.getElementById('secClothes'); if (!d.open) d.querySelector('summary').click(); });
    await m.page.waitForTimeout(250);
    await m.page.evaluate(() => { const sc = document.getElementById('screen-wardrobe'); const sec = document.getElementById('secClothes'); const top = sec.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 90; sc.scrollTo(0, Math.max(0, top)); });
    await m.page.waitForTimeout(250);
    await m.page.screenshot({ path: 'shots/ui-wardrobe-mobile-bottom.png' });

    await m.page.evaluate(() => { const sc = document.getElementById('screen-wardrobe'); if (sc) sc.scrollTo(0, 0); });
    await m.page.click('#wardrobeDone');
    await m.page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    await m.page.waitForTimeout(1800);
    await m.page.screenshot({ path: 'shots/ui-hud-mobile.png' });
    const mobileHud = await m.page.evaluate(() => {
      const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
      const slots = [...document.querySelectorAll('#hotbar .slot')].map((s) => s.getBoundingClientRect());
      const rows = new Set(slots.map((r) => Math.round(r.top))).size;
      const toasts = [...document.querySelectorAll('#toasts .toast')].map((t) => t.getBoundingClientRect());
      const toastOverlap = toasts.some((t) => {
        const a = document.getElementById('vitals').getBoundingClientRect();
        const b = document.getElementById('mapBox').getBoundingClientRect();
        return (t.left < a.right && t.right > a.left && t.top < a.bottom && t.bottom > a.top) ||
               (t.left < b.right && t.right > b.left && t.top < b.bottom && t.bottom > b.top);
      });
      return { overflowX: document.documentElement.scrollWidth - innerWidth, vitals: box('vitals'), map: box('mapBox'), centre: box('bottomCentre'), badge: box('charBadge'), hotbar: box('hotbar'), slots: slots.length, rows, toasts: toasts.length, toastOverlap, toastTop: toasts.length ? Math.round(toasts[0].top) : null };
    });
    console.log('mobile hud:', JSON.stringify(mobileHud));
    if (mobileHud.overflowX > 0) throw Error('mobile HUD overflows horizontally');
    if (m.errs.length) console.log('mobile errors:', m.errs.slice(0, 5));

    console.log(errs.length + m.errs.length ? 'ERRORS' : 'ok');
    await browser.close();
  } catch (e) {
    console.error(e.message);
    await browser.close();
    process.exit(1);
  }
})();
