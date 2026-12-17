const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [], requests = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (/\/assets\/(Floor_WoodDark|Floor_Brick|Floor_WoodLight|bed|candelabra|chandelier|walltorch)\.glb/.test(r.url())) requests.push(r.url()); });
    await page.goto(process.env.BASE || 'http://127.0.0.1:' + (process.argv[2] || 8811) + '/');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 240000 });
    const id = await page.evaluate(() => {
      const V = window.vaelwyn, g = V.state.world.geo;
      for (let z = -24; z <= 24; z++) for (let x = -24; x <= 24; x++) {
        const site = g.siteInCell(x, z);
        if (!site || site.kind !== 'village' || site.demon) continue;
        const o = V.state.world.siteObjects(site).find(o => o.residential);
        if (!o) continue;
        const door = window.VaelwynPhysics.doorInfo(o);
        V.streamTo(door.outside.x, door.outside.z);
        return o.id;
      }
    });
    assert.ok(id);
    const status = () => page.evaluate(id => {
      for (const rec of window.vaelwyn.render().chunks.values()) {
        const h = rec.houseDetails.get(id);
        if (h) return { full: !!h.full, shell: h.shell.enabled };
      }
      return null;
    }, id);
    assert.deepEqual(await status(), { full: false, shell: true });
    assert.equal(requests.length, 0, 'interior models must not download outside');
    await page.evaluate(id => {
      const V = window.vaelwyn;
      for (const rec of V.render().chunks.values()) {
        const h = rec.houseDetails.get(id);
        if (!h) continue;
        const door = window.VaelwynPhysics.doorInfo(h.o);
        V.streamTo(door.inside.x, door.inside.z);
        V.state.player.position.y = door.floorY;
        V.render().update(0.31, V.state.player.position);
        return;
      }
    }, id);
    await page.waitForFunction(id => [...window.vaelwyn.render().chunks.values()].some(r => r.houseDetails.get(id)?.full), id, { timeout: 120000 });
    assert.ok(requests.length > 0, 'interior models load on entry');
    assert.deepEqual(await status(), { full: true, shell: false });
    await page.evaluate(id => {
      const V = window.vaelwyn;
      for (const rec of V.render().chunks.values()) {
        const h = rec.houseDetails.get(id);
        if (h) { V.state.yaw = h.o.rotation || 0; V.state.pitch = 0; return; }
      }
    }, id);
    await page.waitForTimeout(1000);
    await page.screenshot({ path: '/tmp/vaelwyn-interior-room.png', timeout: 120000 });
    await page.evaluate(id => {
      const V = window.vaelwyn;
      for (const rec of V.render().chunks.values()) {
        const h = rec.houseDetails.get(id);
        if (!h) continue;
        const door = window.VaelwynPhysics.doorInfo(h.o);
        V.streamTo(door.outside.x + door.out.x, door.outside.z + door.out.z);
        V.render().update(0.31, V.state.player.position);
        return;
      }
    }, id);
    assert.deepEqual(await status(), { full: false, shell: true });
    assert.deepEqual(errors, []);
    console.log('PASS: no interior downloads outside, entry loads models, exit releases interior', requests.length);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
