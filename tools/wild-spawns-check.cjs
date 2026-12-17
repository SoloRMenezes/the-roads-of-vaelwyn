const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await launch(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE || 'http://127.0.0.1:8921/');
    await page.waitForFunction(() => window.vaelwynBooted, {}, { timeout: 240000 });
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !document.getElementById('wardrobeDone').disabled);
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 240000 });
    const found = await page.evaluate(() => {
      const V = window.vaelwyn, w = V.state.world, W = window.VaelwynWildSpawns;
      const slots = W.slots(w.seed).sort((a, b) => Math.hypot(a.cx, a.cz) - Math.hypot(b.cx, b.cz));
      const results = [];
      for (const s of slots) {
        const x = s.cx * 64 + 32, z = s.cz * 64 + 32;
        if (!w.geo.continentAt(x, z).land || w.surface(x, z) === 'water') continue;
        const ch = w.chunkData(s.cx, s.cz);
        const plan = s.kind === 'wildlife'
          ? W.wildlife(w.seed, s.cx, s.cz, ch.biome.id, window.VaelwynLife)
          : V.encounterPlan(s.cx, s.cz);
        if (!(plan.animals?.length || plan.packs?.length || plan.groups?.length)) continue;
        V.streamTo(x, z);
        const key = s.cx + ',' + s.cz, st = V.state;
        const count = st.animals.filter(a => a.chunk === key).length +
          st.enemies.filter(a => a.chunk === key).length +
          st.npcs.filter(a => a.chunk === key && a.travel).length;
        if (count) results.push({ kind: s.kind, count, key });
        if (results.some(r => r.kind === 'wildlife') && results.some(r => r.kind === 'encounter')) break;
      }
      return results;
    });
    assert.ok(found.some(r => r.kind === 'wildlife'), 'wildlife streamed');
    assert.ok(found.some(r => r.kind === 'encounter'), 'encounter streamed');
    assert.deepEqual(errors, []);
    console.log('PASS: sparse wild populations stream in the normal game', JSON.stringify(found));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
