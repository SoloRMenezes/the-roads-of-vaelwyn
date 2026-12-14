/*
 * Ground-level shots: spawn road, town street, riverside, ruins, forest.
 * Usage: node tools/street.cjs [port]
 */
const { chromium } = require('playwright-core');
const port = process.argv[2] || 8811;

(async () => {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--enable-webgl', '--enable-unsafe-swiftshader']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push('PAGE ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 200)); });

    await page.goto('http://127.0.0.1:' + port + '/index.html');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 90000 });
    await page.click('#enter');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 120000 });
    await page.waitForTimeout(1200);

    const views = [
      { name: 'street-east', x: 4.5, z: -2, yaw: 95, pitch: -1 },
      { name: 'street-north', x: -2.5, z: -9, yaw: 178, pitch: 0 },
      { name: 'spawn-road', x: 0, z: -34, yaw: 180, pitch: -3 },
      { name: 'riverside', x: -6, z: 24, yaw: 250, pitch: -6 },
      { name: 'ruins', x: -74, z: -70, yaw: 200, pitch: 2 },
      { name: 'forest', x: 62, z: -48, yaw: 300, pitch: -2 }
    ];

    for (const v of views) {
      await page.evaluate((v) => {
        const s = window.vaelwyn.state;
        s.player.position.x = v.x;
        s.player.position.z = v.z;
        s.player.position.y = s.world.height(v.x, v.z) + 0.1;
        s.yaw = v.yaw;
        s.pitch = v.pitch;
      }, v);
      await page.waitForTimeout(700);
      await page.screenshot({ path: 'shots/' + v.name + '.png' });
    }

    const info = await page.evaluate(() => {
      const s = window.vaelwyn.state;
      return {
        objects: s.world.objects.length,
        houses: s.world.objects.filter((o) => o.kind === 'building').length,
        drawCalls: s.app.stats.drawCalls,
        tris: s.app.stats.triangles,
        tufts: s.render.stats.tufts
      };
    });
    console.log('info', JSON.stringify(info));
    if (errs.length) console.log('errors:\n' + errs.slice(0, 10).join('\n'));
    console.log(errs.length ? 'FAIL' : 'ok');
    await browser.close();
  } catch (e) {
    console.error(e.message);
    await browser.close();
    process.exit(1);
  }
})();
