/*
 * Vaelwyn runtime.
 * Wires the generated region, the kinematic player, spellcraft, enemies and the
 * in-game object editor together. All gameplay rules live in src/magic.js,
 * src/progression.js and src/physics.js; this file is presentation + input.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const cfg = { seed: 14281, size: 256, step: 2, houseCount: 32, treeCount: 420, rockCount: 90, bushCount: 190, overrides: {} };
  const SAVE_KEY = 'vaelwyn.save.v1';
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ------------------------------------------------------------------ state
  const S = {
    ready: false,
    seed: 14281,
    overrides: {},
    world: null,
    render: null,
    player: null,
    app: null,
    camera: null,
    body: null,
    mode: 'fps',
    yaw: 0, pitch: -4,
    keys: new Set(),
    locked: false,
    slots: [],           // { kind:'base'|'woven', id, spell }
    active: 1,
    caster: { health: 100, mana: 100, cooldown: 0, lastCast: 0 },
    progress: null,
    mods: null,
    enemies: [],
    effects: [],
    decals: [],
    editing: null,
    toastQueue: [],
    shake: 0,
    dealDamageCooldown: 0,
    discovered: new Set(),
    panel: null
  };

  // ------------------------------------------------------------------ utils
  function toast(text, ms) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    $('toasts').appendChild(el);
    setTimeout(() => {
      el.classList.add('fade');
      setTimeout(() => el.remove(), 420);
    }, ms || 2600);
  }

  function setBar(id, frac) {
    $(id).style.transform = 'scaleX(' + clamp(frac, 0, 1).toFixed(3) + ')';
  }

  // ------------------------------------------------------------------ meshes
  function sphereGeo(radius, segs, rings) {
    segs = segs || 16; rings = rings || 10;
    const pos = [], idx = [], uv = [];
    for (let r = 0; r <= rings; r++) {
      const phi = (r / rings) * Math.PI;
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        pos.push(
          Math.sin(phi) * Math.cos(th) * radius,
          Math.cos(phi) * radius,
          Math.sin(phi) * Math.sin(th) * radius
        );
        uv.push(s / segs, r / rings);
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * (segs + 1) + s, b = a + segs + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return { pos, idx, uv };
  }

  function coneGeo(rb, rt, h, segs) {
    segs = segs || 16;
    const pos = [], idx = [], uv = [];
    const yb = -h / 2, yt = h / 2;
    for (let s = 0; s <= segs; s++) {
      const t = (s / segs) * Math.PI * 2;
      const c = Math.cos(t), sn = Math.sin(t);
      pos.push(c * rb, yb, sn * rb, c * rt, yt, sn * rt);
      uv.push(s / segs, 0, s / segs, 1);
    }
    for (let s = 0; s < segs; s++) {
      const a = s * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    // caps
    const capStart = pos.length / 3;
    pos.push(0, yt, 0); uv.push(0.5, 0.5);
    for (let s = 0; s <= segs; s++) {
      const t = (s / segs) * Math.PI * 2;
      pos.push(Math.cos(t) * rt, yt, Math.sin(t) * rt);
      uv.push(0.5 + Math.cos(t) * 0.5, 0.5 + Math.sin(t) * 0.5);
    }
    for (let s = 0; s < segs; s++) idx.push(capStart, capStart + 1 + s, capStart + 2 + s);
    return { pos, idx, uv };
  }

  function discGeo(radius, segs) {
    segs = segs || 32;
    const pos = [0, 0, 0], idx = [], uv = [0.5, 0.5];
    for (let s = 0; s <= segs; s++) {
      const t = (s / segs) * Math.PI * 2;
      pos.push(Math.cos(t) * radius, 0, Math.sin(t) * radius);
      uv.push(0.5 + Math.cos(t) * 0.5, 0.5 + Math.sin(t) * 0.5);
    }
    for (let s = 0; s < segs; s++) idx.push(0, s + 2, s + 1);
    return { pos, idx, uv };
  }

  function buildMeshEntity(name, geo, material, opts) {
    opts = opts || {};
    const mesh = new pc.Mesh(S.app.graphicsDevice);
    mesh.setPositions(new Float32Array(geo.pos));
    mesh.setNormals(pc.calculateNormals(new Float32Array(geo.pos), geo.idx));
    if (geo.uv) mesh.setUvs(0, new Float32Array(geo.uv));
    mesh.setIndices(geo.idx.length > 65535 ? new Uint32Array(geo.idx) : new Uint16Array(geo.idx));
    mesh.update();
    const e = new pc.Entity(name);
    e.addComponent('render', {
      meshInstances: [new pc.MeshInstance(mesh, material, e)],
      castShadows: !!opts.castShadows,
      receiveShadows: false
    });
    return e;
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    const canvas = $('canvas');
    const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: false } });
    app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    window.addEventListener('resize', () => app.resizeCanvas());
    document.addEventListener('visibilitychange', () => { S.keys.clear(); });
    app.start();
    S.app = app;

    const cam = new pc.Entity('Camera');
    cam.addComponent('camera', {
      clearColor: new pc.Color(0.7, 0.79, 0.85), nearClip: 0.08, farClip: 1600, fov: 68
    });
    app.root.addChild(cam);
    S.camera = cam;

    // load saved world edits
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (saved) {
        if (saved.seed) { cfg.seed = saved.seed; $('seed').value = saved.seed; }
        if (saved.overrides) cfg.overrides = saved.overrides;
        if (saved.progress) S.progress = saved.progress;
      }
    } catch (e) { /* ignore corrupt saves */ }

    await loadAssets();
    $('enter').disabled = false;
    $('loadnote').textContent = 'ready';
    $('progress').firstElementChild.style.width = '100%';

    $('enter').onclick = () => {
      const seed = Number($('seed').value);
      if (Number.isInteger(seed) && seed !== cfg.seed) {
        cfg.seed = seed;
        S.overrides = {};
      }
      $('veil').classList.add('gone');
      $('hud').classList.add('on');
      startGame(app);
    };

    app.on('update', (dt) => {
      if (!S.ready) return;
      tick(Math.min(dt, 0.05));
    });
    window.vaelwynReady = false;
    window.vaelwynBooted = true;
  }

  let templates = {}, cobbleTexture = null;

  async function loadAssets() {
    const names = VaelwynRender.ASSETS;
    const bar = $('progress').firstElementChild;
    let done = 0;
    const tex = $('loadnote');
    tex.textContent = 'carving terrain';
    for (const n of names) {
      try {
        const asset = await new Promise((ok, bad) =>
          S.app.assets.loadFromUrl('assets/' + n + '.glb', 'container', (e, a) => (e ? bad(e) : ok(a)))
        );
        const p = document.createElement('div');
        templates[n] = asset.resource.instantiateRenderEntity();
        templates[n].name = n;
        S.app.root.addChild(templates[n]);
        templates[n].enabled = false;
      } catch (e) {
        console.warn('missing model', n, e);
      }
      done++;
      bar.style.width = Math.round((done / names.length) * 96) + '%';
      tex.textContent = 'loading ' + n.toLowerCase().replace(/_/g, ' ');
    }
    try {
      const img = await new Promise((ok, bad) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => bad(new Error('cobblestone.png missing'));
        i.src = 'assets/cobblestone.png';
      });
      cobbleTexture = VaelwynTextures.roadStone(pc, S.app.graphicsDevice, img, 512);
    } catch (e) {
      cobbleTexture = VaelwynTextures.grass(pc, S.app.graphicsDevice, 256);
    }
    tex.textContent = 'settling the valley';
    bar.style.width = '99%';
  }

  // ------------------------------------------------------------------ world
  async function buildRegion() {
    if (S.render) {
      S.render.root.destroy();
      S.render = null;
    }
    S.world = VaelwynWorld.generate(Object.assign({}, cfg, { overrides: S.overrides }));
    S.render = await VaelwynRender.create(pc, S.app, S.world, {
      templates, cobbleTexture, camera: S.camera
    });
    S.app.root.addChild(S.render.root);
    rebuildEnemies();
  }

  function startGame(app) {
    S.progress = S.progress || VaelwynProgression.createState(6);
    S.mods = VaelwynProgression.modifiers(S.progress);
    S.caster.health = S.mods.maxHealth;
    S.caster.mana = S.mods.maxMana;

    buildRegion().then(() => {
      S.player = new VaelwynPhysics.Controller(S.world);
      S.player.speed = S.mods.moveSpeed;
      S.player.jumpSpeed = S.mods.jump;
      S.player.position.x = S.world.spawn.x;
      S.player.position.z = S.world.spawn.z;
      S.player.position.y = S.world.height(S.player.position.x, S.player.position.z) + 0.02;
      S.yaw = 0; S.pitch = -4;
      S.ready = true;
      window.vaelwynReady = true;
      window.vaelwyn = {
        state: S, world: () => S.world, render: () => S.render,
        overrides: () => S.overrides,
        exportOverrides: () => JSON.stringify({ seed: cfg.seed, overrides: S.overrides }, null, 2),
        teleport: (x, z) => { S.player.position.x = x; S.player.position.z = z; S.player.position.y = S.world.height(x, z) + 0.1; },
        cast: (id) => castById(id),
        getEnemies: () => S.enemies.map((e) => ({ id: e.id, hp: e.hp, x: e.root.getPosition().x, z: e.root.getPosition().z })),
        givePoints: (n) => { S.progress.points += n; refreshHud(); buildTree(); }
      };
      setupPlayerBody();
      rebuildHotbar();
      buildTree();
      refreshHud();
      toast('You arrive on the road north of Hollowmere.', 4200);
    });
  }

  // ------------------------------------------------------------------ player body
  function setupPlayerBody() {
    const body = new pc.Entity('Traveller');
    S.app.root.addChild(body);
    const robe = new pc.StandardMaterial();
    robe.diffuse = new pc.Color(0.24, 0.29, 0.32);
    robe.roughness = 0.95;
    robe.update();
    const cloak = new pc.StandardMaterial();
    cloak.diffuse = new pc.Color(0.44, 0.36, 0.28);
    cloak.roughness = 0.98;
    cloak.update();

    const torso = buildMeshEntity('torso', coneGeo(0.34, 0.2, 1.05, 12), robe, { castShadows: true });
    torso.setLocalPosition(0, 0.62, 0);
    body.addChild(torso);

    const head = buildMeshEntity('head', sphereGeo(0.16, 12, 8), cloak, { castShadows: true });
    head.setLocalPosition(0, 1.28, 0);
    body.addChild(head);

    const shoulders = buildMeshEntity('cloak', coneGeo(0.38, 0.12, 0.62, 12), cloak, { castShadows: true });
    shoulders.setLocalPosition(0, 1.0, 0);
    body.addChild(shoulders);

    body.enabled = false;
    S.body = body;
  }

  // ------------------------------------------------------------------ enemies
  const ENEMY_MATS = [];
  function shadeMaterial(tint) {
    const m = new pc.StandardMaterial();
    m.diffuse = new pc.Color(tint[0], tint[1], tint[2]);
    m.emissive = new pc.Color(tint[0], tint[1], tint[2]);
    m.emissiveIntensity = 0.18;
    m.roughness = 0.85;
    m.update();
    return m;
  }

  function rebuildEnemies() {
    for (const e of S.enemies) if (e.root) e.root.destroy();
    S.enemies = [];
    ENEMY_MATS.length = 0;
    const rand = mulberry(cfg.seed * 7 + 13);
    const w = S.world;
    const spawns = [];
    // a ring of shades in the woods, none inside the town, plus one at the ruins
    for (let i = 0; i < 16; i++) {
      for (let tries = 0; tries < 60; tries++) {
        const x = (rand() - 0.5) * (w.size - 40);
        const z = (rand() - 0.5) * (w.size - 40);
        const d = Math.hypot(x, z);
        if (d < w.town.radius + 12) continue;
        if (w.surface(x, z) === 'water') continue;
        if (w.slope(x, z) > 0.5) continue;
        spawns.push([x, z, i === 0]);
        break;
      }
    }
    spawns.push([w.ruin.x, w.ruin.z + 6, true]);

    spawns.forEach(([x, z, elite], i) => {
      const root = new pc.Entity('shade-' + i);
      S.app.root.addChild(root);
      const tint = elite ? [0.5, 0.28, 0.72] : [0.28, 0.26, 0.42];
      const m = shadeMaterial(tint);
      ENEMY_MATS.push(m);
      const body = buildMeshEntity('body', coneGeo(0.46, 0.08, 1.5, 10), m, { castShadows: true });
      body.setLocalPosition(0, 0.75, 0);
      root.addChild(body);
      const hood = buildMeshEntity('hood', sphereGeo(0.3, 12, 8), m, { castShadows: true });
      hood.setLocalPosition(0, 1.44, 0);
      root.addChild(hood);
      const eyeMat = shadeMaterial([0.85, 0.5, 1.0]);
      eyeMat.emissiveIntensity = 2.2;
      for (const sx of [-1, 1]) {
        const eye = buildMeshEntity('eye', sphereGeo(0.05, 8, 6), eyeMat, {});
        eye.setLocalPosition(sx * 0.1, 1.46, 0.26);
        root.addChild(eye);
      }
      const y = S.world.height(x, z);
      root.setPosition(x, y + Math.sin(i) * 0.15, z);
      S.enemies.push({
        id: 'shade-' + i,
        root, body, hood, material: m,
        hp: elite ? 90 : 45, maxHp: elite ? 90 : 45,
        elite, home: { x, z },
        wander: { x, z }, wanderTimer: 0,
        attackTimer: 0, flash: 0, bob: rand() * 6.28,
        statuses: {}, dead: false
      });
    });
  }

  function mulberry(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ------------------------------------------------------------------ input
  function initInput() {
    const canvas = $('canvas');

    canvas.addEventListener('mousedown', (e) => {
      if (!S.ready) return;
      if (S.panel) return;
      if (!S.locked && !S.editing) {
        canvas.requestPointerLock && canvas.requestPointerLock();
        return;
      }
      if (e.button === 0) {
        if (S.editing) return;
        if (!S.locked) { canvas.requestPointerLock && canvas.requestPointerLock(); return; }
        castActive();
      }
      if (e.button === 2) togglePanel('weave');
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      S.locked = document.pointerLockElement === canvas;
      $('crosshair').classList.toggle('on', S.locked && S.mode === 'fps' && !S.panel);
    });

    document.addEventListener('mousemove', (e) => {
      if (!S.locked || S.panel) return;
      S.yaw -= e.movementX * 0.14;
      S.pitch = clamp(S.pitch - e.movementY * 0.14, -85, 85);
    });

    document.addEventListener('keydown', (e) => {
      if (!S.ready) return;
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;

      if (e.code === 'Escape') {
        if (S.editing) { cancelEdit(); return; }
        if (S.panel) { closePanel(); return; }
        document.exitPointerLock && document.exitPointerLock();
        return;
      }
      if (S.editing) { editKey(e); return; }

      if (e.code === 'KeyH') { togglePanel('help'); return; }
      if (e.code === 'KeyP') { togglePanel('tree'); return; }
      if (e.code === 'KeyR') { togglePanel('weave'); return; }
      if (e.code === 'KeyV') { S.mode = S.mode === 'fps' ? 'tps' : 'fps'; toast(S.mode === 'tps' ? 'Third person' : 'First person', 1200); return; }
      if (e.code === 'KeyE') { tryEdit(); return; }
      if (e.code === 'KeyF' && S.panel) { closePanel(); return; }
      if (e.code === 'Backquote') { S.active = S.slots.length - 1; rebuildHotbar(); return; }
      if (/^Digit[0-9]$/.test(e.code)) {
        const n = Number(e.code.slice(5));
        const idx = n === 0 ? 9 : n - 1;
        if (S.slots[idx]) { S.active = idx; rebuildHotbar(); }
        return;
      }
      if (e.code === 'KeyS' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveWorld(); return; }
      S.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
    });

    document.addEventListener('keyup', (e) => S.keys.delete(e.code));
    window.addEventListener('blur', () => S.keys.clear());
  }

  // ------------------------------------------------------------------ panels
  function togglePanel(name) {
    if (S.panel === name) { closePanel(); return; }
    closePanel();
    if (name === 'weave') buildWeave();
    if (name === 'tree') buildTree();
    S.panel = name;
    $(name).classList.add('open');
    document.exitPointerLock && document.exitPointerLock();
    $('crosshair').classList.remove('on');
  }

  function closePanel() {
    if (!S.panel) return;
    $(S.panel).classList.remove('open');
    S.panel = null;
    $('crosshair').classList.toggle('on', S.locked && S.mode === 'fps');
  }

  $('treeClose').onclick = closePanel;
  $('helpClose').onclick = closePanel;
  $('weaveClear').onclick = () => { S.weavePick = []; buildWeave(); };
  $('weaveMake').onclick = () => weaveSpells();

  // ------------------------------------------------------------------ hotbar
  function rebuildHotbar() {
    const bar = $('hotbar');
    bar.innerHTML = '';
    S.slots = S.slots.length ? S.slots : [];
    const base = VaelwynMagic.spellsOf();
    S.slots = base.slice(0, 10).map((id) => ({ kind: 'base', id, spell: VaelwynMagic.SPELLS[id] }));
    if (S.woven) S.slots.push({ kind: 'woven', id: S.woven.id, spell: S.woven });

    S.slots.forEach((slot, i) => {
      const el = document.createElement('div');
      el.className = 'slot' + (i === S.active ? ' active' : '') + (slot.kind === 'woven' ? ' woven' : '');
      const key = i < 9 ? String(i + 1) : i === 9 ? '0' : '`';
      const glyph = elementGlyph(slot.spell.element);
      el.innerHTML = '<span class="key">' + key + '</span><span class="glyph" style="color:' +
        elemColour(slot.spell.element) + '">' + glyph + '</span><span class="nm">' + slot.spell.name + '</span>';
      el.title = slot.spell.name + ' — ' + slot.spell.cost + ' mana';
      el.onclick = () => { S.active = i; rebuildHotbar(); };
      bar.appendChild(el);
    });
    if (S.active >= S.slots.length) S.active = 0;
    refreshHud();
  }

  function elementGlyph(el) {
    return ({ fire: '✦', wind: '≋', water: '❄', earth: '◆', plant: '❦', light: '☀', arcane: '✧' })[el] || '✧';
  }
  function elemColour(el) {
    const c = VaelwynMagic.ELEMENTS[el];
    if (!c) return '#ddd';
    return 'rgb(' + c.colour.map((v) => Math.round(v * 255)).join(',') + ')';
  }

  // ------------------------------------------------------------------ weave
  function buildWeave() {
    const list = $('spellList');
    list.innerHTML = '';
    S.weavePick = S.weavePick || [];
    const ids = VaelwynMagic.spellsOf();
    ids.forEach((id) => {
      const s = VaelwynMagic.SPELLS[id];
      const b = document.createElement('button');
      b.className = S.weavePick.includes(id) ? 'sel' : '';
      b.innerHTML = s.name + '<em>' + VaelwynMagic.ELEMENTS[s.element].name + ' · ' + VaelwynMagic.FORMS[s.form].name +
        ' · ' + s.cost + ' mana</em>';
      b.onclick = () => {
        const at = S.weavePick.indexOf(id);
        if (at >= 0) S.weavePick.splice(at, 1);
        else if (S.weavePick.length < 2) S.weavePick.push(id);
        else S.weavePick = [S.weavePick[1], id];
        buildWeave();
      };
      list.appendChild(b);
    });

    const a = S.weavePick[0] ? VaelwynMagic.SPELLS[S.weavePick[0]] : null;
    const b = S.weavePick[1] ? VaelwynMagic.SPELLS[S.weavePick[1]] : null;
    $('pickA').innerHTML = '<small>first</small><b>' + (a ? a.name : '—') + '</b>';
    $('pickB').innerHTML = '<small>second</small><b>' + (b ? b.name : '—') + '</b>';

    const out = $('weaveResult');
    if (S.weavePick.length === 2) {
      const r = VaelwynMagic.combine(S.weavePick[0], S.weavePick[1]);
      if (r.ok) {
        const sp = r.spell;
        out.style.display = 'block';
        out.innerHTML = '<h3>' + sp.name + '</h3>' +
          '<span class="tag">' + VaelwynMagic.FORMS[sp.form].name + '</span>' +
          '<span class="tag">' + VaelwynMagic.ELEMENTS[sp.element].name + '</span>' +
          '<span class="tag">' + sp.cost + ' mana</span>' +
          '<span class="tag">' + (sp.recipe ? 'named weave' : 'improvised') + '</span>' +
          '<p>' + (sp.description || 'An improvised working: the two spells collapse into one.') + '</p>';
        $('weaveMake').disabled = false;
      } else {
        out.style.display = 'block';
        out.innerHTML = '<h3>Nothing holds</h3><p>' + r.reason + '</p>';
        $('weaveMake').disabled = true;
      }
    } else {
      out.style.display = 'none';
      $('weaveMake').disabled = true;
    }
  }

  function weaveSpells() {
    if (!S.weavePick || S.weavePick.length < 2) return;
    const r = VaelwynMagic.combine(S.weavePick[0], S.weavePick[1]);
    if (!r.ok) return;
    S.woven = r.spell;
    S.active = 10;
    rebuildHotbar();
    closePanel();
    toast('Woven: ' + r.spell.name, 3200);
    S.progress.points += 1;
    refreshHud();
  }

  // ------------------------------------------------------------------ casting
  function activeSpell() {
    const slot = S.slots[S.active];
    return slot ? slot.spell : VaelwynMagic.SPELLS.ember;
  }

  function castActive() {
    if (S.caster.cooldown > 0) return;
    castSpell(activeSpell());
  }

  function castById(id) {
    const s = VaelwynMagic.SPELLS[id];
    if (s) castSpell(s);
  }

  function castSpell(spell) {
    S.mods = VaelwynProgression.modifiers(S.progress);
    let cost = VaelwynMagic.costOf(spell, S.mods);
    if (spell.derivedFrom) cost = Math.round(cost * (1 - Math.min(0.6, S.mods.fusionCost || 0)));
    if (S.caster.mana < cost) {
      toast('Not enough mana.', 1500);
      return;
    }
    S.caster.mana -= cost;
    S.caster.cooldown = spell.form === 'beam' ? 0.5 : 0.34;

    const dir = S.camera.forward.clone();
    const origin = S.camera.getPosition().clone();
    const aim = aimPoint(dir);

    switch (spell.form) {
      case 'projectile': launchProjectile(spell, origin, dir); break;
      case 'cone': castCone(spell, origin, dir); break;
      case 'beam': castBeam(spell, origin, dir); break;
      case 'field': castField(spell, aim); break;
      case 'pulse': castPulse(spell, aim); break;
      case 'tether': castTether(spell, origin, dir); break;
      default: castSelf(spell); break;
    }
    refreshHud();
  }

  function aimPoint(dir) {
    const w = S.world;
    const o = S.camera.getPosition();
    const p = new pc.Vec3();
    for (let d = 0.6; d < 60; d += 0.4) {
      p.copy(o).add(dir.clone().mulScalar(d));
      if (p.y <= w.height(p.x, p.z)) return p;
    }
    return p.copy(o).add(dir.clone().mulScalar(60));
  }

  // --- effects ----------------------------------------------------------
  function addEffect(entity, life, updateFn) {
    S.app.root.addChild(entity);
    S.effects.push({ entity, life, maxLife: life, update: updateFn, t: 0 });
    return entity;
  }

  function fadeMaterial(m) {
    return m;
  }

  function launchProjectile(spell, origin, dir) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissiveIntensity = 4.0;
    mat.useLighting = false;
    mat.update();
    const globe = buildMeshEntity('spell', sphereGeo(0.16 + (spell.power || 10) * 0.004, 12, 8), mat, {});
    globe.setPosition(origin.x + dir.x * 0.7, origin.y - 0.18 + dir.y * 0.7, origin.z + dir.z * 0.7);
    S.app.root.addChild(globe);

    const light = new pc.Entity('spelllight');
    light.addComponent('light', {
      type: 'omni', color: new pc.Color(colour[0], colour[1], colour[2]), intensity: 0.55, range: 7, castShadows: false
    });
    globe.addChild(light);

    const speed = 26;
    const vel = dir.clone().mulScalar(speed);
    const world = S.world;
    let life = 2.2;

    S.effects.push({
      entity: globe, t: 0, maxLife: life, life,
      update: (e, dt) => {
        const p = e.getPosition();
        vel.y -= 2.4 * dt;
        const nx = p.x + vel.x * dt, ny = p.y + vel.y * dt, nz = p.z + vel.z * dt;
        e.setPosition(nx, ny, nz);

        // enemy hit
        for (const en of S.enemies) {
          if (en.dead) continue;
          const ep = en.root.getPosition();
          if (Math.hypot(nx - ep.x, ny - (ep.y + 1), nz - ep.z) < 0.85) {
            impact(spell, new pc.Vec3(nx, ny, nz));
            e.destroy();
            return false;
          }
        }
        // ground hit
        if (ny <= world.height(nx, nz) + 0.1) {
          impact(spell, new pc.Vec3(nx, world.height(nx, nz) + 0.1, nz));
          e.destroy();
          return false;
        }
        if (Math.abs(nx) > world.half || Math.abs(nz) > world.half) { e.destroy(); return false; }
        return true;
      }
    });
  }

  function impact(spell, point) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const radius = Math.max(0.9, spell.radius || 1.5);
    // burst
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissiveIntensity = 3;
    mat.useLighting = false;
    mat.opacity = 0.85;
    mat.blendType = pc.BLEND_NORMAL;
    mat.depthWrite = false;
    mat.update();
    const burst = buildMeshEntity('burst', sphereGeo(radius, 14, 9), mat, {});
    burst.setPosition(point);
    addEffect(burst, 0.34, (e, dt, k) => {
      const s = 0.35 + k * 0.9;
      e.setLocalScale(s, s, s);
      mat.opacity = 0.85 * (1 - k);
      mat.update();
      if (k >= 1) { e.destroy(); return false; }
      return true;
    });

    damageArea(point, radius, spell);
    applySurface(spell, point);
    S.shake = Math.min(0.5, S.shake + 0.18);
  }

  function damageArea(point, radius, spell) {
    const mods = VaelwynProgression.modifiers(S.progress);
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const dist = Math.hypot(point.x - ep.x, (point.y - (ep.y + 0.9)) * 0.6, point.z - ep.z);
      if (dist > radius + 0.6) continue;
      const dmg = VaelwynMagic.damageOf(spell, mods, en) * (1 - clamp(dist / (radius + 0.6), 0, 0.6));
      hurtEnemy(en, dmg, spell, point);
    }
  }

  function hurtEnemy(en, dmg, spell, from) {
    en.hp -= dmg;
    en.flash = 1;
    if (spell.status) {
      en.statuses[spell.status.id] = { t: spell.status.duration || 3, dps: spell.status.dps || 0 };
    }
    // knockback
    const ep = en.root.getPosition();
    const dx = ep.x - from.x, dz = ep.z - from.z;
    const len = Math.hypot(dx, dz) || 1;
    en.root.setPosition(ep.x + (dx / len) * 0.35, ep.y, ep.z + (dz / len) * 0.35);
    if (en.hp <= 0) killEnemy(en);
  }

  function killEnemy(en) {
    en.dead = true;
    const ep = en.root.getPosition();
    S.effects.push({
      entity: en.root, t: 0, maxLife: 0.6, life: 0.6,
      update: (e, dt, k) => {
        e.setLocalScale(1 + k * 0.5, Math.max(0.05, 1 - k), 1 + k * 0.5);
        e.translateLocal(0, dt * 0.6, 0);
        if (k >= 1) { e.destroy(); return false; }
        return true;
      }
    });
    S.enemies = S.enemies.filter((x) => x !== en);
    S.progress.points += en.elite ? 5 : 2;
    toast((en.elite ? 'The bound shade comes apart.' : 'A shade thins into mist.') + ' +' + (en.elite ? 5 : 2) + ' path points', 2400);
    refreshHud();
    buildTree();
    S.shake = Math.min(0.6, S.shake + 0.25);
  }

  function castCone(spell, origin, dir) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const range = spell.range || 10;
    const half = (spell.radius || 6) / 2;
    const geo = coneGeo(0.35, half, range, 14);
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissiveIntensity = 2.2;
    mat.useLighting = false;
    mat.opacity = 0.5;
    mat.blendType = pc.BLEND_ADDITIVE;
    mat.depthWrite = false;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();
    const e = buildMeshEntity('cone', geo, mat, {});
    // cone geometry points +y; aim it along dir
    const start = origin.clone().add(dir.clone().mulScalar(range / 2));
    e.setPosition(start);
    const q = new pc.Quat().setFromDirections(new pc.Vec3(0, 1, 0), dir.clone().normalize());
    e.setRotation(q);
    addEffect(e, 0.3, (ent, dt, k) => {
      mat.opacity = 0.5 * (1 - k);
      mat.update();
      if (k >= 1) { ent.destroy(); return false; }
      return true;
    });

    // damage everything in the wedge
    const mods = VaelwynProgression.modifiers(S.progress);
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const to = new pc.Vec3(ep.x - origin.x, 0, ep.z - origin.z);
      const dist = to.length();
      if (dist > range) continue;
      const dot = to.clone().normalize().dot(new pc.Vec3(dir.x, 0, dir.z).normalize());
      if (dot < 0.55) continue;
      hurtEnemy(en, VaelwynMagic.damageOf(spell, mods, en), spell, origin);
    }
    applySurface(spell, origin.clone().add(dir.clone().mulScalar(Math.min(4, range))));
  }

  function castBeam(spell, origin, dir) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const range = spell.range || 14;
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissiveIntensity = 5;
    mat.useLighting = false;
    mat.opacity = 0.75;
    mat.blendType = pc.BLEND_ADDITIVE;
    mat.depthWrite = false;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();
    const geo = coneGeo(0.28, 1.1 + (spell.radius || 2) * 0.35, range, 16);
    const e = buildMeshEntity('beam', geo, mat, {});
    e.setPosition(origin.clone().add(dir.clone().mulScalar(range / 2)).add(new pc.Vec3(0, -0.15, 0)));
    e.setRotation(new pc.Quat().setFromDirections(new pc.Vec3(0, 1, 0), dir.clone().normalize()));

    const light = new pc.Entity('beamlight');
    light.addComponent('light', { type: 'omni', color: new pc.Color(colour[0], colour[1], colour[2]), intensity: 1.2, range: 12 });
    e.addChild(light);

    addEffect(e, 0.28, (ent, dt, k) => {
      mat.opacity = 0.75 * (1 - k);
      mat.update();
      if (k >= 1) { ent.destroy(); return false; }
      return true;
    });

    // continuous damage along the beam
    const mods = VaelwynProgression.modifiers(S.progress);
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const to = new pc.Vec3(ep.x - origin.x, ep.y + 1 - origin.y, ep.z - origin.z);
      const along = to.dot(dir);
      if (along < 0 || along > range) continue;
      const perp = to.clone().sub(dir.clone().mulScalar(along)).length();
      if (perp > 1.8 + (spell.radius || 2) * 0.35) continue;
      hurtEnemy(en, VaelwynMagic.damageOf(spell, mods, en) * 0.55, spell, origin);
    }
    applySurface(spell, origin.clone().add(dir.clone().mulScalar(Math.min(range, 6))));
    S.shake = Math.min(0.45, S.shake + 0.1);
  }

  function castField(spell, point) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const radius = spell.radius || 5;
    const geo = discGeo(radius, 40);
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissiveIntensity = 1.4;
    mat.useLighting = false;
    mat.opacity = 0.55;
    mat.blendType = pc.BLEND_ADDITIVE;
    mat.depthWrite = false;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();
    const e = buildMeshEntity('field', geo, mat, {});
    e.setPosition(point.x, point.y + 0.08, point.z);

    addEffect(e, 1.2, (ent, dt, k) => {
      const s = 0.4 + k * 0.75;
      ent.setLocalScale(s, 1, s);
      mat.opacity = 0.5 * (1 - k * 0.8);
      mat.update();
      if (k >= 1) { ent.destroy(); return false; }
      return true;
    });

    const mods = VaelwynProgression.modifiers(S.progress);
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      if (Math.hypot(ep.x - point.x, ep.z - point.z) > radius) continue;
      hurtEnemy(en, VaelwynMagic.damageOf(spell, mods, en), spell, point);
    }
    scatterGround(point, radius, spell);
    applySurface(spell, point);
  }

  function castPulse(spell, point) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const radius = spell.radius || 5;
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissiveIntensity = 2.6;
    mat.useLighting = false;
    mat.opacity = 0.5;
    mat.blendType = pc.BLEND_ADDITIVE;
    mat.depthWrite = false;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();
    const e = buildMeshEntity('pulse', sphereGeo(1, 18, 12), mat, {});
    e.setPosition(point);
    addEffect(e, 0.55, (ent, dt, k) => {
      const s = 0.4 + k * radius;
      ent.setLocalScale(s, s, s);
      mat.opacity = 0.5 * (1 - k);
      mat.update();
      if (k >= 1) { ent.destroy(); return false; }
      return true;
    });
    damageArea(point, radius, spell);
    applySurface(spell, point);
  }

  function castTether(spell, origin, dir) {
    // find the nearest enemy in front, otherwise lash the ground
    let best = null, bestDist = 1e9;
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const to = new pc.Vec3(ep.x - origin.x, ep.y + 1 - origin.y, ep.z - origin.z);
      const along = to.dot(dir);
      if (along < 0.5 || along > (spell.range || 18)) continue;
      const perp = to.clone().sub(dir.clone().mulScalar(along)).length();
      if (perp > 2.4) continue;
      if (along < bestDist) { bestDist = along; best = en; }
    }
    const point = best
      ? best.root.getPosition().clone().add(new pc.Vec3(0, 0.9, 0))
      : aimPoint(dir);
    if (best) hurtEnemy(best, VaelwynMagic.damageOf(spell, VaelwynProgression.modifiers(S.progress), best), spell, origin);

    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissiveIntensity = 1.8;
    mat.useLighting = false;
    mat.opacity = 0.8;
    mat.blendType = pc.BLEND_NORMAL;
    mat.depthWrite = false;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();

    const from = origin.clone().add(new pc.Vec3(0, -0.25, 0));
    const len = from.distance(point);
    const geo = coneGeo(0.09, 0.09, len, 6);
    const e = buildMeshEntity('tether', geo, mat, {});
    e.setPosition(from.clone().add(point).mulScalar(0.5));
    const d = point.clone().sub(from).normalize();
    e.setRotation(new pc.Quat().setFromDirections(new pc.Vec3(0, 1, 0), d));
    addEffect(e, 0.7, (ent, dt, k) => {
      mat.opacity = 0.8 * (1 - k);
      mat.update();
      if (k >= 1) { ent.destroy(); return false; }
      return true;
    });
    if (best) scatterGround(best.root.getPosition(), 2.2, spell);
    applySurface(spell, point);
  }

  function castSelf(spell) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const p = S.camera.getPosition();
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissiveIntensity = 2.2;
    mat.useLighting = false;
    mat.opacity = 0.4;
    mat.blendType = pc.BLEND_ADDITIVE;
    mat.depthWrite = false;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();
    const e = buildMeshEntity('aura', sphereGeo(0.9, 16, 10), mat, {});
    e.setPosition(p.x, p.y - 0.7, p.z);
    addEffect(e, 0.8, (ent, dt, k) => {
      const s = 1 + k * 0.35;
      ent.setLocalScale(s, s * 1.4, s);
      mat.opacity = 0.4 * (1 - k);
      mat.update();
      if (k >= 1) { ent.destroy(); return false; }
      return true;
    });

    if (spell.teleport) {
      const dir = S.camera.forward.clone(); dir.y = 0; dir.normalize();
      const nx = S.player.position.x + dir.x * spell.teleport;
      const nz = S.player.position.z + dir.z * spell.teleport;
      if (Math.abs(nx) < S.world.half - 2 && Math.abs(nz) < S.world.half - 2) {
        S.player.position.x = nx;
        S.player.position.z = nz;
        S.player.position.y = S.world.height(nx, nz) + 0.1;
        toast('You step through.', 1600);
      }
    }
    if (spell.armour) {
      S.ward = { t: spell.duration || 8, armour: spell.armour };
      toast('Ward raised for ' + Math.round(spell.duration || 8) + 's.', 2200);
    }
    if (spell.light) {
      if (S.mageLight) S.mageLight.destroy();
      const l = new pc.Entity('magelight');
      l.addComponent('light', { type: 'omni', color: new pc.Color(1, 0.95, 0.78), intensity: 1.4, range: 16, castShadows: false });
      S.app.root.addChild(l);
      S.mageLight = l;
      setTimeout(() => { if (S.mageLight === l) { l.destroy(); S.mageLight = null; } }, (spell.duration || 20) * 1000);
    }
    applySurface(spell, S.player.position);
  }

  // --- surface reactions and decals -------------------------------------
  function applySurface(spell, point) {
    if (!S.world || !spell.element) return;
    const surf = S.world.surface(point.x, point.z);
    const reactions = VaelwynMagic.react(spell.element, surf);
    if (!reactions.length) return;
    for (const r of reactions) {
      const colour = decalColour(r.kind, spell.element);
      spawnDecal(point, Math.max(1.2, r.radius || 1.8), colour, r.kind);
      if (!S.reactionNotice || Date.now() - S.reactionNotice > 4500) {
        S.reactionNotice = Date.now();
        toast(r.label + '.', 2000);
      }
      if (r.kind === 'ignite' || r.kind === 'steam') {
        scatterGround(point, 1.6, spell);
      }
      if (r.kind === 'bloom' || r.kind === 'soak') scatterGround(point, 2.2, spell, true);
    }
  }

  function decalColour(kind, element) {
    switch (kind) {
      case 'ignite': case 'scorch': return [0.16, 0.13, 0.11];
      case 'steam': return [0.78, 0.82, 0.85];
      case 'bloom': return [0.42, 0.62, 0.3];
      case 'crack': return [0.36, 0.32, 0.28];
      case 'damp': case 'soak': return [0.26, 0.31, 0.26];
      case 'mound': return [0.4, 0.33, 0.24];
      case 'ripple': return [0.36, 0.55, 0.6];
      default: return VaelwynMagic.ELEMENTS[element] ? VaelwynMagic.ELEMENTS[element].colour.map((v) => v * 0.5) : [0.4, 0.4, 0.4];
    }
  }

  function spawnDecal(point, radius, colour, kind) {
    if (S.decals.length > 46) {
      const old = S.decals.shift();
      if (old.entity) old.entity.destroy();
    }
    const segs = 18, rings = 3;
    const pos = [0, 0, 0], idx = [], uv = [0.5, 0.5];
    for (let r = 1; r <= rings; r++) {
      const rad = (r / rings) * radius;
      for (let s = 0; s <= segs; s++) {
        const t = (s / segs) * Math.PI * 2;
        const x = point.x + Math.cos(t) * rad, z = point.z + Math.sin(t) * rad;
        pos.push(x - point.x, S.world.height(x, z) - point.y + 0.06, z - point.z);
        uv.push(0.5 + Math.cos(t) * 0.5, 0.5 + Math.sin(t) * 0.5);
      }
    }
    for (let s = 0; s < segs; s++) idx.push(0, s + 2, s + 1);
    for (let r = 1; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = 1 + (r - 1) * (segs + 1) + s, b = a + segs + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const m = new pc.StandardMaterial();
    m.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    m.roughness = 1;
    m.opacity = 0.92;
    m.blendType = pc.BLEND_NORMAL;
    m.depthWrite = false;
    m.update();
    const e = buildMeshEntity('decal-' + kind, { pos, idx, uv }, m, {});
    e.setPosition(point.x, point.y, point.z);
    S.app.root.addChild(e);
    S.decals.push({ entity: e, life: 90, t: 0, material: m });
  }

  // small scattering of motes / leaves for surface feedback
  function scatterGround(point, radius, spell, gentle) {
    const colour = gentle ? [0.5, 0.75, 0.4] : VaelwynMagic.ELEMENTS[spell.element].colour;
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(colour[0], colour[1], colour[2]);
    mat.emissive = new pc.Color(colour[0], colour[1], colour[2]);
    mat.useLighting = false;
    mat.emissiveIntensity = 1.2;
    mat.update();
    const geo = sphereGeo(0.06, 6, 4);
    for (let i = 0; i < 7; i++) {
      const e = buildMeshEntity('mote', geo, mat, {});
      const a = Math.random() * Math.PI * 2, r = Math.random() * radius;
      const x = point.x + Math.cos(a) * r, z = point.z + Math.sin(a) * r;
      e.setPosition(x, S.world.height(x, z) + 0.15, z);
      let vy = 1 + Math.random() * 1.6;
      addEffect(e, 0.7 + Math.random() * 0.4, (ent, dt, k) => {
        vy -= 3.2 * dt;
        const p = ent.getPosition();
        ent.setPosition(p.x + Math.sin(k * 6) * dt * 0.4, p.y + vy * dt, p.z + Math.cos(k * 5) * dt * 0.4);
        if (k >= 1) { ent.destroy(); return false; }
        return true;
      });
    }
  }

  // ------------------------------------------------------------------ tick
  function tick(dt) {
    const world = S.world;
    if (!world) return;

    // cooldowns
    S.caster.cooldown = Math.max(0, S.caster.cooldown - dt);
    S.caster.lastCast += dt;

    // regeneration
    S.mods = VaelwynProgression.modifiers(S.progress);
    const combat = S.enemies.some((e) => {
      const p = e.root.getPosition();
      return !e.dead && Math.hypot(p.x - S.player.position.x, p.z - S.player.position.z) < 16;
    });
    S.caster.mana = Math.min(S.mods.maxMana, S.caster.mana + S.mods.manaRegen * dt * (combat ? 0.7 : 1.35));
    if (!combat) S.caster.health = Math.min(S.mods.maxHealth, S.caster.health + S.mods.regen * dt);
    if (S.ward) { S.ward.t -= dt; if (S.ward.t <= 0) S.ward = null; }

    if (S.editing) {
      updateEdit(dt);
    } else if (!S.panel) {
      updateMovement(dt);
    }

    updateCamera(dt);
    updateEnemies(dt, combat);
    updateEffects(dt);
    updateDecals(dt);
    updateHudLabels();
    refreshHud();

    if (S.render) S.render.update(dt);
  }

  function updateMovement(dt) {
    const k = S.keys;
    const fwd = k.has('KeyW') ? 1 : 0, back = k.has('KeyS') ? 1 : 0;
    const left = k.has('KeyA') ? 1 : 0, right = k.has('KeyD') ? 1 : 0;
    // camera-relative movement
    const rad = S.yaw * Math.PI / 180;
    const sin = Math.sin(rad), cos = Math.cos(rad);
    let wishX = 0, wishZ = 0;
    if (fwd) { wishX -= sin; wishZ -= cos; }
    if (back) { wishX += sin; wishZ += cos; }
    if (left) { wishX -= cos; wishZ += sin; }
    if (right) { wishX += cos; wishZ -= sin; }
    const shifting = k.has('ShiftLeft') || k.has('ShiftRight');

    S.player.speed = S.mods.moveSpeed;
    S.player.jumpSpeed = S.mods.jump;
    S.player.update(dt, {
      wish: { x: wishX, z: wishZ },
      sprint: shifting,
      jump: k.has('Space'),
      speedMult: 1
    });
    if (k.has('Space')) k.delete('Space');
  }

  function updateCamera(dt) {
    const cam = S.camera;
    const eye = S.player.eyePosition();
    const yawR = S.yaw * Math.PI / 180, pitchR = S.pitch * Math.PI / 180;
    const fwd = new pc.Vec3(-Math.sin(yawR) * Math.cos(pitchR), Math.sin(pitchR), -Math.cos(yawR) * Math.cos(pitchR));

    // head bob while walking
    const speed = Math.hypot(S.player.velocity.x, S.player.velocity.z);
    const bob = Math.sin(S.player.stepPhase) * Math.min(0.055, speed * 0.008);

    if (S.mode === 'fps') {
      cam.setPosition(eye.x, eye.y + bob, eye.z);
      S.body.enabled = false;
    } else {
      const back = fwd.clone().mulScalar(-4.2);
      const p = new pc.Vec3(eye.x + back.x, eye.y + back.y + 0.9, eye.z + back.z);
      const ground = S.world.height(p.x, p.z) + 0.7;
      if (p.y < ground) p.y = ground;
      cam.setPosition(p.x, p.y, p.z);
      cam.lookAt(new pc.Vec3(eye.x, eye.y - 0.1, eye.z));
      cam.rotateLocal(0, 0, 0);
      S.body.enabled = true;
      S.body.setPosition(S.player.position.x, S.player.position.y, S.player.position.z);
      // face the way the camera looks
      const bodyYaw = S.yaw + (speed > 0.4 ? Math.atan2(-S.player.velocity.x, -S.player.velocity.z) * 0 : 0);
      S.body.setEulerAngles(0, S.yaw, 0);
    }
    if (S.mode === 'fps') {
      cam.setEulerAngles(S.pitch, S.yaw, 0);
    }

    // shake
    if (S.shake > 0.001) {
      S.shake *= Math.max(0, 1 - dt * 7);
      cam.setPosition(
        cam.getPosition().x + (Math.random() - 0.5) * S.shake * 0.12,
        cam.getPosition().y + (Math.random() - 0.5) * S.shake * 0.12,
        cam.getPosition().z + (Math.random() - 0.5) * S.shake * 0.12
      );
    }
  }

  function updateEnemies(dt, inCombat) {
    const w = S.world;
    const pp = S.player.position;
    for (const en of S.enemies) {
      if (en.dead) continue;
      const p = en.root.getPosition();
      const dist = Math.hypot(p.x - pp.x, p.z - pp.z);

      // status ticks
      let frozen = false;
      for (const key of Object.keys(en.statuses)) {
        const st = en.statuses[key];
        st.t -= dt;
        if (st.dps) en.hp -= st.dps * dt;
        if (key === 'entangle' || key === 'chill') frozen = key === 'entangle';
        if (st.t <= 0) delete en.statuses[key];
      }
      if (en.hp <= 0) { killEnemy(en); continue; }

      // flash
      if (en.flash > 0) {
        en.flash = Math.max(0, en.flash - dt * 3.2);
        en.material.emissiveIntensity = 0.18 + en.flash * 2.6;
        en.material.update();
      }

      // movement: drift toward the player when close, otherwise wander
      let tx = en.wander.x, tz = en.wander.z;
      let speed = 1.1;
      if (dist < 17 && !frozen) {
        tx = pp.x; tz = pp.z;
        speed = en.elite ? 2.7 : 2.1;
      }
      const dx = tx - p.x, dz = tz - p.z;
      const len = Math.hypot(dx, dz) || 1;
      if (!frozen && len > 0.5) {
        let nx = p.x + (dx / len) * speed * dt;
        let nz = p.z + (dz / len) * speed * dt;
        if (Math.abs(nx) > w.half - 3) nx = p.x;
        if (Math.abs(nz) > w.half - 3) nz = p.z;
        const gy = w.height(nx, nz);
        en.root.setPosition(nx, gy + Math.sin((en.bob += dt * 1.7)) * 0.08, nz);
        en.root.setEulerAngles(0, Math.atan2(dx, dz) * 180 / Math.PI, 0);
      } else if (!frozen) {
        en.wanderTimer -= dt;
        if (en.wanderTimer <= 0) {
          en.wanderTimer = 3 + Math.random() * 5;
          const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 7;
          en.wander.x = clamp(en.home.x + Math.cos(a) * r, -w.half + 6, w.half - 6);
          en.wander.z = clamp(en.home.z + Math.sin(a) * r, -w.half + 6, w.half - 6);
        }
      }

      // melee
      en.attackTimer -= dt;
      if (dist < 1.9 && en.attackTimer <= 0 && !frozen) {
        en.attackTimer = 1.25;
        let dmg = en.elite ? 12 : 7;
        const armour = (S.mods.armour || 0) + (S.ward ? S.ward.armour : 0);
        dmg *= 1 - clamp(armour, 0, 0.75);
        S.caster.health -= dmg;
        S.shake = Math.min(0.7, S.shake + 0.3);
        flashDamage();
        if (S.caster.health <= 0) die();
      }
    }
    if (inCombat) S.combatTimer = 0;
  }

  function flashDamage() {
    const d = $('damage');
    d.classList.add('on');
    setTimeout(() => d.classList.remove('on'), 120);
  }

  function die() {
    const respawn = S.world.spawn;
    S.player.position.x = respawn.x;
    S.player.position.z = respawn.z;
    S.player.position.y = S.world.height(respawn.x, respawn.z) + 0.1;
    S.caster.health = Math.round(S.mods.maxHealth * 0.6);
    S.caster.mana = S.mods.maxMana;
    toast('You wake on the road again. Something was lost.', 4200);
  }

  function updateEffects(dt) {
    for (let i = S.effects.length - 1; i >= 0; i--) {
      const fx = S.effects[i];
      fx.t += dt;
      const k = clamp(fx.t / fx.maxLife, 0, 1);
      let alive = true;
      try { alive = fx.update(fx.entity, dt, k) !== false; } catch (e) { alive = false; }
      if (!alive || k >= 1) S.effects.splice(i, 1);
    }
  }

  function updateDecals(dt) {
    for (let i = S.decals.length - 1; i >= 0; i--) {
      const d = S.decals[i];
      d.t += dt;
      if (d.t > d.life * 0.75) {
        d.material.opacity = Math.max(0, 0.92 * (1 - (d.t - d.life * 0.75) / (d.life * 0.25)));
        d.material.update();
      }
      if (d.t >= d.life) {
        d.entity.destroy();
        S.decals.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ hud
  function refreshHud() {
    const mods = S.mods || VaelwynProgression.modifiers(S.progress || VaelwynProgression.createState(0));
    const hp = Math.max(0, S.caster.health);
    setBar('hpfill', hp / mods.maxHealth);
    setBar('manafill', S.caster.mana / mods.maxMana);
    const spent = (S.progress && S.progress.points) || 0;
    setBar('xpfill', Math.min(1, spent / 12));
    $('hptext').textContent = Math.ceil(hp) + ' / ' + Math.round(mods.maxHealth);
    $('manatext').textContent = Math.ceil(S.caster.mana) + ' / ' + Math.round(mods.maxMana);
    $('treePoints').textContent = spent + ' points';

    if (S.slots[S.active]) {
      const s = S.slots[S.active];
      const cost = VaelwynMagic.costOf(s.spell, mods);
      $('perf').textContent = s.spell.name + ' · ' + cost + ' mana';
    }
    if (S.progress) {
      const cls = VaelwynProgression.classOf(S.progress);
      $('className').textContent = cls.name;
    }
  }

  function updateHudLabels() {
    const p = S.player.position;
    const w = S.world;
    const inTown = Math.hypot(p.x, p.z) < w.town.radius;
    const nearRuins = Math.hypot(p.x - w.ruin.x, p.z - w.ruin.z) < w.ruin.radius + 8;
    const place = inTown ? w.town.name : nearRuins ? 'The Fallen Ring' : 'The Vaelwyn reaches';
    $('placeName').textContent = place;
    const surf = w.surface(p.x, p.z);
    $('surfaceName').textContent = ({ organic: 'grass and soil', stone: 'cobblestone', water: 'water', mud: 'river mud', rock: 'bare rock' })[surf] || surf;

    if (place !== S.lastPlace) {
      S.lastPlace = place;
      if (!S.discovered.has(place)) {
        S.discovered.add(place);
        if (place !== 'The Vaelwyn reaches') {
          S.progress.points += 2;
          toast('Discovered: ' + place + ' (+2)', 3200);
          refreshHud();
          buildTree();
        }
      }
    }
  }

  // ------------------------------------------------------------------ progression ui
  function buildTree() {
    const list = $('branchList');
    if (!list) return;
    const byBranch = VaelwynProgression.byBranch();
    const state = S.progress;
    list.innerHTML = '';
    for (const key of Object.keys(VaelwynProgression.BRANCHES)) {
      const b = VaelwynProgression.BRANCHES[key];
      const col = document.createElement('div');
      col.className = 'branch';
      col.innerHTML = '<h4 style="color:' + b.colour + '">' + b.name + '</h4>';
      for (const node of byBranch[key]) {
        const owned = !!state.allocated[node.id];
        const can = !owned && VaelwynProgression.canAllocate(state, node.id).ok;
        const btn = document.createElement('button');
        btn.className = 'node ' + (owned ? 'owned' : can ? 'avail' : 'locked') + (node.crossover ? ' cross' : '');
        btn.innerHTML = '<b>' + node.name + '</b><small>' + node.cost + ' pt' + (node.cost > 1 ? 's' : '') +
          (node.crossover ? ' · cross' : '') + '</small>';
        btn.title = node.blurb;
        btn.onclick = () => {
          if (owned) return;
          const r = VaelwynProgression.allocate(state, node.id);
          if (!r.ok) { toast(r.reason, 1800); return; }
          S.mods = VaelwynProgression.modifiers(state);
          S.caster.health = Math.min(S.caster.health, S.mods.maxHealth);
          S.caster.mana = Math.min(S.caster.maxMana || S.mods.maxMana, S.mods.maxMana);
          persist();
          buildTree();
          refreshHud();
        };
        col.appendChild(btn);
      }
      list.appendChild(col);
    }
    $('className').textContent = VaelwynProgression.classOf(state).name;
    $('treePoints').textContent = state.points + ' points';
  }

  // ------------------------------------------------------------------ editing
  function targetObject() {
    const dir = S.camera.forward;
    const o = S.camera.getPosition();
    let best = null, bestT = 1e9;
    for (const obj of S.world.objects) {
      if (obj.kind === 'building') {
        // treat houses as a box: cheap sphere test around the centre at mid height
        const cx = obj.x, cy = obj.y + 2, cz = obj.z;
        const t = raySphere(o, dir, { x: cx, y: cy, z: cz }, 3.4);
        if (t !== null && t < bestT) { bestT = t; best = obj; }
      } else {
        const t = raySphere(o, dir, { x: obj.x, y: obj.y + 0.8, z: obj.z }, obj.kind === 'tree' ? 1.5 : 1.1);
        if (t !== null && t < bestT) { bestT = t; best = obj; }
      }
    }
    if (!best || bestT > 9) return null;
    return best;
  }

  function raySphere(o, d, c, r) {
    const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
    const b = ox * d.x + oy * d.y + oz * d.z;
    const cc = ox * ox + oy * oy + oz * oz - r * r;
    const disc = b * b - cc;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t > 0.2 ? t : null;
  }

  function tryEdit() {
    if (S.editing) return;
    const obj = targetObject();
    if (!obj) { toast('Nothing within reach to move.', 1600); return; }
    S.editing = {
      obj,
      start: { x: obj.x, y: obj.y, z: obj.z, rotation: obj.rotation || 0, disabled: !!obj.disabled },
      live: { x: obj.x, y: obj.y, z: obj.z, rotation: obj.rotation || 0 },
      entity: S.render.objectEntity(obj.id),
      ghost: null
    };
    document.exitPointerLock && document.exitPointerLock();
    $('editbar').classList.add('on');
    $('editName').textContent = obj.id;
    $('reticle').style.display = 'block';
    if (!S.editing.entity) {
      // batched vegetation: show a small marker instead
      const mat = new pc.StandardMaterial();
      mat.emissive = new pc.Color(1, 0.8, 0.3);
      mat.useLighting = false;
      mat.update();
      const g = buildMeshEntity('edit-ghost', coneGeo(0.5, 0.02, 1.6, 4), mat, {});
      S.app.root.addChild(g);
      S.editing.ghost = g;
    }
    toast('Editing ' + obj.id + '. Move with WASD, turn with Q/E, Enter to keep.', 4200);
  }

  function editKey(e) {
    const ed = S.editing;
    if (!ed) return;
    const step = e.shiftKey ? 0.05 : 0.5;
    const dir = S.camera.forward.clone();
    const right = new pc.Vec3(-dir.z, 0, dir.x).normalize();

    if (e.code === 'KeyW' || e.code === 'KeyS') {
      const s = e.code === 'KeyW' ? step : -step;
      ed.live.x += dir.x * s; ed.live.z += dir.z * s;
    }
    if (e.code === 'KeyA' || e.code === 'KeyD') {
      const s = e.code === 'KeyD' ? step : -step;
      ed.live.x += right.x * s; ed.live.z += right.z * s;
    }
    if (e.code === 'KeyQ') ed.live.rotation = (ed.live.rotation + 15) % 360;
    if (e.code === 'KeyE') ed.live.rotation = (ed.live.rotation + 345) % 360;
    if (e.code === 'KeyZ') ed.live.y += step * 0.4;
    if (e.code === 'KeyX') ed.live.y -= step * 0.4;
    if (e.code === 'Delete' || e.code === 'Backspace') { ed.live.disabled = true; commitEdit(); return; }
    if (e.code === 'Enter') { commitEdit(); return; }
    e.preventDefault();
    applyEditPreview();
  }

  function applyEditPreview() {
    const ed = S.editing;
    if (!ed) return;
    const obj = ed.obj;
    const ground = S.world.height(ed.live.x, ed.live.z);
    let y = ed.live.y;
    if (obj.kind !== 'building' && Math.abs(y - ground) > 12) y = ground;
    obj.x = ed.live.x; obj.z = ed.live.z;
    obj.rotation = ed.live.rotation;
    obj.y = Math.max(y, ground - 0.5);
    if (ed.entity) {
      ed.entity.setPosition(obj.x, obj.y, obj.z);
      ed.entity.setEulerAngles(obj.tilt || 0, obj.rotation, 0);
    }
    if (ed.ghost) ed.ghost.setPosition(obj.x, obj.y + 1.2, obj.z);
  }

  function commitEdit() {
    const ed = S.editing;
    if (!ed) return;
    S.overrides[ed.obj.id] = {
      x: +ed.live.x.toFixed(3),
      y: +ed.live.y.toFixed(3),
      z: +ed.live.z.toFixed(3),
      rotation: +ed.live.rotation.toFixed(1),
      disabled: !!ed.live.disabled
    };
    endEdit();
    toast('Saved ' + ed.obj.id + ' to world overrides.', 2600);
    persist();
    rebuildRegion();
  }

  function cancelEdit() {
    const ed = S.editing;
    if (!ed) return;
    ed.obj.x = ed.start.x; ed.obj.y = ed.start.y; ed.obj.z = ed.start.z;
    ed.obj.rotation = ed.start.rotation;
    endEdit();
  }

  function endEdit() {
    if (S.editing && S.editing.ghost) S.editing.ghost.destroy();
    S.editing = null;
    $('editbar').classList.remove('on');
    $('reticle').style.display = 'none';
  }

  function updateEdit(dt) {
    // nothing continuous; key events drive the edit
  }

  // ------------------------------------------------------------------ persistence
  function persist() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        seed: cfg.seed,
        overrides: S.overrides,
        progress: S.progress
      }));
    } catch (e) { /* storage may be unavailable */ }
  }

  function saveWorld() {
    persist();
    toast('World saved.', 1800);
  }

  async function rebuildRegion() {
    const keep = S.player ? { ...S.player.position } : null;
    await buildRegion();
    if (keep) {
      S.player.position.x = keep.x;
      S.player.position.z = keep.z;
      S.player.position.y = S.world.height(keep.x, keep.z) + 0.02;
      S.player.velocity.x = 0; S.player.velocity.y = 0; S.player.velocity.z = 0;
    }
    refreshHud();
  }

  // ------------------------------------------------------------------ go
  initInput();
  boot().catch((e) => {
    console.error(e);
    $('loadnote').textContent = 'failed: ' + e.message;
    window.vaelwynError = String(e && e.message || e);
  });
  window.addEventListener('beforeunload', () => { try { persist(); } catch (e) {} });
})();
