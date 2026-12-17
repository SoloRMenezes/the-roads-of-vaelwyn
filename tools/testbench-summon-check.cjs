const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const port = process.argv[2] || 8831;
const BASE = (process.env.BASE || ('http://127.0.0.1:' + port + '/index.html')).replace(/#.*$/, '');
const url = new URL(BASE);
url.searchParams.set('test', '1');
(async () => {
  const browser = await launch(chromium);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push('PAGE ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 240)); });
  page.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
  try {
    await page.goto(url.href, { waitUntil: 'load' });
    await page.evaluate(() => { try { localStorage.clear(); } catch (_) {} });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
    if (await page.evaluate(() => window.vaelwynError)) throw Error(await page.evaluate(() => window.vaelwynError));
    await page.click('#btnSingle');
    await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 60000 });
    await page.click('#wardrobeDone');
    await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
    await page.waitForTimeout(500);
    const result = await page.evaluate(() => {
      const V = window.vaelwyn, T = window.vaelwynTestBench;
      if (!document.getElementById('tbToggle') || !T) return { available: false };
      T.open(); T.tab('summon');
      const catalogue = T.entities();
      const uiTab = Array.from(document.querySelectorAll('.tbTabs button')).some(b => b.textContent === 'Summon');
      const ids = catalogue.map(e => e.id);
      const house = T.summon('building:house');
      const enemyId = ids.find(id => id.startsWith('enemy:'));
      const npcId = ids.find(id => id.startsWith('npc:'));
      const animalId = ids.find(id => id.startsWith('animal:'));
      const enemy = enemyId && T.summon(enemyId);
      const npc = npcId && T.summon(npcId);
      const animal = animalId && T.summon(animalId);
      const count = V.state.enemies.filter(e => e.id && e.id.startsWith('test-')).length +
        V.state.npcs.filter(e => e.chunk && e.id !== undefined).length;
      const cleared = T.clearSummons();
      return { available: true, uiTab, total: catalogue.length, categories: [...new Set(catalogue.map(e => e.category))],
        house, enemy: !!enemy, npc: !!npc, animal: !!animal, clear: cleared, count };
    });
    const check = (name, ok, detail) => console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''));
    check('test mode appears with ?test=1', result.available);
    check('Summon tab and broad runtime catalogue are present', result.uiTab && result.total >= 40, { count: result.total, categories: result.categories });
    check('house, enemy, NPC and animal summons work', result.house > 0 && result.enemy && result.npc && result.animal, result);
    check('temporary summons can be cleared', result.clear);
    check('no browser errors', errors.length === 0, errors);
    if (!result.available || !result.uiTab || result.total < 40 || !(result.house > 0 && result.enemy && result.npc && result.animal && result.clear) || errors.length) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
