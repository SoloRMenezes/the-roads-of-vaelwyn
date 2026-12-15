/*
 * UI screenshots: title, character creation, HUD, paths, weave, help — desktop and phone.
 * Usage: node tools/ui.cjs [port]
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const port = process.argv[2] || 8811;
const base = 'http://127.0.0.1:' + port + '/index.html';
fs.mkdirSync('shots', { recursive: true });

async function boot(browser, viewport, opts) {
  const page = await browser.newPage(Object.assign({ viewport }, opts || {}));
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGE ' + e.message));
  await page.goto(base, { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.removeItem('vaelwyn.save.v1'); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 90000 });
  if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
  return { page, errs };
}

(async () => {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--enable-webgl', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  try {
    // ---------- desktop ----------
    const { page, errs } = await boot(browser, { width: 1440, height: 900 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/ui-title.png' });
    const fit = await page.evaluate(() => {
      const v = document.getElementById('veil');
      const enter = document.getElementById('enter').getBoundingClientRect();
      return { scrollH: v.scrollHeight, clientH: v.clientHeight, fits: v.scrollHeight <= v.clientHeight + 2, enterVisible: enter.bottom <= innerHeight };
    });
    console.log('title fit:', JSON.stringify(fit));

    await page.click('.card[data-race="feykin"]');
    await page.click('.card[data-calling="battlemage"]');
    await page.fill('#charName', 'Aeris');
    await page.waitForTimeout(150);
    await page.screenshot({ path: 'shots/ui-create.png' });

    await page.click('#enter');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 120000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
    await page.waitForTimeout(1800);
    await page.screenshot({ path: 'shots/ui-hud.png' });

    await page.keyboard.press('KeyP');
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'shots/ui-paths.png' });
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
    const mobileTitle = await m.page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - innerWidth,
      veilScroll: document.getElementById('veil').scrollHeight, inner: innerHeight
    }));
    console.log('mobile title:', JSON.stringify(mobileTitle));
    // scroll the title down to the setup box for a second phone shot
    await m.page.evaluate(() => { document.getElementById('veil').scrollTop = 99999; });
    await m.page.waitForTimeout(200);
    await m.page.screenshot({ path: 'shots/ui-title-mobile-bottom.png' });
    await m.page.evaluate(() => document.getElementById('enter').scrollIntoView({ block: 'center' }));
    await m.page.click('#enter');
    await m.page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 120000 });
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
    if (m.errs.length) console.log('mobile errors:', m.errs.slice(0, 5));

    console.log(errs.length + m.errs.length ? 'ERRORS' : 'ok');
    await browser.close();
  } catch (e) {
    console.error(e.message);
    await browser.close();
    process.exit(1);
  }
})();
