/* Test Bench — a local-only developer overlay for reviewing candidate assets and
 * auditioning spell choreography. It switches on only with ?test=1; asset
 * previews remain local-only, while game-world summon tools can be used on the live build.
 * Candidate meshes and textures come from test-assets/lab/ (untracked, never
 * published): the manifest lists GLBs, their source texture, display unit and
 * optional rotation. Nothing here writes game data. */
(function () {
  'use strict';
  var qs = new URLSearchParams(location.search);
  var host = location.hostname;
  var local = host === '127.0.0.1' || host === 'localhost';
  if (!local && qs.get('test') !== '1') return;

  var pc = window.pc;
  var V = null, S = null, app = null;
  var open = false, tab = 'spells', syncTime = function () {};
  var built = false;
  var styleEl, toggleEl, panelEl, spellGrid, spellStatus, assetList, assetStatus, cycleBtn, slowBtn, besideBtn, benchBtn;
  var filterRow, pendingBtn, tryBtn, summonList, summonSearch, summonStatus, flightBtn, syncFlightBtn;
  var tryOn = false, curFit = null, curStatusBase = '', holderScaled = false;
  var cycling = false, cycleIdx = 0, lastActive = 0, lastCastAt = 0, slow = false;
  var spells = [];
  var manifestP = null, manifest = null, catalog = null, catalogP = null;
  var filterCat = 'all', showPending = false, curEntry = null;
  var CAT_ORDER = ['headwear', 'cloak', 'top', 'trousers', 'legwear', 'shoes', 'gloves', 'bracers', 'armour', 'belt', 'bag', 'jewellery', 'accessory', 'food', 'weapon', 'shield', 'rig', 'material'];
  var loaded = {}, texCache = {};
  var holder = null, inner = null, curItem = null, curInfo = null, spinT = 0, beside = false, showSeq = 0;
  var lastUi = 0, wasInGame = false;

  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function inGame() { return !!(S && S.screen === '__game' && S.ready && S.started); }

  // ------------------------------------------------------------------ DOM
  var CSS = [
    '#tbToggle{position:fixed;right:20px;bottom:16px;z-index:60;display:none;background:rgba(10,14,16,.82);color:#d6ccb2;',
    '  border:1px solid rgba(201,164,76,.45);border-radius:20px;padding:5px 14px;font:600 11px/1.2 -apple-system,system-ui,sans-serif;',
    '  letter-spacing:.12em;text-transform:uppercase;cursor:pointer;backdrop-filter:blur(6px)}',
    '#tbToggle:hover{background:rgba(31,59,69,.9);color:#fff}',
    '#tbPanel{position:fixed;left:20px;top:104px;z-index:61;width:308px;max-height:calc(100vh - 250px);display:none;flex-direction:column;',
    '  background:rgba(9,13,15,.88);border:1px solid rgba(201,164,76,.35);border-radius:8px;color:#cfd8dc;',
    '  font:12px/1.35 -apple-system,system-ui,sans-serif;backdrop-filter:blur(8px);box-shadow:0 18px 44px rgba(0,0,0,.55);overflow:hidden}',
    '#tbPanel.on{display:flex}',
    '.tbHead{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid rgba(201,164,76,.2);background:rgba(201,164,76,.07)}',
    '.tbHead b{flex:1;font-weight:600;font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#e6d9b8}',
    '.tbHead span{font-size:10px;color:#8b979c;letter-spacing:.04em}',
    '.tbHead button{background:none;border:1px solid rgba(255,255,255,.14);color:#aab7bc;border-radius:4px;width:22px;height:22px;cursor:pointer;font-size:13px;line-height:1}',
    '.tbTabs{display:flex;gap:2px;padding:6px 8px 0}',
    '.tbTabs button{flex:1;background:rgba(255,255,255,.04);border:1px solid transparent;border-bottom:0;color:#9fb0b7;padding:5px 0;',
    '  border-radius:5px 5px 0 0;cursor:pointer;font:600 10.5px/1 -apple-system,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase}',
    '.tbTabs button.on{background:rgba(31,59,69,.55);border-color:rgba(201,164,76,.3);color:#fbf3de}',
    '.tbBody{padding:8px;overflow:auto;display:none;flex-direction:column;gap:7px}',
    '.tbBody.on{display:flex}',
    '.tbBody>*{flex-shrink:0}',
    '.tbGrid{display:grid;grid-template-columns:1fr 1fr;gap:4px}',
    '.tbGrid button{background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.08);color:#d5dfe3;border-radius:4px;',
    '  padding:5px 7px;text-align:left;cursor:pointer;font:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.tbGrid button:hover{background:rgba(31,59,69,.5)}',
    '.tbGrid button.on{background:rgba(201,164,76,.22);border-color:rgba(201,164,76,.6);color:#fff}',
    '.tbRow{display:flex;gap:5px;flex-wrap:wrap;align-items:center}',
    '.tbBtn{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);color:#d5dfe3;border-radius:4px;padding:4px 9px;',
    '  cursor:pointer;font:inherit;font-size:11px}',
    '.tbBtn:hover{background:rgba(31,59,69,.55)}',
    '.tbBtn.on{background:rgba(201,164,76,.25);border-color:rgba(201,164,76,.65);color:#fff}',
    '.tbBtn.primary{background:rgba(201,164,76,.2);border-color:rgba(201,164,76,.5);color:#f6e8c2}',
    '.tbNote{font-size:10.5px;color:#8b979c;line-height:1.4}',
    '.tbRead{background:rgba(0,0,0,.32);border:1px solid rgba(255,255,255,.07);border-radius:5px;padding:6px 8px;white-space:pre-wrap;',
    '  font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;color:#cfe3ea;min-height:34px}',
    '.tbPhase{display:flex;gap:2px;height:5px;border-radius:3px;overflow:hidden;background:rgba(255,255,255,.07)}',
    '.tbPhase i{display:block;height:100%;background:#4d6b78}',
    '.tbPhase i.rel{background:#c9a44c}.tbPhase i.rec{background:#5c8a63}',
    '.tbList{display:flex;flex-direction:column;gap:3px;max-height:220px;overflow:auto}',
    '.tbList button{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);color:#d5dfe3;border-radius:4px;',
    '  padding:4px 8px;text-align:left;cursor:pointer;font:inherit;display:flex;justify-content:space-between;gap:8px}',
    '.tbList button:hover{background:rgba(31,59,69,.5)}',
    '.tbList button.on{background:rgba(201,164,76,.22);border-color:rgba(201,164,76,.6);color:#fff}',
    '.tbList button.pending{opacity:.72;border-style:dashed}',
    '.tbList button.pending.on{background:rgba(120,120,130,.28);border-color:rgba(180,190,200,.55)}',
    '.tbList button small{color:#83939a;font-size:10px;white-space:nowrap}',
    '.tbBtn.sm{padding:2px 7px;font-size:10px}',
    '.tbLink{color:#d9c27c;font-size:11px;text-decoration:underline;cursor:pointer}'
  ].join('\n');

  function build() {
    if (built) return;
    built = true;
    styleEl = mk('style'); styleEl.textContent = CSS; document.head.appendChild(styleEl);

    toggleEl = mk('button', null, 'Test Bench · T'); toggleEl.id = 'tbToggle'; toggleEl.type = 'button';
    toggleEl.onclick = function () { setOpen(!open); };
    document.body.appendChild(toggleEl);

    panelEl = mk('div'); panelEl.id = 'tbPanel';
    var head = mk('div', 'tbHead');
    head.appendChild(mk('b', null, 'Test Bench'));
    head.appendChild(mk('span', null, 'test mode'));
    var x = mk('button', null, '×'); x.title = 'Close (T)'; x.onclick = function () { setOpen(false); };
    head.appendChild(x);
    panelEl.appendChild(head);

    var tabs = mk('div', 'tbTabs');
    var tSp = mk('button', 'on', 'Spells'), tAs = mk('button', null, 'Assets');
    tSp.onclick = function () { setTab('spells'); };
    tAs.onclick = function () { setTab('assets'); };
    tabs.appendChild(tSp); if (local) tabs.appendChild(tAs);
    var tWorld = mk('button', null, 'Travel');
    tWorld.onclick = function () { setTab('travel'); };
    tabs.appendChild(tWorld);
    var tSummon = mk('button', null, 'Summon');
    tSummon.onclick = function () { setTab('summon'); };
    tabs.appendChild(tSummon);
    var tTime = mk('button', null, 'Time');
    tTime.onclick = function () { setTab('time'); };
    tabs.appendChild(tTime);
    panelEl.appendChild(tabs);

    // ---- spells ----
    var bodySp = mk('div', 'tbBody on'); bodySp.dataset.tab = 'spells';
    spellGrid = mk('div', 'tbGrid'); bodySp.appendChild(spellGrid);
    var row = mk('div', 'tbRow');
    cycleBtn = mk('button', 'tbBtn primary', 'Cycle all'); cycleBtn.type = 'button';
    cycleBtn.onclick = function () { cycling = !cycling; cycleIdx = 0; cycleBtn.classList.toggle('on', cycling); cycleBtn.textContent = cycling ? 'Stop cycle' : 'Cycle all'; if (cycling) { lastActive = 0; lastCastAt = 0; } };
    slowBtn = mk('button', 'tbBtn', 'Slow ×0.35'); slowBtn.type = 'button';
    slowBtn.onclick = function () { slow = !slow; S.testSlow = slow ? 0.35 : 1; slowBtn.classList.toggle('on', slow); };
    row.appendChild(cycleBtn); row.appendChild(slowBtn);
    bodySp.appendChild(row);
    spellStatus = mk('div', 'tbRead', 'No cast yet.'); bodySp.appendChild(spellStatus);
    bodySp.appendChild(mk('div', 'tbNote', 'Cast readout shows the active choreography: animation clip, gesture, phase and VFX orbs. Slow motion scales the whole simulation for inspection.'));
    panelEl.appendChild(bodySp);

    // ---- assets ----
    var bodyAs = mk('div', 'tbBody'); bodyAs.dataset.tab = 'assets';
    var arow = mk('div', 'tbRow');
    besideBtn = mk('button', 'tbBtn', 'Beside traveller'); besideBtn.type = 'button'; besideBtn.title = 'Place the candidate at true scale next to the traveller instead of in front of the camera';
    besideBtn.onclick = function () { beside = !beside; besideBtn.classList.toggle('on', beside); };
    tryBtn = mk('button', 'tbBtn', 'Try on'); tryBtn.type = 'button';
    tryBtn.title = 'Attach the candidate to the traveller in the matching slot bone (rigid standing fit check; pieces that still need skinning stay beside the traveller)';
    tryBtn.onclick = function () { setTryOn(!tryOn); };
    benchBtn = mk('button', 'tbBtn', 'Remove'); benchBtn.type = 'button'; benchBtn.onclick = function () { clearPreview(); assetStatus.textContent = 'Preview removed.'; };
    pendingBtn = mk('button', 'tbBtn', 'Pending'); pendingBtn.type = 'button';
    pendingBtn.title = 'Also list catalogued entries that are pending or unavailable (not loadable)';
    pendingBtn.onclick = function () { showPending = !showPending; pendingBtn.classList.toggle('on', showPending); if (!showPending && curEntry) { curEntry = null; } refreshAssetList(); };
    arow.appendChild(besideBtn); arow.appendChild(tryBtn); arow.appendChild(benchBtn); arow.appendChild(pendingBtn);
    bodyAs.appendChild(arow);
    filterRow = mk('div', 'tbRow'); bodyAs.appendChild(filterRow);
    assetList = mk('div', 'tbList'); bodyAs.appendChild(assetList);
    assetStatus = mk('div', 'tbRead', 'Loading candidate manifest…'); bodyAs.appendChild(assetStatus);
    var link = mk('a', 'tbLink', 'Open the full Asset Lab ↗'); link.href = 'tools/asset-lab.html'; link.target = '_blank'; link.rel = 'noopener';
    bodyAs.appendChild(link);
    bodyAs.appendChild(mk('div', 'tbNote', 'Candidates load from test-assets/lab/ (unpublished). Chips filter by category. Scale uses each item\'s real-world size. Keep the traveller beside a piece to judge fit and length. Pending lists catalogued pieces that are not loadable yet (rig, textures, poly budget, authoring tool).'));
    panelEl.appendChild(bodyAs);

    // ---- entity summoning ----
    var bodySu = mk('div', 'tbBody'); bodySu.dataset.tab = 'summon';
    var editTarget = mk('button', 'tbBtn', 'Edit targeted object');
    editTarget.onclick = function () { if (V && V.editTarget) { setOpen(false); V.editTarget(); } };
    bodySu.appendChild(editTarget);
    var summonRow = mk('div', 'tbRow');
    summonSearch = mk('input'); summonSearch.type = 'search'; summonSearch.placeholder = 'Search entities, props, NPCs…';
    summonSearch.style.cssText = 'flex:1;min-width:120px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:4px;color:#e3e8e9;padding:5px 7px;font:inherit';
    summonSearch.oninput = refreshSummonList;
    var clearSummons = mk('button', 'tbBtn', 'Clear spawned'); clearSummons.type = 'button';
    clearSummons.onclick = function () { var ok = V && V.clearTestEntities && V.clearTestEntities(); summonStatus.textContent = ok ? 'Cleared summoned entities.' : 'Enter the world first.'; };
    summonRow.appendChild(summonSearch); summonRow.appendChild(clearSummons); bodySu.appendChild(summonRow);
    summonList = mk('div', 'tbList'); summonList.style.maxHeight = 'min(44vh,360px)'; bodySu.appendChild(summonList);
    summonStatus = mk('div', 'tbRead', 'Choose any listed entity to spawn it in front of you.'); bodySu.appendChild(summonStatus);
    bodySu.appendChild(mk('div', 'tbNote', 'Summons are temporary and can be cleared here. Maximum 50 at a time. Houses and world props are included alongside enemies, NPCs and animals.'));
    panelEl.appendChild(bodySu);

    var travel = mk('div', 'tbBody'); travel.dataset.tab = 'travel';
    var sites = mk('select'); sites.style.width = '100%';
    var refresh = mk('button', 'tbBtn', 'Load destinations');
    refresh.onclick = function () {
      sites.innerHTML = '';
      var continents = V && V.continentDestinations ? V.continentDestinations() || [] : [];
      continents.forEach(function (c) {
        var option = mk('option', null, c.name + (c.demon ? ' · Demon Realm' : ' · Continent'));
        option.value = JSON.stringify([c.x, c.z]); sites.appendChild(option);
      });
      var markers = V && V.chunks ? V.chunks().markers : [];
      markers.forEach(function (m) {
        var option = mk('option', null, m.label + ' · ' + m.kind);
        option.value = JSON.stringify([m.x, m.z]); sites.appendChild(option);
      });
    };
    var go = mk('button', 'tbBtn primary', 'Teleport');
    go.onclick = function () {
      if (!sites.value || !V || !V.teleport) return;
      var pos = JSON.parse(sites.value); V.teleport(pos[0], pos[1]); setOpen(false);
    };
    var lakeTown = mk('button', 'tbBtn', 'Merehold · lake town');
    lakeTown.onclick = function () {
      var lake = S && S.world && S.world.geo && S.world.geo.lake;
      if (lake && V && V.teleport) { V.teleport(lake.x, lake.z + 215); setOpen(false); }
    };
    var coords = mk('input'); coords.placeholder = 'X, Z coordinates';
    var jump = mk('button', 'tbBtn', 'Go to coordinates');
    jump.onclick = function () {
      var values = coords.value.split(',').map(Number);
      if (values.length === 2 && values.every(Number.isFinite) && V && V.teleport) {
        V.teleport(values[0], values[1]); setOpen(false);
      }
    };
    flightBtn = mk('button', 'tbBtn', 'Infinite fast flight');
    syncFlightBtn = function () {
      var on = !!(V && V.state && V.state.testFlight);
      flightBtn.classList.toggle('on', on);
      flightBtn.textContent = on ? 'Disable infinite fast flight' : 'Infinite fast flight';
    };
    flightBtn.onclick = function () {
      if (V && V.setTestFlight) V.setTestFlight(!(V.state && V.state.testFlight));
      syncFlightBtn();
    };
    travel.appendChild(flightBtn);
    travel.appendChild(mk('div', 'tbNote', 'Flight uses Space to rise, Ctrl or C to descend, and Shift to sprint.'));
    travel.appendChild(refresh); travel.appendChild(sites); travel.appendChild(go);
    travel.appendChild(lakeTown); travel.appendChild(coords); travel.appendChild(jump);
    travel.appendChild(mk('div', 'tbNote', 'Testing can affect your current save.'));
    panelEl.appendChild(travel);
    var timeBody = mk('div', 'tbBody'); timeBody.dataset.tab = 'time';
    var timeRead = mk('div', 'tbRead', '12:00');
    var timeSlider = mk('input'); timeSlider.type = 'range'; timeSlider.min = '0';
    timeSlider.max = '23.95'; timeSlider.step = '0.05'; timeSlider.setAttribute('aria-label', 'World hour');
    var pauseTime = mk('button', 'tbBtn', 'Pause time');
    var timeRate = mk('select'); timeRate.setAttribute('aria-label', 'Time speed');
    [1, 10, 60].forEach(function (rate) {
      var opt = mk('option', null, 'Time speed ×' + rate); opt.value = rate; timeRate.appendChild(opt);
    });
    function worldClock() { return S && S.render && S.render.clock; }
    syncTime = function () {
      var clock = worldClock(); if (!clock) return;
      var minutes = Math.floor(clock.hour * 60) % 1440;
      timeRead.textContent = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
      if (document.activeElement !== timeSlider) timeSlider.value = clock.hour;
      pauseTime.textContent = clock.paused ? 'Resume time' : 'Pause time';
      pauseTime.classList.toggle('on', clock.paused);
    };
    timeSlider.oninput = function () { var clock = worldClock(); if (clock) clock.setHour(Number(timeSlider.value)); syncTime(); };
    pauseTime.onclick = function () { var clock = worldClock(); if (clock) clock.paused = !clock.paused; syncTime(); };
    timeRate.onchange = function () { var clock = worldClock(); if (clock) clock.rate = Number(timeRate.value); };
    var presets = mk('div', 'tbRow');
    [['Dawn', 6], ['Noon', 12], ['Dusk', 18], ['Midnight', 0]].forEach(function (p) {
      var b = mk('button', 'tbBtn', p[0]);
      b.onclick = function () { var clock = worldClock(); if (clock) clock.setHour(p[1]); syncTime(); };
      presets.appendChild(b);
    });
    timeBody.appendChild(timeRead); timeBody.appendChild(timeSlider);
    timeBody.appendChild(presets); timeBody.appendChild(pauseTime); timeBody.appendChild(timeRate);
    timeBody.appendChild(mk('div', 'tbNote', 'Day and night each last 20 minutes at normal speed.'));
    panelEl.appendChild(timeBody);
    document.body.appendChild(panelEl);

    window.addEventListener('keydown', function (e) {
      if (!window.vaelwyn || window.vaelwyn.inputCode(e.code) !== 'KeyT' || e.repeat) return;
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (!inGame()) return;
      e.preventDefault();
      setOpen(!open);
    }, true);
  }

  function setOpen(v) {
    open = !!v;
    if (panelEl) panelEl.classList.toggle('on', open);
    if (open) document.exitPointerLock && document.exitPointerLock();
    if (!open) { cycling = false; if (cycleBtn) { cycleBtn.classList.remove('on'); cycleBtn.textContent = 'Cycle all'; } }
    syncHolder();
    if (!open) refreshAssetList();
  }

  function refreshSummonList() {
    if (!summonList) return;
    summonList.innerHTML = '';
    var entries = V && V.testEntities ? V.testEntities() : [];
    var q = (summonSearch && summonSearch.value || '').trim().toLowerCase();
    entries.filter(function (e) { return !q || (e.label + ' ' + e.category + ' ' + e.id).toLowerCase().indexOf(q) >= 0; }).forEach(function (entry) {
      var b = mk('button'); b.type = 'button'; b.appendChild(mk('span', null, entry.label)); b.appendChild(mk('small', null, entry.category));
      b.onclick = function () {
        var result = V && V.summonTestEntity && V.summonTestEntity(entry.id);
        summonStatus.textContent = result ? 'Spawned ' + entry.label + ' · ' + result + '/50 summoned.' : 'Could not spawn ' + entry.label + '. Check that you are in the world and the cap is not full.';
      };
      summonList.appendChild(b);
    });
    if (!entries.length) summonStatus.textContent = 'Entity catalogue is unavailable until the world finishes loading.';
  }

  function setTab(name) {
    tab = name === 'time' ? 'time' : name === 'travel' ? 'travel' : name === 'summon' ? 'summon' : name === 'assets' && local ? 'assets' : 'spells';
    panelEl.querySelectorAll('.tbTabs button').forEach(function (b, i) { b.classList.toggle('on', b.textContent.toLowerCase() === tab); });
    panelEl.querySelectorAll('.tbBody').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    if (tab === 'assets' && !manifestP) loadManifest();
    if (tab === 'summon') refreshSummonList();
    if (tab === 'travel' && flightBtn) syncFlightBtn();
    syncHolder();
  }

  // ------------------------------------------------------------------ spells
  function buildSpells() {
    var M = window.VaelwynMagic;
    spells = (M && M.spellsOf) ? M.spellsOf() : [];
    spellGrid.innerHTML = '';
    spells.forEach(function (id) {
      var sp = M.SPELLS[id] || {};
      var b = mk('button', null, sp.name || id);
      b.type = 'button'; b.dataset.id = id;
      b.onclick = function () {
        if (cycling) { cycling = false; cycleBtn.classList.remove('on'); cycleBtn.textContent = 'Cycle all'; }
        castNow(id);
      };
      spellGrid.appendChild(b);
    });
  }

  function castNow(id) {
    if (!S || !V || !inGame()) return;
    var M = window.VaelwynMagic;
    var sp = M && M.SPELLS[id];
    // keep the bench usable even when the traveller is out of mana or cooling down
    var cost = (sp && sp.cost) || 10;
    S.caster.mana = Math.min(S.mods ? S.mods.maxMana : 200, Math.max(S.caster.mana || 0, cost + 12));
    S.caster.cooldown = 0;
    cycleIdx = Math.max(0, spells.indexOf(id));
    var ok = V.cast(id);
    lastCastAt = performance.now();
    spellGrid.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.id === id); });
    if (!ok) spellStatus.textContent = 'cast("' + id + '") refused';
  }

  function updateSpellUi(now) {
    if (!V || !S) return;
    var info = V.castInfo ? V.castInfo() : { active: false };
    if (info && info.active) lastActive = now;
    if (cycling && inGame() && !info.active && lastActive && now - lastActive > 260 && now - lastCastAt > 420) {
      if (spells.length) {
        cycleIdx = (cycleIdx + 1) % spells.length;
        castNow(spells[cycleIdx]);
        info = V.castInfo ? V.castInfo() : info;
      }
    }
    if (info && info.active) {
      var lines = [
        (info.id || '?') + '  ·  clip ' + (info.clip || '—') + '  ·  ' + (info.style || '—') + '  ·  ' + (info.hands === 2 ? '2H' : '1H'),
        'gesture ' + (info.gesture || '—') + (info.secondaryGesture ? ' + ' + info.secondaryGesture : ''),
        'phase ' + info.phase + '  ' + Math.round((info.progress || 0) * 100) + '%   dur ' + (+info.dur || 0).toFixed(2) + 's  (prep ' + (+info.prep || 0).toFixed(2) + ' / rel ' + (+info.release || 0).toFixed(2) + ' / rec ' + (+info.recover || 0).toFixed(2) + ')',
        'orbs ' + (info.orbs || 0) + '  ·  intensity ' + (+info.intensity || 0).toFixed(2) + (info.sustained ? '  ·  sustained' : '') + (info.fused ? '  ·  woven' : '')
      ];
      spellStatus.textContent = lines.join('\n');
    } else if (cycling) {
      spellStatus.textContent = 'cycling…';
    }
    spellGrid.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', !!(info && info.active && info.id === b.dataset.id));
    });
  }

  // ------------------------------------------------------------------ assets
  function loadManifest() {
    manifestP = fetch('test-assets/lab/manifest.json', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('manifest HTTP ' + r.status);
      return r.json();
    }).then(function (m) {
      manifest = m;
      var usable = (m.items || []).filter(function (it) { return it.kind !== 'texture' && it.glb && !/\.(png|jpe?g)$/i.test(it.glb); });
      assetStatus.textContent = usable.length + ' preview candidates in test-assets/lab/manifest.json.';
      refreshAssetList();
    }).catch(function (e) {
      manifestP = null;
      assetStatus.textContent = 'No local candidates found (' + e.message + ').\nRun this page from the project root on localhost with test-assets/lab/manifest.json present.';
    });
    if (!catalogP) {
      catalogP = fetch('test-assets/catalog.json', { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('catalog HTTP ' + r.status);
        return r.json();
      }).then(function (c) {
        catalog = c;
        if (pendingBtn) pendingBtn.textContent = 'Pending ' + pendingList().length;
        refreshAssetList();
      }).catch(function () { catalogP = null; });
    }
    return manifestP;
  }

  function previewItems() {
    return ((manifest && manifest.items) || []).filter(function (it) {
      return it.kind !== 'texture' && it.glb && !/\.(png|jpe?g)$/i.test(it.glb);
    });
  }
  // catalogued entries that are not loadable previews (explicit pending / unavailable state)
  function pendingList() {
    if (!catalog) return [];
    var out = [];
    (catalog.packs || []).forEach(function (p) {
      (p.entries || []).forEach(function (e) {
        if (e.state === 'preview' || e.state === 'duplicate') return;
        out.push({ id: e.id, name: e.name, category: e.category || 'other', state: e.state, note: e.note || '', pack: p.title || p.id, packId: p.id, source: p.source || '', licence: p.licence || 'unverified', slots: e.slots || [], tier: e.tier || '' });
      });
    });
    (catalog.missing || []).forEach(function (p) {
      (p.entries || []).forEach(function (e) {
        out.push({ id: e.id, name: e.name, category: e.category || 'other', state: e.state, note: e.note || '', pack: p.title || p.id, packId: p.id, source: p.source || '', licence: p.licence || 'unverified', slots: e.slots || [], tier: e.tier || '' });
      });
    });
    return out;
  }
  function stateLabel(st) {
    return ({ 'pending-rig': 'needs rig', 'pending-poly': 'needs poly/rig pass', 'pending-textures': 'needs textures', 'pending-materials': 'materials only', 'unavailable-tool': 'needs authoring tool', 'unavailable-source': 'link only', duplicate: 'duplicate' })[st] || st;
  }
  function catRank(c) { var i = CAT_ORDER.indexOf(c); return i < 0 ? 90 : i; }

  function refreshAssetList() {
    if (!filterRow || !assetList) return;
    filterRow.innerHTML = '';
    assetList.innerHTML = '';
    if (!manifest) return;
    var items = previewItems();
    var pending = pendingList();
    var cats = [];
    items.forEach(function (it) { if (it.category && cats.indexOf(it.category) < 0) cats.push(it.category); });
    if (showPending) pending.forEach(function (e) { if (e.category && cats.indexOf(e.category) < 0) cats.push(e.category); });
    cats.sort(function (a, b) { return catRank(a) - catRank(b); });
    if (filterCat !== 'all' && cats.indexOf(filterCat) < 0) filterCat = 'all';

    function chip(id, text) {
      var c = mk('button', 'tbBtn sm' + (filterCat === id ? ' on' : ''), text);
      c.type = 'button'; c.dataset.cat = id;
      c.onclick = function () { filterCat = id; refreshAssetList(); };
      filterRow.appendChild(c);
    }
    var nAll = items.length + (showPending ? pending.length : 0);
    chip('all', 'All ' + nAll);
    cats.forEach(function (c) {
      var n = items.filter(function (it) { return it.category === c; }).length + (showPending ? pending.filter(function (e) { return e.category === c; }).length : 0);
      chip(c, c + ' ' + n);
    });

    function row(o) {
      var b = mk('button', (o.pending ? 'pending' : '') + (o.on ? ' on' : ''));
      b.type = 'button';
      b.dataset.id = o.id;
      b.appendChild(mk('span', null, o.label));
      b.appendChild(mk('small', null, o.sub));
      b.onclick = o.click;
      assetList.appendChild(b);
      return b;
    }
    items.forEach(function (it) {
      if (filterCat !== 'all' && it.category !== filterCat) return;
      row({ id: it.id, label: it.name || it.id, sub: (it.category || 'other') + ' · ' + (it.tris ? Math.round(it.tris / 100) / 10 + 'k' : '?') + ' tris', on: !!(curItem && curItem.id === it.id), click: function () { showItem(it); } });
    });
    if (showPending) {
      pending.forEach(function (e) {
        if (filterCat !== 'all' && e.category !== filterCat) return;
        row({ id: e.id, label: e.name, sub: stateLabel(e.state), pending: true, on: !!(curEntry && curEntry.id === e.id), click: function () { showPendingEntry(e); } });
      });
    }
    if (!assetList.children.length) assetList.appendChild(mk('div', 'tbNote', 'Nothing in this category yet.'));
  }

  function showPendingEntry(e) {
    if (!e) return;
    ++showSeq;
    clearPreview();
    curEntry = e;
    refreshAssetList();
    assetStatus.textContent = e.name + '\n' +
      'STATE: ' + e.state + ' (' + stateLabel(e.state) + ') — not loadable yet\n' +
      (e.note ? e.note + '\n' : '') +
      'pack: ' + e.packId + ' · tier ' + (e.tier || '—') + (e.slots && e.slots.length ? ' · slot ' + e.slots.join('/') : '') + '\n' +
      'licence: ' + e.licence + ' (local only)';
  }

  function fitHint(it) {
    if (!it) return '';
    if (it.fit) return 'try-on: rigid attach on ' + it.fit.bone + ' (standing fit/length check only, no skin weights)';
    if (it.fitState && it.fitState !== 'prop') return 'try-on: pending (' + it.fitState + ') — shown beside the traveller for now';
    return 'try-on: not wearable (world prop / reference)';
  }
  function refreshStatus() {
    if (!assetStatus || !curItem) return;
    assetStatus.textContent = curStatusBase + (tryOn ? '\n' + fitHint(curItem) : '');
  }
  function setTryOn(on) {
    tryOn = !!on;
    if (tryBtn) tryBtn.classList.toggle('on', tryOn);
    refreshStatus();
  }
  // rigid single-bone try-on: the candidate follows one bone of the traveller
  // (Head / spine / neck / pelvis / Feet) at the character's own scale. This is
  // a standing fit + length check only; skinned movement is still pending.
  function placeOnTraveller(fit) {
    var model = S && S.model;
    if (!model || !fit || !holder || !curInfo) return false;
    var sc = model.getLocalScale();
    var yawR = S.yaw * Math.PI / 180;
    var fx = -Math.sin(yawR), fz = -Math.cos(yawR);   // traveller forward
    var rx = Math.cos(yawR), rz = -Math.sin(yawR);    // traveller left (+X at yaw 0)
    var dx = (fit.dx || 0) * sc.x, dz = (fit.dz || 0) * sc.x, dy = (fit.dy || 0) * sc.y;
    var x, y, z;
    if (fit.bone === 'Feet') {
      var bl = model.findByName('foot_l'), br = model.findByName('foot_r');
      if (!bl || !br) return false;
      var l = bl.getPosition(), r = br.getPosition();
      var ground = Math.min(l.y, r.y) - 0.066 * sc.y + 0.004;
      x = (l.x + r.x) / 2 + rx * dx + fx * dz;
      y = ground + curInfo.height * sc.y / 2;
      z = (l.z + r.z) / 2 + rz * dx + fz * dz;
    } else {
      var bone = model.findByName(fit.bone);
      if (!bone) return false;
      var bp = bone.getPosition();
      x = bp.x + rx * dx + fx * dz;
      y = bp.y + dy;
      z = bp.z + rz * dx + fz * dz;
    }
    holder.setLocalScale(sc.x, sc.y, sc.x);
    holder.setPosition(x, y, z);
    holder.setEulerAngles(0, S.yaw + 180, 0);
    holderScaled = true;
    return true;
  }

  function loadContainer(url) {
    if (!loaded[url]) {
      loaded[url] = new Promise(function (ok, bad) {
        app.assets.loadFromUrl(url, 'container', function (err, asset) { if (err || !asset) bad(err || new Error('load failed')); else ok(asset); });
      });
    }
    return loaded[url];
  }

  function loadTexture(url, linear) {
    var key = (linear ? 'lin:' : 'srgb:') + url;
    if (!texCache[key]) {
      texCache[key] = new Promise(function (ok, bad) {
        var img = new Image();
        img.onload = function () {
          try {
            // normal maps hold vectors, not colour: they must stay in linear
            // space or the decode turns the surface black
            var tex = new pc.Texture(app.graphicsDevice, {
              width: img.width, height: img.height, format: linear ? pc.PIXELFORMAT_RGBA8 : pc.PIXELFORMAT_SRGBA8,
              mipmaps: true, minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR, magFilter: pc.FILTER_LINEAR,
              anisotropy: 4, addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT
            });
            tex.setSource(img);
            ok(tex);
          } catch (e) { bad(e); }
        };
        img.onerror = function () { bad(new Error('texture ' + url)); };
        img.src = url;
      });
    }
    return texCache[key];
  }

  function clearPreview() {
    if (holder) { try { holder.destroy(); } catch (e) { /* ignore */ } }
    holder = null; inner = null; curItem = null; curInfo = null; curEntry = null;
    curFit = null; curStatusBase = ''; holderScaled = false;
    refreshAssetList();
  }

  function syncHolder() {
    var on = !!(holder && open && tab === 'assets' && inGame());
    if (holder) holder.enabled = on;
  }

  function bboxWorld(ent) {
    var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    var tmp = new pc.Vec3(), out = new pc.Vec3();
    ent.findComponents('render').forEach(function (r) {
      r.meshInstances.forEach(function (mi) {
        var m = mi.mesh; if (!m || !m.getPositions || !m.vertexBuffer) return;
        var pos = new Float32Array(m.vertexBuffer.getNumVertices() * 3);
        m.getPositions(pos);
        var wt = mi.node.getWorldTransform();
        for (var i = 0; i + 2 < pos.length; i += 3) {
          wt.transformPoint(tmp.set(pos[i], pos[i + 1], pos[i + 2]), out);
          if (out.x < mn[0]) mn[0] = out.x; if (out.y < mn[1]) mn[1] = out.y; if (out.z < mn[2]) mn[2] = out.z;
          if (out.x > mx[0]) mx[0] = out.x; if (out.y > mx[1]) mx[1] = out.y; if (out.z > mx[2]) mx[2] = out.z;
        }
      });
    });
    if (mn[0] > mx[0]) return null;
    return { min: mn, max: mx, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], center: [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2] };
  }

  function showItem(it) {
    if (!it || !app) return;
    var seq = ++showSeq;
    clearPreview();
    curItem = it;
    curEntry = null;
    refreshAssetList();
    assetStatus.textContent = 'Loading ' + (it.name || it.id) + '…';
    var base = new URL('test-assets/lab/', location.href).href;
    var glbUrl = new URL(it.glb, base).href;
    Promise.all([
      loadContainer(glbUrl),
      it.albedo ? loadTexture(new URL(it.albedo, base).href).catch(function () { return null; }) : null,
      it.normal ? loadTexture(new URL(it.normal, base).href, true).catch(function () { return null; }) : null
    ]).then(function (res) {
      if (seq !== showSeq || !app) return;
      var asset = res[0], diffuse = res[1], normalTex = res[2];
      holder = new pc.Entity('tbHolder', app); inner = new pc.Entity('tbInner', app);
      app.root.addChild(holder); holder.addChild(inner);
      var ent = asset.resource.instantiateRenderEntity();
      inner.addChild(ent);
      var unit = it.unit || 1;
      ent.setLocalScale(unit, unit, unit);
      if (it.rot) ent.setLocalEulerAngles(it.rot[0], it.rot[1], it.rot[2]);
      var tris = 0, meshes = 0, mat = null;
      var hasTint = diffuse || normalTex || it.color || it.roughness !== undefined || it.metalness !== undefined;
      if (hasTint) {
        mat = new pc.StandardMaterial();
        var c = it.color || [0.85, 0.85, 0.85];
        mat.diffuse = new pc.Color(c[0], c[1], c[2]);
        if (diffuse) mat.diffuseMap = diffuse;
        mat.roughness = it.roughness === undefined ? 0.82 : it.roughness;
        mat.metalness = it.metalness === undefined ? 0 : it.metalness;
        if (it.doubleSided) mat.cull = pc.CULLFACE_NONE;
        if (normalTex) {
          mat.normalMap = normalTex;
          // the candidate normals are authored as OpenGL-style tangent maps
          mat.bumpiness = 1;
        }
        mat.update();
      }
      ent.findComponents('render').forEach(function (r) {
        r.castShadows = true; r.receiveShadows = true;
        r.meshInstances.forEach(function (mi) {
          meshes++;
          var ib = mi.mesh && mi.mesh.indexBuffer && mi.mesh.indexBuffer[0];
          tris += ib ? ib.numIndices / 3 : 0;
          if (mat) mi.material = mat;
          else if (mi.material) mi.material.useFog = false;
        });
      });
      var box = bboxWorld(ent);
      if (box) inner.setLocalPosition(-box.center[0], -box.center[1], -box.center[2]);
      curInfo = box ? { size: box.size, height: box.size[1], tris: Math.round(tris), meshes: meshes, raw: it.size || null } : { size: [0, 0, 0], height: 1, tris: Math.round(tris), meshes: meshes };
      curFit = it.fit || null;
      spinT = 0;
      curStatusBase = (it.name || it.id) + '\n' +
        'size ' + curInfo.size.map(function (n) { return n.toFixed(2); }).join(' × ') + ' m  (unit ' + unit + ')' +
        '  ·  tris ' + curInfo.tris + '  ·  meshes ' + curInfo.meshes + '\n' +
        (it.packId ? 'pack ' + it.packId + ' · ' : '') + (it.category || 'other') +
        (it.slots && it.slots.length ? ' · slot ' + it.slots.join('/') : '') + (it.tier ? ' · tier ' + it.tier : '') +
        ' · licence unverified (local preview)' + (it.note ? '\n' + it.note : '');
      refreshStatus();
      syncHolder();
    }).catch(function (e) {
      if (seq !== showSeq) return;
      assetStatus.textContent = 'Could not load ' + (it.name || it.id) + ': ' + ((e && e.message) || e);
    });
  }
  // ------------------------------------------------------------------ frame hooks
  function onUpdate(dt) {
    if (!S || !app) return;
    var now = performance.now();
    var g = inGame();
    if (toggleEl) toggleEl.style.display = g ? 'block' : 'none';
    if (g !== wasInGame) {
      wasInGame = g;
      if (!g) { open = false; if (panelEl) panelEl.classList.remove('on'); cycling = false; if (cycleBtn) { cycleBtn.classList.remove('on'); cycleBtn.textContent = 'Cycle all'; } }
      syncHolder();
    }
    if (!g) return;

    // preview placement
    if (holder && holder.enabled && curInfo) {
      spinT += Math.min(dt, 0.05);
      if (tryOn && curFit && S.model && placeOnTraveller(curFit)) {
        // attached to the traveller bone this frame
      } else if ((beside || (tryOn && !curFit)) && S.player && S.world) {
        if (holderScaled) { holder.setLocalScale(1, 1, 1); holderScaled = false; }
        // stand the candidate on the traveller's right, slightly ahead, turned
        // toward the camera so both are visible side by side for scale
        var yawR = S.yaw * Math.PI / 180;
        var px = S.player.position.x - Math.sin(yawR) * 0.8 + Math.cos(yawR) * 1.05;
        var pz = S.player.position.z - Math.cos(yawR) * 0.8 - Math.sin(yawR) * 1.05;
        holder.setPosition(px, S.world.height(px, pz) + curInfo.height / 2 + 0.01, pz);
        holder.setEulerAngles(0, S.yaw + Math.sin(spinT * 0.9) * 26, 0);
      } else {
        if (holderScaled) { holder.setLocalScale(1, 1, 1); holderScaled = false; }
        var cam = S.camera, cp = cam.getPosition(), fw = cam.forward;
        var d = Math.max(2.3, curInfo.height * 1.85, Math.max(curInfo.size[0], curInfo.size[2]) * 1.25);
        holder.setPosition(cp.x + fw.x * d, cp.y + fw.y * d, cp.z + fw.z * d);
        holder.setEulerAngles(0, spinT * 24, 0);
      }
    }

    if (now - lastUi < 90) return;
    lastUi = now;
    if (open && tab === 'spells') updateSpellUi(now);
    if (open && tab === 'time') syncTime();
  }

  // ------------------------------------------------------------------ boot
  function start() {
    V = window.vaelwyn; S = V.state; app = S.app;
    build();
    buildSpells();
    window.addEventListener('vaelwyn:testbench', function () { /* reserved */ });
    if (app && app.on) app.on('update', function (dt) { onUpdate(dt); });
  }

  var tries = 0;
  (function waitBoot() {
    tries++;
    if (window.vaelwynBooted && window.vaelwyn && window.vaelwyn.state && window.vaelwyn.state.app) { start(); return; }
    if (window.vaelwynError || tries > 600) return;
    setTimeout(waitBoot, 100);
  })();

  // hooks for the automated probes
  window.vaelwynTestBench = {
    open: function () { setOpen(true); },
    close: function () { setOpen(false); },
    tab: function (t) { setOpen(true); setTab(t); },
    spells: function () { return spells.slice(); },
    cast: function (id) { castNow(id); return V && V.castInfo ? V.castInfo() : null; },
    cycle: function (on) { cycling = !!on; if (cycleBtn) { cycleBtn.classList.toggle('on', cycling); cycleBtn.textContent = cycling ? 'Stop cycle' : 'Cycle all'; } },
    slow: function (on) { slow = !!on; if (S) S.testSlow = slow ? 0.35 : 1; if (slowBtn) slowBtn.classList.toggle('on', slow); },
    items: function () { return manifest ? (manifest.items || []).map(function (i) { return i.id; }) : null; },
    entities: function () { return V && V.testEntities ? V.testEntities() : []; },
    summon: function (id) { return V && V.summonTestEntity ? V.summonTestEntity(id) : false; },
    clearSummons: function () { return V && V.clearTestEntities ? V.clearTestEntities() : false; },
    flight: function (on) { return V && V.setTestFlight ? V.setTestFlight(on) : false; },

    show: function (id) { if (!manifest) return false; var it = (manifest.items || []).filter(function (i) { return i.id === id; })[0]; if (it) showItem(it); return !!it; },
    beside: function (on) { beside = !!on; if (besideBtn) besideBtn.classList.toggle('on', beside); },
    tryOn: function (on) { if (on !== undefined) setTryOn(on); return tryOn; },
    // category filter and pending register (local-only catalogue)
    filter: function (cat) { filterCat = cat || 'all'; refreshAssetList(); return filterCat; },
    filters: function () { return filterRow ? Array.prototype.map.call(filterRow.querySelectorAll('button'), function (b) { return { id: b.dataset.cat, text: b.textContent, on: b.classList.contains('on') }; }) : []; },
    pending: function (on) { if (on !== undefined) { showPending = !!on; if (pendingBtn) pendingBtn.classList.toggle('on', showPending); refreshAssetList(); } return showPending; },
    pendingList: function () { return pendingList().map(function (e) { return { id: e.id, name: e.name, state: e.state, category: e.category, tier: e.tier, note: e.note }; }); },
    showPending: function (id) { var e = pendingList().filter(function (x) { return x.id === id; })[0]; if (e) showPendingEntry(e); return !!e; },
    info: function () {
      var hp = holder && holder.enabled ? holder.getPosition() : null;
      return { open: open, tab: tab, cycling: cycling, cur: curItem && curItem.id, curEntry: curEntry && curEntry.id, filter: filterCat, showPending: showPending, pendingCount: pendingList().length, tryOn: tryOn, fit: curFit ? curFit.bone : null, holder: !!(holder && holder.enabled), holderPos: hp ? [+hp.x.toFixed(2), +hp.y.toFixed(2), +hp.z.toFixed(2)] : null, info: curInfo, status: assetStatus ? assetStatus.textContent : '', spellStatus: spellStatus ? spellStatus.textContent : '' };
    }
  };
})();
