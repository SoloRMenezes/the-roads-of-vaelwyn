/*
 * Menu, wardrobe, options, language, achievements and persistence flow.
 * Usage: node tools/wardrobe.cjs [port]
 *
 * Covers: title menu -> Singleplayer opens the Wardrobe (fate roll + reroll,
 * Body / Clothes / Accessories / Race / Stats with live 3D preview) ->
 * Save & Done enters the world directly -> options from the title (two-column
 * main menu, Video Settings page with presets, resolution, render distance,
 * shadows, fov, Reset; Language page EN/PT) -> achievements -> walk/jump
 * audio -> third person -> cast -> mid-game calling from Paths -> weave ->
 * in-game options (language + render distance rebuild) -> pause menu on Esc
 * -> reload: Singleplayer with a saved traveller goes straight in, title
 * Wardrobe edits the saved look and Save & Done returns to the title.
 */
const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const fs = require('fs');
const port = process.argv[2] || 8811;
const BASE = process.env.BASE || ('http://127.0.0.1:' + port + '/index.html');
const SHOTS = process.env.SHOTS || 'shots';
fs.mkdirSync(SHOTS, { recursive: true });
(async () => {
  const browser = await launch(chromium, ['--autoplay-policy=no-user-gesture-required']);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  // media elements report ERR_ABORTED when paused, replaced or the page reloads mid-clip: harmless
  page.on('requestfailed', (r) => { const f = (r.failure() && r.failure().errorText) || ''; if (!(/\/assets\/audio\//.test(r.url()) && /ABORTED/.test(f))) errs.push('REQFAIL ' + r.url() + ' ' + f); });
  page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  let fails = 0;
  const check = (name, cond, extra) => {
    if (!cond) fails++;
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''));
  };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (ms) => page.waitForTimeout(ms);

  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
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
  // watch the fate roll from inside the page so slow software rendering cannot skew the sample
  await ev(() => {
    window.__roll = { seen: false, busy: false, note: '' };
    const iv = setInterval(() => {
      const S = window.vaelwyn.state;
      if (S.screen === 'wardrobe' && S.raceRolling) {
        window.__roll.seen = true;
        window.__roll.busy = document.getElementById('wardrobeDone').disabled && document.getElementById('reroll').disabled;
        window.__roll.note = document.getElementById('fateNote').textContent;
        clearInterval(iv);
      }
    }, 15);
  });
  await page.click('#btnSingle');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe', {}, { timeout: 10000 });
  // the first-visit roll starts a moment after the screen opens
  await page.waitForFunction(() => window.__roll.seen, {}, { timeout: 15000 });
  const rollSeen = await ev(() => window.__roll);
  check('wardrobe rolling state', rollSeen.seen && rollSeen.busy && /The dice are rolling/.test(rollSeen.note), rollSeen);
  await page.waitForFunction(() => !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 30000 });
  await page.waitForFunction(() => window.vaelwyn.state.previewReady, {}, { timeout: 30000 }).catch(() => {});
  let w1 = await ev(() => {
    const S = window.vaelwyn.state;
    return {
      rolling: S.raceRolling, race: S.look.race, cat: document.getElementById('raceCard').dataset.race,
      doneDisabled: document.getElementById('wardrobeDone').disabled, rerollDisabled: document.getElementById('reroll').disabled,
      note: document.getElementById('fateNote').textContent, previewReady: S.previewReady, status: document.getElementById('previewStatus').textContent,
      summary: document.getElementById('statMeta').textContent
    };
  });
  check('wardrobe rolled and ready', w1.rolling === false && w1.race && w1.race === w1.cat && w1.doneDisabled === false && w1.rerollDisabled === false && /Your calling is not chosen here/.test(w1.note), { race: w1.race, note: w1.note });
  check('preview ready', w1.previewReady === true && w1.status === '', { previewReady: w1.previewReady, status: w1.status });
  await page.screenshot({ path: SHOTS + '/menu-wardrobe-rolled.png' });

  // reroll
  // the Race section lives in its own accordion
  await ev(() => { const d = document.getElementById('secRace'); if (!d.open) d.querySelector('summary').click(); });
  await wait(250);
  await page.click('#reroll');
  await wait(100);
  check('reroll busy', await ev(() => window.vaelwyn.state.raceRolling === true && document.getElementById('wardrobeDone').disabled === true && document.getElementById('reroll').disabled === true));
  await page.waitForFunction(() => !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 20000 });
  w1 = await ev(() => ({ rolling: window.vaelwyn.state.raceRolling, race: window.vaelwyn.state.look.race, cat: document.getElementById('raceCard').dataset.race, doneDisabled: document.getElementById('wardrobeDone').disabled, rerollDisabled: document.getElementById('reroll').disabled }));
  check('reroll done', w1.rolling === false && w1.race === w1.cat && !w1.doneDisabled && !w1.rerollDisabled, w1);

  // look edits: body, clothes, hair, hair colour and a staff
  await page.click('#genderPick button[data-gender="female"]');
  await wait(500);
  const g = await ev(() => ({ gender: window.vaelwyn.state.look.gender, beardHidden: document.getElementById('facialGroup').hidden, hairs: Array.from(document.querySelectorAll('#hairPick button')).map((b) => b.dataset.hair), status: document.getElementById('previewStatus').textContent }));
  check('gender female + facial hair hidden', g.gender === 'female' && g.beardHidden === true, { hairs: g.hairs, status: g.status });
  await ev(() => { const d = document.getElementById('secClothes'); if (!d.open) d.querySelector('summary').click(); });
  await wait(250);
  await page.click('#clothesPick [data-cloth-slot="top"][data-cloth="peasant_tunic"]');
  await wait(400);
  const mixOutfit = await ev(() => { const S = window.vaelwyn.state; return { outfit: S.look.outfit, parts: window.VaelwynProgression.rigParts(S.look) }; });
  check('one peasant piece among ranger pieces keeps the ranger rig', mixOutfit.outfit === 'modular' && mixOutfit.parts.peasantBody === true && mixOutfit.parts.rangerLegs === true && mixOutfit.parts.rangerFeet === true, mixOutfit);
  await page.click('#clothesPick [data-cloth-slot="trousers"][data-cloth="peasant_trousers"]');
  await wait(300);
  await page.click('#clothesPick [data-cloth-slot="boots"][data-cloth="peasant_shoes"]');
  await wait(500);
  await page.click('#clothesPick [data-cloth-slot="gloves"][data-cloth="none"]');
  await wait(700);
  await ev(() => { const b = Array.from(document.querySelectorAll('#hairPick button')).find((x) => x.dataset.hair === 'long') || document.querySelector('#hairPick button'); b.click(); });
  await wait(500);
  await page.click('#tintPick button[data-tint="5"]');
  await wait(400);
  await page.click('#weaponCat button[data-cat="wizard_staffs"]');
  await wait(700);
  const look = await ev(() => { const S = window.vaelwyn.state; return { look: Object.assign({}, S.look, { race: undefined }), weaponOpts: Array.from(document.querySelectorAll('#weaponPick button')).map((b) => b.dataset.weapon), previewWeapon: S.previewWeapon, previewReady: S.previewReady, status: document.getElementById('previewStatus').textContent, catSel: document.querySelector('#weaponCat button.sel') && document.querySelector('#weaponCat button.sel').dataset.cat, cats: Array.from(document.querySelectorAll('#weaponCat button')).map((b) => b.dataset.cat), peasantSel: document.getElementById('clothesPick').querySelector('[data-cloth-slot="top"][data-cloth="peasant_tunic"]').classList.contains('sel'), parts: window.VaelwynProgression.rigParts(S.look), ownsStaff: window.VaelwynProgression.weaponOwned(S.look, 'staff_crystal') }; });
  check('look edits applied', look.look.gender === 'female' && look.look.outfit === 'modular' && look.look.clothes.top === 'peasant_tunic' && look.look.clothes.trousers === 'peasant_trousers' && look.look.clothes.boots === 'peasant_shoes' && look.look.clothes.gloves === 'none' && look.peasantSel && look.look.hair !== 'short' && look.look.tint === 5 && look.look.hairTint === '#8d8a83' && look.look.weapon === '' && look.ownsStaff === false && look.previewWeapon === 'staff_crystal' && look.weaponOpts.includes('staff_crystal') && look.weaponOpts[0] === 'staff_crystal' && look.cats.join(',') === 'swords,axes,hammers,polearms,bows,fighting_staffs,wizard_staffs,wands,daggers,shields,fists' && look.catSel === 'wizard_staffs' && look.previewReady === true && look.parts.peasantBody && look.parts.baseFeet === false, look);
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
  await wait(250);
  const opt0 = await ev(() => ({
    screen: window.vaelwyn.state.screen,
    cols: Array.from(document.querySelectorAll('#optionsMenu .optCol')).map((c) => Array.from(c.querySelectorAll('button')).map((b) => b.id.replace('optMenu-', '') + (b.disabled ? '(x)' : '')).join(',')),
    labels: Array.from(document.querySelectorAll('#optionsMenu button span')).map((b) => b.textContent),
    chatDisabled: document.getElementById('optMenu-chat').disabled,
    pageHidden: document.getElementById('optionsPage').hidden,
    mainHidden: document.getElementById('optionsMain').hidden,
    title: document.getElementById('optionsTitle').textContent,
    done: document.getElementById('optionsDone').textContent
  }));
  check('options main: two centred columns, chat disabled', opt0.screen === 'options' && opt0.cols.length === 2 && opt0.cols[0] === 'skin,video,language,accessibility' && opt0.cols[1] === 'sound,controls,chat(x)' && opt0.chatDisabled && opt0.pageHidden && !opt0.mainHidden && opt0.title === 'Options' && opt0.done === 'Done' && opt0.labels.join('|') === 'Skin Customisation|Video Settings|Language|Accessibility|Music & Sounds|Controls|Chat Settings', opt0);
  await page.screenshot({ path: SHOTS + '/menu-options.png' });

  // Skin Customisation opens the wardrobe and Back returns to Options
  await page.click('#optMenu-skin');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe', {}, { timeout: 10000 });
  await wait(300);
  const skinW = await ev(() => ({ ret: window.vaelwyn.state.wardrobeReturn, saved: !document.getElementById('savedRaceNote').hidden, rerollHidden: document.getElementById('reroll').hidden, note: document.getElementById('wardrobeNote').textContent.slice(0, 30) }));
  check('options Skin Customisation opens the wardrobe', skinW.ret === 'options' && skinW.saved === false && skinW.rerollHidden === false && /Nothing is locked in yet/.test(skinW.note), skinW);
  await page.click('#wardrobeBack');
  await wait(300);
  const backOpt = await ev(() => ({ screen: window.vaelwyn.state.screen, page: window.vaelwyn.state.optionsPage, mainHidden: document.getElementById('optionsMain').hidden, pageHidden: document.getElementById('optionsPage').hidden }));
  check('wardrobe Back returns to Options main', backOpt.screen === 'options' && backOpt.page === 'main' && !backOpt.mainHidden && backOpt.pageHidden, backOpt);

  // Video Settings submenu: every video control lives on its own page with Done at the bottom
  await page.click('#optMenu-video');
  await wait(250);
  const optV = await ev(() => ({
    screen: window.vaelwyn.state.screen, page: window.vaelwyn.state.optionsPage, title: document.getElementById('optionsTitle').textContent,
    rows: Array.from(document.querySelectorAll('#optionsList .optRow')).map((r) => r.dataset.option), sections: Array.from(document.querySelectorAll('#optionsList .optSection')).map((r) => r.textContent),
    quality: document.querySelector('[data-choice="quality"]').textContent, render: document.querySelector('[data-choice="render"]').textContent,
    res: document.querySelector('input[data-opt="resolution"]').value, done: document.getElementById('optionsDone').textContent, back: document.getElementById('optionsBack').textContent.trim(),
    mainHidden: document.getElementById('optionsMain').hidden, pageHidden: document.getElementById('optionsPage').hidden
  }));
  check('options video page rows', optV.screen === 'options' && optV.page === 'video' && optV.title === 'Video Settings' && optV.rows.join(',') === 'quality,resolution,render,shadows,foliage,vfx,fov' && optV.quality === 'Medium' && optV.done === 'Done' && /Back/.test(optV.back) && optV.mainHidden && !optV.pageHidden, optV);
  await page.screenshot({ path: SHOTS + '/menu-options-video.png' });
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

  // Back from a submenu returns to the main two-column page (without leaving Options)
  await page.click('#optionsBack');
  await wait(250);
  const optBack = await ev(() => ({ screen: window.vaelwyn.state.screen, page: window.vaelwyn.state.optionsPage, mainHidden: document.getElementById('optionsMain').hidden, pageHidden: document.getElementById('optionsPage').hidden, title: document.getElementById('optionsTitle').textContent }));
  check('options Back from submenu returns to main', optBack.screen === 'options' && optBack.page === 'main' && !optBack.mainHidden && optBack.pageHidden && optBack.title === 'Options', optBack);

  // Language page: EN -> PT re-renders the menu and this page in Portuguese
  await page.click('#optMenu-language');
  await wait(250);
  const langPage = await ev(() => ({ title: document.getElementById('optionsTitle').textContent, lang: document.querySelector('[data-choice="lang"]').textContent, rows: Array.from(document.querySelectorAll('#optionsList .optRow')).map((r) => r.dataset.option) }));
  check('language page', langPage.title === 'Language' && langPage.lang === 'English' && langPage.rows.join(',') === 'lang', langPage);
  await page.click('[data-choice="lang"]');
  await wait(250);
  const pt = await ev(() => ({ lang: window.vaelwyn.settings().lang, i18n: window.vaelwyn.i18n.getLang(), page: window.vaelwyn.state.optionsPage, h2: document.getElementById('optionsTitle').textContent, langBtn: document.querySelector('[data-choice="lang"]').textContent, done: document.getElementById('optionsDone').textContent, reset: document.getElementById('optionsReset').textContent, back: document.getElementById('optionsBack').textContent.trim() }));
  check('language PT applied on options screen', pt.lang === 'pt' && pt.i18n === 'pt' && pt.page === 'language' && pt.h2 === 'Idioma' && pt.langBtn === 'Português' && pt.done === 'Concluir' && /Voltar/.test(pt.back), pt);
  await page.click('#optionsBack');
  await wait(250);
  const ptMenu = await ev(() => ({ cols: Array.from(document.querySelectorAll('#optionsMenu .optCol')).map((c) => Array.from(c.querySelectorAll('button')).map((b) => b.id.replace('optMenu-', '') + (b.disabled ? '(x)' : '')).join(',')), labels: Array.from(document.querySelectorAll('#optionsMenu button span')).map((b) => b.textContent), h2: document.getElementById('optionsTitle').textContent, chat: document.getElementById('optMenu-chat').disabled }));
  check('main options page translated (PT) with same layout', ptMenu.h2 === 'Opções' && ptMenu.cols.join('|') === 'skin,video,language,accessibility|sound,controls,chat(x)' && ptMenu.labels.includes('Personalização do viajante') && ptMenu.labels.includes('Configurações de vídeo') && ptMenu.labels.includes('Música e sons') && ptMenu.chat, ptMenu);
  await page.screenshot({ path: SHOTS + '/menu-options-pt.png' });
  await page.click('#optionsReset');
  await wait(250);
  const rst = await ev(() => ({ s: Object.assign({}, window.vaelwyn.settings()), page: window.vaelwyn.state.optionsPage }));
  check('options reset keeps language', rst.s.quality === 1 && rst.s.resolution === 100 && rst.s.render === 2 && rst.s.fov === 68 && rst.s.sens === 100 && rst.s.master === 80 && rst.s.sfx === 80 && rst.s.ambience === 60 && rst.s.lang === 'pt', { q: rst.s.quality, res: rst.s.resolution, r: rst.s.render, fov: rst.s.fov, lang: rst.s.lang });
  // back to EN via language button
  await page.click('#optMenu-language');
  await wait(200);
  await page.click('[data-choice="lang"]');
  await wait(200);
  check('language back to EN', await ev(() => window.vaelwyn.settings().lang === 'en' && document.getElementById('optionsTitle').textContent === 'Language' && document.getElementById('optionsDone').textContent === 'Done'));
  // Done closes Options from any submenu
  await page.click('#optionsDone');
  await wait(250);
  check('options Done closes to title', await ev(() => window.vaelwyn.state.screen === 'title' && document.getElementById('menu').classList.contains('on') && window.vaelwyn.state.optionsPage === 'main'));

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
  // nothing was saved yet, so Singleplayer opens the wardrobe again with the look kept
  await page.click('#btnSingle');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe' && !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 30000 });
  await wait(500);
  const w2 = await ev(() => ({ race: window.vaelwyn.state.look.race, gender: window.vaelwyn.state.look.gender, top: window.vaelwyn.state.look.clothes.top, rolling: window.vaelwyn.state.raceRolling, rerollHidden: document.getElementById('reroll').hidden, savedHidden: document.getElementById('savedRaceNote').hidden, done: !document.getElementById('wardrobeDone').disabled }));
  check('wardrobe re-open keeps look & race (still unsaved)', w2.rolling === false && w2.gender === 'female' && w2.top === 'peasant_tunic' && w2.rerollHidden === false && w2.savedHidden === true && w2.done === true, w2);
  await page.fill('#charName', 'Aerin');
  await page.click('#wardrobeDone');
  await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
  if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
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
  check('game entered with wardrobe look', g1.screen === '__game' && g1.ready && g1.started && g1.race === w2.race && g1.name === 'Aerin' && g1.cls === null && g1.look.g === 'female' && g1.look.o === 'modular' && g1.model === true && g1.draws > 100 && g1.hudOn && !g1.menuOn && g1.autoRender === true, g1);
  await page.screenshot({ path: SHOTS + '/menu-entered-world.png' });

  // walk + jump (audio & stats)
  const walkT0 = await ev(() => Date.now());
  await page.keyboard.down('KeyW');
  await wait(900);
  await page.keyboard.press('Space');
  await wait(500);
  await page.keyboard.up('KeyW');
  await wait(700);
  const walk = await ev((t0) => { const S = window.vaelwyn.state; return { walked: S.stats.walked, y: S.player.position.y, z: S.player.position.z, pos: S.player.position, audio: window.vaelwyn.audio.count(), played: window.vaelwyn.audio.state.log.filter((l) => l.t >= t0).map((l) => l.key) }; }, walkT0);
  check('walking + footsteps + jump', walk.walked > 1.5 && walk.played.includes('jump') && walk.played.filter((k) => /^step/.test(k)).length > 1, { walked: walk.walked && +walk.walked.toFixed(2), played: walk.played });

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
  // weaving closes the panel by itself and leaves us on the road
  check('weave panel closes after weaving', await ev(() => window.vaelwyn.state.panel === null && !document.getElementById('weave').classList.contains('open') && window.vaelwyn.state.screen === '__game'));

  // options in game: O opens the two-column Options, Language submenu -> PT, Video submenu render distance, Done
  await page.keyboard.press('KeyO');
  await wait(300);
  const og = await ev(() => ({ screen: window.vaelwyn.state.screen, inGame: window.vaelwyn.state.optionsInGame, ret: window.vaelwyn.state.optionsReturn, page: window.vaelwyn.state.optionsPage, menuOn: document.getElementById('menu').classList.contains('on'), autoRender: window.vaelwyn.state.app.autoRender }));
  check('in-game options opens on the main page', og.screen === 'options' && og.inGame === true && og.ret === '__game' && og.page === 'main' && og.menuOn, og);
  // language -> PT while in game
  await page.click('#optMenu-language');
  await wait(200);
  await page.click('[data-choice="lang"]');
  await wait(400);
  const ogPt = await ev(() => { const S = window.vaelwyn.state; return { lang: window.vaelwyn.settings().lang, h2: document.getElementById('optionsTitle').textContent, badge: document.getElementById('charBadge').textContent }; });
  check('in-game language PT rebuilds HUD', ogPt.lang === 'pt' && ogPt.h2 === 'Idioma' && /Arquimago|Conjurador/.test(ogPt.badge), ogPt);
  await page.screenshot({ path: SHOTS + '/menu-ingame-options-pt.png' });
  // render distance lives on the video page: back to main, open Video, 2 -> 3 -> 1
  await page.click('#optionsBack');
  await wait(200);
  await page.click('#optMenu-video');
  await wait(200);
  await page.click('[data-choice="render"]');
  await wait(80);
  await page.click('[data-choice="render"]');
  await wait(120);
  check('render distance now 1', await ev(() => window.vaelwyn.settings().render === 1), await ev(() => window.vaelwyn.settings().render));
  // back to EN: back to main, Language, toggle
  await page.click('#optionsBack');
  await wait(200);
  await page.click('#optMenu-language');
  await wait(200);
  await page.click('[data-choice="lang"]');
  await wait(300);
  check('in-game language back to EN', await ev(() => window.vaelwyn.settings().lang === 'en'));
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

  // Escape opens the pause overlay (world keeps ticking); Escape again returns to the game
  await page.keyboard.press('Escape');
  await wait(300);
  const pause = await ev(() => ({ screen: window.vaelwyn.state.screen, on: document.getElementById('screen-pause').classList.contains('active'), autoRender: window.vaelwyn.state.app.autoRender, optionsInGame: window.vaelwyn.state.optionsInGame, place: document.getElementById('pausePlace').textContent, buttons: ['pauseResume', 'pauseOptions', 'pauseQuit'].map((id) => document.getElementById(id).textContent.trim()), worldBuilt: !!(window.vaelwyn.state.world && window.vaelwyn.state.render) }));
  check('Esc opens the pause menu', pause.screen === 'pause' && pause.on && pause.autoRender === true && !pause.optionsInGame && pause.buttons[0] === 'Back to Game' && pause.buttons[1] === 'Options' && pause.buttons[2] === 'Save and Quit to Title' && pause.worldBuilt, pause);
  await page.keyboard.press('Escape');
  await wait(350);
  check('Esc again resumes the game', await ev(() => window.vaelwyn.state.screen === '__game' && !document.getElementById('screen-pause').classList.contains('active')));

  // ------------------------------------------------------------ reload: saved traveller
  // put the traveller somewhere specific in third person with spent vitals so
  // the reload can prove position, facing, camera, health, mana and spell survive
  const before = await ev(() => {
    const S = window.vaelwyn.state;
    window.vaelwyn.teleport(54.25, -38.5);
    S.yaw = 33; S.pitch = -14;
    S.mode = 'tps';
    S.caster.health = Math.max(20, Math.round(S.mods.maxHealth) - 17);
    S.caster.mana = Math.max(5, Math.round(S.mods.maxMana) - 23);
    return {
      race: S.progress.race, cls: S.progress.cls, points: S.progress.points, name: S.progress.name,
      look: JSON.parse(JSON.stringify(S.look)), ach: Object.keys(S.achievements).length,
      x: S.player.position.x, z: S.player.position.z, yaw: S.yaw, pitch: S.pitch, mode: S.mode,
      hp: S.caster.health, mana: S.caster.mana, maxHp: S.mods.maxHealth, maxMana: S.mods.maxMana,
      woven: S.woven && S.woven.id, active: S.active, waypoints: (S.waypoints || []).slice()
    };
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
  if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
  await wait(300);
  const stored = await ev(() => { try { return JSON.parse(localStorage.getItem('vaelwyn.save.v1')); } catch (e) { return null; } });
  check('save on reload holds position, facing, camera, vitals and spell', stored && stored.player && Math.abs(stored.player.x - 54.25) < 0.05 && Math.abs(stored.player.z + 38.5) < 0.05 && Math.abs(stored.player.yaw - 33) < 0.2 && Math.abs(stored.player.pitch + 14) < 0.2 && stored.player.mode === 'tps' && stored.vitals && Math.abs(stored.vitals.hp - Math.round(before.hp * 10) / 10) < 1 && stored.spell && stored.spell.wovenFrom && stored.spell.wovenFrom.length === 2 && stored.spell.active === before.active, { player: stored && stored.player, vitals: stored && stored.vitals, spell: stored && stored.spell });
  // Singleplayer with a saved traveller goes straight onto the road (no wardrobe)
  await page.click('#btnSingle');
  await wait(300);
  const straight = await ev(() => ({ screen: window.vaelwyn.state.screen, wardrobeOpen: document.getElementById('screen-wardrobe').classList.contains('active'), hasSave: window.vaelwyn.state.hasSave }));
  check('Singleplayer with a saved traveller skips the wardrobe', straight.hasSave === true && straight.wardrobeOpen === false && straight.screen !== 'wardrobe', straight);
  await page.waitForFunction(() => window.vaelwynReady || window.vaelwynError, {}, { timeout: 240000 });
  if (await ev(() => window.vaelwynError)) throw Error(await ev(() => window.vaelwynError));
  await wait(1200);
  const cont = await ev(() => { const S = window.vaelwyn.state; return { race: S.progress.race, cls: S.progress.cls, points: S.progress.points, arc1: !!S.progress.allocated['arc-1'], arc2: !!S.progress.allocated['arc-2'], name: S.progress.name, draws: S.app.stats.drawCalls.total, look: { g: S.look.gender, o: S.look.outfit, w: S.look.weapon, top: S.look.clothes.top }, ach: Object.keys(S.achievements).length, badge: document.getElementById('charBadge').textContent, x: S.player.position.x, z: S.player.position.z, yaw: S.yaw, pitch: S.pitch, mode: S.mode, view: window.vaelwyn.settings().view, body: !!(S.body && S.body.enabled), model: !!S.model, hp: S.caster.health, mana: S.caster.mana, woven: S.woven && S.woven.id, active: S.active, slotWoven: !!(S.slots[S.active] && S.slots[S.active].kind === 'woven') }; });
  check('saved traveller restores progress & look', cont.race === before.race && cont.cls === 'archmage' && cont.points === before.points && cont.arc1 && cont.arc2 && cont.name === before.name && cont.draws > 100 && cont.look.g === before.look.gender && cont.look.o === before.look.outfit && cont.look.w === before.look.weapon && cont.look.top === before.look.clothes.top && cont.ach >= before.ach, { cls: cont.cls, pts: cont.points, draws: cont.draws, look: cont.look, ach: cont.ach });
  check('saved traveller resumes at the same spot, facing, camera, vitals and spell', Math.hypot(cont.x - before.x, cont.z - before.z) < 1.5 && Math.abs(cont.yaw - before.yaw) < 1 && Math.abs(cont.pitch - before.pitch) < 1 && cont.mode === 'tps' && cont.view === 'third' && cont.model && cont.body && cont.hp <= before.hp + 10 && cont.hp >= before.hp - 2 && cont.mana >= before.mana - 2 && cont.mana <= before.mana + 8 && cont.woven === before.woven && cont.active === before.active && cont.slotWoven, { pos: [cont.x, cont.z], want: [before.x, before.z], yaw: cont.yaw, mode: cont.mode, hp: [before.hp, cont.hp], mana: [before.mana, cont.mana], woven: [before.woven, cont.woven], active: [before.active, cont.active] });

  // exit to title and open the title Wardrobe directly: saved traveller, reroll still open for testing, edits save back to title
  await ev(() => window.vaelwyn.exitToTitle());
  await wait(400);
  check('exit to title', await ev(() => window.vaelwyn.state.screen === 'title' && window.vaelwyn.state.started === false));
  await page.click('#btnWardrobe');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe', {}, { timeout: 10000 });
  await wait(700);
  const wb = await ev(() => ({ screen: window.vaelwyn.state.screen, ret: window.vaelwyn.state.wardrobeReturn, saved: !document.getElementById('savedRaceNote').hidden, savedText: document.getElementById('savedRaceNote').textContent, rerollHidden: document.getElementById('reroll').hidden, rerollDisplay: document.getElementById('reroll').style.display, note: document.getElementById('wardrobeNote').textContent, name: document.getElementById('charName').value, hasFresh: !!document.getElementById('fresh'), hasEnter: !!document.getElementById('enter'), done: document.getElementById('wardrobeDone').textContent, race: window.vaelwyn.state.look.race, meta: Array.from(document.querySelectorAll('#statMeta > div')).map((d) => d.textContent) }));
  check('title Wardrobe on saved traveller: reroll kept open for testing, saved note, name restored', wb.screen === 'wardrobe' && wb.ret === 'title' && wb.saved === true && /testing/.test(wb.savedText) && wb.rerollHidden === false && wb.rerollDisplay !== 'none' && wb.hasFresh === false && wb.hasEnter === false && /^Saved traveller — Aerin,/.test(wb.note) && wb.name === 'Aerin' && wb.done === 'Save & Done' && wb.race === before.race && /^Calling/.test(wb.meta[1]) && wb.meta[1].length > 7, wb);

  // reroll the saved traveller: one roll, then Back discards it
  await ev(() => { const d = document.getElementById('secRace'); if (!d.open) d.querySelector('summary').click(); });
  await wait(200);
  const rerollSaved = async () => {
    await page.click('#reroll');
    await page.waitForFunction(() => window.vaelwyn.state.raceRolling === true, {}, { timeout: 10000 });
    await page.waitForFunction(() => !window.vaelwyn.state.raceRolling && !document.getElementById('wardrobeDone').disabled, {}, { timeout: 20000 });
    return ev(() => ({ race: window.vaelwyn.state.look.race, cat: document.getElementById('raceCard').dataset.race, progRace: window.vaelwyn.state.progress.race, metaRace: document.querySelector('#statMeta > div b').textContent }));
  };
  let rr1 = await rerollSaved();
  // a fair roll can land back on the saved race; roll again until it changes
  for (let tries = 0; tries < 8 && rr1.race === before.race; tries++) rr1 = await rerollSaved();
  check('reroll works on a saved traveller (card + stats follow the roll)', rr1.race && rr1.race === rr1.cat && rr1.race !== before.race && rr1.metaRace.length > 2, rr1);
  await page.click('#wardrobeBack');
  await wait(400);
  const afterBack = await ev(() => ({ screen: window.vaelwyn.state.screen, lookRace: window.vaelwyn.state.look.race, progRace: window.vaelwyn.state.progress.race }));
  check('Back discards an uncommitted reroll', afterBack.screen === 'title' && afterBack.lookRace === before.race && afterBack.progRace === before.race, afterBack);

  // open again, reroll and Save & Done: the new race replaces the saved one
  await page.click('#btnWardrobe');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe', {}, { timeout: 10000 });
  await wait(400);
  await ev(() => { const d = document.getElementById('secRace'); if (!d.open) d.querySelector('summary').click(); });
  await wait(150);
  const rr2 = await rerollSaved();
  await page.click('#wardrobeDone');
  await wait(400);
  const committed = await ev(() => {
    const S = window.vaelwyn.state;
    let sv = null; try { sv = JSON.parse(localStorage.getItem('vaelwyn.save.v1')); } catch (e) {}
    return { screen: S.screen, race: S.progress.race, lookRace: S.look.race, savedRace: sv && sv.progress && sv.progress.race };
  });
  check('Save & Done commits the rerolled race to the save', committed.screen === 'title' && rr2.race && committed.race === rr2.race && committed.lookRace === rr2.race && committed.savedRace === rr2.race, { rolled: rr2.race, committed });
  before.race = committed.race;

  // reopen for the belt check below
  await page.click('#btnWardrobe');
  await page.waitForFunction(() => window.vaelwyn.state.screen === 'wardrobe', {}, { timeout: 10000 });
  await wait(400);
  await page.screenshot({ path: SHOTS + '/menu-wardrobe-saved.png' });
  await wait(500);
  await page.screenshot({ path: SHOTS + '/menu-wardrobe-saved.png' });

  // equip a belt, Save & Done: persists and returns to the title (does not start the world)
  await ev(() => { const d = document.getElementById('secAcc'); if (!d.open) d.querySelector('summary').click(); });
  await wait(250);
  const beltLocked = await ev(() => ({ rangerBelt: document.querySelector('#accPick [data-acc-slot="belt"][data-acc="ranger_belt"]').disabled, studded: document.querySelector('#accPick [data-acc-slot="belt"][data-acc="studded_belt"]').disabled }));
  check('accessories: ranger belt unlocked, finer belts still locked', beltLocked.rangerBelt === false && beltLocked.studded === true, beltLocked);
  await page.click('#accPick [data-acc-slot="belt"][data-acc="ranger_belt"]');
  await wait(250);
  await page.click('#wardrobeDone');
  await wait(350);
  const savedW = await ev(() => {
    const S = window.vaelwyn.state;
    let saved = null; try { saved = JSON.parse(localStorage.getItem('vaelwyn.save.v1')); } catch (e) {}
    return { screen: S.screen, started: S.started, belt: S.look.accessories.belt, savedBelt: saved && saved.look && saved.look.accessories && saved.look.accessories.belt };
  });
  check('Save & Done in title Wardrobe saves and returns to title', savedW.screen === 'title' && savedW.started === false && savedW.belt === 'ranger_belt' && savedW.savedBelt === 'ranger_belt', savedW);

  // the saved look survives a reload
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.vaelwynBooted || window.vaelwynError, {}, { timeout: 240000 });
  await wait(300);
  const persisted = await ev(() => ({ belt: window.vaelwyn.state.look.accessories.belt, hasSave: window.vaelwyn.state.hasSave, race: window.vaelwyn.state.look.race, name: window.vaelwyn.state.charName, top: window.vaelwyn.state.look.clothes.top }));
  check('look saved from title Wardrobe survives reload', persisted.belt === 'ranger_belt' && persisted.hasSave === true && persisted.race === before.race && persisted.name === 'Aerin' && persisted.top === 'peasant_tunic', persisted);

  console.log('ERRORS', errs.length ? errs.slice(0, 15) : 'none');
  console.log('RESULT fails=' + fails);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
