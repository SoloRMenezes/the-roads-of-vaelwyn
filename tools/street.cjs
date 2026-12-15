/*
 * Ground-level shots across the streamed world: spawn road, town streets,
 * square, riverside, bridge, the Fallen Ring and a real woodland chunk.
 * Usage: node tools/street.cjs [port]
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const port = process.argv[2] || 8811;
fs.mkdirSync('shots', { recursive: true });

(async () => {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--enable-webgl', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push('PAGE ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 200)); });

    await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'load' });
    await page.evaluate(() => { try { localStorage.removeItem('vaelwyn.save.v1'); } catch (e) {} });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 90000 });
    // main menu -> Singleplayer -> wardrobe (waits for the fate roll) -> enter
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling, {}, { timeout: 30000 });
    await page.fill('#charName', 'Elowen');
    await page.click('#enter');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 120000 });
    await page.waitForTimeout(1200);

    // locate a real woodland / pinewood chunk by scanning the seeded map
    const forest = await page.evaluate(() => {
      const w = window.vaelwyn.world();
      for (let r = 2; r <= 14; r++) {
        for (let cz = -r; cz <= r; cz++) {
          for (let cx = -r; cx <= r; cx++) {
            if (Math.max(Math.abs(cx), Math.abs(cz)) !== r) continue;
            const x = (cx + 0.5) * 64, z = (cz + 0.5) * 64;
            const b = w.biomeAt(x, z);
            if (b.id === 'woodland' || b.id === 'pinewood') {
              const p = w.terrainAt ? w.terrainAt(x, z) : null;
              return { x, z, biome: b.id };
            }
          }
        }
      }
      return { x: 62, z: -168, biome: 'fallback' };
    });
    console.log('forest chunk:', JSON.stringify(forest));

    const bridgeX = await page.evaluate(() => window.vaelwyn.world().bridge.x - 20);
    const bridgeZ = await page.evaluate(() => window.vaelwyn.world().roadEW(window.vaelwyn.world().bridge.x - 20));
    // a side view from the west bank, looking across the river
    const bankX = await page.evaluate(() => window.vaelwyn.world().bridge.x - 24);
    const bankZ = await page.evaluate(() => window.vaelwyn.world().bridge.z + 16);

    const views = [
      { name: 'street-east', x: 4.5, z: -2, yaw: 95, pitch: -1 },
      { name: 'street-north', x: -2.5, z: -9, yaw: 178, pitch: 0 },
      { name: 'square', x: 0, z: -24, yaw: 0, pitch: -2 },
      { name: 'spawn-road', x: 0, z: -34, yaw: 180, pitch: -3 },
      { name: 'riverside', x: -6, z: 24, yaw: 250, pitch: -6 },
      { name: 'bridge', x: bridgeX, z: bridgeZ, yaw: 270, pitch: -6, onRoad: true },
      { name: 'bridge-side', x: bankX, z: bankZ, yaw: 52, pitch: 2, lookAtBridge: true },
      { name: 'ruins', x: -96, z: -84, yaw: 0, pitch: 1 },
      { name: 'forest', x: forest.x, z: forest.z, yaw: 20, pitch: -2 }
    ];

    for (const v of views) {
      await page.evaluate((v) => {
        const s = window.vaelwyn.state;
        const w = window.vaelwyn.world();
        let x = v.x, z = v.z;
        if (v.onRoad) z = w.roadEW(x);
        window.vaelwyn.streamTo(x, z);
        if (v.lookAtBridge) {
          // face the middle of the bridge deck from the bank
          const b = w.bridge, dx = b.x - x, dz = b.z - z;
          s.yaw = Math.atan2(-dx, -dz) * 180 / Math.PI;
        } else {
          s.yaw = v.yaw;
        }
        s.pitch = v.pitch;
      }, v);
      await page.waitForTimeout(800);
      await page.screenshot({ path: 'shots/' + v.name + '.png' });
    }

    const info = await page.evaluate(() => {
      const s = window.vaelwyn.state;
      return {
        objects: s.world.objects.length,
        houses: s.world.objects.filter((o) => o.kind === 'building').length,
        drawCalls: s.app.stats.drawCalls.total,
        chunks: s.render.stats.chunks,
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
