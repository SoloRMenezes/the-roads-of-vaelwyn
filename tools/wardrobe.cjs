/*
 * Menu, wardrobe, options, language, achievements and persistence flow.
 * Usage: node tools/wardrobe.cjs [port]
 *
 * Covers: title menu -> Singleplayer -> random race roll + reroll -> look
 * edits with live 3D preview -> options (quality presets, resolution, render
 * distance, shadows, fov, reset) -> EN/PT switching -> achievements -> enter
 * world with the wardrobe look -> walk/jump audio -> third person -> cast ->
 * mid-game calling from Paths -> node allocation -> weave -> in-game options
 * (language + render distance rebuild) -> saved traveller on reload ->
 * "begin a new traveller".
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const port = process.argv[2] || 8811;
const BASE = process.env.BASE || ('http://127.0.0.1:' + port + '/index.html');
const SHOTS = process.env.SHOTS || 'shots';
fs.mkdirSync(SHOTS, { recursive: true });
(async () => {
  const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--enable-webgl', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  page.on('requestfailed', (r) => errs.push('REQFAIL ' + r.url()));
  page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  let fails = 0;
  const check = (name, cond, extra) => {
    if (!cond) fails++;
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (ms) => page.waitForTimeout(ms);

  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 120000 });
  check('boot ok', await ev(() => !!window.vaelwynBooted && !window.vaelwynError), await ev(() => window.vaelwynError));
  check('title buttons', await ev(() => ({
    single: !document.getElementById('btnSingle').disabled,
    multi: document.getElementById('btnMulti').disabled,
    ward: !document.getElementById('btnWardrobe').disabled,
    ach: !document.getElementById('btnAchievements').disabled,
    opt: !document.getElementById('btnOptions').disabled,
    screen: window.vaelwyn.state.screen,
    autoRender: window.vaelwyn.state.app.autoRender,
    loadnote: document.getElementById('loadnote').textContent
  })).then((o) => o.single && o.multi && o.ward && o.ach && o.opt && o.screen === 'title' && o.autoRender === false), await ev(() => ({ note: document.getElementById('loadnote').textContent, screen: window.vaelwyn.state.screen })));

  // ------------------------------------------------------------ wardrobe first play
  await page.click('#btnSingle');
  await wait(120);
  check('wardrobe rolling state', await ev(() => ({
    screen: window.vaelwyn.state.screen,
    rolling: window.vaelwyn.state.raceRolling,
    enterDisabled: document.getElementById('enter').disabled,
    rerollDisabled: document.getElementById('reroll').disabled,
    note: document.getElementById('fateNote').textContent
  })).then((o) => o.screen === 'wardrobe' && (o.rolling ? (o.enterDisabled && o.rerollDisabled) : true)), await ev(() => ({ rolling: window.vaelwyn.state.raceRolling, note: document.getElementById('fateNote').textContent })));
  await wait(1700);
  let w1 = await ev(() => {
    const S = window.vaelwyn.state;
    return {
      rolling: S.raceRolling, race: S.look.race, cat: document.getElementById('raceCard').dataset.race,
      enterDisabled: document.getElementById('enter').disabled, rerollDisabled: document.getElementById('reroll').disabled,
      note: document.getElementById('fateNote').textContent, previewReady: S.previewReady, status: document.getElementById('previewStatus').textContent,
      summary: document.getElementById('buildSummary').textContent
    };
  });
  check('wardrobe rolled and ready', w1.rolling === false && w1.race && w1.race === w1.cat && w1.enterDisabled === false && w1.rerollDisabled === false && /Your calling is not chosen here/.test(w1.note) , { race: w1.race, note: w1.note });
  check('preview ready', w1.previewReady === true && w1.status === '', { previewReady: w1.previewReady, status: w1.status });
  await page.screenshot({ path: SHOTS + '/menu-wardrobe-rolled.png' });

  // reroll
  await page.click('#reroll');
  await wait(100);
  check('reroll busy', await ev(() => window.vaelwyn.state.raceRolling === true && document.getElementById('enter').disabled === true && document.getElementById('reroll').disabled === true));
  await wait(1700);
  w1 = await ev(() => ({ rolling: window.vaelwyn.state.raceRolling, race: window.vaelwyn.state.look.race, cat: document.getElementById('raceCard').dataset.race, enterDisabled: document.getElementById('enter').disabled, rerollDisabled: document.getElementById('reroll').disabled }));
  check('reroll done', w1.rolling === false && w1.race === w1.cat && !w1.enterDisabled && !w1.rerollDisabled, w1);

  // look edits
  await page.click('#genderPick button[data-gender="female"]');
  await wait(500);
  const g = await ev(() => ({ gender: window.vaelwyn.state.look.gender, beardHidden: document.getElementById('beardGroup').hidden, hairs: Array.from(document.querySelectorAll('#hairPick button')).map((b) => b.dataset.hair), status: document.getElementById('previewStatus').textContent }));
  check('gender female + beard hidden', g.gender === 'female' && g.beardHidden === true, { hairs: g.hairs, status: g.status });
  await page.click('#outfitPick button[data-outfit="peasant"]');
  await wait(700);
  await ev(() => { const b = Array.from(document.querySelectorAll('#hairPick button')).find((x) => x.dataset.hair === 'long') || document.querySelector('#hairPick button'); b.click(); });
  await wait(500);
  await page.click('#tintPick button[data-tint="5"]');
  await wait(400);
  await page.click('#weaponCat button[data-cat="staves"]');
  await wait(700);
  const look = await ev(() => { const S = window.vaelwyn.state; return { look: Object.assign({}, S.look, { race: undefined }), weaponOpts: Array.from(document.querySelectorAll('#weaponPick button')).map((b) => b.dataset.weapon), previewReady: S.previewReady, status: document.getElementById('previewStatus').textContent, catSel: document.querySelector('#weaponCat button.sel') && document.querySelector('#weaponCat button.sel').dataset.cat }; });
  check('look edits applied', look.look.gender === 'female' && look.look.outfit === 'peasant' && look.look.hair !== 'short' && look.look.tint === 5 && look.look.hairTint === '#8d8a83' && /staff|wand/.test(look.look.weapon || '') && look.catSel === 'staves' && look.previewReady === true, look);
  await wait(900);
  await page.screenshot({ path: SHOTS + '/menu-wardrobe-look.png' });

  // preview drag (orbit)
  const pv = await page.locator('#previewCanvas').boundingBox();
  await page.mouse.move(pv.x + pv.width / 2, pv.y + pv.height / 2);
  await page.mouse.down();
  await page.mouse.move(pv.x + pv.width / 2 + 80, pv.y + pv.height / 2, { steps: 5 });
  await page.mouse.up();
  await wait(200);
  check('preview drag no errors', errs.filter((e) => e.startsWith('PAGEERROR')).length === 0, errs.slice(0, 3));

  // back to title: preview torn down
  await page.click('#wardrobeBack');
  await wait(300);
  check('back to title tears preview down', await ev(() => window.vaelwyn.state.screen === 'title' && window.vaelwyn.state.previewReady === false && document.getElementById('previewCanvas').width > 0));

  // ------------------------------------------------------------ options (from title)
  await page.click('#btnOptions');
  await wait(200);
  const opt0 = await ev(() => ({ screen: window.vaelwyn.state.screen, rows: Array.from(document.querySelectorAll('#optionsList .optRow')).map((r) => r.dataset.option), sections: Array.from(document.querySelectorAll('#optionsList .optSection')).map((r) => r.textContent), quality: document.querySelector('[data-choice="quality"]').textContent, render: document.querySelector('[data-choice="render"]').textContent, lang: document.querySelector('[data-choice="lang"]').textContent, res: document.querySelector('input[data-opt="resolution"]').value }));
  check('options screen rows', opt0.screen === 'options' && opt0.rows.join(',') === 'quality,resolution,render,shadows,foliage,fov,sens,master,sfx,ambience,lang' && opt0.quality === 'Medium', opt0);
  await page.screenshot({ path: SHOTS + '/menu-options.png' });
  // quality: Medium -> High -> Low
  await page.click('[data-choice="quality"]');
  await wait(150);
  const q1 = await ev(() => ({ settings: Object.assign({}, window.vaelwyn.settings()), label: document.querySelector('[data-choice="quality"]').textContent }));
  check('quality High preset', q1.settings.quality === 2 && q1.settings.render === 3 && q1.settings.resolution === 100 && q1.settings.foliage === 100 && q1.label === 'High', { quality: q1.settings.quality, render: q1.settings.render, label: q1.label });
  await page.click('[data-choice="quality"]');
  await wait(150);
  const q0 = await ev(() => ({ settings: Object.assign({}, window.vaelwyn.settings()), label: document.querySelector('[data-choice="quality"]').textContent, sliders: Array.from(document.querySelectorAll('#optionsList input[type=range]')).map((i) => i.dataset.opt + '=' + i.value) }));
  check('quality Low preset', q0.settings.quality === 0 && q0.settings.render === 2 && q0.settings.resolution === 65 && q0.settings.foliage === 40 && q0.label === 'Low' && q0.sliders.includes('resolution=65') && q0.sliders.includes('foliage=40'), { label: q0.label, sliders: q0.sliders, settings: { r: q0.settings.render, res: q0.settings.resolution, f: q0.settings.foliage } });
  // resolution slider -> 80
  await ev(() => { const i = document.querySelector('input[data-opt="resolution"]'); i.value = '80'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait(120);
  const resS = await ev(() => ({ res: window.vaelwyn.settings().resolution, pr: window.vaelwyn.state.app.graphicsDevice.maxPixelRatio, val: document.querySelector('input[data-opt="resolution"]').parentElement.querySelector('.optVal').textContent }));
  check('resolution slider', resS.res === 80 && Math.abs(resS.pr - 0.8) < 1e-6 && resS.val === '80%', resS);
  // render distance 2 -> 3
  await page.click('[data-choice="render"]');
  await wait(120);
  check('render distance cycles', await ev(() => window.vaelwyn.settings().render === 3 && document.querySelector('[data-choice="render"]').textContent === 'Far'), await ev(() => ({ r: window.vaelwyn.settings().render, t: document.querySelector('[data-choice="render"]').textContent })));
  // shadows and fov
  await page.click('[data-choice="shadows"]');
  await ev(() => { const i = document.querySelector('input[data-opt="fov"]'); i.value = '85'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait(150);
  check('shadows + fov', await ev(() => window.vaelwyn.settings().shadows === 2 && window.vaelwyn.settings().fov === 85 && window.vaelwyn.state.camera.camera.fov === 85), await ev(() => ({ shadows: window.vaelwyn.settings().shadows, fov: window.vaelwyn.settings().fov, camFov: window.vaelwyn.state.camera.camera.fov })));
  // language -> PT
  await page.click('[data-choice="lang"]');
  await wait(250);
  const pt = await ev(() => ({ lang: window.vaelwyn.settings().lang, i18n: window.vaelwyn.i18n.getLang(), h2: document.querySelector('#screen-options h2').textContent, sections: Array.from(document.querySelectorAll('#optionsList .optSection')).map((r) => r.textContent), quality: document.querySelector('[data-choice="quality"]').textContent, render: document.querySelector('[data-choice="render"]').textContent, langBtn: document.querySelector('[data-choice="lang"]').textContent, back: document.querySelector('#optionsBack').textContent.trim(), reset: document.querySelector('#optionsReset').textContent, tip: document.querySelector('#screen-options .note') && document.querySelector('#screen-options .note').textContent.slice(0, 40) }));
  check('language PT applied on options screen', pt.lang === 'pt' && pt.i18n === 'pt' && /Opções/.test(pt.h2) && pt.quality === 'Baixa' && pt.langBtn === 'Português', pt);
  await page.screenshot({ path: SHOTS + '/menu-options-pt.png' });
  await page.click('#optionsReset');
  await wait(250);
  const rst = await ev(() => ({ s: Object.assign({}, window.vaelwyn.settings()) }));
  check('options reset keeps language', rst.s.quality === 1 && rst.s.resolution === 100 && rst.s.render === 2 && rst.s.fov === 68 && rst.s.sens === 100 && rst.s.master === 80 && rst.s.sfx === 80 && rst.s.ambience === 60 && rst.s.lang === 'pt', { q: rst.s.quality, res: rst.s.resolution, r: rst.s.render, fov: rst.s.fov, lang: rst.s.lang });
  // back to EN via language button
  await page.click('[data-choice="lang"]');
  await wait(200);
  check('language back to EN', await ev(() => window.vaelwyn.settings().lang === 'en' && /Options/.test(document.querySelector('#screen-options h2').textContent)));
  await page.click('#optionsBack');
  await wait(250);
  check('options back to title', await ev(() => window.vaelwyn.state.screen === 'title' && document.getElementById('menu').classList.contains('on')));

  // title language toggle
  await page.click('#titleLang');
  await wait(200);
  const tpt = await ev(() => ({ lang: window.vaelwyn.settings().lang, single: document.querySelector('#btnSingle span').textContent, foot: document.getElementById('titleLang').textContent, multi: document.querySelector('#btnMulti span').textContent }));
  check('title language toggle PT', tpt.lang === 'pt' && /Um jogador|Jogador/.test(tpt.single) && tpt.foot === 'Português', tpt);
  await page.screenshot({ path: SHOTS + '/menu-title-pt.png' });
  await page.click('#titleLang');
  await wait(200);
  check('title language toggle EN', await ev(() => window.vaelwyn.settings().lang === 'en' && document.getElementById('titleLang').textContent === 'English'));

  // achievements screen
  await page.click('#btnAchievements');
  await wait(200);
  const ach = await ev(() => ({ screen: window.vaelwyn.state.screen, n: document.querySelectorAll('#achList .achCard').length, meta: document.getElementById('achMeta').textContent, first: document.querySelector('#achList .achCard b') && document.querySelector('#achList .achCard b').textContent }));
  check('achievements list', ach.screen === 'achievements' && ach.n >= 8 && /0 of \d+/.test(ach.meta), ach);
  await page.screenshot({ path: SHOTS + '/menu-achievements.png' });
  await page.click('#achBack');
  await wait(200);

  // ------------------------------------------------------------ enter game
  await page.click('#btnSingle');
  await wait(900);
  const w2 = await ev(() => ({ race: window.vaelwyn.state.look.race, gender: window.vaelwyn.state.look.gender, rolling: window.vaelwyn.state.raceRolling, enter: !document.getElementById('enter').disabled }));
  check('wardrobe re-open keeps look & race', w2.rolling === false && w2.gender === 'female' && w2.enter === true, w2);
  await page.fill('#charName', 'Aerin');
  await page.click('#enter');
  await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 120000 });
  await wait(1500);
  const g1 = await ev(() => {
    const S = window.vaelwyn.state;
    return {
      screen: S.screen, ready: S.ready, started: S.started, race: S.progress.race, name: S.progress.name, cls: S.progress.cls, points: S.progress.points,
      look: { g: S.look.gender, o: S.look.outfit, h: S.look.hair, w: S.look.weapon }, model: !!S.model, body: !!S.body,
      draws: S.app.stats.drawCalls.total, fps: Math.round(S.fps), badge: document.getElementById('charBadge').textContent, hp: document.getElementById('hptext').textContent,
      hudOn: document.getElementById('hud').classList.contains('on'), menuOn: document.getElementById('menu').classList.contains('on'), autoRender: S.app.autoRender,
      enemies: S.enemies.length, audio: window.vaelwyn.audio.count(), screenEl: S.screen
    };
  });
  check('game entered with wardrobe look', g1.screen === '__game' && g1.ready && g1.started && g1.race === w2.race && g1.name === 'Aerin' && g1.cls === null && g1.look.g === 'female' && g1.look.o === 'peasant' && g1.model === true && g1.draws > 100 && g1.hudOn && !g1.menuOn && g1.autoRender === true, g1);
  await page.screenshot({ path: SHOTS + '/menu-entered-world.png' });

  // walk + jump (audio & stats)
  await page.keyboard.down('KeyW');
  await wait(900);
  await page.keyboard.press('Space');
  await wait(500);
  await page.keyboard.up('KeyW');
  await wait(700);
  const walk = await ev(() => { const S = window.vaelwyn.state; return { walked: S.stats.walked, y: S.player.position.y, z: S.player.position.z, pos: S.player.position, audio: window.vaelwyn.audio.count(), recent: window.vaelwyn.audio.recent().map((r) => r.name || r) }; });
  check('walking + footsteps + jump', walk.walked > 1.5 && walk.recent.some((r) => r.key === 'jump') && walk.recent.length > 2, { walked: walk.walked && +walk.walked.toFixed(2), recent: walk.recent.slice(0, 8) });

  // TPS
  await page.keyboard.press('KeyV');
  await wait(900);
  const tps = await ev(() => { const S = window.vaelwyn.state; return { mode: S.mode, bodyEnabled: S.body.enabled, model: !!S.model, pos: S.body.getPosition().toArray().map((v) => +v.toFixed(2)), ppos: [S.player.position.x, S.player.position.y, S.player.position.z].map((v) => +v.toFixed(2)) }; });
  check('third person body shown', tps.mode === 'tps' && tps.bodyEnabled === true && tps.model === true, tps);
  await wait(500);
  await page.screenshot({ path: SHOTS + '/menu-third-person.png' });
  await page.keyboard.press('KeyV');
  await wait(300);

  // casting
  const castRes = await ev(() => {
    const S = window.vaelwyn.state;
    const m0 = S.caster.mana;
    window.vaelwyn.cast('fireball');
    return { m0, m1: S.caster.mana, effects: S.effects.length, recent: window.vaelwyn.audio.recent().slice(0, 5).map((r) => r.name || r) };
  });
  check('cast fireball costs mana + sfx', castRes.m1 < castRes.m0 && castRes.effects > 0, castRes);
  await wait(1200);

  // paths panel + mid-game calling
  await page.keyboard.press('KeyP');
  await wait(300);
  const tree0 = await ev(() => ({ panel: window.vaelwyn.state.panel, open: document.getElementById('tree').classList.contains('open'), cards: document.querySelectorAll('#callingBox .callCard').length, unbound: !!document.querySelector('#callingBox [data-call="wanderer"]'), nodesAvail: document.querySelectorAll('#branchList .node.avail').length, pts: window.vaelwyn.state.progress.points }));
  check('paths panel with calling cards', tree0.panel === 'tree' && tree0.open && tree0.cards === 6 && tree0.unbound && tree0.nodesAvail > 0, tree0);
  await page.screenshot({ path: SHOTS + '/menu-paths-calling.png' });
  await page.click('#callingBox [data-call="archmage"]');
  await wait(350);
  const tree1 = await ev(() => { const S = window.vaelwyn.state; return { cls: S.progress.cls, note: document.querySelector('#callingBox .calledNote') && document.querySelector('#callingBox .calledNote').textContent, ownArc1: !!document.querySelector('#branchList [data-node="arc-1"].owned'), pts: S.progress.points, raceEl: document.getElementById('treeRace').textContent, badge: document.getElementById('charBadge').textContent }; });
  check('calling taken mid-game', tree1.cls === 'archmage' && tree1.ownArc1 && /Archmage/.test(tree1.note) && /Archmage/.test(tree1.raceEl), tree1);
  await page.click('#branchList [data-node="arc-2"]');
  await wait(300);
  const tree2 = await ev(() => { const S = window.vaelwyn.state; return { pts: S.progress.points, own: !!document.querySelector('#branchList [data-node="arc-2"].owned'), maxMana: S.mods.maxMana }; });
  check('node allocated mid-game', tree2.pts === tree1.pts - 2 && tree2.own, { before: tree1.pts, after: tree2.pts, maxMana: tree2.maxMana });
  await page.screenshot({ path: SHOTS + '/menu-paths-after.png' });
  await page.keyboard.press('Escape');
  await wait(250);
  check('Escape closes panel', await ev(() => window.vaelwyn.state.panel === null && !document.getElementById('tree').classList.contains('open')));

  // weave panel
  await page.keyboard.press('KeyR');
  await wait(300);
  const wv0 = await ev(() => ({ panel: window.vaelwyn.state.panel, open: document.getElementById('weave').classList.contains('open'), spells: document.querySelectorAll('#spellList button[data-spell]').length }));
  check('weave panel opens', wv0.panel === 'weave' && wv0.open && wv0.spells >= 10, wv0);
  await page.click('#spellList button[data-spell="fireball"]');
  await page.click('#spellList button[data-spell="gust"]');
  await wait(200);
  const wv1 = await ev(() => ({ pickA: document.getElementById('pickA').textContent, pickB: document.getElementById('pickB').textContent, result: document.getElementById('weaveResult').textContent, makeDisabled: document.getElementById('weaveMake').disabled }));
  check('weave preview Flamethrower', /Flamethrower/.test(wv1.result) && wv1.makeDisabled === false, wv1);
  await page.click('#weaveMake');
  await wait(300);
  const wv2 = await ev(() => { const S = window.vaelwyn.state; return { slots: S.slots.map((s) => s.kind + ':' + (s.spell && s.spell.name)), active: S.active, hotbar: document.getElementById('hotbar').textContent }; });
  check('woven spell added to hotbar', wv2.active === wv2.slots.length - 1 && /Flamethrower/.test(wv2.hotbar) && /woven:Flamethrower/.test(wv2.slots.join(',')), { active: wv2.active, slots: wv2.slots.slice(-2) });
  await page.keyboard.press('Escape');
  await wait(250);

  // options in game: O, language PT, render distance, done
  await page.keyboard.press('KeyO');
  await wait(300);
  const og = await ev(() => ({ screen: window.vaelwyn.state.screen, inGame: window.vaelwyn.state.optionsInGame, menuOn: document.getElementById('menu').classList.contains('on'), autoRender: window.vaelwyn.state.app.autoRender }));
  check('in-game options opens', og.screen === 'options' && og.inGame === true && og.menuOn, og);
  // language -> PT while in game
  await page.click('[data-choice="lang"]');
  await wait(400);
  const ogPt = await ev(() => { const S = window.vaelwyn.state; return { lang: window.vaelwyn.settings().lang, h2: document.querySelector('#screen-options h2').textContent, badge: document.getElementById('charBadge').textContent, hpTitle: document.getElementById('hpfill') && document.getElementById('hpfill').parentElement.parentElement ? document.getElementById('treePoints').textContent : '' }; });
  check('in-game language PT rebuilds HUD', ogPt.lang === 'pt' && /Opções/.test(ogPt.h2) && /Arquimago|Conjurador/.test(ogPt.badge), ogPt);
  await page.screenshot({ path: SHOTS + '/menu-ingame-options-pt.png' });
  // render distance: 2 -> 3 -> 1 (one click = 3, another = 1)
  await page.click('[data-choice="render"]');
  await wait(80);
  await page.click('[data-choice="render"]');
  await wait(120);
  check('render distance now 1', await ev(() => window.vaelwyn.settings().render === 1), await ev(() => window.vaelwyn.settings().render));
  // back to EN
  await page.click('[data-choice="lang"]');
  await wait(300);
  await page.click('#optionsDone');
  await wait(600);
  await page.waitForFunction(() => window.vaelwyn.state.ready, {}, { timeout: 60000 }).catch(() => {});
  await wait(2600);
  const og2 = await ev(() => { const S = window.vaelwyn.state; return { screen: S.screen, inGame: S.optionsInGame, ready: S.ready, radius: S.render && S.render.radius, cfgRadius: S.world && S.world.config && S.world.config.radius, chunks: S.render && S.render.stats.chunks, draws: S.app.stats.drawCalls.total, fps: Math.round(S.fps), where: document.getElementById('where').textContent, autoRender: S.app.autoRender }; });
  check('back in game after options + render distance 1 rebuilt', og2.screen === '__game' && og2.inGame === false && og2.ready && og2.radius === 1 && og2.cfgRadius === 1 && og2.chunks > 0 && og2.chunks < 20 && og2.autoRender === true, og2);
  await wait(800);
  await page.screenshot({ path: SHOTS + '/menu-render-distance-1.png' });

  // reopen options, reset to defaults (medium, radius 2, lang en)
  await page.keyboard.press('KeyO');
  await wait(300);
  await page.click('#optionsReset');
  await wait(200);
  await page.click('#optionsDone');
  await wait(600);
  await page.waitForFunction(() => window.vaelwyn.state.ready, {}, { timeout: 60000 }).catch(() => {});
  await wait(2600);
  const og3 = await ev(() => { const S = window.vaelwyn.state; return { ready: S.ready, radius: S.render && S.render.radius, cfgRadius: S.world && S.world.config && S.world.config.radius, chunks: S.render && S.render.stats.chunks, draws: S.app.stats.drawCalls.total, lang: window.vaelwyn.settings().lang, badge: document.getElementById('charBadge').textContent, where: document.getElementById('where').textContent, screen: S.screen }; });
  check('reset defaults restores render distance 2', og3.ready && og3.radius === 2 && og3.cfgRadius === 2 && og3.chunks >= 20 && og3.lang === 'en' && /Archmage/.test(og3.badge), og3);

  // Escape: when not pointer-locked opens options in game; Escape again closes
  await page.keyboard.press('Escape');
  await wait(250);
  check('Esc opens options when not locked', await ev(() => window.vaelwyn.state.optionsInGame === true && window.vaelwyn.state.screen === 'options'));
  await page.keyboard.press('Escape');
  await wait(350);
  check('Esc closes in-game options', await ev(() => window.vaelwyn.state.optionsInGame === false && window.vaelwyn.state.screen === '__game'));

  // ------------------------------------------------------------ reload: saved traveller
  const before = await ev(() => { const S = window.vaelwyn.state; return { race: S.progress.race, cls: S.progress.cls, points: S.progress.points, name: S.progress.name, look: Object.assign({}, S.look), ach: Object.keys(S.achievements).length }; });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 120000 });
  await wait(300);
  const lt = await ev(() => ({ where: document.getElementById('where').textContent, lang: window.vaelwyn.settings().lang, quality: window.vaelwyn.settings().quality }));
  await page.click('#btnSingle');
  await wait(1200);
  const sv = await ev(() => {
    const S = window.vaelwyn.state;
    return {
      screen: S.screen, hasSave: S.hasSave, rolling: S.raceRolling, race: S.look.race, pr: S.progress && S.progress.race,
      savedHidden: document.getElementById('savedRaceNote').hidden, rerollHidden: document.getElementById('reroll').style.display, rerollDisabled: document.getElementById('reroll').disabled,
      enter: document.getElementById('enter').textContent, fresh: document.getElementById('fresh').style.display, note: document.getElementById('enterNote').textContent,
      name: document.getElementById('charName').value, previewReady: S.previewReady, badge: document.getElementById('badge') ? '' : '', summary: document.getElementById('buildSummary').textContent
    };
  });
  check('saved traveller shown in wardrobe', sv.screen === 'wardrobe' && sv.hasSave === true && sv.race === before.race && sv.pr === before.race && sv.savedHidden === false && sv.rerollHidden === 'none' && sv.enter === 'Continue the journey' && sv.fresh !== 'none' && sv.note.includes(before.name) && sv.name === before.name, sv);
  await wait(600);
  await page.screenshot({ path: SHOTS + '/menu-wardrobe-saved.png' });
  await page.click('#enter');
  await page.waitForFunction(() => window.vaelwynReady, {}, { timeout: 120000 });
  await wait(1200);
  const cont = await ev(() => { const S = window.vaelwyn.state; return { race: S.progress.race, cls: S.progress.cls, points: S.progress.points, arc1: !!S.progress.allocated['arc-1'], arc2: !!S.progress.allocated['arc-2'], name: S.progress.name, draws: S.app.stats.drawCalls.total, look: { g: S.look.gender, o: S.look.outfit, w: S.look.weapon }, ach: Object.keys(S.achievements).length, badge: document.getElementById('charBadge').textContent, audio: Object.keys(window.vaelwyn.audio.state || {}) }; });
  check('continue restores progress & look', cont.race === before.race && cont.cls === 'archmage' && cont.points === before.points && cont.arc1 && cont.arc2 && cont.name === before.name && cont.draws > 100 && cont.look.g === before.look.gender && cont.look.o === before.look.outfit && cont.look.w === before.look.weapon && cont.ach >= before.ach, { cls: cont.cls, pts: cont.points, draws: cont.draws, look: cont.look, ach: cont.ach });

  // exit to title and open wardrobe directly: fresh traveller
  await ev(() => window.vaelwyn.exitToTitle());
  await wait(400);
  check('exit to title', await ev(() => window.vaelwyn.state.screen === 'title' && window.vaelwyn.state.started === false));
  await page.click('#btnWardrobe');
  await wait(700);
  const wb = await ev(() => ({ screen: window.vaelwyn.state.screen, saved: !document.getElementById('savedRaceNote').hidden, fresh: document.getElementById('fresh').style.display, race: window.vaelwyn.state.look.race }));
  check('title Wardrobe shows saved traveller too', wb.screen === 'wardrobe' && wb.saved === true && wb.fresh !== 'none', wb);
  await page.click('#fresh');
  await wait(300);
  const fr = await ev(() => ({ hasSave: window.vaelwyn.state.hasSave, saved: !document.getElementById('savedRaceNote').hidden, fresh: document.getElementById('fresh').style.display, reroll: document.getElementById('reroll').style.display, race: window.vaelwyn.state.look.race, note: document.getElementById('enterNote').textContent, enter: document.getElementById('enter').textContent }));
  check('fresh traveller resets the save', fr.hasSave === false && fr.saved === false && fr.fresh === 'none' && fr.reroll === '' && fr.race !== before.race && fr.enter === 'Step onto the road', fr);

  console.log('ERRORS', errs.length ? errs.slice(0, 15) : 'none');
  console.log('RESULT fails=' + fails);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
