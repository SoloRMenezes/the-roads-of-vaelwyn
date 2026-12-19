/*
 * Vaelwyn runtime.
 * Wires the main menu, wardrobe, options, the generated region, the kinematic
 * player, spellcraft, enemies and the in-game object editor together. All
 * gameplay rules live in src/magic.js, src/progression.js and src/physics.js;
 * text lives in src/i18n.js and sound in src/audio.js. This file is
 * presentation + input.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // ------------------------------------------------------------------ constants
  const spellTestMode = new URLSearchParams(location.search).get('progression') !== '1';
  // Testing uses the same open catalogue as spells. Preserve normal progression
  // with ?progression=1.
  function prepareLook(raw) {
    const P = VaelwynProgression;
    if (!spellTestMode) return P.sanitiseLook(raw);
    return P.sanitiseLook(Object.assign({}, raw, {
      unlocked: P.CLOTHING_SETS.slice(),
      ownedWeapons: Object.keys(P.WEAPON_FIT)
    }));
  }
  const availableSpellIds = () => VaelwynMagic.knownSpells(S.learned, spellTestMode);
  const SAVE_KEY = 'vaelwyn.save.v1';
  const SETTINGS_KEY = 'vaelwyn.settings.v1';
  const ACH_KEY = 'vaelwyn.achievements.v1';
  const I = window.VaelwynI18n;
  const SFX = window.VaelwynAudio;
  const Exploration = window.VaelwynExploration;
  const SFXV = window.VaelwynSpellFX;
  const VFX = window.VaelwynVFX;
  const Mounts = window.VaelwynMounts;
  const t = (k, fb, vars) => I.t(k, fb, vars);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Torus helpers: the open world wraps at ±half, so every relative offset
  // (minimap, HUD hints, enemy ranges, spell hits) goes through the shortest
  // wrapped delta and behaves the same on either side of the seam.
  const wrapX = (x) => (S.world && S.world.wrap ? S.world.wrap(x) : x);
  const wrapZ = (z) => (S.world && S.world.wrap ? S.world.wrap(z) : z);
  const deltaX = (from, to) => (S.world && S.world.wrapDelta ? S.world.wrapDelta(from, to) : to - from);
  const deltaZ = (from, to) => (S.world && S.world.wrapDelta ? S.world.wrapDelta(from, to) : to - from);
  const tdist = (ax, az, bx, bz) => Math.hypot(deltaX(ax, bx), deltaZ(az, bz));

  // Localised lookups for rules content (races, callings, paths, spells).
  const tr = {
    race: (r) => I.L('race.' + r.id + '.name', r.name),
    epithet: (r) => I.L('race.' + r.id + '.epithet', r.epithet),
    raceBlurb: (r) => I.L('race.' + r.id + '.blurb', r.blurb),
    cls: (c) => I.L('class.' + c.id + '.name', c.name),
    role: (c) => I.L('class.' + c.id + '.role', c.role),
    clsBlurb: (c) => I.L('class.' + c.id + '.blurb', c.blurb),
    branch: (b, key) => I.L('branch.' + (key || b.id), b.name),
    node: (n) => I.L('node.' + n.id + '.name', n.name),
    nodeBlurb: (n) => I.L('node.' + n.id + '.blurb', n.blurb),
    element: (key) => I.L('element.' + key, (VaelwynMagic.ELEMENTS[key] || {}).name || key),
    form: (key) => I.L('form.' + key, (VaelwynMagic.FORMS[key] || {}).name || key),
    spell(sp) {
      if (!sp) return '';
      const id = String(sp.id || '');
      const tilde = id.indexOf('~');
      if (tilde > 0) {
        const baseId = id.slice(0, tilde);
        const base = VaelwynMagic.SPELLS[baseId];
        return t('spell.empowered') + ' ' + tr.spell(base ? Object.assign({ id: baseId }, base) : sp);
      }
      if (id.indexOf(':') > 0) {
        // improvised fusion: name built from its element and form
        if (I.getLang() !== 'en') return tr.element(sp.element) + ' ' + tr.form(sp.form);
        return sp.name;
      }
      return id ? I.L('spell.' + id, sp.name) : sp.name;
    },
    spellDesc(sp) {
      return I.L('spell.' + sp.id + '.desc', sp.description || t('panel.weave.improvisedDesc'));
    }
  };

  const cfg = { seed: 14281, houseCount: 32, radius: 2, overrides: {} };

  // ------------------------------------------------------------------ settings
  const DEFAULT_SETTINGS = {
    lang: 'en', fov: 68, sens: 100, master: 80, sfx: 80, ambience: 60,
    resolution: 100, render: 2, shadows: 2, foliage: 80, vfx: 2, quality: 1,
    view: 'first', headBob: true, screenFlash: true, shake: 100, bindings: null
  };
  function loadSettings() {
    const out = Object.assign({}, DEFAULT_SETTINGS);
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        for (const k of Object.keys(out)) if (typeof raw[k] === typeof out[k]) out[k] = raw[k];
      }
    } catch (e) { /* default */ }
    return out;
  }
  const settings = loadSettings();
  const Keys = window.VaelwynKeys;
  settings.bindings = Keys.sanitize(settings.bindings);
  let inputMap = Keys.reverse(settings.bindings);
  const inputCode = code => inputMap.get(code) || null;
  let listeningFor = null;
  function keyLabel(id) { return settings.bindings[id].map(Keys.display).join(' / '); }
  function refreshKeyLabels() {
    document.querySelectorAll('[data-keylabel]').forEach(el => { el.textContent = keyLabel(el.dataset.keylabel); });
  }
  function setBindings(bindings) {
    settings.bindings = Keys.sanitize(bindings);
    inputMap = Keys.reverse(settings.bindings);
    refreshKeyLabels();
    S.keys.clear(); S.guard = null; cancelHeldCast();
  }
  if (!I.LANGS[settings.lang]) settings.lang = 'en';
  I.setLang(settings.lang);

  const QUALITY_PRESETS = {
    0: { resolution: 65, render: 2, shadows: 1, foliage: 40, vfx: 0 },
    1: { resolution: 100, render: 2, shadows: 2, foliage: 80, vfx: 1 },
    2: { resolution: 100, render: 3, shadows: 2, foliage: 100, vfx: 2 }
  };
  function normalizeSettings() {
    if (!QUALITY_PRESETS[settings.quality]) settings.quality = 1;
    settings.fov = clamp(Math.round(settings.fov) || 68, 50, 100);
    settings.sens = clamp(Math.round(settings.sens), 25, 300);
    settings.master = clamp(settings.master, 0, 100);
    settings.sfx = clamp(settings.sfx, 0, 100);
    settings.ambience = clamp(settings.ambience, 0, 100);
    settings.resolution = clamp(settings.resolution, 50, 100);
    settings.render = clamp(Math.round((Number(settings.render) || 2) * 4) / 4, 1, 3);
    settings.shadows = clamp(Math.round(settings.shadows), 0, 2);
    settings.foliage = clamp(settings.foliage, 0, 100);
    settings.vfx = clamp(Math.round(settings.vfx === undefined ? 2 : settings.vfx), 0, 2);
    if (!I.LANGS[settings.lang]) settings.lang = 'en';
    if (settings.view !== 'third') settings.view = 'first';
    settings.headBob = settings.headBob !== false;
    settings.screenFlash = settings.screenFlash !== false;
    settings.shake = clamp(settings.shake === undefined ? 100 : settings.shake, 0, 100);
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------------------ look & wardrobe data
  const TINTS = [
    ['#17130f', 'tint.0'], ['#2f2318', 'tint.1'], ['#52371f', 'tint.2'], ['#7a4426', 'tint.3'],
    ['#b08a52', 'tint.4'], ['#8d8a83', 'tint.5'], ['#e2dccd', 'tint.6'], ['#9c5330', 'tint.7']
  ];
  const HAIR_NODE_NAMES = ['hair_Long', 'hair_Buns', 'hair_SimpleParted', 'hair_Short', 'hair_ShortF', 'hair_Beard', 'hair_Afro'];
  const WEAPON_CATS = VaelwynProgression.WEAPON_CATS;
  const weaponCategory = VaelwynProgression.weaponCategory;
  function hairNodeFor(gender, hair) {
    if (hair === 'none') return null;
    if (hair === 'short') return gender === 'female' ? 'hair_ShortF' : 'hair_Short';
    return { long: 'hair_Long', buns: 'hair_Buns', parted: 'hair_SimpleParted', afro: 'hair_Afro' }[hair] || null;
  }
  function hairChoices(gender) {
    const short = t('wardrobe.hair.short');
    return [['long', t('wardrobe.hair.long')], ['buns', t('wardrobe.hair.buns')],
      ['parted', t('wardrobe.hair.parted')], ['short', short], ['afro', t('wardrobe.hair.afro')],
      ['none', t('wardrobe.hair.none')]];
  }

  // ------------------------------------------------------------------ achievements
  const ACHIEVEMENTS = [
    { id: 'first_steps', icon: '⚑' }, { id: 'first_spell', icon: '✦' }, { id: 'weaver', icon: '✶' },
    { id: 'path_walker', icon: '❖' }, { id: 'called', icon: '♜' }, { id: 'traveler', icon: '⛰' },
    { id: 'explorer', icon: '⌖' }, { id: 'slayer', icon: '☠' }, { id: 'elite', icon: '♛' },
    { id: 'power', icon: '★' }, { id: 'master', icon: '✧' }, { id: 'walker', icon: '⇢' }
  ];

  // ------------------------------------------------------------------ state
  const S = {
    ready: false,
    started: false,
    seed: 14281,
    overrides: {},
    world: null,
    render: null,
    player: null,
    mount: null,
    app: null,
    camera: null,
    body: null,
    model: null,
    mode: 'fps',
    yaw: 0, pitch: -4, bodyYaw: null,
    keys: new Set(),
    locked: false,
    openDoors: new Set(), npcDoors: new Map(), sealedDoors: new Set(), learned: [], veil: null, binds: null, bindPage: 0, bookPage: 0, bookStyle: 0, bookColour: 0,
    items: ['fists', 'food', 'food', 'food'], itemSlot: 0, dropped: [],
    slots: [],           // { kind:'base'|'woven', id, spell }
    active: 1,
    caster: { health: 100, mana: 100, cooldown: 0, lastCast: 0 },
    testFlight: false,
    casting: null, guard: null, step: null, plants: [], icePiles: [],
    flight: null,        // { t, max, upkeep } while wind flight is held
    haste: null,         // { t, max, mul } while Jilwer quickens the stride
    progress: null,
    mods: null,
    calling: null,
    grown: null,
    enemies: [],
    npcs: [],
    animals: [],
    enemyShots: [],
    colGrid: null,
    effects: [],
    decals: [],
    editing: null,
    toastQueue: [],
    shake: 0, shakeT: 0,
    swing: null, attackCd: 0, attackT: 0, attackKick: 0, attackN: 0, meleeCharge: 0, hitStop: 0,
    vm: null, vmSeq: 0,
    dealDamageCooldown: 0,
    discovered: new Set(),
    exp: Exploration.newState(),
    customMarkers: [],
    navTarget: null,
    mapView: null,
    panel: null,
    charName: '',
    hasSave: false,
    look: prepareLook(VaelwynProgression.defaultLook()),
    pendingRace: 'vaelwynian',
    raceRolling: false,
    rollPreviewRace: null,
    rolledOnce: false,
    waypoints: [],
    woven: null, wovenList: [],
    restore: null,       // player/vitals/spell restored from the save on the next enterGame
    inDemon: false,
    previewCat: 'fists',
    previewWeapon: null,
    punchHand: 0,
    screen: 'title',
    optionsInGame: false,
    optionsPage: 'main',
    optionsReturn: 'title',
    wardrobeReturn: 'title',
    achievements: {},
    stats: { kills: 0, eliteKills: 0, walked: 0, biomes: [] },
    earned: 0,
    enemyChunks: new Set(),
    lifeChunks: new Set(),
    lastPlace: '',
    lastRegion: '',
    labelT: 0,
    nearMarker: null,
    nearDist: 0,
    discoveryT: 0,
    hudRev: 0,
    _hudSig: '',
    _badgeSig: '',
    labels: { place: '', where: '', hint: '' },
    combatTimer: 0,
    mapT: 0,
    mapDirty: true,
    perfT: 0,
    fps: 60,
    _fpsAcc: 0,
    _fpsN: 0,
    playT: 0,
    slowT: 0,
    hudT: 0, hudDirty: true, achT: 0, bodyPose: null, planarSpeed: 0, _slowAcc: 0, entering: false,
    autoLow: false,
    castT: 0,
    castAnim: null, pendingSpell: null,
    castOrbs: [],
    stepIdx: 0,
    groundedLast: true,
    foliageApplied: 80,
    camDist: 4.2, camBlock: 1, eyeH: 1.62, camBlockedNow: false,
    camPrevMode: null, camBlendT: 1, camBlendFrom: null,
    previewReady: false
  };

  // ------------------------------------------------------------------ utils
  function toast(text, ms) {
    const box = $('toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    box.appendChild(el);
    while (box.children.length > 4) box.removeChild(box.firstChild);
    setTimeout(() => {
      el.classList.add('fade');
      setTimeout(() => el.remove(), 420);
    }, ms || 2600);
  }

  function setBar(id, frac) {
    const el = $(id);
    if (!el) return;
    const sig = clamp(frac, 0, 1).toFixed(3);
    if (el.__sig === sig) return;
    el.__sig = sig;
    el.style.transform = 'scaleX(' + sig + ')';
  }

  function addPoints(n) {
    if (!S.progress) return;
    S.progress.points += n;
    S.earned += n;
    refreshHud();
    checkAchievements();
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
    // cap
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

  // `app` lets the wardrobe's second PlayCanvas application build its stage
  // meshes; everything in the world passes S.app explicitly so an entity
  // never lands in the wrong application.
  function buildMeshEntity(name, geo, material, opts, app) {
    opts = opts || {};
    const target = app || S.app;
    const mesh = new pc.Mesh(target.graphicsDevice);
    mesh.setPositions(new Float32Array(geo.pos));
    mesh.setNormals(pc.calculateNormals(new Float32Array(geo.pos), geo.idx));
    if (geo.uv) mesh.setUvs(0, new Float32Array(geo.uv));
    mesh.setIndices(geo.idx.length > 65535 ? new Uint32Array(geo.idx) : new Uint16Array(geo.idx));
    mesh.update();
    const e = new pc.Entity(name, target);
    e.addComponent('render', {
      meshInstances: [new pc.MeshInstance(mesh, material, e)],
      castShadows: !!opts.castShadows,
      receiveShadows: !!opts.receiveShadows
    });
    return e;
  }


  // ------------------------------------------------------------------ small helpers
  const STAT_NAMES = {
    maxHealth: 'stat.health', maxMana: 'stat.mana', moveSpeed: 'stat.speed', jump: 'stat.jump', regen: 'stat.regen',
    manaRegen: 'stat.manaRegen', armour: 'stat.armour', power: 'stat.power', costDiscount: 'stat.costDiscount', spellSlots: 'stat.slots'
  };

  function bonusLine(bonuses) {
    return Object.keys(bonuses || {}).filter((k) => k !== 'element' && k !== 'elementChoice').map((k) => {
      const v = bonuses[k];
      const label = STAT_NAMES[k] ? t(STAT_NAMES[k]) : k;
      if (k === 'power' || k === 'costDiscount' || k === 'armour') {
        return (v > 0 ? '+' : '') + Math.round(v * 100) + '% ' + label;
      }
      const n = Math.round(v * 100) / 100;
      return (n > 0 ? '+' : '') + n + ' ' + label;
    }).join(' · ');
  }

  function setText(id, text) {
    const el = $(id);
    if (!el || el.__text === text) return;
    el.__text = text;
    el.textContent = text;
  }
  function setHtml(el, html) {
    if (!el || el.__html === html) return;
    el.__html = html;
    el.innerHTML = html;
  }

  // Base spells in the rules table carry no id of their own; the runtime labels
  // each with its table key so translations and the hotbar can find it.
  const SPELL_REF = {};
  function spellRef(id) {
    if (!id) return null;
    const s = VaelwynMagic.SPELLS[id];
    if (!s) return null;
    if (s.id) return s;
    return SPELL_REF[id] || (SPELL_REF[id] = Object.assign({ id }, s));
  }

  // ------------------------------------------------------------------ progression glue
  function recomputeMods() {
    const P = VaelwynProgression;
    if (!S.progress) {
      S.mods = P.modifiers(P.createState(0));
      S.grown = P.classById.wanderer;
      S.calling = null;
      return S.mods;
    }
    if (!S.progress.allocated || typeof S.progress.allocated !== 'object') S.progress.allocated = {};
    S.mods = P.modifiers(S.progress);
    S.grown = P.classOf(S.progress);
    S.calling = S.progress.cls ? P.callingOf(S.progress) : null;
    return S.mods;
  }

  // Path points earned so far: unspent points plus what the learned nodes cost.
  function estimateEarned(state) {
    const P = VaelwynProgression;
    if (!state) return 0;
    let n = Number(state.points) || 0;
    const alloc = state.allocated || {};
    for (const id of Object.keys(alloc)) if (alloc[id] && P.NODES[id]) n += P.NODES[id].cost || 1;
    return n;
  }

  // Class is NOT chosen here: a new traveller starts unbound and takes up a
  // calling during play from the Paths panel.
  function ensureCharacter(opts) {
    const P = VaelwynProgression;
    opts = opts || {};
    if (!S.progress) {
      S.progress = P.createState(P.startingPoints(opts), { race: opts.race, name: opts.name || '' });
      S.earned = P.startingPoints(opts);
    } else {
      if (!S.progress.race) S.progress.race = opts.race;
      if (S.progress.cls === undefined) S.progress.cls = null;
      S.progress.allocated = S.progress.allocated || {};
      if (S.progress.points === undefined) S.progress.points = 0;
      if (opts.name) S.progress.name = opts.name;
    }
    S.look.race = S.progress.race;
    recomputeMods();
    S.caster.health = S.mods.maxHealth;
    S.caster.mana = S.mods.maxMana;
    S.slots = [];
    S.active = 1;
    return S.progress;
  }

  // Mid-game calling: called from the Paths panel (or the public hooks in tests).
  function takeCalling(id) {
    const P = VaelwynProgression;
    if (!S.progress) return { ok: false, reason: 'No traveller.' };
    const r = P.takeCalling(S.progress, id);
    if (!r.ok) { SFX.play('magic_fail', { vol: 0.45 }); return r; }
    recomputeMods();
    if (r.roots && r.roots.length) {
      toast(t('toast.calling', { name: tr.cls(r.cls) }), 3600);
      const node = P.NODES[r.roots[0]];
      if (node) toast(t('toast.callingRoot', { node: tr.node(node) }), 3600);
    } else {
      toast(t('toast.stayUnbound'), 3200);
    }
    SFX.play('calling', { vol: 0.85 });
    S.caster.health = Math.min(S.caster.health, S.mods.maxHealth);
    S.caster.mana = Math.min(S.caster.mana, S.mods.maxMana);
    checkAchievements();
    persist();
    if (S.started) {
      rebuildHotbar();
      if (S.panel === 'tree' || !S.panel) buildTree();
    }
    refreshHud(true);
    return r;
  }

  // ------------------------------------------------------------------ world
  const streamRadiusFor = (r) => Math.ceil(r);
  function fogDensityFor(r) { return 0.0031 - r * 0.0005; }

  function applyRenderQuality() {
    if (!S.render) return;
    S.render.radius = streamRadiusFor(settings.render);
    const sun = S.render.sun;
    if (sun && sun.light) {
      try {
        const l = sun.light;
        l.castShadows = settings.shadows > 0;
        // Shadow passes are most of the draw calls in a town. High keeps two
        // cascades out to 100 m; medium uses one 2048 cascade close around the
        // traveller (sharper there, and about a third fewer draws in Hollowmere).
        const high = settings.shadows >= 2 && settings.quality >= 2;
        l.shadowResolution = settings.shadows >= 2 ? 2048 : 1024;
        l.shadowDistance = settings.shadows >= 2 ? (high ? 100 : 70) : 55;
        l.numCascades = high ? 2 : 1;
      } catch (e) { /* shadow settings are best-effort */ }
    }
  }

  async function buildRegion() {
    if (S.render) {
      if (S.render.root) S.render.root.destroy();
      S.render = null;
    }
    cfg.radius = streamRadiusFor(settings.render);
    S.world = VaelwynWorld.generate(Object.assign({}, cfg, { overrides: S.overrides, radius: cfg.radius, auto: false }));
    S.foliageApplied = settings.foliage;
    S.render = await VaelwynRender.create(pc, S.app, S.world, {
      templates, cobbleTexture, camera: S.camera, radius: cfg.radius, physics: VaelwynPhysics,
      loadInteriorAssets,
      tuftCount: Math.round(30000 + 130000 * settings.foliage / 100),
      fogDensity: fogDensityFor(settings.render)
    });
    S.app.root.addChild(S.render.root);
    applyRenderQuality();
    S.enemyChunks.clear();
    S.lifeChunks.clear();
    rebuildEnemies();
    rebuildLife();
    syncLife();
  }

  // After the stream moved: refresh colliders, enemies and friendly life for
  // the new chunk set.
  function syncStream() {
    if (!S.world || !S.player) return;
    refreshColliders();
    syncEnemies();
    syncLife();
    S.mapDirty = true;
  }

  function refreshColliders() {
    if (!S.world || !S.player) return;
    const cols = VaelwynPhysics.collidersFor(S.world);
    // the bridge deck: a flat box the player can walk across above the river channel
    const b = S.world.bridge;
    cols.push({
      type: 'box', id: 'bridge-deck', x: b.x, z: b.z, yaw: 0,
      halfW: b.length / 2, halfD: b.width / 2, base: b.y - 0.9, top: b.y - 0.16
    });
    for (const o of S.world.objects) {
      if (S.openDoors.has(o.id)) continue;
      const d = VaelwynPhysics.doorInfo(o); if (!d) continue;
      cols.push({ type: 'box', id: o.id + ':door', x: d.sill.x, z: d.sill.z,
        yaw: -(o.rotation || 0) * Math.PI / 180, halfW: d.halfWidth, halfD: 0.18,
        base: d.floorY, top: d.floorY + 2.4 });
    }
    S.player.colliders = cols;
    buildColliderGrid(cols);
  }

  function streamNow() {
    if (!S.render || !S.player || !S.world) return;
    S.render.update(0, S.player.position);
    syncStream();
  }

  function closeAllPanelsDom() {
    for (const id of ['weave', 'tree', 'help', 'map', 'grimoire', 'binds', 'inventory', 'interaction']) { const el = $(id); if (el) el.classList.remove('open'); }
    S.panel = null;
    const ret = $('reticle'); if (ret) ret.style.display = 'none';
    const eb = $('editbar'); if (eb) eb.classList.remove('on');
    const ch = $('crosshair'); if (ch) ch.classList.remove('on');
  }

  async function startGame(app) {
    recomputeMods();
    S.caster.health = S.mods.maxHealth;
    S.caster.mana = S.mods.maxMana;
    S.caster.cooldown = 0;
    S.discovered = S.discovered || new Set();
    S.lastPlace = '';
    S.lastRegion = '';
    S.inDemon = false;
    S.labels.place = ''; S.labels.where = ''; S.labels.hint = '';
    S.woven = null; S.wovenList = [];
    if (S.restore && S.restore.spell && Array.isArray(S.restore.spell.recipes)) {
      for (const pair of S.restore.spell.recipes.slice(0, 40)) {
        if (!Array.isArray(pair)) continue;
        const r = VaelwynMagic.combine(pair[0], pair[1]);
        if (r.ok) S.wovenList.push(r.spell);
      }
    }
    if (S.restore && S.restore.spell && Array.isArray(S.restore.spell.wovenFrom)) {
      const w = VaelwynMagic.combine(S.restore.spell.wovenFrom[0], S.restore.spell.wovenFrom[1]);
      if (w.ok) S.woven = w.spell;
    }
    S.slots = [];
    S.active = 1;
    S.optionsInGame = false;
    S.optionsPage = 'main';
    S.optionsReturn = 'title';
    S.wardrobeReturn = 'title';
    S.mode = settings.view === 'third' ? 'tps' : 'fps';
    S.keys.clear();
    S.casting = null; S.guard = null; S.step = null; S.plants = []; S.icePiles = [];
    clearItemUse();
    S.castT = 0; S.castAnim = null; S.pendingSpell = null; S.ward = null; S.mageLight = null; S.wasSwimming = false;
    S.flight = null; S.haste = null; S.veil = null; S.learned = [];
    S.combatTimer = 0; S.playT = 0; S._slowAcc = 0; S.autoLow = false;
    S.mapT = 0; S.labelT = 0; S.hudT = 0; S.perfT = 0; S.achT = 0;
    S.editing = null;
    for (const fx of S.effects) if (fx.entity && fx.entity.destroy) fx.entity.destroy();
    for (const d of S.decals) if (d.entity) d.entity.destroy();
    S.effects = [];
    S.decals = [];
    if (SFXV) SFXV.clear();
    if (VFX) VFX.clear();
    S.shake = 0; S.shakeT = 0; S.swing = null; S.attackCd = 0; S.attackT = 0; S.attackKick = 0; S.hitStop = 0; S.meleeCharge = 0;
    closeAllPanelsDom();

    await buildRegion();
    S.player = new VaelwynPhysics.Controller(S.world);
    S.player.speed = S.mods.moveSpeed;
    S.player.jumpSpeed = S.mods.jump;
    S.player.position.x = S.world.spawn.x;
    S.player.position.z = S.world.spawn.z;
    S.player.position.y = S.world.height(S.player.position.x, S.player.position.z) + 0.02;
    S.yaw = 0; S.pitch = -4; S.bodyYaw = null;
    const rp = S.restore && S.restore.player;
    if (rp) {
      if (Number.isFinite(rp.x) && Number.isFinite(rp.z)) {
        let rx = wrapX(rp.x), rz = wrapZ(rp.z);
        // Old world-generation saves may now point into ocean after the coastline rewrite.
        const geo = S.world.geo;
        if (rp.worldGeneration !== 2 && geo && geo.nearestLand &&
            geo.distance(0, 0, rx, rz) > geo.HOME_CLEAR && !geo.continentAt(rx, rz).land) {
          const dry = geo.nearestLand(rx, rz, 0.06);
          if (dry && S.world.height(dry.x, dry.z) > S.world.waterLevel + 0.1) {
            rx = dry.x; rz = dry.z;
          } else {
            rx = S.world.spawn.x; rz = S.world.spawn.z;
          }
          toast('The world map has changed; you have been moved to safe dry land.', 5000);
        }
        S.player.position.x = rx;
        S.player.position.z = rz;
        S.player.position.y = S.world.height(rx, rz) + 0.02;
      }
      if (Number.isFinite(rp.yaw)) S.yaw = rp.yaw;
      if (Number.isFinite(rp.pitch)) S.pitch = clamp(rp.pitch, -85, 85);
      if (rp.mode === 'tps' || rp.mode === 'fps') {
        S.mode = rp.mode;
        settings.view = rp.mode === 'tps' ? 'third' : 'first';
        saveSettings();
      }
    }
    const rv = S.restore && S.restore.vitals;
    if (rv) {
      if (Number.isFinite(rv.hp)) S.caster.health = clamp(rv.hp, 1, S.mods.maxHealth);
      if (Number.isFinite(rv.mana)) S.caster.mana = clamp(rv.mana, 0, S.mods.maxMana);
    }
    const ui = S.restore && S.restore.ui;
    S.learned = ui && Array.isArray(ui.learned) ? [...new Set(ui.learned.filter(id => Object.hasOwn(VaelwynMagic.LEARNABLE, id)))] : [];
    const ids = availableSpellIds().concat(S.wovenList.map(s => s.id), S.woven ? [S.woven.id] : []);
    S.binds = VaelwynGrimoire.cleanBinds(ui && ui.binds || VaelwynGrimoire.defaults(ids), ids);
    for (const d of S.dropped) if (d.entity) d.entity.destroy();
    S.dropped = [];
    if (ui && Array.isArray(ui.dropped)) for (const d of ui.dropped.slice(0,100)) {
      if (d && Number.isFinite(d.x) && Number.isFinite(d.z) && (d.id === 'food' || VaelwynProgression.WEAPON_FIT[d.id]))
        spawnDropped(d.id, d.x, d.z);
    }
    S.openDoors = new Set(ui && Array.isArray(ui.openDoors) ? ui.openDoors : []);
    S.npcDoors.clear();
    S.sealedDoors = new Set(ui && Array.isArray(ui.sealedDoors) ? ui.sealedDoors : []);
    for (const id of S.sealedDoors) S.openDoors.delete(id);
    if (S.render) for (const id of S.openDoors) S.render.setDoor(id, true);
    S.bookStyle = ui ? ui.style || 0 : 0; S.bookColour = ui ? ui.colour || 0 : 0;
    S.items = ui && Array.isArray(ui.items) ? ui.items.slice(0, 10) : ['food', 'food', 'food'];
    S.itemSlot = 0;
    orderItemBar();
    S.itemSlot = 0;
    if (S.look.weapon && !S.items.includes(S.look.weapon) && S.items.length < 10) S.items.push(S.look.weapon);
    if (S.look.weapon) S.itemSlot = Math.max(0, S.items.indexOf(S.look.weapon));
    const ra = S.restore && S.restore.spell && S.restore.spell.active;
    if (Number.isInteger(ra) && ra >= 0) S.active = ra;
    S.restore = null;
    S.stepIdx = 0; S.groundedLast = true;
    refreshColliders();
    syncEnemies();
    syncLife();
    setupPlayerBody();
    rebuildHotbar();
    buildTree();
    refreshHud(true);
    renderBadge();
    drawMinimap();
    S.ready = true;
    S.hudDirty = true;
    window.vaelwynReady = true;

    // public hooks for tools and debugging
    Object.assign(window.vaelwyn || (window.vaelwyn = {}), {
      state: S, world: () => S.world, render: () => S.render,
      // Test-bench only. Exercise the same mesh switches used by the wardrobe.
      testClothes: (look) => {
        if (new URLSearchParams(location.search).get('test') !== '1' || !S.model) return null;
        const fps = S.model.__fpsHide;
        S.model.__fpsHide = false;
        applyClothes(S.model, look);
        const shown = [];
        (function walk(n) {
          if (n.render && n.__owned && n.enabled && n.__show) shown.push(n.name);
          for (const c of n.children) walk(c);
        })(S.model);
        applyClothes(S.model, S.look);
        S.model.__fpsHide = fps;
        applyOwnerVisibility(S.model);
        return shown;
      },
      overrides: () => S.overrides,
      continentDestinations: () => S.world && S.world.geo.continentDestinations(),
      setTestFlight: (on) => {
        if (new URLSearchParams(location.search).get('test') !== '1' || !S.ready || !S.player) return false;
        S.testFlight = !!on;
        if (S.testFlight) {
          if (S.mount) clearMount(true);
          if (S.flight) endFlight(false);
          S.player.grounded = false;
        }
        S.hudDirty = true;
        return S.testFlight;
      },
      exportOverrides: () => JSON.stringify({ seed: cfg.seed, overrides: S.overrides }, null, 2),
      teleport: (x, z) => {
        const wx = wrapX(x), wz = wrapZ(z);
        S.player.position.x = wx; S.player.position.z = wz;
        S.player.position.y = S.world.height(wx, wz) + 0.1;
        S.player.velocity.x = 0; S.player.velocity.y = 0; S.player.velocity.z = 0;
        streamNow();
        S.mapDirty = true;
      },
      streamTo: (x, z) => {
        const wx = wrapX(x), wz = wrapZ(z);
        S.player.position.x = wx; S.player.position.z = wz;
        S.player.position.y = S.world.height(wx, wz) + 0.1;
        S.player.velocity.x = 0; S.player.velocity.y = 0; S.player.velocity.z = 0;
        streamNow();
        S.mapDirty = true;
        return {
          x: wx, z: wz,
          objects: S.world.objects.length, active: S.world.active.size, chunks: S.render.stats.chunks,
          farActive: S.world.farActive.size, farChunks: S.render.stats.farChunks,
          region: S.world.regionAt(wx, wz)
        };
      },
      chunks: () => ({
        active: S.world.active.size,
        rendered: S.render.stats.chunks,
        farActive: S.world.farActive.size,
        farRendered: S.render.stats.farChunks,
        objects: S.world.objects.length,
        waypoints: (S.waypoints || []).slice(),
        markers: S.world.markers.map((m) => ({ label: m.label, kind: m.kind, x: m.x, z: m.z, waypoint: !!m.waypoint })),
        stats: Object.assign({}, S.render.stats)
      }),
      region: (x, z) => S.world.regionAt(x, z),
      testEntities: () => testEntityCatalogue().slice(),
      summonTestEntity: summonTestEntity,
      clearTestEntities: clearTestEntitySummons,
      vfx: () => ({
        particles: VFX ? VFX.stats() : null,
        emitters: SFXV ? SFXV.count() : 0,
        effects: S.effects.length,
        decals: S.decals.length
      }),
      cast: (id) => castById(id),
      castInfo: () => castInfo(),
      useItem,
      attack: () => attackWeapon(),
      editTarget: () => tryEdit(),
      acquireWeapon: (id, equip) => acquireWeapon(id, equip),
      unequipWeapon: () => unequipWeapon(),
      combat: () => ({
        swinging: !!S.swing, attackCd: S.attackCd, hitStop: S.hitStop, shake: S.shake,
        weapon: (S.look.weapon || ''), ownedWeapons: (S.look.ownedWeapons || []).slice(),
        category: currentCombat().cat, viewmodel: !!(S.vm && S.vm.root),
        vmVisible: !!(S.vm && S.vm.root && S.vm.root.enabled), meleeCharge: S.meleeCharge
      }),
      // weave two grimoire spells into an authored recipe or a generic fusion
      castWoven: (a, b) => {
        const r = VaelwynMagic.combine(a, b);
        return r.ok ? castSpell(r.spell) : false;
      },
      // cast a spell-shaped object directly (used by visual probes and tests)
      castSpell: (sp) => (sp && typeof sp === 'object' ? castSpell(Object.assign({ id: sp.id || 'probe' }, sp)) : false),
      getEnemies: () => S.enemies.map((e) => {
        const p = e.root.getPosition();
        return { id: e.id, type: e.type, hp: Math.round(e.hp), maxHp: Math.round(e.maxHp), x: p.x, y: p.y, z: p.z, chunk: e.chunk, elite: !!e.elite, demon: !!e.demon, ready: !!e.ready, state: e.state || '' };
      }),
      getLife: () => ({
        npcs: S.npcs.map((n) => ({ role: n.role, model: n.model, x: n.x, y: n.y, z: n.z, state: n.state, ready: !!n.ready, chunk: n.chunk, activity: n.activity, indoor: n.homeDoor ? n.homeDoor.ph : null, home: n.homeDoor ? n.homeDoor.building : null })),
        animals: S.animals.map((a) => ({ species: a.species, model: a.model, role: a.role, x: a.x, y: a.y, z: a.z, state: a.state, ready: !!a.ready, wild: !!a.wild, chunk: a.chunk })),
        enemies: S.enemies.length,
        shots: S.enemyShots.length
      }),
      // encounters (second list §5): live travellers, pack horses, groups and foes
      encounters: () => {
        const travellers = [], groups = {};
        for (const n of S.npcs) {
          if (!n.travel) continue;
          const tr = n.travel, leadName = tr.leader ? tr.leader.root.name : n.root.name;
          travellers.push({
            id: n.root.name, role: n.role, model: n.model, kind: tr.kind, x: n.x, z: n.z, yaw: n.yaw,
            leader: leadName, follower: !!tr.leader, speed: tr.speed || 0,
            leg: tr.route ? tr.leg : null, dir: tr.route ? tr.dir : 0, dwell: tr.route ? +tr.dwell.toFixed(2) : null,
            routeLen: tr.route ? tr.route.length : 0, chunk: n.chunk, state: n.state, ready: !!n.ready,
            ends: tr.route && tr.route.length > 1 ? [
              { x: tr.route[0].x, z: tr.route[0].z, pause: tr.route[0].pause },
              { x: tr.route[tr.route.length - 1].x, z: tr.route[tr.route.length - 1].z, pause: tr.route[tr.route.length - 1].pause }
            ] : null
          });
          if (!groups[leadName]) groups[leadName] = { kind: tr.kind, leader: leadName, members: 0, horses: 0, x: 0, z: 0 };
          groups[leadName].members++;
          if (!tr.leader) { groups[leadName].x = n.x; groups[leadName].z = n.z; }
        }
        const packHorses = [];
        for (const a of S.animals) {
          if (!a.followRec) continue;
          packHorses.push({ x: a.x, z: a.z, leader: a.followRec.root.name, ready: !!a.ready });
          if (groups[a.followRec.root.name]) groups[a.followRec.root.name].horses++;
        }
        const foes = S.enemies.map((e) => {
          const p = e.root.getPosition();
          return {
            id: e.id, type: e.type, disposition: e.disposition || 'hostile', x: p.x, y: p.y, z: p.z, yaw: e.yaw,
            aggro: +(e.aggro || 0).toFixed(2), state: e.state || '', chunk: e.chunk, hp: Math.round(e.hp),
            pack: e.pack ? { alert: +(e.pack.alertT || 0).toFixed(2), x: e.pack.x, z: e.pack.z, tx: e.pack.tx, tz: e.pack.tz, hx: e.pack.hx, hz: e.pack.hz } : null
          };
        });
        return { travellers, groups: Object.keys(groups).map((k) => groups[k]), packHorses, foes };
      },
      // line of sight / collider queries used by the awareness checks (read-only)
      encounterLOS: (x0, z0, x1, z1) => enemyLOS(wrapX(x0), wrapZ(z0), wrapX(x1), wrapZ(z1)),
      encounterBlocked: (x, z, y, r) => { const wx = wrapX(x), wz = wrapZ(z); return npcBlocked(wx, wz, y === undefined ? S.world.height(wx, wz) : y, r === undefined ? 0.05 : r); },
      // deterministic encounter plan for a chunk (what the streaming will spawn there)
      encounterPlan: (cx, cz) => {
        const w = S.world;
        if (!w || !VaelwynEncounters) return null;
        if (!denseEncounterFixture && VaelwynWildSpawns.slotFor(w.seed, cx, cz)?.kind !== 'encounter') return { groups: [] };
        const ch = w.chunkData(cx, cz);
        return roamingEncounterPlan(w.seed, cx, cz, encounterCtx(cx, cz, ch));
      },
      givePoints: (n) => { addPoints(n); persist(); if (S.panel === 'tree') buildTree(); },
      // world map, charts and fast travel (used by the map panel and by probes)
      exploration: () => S.exp,
      openMap: () => { if (S.panel !== 'map') togglePanel('map'); return S.panel === 'map'; },
      closePanel: () => closePanel(),
      // custom markers and the navigation destination (map panel + probes)
      markers: () => ({ list: (S.customMarkers || []).map((m) => Object.assign({}, m)), target: S.navTarget ? Object.assign({}, S.navTarget) : null }),
      addMarkerAt: (x, z) => addCustomMarker(x, z),
      renameMarker: (id, name) => renameCustomMarker(id, name),
      removeMarker: (id) => removeCustomMarker(id),
      selectTarget: (tgt) => selectNavTarget(tgt),
      buyChart: (kind, cont) => buyMapChart(kind, cont),
      fastTravel: (wpId) => fastTravelTo(wpId),
      mapInfo: () => {
        const A = finishSiteScan();
        return {
          markers: A.markers.length, sites: A.markers.filter((m) => m.waypoint).length,
          coins: S.exp ? S.exp.coins : 0, charts: S.exp ? Array.from(S.exp.charts) : [],
          atlas: !!(S.exp && S.exp.atlas), explored: S.exp ? S.exp.explored.size : 0,
          waypoints: (S.waypoints || []).slice(),
          continents: S.world.continents.map((c) => ({ index: c.index, name: c.name, demon: !!c.demon, u: c.u, v: c.v })),
          siteList: A.markers.map((m) => ({
            id: m.id, name: m.label || m.name, kind: m.kind, x: m.x, z: m.z, continent: m.continent,
            waypoint: !!m.waypoint, wpId: m.wpId || null
          }))
        };
      },
      takeCalling, exitToTitle, dressPlayer: () => dressPlayer(), enterGame
    });

    toast(t('toast.arrive', { region: S.world.regionAt(S.player.position.x, S.player.position.z).name }), 4600);
    SFX.play('discover', { vol: 0.45, rate: 0.9 });
    unlockAch('first_steps');
    persist();
  }

  function exitToTitle() {
    clearItemUse();
    if (S.editing) cancelEdit();
    closeAllPanelsDom();
    document.exitPointerLock && document.exitPointerLock();
    S.ready = false;
    S.testFlight = false;
    S.started = false;
    S.keys.clear();
    S.locked = false;
    if (S.body) S.body.enabled = false;
    if (SFXV) SFXV.clear();
    if (VFX) VFX.clear();
    if (window.vaelwyn) window.vaelwynReady = false;
    if (S.progress && S.progress.race) S.hasSave = true;
    SFX.stopAmbience();
    SFX.stop('amb_wind');
    showScreen('title');
    persist();
  }

  // ------------------------------------------------------------------ player body
  const gameChars = {};
  const gameWeapons = {};
  let playerSeq = 0;

  function loadGameAsset(url, cache) {
    if (!cache[url]) {
      cache[url] = new Promise((ok, bad) => {
        S.app.assets.loadFromUrl(url, 'container', (e, a) => {
          if (e) { delete cache[url]; bad(e); } else ok(a);
        });
      });
    }
    return cache[url];
  }

  // The traveller is the real character GLB (outfit rig, eyes, brows, trimmed
  // body, every hairstyle node) with the chosen hair and weapon switched on.
  function setupPlayerBody() {
    if (!S.body) {
      const body = new pc.Entity('Traveller', S.app);
      body.enabled = false;
      S.app.root.addChild(body);
      S.body = body;
    }
    S.bodyPose = null;
    return dressPlayer();
  }

  async function dressPlayer() {
    const body = S.body;
    if (!body) return;
    const look = S.look;
    const key = look.gender === 'female' ? 'female' : 'male';
    const seq = ++playerSeq;
    let asset;
    try {
      asset = await loadGameAsset('assets/chars/' + key + '.glb', gameChars);
    } catch (e) {
      console.warn('traveller model failed to load', e);
      return;
    }
    if (seq !== playerSeq || !S.body) return;
    if (S.model) { S.model.destroy(); S.model = null; }
    const model = asset.resource.instantiateRenderEntity();
    model.name = 'traveller-' + key;
    prepareCharEntity(model);
    attachCharMaterials(model, asset);
    body.addChild(model);
    S.model = model;
    applyClothes(model, look);
    applySkinAndEyes(model, look);
    applyHairAndTint(model, look, S.app);
    applyRaceLook(model, look.race, look.height);
    let weaponAsset = null;
    if (look.weapon) {
      try { weaponAsset = await loadGameAsset('assets/weapons/' + look.weapon + '.glb', gameWeapons); } catch (e) { weaponAsset = null; }
      if (seq !== playerSeq) return;
      if (weaponAsset) {
        const w = weaponAsset.resource.instantiateRenderEntity();
        w.name = 'held-weapon';
        mountWeapon(model, w, look.weapon, weaponAsset);
      }
    }
    if (seq !== playerSeq) return;
    model.__fpsHide = S.mode === 'fps';
    applyOwnerVisibility(model);
    buildViewModel(key, asset, weaponAsset);
    if (S.player) {
      S.body.setPosition(S.player.position.x, S.player.position.y, S.player.position.z);
      S.body.setEulerAngles(0, S.yaw + 180, 0);
      updateBodyPose(0);
      refreshEyeHeight();
    }
  }

  // First-person viewmodel: the traveller's own arms (real rig, same animation
  // bank) placed in front of the camera with the held weapon in the right hand.
  // Only the arm meshes stay enabled; the rest of the body sits behind the
  // near plane. One-shots (swing, cast, punch) play on the same triggers as the
  // third-person body so both views match the attack.
  function buildViewModel(key, asset, weaponAsset) {
    if (S.vm && S.vm.root) { try { S.vm.root.destroy(); } catch (e) { /* ignore */ } S.vm = null; }
    if (!S.camera) return;
    const root = new pc.Entity('viewmodel', S.app);
    root.enabled = false;
    const baseX = 0.02, baseY = -1.47, baseZ = 0.05;
    root.setLocalPosition(baseX, baseY, baseZ);
    root.setLocalEulerAngles(0, 180, 0);
    // The torch idle raises the character's left hand. Mirror the viewmodel so
    // that hand falls on the right of the screen, and hang the weapon on it.
    root.setLocalScale(-1, 1, 1);
    S.camera.addChild(root);
    const model = asset.resource.instantiateRenderEntity();
    model.name = 'vm-' + key;
    attachCharMaterials(model, asset);
    const vmParts = VaelwynProgression.rigParts(S.look);
    (function walk(n) {
      if (n.render) {
        const nm = n.name || '';
        const isPeasantArm = /_Peasant_Arms$/.test(nm);
        const isRangerArm = /_Ranger_Arms$/.test(nm);
        const isBracer = /_Arms_Bracer$/.test(nm);
        const skin = nm === 'skin_body';
        n.enabled = skin
          || (isPeasantArm && !!vmParts.peasantArms)
          || (isRangerArm && !!vmParts.rangerArms)
          || (isBracer && !!vmParts.bracer);
        n.render.castShadows = false;
        n.render.receiveShadows = false;
        n.render.meshInstances.forEach((mi) => { if (mi.material) mi.material.__noShadow = true; });
      }
      for (const c of n.children) walk(c);
    })(model);
    root.addChild(model);
    if (weaponAsset && S.look.weapon) {
      const w = weaponAsset.resource.instantiateRenderEntity();
      w.name = 'vm-weapon';
      model.__weaponHand = 'hand_l';
      mountWeapon(model, w, S.look.weapon, weaponAsset);
    }
    const vw = model.__weapon || null;
    S.vm = {
      root, model, weapon: vw,
      weaponBasePos: vw ? vw.getLocalPosition().clone() : null,
      weaponBaseScale: vw ? vw.getLocalScale().clone() : new pc.Vec3(1, 1, 1),
      baseX, baseY, baseZ, swayX: 0, swayY: 0, lastYaw: S.yaw, lastPitch: S.pitch
    };
  }

  function updateViewModel(dt) {
    const vm = S.vm;
    if (!vm || !vm.root) return;
    // The real traveller body supplies FPS arms unless the viewmodel is requested.
    const show = S.mode === 'fps' && S.vmArmView === true && S.screen === '__game' && !S.editing && !S.optionsInGame && S.ready;
    if (vm.root.enabled !== show) vm.root.enabled = show;
    if (!show || !vm.model || !ANIM.bank) return;
    const st = animState(vm.model);
    const p = S.player;
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    // Idle_Torch_Loop holds the left arm raised in front; the viewmodel is
    // mirrored and the weapon rides that hand, so the FPS stance shows the
    // arm and weapon even when standing still.
    let base = vm.clipOverride || (ANIM.bank.clips.Idle_Torch_Loop ? 'Idle_Torch_Loop' : 'Idle_Loop'), rate = 1;
    if (speed >= 0.3) {
      const loco = locomotionClip(speed, S.locoSprint);
      base = loco.clip; rate = loco.rate;
    }
    animSetBase(st, base, rate);
    if (S.attackKick !== st.wasAttackKick) {
      st.wasAttackKick = S.attackKick;
      if (S.attackClip) animOneShot(st, S.attackClip, S.attackDur || 0.42, S.attackRate || 1.25);
    }
    if (S.castT > st.wasCast + 0.02) {
      const wid = S.look.weapon || '';
      const ch = S.castAnim;
      if (wid && MELEE_CATS[weaponCategory(wid)]) animOneShot(st, 'Sword_Attack', 0.72, 1.45);
      else if (!ch || ch.style !== 'bare') animOneShot(st, ch ? ch.clip : 'Spell_Simple_Shoot', ch ? ch.dur : 0.42, 1.25);
    }
    st.wasCast = S.castT;
    st.t += dt * st.rate;
    st.prevT += dt * st.rate;
    animStep(st, dt);
    applyHandGrip(vm.model, S.look.weapon || '', { fps: true, punching: S.attackT > 0 && !(S.look.weapon || '') });
    applySpellGesture(vm.model, dt, true);
    // per-category pose tweak: root offset + rotation and a wrist bend so the
    // held weapon reads in frame for every category (VM_TWEAK is keyed by
    // weapon category; `vm.tweak` lets probes override it)
    const wid = S.look.weapon || '';
    const cat = wid ? weaponCategory(wid) : 'fists';
    const tw = vm.tweak || VM_TWEAK[cat] || VM_TWEAK.default || null;
    if (tw) {
      const mir = tw.mirror === false ? 1 : -1;
      const rs = vm.root.getLocalScale();
      if (Math.sign(rs.x) !== mir) vm.root.setLocalScale(mir, 1, 1);
      if (vm.weapon && vm.weaponBasePos) {
        const off = tw.off || [0, 0, 0], sc = (tw.scale || 1);
        const bp = vm.weaponBasePos;
        const bs = vm.weaponBaseScale;
        vm.weapon.setLocalPosition(bp.x + off[0], bp.y + off[1], bp.z + off[2]);
        const sx = (bs.x || 1) * sc, sy = (bs.y || 1) * sc, sz = (bs.z || 1) * sc;
        if (Math.abs(vm.weapon.getLocalScale().y - sy) > 1e-4) vm.weapon.setLocalScale(sx, sy, sz);
      }
    }
    if (tw && tw.hand) {
      const hand = vm.hand || (vm.hand = vm.model.findByName(vm.model.__weaponHand || 'hand_r'));
      if (hand) {
        if (vm._twHand !== tw.hand) {
          vm._twHand = tw.hand;
          vm._twQ = new pc.Quat().setFromEulerAngles(tw.hand[0], tw.hand[1], tw.hand[2]);
        }
        const q = hand.getLocalRotation().clone();
        q.mul(vm._twQ);
        hand.setLocalRotation(q);
      }
    }
    if (tw && tw.rot) vm.root.setLocalEulerAngles(tw.rot[0], tw.rot[1], tw.rot[2]);
    const twp = (tw && tw.pos) || [0, 0, 0];
    // weapon sway lags the look direction slightly and settles at rest
    const dyaw = S.yaw - vm.lastYaw, dpitch = S.pitch - vm.lastPitch;
    vm.lastYaw = S.yaw; vm.lastPitch = S.pitch;
    const k = Math.min(1, dt * 10);
    vm.swayX += (clamp(dyaw * 0.012, -0.08, 0.08) - vm.swayX) * k;
    vm.swayY += (clamp(-dpitch * 0.012, -0.08, 0.08) - vm.swayY) * k;
    const bob = Math.sin(p.stepPhase) * Math.min(0.018, speed * 0.0035);
    vm.root.setLocalPosition(vm.baseX + twp[0] + vm.swayX, vm.baseY + twp[1] + vm.swayY + bob, vm.baseZ + twp[2]);
    // swing dip: the arms pull back slightly mid-strike so the blade reads in motion
    const swingK = S.attackT > 0 ? Math.sin(Math.min(1, 1 - S.attackT / (S.attackDur || 0.42)) * Math.PI) : 0;
    vm.root.translateLocal(0, 0, -swingK * 0.06);
  }

  // Procedural walk / cast pose (the GLBs ship in a T-pose without clips).
  function updateBodyPose(dt) {
    const model = S.model;
    if (!model) return;
    // open water: the traveller lies forward in the stroke, bobbing with the step phase
    if (S.player) {
      const sw = !!S.player.swimming;
      const hasSwimClip = !!(ANIM.bank && ANIM.bank.clips && ANIM.bank.clips.Swim_Fwd_Loop);
      const wantY = sw ? (hasSwimClip ? 0.36 : 0.72) + Math.sin((S.player.stepPhase || 0) * 0.5) * 0.04 : 0;
      model.setLocalPosition(0, wantY, sw && !hasSwimClip ? 0.12 : 0);
      const flightPose = VaelwynFlightPose.step(model.__flightPose, {
        active: !!(S.flight || S.testFlight) && !S.player.grounded && !sw && !S.mount,
        yaw: S.bodyYaw == null ? S.yaw : S.bodyYaw,
        vx: S.player.velocity.x, vz: S.player.velocity.z, vy: S.player.velocity.y
      }, dt);
      model.__flightPose = flightPose;
      model.setLocalEulerAngles(sw && !hasSwimClip ? 62 : flightPose.pitch, 0, sw ? 0 : flightPose.roll);
    }
    // real skeletal clips drive the rig once the bank has loaded; the
    // procedural pose below stays as the offline fallback
    if (ANIM.bank) {
      updatePlayerAnim(model, dt || 0);
      if (S.mode === 'fps') { spreadFirstPersonArms(model); poseEmptyHand(model); }
      return;
    }
    const p = S.player;
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    const amp = Math.min(1, speed / 4.2);
    const ph = p.stepPhase;
    const pose = S.bodyPose || (S.bodyPose = {});
    if (S.mount) {
      pose.spineX = 8; pose.spineY = 0; pose.headX = -2; pose.headY = 0;
      pose.urx = -12; pose.urz = 55; pose.frx = -24;
      pose.ulx = -12; pose.ulz = -55; pose.flx = -24;
      pose.thl = -68; pose.thr = -68; pose.cl = 76; pose.cr = 76;
      applyPose(model, pose);
      if (S.mode === 'fps') spreadFirstPersonArms(model);
      return;
    }
    const tms = S.playT;
    const cast = S.castT > 0 ? Math.min(1, S.castT / 0.26) : 0;
    const swing = Math.sin(ph) * amp;
    pose.spineX = 3 + Math.sin(tms * 1.3) * 0.8 + amp * 3;
    pose.spineY = Math.sin(tms * 0.6) * 2 * (1 - amp) + swing * 6;
    pose.headX = -2 - amp * 2;
    pose.headY = Math.sin(tms * 0.5) * 4 * (1 - amp);
    // right arm carries the weapon and rises to cast; left arm swings freely
    pose.urx = -10 - swing * 22 - cast * 56;
    pose.urz = 64 + amp * 4 + cast * 8;
    pose.frx = -24 - amp * 14 - cast * 20;
    pose.ulx = -6 + swing * 26 * amp;
    pose.ulz = -70 - amp * 3;
    pose.flx = -16 - amp * 16 - Math.max(0, swing) * 10;
    // legs stride opposite the arms, knees lift on the back swing
    const leg = Math.sin(ph) * 28 * amp;
    pose.thl = -leg; pose.thr = leg;
    pose.cl = (3 + Math.max(0, Math.sin(ph + 0.9)) * 30) * amp;
    pose.cr = (3 + Math.max(0, -Math.sin(ph + 0.9)) * 30) * amp;
    applyPose(model, pose);
    if (S.mode === 'fps') spreadFirstPersonArms(model);
  }

  // ------------------------------------------------------------------ rigged life
  // Friendly NPCs, farm/wild animals and enemies are rigged GLBs. Settlement
  // and wildlife plans come from src/life.js; models and their compact clip
  // banks (assets/npc/<name>.{glb,json}) load on demand per chunk so the first
  // load stays as light as before.
  const NPC_BANKS = {};
  function loadNpcBank(name) {
    if (!NPC_BANKS[name]) {
      NPC_BANKS[name] = fetch('assets/npc/' + name + '.json')
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .catch((e) => {
          console.warn('npc clip bank unavailable', name, e);
          return { name, root: '', rootRest: [0, 0, 0], joints: [], order: [], loops: {}, clips: {} };
        });
    }
    return NPC_BANKS[name];
  }
  function npcHasClip(bank, name) {
    return !!(bank && bank.clips && bank.clips[name]);
  }
  // pick the first clip that exists in a bank from a preference list
  function npcPickClip(bank, names, fallback) {
    if (!bank) return null;
    for (const n of names) if (npcHasClip(bank, n)) return n;
    if (fallback && npcHasClip(bank, fallback)) return fallback;
    return (bank.order && bank.order[0]) || null;
  }
  function npcClip(bank, name) {
    const clip = bank && bank.clips ? bank.clips[name] : null;
    if (!clip) return null;
    if (!clip._tracks) {
      const arr = new Array(bank.joints.length);
      for (const k in clip.rot) arr[Number(k)] = clip.rot[k];
      clip._tracks = arr;
      clip._hip = clip.root || [[], [0, 0, 0]];
    }
    clip._loop = !!bank.loops[name];
    return clip;
  }

  // Compact per-model bank playback (same maths as the traveller's animState,
  // but keyed by this model's own joint list and root bone name).
  function npcBankState(entity, bank) {
    if (entity.__nst) return entity.__nst;
    const bones = [];
    for (const nm of bank.joints) bones.push(entity.findByName(nm) || null);
    const rootNode = bank.root ? (entity.findByName(bank.root) || null) : null;
    const n = bones.length;
    const qa = new Float32Array(n * 4), qb = new Float32Array(n * 4);
    for (let j = 0; j < n; j++) { qa[j * 4 + 3] = 1; qb[j * 4 + 3] = 1; }
    const st = {
      bank, bones, n, rootNode, rootRest: bank.rootRest || [0, 0, 0],
      cur: '', prev: '', fade: 1, fadeDur: 0.2, t: 0, prevT: 0, rate: 1,
      one: '', oneT: 0, oneDur: 0, oneRate: 1,
      qa, qb, ra: new Float32Array(3), rb: new Float32Array(3)
    };
    entity.__nst = st;
    return st;
  }
  function npcCommit(st, q, r) {
    for (let j = 0; j < st.n; j++) {
      const b = st.bones[j];
      if (!b) continue;
      const o = j * 4;
      b.setLocalRotation(q[o], q[o + 1], q[o + 2], q[o + 3]);
    }
    if (st.rootNode) {
      const rr = st.rootRest;
      st.rootNode.setLocalPosition(rr[0] + r[0], rr[1] + r[1], rr[2] + r[2]);
    }
  }
  function npcSetBase(st, name, rate) {
    if (!npcClip(st.bank, name)) return;
    if (st.cur !== name) {
      st.prev = st.cur; st.prevT = st.t;
      st.fade = st.prev ? 0 : 1;
      st.cur = name; st.t = 0;
    }
    st.rate = rate || 1;
  }
  function npcOneShot(st, name, dur, rate) {
    const clip = npcClip(st.bank, name);
    if (!clip) return false;
    clip._loop = false;
    st.one = name; st.oneT = 0; st.oneDur = dur || clip.dur; st.oneRate = rate || 1;
    return true;
  }
  function npcStep(st, dt) {
    const cur = npcClip(st.bank, st.cur);
    if (!cur) return;
    sampleClip(cur, st.t, st.qa, st.ra);
    if (st.prev && st.fade < 1) {
      st.fade = Math.min(1, st.fade + dt / st.fadeDur);
      const prevClip = npcClip(st.bank, st.prev);
      if (prevClip) {
        sampleClip(prevClip, st.prevT, st.qb, st.rb);
        const f = st.fade * st.fade * (3 - 2 * st.fade);
        const w = 1 - f;
        for (let j = 0; j < st.n * 4; j += 4) blend4(st.qa, st.qb, j, w);
        for (let c = 0; c < 3; c++) st.ra[c] += (st.rb[c] - st.ra[c]) * w;
      }
      if (st.fade >= 1) st.prev = '';
    }
    if (st.one) {
      st.oneT += dt * st.oneRate;
      const oneClip = npcClip(st.bank, st.one);
      const wIn = Math.min(1, st.oneT / 0.07);
      const wOut = Math.max(0, Math.min(1, (st.oneDur - st.oneT) / 0.14));
      const w = wIn * wOut;
      if (oneClip && w > 0.001) {
        sampleClip(oneClip, st.oneT, st.qb, st.rb);
        for (let j = 0; j < st.n * 4; j += 4) blend4(st.qa, st.qb, j, w);
        for (let c = 0; c < 3; c++) st.ra[c] += (st.rb[c] - st.ra[c]) * w;
      }
      if (st.oneT >= st.oneDur) st.one = '';
    }
    npcCommit(st, st.qa, st.ra);
  }

  // Rigs, shadows and tinted outfit materials.
  function setRigShadows(ent) {
    (function walk(n) {
      if (n.render) { n.render.castShadows = true; n.render.receiveShadows = true; }
      for (const c of n.children) walk(c);
    })(ent);
    return ent;
  }
  // The shared character GLBs ship every hairstyle and eye tone; show one set.
  function styleUalRig(ent, model) {
    const female = model.indexOf('female_') === 0;
    const ranger = /ranger/.test(model);
    for (const nm of HAIR_NODE_NAMES) {
      const e = ent.findByName(nm);
      if (e) e.enabled = false;
    }
    const hair = female ? 'hair_Buns' : (model.indexOf('peasant') >= 0 ? 'hair_SimpleParted' : 'hair_Short');
    const h = ent.findByName(hair) || ent.findByName(female ? 'hair_Long' : 'hair_Short');
    if (h) h.enabled = true;
    for (let i = 0; i < 6; i++) {
      const e = ent.findByName('eyes_' + i);
      if (e) e.enabled = i === 0;
    }
    const npcClothes = VaelwynProgression.clothesFromOutfit(ranger ? 'ranger' : 'peasant');
    applyClothes(ent, { clothes: npcClothes, accessories: { belt: ranger ? 'ranger_belt' : 'none' } });
  }
  // Clone materials (so a tint or hit flash never touches another instance)
  // and optionally colour the outfit. Baked skin, eyes and hair stay untouched.
  // Only the shared rig's dedicated outfit slots (MI_Outfit_*) are tintable:
  // imported NPC GLBs bake skin, hair and clothes into one texture atlas, so
  // tinting their single material darkened faces and clothes together (the
  // source of the dark-brown vs washed-out villagers). Their original textures
  // are kept and identity comes from model, scale and silhouette.
  const OUTFIT_MAT_RE = /MI_Outfit|outfit/i;
  const SKIN_HAIR_MAT_RE = /MI_Skin|MI_Eyes|MI_Hair|eyes_|skin_|hair_/i;
  function dressRig(ent, opts) {
    const mats = [];
    const col = opts.tint ? new pc.Color(opts.tint[0], opts.tint[1], opts.tint[2]) : null;
    (function walk(n) {
      if (n.render) {
        n.render.meshInstances.forEach((mi) => {
          const src = mi.material;
          const nm = (src && src.name) || '';
          const outfit = OUTFIT_MAT_RE.test(nm);
          if (col && !outfit && !opts.cloneAll) return;      // atlas NPC: keep original material
          if (!col && !opts.cloneAll) return;                // nothing to clone or tint
          const m = src.clone();
          if (col && outfit && !SKIN_HAIR_MAT_RE.test(nm)) m.diffuse = col;
          m.update();
          mi.material = m;
          mats.push(m);
        });
      }
      for (const c of n.children) walk(c);
    })(ent);
    if (opts.owner) opts.owner.mats = mats;
    return mats;
  }

  // The shared character GLBs bind one default skin material, so every NPC on
  // that rig (adventurer, prefect, ...) would otherwise share one tone while
  // the atlas NPCs vary. Pick a baked skin + eye tone deterministically from
  // the NPC's own key so the crowd keeps real skin-tone variety.
  function varyUalSkin(ent, salt) {
    const P = VaelwynProgression;
    const mats = ent && ent.__matsByName;
    if (!mats || !P || !P.SKIN_TONES) return;
    let h = 2166136261 >>> 0;
    const str = String(salt || 'npc');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    h = (h ^ (h >>> 15)) >>> 0;
    const skin = h % P.SKIN_TONES.length;
    const eye = (h >>> 8) % P.EYE_TONES.length;
    const skinMat = mats[P.skinMaterialName(skin)];
    setNodeMaterial(ent.findByName('skin_body'), skinMat);
    setNodeMaterial(ent.findByName('skin_feet'), skinMat);
    for (let i = 0; i < P.EYE_TONES.length; i++) {
      const n = ent.findByName('eyes_' + i);
      if (n) n.enabled = i === eye;
    }
    setNodeMaterial(ent.findByName('eyes_' + eye), mats[P.eyeMaterialName(eye, skin)]);
  }
  function attachRig(root, model, bankKind, cb) {
    const isChar = /^(male|female)_/.test(model);
    const charGender = isChar ? (model.indexOf('female_') === 0 ? 'female' : 'male') : null;
    const url = isChar ? ('assets/chars/' + charGender + '.glb') : ('assets/npc/' + model + '.glb');
    const bankP = bankKind === 'npc' ? loadNpcBank(model) : Promise.resolve(null);
    Promise.all([loadGameAsset(url, gameChars), bankP]).then(([asset, bank]) => {
      if (root.__dead || !S.app) return;
      const ent = asset.resource.instantiateRenderEntity();
      ent.name = model;
      root.addChild(ent);
      setRigShadows(ent);
      if (isChar) { styleUalRig(ent, model); attachCharMaterials(ent, asset); }
      cb(ent, asset, bank);
    }).catch((e) => {
      console.warn('rig model failed to load', model, e);
      root.__failed = true;
    });
  }

  // ---- collision grid for walkers (built alongside the player's colliders)
  const COL_CELL = 8;
  function buildColliderGrid(cols) {
    const grid = new Map();
    for (const c of cols) {
      const rad = (c.type === 'cylinder' ? c.radius : Math.hypot(c.halfW, c.halfD)) + 1.2;
      const x0 = Math.floor((c.x - rad) / COL_CELL), x1 = Math.floor((c.x + rad) / COL_CELL);
      const z0 = Math.floor((c.z - rad) / COL_CELL), z1 = Math.floor((c.z + rad) / COL_CELL);
      for (let gz = z0; gz <= z1; gz++) {
        for (let gx = x0; gx <= x1; gx++) {
          const k = gx + ',' + gz;
          const arr = grid.get(k);
          if (arr) arr.push(c); else grid.set(k, [c]);
        }
      }
    }
    S.colGrid = grid;
  }
  function npcBlocked(x, z, y, r) {
    const grid = S.colGrid;
    if (!grid) return false;
    const gx = Math.floor(x / COL_CELL), gz = Math.floor(z / COL_CELL);
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const list = grid.get((gx + i) + ',' + (gz + j));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const c = list[k];
          if (c.top <= y + 0.5 || c.base > y + 1.5) continue;
          const hit = c.type === 'box'
            ? VaelwynPhysics.collideCircleBox(x, z, r, c)
            : VaelwynPhysics.collideCircleCylinder(x, z, r, c);
          if (hit) return true;
        }
      }
    }
    return false;
  }

  // ---- enemies -----------------------------------------------------------
  const MAX_SHADES = 18;
  const MAX_LIFE = 120;
  const MAX_TRAVELLERS = 16;

  function updateEnemyFlash(en, dt) {
    if (en.flash <= 0 && !en._flashing) return;
    en.flash = Math.max(0, en.flash - dt * 3.4);
    if (!en.mats || !en.mats.length) return;
    for (const m of en.mats) {
      if (!m.__base) m.__base = {
        r: m.emissive ? m.emissive.r : 0, g: m.emissive ? m.emissive.g : 0,
        b: m.emissive ? m.emissive.b : 0, i: m.emissiveIntensity || 0
      };
      if (!m.emissive) m.emissive = new pc.Color(0, 0, 0);
      const b = m.__base;
      m.emissive.r = b.r + en.flash * 0.85;
      m.emissive.g = b.g + en.flash * 0.22;
      m.emissive.b = b.b + en.flash * 0.18;
      m.emissiveIntensity = b.i + en.flash * 2.4;
      m.update();
    }
    en._flashing = en.flash > 0;
  }

  // The Imp and Puglin GLBs ship in a T-pose and have no clip bank. Relax the
  // arms to the sides, bend the elbows slightly and hunch the spine so they
  // read as creatures rather than mannequins.
  function relaxStaticRig(ent, actorRoot) {
    if (!ent || ent.__relaxed) return;
    ent.__relaxed = true;
    const worldQ = (n) => {
      const chain = [];
      let p = n;
      while (p) { chain.unshift(p); p = p.parent; }
      const q = new pc.Quat();
      for (let i = 0; i < chain.length; i++) {
        const l = chain[i].getLocalRotation ? chain[i].getLocalRotation() : null;
        if (l) q.mul(l);
      }
      return q;
    };
    const rotateW = (n, axis, angDeg) => {
      if (!n) return;
      const parentQ = worldQ(n.parent);
      const lq = n.getLocalRotation().clone();
      const dq = new pc.Quat().setFromAxisAngle(axis, angDeg);
      n.setLocalRotation(parentQ.clone().invert().mul(dq).mul(parentQ).mul(lq));
    };
    const rq = worldQ(actorRoot);
    const right = rq.transformVector(new pc.Vec3(1, 0, 0), new pc.Vec3());
    const fwd = rq.transformVector(new pc.Vec3(0, 0, 1), new pc.Vec3());
    const rp = actorRoot.getPosition();
    const handL = ent.findByName('hand_l'), handR = ent.findByName('hand_r');
    if (!handL || !handR) return;
    const hl = handL.getPosition();
    const sideL = (hl.x - rp.x) * right.x + (hl.z - rp.z) * right.z;
    // arms hang from the shoulders; the arm on the +right side turns down with a negative angle
    rotateW(ent.findByName('upperarm_l'), fwd, sideL > 0 ? -68 : 68);
    rotateW(ent.findByName('upperarm_r'), fwd, sideL > 0 ? 68 : -68);
    rotateW(ent.findByName('lowerarm_l'), right, -24);
    rotateW(ent.findByName('lowerarm_r'), right, -24);
    rotateW(ent.findByName('spine_01'), right, 5);
    rotateW(ent.findByName('spine_02'), right, 7);
  }

  function makeEnemy(typeName, x, z, opts) {
    opts = opts || {};
    const T = VaelwynLife.ENEMY_TYPES[typeName];
    if (!T) return null;
    const w = S.world;
    const root = new pc.Entity('enemy-' + (opts.id || typeName), S.app);
    const gy = w.height(x, z);
    root.setPosition(x, gy, z);
    root.setEulerAngles(0, opts.yaw || 0, 0);
    S.app.root.addChild(root);
    const diff = (w.difficultyAt && w.difficultyAt(x, z)) || null;
    const elite = !!opts.elite || !!T.elite;
    const scale = (T.scale || 1) * (elite && !T.elite ? 1.12 : 1);
    if (scale !== 1) root.setLocalScale(scale, scale, scale);
    // aim height and hit radius used by spells and the traveller's aim
    const aimH = typeName === 'wolf_pup' ? 0.4 : /^wolf_/.test(typeName) ? 0.72 : typeName === 'puglin' ? 0.7 : typeName === 'imp' ? 1.2 : 1.05;
    const hitR = typeName === 'wolf_pup' ? 0.55 : /^wolf_/.test(typeName) ? 0.78 : typeName === 'puglin' ? 0.6 : 0.8;
    const en = {
      id: 'foe-' + (opts.id || typeName), chunk: opts.chunk || '', type: typeName, T,
      root, modelRoot: null, bank: T.bank, bankKind: T.bank, st: null,
      hp: T.hp * (diff ? diff.health : 1) * (elite ? 1.7 : 1),
      dmg: T.dmg * (diff ? diff.damage : 1) * (elite ? 1.35 : 1),
      speed: (diff ? diff.speed : 1) * (elite ? 1.05 : 1),
      detect: T.detect * (diff ? diff.detection : 1),
      aggression: (diff ? diff.aggression : 1) * (elite ? 1.12 : 1),
      demon: !!T.demon || !!(diff && diff.health > 1.5),
      elite, scale0: scale, aimH, hitR,
      home: { x, z }, wander: { x, z }, wanderTimer: 1 + (opts.seed || 0) * 3,
      attackTimer: 0.4 + (opts.seed || 0) * 1.2, flash: 0, statuses: {}, dead: false,
      mats: [], ready: false, x, y: gy, z, yaw: opts.yaw || 0,
      react: 0, lunge: 0, hopPhase: (opts.seed || 0) * 6.28,
      pack: opts.pack || null, packOff: opts.packOff || null,
      idleT: 3 + (opts.seed || 0) * 5, idleAlt: null, _flashing: false,
      aggro: 0, pendingHit: null, pendingShot: null, state: 'idle', bob: 0,
      disposition: opts.disposition || 'hostile', fov: opts.fov || 0, proximity: opts.proximity || 0
    };
    en.maxHp = en.hp;
    if (opts.pack) {
      en.home.x = opts.pack.x + (opts.packOff ? opts.packOff.x : 0);
      en.home.z = opts.pack.z + (opts.packOff ? opts.packOff.z : 0);
    }
    S.enemies.push(en);
    attachRig(root, T.model, T.bank, (ent, asset, bank) => {
      if (!ent || en.dead || root.__dead) { if (ent) ent.destroy(); return; }
      en.modelRoot = ent;
      if (/^(male|female)_/.test(T.model)) varyUalSkin(ent, T.model + '|' + en.id);
      dressRig(ent, { tint: T.tint, owner: en, cloneAll: true });
      if (T.bank === 'static') relaxStaticRig(ent, root);
      if (T.bank === 'npc') {
        en.st = npcBankState(ent, bank);
        const base = npcPickClip(bank, ['idle', 'walk'], 'idle');
        if (base) npcSetBase(en.st, base, 1);
      }
      en.ready = true;
    });
    return en;
  }

  function enemySpotOk(x, z, chunk) {
    const w = S.world;
    if (tdist(x, z, 0, 0) < w.town.radius + 14) return false;
    const surf = w.surface(x, z);
    if (surf === 'water' || surf === 'stone') return false;
    if (w.slope(x, z) > 0.5) return false;
    if (w.roadDist(x, z) < 6) return false;
    const hs = w.nearestHamlet(x, z);
    if (hs && tdist(x, z, hs.x, hs.z) < hs.radius + 10) return false;
    const rs = w.nearestRuin(x, z);
    if (rs && tdist(x, z, rs.x, rs.z) < rs.radius + 4) return false;
    if (w.safeSiteAt && w.safeSiteAt(x, z, 10)) return false;
    const near = chunk ? chunk.objects : w.objects;
    for (const o of near) {
      if ((o.kind === 'building' || o.kind === 'prop') && Math.abs(o.x - x) < 6 && Math.abs(o.z - z) < 6) return false;
    }
    return true;
  }

  function spawnChunkEnemies(cx, cz, key) {
    const w = S.world;
    const chunk = w.chunkData(cx, cz);
    const size = w.chunkSize;
    const seed = (Math.imul((w.seed ^ 0x2f6b) >>> 0, 2654435761) ^
      Math.imul(cx + 13, 83492791) ^ Math.imul(cz + 7, 51329773)) >>> 0;
    const rand = mulberry(seed);
    const biome = chunk.biome.id;
    const midX = chunk.x0 + size / 2, midZ = chunk.z0 + size / 2;

    // Rare guardians keep watch at selected, widely separated ruins.
    for (const m of chunk.markers) {
      if (m.kind === 'ruins' && VaelwynWildSpawns.guardianAllowed(w.seed, m, w.geo)) {
        const x = clamp(m.x + 3, chunk.x0 + 2, chunk.x0 + size - 2);
        const z = clamp(m.z + 4, chunk.z0 + 2, chunk.z0 + size - 2);
        if (w.surface(x, z) !== 'water' && S.enemies.length < MAX_SHADES + 2) {
          const demon = biome === 'demon';
          const type = demon ? (rand() < 0.5 ? 'imp' : 'puglin') : (rand() < 0.55 ? 'hostile_knight' : 'dark_mage');
          makeEnemy(type, x, z, { elite: true, id: key + '-guard', chunk: key, seed: rand(), yaw: rand() * 360 });
        }
      }
    }
    // hamlets and inhabited settlements stay safe
    if (chunk.markers.some((m) => m.kind === 'hamlet' || m.safe)) return;
    if (w.safeSiteAt && w.safeSiteAt(midX, midZ, 10)) return;

    // Demon lands have local hostile packs even far from sparse road encounters.
    // Seeded per chunk and constrained to dry, safe-to-spawn positions.
    if (biome === 'demon' && rand() < 0.18) {
      const px = chunk.x0 + 8 + rand() * (size - 16);
      const pz = chunk.z0 + 8 + rand() * (size - 16);
      if (enemySpotOk(px, pz, chunk)) {
        const pack = { x: px, z: pz, tx: px, tz: pz, hx: px, hz: pz, timer: 0, alertT: 0 };
        const count = 2 + Math.floor(rand() * 3);
        const types = ['imp', 'puglin', 'wolf_white', 'dark_mage'];
        for (let i = 0; i < count && S.enemies.length < MAX_SHADES; i++) {
          const dx = i ? Math.cos(i * 2.4) * 2.2 : 0, dz = i ? Math.sin(i * 2.4) * 2.2 : 0;
          const x = wrapX(px + dx), z = wrapZ(pz + dz);
          if (!enemySpotOk(x, z, chunk)) continue;
          makeEnemy(i ? types[Math.floor(rand() * types.length)] : 'imp', x, z, {
            id: key + '-demon-' + i, chunk: key, seed: rand(), pack, packOff: { x: dx, z: dz }, yaw: rand() * 360
          });
        }
      }
    }

    // The old random scatter of lone foes is gone: warbands, wary sellswords
    // and road companies come from the encounter plans (spawnChunkEncounters),
    // so every hostile belongs to a group with a place and a purpose.
    // wild wolf packs travel together and leave with their chunk
    const wild = VaelwynWildSpawns.wildlife(w.seed, cx, cz, biome, VaelwynLife);
    for (let pi = 0; pi < wild.packs.length && S.enemies.length < MAX_SHADES; pi++) {
      const pp = wild.packs[pi];
      const px = wrapX(chunk.x0 + pp.ox), pz = wrapZ(chunk.z0 + pp.oz);
      if (!enemySpotOk(px, pz, chunk)) continue;
      const pack = { x: px, z: pz, tx: px, tz: pz, hx: px, hz: pz, timer: 0 };
      for (let mi = 0; mi < pp.members.length && S.enemies.length < MAX_SHADES; mi++) {
        const mem = pp.members[mi];
        const off = { x: mem.dx, z: mem.dz };
        const mx = wrapX(px + off.x), mz = wrapZ(pz + off.z);
        if (w.surface(mx, mz) === 'water') continue;
        makeEnemy(mem.type, mx, mz, {
          id: key + '-w' + pi + '-' + mi, chunk: key, seed: rand(), pack, packOff: off, yaw: rand() * 360
        });
      }
    }
  }

  // Bring the live enemy population in line with the streamed chunks.
  function syncEnemies() {
    const active = S.world && S.world.active;
    if (!active) return;
    for (const en of S.enemies.slice()) {
      if (en.dead) continue;
      if (!active.has(en.chunk)) {
        en.root.__dead = true;
        if (en.root) en.root.destroy();
        const at = S.enemies.indexOf(en);
        if (at >= 0) S.enemies.splice(at, 1);
      }
    }
    for (const key of Array.from(S.enemyChunks)) if (!active.has(key)) S.enemyChunks.delete(key);
    for (const a of active.values()) {
      const key = a.cx + ',' + a.cz;
      if (S.enemyChunks.has(key)) continue;
      S.enemyChunks.add(key);
      spawnChunkEnemies(a.cx, a.cz, key);
    }
  }

  function rebuildEnemies() {
    for (const e of S.enemies) {
      if (!e.root) continue;
      e.root.__dead = true;
      e.root.destroy();
    }
    S.enemies = [];
    S.enemyChunks = new Set();
    if (S.enemyShots) for (const s of S.enemyShots) if (s.e) s.e.destroy();
    S.enemyShots = [];
    syncEnemies();
  }

  function mulberry(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- friendly NPCs and animals ----------------------------------------
  const ANIMAL_KINDS = {
    cow:     { walk: 0.55, trot: 1.5, run: 2.8, flee: 2.6, radius: 0.55, fleeR: 2.2, graze: 0.72 },
    sheep:   { walk: 0.6, trot: 1.8, run: 3.0, flee: 3.0, radius: 0.35, fleeR: 2.6, graze: 0.78 },
    pig:     { walk: 0.6, trot: 1.7, run: 3.0, flee: 2.8, radius: 0.4, fleeR: 2.4, graze: 0.72 },
    goat:    { walk: 0.65, trot: 1.9, run: 3.2, flee: 3.2, radius: 0.35, fleeR: 3.4, graze: 0.62 },
    horse:   { walk: 0.8, trot: 2.2, run: 4.2, flee: 4.0, radius: 0.6, fleeR: 2.6, graze: 0.55 },
    rooster: { walk: 0.45, trot: 1.2, run: 2.2, flee: 2.2, radius: 0.15, fleeR: 1.7, graze: 0.55 },
    dog:     { walk: 0.8, trot: 2.4, run: 3.4, flee: 3.4, radius: 0.25, fleeR: 0, graze: 0.1 },
    stag:    { walk: 0.75, trot: 2.1, run: 4.6, flee: 4.5, radius: 0.5, fleeR: 8.5, graze: 0.66 },
    fairy:   { walk: 0.5, trot: 1.2, run: 1.5, flee: 1.5, radius: 0.15, fleeR: 0, graze: 0 }
  };

  function settleSpot(x, z, r) {
    const w = S.world;
    const tries = [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5], [3.5, 3.5], [-3.5, -3.5], [4.5, -1], [-1, 4.5]];
    for (const t of tries) {
      const nx = wrapX(x + t[0]), nz = wrapZ(z + t[1]);
      if (w.surface(nx, nz) === 'water') continue;
      const gy = w.height(nx, nz);
      if (!npcBlocked(nx, nz, gy, (r || 0.4) + 0.1)) return { x: nx, z: nz };
    }
    return { x: wrapX(x), z: wrapZ(z) };
  }
  function wildSpotOk(x, z) {
    const w = S.world;
    const surf = w.surface(x, z);
    if (surf === 'water' || surf === 'stone' || surf === 'rock') return false;
    if (w.slope(x, z) > 0.5) return false;
    if (w.roadDist(x, z) < 5) return false;
    if (w.riverDist && w.riverDist(x, z) < 6) return false;
    if (w.safeSiteAt && w.safeSiteAt(x, z, 5)) return false;
    const st = w.nearestSite ? w.nearestSite(x, z, 12) : null;
    if (st && st.site && (st.site.abandoned || st.site.ruin || st.site.safe)) return false;
    return true;
  }
  function lifeCount() { return S.npcs.length + S.animals.length; }

  function addNpc(plan, chunkKey, idx) {
    const w = S.world;
    const spot = plan.wallTop !== undefined ? { x: plan.x, z: plan.z } : settleSpot(plan.x, plan.z, 0.4);
    const root = new pc.Entity('npc-' + plan.role + '-' + chunkKey + '-' + idx, S.app);
    const gy = plan.wallTop !== undefined ? plan.wallTop : w.height(spot.x, spot.z);
    root.setPosition(spot.x, gy, spot.z);
    root.setEulerAngles(0, plan.yaw || 0, 0);
    if (plan.scale && plan.scale !== 1) root.setLocalScale(plan.scale, plan.scale, plan.scale);
    S.app.root.addChild(root);
    const rec = {
      kind: 'npc', role: plan.role, activity: plan.activity,
      model: plan.model, bank: plan.bank, chunk: chunkKey,
      root, modelRoot: null, st: null, ready: false, mats: [],
      plan, x: spot.x, z: spot.z, y: gy,
      home: { x: spot.x, z: spot.z },
      site: plan.siteX !== undefined ? { x: plan.siteX, z: plan.siteZ, r: plan.siteR || 40 } : null,
      tx: spot.x, tz: spot.z, yaw: plan.yaw || 0,
      speed: plan.speed || 1, wander: plan.wander || 10,
      state: 'idle', stateT: 1 + Math.random() * 4, gestT: 2 + Math.random() * 5,
      idleT: 2 + Math.random() * 5, idleAlt: null, pickAlt: null,
      t: Math.random() * 6, siteId: plan.siteId || null,
      travel: plan.travel || null
    };
    S.npcs.push(rec);
    attachRig(root, plan.model, plan.bank, (ent, asset, bank) => {
      if (!ent || root.__dead) { if (ent) ent.destroy(); return; }
      rec.modelRoot = ent;
      dressRig(ent, { tint: plan.tint, owner: rec, cloneAll: false });
      if (plan.bank === 'ual') varyUalSkin(ent, plan.role + '|' + plan.model + '|' + rec.x.toFixed(2) + '|' + rec.z.toFixed(2));
      if (plan.bank === 'npc') {
        rec.st = npcBankState(ent, bank);
        const base = npcPickClip(bank, ['idle', 'hover', 'walk'], 'idle');
        if (base) npcSetBase(rec.st, base, 1);
      }
      rec.ready = true;
    });
    return rec;
  }

  function addAnimal(plan, chunkKey, idx, wild) {
    const w = S.world;
    const K = ANIMAL_KINDS[plan.species] || ANIMAL_KINDS.cow;
    const isFairy = plan.role === 'fairy' || plan.species === 'fairy';
    const spot = isFairy ? { x: wrapX(plan.x), z: wrapZ(plan.z) } : settleSpot(plan.x, plan.z, K.radius + 0.12);
    const root = new pc.Entity('animal-' + plan.species + '-' + chunkKey + '-' + idx, S.app);
    const gy = w.height(spot.x, spot.z);
    root.setPosition(spot.x, gy, spot.z);
    root.setEulerAngles(0, plan.yaw || 0, 0);
    if (isFairy) root.setLocalScale(2, 2, 2);
    else if (plan.scale && plan.scale !== 1) root.setLocalScale(plan.scale, plan.scale, plan.scale);
    S.app.root.addChild(root);
    const rec = {
      kind: 'animal', role: plan.role || 'farm', species: plan.species,
      model: plan.model, bank: 'npc', chunk: chunkKey,
      root, modelRoot: null, st: null, ready: false, mats: [],
      x: spot.x, z: spot.z, y: gy, yaw: plan.yaw || 0,
      home: { x: spot.x, z: spot.z }, yard: plan.yard || null, wild: !!wild,
      tx: spot.x, tz: spot.z, speed: 1,
      state: 'idle', stateT: 0.5 + Math.random() * 4, fleeCd: 0,
      idleVariant: null, trot: false, t: Math.random() * 6, grazeFlip: false,
      wanderR: plan.yard ? 1.15 : isFairy ? 9 : (wild ? (plan.species === 'stag' ? 12 : 8) : 5 + Math.random() * 3)
    };
    S.animals.push(rec);
    attachRig(root, plan.model, 'npc', (ent, asset, bank) => {
      if (!ent || root.__dead) { if (ent) ent.destroy(); return; }
      // The dog asset faces -Z; movement yaw is measured from +Z.
      if (plan.model === 'hp_dog') ent.setLocalEulerAngles(0, 180, 0);
      rec.modelRoot = ent;
      rec.st = npcBankState(ent, bank);
      const base = npcPickClip(bank, ['idle', 'hover', 'walk'], 'idle');
      if (base) npcSetBase(rec.st, base, 1);
      rec.ready = true;
    });
    return rec;
  }

  // ---- encounters (second list §5) ---------------------------------------
  // Road samples for a chunk: where a company could walk, patrol or lurk.
  // Global links, settlement lanes/forecourts and the hand-built great roads
  // are sampled every 8-10 m and classified:
  //   roads        open road, more than 24 m from any safe settlement
  //   patrolRoads  road running through or alongside a city/town (or Hollowmere)
  // Interior settlement streets are ignored (they already have residents).
  function roadSamplesForChunk(cx, cz, chunk) {
    const w = S.world, out = { roads: [], patrolRoads: [], patrolKind: null, patrolSite: null };
    const x0 = chunk.x0, z0 = chunk.z0, size = w.chunkSize;
    const add = (x, z, tx, tz, width, surface, kind) => {
      if (x < x0 + 0.5 || x > x0 + size - 0.5 || z < z0 + 0.5 || z > z0 + size - 0.5) return;
      const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const cand = w.sitesNear ? w.sitesNear(x, z, 24) : [];
      let inside = null, nearSite = null;
      for (const h of cand) {
        const st = h.site;
        if (!st || st.home || st.abandoned || st.ruin || !st.safe) continue;
        if (h.dist <= st.radius + 0.5) inside = st;
        if (h.dist <= st.radius + 22 && (!nearSite || st.radius > nearSite.radius)) nearSite = st;
      }
      if (kind === 'lane' && inside) return;                     // interior street
      const sample = { x, z, tx, tz, nx: -tz, nz: tx, width: width || 5, surface: surface || 'dirt', link: null, kind };
      if (kind === 'groad' && w.roadAt) { const ra = w.roadAt(x, z); sample.link = ra && ra.link ? ra.link : null; }
      if (nearSite) {
        sample.patrolSite = { x: nearSite.x, z: nearSite.z };
        sample.patrolKind = nearSite.kind === 'city' ? 'city' : 'town';
        out.patrolRoads.push(sample);
        return;
      }
      if ((kind === 'home-ew' || kind === 'home-ns') && tdist(x, z, 0, 0) < w.town.radius + 6) {
        sample.patrolSite = { x: 0, z: 0 }; sample.patrolKind = 'town';
        out.patrolRoads.push(sample);
        return;
      }
      out.roads.push(sample);
    };
    // global link roads clipped to this chunk
    const groads = w.roadsForChunk ? w.roadsForChunk(cx, cz) : [];
    for (const g of groads) {
      const pts = g.points || [];
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
        const seg = Math.hypot(bx - ax, bz - az) || 1;
        const n = Math.max(1, Math.round(seg / 10));
        for (let k = 0; k <= n; k++) add(ax + (bx - ax) * k / n, az + (bz - az) * k / n, bx - ax, bz - az, g.width, g.surface, 'groad');
      }
    }
    // settlement lanes, door paths and lane-mouth links clipped to this chunk
    const lanes = w.lanesForChunk ? w.lanesForChunk(cx, cz) : [];
    for (const l of lanes) {
      const ax = l.a[0], az = l.a[1], bx = l.b[0], bz = l.b[1];
      if (Math.abs(bx - ax) > 40 || Math.abs(bz - az) > 40) continue;   // seam-crossing piece: skip
      const seg = Math.hypot(bx - ax, bz - az) || 1;
      const n = Math.max(1, Math.round(seg / 8));
      for (let k = 0; k <= n; k++) add(ax + (bx - ax) * k / n, az + (bz - az) * k / n, bx - ax, bz - az, l.width, l.surface, 'lane');
    }
    // the hand-built great roads (King's Reach, North Way) while they last
    if (w.roadEWAmp && w.roadEW) {
      for (let x = Math.ceil(x0 / 8) * 8; x <= x0 + size; x += 8) {
        if (w.roadEWAmp(x) < 0.5) continue;
        add(x, w.roadEW(x), 2, w.roadEW(x + 1) - w.roadEW(x - 1), 7, 'cobblestone', 'home-ew');
      }
    }
    if (w.roadEWAmp && w.roadNS) {
      for (let z = Math.ceil(z0 / 8) * 8; z <= z0 + size; z += 8) {
        if (w.roadEWAmp(z) < 0.5) continue;
        add(w.roadNS(z), z, w.roadNS(z + 1) - w.roadNS(z - 1), 2, 6, 'cobblestone', 'home-ns');
      }
    }
    // patrols belong to the most important settlement whose roads touch the chunk
    let best = null;
    for (const p of out.patrolRoads) if (!best || (p.patrolKind === 'city' && best.patrolKind !== 'city')) best = p;
    if (best) {
      out.patrolKind = best.patrolKind; out.patrolSite = best.patrolSite;
      out.patrolRoads = out.patrolRoads.filter((p) => p.patrolKind === best.patrolKind);
    }
    return out;
  }

  function encounterCtx(cx, cz, chunk) {
    const w = S.world;
    const biome = chunk.biome.id, demon = biome === 'demon';
    const midX = chunk.x0 + w.chunkSize / 2, midZ = chunk.z0 + w.chunkSize / 2;
    const diff = (w.difficultyAt && w.difficultyAt(midX, midZ)) || null;
    const rs = roadSamplesForChunk(cx, cz, chunk);
    const safe = chunk.markers.some((m) => m.kind === 'hamlet' || m.safe) || !!(w.safeSiteAt && w.safeSiteAt(midX, midZ, 24));
    return {
      x0: chunk.x0, z0: chunk.z0, size: w.chunkSize, biome, demon, wrap: w.size,
      safe, density: diff ? diff.spawnDensity : 1,
      roads: rs.roads, patrolRoads: rs.patrolRoads, patrolKind: rs.patrolKind, patrolSite: rs.patrolSite
    };
  }

  // Polyline of the road a sample sits on, in the anchor's unwrapped frame, so
  // routeFor can plan a walk along the real carriageway. Global links carry
  // their link object; the hand-built great roads are followed curve-for-curve
  // while they exist; a settlement lane runs straight along its tangent.
  function roadLineForSample(sample, sx, sz) {
    const w = S.world, pts = [];
    if (sample.kind === 'home-ew' || sample.kind === 'home-ns') {
      const ew = sample.kind === 'home-ew', step = 11, span = 112;
      const at = (u) => {
        if (ew) { const wx = wrapX(sx + u); return w.roadEWAmp(wx) < 0.5 ? null : [sx + u, sz + deltaZ(sz, w.roadEW(wx))]; }
        const wz = wrapZ(sz + u); return w.roadEWAmp(wz) < 0.5 ? null : [sx + deltaX(sx, w.roadNS(wz)), sz + u];
      };
      const back = [], fwd = [at(0) || [sx, sz]];
      for (let u = -step; u >= -span; u -= step) { const p = at(u); if (!p) break; back.push(p); }
      for (let u = step; u <= span; u += step) { const p = at(u); if (!p) break; fwd.push(p); }
      if (back.length + fwd.length >= 2) pts.push(...back.reverse(), ...fwd);
    } else if (sample.kind === 'lane') {
      pts.push([sx - sample.tx * 46, sz - sample.tz * 46], [sx, sz], [sx + sample.tx * 46, sz + sample.tz * 46]);
    }
    return pts.length >= 2 ? { pts } : null;
  }

  // Spawn the deterministic encounter plan for a chunk: friendly companies as
  // travelling NPCs (leader on the road, escorts and pack horses in formation),
  // sellswords and warbands as foes sharing one pack anchor.
  // Dense encounters are available only to the encounter regression harness.
  const denseEncounterFixture = new URLSearchParams(location.search).get('test') === '1' &&
    new URLSearchParams(location.search).get('encounterFixture') === '1';
  function roamingEncounterPlan(seed, cx, cz, ctx) {
    return denseEncounterFixture ? VaelwynEncounters.planChunk(seed, cx, cz, ctx)
      : VaelwynWildSpawns.encounters(seed, cx, cz, ctx, VaelwynEncounters);
  }

  function spawnChunkEncounters(cx, cz, key, chunk) {
    const w = S.world, E = VaelwynEncounters;
    if (!E) return;
    if (!denseEncounterFixture && VaelwynWildSpawns.slotFor(w.seed, cx, cz)?.kind !== 'encounter') return;
    const ctx = encounterCtx(cx, cz, chunk);
    const plan = roamingEncounterPlan(w.seed, cx, cz, ctx);
    for (let gi = 0; gi < plan.groups.length; gi++) {
      const g = plan.groups[gi];
      if (g.disposition === 'friendly') {
        const need = g.members.length + (g.animals ? g.animals.length : 0);
        if (lifeCount() + need > MAX_LIFE) continue;
        let travelling = 0;
        for (const n of S.npcs) if (n.travel) travelling++;
        if (travelling + g.members.length > MAX_TRAVELLERS) continue;
        if (!g.sample) continue;
        // the anchor snaps to the actual road sample (the plan's sample copy)
        const pool = g.kind === 'patrol' ? ctx.patrolRoads : ctx.roads;
        let sample = null, bd = Infinity;
        for (const smp of pool) {
          const d = Math.hypot(deltaX(g.sample.x, smp.x), deltaZ(g.sample.z, smp.z));
          if (d < bd) { bd = d; sample = smp; }
        }
        if (!sample || bd > 0.01) continue;
        const sx = wrapX(sample.x), sz = wrapZ(sample.z);
        if (w.surface(sx, sz) === 'water') continue;
        const heading = Math.atan2(sample.tx, sample.tz) * 180 / Math.PI;
        const link = sample.link || roadLineForSample(sample, sx, sz);
        let route;
        if (g.kind === 'patrol') {
          route = E.routeFor({ x: sx, z: sz }, link, { wrap: w.size, step: 10, patrol: true, span: g.span, pause: g.pause, heading });
        } else {
          let trimStart = 0, trimEnd = 0;
          if (sample.link && w.siteAt) {
            const fs = w.siteAt(link.from.x, link.from.z, 2), ts = w.siteAt(link.to.x, link.to.z, 2);
            trimStart = fs ? Math.min(140, fs.radius + 8) : 8;
            trimEnd = ts ? Math.min(140, ts.radius + 8) : 8;
          }
          route = E.routeFor({ x: sx, z: sz }, link, { wrap: w.size, step: 13, trimStart, trimEnd, pause: g.pause, heading, span: 45 });
        }
        for (const wp of route) { wp.x = wrapX(wp.x); wp.z = wrapZ(wp.z); }
        // leader first, then followers placed in their slots
        const members = [];
        const baseIdx = 300 + gi * 20;
        for (let mi = 0; mi < g.members.length; mi++) {
          const m = g.members[mi];
          const rec = addNpc({
            role: m.role, model: m.model, bank: m.bank, activity: m.activity, tint: null, scale: m.scale || 1,
            x: sx, z: sz, yaw: heading, speed: 1, wander: 4, siteId: 'enc-' + g.kind
          }, key, baseIdx + mi);
          if (!rec) continue;
          members.push(rec);
        }
        const leader = members[0];
        if (!leader) continue;
        leader.x = wrapX(sx); leader.z = wrapZ(sz);
        leader.y = w.height(leader.x, leader.z);
        leader.yaw = heading; leader.home = { x: leader.x, z: leader.z };
        leader.root.setPosition(leader.x, leader.y, leader.z);
        leader.root.setEulerAngles(0, leader.yaw, 0);
        const start = E.nearestRouteStart(route, sx, sz, sample.tx, sample.tz, w.size);
        const travel = {
          kind: g.kind, speed: g.speed, route, leg: start.leg, dir: start.dir, dwell: 0, stuckT: 0,
          rx: leader.x, rz: leader.z, followers: []
        };
        if (route[travel.leg].pause > 0) travel.dwell = route[travel.leg].pause;
        leader.travel = travel;
        for (let mi = 1; mi < g.members.length; mi++) {
          const rec = members[mi];
          if (!rec) continue;
          const m = g.members[mi];
          const slot = E.formationPoint(leader.x, leader.z, heading, m.follow, w.size);
          const sp = settleSpot(slot.x, slot.z, 0.36);       // never start inside a fence, wall or the river
          rec.x = sp.x; rec.z = sp.z; rec.y = w.height(sp.x, sp.z);
          rec.yaw = heading; rec.home = { x: sp.x, z: sp.z };
          rec.root.setPosition(rec.x, rec.y, rec.z);
          rec.root.setEulerAngles(0, rec.yaw, 0);
          rec.travel = { leader, speed: g.speed, follow: m.follow, kind: g.kind, route: null };
          travel.followers.push(rec);
        }
        if (g.animals) {
          for (let ai = 0; ai < g.animals.length; ai++) {
            if (lifeCount() >= MAX_LIFE) break;
            const an = g.animals[ai];
            const slot = E.formationPoint(leader.x, leader.z, heading, an.follow, w.size);
            const rec = addAnimal({
              species: an.species, model: an.model, bank: an.bank, role: an.role || 'pack', scale: 1,
              x: slot.x, z: slot.z, yaw: heading
            }, key, baseIdx + 10 + ai, false);
            if (!rec) continue;
            const sp = settleSpot(slot.x, slot.z, 0.72);
            rec.x = sp.x; rec.z = sp.z; rec.y = w.height(sp.x, sp.z); rec.yaw = heading;
            rec.home = { x: sp.x, z: sp.z };
            rec.root.setPosition(rec.x, rec.y, rec.z);
            rec.root.setEulerAngles(0, rec.yaw, 0);
            rec.followRec = leader; rec.followOff = an.follow;
          }
        }
      } else {
        // warband or wary sellswords: a shared pack anchor, members in slots
        if (!g.anchor || w.surface(g.anchor.x, g.anchor.z) === 'water') continue;
        if (S.enemies.length + g.members.length > MAX_SHADES + 2) continue;
        const ah = ((((cx * 73 + cz * 31 + gi * 97) % 256) + 256) % 256) / 256 * 360;
        const ax = wrapX(g.anchor.x), az = wrapZ(g.anchor.z);
        const pack = { x: ax, z: az, tx: ax, tz: az, hx: ax, hz: az, timer: 0, alertT: 0 };
        for (let mi = 0; mi < g.members.length; mi++) {
          const m = g.members[mi];
          const mx = wrapX(ax + m.dx), mz = wrapZ(az + m.dz);
          // never stand in water or inside a building
          const ok = w.surface(mx, mz) !== 'water' && !npcBlocked(mx, mz, w.height(mx, mz), 0.36);
          const px = ok ? mx : ax, pz = ok ? mz : az;
          makeEnemy(m.type, px, pz, {
            id: key + '-' + g.kind + '-' + mi, chunk: key,
            seed: ((cx * 131 + cz * 57 + gi * 17 + mi * 29) % 97) / 97,
            yaw: (ah + mi * 47) % 360, pack, packOff: { x: (px - ax) || 0, z: (pz - az) || 0 },
            disposition: g.disposition, fov: g.disposition === 'neutral' ? 360 : 0,
            proximity: g.disposition === 'neutral' ? 6.5 : 0
          });
        }
      }
    }
  }

  // ---- residents stepping into their homes (W6) --------------------------
  // Every inhabited building has a standard doorway (VaelwynPhysics.doorInfo)
  // and every site a lane network (VaelwynSettlements.siteLanes). For each
  // settlement that streams in, siteIndoor() prepares one routing context in a
  // site-local frame (offsets from the site centre; torus-safe, the same frame
  // tests/indoors.test.cjs checks): its buildings, the colliders a walker bumps
  // into in a spatial hash, and the clearance circles sitting on its lanes
  // (the standing-stone waypoint at the crossing).
  const INDOOR_BODY = 0.36;
  function indoorBlocked(grid, cell, x, z, r) {
    const gx = Math.floor(x / cell), gz = Math.floor(z / cell);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const list = grid.get((gx + i) + ',' + (gz + j));
      if (!list) continue;
      for (const c of list) {
        if (Math.abs(c.x - x) > 24 || Math.abs(c.z - z) > 24) continue;
        if (c.type === 'box' ? VaelwynPhysics.collideCircleBox(x, z, r, c) : VaelwynPhysics.collideCircleCylinder(x, z, r, c)) return c.id || true;
      }
    }
    return null;
  }
  function siteIndoor(m) {
    const w = S.world, P = VaelwynPhysics, I = VaelwynIndoors;
    if (!w || !P || !I || !m) return null;
    const homeTown = m.siteId === 'home-hollowmere';
    const site = homeTown ? null : (w.siteInCell ? w.siteInCell(m.cx, m.cz) : null);
    if (!homeTown && (!site || site.id !== m.siteId || site.home || site.abandoned || site.ruin)) return null;
    let lanes, objs;
    if (homeTown) {
      // Hollowmere keeps its own lanes: the market lane and the two great
      // roads through the town, with whatever town objects are streamed in
      lanes = (w.town.lanes || []).map((l) => ({ id: l.id, width: l.width, a: [l.a[0], l.a[1]], b: [l.b[0], l.b[1]] }));
      const ew = [], ns = [];
      for (let x = -66; x <= 66; x += 4) ew.push([x, w.roadEW(x)]);
      for (let z = -66; z <= 66; z += 4) ns.push([w.roadNS(z), z]);
      for (let i = 0; i < ew.length - 1; i++) lanes.push({ id: 'home-ew-' + i, width: 7, a: ew[i], b: ew[i + 1] });
      for (let i = 0; i < ns.length - 1; i++) lanes.push({ id: 'home-ns-' + i, width: 6, a: ns[i], b: ns[i + 1] });
      const R = (w.town.radius || 60) + 8;
      objs = w.objects.filter((o) => o && o.asset !== 'tree' && Math.abs(w.wrapDelta(0, o.x)) <= R && Math.abs(w.wrapDelta(0, o.z)) <= R);
    } else {
      objs = w.siteObjects(site) || [];
    }
    if (!objs.length) return null;
    const sx = site ? site.x : 0, sz = site ? site.z : 0;
    const ox = w.wrap(sx), oz = w.wrap(sz);
    if (homeTown) {
      // Hollowmere's lanes were built in its own frame around the origin
      lanes = lanes.map((l) => Object.assign({}, l, { a: [w.wrapDelta(sx, l.a[0]), w.wrapDelta(sz, l.a[1])], b: [w.wrapDelta(sx, l.b[0]), w.wrapDelta(sz, l.b[1])] }));
    } else {
      // site lanes come in world coordinates: move them into the same
      // site-local frame as the buildings before routing
      lanes = VaelwynSettlements.siteLanes(site).map((l) => ({
        id: l.id, width: l.width, back: !!l.back, surface: l.surface,
        a: [w.wrapDelta(sx, l.a[0]), w.wrapDelta(sz, l.a[1])],
        b: [w.wrapDelta(sx, l.b[0]), w.wrapDelta(sz, l.b[1])]
      }));
    }
    if (!lanes.length) return null;
    // Local copies sit on y = 0 so the collider height filter (top/base
    // around a walker's body) works in the site frame; doorways are also
    // measured on the original world objects for true world floor heights.
    const local = objs.map((o) => Object.assign({}, o, { x: w.wrapDelta(sx, o.x), z: w.wrapDelta(sz, o.z), y: 0 }));
    const buildings = local.filter((o) => o.kind === 'building' && !o.abandoned);
    if (!buildings.length) return null;
    const doors = {};
    for (const o of objs) {
      if (o.kind !== 'building' || o.abandoned) continue;
      const dw = P.doorInfo(o);
      if (dw) doors[o.id] = dw;
    }
    const cols = P.collidersFor({ objects: local });
    const cell = 8, grid = new Map();
    for (const c of cols) {
      if (c.top <= 0.5 || c.base > 1.5) continue;           // only what a walker must go round
      const rad = (c.type === 'cylinder' ? c.radius || 0.3 : Math.hypot(c.halfW, c.halfD)) + 0.6;
      const x0 = Math.floor((c.x - rad) / cell), x1 = Math.floor((c.x + rad) / cell);
      const z0 = Math.floor((c.z - rad) / cell), z1 = Math.floor((c.z + rad) / cell);
      for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
        const k = gx + ',' + gz;
        let a = grid.get(k);
        if (!a) grid.set(k, a = []);
        a.push(c);
      }
    }
    const avoid = I.laneObstacles(lanes, cols, 0, { body: INDOOR_BODY, pad: 0.15 });
    const blockedLeg = (a, b) => {
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(L / 0.12));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        if (indoorBlocked(grid, cell, a.x + dx * t, a.z + dz * t, INDOOR_BODY)) return true;
      }
      return false;
    };
    const blockedAt = (p) => !!indoorBlocked(grid, cell, p.x, p.z, INDOOR_BODY);
    return { ox, oz, lanes, buildings, doors, grid, cell, avoid, routeOpts: { avoid, blockedLeg, blockedAt }, homeTown };
  }
  function giveHome(rec, ind) {
    const I = VaelwynIndoors, w = S.world;
    if (!I || !rec || rec.travel || !I.HOMED_ROLES[rec.role]) return;
    const hx = w.wrapDelta(ind.ox, rec.home.x), hz = w.wrapDelta(ind.oz, rec.home.z);
    const npc = { role: rec.role, homeX: hx, homeZ: hz, siteId: ind.homeTown ? null : rec.siteId };
    const h = I.homeFor(npc, ind.buildings, 0, { lanes: ind.lanes, from: { x: hx, z: hz }, routeOpts: ind.routeOpts });
    const dw = h && h.building ? ind.doors[h.building.id] : null;
    if (!h || !h.door || !dw) return;
    // local door for routing; world doorway points and floor height for the NPC
    const door = Object.assign({}, h.door, { floorY: dw.floorY });
    const toW = (p) => ({ x: wrapX(ind.ox + p.x), z: wrapZ(ind.oz + p.z) });
    const insideW = { x: wrapX(dw.inside.x), z: wrapZ(dw.inside.z) };
    const sillW = { x: wrapX(dw.sill.x), z: wrapZ(dw.sill.z) };
    const outsideW = { x: wrapX(dw.outside.x), z: wrapZ(dw.outside.z) };
    const street = I.streetPoint(ind.lanes, door, 0);
    const H = {
      info: ind, building: h.building.id, door, insideW, sillW, outsideW,
      outPath: [insideW, sillW, outsideW, toW(street)],
      ph: 'out', path: null, i: 0, t: 0, cool: 5 + Math.random() * 12, stuck: 0, trip: 0
    };
    rec.homeDoor = H;
    // part of the population starts indoors and steps out a little later
    if (h.route && h.route.routed && Math.random() < 0.24) {
      H.ph = 'inside'; H.t = 2 + Math.random() * 9;
      rec.x = insideW.x; rec.z = insideW.z; rec.y = door.floorY;
      rec.tx = rec.x; rec.tz = rec.z; rec.state = 'idle';
      rec.home.x = outsideW.x; rec.home.z = outsideW.z;
      rec.root.setPosition(rec.x, rec.y, rec.z);
      rec.root.enabled = false;
    }
  }
  function startHome(rec) {
    const H = rec.homeDoor, I = VaelwynIndoors, w = S.world, ind = H.info;
    const q = { x: w.wrapDelta(ind.ox, rec.x), z: w.wrapDelta(ind.oz, rec.z) };
    const ent = I.enterRoute(ind.lanes, H.door, q, 0, ind.routeOpts);
    if (!ent.routed) { H.cool = 20; return false; }      // no lane path from here (other side of a wall): stay out
    H.path = ent.points.map((p) => ({ x: wrapX(ind.ox + p.x), z: wrapZ(ind.oz + p.z) }));
    H.i = 1; H.ph = 'toHome'; H.stuck = 0; H.trip = 0; H.retries = 0; H.esc = 0;
    H.bestD = Infinity; H.progT = 0;
    rec.state = 'walk'; rec.idleAlt = null;
    return H.path.length > 1;
  }
  function hideInside(rec, hold) {
    const H = rec.homeDoor;
    H.ph = 'inside'; H.t = hold; H.detour = null;
    rec.x = H.insideW.x; rec.z = H.insideW.z; rec.y = H.door.floorY;
    rec.tx = rec.x; rec.tz = rec.z; rec.state = 'idle';
    rec.root.setPosition(rec.x, rec.y, rec.z);
    rec.root.enabled = false;
  }
  let npcDoorChanged = false;
  function updateHome(rec, dt, pdist) {
    const H = rec.homeDoor, w = S.world;
    if ((H.ph === 'toHome' || H.ph === 'leaving') &&
        Math.hypot(deltaX(rec.x, H.sillW.x), deltaZ(rec.z, H.sillW.z)) < 2.8) {
      if (S.sealedDoors.has(H.building)) return;
      if (!S.openDoors.has(H.building)) {
        S.openDoors.add(H.building);
        S.npcDoors.set(H.building, { rec, sill: H.sillW });
        S.render.setDoor(H.building, true);
        npcDoorChanged = true;
      }
    }
    if (H.ph === 'inside') {
      H.t -= dt;
      if (H.t <= 0 && pdist < 85) {
        H.ph = 'leaving'; H.path = H.outPath; H.i = 1; H.stuck = 0; H.trip = 0; H.retries = 0; H.esc = 0;
        H.bestD = Infinity; H.progT = 0;
        rec.x = H.insideW.x; rec.z = H.insideW.z; rec.y = H.door.floorY;
        rec.yaw = H.door.rotation + 180;
        rec.root.enabled = true;
      }
      return;
    }
    const waypoint = H.path[H.i];
    if (!waypoint) { H.ph = 'out'; H.cool = 12 + Math.random() * 16; return; }
    if (H.detour) {
      // a short sidestep around a jamb or corner: walk there, then resume
      const dd = Math.hypot(deltaX(rec.x, H.detour.x), deltaZ(rec.z, H.detour.z));
      H.detour.t -= dt;
      if (dd <= 0.2 || H.detour.t <= 0) H.detour = null;
    }
    const target = H.detour || waypoint;
    const speed = 1.05 * (rec.speed || 1);
    const d = Math.hypot(deltaX(rec.x, target.x), deltaZ(rec.z, target.z));
    let moved = 0;
    if (d > 0.2) moved = moveLife(rec, target.x, target.z, speed, dt, INDOOR_BODY);
    H.trip += dt;
    if (moved < 1e-4 && d > 0.2) H.stuck += dt; else H.stuck = 0;
    // progress is what counts: sliding along a wall into a jamb can keep
    // `moved` above zero without getting any closer to the waypoint
    if (H.bestD === undefined || d < H.bestD - 0.15) { H.bestD = d; H.progT = 0; } else { H.progT += dt; }
    if (d <= 0.45) {
      H.stuck = 0; H.bestD = Infinity; H.progT = 0;
      if (H.detour) {
        H.detour = null;
      } else {
        H.i++; H.esc = 0;
        if (H.i >= H.path.length) {
          if (H.ph === 'toHome') { hideInside(rec, 12 + Math.random() * 24); return; }
          // back on the street by the door: resume ordinary life
          H.ph = 'out'; H.cool = 14 + Math.random() * 18;
          rec.state = 'idle'; rec.idleAlt = null; rec.stateT = 1.2 + Math.random() * 2.5;
          rec.y = w.height(rec.x, rec.z);
          rec.root.setPosition(rec.x, rec.y, rec.z);
          return;
        }
      }
    } else if (H.stuck > 1.4 || H.progT > 3.5) {
      // blocked mid-route (something moved into the way or was not in the
      // plan): never skip waypoints. First try a short sideways walk out of a
      // doorway jamb or corner, then re-plan from here, and if the way is
      // still shut give up the trip on the spot instead of teleporting home.
      H.stuck = 0; H.progT = 0;
      H.esc = (H.esc || 0) + 1;
      let escaped = false;
      if (H.esc <= 8) {
        // step off the straight line to the waypoint: of the clear directions
        // (shortest step first) take the one that still heads for the waypoint
        const wx = deltaX(rec.x, waypoint.x), wz = deltaZ(rec.z, waypoint.z), wl = Math.hypot(wx, wz) || 1;
        const ux = wx / wl, uz = wz / wl;
        const curSl = w.slope(rec.x, rec.z);
        const okStep = (px, pz) => {
          if (w.surface(px, pz) === 'water') return false;
          const sl = w.slope(px, pz);
          if (!(sl < 0.62 || (curSl >= 0.62 && sl <= curSl + 0.01))) return false;
          if (!npcBlocked(px, pz, rec.y, INDOOR_BODY)) return true;
          // a walker standing on a raised doorway floor can be boxed in by the
          // house walls: allow a step that is clear at the ground height there
          return !npcBlocked(px, pz, w.height(px, pz), INDOOR_BODY);
        };
        const dirs = [];
        for (let k = 0; k < 16; k++) {
          const a = k * Math.PI / 8, vx = Math.sin(a), vz = Math.cos(a);
          const fwd = vx * ux + vz * uz;
          if (fwd > 0.2) dirs.push({ vx, vz, fwd });      // forward half only
        }
        dirs.sort((a, b) => b.fwd - a.fwd);
        for (let e = 0; e < 9 && !escaped; e++) {
          const d = dirs[e];
          const vx = d ? d.vx : -ux, vz = d ? d.vz : -uz;   // last resort: straight back
          for (const r of [0.3, 0.2, 0.12]) {
            const px = wrapX(rec.x + vx * r), pz = wrapZ(rec.z + vz * r);
            if (okStep(px, pz) && okStep(wrapX(rec.x + vx * r * 0.5), wrapZ(rec.z + vz * r * 0.5))) {
              H.detour = { x: px, z: pz, t: 1.2 }; H.bestD = Infinity; escaped = true; break;
            }
          }
        }
      }
      if (!escaped) {
        H.retries = (H.retries || 0) + 1;
        const ind = H.info;
        let replanned = false;
        if (H.retries <= 2 && H.ph === 'toHome') {
          const q = { x: w.wrapDelta(ind.ox, rec.x), z: w.wrapDelta(ind.oz, rec.z) };
          const ent = VaelwynIndoors.enterRoute(ind.lanes, H.door, q, 0, ind.routeOpts);
          if (ent.routed && ent.points.length > 1) {
            H.path = ent.points.map((p) => ({ x: wrapX(ind.ox + p.x), z: wrapZ(ind.oz + p.z) }));
            H.i = 1; replanned = true;
            H.bestD = Infinity; H.progT = 0;
          }
        }
        if (!replanned) {
          const nearIn = Math.hypot(deltaX(rec.x, H.insideW.x), deltaZ(rec.z, H.insideW.z)) < 1.3;
          if (H.ph === 'leaving' && nearIn) {
            // only just outside the threshold: step back in for a moment
            hideInside(rec, 2 + Math.random() * 3);
            return;
          }
          H.ph = 'out'; H.cool = 10 + Math.random() * 12;
          rec.state = 'idle'; rec.idleAlt = null; rec.stateT = 1.5 + Math.random() * 2;
          rec.y = nearIn ? H.door.floorY : w.height(rec.x, rec.z);
          rec.root.setPosition(rec.x, rec.y, rec.z);
          return;
        }
      }
    }
    // safety valve: a route that cannot be finished in reasonable time
    if (H.trip > 100) {
      const nearDoor = Math.hypot(deltaX(rec.x, H.insideW.x), deltaZ(rec.z, H.insideW.z)) < 1.3;
      if (H.ph === 'toHome' && nearDoor) { hideInside(rec, 12 + Math.random() * 24); return; }
      H.ph = 'out'; H.cool = 30; rec.state = 'idle'; rec.idleAlt = null; rec.stateT = 1.5 + Math.random() * 2;
      rec.y = nearDoor ? H.door.floorY : w.height(rec.x, rec.z);
      rec.root.setPosition(rec.x, rec.y, rec.z);
      return;
    }
    // height: terrain outside, the floor slab in the doorway corridor (not
    // just any spot near the interior point, e.g. under a raised house)
    const gy = w.height(rec.x, rec.z);
    const dIn = Math.hypot(deltaX(rec.x, H.insideW.x), deltaZ(rec.z, H.insideW.z));
    const dOut = deltaX(rec.x, H.outsideW.x) * H.door.out.x + deltaZ(rec.z, H.outsideW.z) * H.door.out.z;
    const perp = Math.abs(deltaX(rec.x, H.outsideW.x) * H.door.out.z - deltaZ(rec.z, H.outsideW.z) * H.door.out.x);
    if (dIn < 1.5 && perp < 0.75 && dOut > -1.6) rec.y += ((H.door.floorY === undefined ? gy : H.door.floorY) - rec.y) * Math.min(1, dt * 6);
    else rec.y += (gy - rec.y) * Math.min(1, dt * 8);
    rec.root.setPosition(rec.x, rec.y, rec.z);
    rec.root.setEulerAngles(0, rec.yaw, 0);
    if (pdist < 80) updateNpcAnim(rec, dt, moved, speed);
  }

  function spawnChunkLife(cx, cz, key) {
    const w = S.world;
    const chunk = w.chunkData(cx, cz);
    let guardIndex = 0;
    for (const wall of chunk.objects) {
      if (wall.kind !== 'wall' || wall.gate || !['town', 'city', 'inner'].includes(wall.wallClass)) continue;
      const match = /wall-(\d+)$/.exec(wall.id);
      if (!match || Number(match[1]) % 5 !== 0) continue;
      const r = (wall.rotation || 0) * Math.PI / 180, inset = wall.thickness * 0.18;
      addNpc({
        role: 'guard', activity: 'wallWatch', model: 'knight', bank: 'npc', scale: 1,
        x: wall.x + Math.sin(r) * inset, z: wall.z + Math.cos(r) * inset, yaw: (wall.rotation || 0) - 90,
        wallTop: (wall.y || 0) + wall.height + 0.08, wallSite: wall.site
      }, key, 'wall-' + guardIndex++);
    }
    for (const yard of chunk.livestockYards || []) {
      const animals = VaelwynLife.planLivestock(yard, w.seed);
      if (lifeCount() + animals.length > MAX_LIFE) continue;
      animals.forEach((a, i) => addAnimal(a, key, i, false));
    }
    // settlement population from the markers whose centre lives in this chunk
    for (const m of chunk.markers) {
      // Hollowmere is inhabited by construction.
      const home = m.siteId === 'home-hollowmere' || m.id === 'home-hollowmere';
      if ((!m.safe && !home) || m.abandoned || m.ruin) continue;
      if (m.kind !== 'hamlet' && m.kind !== 'village' && m.kind !== 'town' && m.kind !== 'city' && m.kind !== 'inn') continue;
      const plan = VaelwynLife.planSettlement(Object.assign({}, m, { safe: home || m.safe, livestockYards: [] }), w.seed);
      const ind = siteIndoor(m);
      let idx = 0;
      for (const n of plan.npcs) {
        if (lifeCount() >= MAX_LIFE) break;
        const rec = addNpc(n, key, idx++);
        if (ind) giveHome(rec, ind);
      }
      idx = 0;
      for (const a of plan.animals) {
        if (lifeCount() >= MAX_LIFE) break;
        addAnimal(a, key, idx++, false);
      }
    }
    // grazing wildlife (deer, goats, fairies); wolves are spawned as enemies
    const wild = VaelwynWildSpawns.wildlife(w.seed, cx, cz, chunk.biome.id, VaelwynLife);
    let wi = 0;
    for (const a of wild.animals) {
      if (lifeCount() >= MAX_LIFE) break;
      const x = wrapX(chunk.x0 + a.ox), z = wrapZ(chunk.z0 + a.oz);
      if (!wildSpotOk(x, z)) continue;
      addAnimal(Object.assign({}, a, { x, z }), key, wi++, true);
    }
    // road companies, patrols, sellswords and warbands for this chunk
    spawnChunkEncounters(cx, cz, key, chunk);
  }

  function syncLife() {
    const active = S.world && S.world.active;
    if (!active) return;
    for (const list of [S.npcs, S.animals]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const rec = list[i];
        if (active.has(rec.chunk)) continue;
        rec.root.__dead = true;
        rec.root.destroy();
        list.splice(i, 1);
      }
    }
    for (const key of Array.from(S.lifeChunks)) if (!active.has(key)) S.lifeChunks.delete(key);
    for (const a of active.values()) {
      const key = a.cx + ',' + a.cz;
      if (S.lifeChunks.has(key)) continue;
      S.lifeChunks.add(key);
      spawnChunkLife(a.cx, a.cz, key);
    }
  }

  function rebuildLife() {
    for (const rec of S.npcs.concat(S.animals)) {
      rec.root.__dead = true;
      rec.root.destroy();
    }
    S.npcs = [];
    S.animals = [];
    S.lifeChunks = new Set();
    if (S.enemyShots) for (const s of S.enemyShots) if (s.e) s.e.destroy();
    S.enemyShots = [];
  }

  function turnRec(rec, wantYaw, dt, k) {
    let d = wantYaw - rec.yaw;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    rec.yaw += d * Math.min(1, dt * k);
  }
  function moveLife(rec, tx, tz, speed, dt, radius, faceMove) {
    const w = S.world;
    if (rec.yard) {
      const y = rec.yard;
      tx = wrapX(y.x + clamp(deltaX(y.x, tx), -y.hx, y.hx));
      tz = wrapZ(y.z + clamp(deltaZ(y.z, tz), -y.hz, y.hz));
    }
    const dx = deltaX(rec.x, tx), dz = deltaZ(rec.z, tz);
    const len = Math.hypot(dx, dz);
    if (len < 0.25) return 0;
    const step = Math.min(speed * dt, len);
    const ux = dx / len, uz = dz / len;
    let nx = wrapX(rec.x + ux * step), nz = wrapZ(rec.z + uz * step);
    const gy = rec.y;
    const okAt = (px, pz) => {
      if (npcBlocked(px, pz, gy, radius) || w.surface(px, pz) === 'water') return false;
      const sl = w.slope(px, pz);
      if (sl < 0.62) return true;
      // already standing on ground steeper than the limit: allow a step to
      // ground no steeper than here so the walker can get back to gentler land
      const cur = w.slope(rec.x, rec.z);
      return cur >= 0.62 && sl <= cur + 0.01;
    };
    if (!okAt(nx, nz)) {
      if (okAt(nx, rec.z)) nz = rec.z;
      else if (okAt(rec.x, nz)) nx = rec.x;
      else return 0;
    }
    const ox = rec.x, oz = rec.z;
    rec.x = nx; rec.z = nz;
    const moved = Math.hypot(deltaX(ox, nx), deltaZ(oz, nz));
    if (faceMove !== false && moved > 0.0001) turnRec(rec, Math.atan2(ux, uz) * 180 / Math.PI, dt, 7);
    return moved;
  }
  function setRigBase(rec, clip, rate) {
    if (!clip) return;
    if (rec.bank === 'ual') {
      if (!rec.modelRoot || !ANIM.bank) return;
      animSetBase(animState(rec.modelRoot), clip, rate || 1);
    } else if (rec.bank === 'npc' && rec.st) {
      npcSetBase(rec.st, clip, rate || 1);
    }
  }
  function rigOneShot(rec, clip, dur, rate) {
    if (!clip) return false;
    if (rec.bank === 'ual') {
      if (!rec.modelRoot || !ANIM.bank || !ANIM.bank.clips[clip]) return false;
      animOneShot(animState(rec.modelRoot), clip, dur, rate || 1);
      return true;
    }
    if (rec.bank === 'npc' && rec.st && npcHasClip(rec.st.bank, clip)) {
      return npcOneShot(rec.st, clip, dur, rate || 1);
    }
    return false;
  }
  function stepRig(rec, dt) {
    if (rec.bank === 'ual') {
      if (!rec.modelRoot || !ANIM.bank) return;
      const st = animState(rec.modelRoot);
      st.t += dt * st.rate;
      st.prevT += dt * st.rate;
      animStep(st, dt);
    } else if (rec.bank === 'npc' && rec.st) {
      rec.st.t += dt * rec.st.rate;
      rec.st.prevT += dt * rec.st.rate;
      npcStep(rec.st, dt);
    }
  }

  function updateFairy(rec, dt) {
    const w = S.world;
    rec.stateT -= dt;
    if (rec.stateT <= 0) {
      rec.stateT = 2.5 + Math.random() * 4;
      const a = Math.random() * Math.PI * 2, rr = 1.5 + Math.random() * (rec.wander || 9);
      rec.tx = wrapX(rec.home.x + Math.cos(a) * rr);
      rec.tz = wrapZ(rec.home.z + Math.sin(a) * rr);
      rec.state = Math.random() < 0.3 ? 'hover' : 'fly';
    }
    if (rec.state === 'fly') {
      moveLife(rec, rec.tx, rec.tz, 1.15 * (rec.speed || 1), dt, 0.15, false);
      const d = Math.hypot(deltaX(rec.x, rec.tx), deltaZ(rec.z, rec.tz));
      if (d < 0.8) { rec.state = 'hover'; rec.stateT = 2 + Math.random() * 3; }
      turnRec(rec, Math.atan2(deltaX(rec.x, rec.tx), deltaZ(rec.z, rec.tz)) * 180 / Math.PI, dt, 5);
    } else {
      const pp = S.player.position;
      if (tdist(rec.x, rec.z, pp.x, pp.z) < 6) {
        turnRec(rec, Math.atan2(deltaX(rec.x, pp.x), deltaZ(rec.z, pp.z)) * 180 / Math.PI, dt, 3);
      }
    }
    rec.y = w.height(rec.x, rec.z);
    rec.t = (rec.t || 0) + dt;
    const bob = 1.15 + Math.sin(rec.t * 2.4) * 0.18;
    rec.root.setPosition(rec.x, rec.y + bob, rec.z);
    rec.root.setEulerAngles(0, rec.yaw, 0);
    if (rec.ready && rec.st) {
      const bank = rec.st.bank;
      const base = rec.state === 'fly'
        ? npcPickClip(bank, ['fly_forward', 'hover', 'idle'], 'idle')
        : npcPickClip(bank, ['hover', 'idle'], 'idle');
      setRigBase(rec, base, rec.state === 'fly' ? 1.2 : 1);
      if (rec.state === 'hover' && npcHasClip(bank, 'sprinkle') && Math.random() < dt * 0.22) {
        rigOneShot(rec, 'sprinkle', 1.1, 1);
      }
      stepRig(rec, dt);
    }
  }

  function updateNpcAnim(rec, dt, moved, speed) {
    if (!rec.ready) return;
    if (rec.bank === 'ual' && (!rec.modelRoot || !ANIM.bank)) return;
    if (rec.bank === 'npc' && !rec.st) return;
    const bank = rec.bank === 'npc' ? rec.st.bank : null;
    const moving = moved > 0.001;
    let base = null, rate = 1;

    if (rec.bank === 'ual') {
      if (moving) {
        base = speed > 2.9 ? 'Jog_Fwd_Loop' : 'Walk_Loop';
        rate = clamp(speed / (base === 'Jog_Fwd_Loop' ? 4.0 : 1.5), 0.8, 1.45);
      } else if (rec.state === 'sit') {
        base = 'Sitting_Idle_Loop';
      } else {
        if (!rec.idleAlt) rec.idleAlt = rec.activity === 'adventurer' ? 'Idle_FoldArms_Loop' : 'Idle_Loop';
        base = rec.idleAlt;
      }
    } else if (bank) {
      if (moving) {
        if (rec.activity === 'patrol' && speed > 1.25 && npcHasClip(bank, 'jog')) {
          base = 'jog'; rate = clamp(speed / 2.4, 0.8, 1.3);
        } else {
          base = npcPickClip(bank, ['walk', 'walk_elegant', 'idle'], 'walk');
          rate = clamp(speed / 1.35, 0.75, 1.5);
        }
      } else if (rec.state === 'sit' && npcHasClip(bank, 'sit')) {
        base = 'sit';
      } else if (rec.role === 'guard') {
        base = npcPickClip(bank, ['combat_idle', 'idle'], 'idle');
      } else {
        if (rec.idleT <= 0 || !rec.pickAlt) {
          rec.idleT = 5 + Math.random() * 6;
          const alts = rec.activity === 'trade'
            ? ['idle', 'happy_idle', 'sad_idle']
            : rec.activity === 'talk' ? ['idle', 'happy_idle', 'sad_idle', 'combat_idle'] : ['idle', 'happy_idle', 'sad_idle'];
          rec.pickAlt = alts.filter((n) => npcHasClip(bank, n));
        }
        if (rec.pickAlt.length) {
          const step = Math.floor((5 - Math.min(5, rec.idleT)) / 2.5);
          base = rec.pickAlt[((step % rec.pickAlt.length) + rec.pickAlt.length) % rec.pickAlt.length];
        }
      }
      if (!base) base = npcPickClip(bank, ['idle', 'walk'], 'idle');
    }
    if (base) setRigBase(rec, base, rate);

    // occupation gesture (speaking, hammering, tending, saluting)
    if (!moving && rec.state !== 'sit' && rec.gestT <= 0) {
      const forge = rec.activity === 'forge';
      rec.gestT = (forge ? 1.3 : 4.5) + Math.random() * 4.5;
      let pool;
      if (forge) pool = ['push', 'throw', 'kick'];
      else if (rec.activity === 'farm') pool = ['push', 'fishing_cast', 'throw', 'row'];
      else if (rec.activity === 'patrol') pool = ['salute', 'point_cast'];
      else if (rec.activity === 'talk' || rec.activity === 'trade') pool = ['point_cast', 'salute', 'happy_idle'];
      else if (rec.bank === 'ual') pool = ['Interact'];
      else pool = ['point_cast', 'happy_idle', 'sad_idle'];
      const ok = (n) => (rec.bank === 'ual' ? !!(ANIM.bank && ANIM.bank.clips[n]) : !!(bank && npcHasClip(bank, n)));
      const avail = pool.filter(ok);
      if (avail.length) {
        const clip = avail[Math.floor(Math.random() * avail.length)];
        rigOneShot(rec, clip, forge ? 0.85 : undefined, forge ? 1.25 : 1);
      }
    }
    stepRig(rec, dt);
  }

  function retireTraveller(rec) {
    const leader = rec.travel && rec.travel.leader ? rec.travel.leader : rec;
    const tr = leader.travel;
    const members = [leader].concat(tr && tr.followers ? tr.followers : []);
    for (const member of members) {
      const i = S.npcs.indexOf(member);
      if (i >= 0) S.npcs.splice(i, 1);
      if (member.root) { member.root.__dead = true; member.root.destroy(); }
      member.travel = null;
    }
    for (let i = S.animals.length - 1; i >= 0; i--) {
      const animal = S.animals[i];
      if (animal.followRec !== leader) continue;
      S.animals.splice(i, 1);
      if (animal.root) { animal.root.__dead = true; animal.root.destroy(); }
    }
  }

  // Patrols turn at their bounds; caravans complete one leg and then leave.
  function travelAdvance(tr) {
    tr.dwell = 0;
    tr.stuckT = 0;
    const next = VaelwynEncounters.nextRouteLeg(tr.route, tr.leg, tr.dir, tr.kind === 'patrol');
    if (!next) return false;
    tr.leg = next.leg; tr.dir = next.dir;
    return true;
  }

  // Travellers, merchant caravans, adventurer companies, pilgrim groups and
  // road patrols: the leader walks its road route (between settlements, or out
  // and back on patrol), pauses at the ends, and the rest of the company holds
  // formation behind it, quickening their pace to catch up when they lag.
  function updateTraveller(rec, dt, pp) {
    const w = S.world, E = VaelwynEncounters, tr = rec.travel;
    const pdist = Math.hypot(deltaX(rec.x, pp.x), deltaZ(rec.z, pp.z));
    let moved = 0, speed = 0;
    if (tr.leader) {
      const L = tr.leader;
      const target = E.formationPoint(L.x, L.z, L.yaw, tr.follow, w.size);
      const d = Math.hypot(deltaX(rec.x, target.x), deltaZ(rec.z, target.z));
      if (d > 0.55) {
        speed = Math.max(0.9, tr.speed) * E.followSpeed(d);
        moved = moveLife(rec, target.x, target.z, speed, dt, 0.36);
        // wedged behind a fence, gate or wall: wait a moment, then step free into the slot
        if (moved < 0.02 && d > 1.6) tr.stuckT = (tr.stuckT || 0) + dt; else tr.stuckT = 0;
        if (tr.stuckT > 1.6 || d > 26) {
          const sp = settleSpot(target.x, target.z, 0.36);
          rec.x = sp.x; rec.z = sp.z; rec.y = w.height(sp.x, sp.z);
          tr.stuckT = 0;
        }
      } else {
        tr.stuckT = 0;
        turnRec(rec, L.yaw, dt, 3);                 // stand at ease, facing the company's way
      }
      rec.state = moved > 0.001 ? 'walk' : 'idle';
    } else {
      const route = tr.route;
      if (tr.dwell > 0) {
        tr.dwell -= dt;
        if (pdist < 9) turnRec(rec, Math.atan2(deltaX(rec.x, pp.x), deltaZ(rec.z, pp.z)) * 180 / Math.PI, dt, 2.2);
        if (tr.dwell <= 0 && !travelAdvance(tr)) { retireTraveller(rec); return; }
      } else {
        const wp = route[tr.leg];
        const d = Math.hypot(deltaX(rec.x, wp.x), deltaZ(rec.z, wp.z));
        if (d < 1.0) {
          if (wp.pause > 0) tr.dwell = wp.pause; else if (!travelAdvance(tr)) { retireTraveller(rec); return; }
        } else {
          speed = tr.speed;
          moved = moveLife(rec, wp.x, wp.z, speed, dt, 0.38);
          // stalled at a gate, bridge or wall: wait a moment, then take the next leg
          tr.stuckT += dt;
          if (tr.stuckT >= 2.2) {
            if (Math.hypot(deltaX(rec.x, tr.rx), deltaZ(rec.z, tr.rz)) < 0.7) travelAdvance(tr);
            tr.rx = rec.x; tr.rz = rec.z; tr.stuckT = 0;
          }
        }
      }
      rec.state = moved > 0.001 ? 'walk' : 'idle';
    }
    rec.y = w.height(rec.x, rec.z);
    rec.root.setPosition(rec.x, rec.y, rec.z);
    rec.root.setEulerAngles(0, rec.yaw, 0);
    if (pdist < 80) updateNpcAnim(rec, dt, moved, speed);
  }

  function updateNpcRecord(rec, dt, pp) {
    const w = S.world;
    const pdist = Math.hypot(deltaX(rec.x, pp.x), deltaZ(rec.z, pp.z));
    if (pdist > 92) {
      if (rec.root.enabled) rec.root.enabled = false;
      return;
    }
    // residents hidden indoors stay hidden when the player walks back into range
    if (!rec.root.enabled && !(rec.homeDoor && rec.homeDoor.ph === 'inside')) rec.root.enabled = true;

    if (rec.activity === 'wallWatch') {
      if (pdist < 45 && Math.abs(pp.y - rec.y) < 12) {
        turnRec(rec, Math.atan2(deltaX(rec.x, pp.x), deltaZ(rec.z, pp.z)) * 180 / Math.PI, dt, 3);
        rec.root.setEulerAngles(0, rec.yaw, 0);
      }
      updateNpcAnim(rec, dt, 0, 0);
      return;
    }
    if (rec.activity === 'fairy') { updateFairy(rec, dt); return; }
    if (rec.travel) { updateTraveller(rec, dt, pp); return; }
    if (rec.homeDoor) {
      const hd = rec.homeDoor;
      if (hd.ph !== 'out') { updateHome(rec, dt, pdist); return; }
      hd.cool -= dt;
    }
    rec.stateT -= dt;
    rec.gestT -= dt;
    rec.idleT -= dt;

    const A = rec.activity;
    const stayPut = A === 'forge' || A === 'talk' || A === 'trade';
    let moved = 0, speed = 0;

    if (rec.state === 'walk') {
      speed = (A === 'patrol' ? 1.5 : A === 'adventurer' ? 1.25 : A === 'farm' ? 1.15 : 1.0) * (rec.speed || 1);
      moved = moveLife(rec, rec.tx, rec.tz, speed, dt, 0.38);
      const d = Math.hypot(deltaX(rec.x, rec.tx), deltaZ(rec.z, rec.tz));
      if (d < 0.75 || rec.stateT <= 0) {
        rec.state = 'idle'; rec.idleAlt = null;
        rec.stateT = 1.8 + Math.random() * 4.5;
        if (A === 'stroll' && rec.st && npcHasClip(rec.st.bank, 'sit') && Math.random() < 0.16) {
          rec.state = 'sit'; rec.stateT = 4.5 + Math.random() * 5;
        }
      }
    } else if (rec.state === 'sit') {
      if (pdist < 5.5) turnRec(rec, Math.atan2(deltaX(rec.x, pp.x), deltaZ(rec.z, pp.z)) * 180 / Math.PI, dt, 3);
      if (rec.stateT <= 0) { rec.state = 'idle'; rec.idleAlt = null; rec.stateT = 1 + Math.random() * 2; }
    } else {
      if (pdist < 5.5 && A !== 'forge') {
        turnRec(rec, Math.atan2(deltaX(rec.x, pp.x), deltaZ(rec.z, pp.z)) * 180 / Math.PI, dt, 3.5);
      }
      if (rec.stateT <= 0) {
        rec.idleAlt = null;
        // now and then a resident heads home along the lanes and steps inside
        if (rec.homeDoor && rec.homeDoor.cool <= 0 && pdist < 60 && Math.random() < 0.5 && startHome(rec)) return;
        const roll = Math.random();
        if (stayPut) {
          if (roll < 0.38) {
            const a = Math.random() * Math.PI * 2, rr = 0.5 + Math.random() * 2.2;
            rec.tx = wrapX(rec.home.x + Math.cos(a) * rr);
            rec.tz = wrapZ(rec.home.z + Math.sin(a) * rr);
            rec.state = 'walk'; rec.stateT = 6;
          } else {
            rec.state = 'idle'; rec.stateT = 3 + Math.random() * 5;
          }
        } else {
          const patrol = A === 'patrol' && rec.site;
          const cx = patrol ? rec.site.x : rec.home.x;
          const cz = patrol ? rec.site.z : rec.home.z;
          const maxR = patrol ? rec.site.r * 0.78 : rec.wander;
          const minR = patrol ? rec.site.r * 0.28 : 1.5;
          const a = Math.random() * Math.PI * 2;
          const rr = minR + Math.random() * Math.max(1, maxR - minR);
          let tx = cx + Math.cos(a) * rr, tz = cz + Math.sin(a) * rr;
          if (rec.site) {
            const ddx = tx - rec.site.x, ddz = tz - rec.site.z;
            const dl = Math.hypot(ddx, ddz) || 1;
            const cap = rec.site.r * 0.9;
            if (dl > cap) { tx = rec.site.x + ddx / dl * cap; tz = rec.site.z + ddz / dl * cap; }
          }
          rec.tx = wrapX(tx); rec.tz = wrapZ(tz);
          rec.state = 'walk'; rec.stateT = 14;
        }
      }
    }

    rec.y = w.height(rec.x, rec.z);
    rec.root.setPosition(rec.x, rec.y, rec.z);
    rec.root.setEulerAngles(0, rec.yaw, 0);
    if (pdist < 80) updateNpcAnim(rec, dt, moved, speed);
  }

  function updateAnimalRecord(rec, dt, pp) {
    const w = S.world;
    const pdist = Math.hypot(deltaX(rec.x, pp.x), deltaZ(rec.z, pp.z));
    if (pdist > 92) {
      if (rec.root.enabled) rec.root.enabled = false;
      return;
    }
    if (rec.ridden) return;
    if (!rec.root.enabled) rec.root.enabled = true;
    if (rec.role === 'fairy' || rec.species === 'fairy') { updateFairy(rec, dt); return; }

    const K = ANIMAL_KINDS[rec.species] || ANIMAL_KINDS.cow;
    rec.stateT -= dt;
    rec.fleeCd = Math.max(0, (rec.fleeCd || 0) - dt);
    let moved = 0, speed = 0;

    if (rec.followRec) {
      // pack horse: plods along in formation behind its merchant
      const L = rec.followRec;
      const target = VaelwynEncounters.formationPoint(L.x, L.z, L.yaw, rec.followOff, w.size);
      const d = Math.hypot(deltaX(rec.x, target.x), deltaZ(rec.z, target.z));
      if (d > 1.1) {
        speed = d > 7 ? K.run : d > 2.6 ? K.trot : K.walk;
        moved = moveLife(rec, target.x, target.z, speed, dt, K.radius);
        rec.state = 'walk';
      } else {
        turnRec(rec, L.yaw, dt, 3);
        rec.state = 'idle'; rec.idleVariant = 'look';
      }
      if (d > 24) { rec.x = target.x; rec.z = target.z; }
    } else {
      const fleeR = K.fleeR || 0;
      if (fleeR > 0 && pdist < fleeR && rec.state !== 'flee' && rec.fleeCd <= 0) {
        let ax = deltaX(pp.x, rec.x), az = deltaZ(pp.z, rec.z);
        const al = Math.hypot(ax, az) || 1;
        ax /= al; az /= al;
        const dist = rec.wild ? 11 : 6;
        rec.tx = wrapX(rec.x + ax * dist);
        rec.tz = wrapZ(rec.z + az * dist);
        rec.state = 'flee';
        rec.stateT = 1.4 + Math.random() * 0.9;
        rec.fleeCd = 3.5;
      }

      if (rec.state === 'walk') {
        speed = rec.trot ? K.trot : K.walk;
        moved = moveLife(rec, rec.tx, rec.tz, speed, dt, K.radius);
        const d = Math.hypot(deltaX(rec.x, rec.tx), deltaZ(rec.z, rec.tz));
        if (d < 0.6 || rec.stateT <= 0) {
          rec.state = 'idle';
          rec.idleVariant = Math.random() < (K.graze || 0.5) ? 'graze' : (Math.random() < 0.14 ? 'rest' : 'look');
          rec.stateT = rec.idleVariant === 'rest' ? 5 + Math.random() * 6 : 1.8 + Math.random() * 4;
        }
      } else if (rec.state === 'flee') {
        speed = K.flee || K.run;
        moved = moveLife(rec, rec.tx, rec.tz, speed, dt, K.radius);
        const d = Math.hypot(deltaX(rec.x, rec.tx), deltaZ(rec.z, rec.tz));
        if (rec.stateT <= 0 || d < 0.8) {
          rec.state = 'idle'; rec.idleVariant = 'look';
          rec.stateT = 1.2 + Math.random() * 2.2;
        }
      } else {
        if (!rec.idleVariant) rec.idleVariant = Math.random() < (K.graze || 0.5) ? 'graze' : 'look';
        if (rec.stateT <= 0) {
          const roll = Math.random();
          if (roll < 0.58) {
            const rr = 1.5 + Math.random() * (rec.wanderR || 5);
            const a = Math.random() * Math.PI * 2;
            rec.tx = wrapX(rec.home.x + Math.cos(a) * rr);
            rec.tz = wrapZ(rec.home.z + Math.sin(a) * rr);
            rec.trot = Math.random() < 0.22;
            rec.state = 'walk'; rec.stateT = 9;
          } else {
            rec.idleVariant = roll < 0.8 ? 'look' : (roll < 0.92 ? 'rest' : 'graze');
            rec.stateT = rec.idleVariant === 'rest' ? 5 + Math.random() * 6 : 2 + Math.random() * 4;
          }
        }
      }
    }

    rec.y = w.height(rec.x, rec.z);
    rec.root.setPosition(rec.x, rec.y, rec.z);
    rec.root.setEulerAngles(0, rec.yaw, 0);

    if (rec.ready && rec.st && pdist < 80) {
      const bank = rec.st.bank;
      const moving = moved > 0.001;
      let base, rate = 1;
      if (moving || rec.state === 'flee') {
        const sp = speed || K.walk;
        if (sp >= (K.trot || 1.6) * 1.28) {
          base = npcPickClip(bank, ['run', 'gallop', 'trot', 'walk'], 'walk');
          rate = clamp(sp / (K.run || 3), 0.85, 1.35);
        } else if (sp >= (K.walk || 0.6) * 1.4) {
          base = npcPickClip(bank, ['trot', 'run', 'walk'], 'walk');
          rate = clamp(sp / (K.trot || 1.6), 0.85, 1.35);
        } else {
          base = npcPickClip(bank, ['walk', 'trot'], 'walk');
          rate = clamp(sp / (K.walk || 0.6), 0.85, 1.4);
        }
      } else if (rec.idleVariant === 'rest') {
        base = npcPickClip(bank, ['lie', 'sit', 'sleep', 'idle'], 'idle');
      } else if (rec.idleVariant === 'graze') {
        if (rec.species === 'rooster') {
          base = npcPickClip(bank, rec.grazeFlip ? ['peck', 'idle'] : ['idle', 'peck'], 'idle');
          if (Math.random() < dt * 0.25) rec.grazeFlip = !rec.grazeFlip;
        } else {
          base = npcPickClip(bank, ['eat', 'idle'], 'idle');
        }
      } else {
        base = npcPickClip(bank, ['idle', 'eat'], 'idle');
      }
      if (base) setRigBase(rec, base, rate);
      if (!moving && rec.idleVariant !== 'rest') {
        if (rec.species === 'rooster' && rec.idleVariant === 'look' && Math.random() < dt * 0.08) {
          rigOneShot(rec, 'crow', 1.1, 1);
        } else if (rec.species !== 'rooster' && npcHasClip(bank, 'toss_head') && Math.random() < dt * 0.045) {
          rigOneShot(rec, 'toss_head', 1.0, 1);
        }
      }
      stepRig(rec, dt);
    }
  }

  function updateLife(dt) {
    if (!S.world || !S.player) return;
    const pp = S.player.position;
    for (let i = 0; i < S.npcs.length; i++) updateNpcRecord(S.npcs[i], dt, pp);
    for (let i = 0; i < S.animals.length; i++) updateAnimalRecord(S.animals[i], dt, pp);
    for (const [id, door] of S.npcDoors) {
      const near = (x, z) => Math.hypot(deltaX(x, door.sill.x), deltaZ(z, door.sill.z)) < 3.8;
      if ((!door.rec.root.__dead && near(door.rec.x, door.rec.z)) || near(pp.x, pp.z)) continue;
      S.npcDoors.delete(id); S.openDoors.delete(id);
      S.render.setDoor(id, false); npcDoorChanged = true;
    }
    if (npcDoorChanged) { npcDoorChanged = false; refreshColliders(); }
  }

  const testSummons = [];
  let testSummonSeq = 0;
  const TEST_ANIMALS = [
    ['cow', 'hp_cow'], ['cow', 'sw_cow'], ['sheep', 'hp_sheep'], ['sheep', 'sw_sheep'],
    ['pig', 'hp_pig'], ['pig', 'sw_pig'], ['goat', 'sw_goat'], ['rooster', 'rooster'],
    ['dog', 'hp_dog'], ['horse', 'hp_horse'], ['horse', 'horse'], ['stag', 'stag'], ['fairy', 'fairy']
  ];
  function testEntityCatalogue() {
    const out = [{ id: 'building:house', label: 'House · assembled building', category: 'Buildings' }];
    [...new Set([...Object.keys(templates), ...VaelwynRender.INTERIOR_ASSETS])].sort().forEach((name) => out.push({ id: 'prop:' + name, label: name, category: 'World props' }));
    Object.keys(VaelwynLife.ENEMY_TYPES).sort().forEach((name) => out.push({ id: 'enemy:' + name, label: VaelwynLife.ENEMY_TYPES[name].label, category: 'Enemies' }));
    Object.keys(VaelwynLife.NPC_ROLES).sort().forEach((name) => out.push({ id: 'npc:' + name, label: name.replace(/_/g, ' '), category: 'NPCs' }));
    TEST_ANIMALS.forEach(([species, model]) => out.push({ id: 'animal:' + species + ':' + model, label: species + ' · ' + model, category: 'Animals' }));
    return out;
  }
  function testSummonPosition() {
    const p = S.player.position, a = S.yaw * Math.PI / 180;
    return settleSpot(wrapX(p.x - Math.sin(a) * 8), wrapZ(p.z - Math.cos(a) * 8), 0.6);
  }
  function clearTestEntitySummons() {
    for (const item of testSummons.splice(0)) {
      const rec = item.record;
      if (rec && rec.root) { rec.dead = true; rec.root.__dead = true; rec.root.destroy(); }
      else if (item.root) { item.root.__dead = true; item.root.destroy(); }
      if (item.kind === 'enemy') { const i = S.enemies.indexOf(rec); if (i >= 0) S.enemies.splice(i, 1); }
      else if (item.kind === 'npc') { const i = S.npcs.indexOf(rec); if (i >= 0) S.npcs.splice(i, 1); }
      else if (item.kind === 'animal') { const i = S.animals.indexOf(rec); if (i >= 0) S.animals.splice(i, 1); }
    }
    S.hudDirty = true;
    return true;
  }
  function summonTestEntity(id) {
    if (!S.ready || !S.world || !S.player || !S.app || !new URLSearchParams(location.search).has('test') || new URLSearchParams(location.search).get('test') !== '1') return false;
    if (testSummons.length >= 50) return false;
    const desc = testEntityCatalogue().find((item) => item.id === id);
    if (!desc) return false;
    const pos = testSummonPosition(), x = pos.x, z = pos.z, seq = ++testSummonSeq;
    const chunkKey = Math.floor(x / S.world.chunkSize) + ',' + Math.floor(z / S.world.chunkSize);
    if (id === 'building:house') {
      const design = { id: 'test-house-' + seq, width: 5.7, depth: 4.8, storeys: 1, abandoned: false };
      const placeHouse = () => {
        const root = VaelwynRender.buildHouse(pc, S.app, templates, design, true);
        root.name = design.id;
        root.setPosition(x, S.world.height(x, z), z);
        root.setEulerAngles(0, S.yaw + 180, 0);
        S.app.root.addChild(root);
        return root;
      };
      const item = { kind: 'prop', root: placeHouse() };
      testSummons.push(item);
      loadInteriorAssets().then(() => {
        if (!testSummons.includes(item)) return;
        item.root.destroy();
        item.root = placeHouse();
      });
    } else if (id.indexOf('prop:') === 0) {
      const name = id.slice(5);
      const placeProp = () => {
        const source = templates[name];
        if (!source) return null;
        const root = source.clone();
        root.name = 'test-' + name + '-' + seq;
        root.enabled = true;
        root.setPosition(x, S.world.height(x, z), z);
        root.setEulerAngles(0, S.yaw + 180, 0);
        S.app.root.addChild(root);
        return root;
      };
      if (!templates[name] && VaelwynRender.INTERIOR_ASSETS.includes(name)) {
        const item = { kind: 'prop', root: null };
        testSummons.push(item);
        loadInteriorAssets().then(() => { if (testSummons.includes(item)) item.root = placeProp(); });
      } else {
        const root = placeProp();
        if (!root) return false;
        testSummons.push({ kind: 'prop', root });
      }
    } else if (id.indexOf('enemy:') === 0) {
      const rec = makeEnemy(id.slice(6), x, z, { id: 'test-' + seq, chunk: chunkKey });
      if (!rec) return false;
      testSummons.push({ kind: 'enemy', record: rec });
    } else if (id.indexOf('npc:') === 0) {
      const roleName = id.slice(4), role = VaelwynLife.NPC_ROLES[roleName];
      if (!role) return false;
      const bank = role.bank || (/^(male|female)_/.test(role.model) ? 'ual' : 'npc');
      const plan = Object.assign({}, role, { role: roleName, model: role.model, bank, x, z, yaw: S.yaw + 180 });
      const rec = addNpc(plan, chunkKey, seq);
      if (!rec) return false;
      testSummons.push({ kind: 'npc', record: rec });
    } else if (id.indexOf('animal:') === 0) {
      const parts = id.split(':'), species = parts[1], model = parts[2];
      if (!ANIMAL_KINDS[species] || !TEST_ANIMALS.some((a) => a[0] === species && a[1] === model)) return false;
      const rec = addAnimal({ species, model, role: species === 'fairy' ? 'fairy' : 'farm', x, z, yaw: S.yaw + 180 }, chunkKey, seq, false);
      if (!rec) return false;
      testSummons.push({ kind: 'animal', record: rec });
    }
    return testSummons.length;
  }

  function clearMount(silent) {
    const mount = S.mount;
    if (!mount) return false;
    S.mount = null;
    if (mount.source) { const a = mount.source; a.ridden = false; a.x = S.player.position.x; a.z = S.player.position.z; a.y = S.world.height(a.x,a.z); a.root.setPosition(a.x,a.y,a.z); a.root.enabled = true; }
    if (mount.horseRoot) mount.horseRoot.__dead = true;
    if (mount.root) { mount.root.__dead = true; mount.root.destroy(); }
    if (S.player) { S.player.radius = 0.38; refreshEyeHeight(); }
    if (!silent) toast(t('toast.mountOff'), 1600);
    S.hudDirty = true;
    return true;
  }

  function toggleMount(type) {
    if (!S.ready || S.screen !== '__game' || S.panel || S.optionsInGame || S.editing) return false;
    const ride = Mounts.get(type);
    if (!ride) return false;
    if (S.mount && S.mount.type === type) return clearMount(false);
    if (type === 'carriage' && !templates.sw_cart) {
      toast(t('toast.mountCartUnavailable'), 2200);
      return false;
    }
    if (S.mount) clearMount(true);
    if (S.flight) endFlight(false);

    const root = new pc.Entity('ride-' + type, S.app);
    root.setPosition(S.player.position.x, S.player.position.y, S.player.position.z);
    root.setEulerAngles(0, S.yaw + 180, 0);
    S.app.root.addChild(root);
    const horseRoot = new pc.Entity('ride-horse', S.app);
    horseRoot.setLocalPosition(0, 0, ride.horseZ);
    root.addChild(horseRoot);
    let cartRoot = null;
    if (type === 'carriage') {
      cartRoot = templates.sw_cart.clone();
      cartRoot.name = 'ride-cart';
      cartRoot.enabled = true;
      cartRoot.setLocalPosition(0, 0, ride.cartZ);
      root.addChild(cartRoot);
      cartRoot.syncHierarchy();
    }
    const mount = S.mount = { type, root, horseRoot, cartRoot, st: null, ready: false };
    attachRig(horseRoot, 'horse', 'npc', (ent, asset, bank) => {
      if (!ent || S.mount !== mount) { if (ent) ent.destroy(); return; }
      mount.horse = ent;
      mount.st = npcBankState(ent, bank);
      npcSetBase(mount.st, 'idle', 1);
      mount.ready = true;
    });
    refreshEyeHeight();
    S.player.radius = ride.radius;
    toast(t(type === 'horse' ? 'toast.mountHorse' : 'toast.mountCarriage'), 2800);
    S.hudDirty = true;
    return true;
  }

  // Wall wards turn travellers back when they cross a defended crest.
  // Normal gate passage remains open.
  function checkWallWard(before) {
    const p = S.player.position, w = S.world;
    if (!w || typeof VaelwynWallMesh === 'undefined' || Math.hypot(deltaX(before.x, p.x), deltaZ(before.z, p.z)) < 0.001) return;
    if (p.y < w.height(p.x, p.z) + 6) return;
    const guards = S.npcs.filter(n => n.activity === 'wallWatch' &&
      Math.hypot(deltaX(n.x, p.x), deltaZ(n.z, p.z)) < 48);
    if (!guards.length) return;
    const at = w.chunkOf(p.x, p.z);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const chunk = w.chunkData(at.cx + dx, at.cz + dz);
      for (const wall of chunk.objects) {
        if (wall.kind !== 'wall' || !guards.some(g => g.plan.wallSite === wall.site)) continue;
        const a = { x: deltaX(wall.x, before.x), z: deltaZ(wall.z, before.z), y: before.y };
        const b = { x: deltaX(wall.x, p.x), z: deltaZ(wall.z, p.z), y: p.y };
        if (!VaelwynWallMesh.crossesCrest(wall, a, b)) continue;
        p.x = before.x; p.y = before.y; p.z = before.z;
        S.player.velocity.x = S.player.velocity.z = 0;
        for (const guard of guards) {
          if (guard.plan.wallSite !== wall.site || !guard.st) continue;
          npcOneShot(guard.st, 'point_cast', 0.8, 1);
          break;
        }
        if (!S.wallWardT) { toast('The wall ward turns you back. Use a gate.', 2200); S.wallWardT = 3; }
        return;
      }
    }
  }

  function updateMount(dt) {
    const mount = S.mount;
    if (!mount || !S.player) return;
    const p = S.player, speed = Math.hypot(p.velocity.x, p.velocity.z);
    mount.root.setPosition(p.position.x, p.position.y, p.position.z);
    mount.root.setEulerAngles(0, S.yaw + 180, 0);
    if (!mount.st) return;
    const name = npcPickClip(mount.st.bank, speed < 0.25 ? ['idle'] : speed < 1.6 ? ['walk', 'idle'] : speed < 5 ? ['trot', 'walk'] : ['gallop', 'run', 'trot', 'walk'], 'idle');
    const stride = name === 'gallop' || name === 'run' ? 4.2 : name === 'trot' ? 2.2 : name === 'walk' ? 0.8 : 1;
    npcSetBase(mount.st, name, clamp(speed / stride, 0.65, 1.35));
    mount.st.t += dt * mount.st.rate;
    mount.st.prevT += dt * mount.st.rate;
    npcStep(mount.st, dt);
  }

  // ---- enemy projectiles and damage -------------------------------------
  // Shots are invisible carriers drawn by VaelwynSpellFX (arrow streak or
  // violet spark trail) so no primitive placeholder geometry appears in play.
  function fireEnemyShot(en, T) {
    const p = en.root.getPosition();
    const pp = S.player.position;
    const yaw = en.yaw * Math.PI / 180;
    const ox = wrapX(p.x + Math.sin(yaw) * 0.5);
    const oz = wrapZ(p.z + Math.cos(yaw) * 0.5);
    const oy = p.y + 1.35;
    const dx = deltaX(p.x, pp.x), dz = deltaZ(p.z, pp.z);
    const dy = (pp.y + 1.15) - oy;
    const len = Math.hypot(dx, dy, dz) || 1;
    const speed = T.ranged === 'arrow' ? 22 : 13;
    const vx = (dx / len) * speed, vy = (dy / len) * speed, vz = (dz / len) * speed;
    const e = new pc.Entity('shot-' + T.ranged, S.app);
    e.setPosition(ox, oy, oz);
    S.app.root.addChild(e);
    S.enemyShots.push({
      e, x: ox, y: oy, z: oz, vx, vy, vz, dmg: en.dmg,
      kind: T.ranged, life: T.ranged === 'arrow' ? 2.2 : 3.6, acc: 0
    });
    if (SFXV) SFXV.enemyShotTrail(T.ranged, ox, oy, oz, vx, vy, vz);
    if (T.ranged === 'arrow') SFX.play('swing_2', { vol: 0.32, rate: 1.5 });
    else SFX.play('cast_arcane', { vol: 0.42, rate: 1.15 });
  }
  function updateEnemyShots(dt) {
    const pp = S.player.position;
    for (let i = S.enemyShots.length - 1; i >= 0; i--) {
      const s = S.enemyShots[i];
      s.life -= dt;
      s.x = wrapX(s.x + s.vx * dt); s.y += s.vy * dt; s.z = wrapZ(s.z + s.vz * dt);
      s.e.setPosition(s.x, s.y, s.z);
      const d = Math.hypot(deltaX(s.x, pp.x), s.y - (pp.y + 1.0), deltaZ(s.z, pp.z));
      let hit = d < 0.8;
      if (!hit) {
        const gy = S.world.height(s.x, s.z);
        if (s.y <= gy + 0.05) hit = true;
        else if (S.world.surface(s.x, s.z) === 'water' && s.y <= (S.world.waterLevel || 0)) hit = true;
      }
      if (hit) {
        if (SFXV) SFXV.enemyShotImpact(s.kind, s.x, Math.max(s.y, S.world.height(s.x, s.z) + 0.08), s.z);
        if (d < 1.5) damagePlayer(s.dmg, 0.25);
        else if (Math.random() < 0.45) SFX.play('impact_earth', { vol: 0.22, rate: 1.4 });
        s.e.destroy();
        S.enemyShots.splice(i, 1);
        continue;
      }
      // trail emission at ~30 Hz per shot keeps the pool cheap
      s.acc += dt;
      if (SFXV && s.acc >= 0.03) {
        s.acc = 0;
        SFXV.enemyShotTrail(s.kind, s.x, s.y, s.z, s.vx, s.vy, s.vz);
      }
      if (s.life <= 0) { s.e.destroy(); S.enemyShots.splice(i, 1); }
    }
  }
  // Trauma-style shake: calls add to the pool, the camera squares it so light
  // taps barely move and heavy blows punch. S.shakeT accumulates real time for
  // summed-sine offsets (never a per-frame random buzz).
  function addShake(amount) {
    S.shake = VaelwynCombat.addTrauma(S.shake, amount);
  }
  function damagePlayer(dmg, shake) {
    if (S.editing) return;
    if (S.guard && S.guard.held && S.guard.parry > 0) {
      S.guard.parry = 0;
      SFX.play('ward', { vol: 0.8, rate: 1.5 });
      addShake(0.08); toast('Parried', 900); return;
    }
    if (S.guard && S.guard.held) dmg *= 0.45;
    const armour = (S.mods.armour || 0) + (S.ward ? S.ward.armour : 0);
    dmg *= 1 - clamp(armour, 0, 0.75);
    S.caster.health -= dmg;
    addShake(shake || 0.3);
    SFX.play('hurt', { vol: 0.6, rate: 0.95 + Math.random() * 0.1 });
    flashDamage();
    S.hudDirty = true;
    if (S.caster.health <= 0) die();
  }
  function triggerEnemyAttack(en, T, dist) {
    if (T.bank === 'npc' && en.st) {
      if (T.atk && npcHasClip(en.st.bank, T.atk)) {
        npcOneShot(en.st, T.atk, T.cd ? Math.min(1.25, T.cd * 0.8) : 0.9, 1.15);
      }
    } else if (T.bank === 'ual' && en.modelRoot && ANIM.bank) {
      const clip = T.atk || T.cast;
      if (clip && ANIM.bank.clips[clip]) {
        animOneShot(animState(en.modelRoot), clip, T.cd ? Math.min(1.3, T.cd * 0.75) : 0.8, 1.2);
      }
    } else if (T.bank === 'static') {
      en.lunge = 0.3;
    }
    if (!T.ranged && dist < 24) SFX.play('swing_2', { vol: 0.34, rate: 0.9 + Math.random() * 0.25 });
  }

  // ------------------------------------------------------------------ input
  function initInput() {
    refreshKeyLabels();
    const canvas = $('canvas');

    canvas.addEventListener('mousedown', (e) => {
      if (!S.ready || S.screen !== '__game' || S.optionsInGame) return;
      if (S.panel) return;
      if (!S.locked && !S.editing) {
        canvas.requestPointerLock && canvas.requestPointerLock();
        return;
      }
      if (e.button === 0) {
        if (S.editing) return;
        if (!S.locked) { canvas.requestPointerLock && canvas.requestPointerLock(); return; }
        const id = S.items[S.itemSlot]; if (id === 'food') useItem(); else attackWeapon();
      }
      if (e.button === 2) {
        if (S.editing) return;
        if (!S.locked) { canvas.requestPointerLock && canvas.requestPointerLock(); return; }
        interact();
      }
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) releaseHeldCast('mouse'); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => {
      if (S.screen !== '__game' || S.panel || S.optionsInGame || S.editing || !e.deltaY) return;
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
      adjustCamera(Math.sign(pixels), Math.min(0.75, Math.abs(pixels) * 0.0075));
      e.preventDefault();
    }, { passive: false });

    document.addEventListener('pointerlockchange', () => {
      S.locked = document.pointerLockElement === canvas;
      syncCrosshair();
    });

    document.addEventListener('mousemove', (e) => {
      if (!S.locked || S.panel || S.screen !== '__game' || S.optionsInGame) return;
      const sens = settings.sens / 100;
      S.yaw -= e.movementX * 0.14 * sens;
      S.pitch = clamp(S.pitch - e.movementY * 0.14 * sens, -85, 85);
    });

    window.addEventListener('keydown', (e) => {
      if (!listeningFor) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') { listeningFor = null; renderKeybinds(); return; }
      if (!Keys.valid(e.code) || e.metaKey || (e.ctrlKey && !e.code.startsWith('Control')) || (e.altKey && !e.code.startsWith('Alt'))) {
        const note = $('bindNotice'); if (note) note.textContent = bindText('invalid');
        return;
      }
      const id = listeningFor, next = Keys.rebind(settings.bindings, id, e.code);
      if (!next) return;
      listeningFor = null; setBindings(next); saveSettings(); renderKeybinds();
      const btn = document.querySelector('[data-keybind="' + id + '"]'); if (btn) btn.focus({ preventScroll: true });
    }, true);

    document.addEventListener('keydown', (e) => {
      if (S.screen !== '__game') {
        if (e.code === 'Escape' && !e.repeat) {
          if (S.screen === 'options') { e.preventDefault(); backOptions(); return; }
          if (S.screen === 'pause') { e.preventDefault(); resumeFromPause(); return; }
        }
        return;
      }
      if (!S.ready) return;
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !(S.panel === 'grimoire' && e.code === 'Escape')) return;

      if (e.code === 'Escape') {
        if (e.repeat) return;
        if (S.editing) { cancelEdit(); return; }
        if (S.panel) { closePanel(); return; }
        e.preventDefault();
        openPause();
        return;
      }
      if (S.optionsInGame) return;
      if (S.editing) { editKey(e); return; }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS' && !S.locked) { e.preventDefault(); saveWorld(); return; }
      if (e.metaKey) return;
      const code = inputCode(e.code);
      if (!code) return;
      if (e.ctrlKey || code === 'Tab' || code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (S.panel === 'grimoire' && (code === 'KeyQ' || code === 'KeyE')) {
        e.preventDefault(); turnBook(code === 'KeyE' ? 1 : -1); return;
      }
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (code === 'KeyG') { if (!e.repeat) { S.bookPage = 0; togglePanel('grimoire'); } return; }
      if (code === 'KeyH') { if (!e.repeat) togglePanel('binds'); return; }
      if (code === 'KeyP') { togglePanel('tree'); return; }
      if (code === 'KeyR') { togglePanel('weave'); return; }
      if (code === 'KeyM') { togglePanel('map'); return; }
      if (code === 'KeyI' || code === 'KeyO') {
        if (!e.repeat) adjustCamera(code === 'KeyO' ? 1 : -1);
        return;
      }
      if (code === 'KeyE') { if (!e.repeat) togglePanel('inventory'); return; }
      if (code === 'KeyQ') { if (!e.repeat && !S.panel) dropItem(); return; }
      const bind = VaelwynGrimoire.keys.indexOf(code);
      if (bind >= 0 && !S.panel) {
        const id = S.binds && S.binds[S.bindPage * 5 + bind];
        const idx = S.slots.findIndex(s => s.id === id);
        if (!e.repeat && idx >= 0) { S.active = idx; beginHeldCast(code); }
        return;
      }
      if (code === 'KeyF' && S.panel) { closePanel(); return; }
      if (code === 'KeyF') {
        if (!e.repeat) S.guard = { held: true, parry: 0.22 };
        e.preventDefault(); return;
      }
      if (code === 'KeyU') { unequipWeapon(); return; }
      if (code === 'Tab') { e.preventDefault(); if (!S.panel || S.panel === 'binds') { S.bindPage = (S.bindPage + 1) % 4; if (S.panel === 'binds') renderBinds(); else refreshHud(); } return; }
      if (code && /^Digit[0-9]$/.test(code) && !S.panel) {
        selectItemSlot((Number(code.slice(5)) + 9) % 10); return;
      }
      S.keys.add(code);
      if (code === 'Space') {
        // buffer the press briefly so a jump tapped a hair before landing
        // (or while stepping off a lip) is not lost
        if (!e.repeat) S.jumpBuffer = 0.15;
        e.preventDefault();
      }
    });

    document.addEventListener('keyup', (e) => {
      const code = inputCode(e.code);
      if (!code) return;
      S.keys.delete(code);
      if (code === 'KeyF') S.guard = null;
      releaseHeldCast(code);
    });
    window.addEventListener('blur', () => { S.keys.clear(); S.guard = null; cancelHeldCast(); });
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) cancelHeldCast(); });
  }

  function adjustCamera(dir, amount = 0.75) {
    const near = 1.5;
    const distance = S.mode === 'fps' ? near : Math.max(near, S.camDist || 4.2);
    S.camDist = clamp(distance + dir * amount, near, 7.5);
    S.mode = S.camDist <= near ? 'fps' : 'tps';
    S.hudDirty = true;
  }
  function bookSingle() { return window.matchMedia('(max-width: 640px)').matches; }
  function goBook(index) {
    const pages = VaelwynGrimoire.pages(S.slots.map(s => s.spell));
    const i = clamp(index, 0, pages.length - 1);
    S.bookPage = bookSingle() ? i : VaelwynGrimoire.spreadStart(i, pages);
    renderBook();
  }
  function turnBook(d) {
    const pages = VaelwynGrimoire.pages(S.slots.map(s => s.spell));
    const step = bookSingle() ? 1 : 2;
    const next = d > 0
      ? (S.bookPage === 0 ? 1 : S.bookPage + step)
      : (S.bookPage <= 1 ? 0 : S.bookPage - step);
    goBook(next);
    const spread = document.querySelector('#bookContent .bookSpread');
    if (spread) spread.classList.add(d > 0 ? 'turnForward' : 'turnBack');
  }
  function coverDrawing(style) {
    const rays = Array.from({length: 12}, (_, i) =>
      '<path transform="rotate(' + i*30 + ' 120 150)" d="M120 80 L126 99 L120 107 L114 99 Z"/>').join('');
    const centres = [
      '<circle cx="120" cy="150" r="43"/><circle cx="120" cy="150" r="29"/>' + rays,
      '<path d="M120 150 Q54 75 58 137 Q67 171 120 150 Q70 200 94 204 Q117 193 120 150 M120 150 Q186 75 182 137 Q173 171 120 150 Q170 200 146 204 Q123 193 120 150"/>',
      '<path d="M120 210 Q90 151 120 90 Q150 151 120 210 M120 178 Q68 172 72 120 Q108 126 120 178 M120 178 Q172 172 168 120 Q132 126 120 178"/>',
      '<path d="M120 82 L176 150 L120 218 L64 150 Z M120 105 L155 150 L120 195 L85 150 Z M120 105 V195 M85 150 H155"/>'
    ];
    return '<svg viewBox="0 0 240 300" aria-hidden="true" class="coverArt" fill="none" stroke="#d4ad61" stroke-width="2">' +
      '<rect x="12" y="12" width="216" height="276" rx="3"/><rect x="19" y="19" width="202" height="262" rx="2"/>' +
      '<path d="M25 50 Q50 50 50 25 M215 50 Q190 50 190 25 M25 250 Q50 250 50 275 M215 250 Q190 250 190 275"/>' +
      '<path stroke-width="1" d="M26 61 Q64 54 61 26 M214 61 Q176 54 179 26 M26 239 Q64 246 61 274 M214 239 Q176 246 179 274"/>' +
      Array.from({length: 8}, (_, i) => '<path transform="rotate(' + i * 45 + ' 120 150)" stroke-width=".8" d="M120 102 V108 M115 106 L120 110 L125 106"/>').join('') +
      centres[style] + '</svg>';
  }
  function renderBook() {
    const pages = VaelwynGrimoire.pages(S.slots.map(s => s.spell));
    const el = $('bookContent'), lore = VaelwynGrimoireLore.forLanguage(I.getLang());
    const pt = I.getLang() === 'pt';
    const words = pt ? {
      search: 'Pesquisa', index: 'Índice', placeholder: 'Procurar feitiços', hint: 'Procura pelo nome de um feitiço.',
      testCatalogue: 'Catálogo de teste · todos os feitiços disponíveis', chapters: 'Capítulos', workings: 'feitiços', notes: 'Notas de campo', origin: 'Origem',
      preface: 'Um atlas de feitiços recolhidos nas estradas de Vaelwyn.',
      bind: 'Atribuir feitiço', mana: 'mana', prev: 'Anterior', next: 'Seguinte', close: 'Fechar',
      cover: 'Grimório', page: 'Página', blank: 'Página em branco', figure: 'Estudo'
    } : {
      search: 'Search', index: 'Index', placeholder: 'Search spells', hint: 'Search by spell name.',
      testCatalogue: 'Test catalogue · all spells unlocked', chapters: 'Chapters', workings: 'workings', notes: 'Field notes', origin: 'Origin',
      preface: 'An atlas of workings gathered along the roads of Vaelwyn.',
      bind: 'Bind spell', mana: 'mana', prev: 'Previous', next: 'Next', close: 'Close',
      cover: 'Grimoire', page: 'Page', blank: 'Blank leaf', figure: 'Study'
    };
    const number = n => String(n).padStart(2, '0');
    const pageHtml = (p, index) => {
      if (!p) return '';
      const elem = p.element || (p.spell && p.spell.element) || '';
      const top = '<div class="leafRunning"><span>' + esc(elem ? tr.element(elem) : words.cover) +
        '</span><span>' + number(index) + '</span></div>';
      let body = '';
      if (p.type === 'search') {
        body = '<h2>' + words.search + '</h2><p class="leafLead">' + words.hint + '</p>' +
          '<input id="bookSearch" type="search" autocomplete="off" placeholder="' + words.placeholder +
          '" aria-label="' + words.placeholder + '"><div id="bookResults" aria-live="polite"></div>' +
          '<figure class="searchFrontispiece">' + VaelwynGrimoire.engraving('arcane', 'chapter') +
          '<figcaption>' + words.preface + '</figcaption></figure>';
      } else if (p.type === 'index') {
        body = '<h2>' + words.index + '</h2><p class="leafLead">' + words.chapters + '</p>' + (spellTestMode ? '<p class="leafCaption">' + words.testCatalogue + '</p>' : '') + '<div class="chapterIndex">' +
          p.groups.map(g => {
            const n = pages.findIndex(x => x.type === 'element' && x.element === g.element);
            return '<button data-go="' + n + '"><span>' + esc(tr.element(g.element)) +
              '</span><span>' + number(n) + '</span></button>';
          }).join('') + '</div>';
      } else if (p.type === 'element') {
        const c = lore.chapters[elem];
        body = '<div class="chapterLeaf"><div class="leafKicker">' + words.chapters + '</div><h2>' + esc(tr.element(elem)) +
          '</h2>' + VaelwynGrimoire.engraving(elem, 'chapter') + '<h3>' + esc(c[0]) + '</h3><p>' + esc(c[1]) +
          '</p><div class="leafCaption">' + p.count + ' ' + words.workings + '</div></div>';
      } else if (p.type === 'spell') {
        const sp = p.spell, baseId = String(sp.id).split('~')[0];
        let note = lore.spells[baseId];
        if (!note && sp.derivedFrom) {
          const sources = sp.derivedFrom.map(id => lore.spells[id]).filter(Boolean);
          if (sources.length) note = ['A woven working assembled from the following studies.', sources.map(n => n[1]).join(' ')];
        }
        note = note || [sp.description || '', ''];
        body = '<h2>' + esc(tr.spell(sp)) + '</h2><div class="leafCaption">' + esc(tr.form(sp.form)) +
          ' · ' + Number(sp.cost || 0) + ' ' + words.mana + '</div><figure>' +
          VaelwynGrimoire.engraving(elem, sp.form, baseId) + '<figcaption>' + words.figure + ' ' + number(index) +
          '</figcaption></figure><div class="leafKicker">' + words.origin + '</div><p>' + esc(note[0]) +
          '</p><div class="leafKicker">' + words.notes + '</div><p>' + esc(note[1]) +
          '</p><button class="leafBind" data-bind="' + esc(sp.id) + '">' + words.bind + '</button>';
      } else if (p.type === 'blank') {
        body = '<div class="blankLeaf" aria-label="' + words.blank + '"></div>';
      }
      return '<article class="bookPage leaf-' + p.type + '">' + top + '<div class="leafBody">' + body + '</div></article>';
    };
    const page = pages[S.bookPage] || pages[0];
    const cover = page.type === 'cover' || page.type === 'back';
    let stage;
    if (cover) {
      stage = '<div class="bookClosed"><div class="bookBinding" style="--leather:' +
        VaelwynGrimoire.colours[S.bookColour] + '">' + coverDrawing(S.bookStyle) +
        '<h2>' + (page.type === 'cover' ? words.cover : '◆') + '</h2></div></div>';
    } else {
      stage = '<div class="bookSpread' + (bookSingle() ? ' singleLeaf' : '') + '">' +
        pageHtml(page, S.bookPage) + (bookSingle() ? '' : pageHtml(pages[S.bookPage + 1], S.bookPage + 1)) + '</div>';
    }
    el.innerHTML = '<div class="bookStage">' + stage +
      '<button class="bookTurn prev" data-turn="-1" aria-label="' + esc(words.prev) + '" ' +
      (S.bookPage === 0 ? 'disabled' : '') + '>‹</button>' +
      '<button class="bookTurn next" data-turn="1" aria-label="' + esc(words.next) + '" ' +
      (S.bookPage === pages.length - 1 ? 'disabled' : '') + '>›</button></div>';
    el.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.turn) turnBook(Number(b.dataset.turn));
      else if (b.dataset.go) goBook(Number(b.dataset.go));
      else if (b.dataset.bind) { S.pendingBind = b.dataset.bind; togglePanel('binds'); }
    };
    const search = $('bookSearch');
    if (search) search.oninput = () => {
      const q = search.value.trim().toLocaleLowerCase();
      el.querySelector('.searchFrontispiece').hidden = !!q;
      const matches = q ? pages.map((p, i) => ({ p, i })).filter(({p}) =>
        p.type === 'spell' && tr.spell(p.spell).toLocaleLowerCase().includes(q)) : [];
      $('bookResults').innerHTML = q && !matches.length ? '<p>' + (pt ? 'Sem resultados.' : 'No matches.') + '</p>' :
        matches.map(({p, i}) => '<button data-go="' + i + '">' + esc(tr.spell(p.spell)) + '</button>').join('');
    };
  }
  window.addEventListener('resize', () => {
    if (S.panel === 'grimoire') goBook(S.bookPage);
  });
  function renderBinds() {
    const el = $('bindContent');
    el.innerHTML = '<p>Page ' + (S.bindPage+1) + ' / 4 · ' + esc(keyLabel('Tab')) + ' to switch</p><div class="bindGrid">' +
      S.binds.slice(S.bindPage*5,S.bindPage*5+5).map((id,i) => '<label>' + esc(keyLabel(VaelwynGrimoire.keys[i])) +
      '<select data-slot="'+(S.bindPage*5+i)+'"><option value="">Empty</option>' +
      S.slots.map(s => '<option value="'+esc(s.id)+'" '+(s.id === id ? 'selected' : '')+'>'+esc(tr.spell(s.spell))+'</option>').join('') +
      '</select>' + (S.pendingBind ? '<button data-assign="'+(S.bindPage*5+i)+'">Assign selected spell</button>' : '') + '</label>').join('') + '</div><button id="bindNext">Next page</button><button id="bindClose">Close</button>';
    el.onclick = e => {
      const b = e.target.closest('[data-assign]');
      if (b && S.pendingBind) { S.binds[Number(b.dataset.assign)] = S.pendingBind; S.pendingBind = null; persist(); renderBinds(); }
    };
    el.onchange = e => { if (e.target.dataset.slot !== undefined) { S.binds[Number(e.target.dataset.slot)] = e.target.value || null; S.pendingBind = null; persist(); } };
    $('bindNext').onclick = () => { S.bindPage = (S.bindPage+1)%4; S.pendingBind = null; renderBinds(); };
    $('bindClose').onclick = () => { S.pendingBind = null; closePanel(); };
  }
  function renderInventory() {
    const el = $('inventoryContent'), owned = S.look.ownedWeapons || [];
    el.innerHTML = '<p>Items · select a slot with 1–9 or 0</p><div class="bindGrid">' + S.items.map((id,i) =>
      '<button data-itemslot="'+i+'">'+((i+1)%10)+' · '+esc(itemBarLabel(id))+'</button>').join('') + '</div><h3>Owned weapons</h3>' +
      owned.map(id => '<button data-weapon="'+esc(id)+'">'+esc(weaponLabel(id))+'</button>').join('') + '<button id="invClose">Close</button>';
    el.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.itemslot !== undefined) selectItemSlot(Number(b.dataset.itemslot));
      else if (b.dataset.weapon) {
        const id = b.dataset.weapon;
        let slot = S.items.indexOf(id);
        if (slot < 0 && S.items.length < 10) { S.items.push(id); slot = S.items.length - 1; }
        if (slot >= 0) selectItemSlot(slot);
        else toast('Hotbar full', 1200);
      }
      else if (b.id === 'invClose') { closePanel(); return; }
      rebuildItemBar(); renderInventory();
    };
  }
  function clearItemUse() {
    if (S.itemUse && S.itemUse.prop) S.itemUse.prop.destroy();
    S.itemUse = null;
  }
  function useItem() {
    if (S.itemUse) return;
    const id = S.items[S.itemSlot];
    if (id === 'food') {
      S.caster.health = Math.min(S.mods.maxHealth, S.caster.health + 20);
      S.items.splice(S.itemSlot, 1);
      S.itemSlot = 0;
      if (S.look.weapon) unequipWeapon();
      const prop = new pc.Entity('Eating bread', S.app);
      prop.addComponent('render', { type: 'sphere', castShadows: false });
      prop.setLocalScale(0.13, 0.075, 0.10);
      if (!S.breadMat) {
        S.breadMat = new pc.StandardMaterial();
        S.breadMat.diffuse = new pc.Color(0.66, 0.36, 0.12); S.breadMat.update();
      }
      prop.render.material = S.breadMat;
      S.app.root.addChild(prop);
      S.itemUse = { t: 0, prop };
    }
    else if (id && VaelwynProgression.WEAPON_FIT[id]) { VaelwynProgression.equipWeapon(S.look,id); if (S.body) dressPlayer(); }
    rebuildItemBar(); persist();
  }
  function updateItemUse(dt) {
    const use = S.itemUse;
    if (!use) return;
    if (S.screen !== '__game' || S.optionsInGame || !S.model) { clearItemUse(); return; }
    use.t += dt;
    if (use.t >= 1.35) { clearItemUse(); return; }
    const model = S.model;
    const bones = model.__foodBones || (model.__foodBones = {
      upper: model.findByName('upperarm_l'), lower: model.findByName('lowerarm_l'),
      hand: model.findByName('hand_l'), head: model.findByName('Head')
    });
    if (!bones.upper || !bones.lower || !bones.hand || !bones.head) { use.prop.enabled = false; return; }
    const smooth = x => { x = clamp(x, 0, 1); return x*x*(3-2*x); };
    const weight = smooth(use.t / 0.38) * (1 - smooth((use.t - 0.94) / 0.41));
    const head = bones.head.getPosition(), yaw = (S.bodyYaw == null ? S.yaw : S.bodyYaw) * Math.PI / 180;
    const target = new pc.Vec3(head.x - Math.sin(yaw) * 0.23, head.y - 0.21 + Math.sin(use.t * 25) * 0.015 * weight, head.z - Math.cos(yaw) * 0.23);
    const aim = (joint, end) => {
      const origin = joint.getPosition();
      const from = end.getPosition().clone().sub(origin).normalize();
      const to = target.clone().sub(origin).normalize();
      if (from.lengthSq() < 0.01 || to.lengthSq() < 0.01) return;
      const delta = new pc.Quat().setFromDirections(from, to);
      const start = joint.getRotation().clone(), endRot = new pc.Quat().mul2(delta, start);
      joint.setRotation(new pc.Quat().slerp(start, endRot, weight));
    };
    aim(bones.upper, bones.hand);
    aim(bones.lower, bones.hand);
    const hand = bones.hand.getPosition();
    const fingers = hand.clone().sub(bones.lower.getPosition()).normalize().mulScalar(0.08);
    use.prop.setPosition(hand.x + fingers.x, hand.y + fingers.y, hand.z + fingers.z);
    use.prop.setRotation(bones.hand.getRotation());
    use.prop.enabled = true;
  }
  function dropItem() {
    const id = S.items[S.itemSlot]; if (!id || id === 'fists') return;
    const p = S.player.position, f = S.camera.forward, x = p.x + f.x*1.5, z = p.z + f.z*1.5;
    spawnDropped(id, x, z);
    if (VaelwynProgression.WEAPON_FIT[id]) {
      S.look.ownedWeapons = S.look.ownedWeapons.filter(w => w !== id);
      if (S.look.weapon === id) unequipWeapon();
    }
    S.items.splice(S.itemSlot,1); S.itemSlot = 0;
    if (S.look.weapon) unequipWeapon();
    rebuildItemBar(); persist();
  }
  function spawnDropped(id, x, z) {
    const e = new pc.Entity('Dropped item',S.app);
    e.addComponent('render',{type:'box'}); e.setLocalScale(.28,.28,.28);
    e.setPosition(x,S.world.height(x,z)+.22,z); S.app.root.addChild(e);
    S.dropped.push({id, entity:e, x, z});
  }
  function interact() {
    if (S.mount) { clearMount(false); return; }
    const p = S.player.position, dir = S.camera.forward;
    const len = Math.hypot(dir.x, dir.z) || 1, fx = dir.x/len, fz = dir.z/len;
    const ahead = (x,z,r) => { const dx=deltaX(p.x,x), dz=deltaZ(p.z,z), along=dx*fx+dz*fz;
      return along > 0 && along < 4 && Math.hypot(dx-along*fx,dz-along*fz)<r; };
    const horse = S.animals.find(a => a.species === 'horse' && ahead(a.x,a.z,1.3));
    if (horse) {
      if (toggleMount('horse')) { S.mount.source = horse; horse.ridden = true; horse.root.enabled = false; }
      return;
    }
    const item = S.dropped.find(d => ahead(d.x,d.z,0.8));
    if (item && S.items.length < 10) { if (VaelwynProgression.WEAPON_FIT[item.id]) VaelwynProgression.grantWeapon(S.look,item.id); S.items.push(item.id); item.entity.destroy(); S.dropped.splice(S.dropped.indexOf(item),1); rebuildItemBar(); persist(); return; }
    const stall = S.world.objects.find(o => o.kind === 'prop' && (o.model === 'stall_small' || o.model === 'sw_market' || /stall|market/.test(o.id || '')) && ahead(o.x,o.z,2));
    if (stall) {
      togglePanel('interaction'); $('interactionTitle').textContent = 'Market · Grimoire covers';
      $('interactionContent').innerHTML = '<p>Choose a cover for 10 coins.</p><select id="shopStyle">' +
        VaelwynGrimoire.designs.map((v,i) => '<option value="'+i+'">'+v+'</option>').join('') + '</select><select id="shopColour">' +
        VaelwynGrimoire.colours.map((v,i) => '<option value="'+i+'">Colour '+(i+1)+'</option>').join('') +
        '</select><button id="purchaseCover">Buy cover</button><button id="marketClose">Close</button>';
      const content = $('interactionContent');
      const lessons = document.createElement('div');
      content.appendChild(lessons);
      function renderLessons() {
        const owned = new Set(availableSpellIds());
        const available = Object.entries(VaelwynMagic.LEARNABLE).filter(([id]) => !owned.has(id));
        lessons.innerHTML = '<p>Spell lessons</p>' + (available.length ?
          '<select id="shopSpell">' + available.map(([id, sp]) => '<option value="' + id + '">' +
            esc(sp.name) + ' · ' + sp.price + ' coins</option>').join('') +
          '</select><p id="lessonDescription"></p><button id="buyLesson">Learn spell</button>' : '<p>All lessons learned.</p>');
        if (!available.length) return;
        const describe = () => { $('lessonDescription').textContent = VaelwynMagic.LEARNABLE[$('shopSpell').value].description; };
        $('shopSpell').onchange = describe; describe();
        $('buyLesson').onclick = () => {
          const id = $('shopSpell').value, sp = VaelwynMagic.LEARNABLE[id];
          if (!sp || S.learned.includes(id)) return;
          if (!S.exp || S.exp.coins < sp.price) { toast('Need ' + sp.price + ' coins', 1500); return; }
          S.exp.coins -= sp.price; S.learned.push(id); rebuildHotbar(); persist();
          toast('Learned ' + sp.name, 1800); renderLessons();
        };
      }
      renderLessons();
      $('purchaseCover').onclick = () => {
        if (!S.exp || S.exp.coins < 10) { toast('Need 10 coins',1500); return; }
        S.exp.coins -= 10; S.bookStyle = Number($('shopStyle').value); S.bookColour = Number($('shopColour').value); persist(); toast('Cover purchased',1500);
      };
      $('marketClose').onclick = closePanel; return;
    }
    const npc = S.npcs.find(n => ahead(n.x,n.z,1));
    if (npc) {
      togglePanel('interaction'); $('interactionTitle').textContent = npc.role || 'Villager';
      $('interactionContent').innerHTML = '<p>' + (npc.activity === 'trade' ? 'I have provisions for the road.' : 'The villager greets you.') +
        '</p>' + (npc.activity === 'trade' ? '<button id="buyFood">Buy food · 3 coins</button>' : '') + '<button id="talkClose">Close</button>';
      if ($('buyFood')) $('buyFood').onclick = () => {
        if (S.items.length >= 10) { toast('Hotbar full',1200); return; }
        if (!S.exp || S.exp.coins < 3) { toast('Need 3 coins',1200); return; }
        S.exp.coins -= 3; S.items.push('food'); rebuildItemBar(); persist(); toast('Food purchased',1200);
      };
      $('talkClose').onclick = closePanel; return;
    }
    for (const o of S.world.objects) {
      const door = o.kind === 'building' && VaelwynPhysics.doorInfo(o);
      if (door && ahead(door.sill.x,door.sill.z,1.4)) {
        if (S.sealedDoors.has(o.id)) { toast('Door is sealed', 1400); return; }
        const open = !S.openDoors.has(o.id);
        S.npcDoors.delete(o.id);
        if (open) S.openDoors.add(o.id); else S.openDoors.delete(o.id);
        S.render.setDoor(o.id, open); refreshColliders(); persist();
        toast(open ? 'Door opened' : 'Door closed',1200); return;
      }
    }
    toast('Nothing in reach', 1000);
  }

  // ------------------------------------------------------------------ panels
  function togglePanel(name) {
    if (S.panel === name) { closePanel(); return; }
    closePanel();
    if (name === 'weave') buildWeave();
    if (name === 'grimoire') renderBook();
    if (name === 'binds') renderBinds();
    if (name === 'inventory') renderInventory();
    if (name === 'tree') buildTree();
    // the map re-opens centred on the traveller at a readable zoom
    if (name === 'map') S.mapView = null;
    S.panel = name;
    $(name).classList.add('open');
    if (name === 'map') buildWorldMap();
    document.exitPointerLock && document.exitPointerLock();
    $('crosshair').classList.remove('on');
    SFX.play('ui_page', { vol: 0.5 });
  }

  function closePanel() {
    if (!S.panel) return;
    if (['map','grimoire','binds','inventory'].includes(S.panel)) persist();
    if (S.panel === 'binds') S.pendingBind = null;
    if ($(S.panel).contains(document.activeElement)) document.activeElement.blur();
    $(S.panel).classList.remove('open');
    S.panel = null;
    syncCrosshair();
    SFX.play('ui_cancel', { vol: 0.4 });
  }

  const treeClose = $('treeClose'); if (treeClose) treeClose.onclick = closePanel;
  const helpClose = $('helpClose'); if (helpClose) helpClose.onclick = closePanel;
  const mapClose = $('mapClose'); if (mapClose) mapClose.onclick = closePanel;
  const mapSideEl = $('mapSide');
  if (mapSideEl) {
    mapSideEl.onclick = (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (!btn || btn.disabled) return;
      if (btn.getAttribute('data-travel')) fastTravelTo(btn.getAttribute('data-travel'));
      else if (btn.getAttribute('data-buy')) buyMapChart(btn.getAttribute('data-buy'), btn.getAttribute('data-cont'));
      else if (btn.getAttribute('data-plant')) plantMarkerAtCenter();
      else if (btn.getAttribute('data-clear-target')) selectNavTarget(null);
      else if (btn.getAttribute('data-steer')) {
        const id = btn.getAttribute('data-steer');
        const tg = S.navTarget;
        if (tg && tg.kind === 'custom' && tg.id === id) selectNavTarget(null);
        else selectNavTarget({ kind: 'custom', id });
      } else if (btn.getAttribute('data-remove')) removeCustomMarker(btn.getAttribute('data-remove'));
    };
    mapSideEl.onchange = (ev) => {
      const el = ev.target;
      const id = el && el.getAttribute ? el.getAttribute('data-rename') : null;
      if (id) renameCustomMarker(id, el.value);
    };
  }
  const mapSideBtn = $('mapSideBtn');
  if (mapSideBtn) {
    mapSideBtn.onclick = () => {
      const collapsed = $('map').classList.toggle('sideCollapsed');
      mapSideBtn.textContent = t(collapsed ? 'panel.map.showSide' : 'panel.map.hideSide');
      SFX.play('ui_page', { vol: 0.4 });
    };
  }
  // Wheel zooms about the cursor, dragging pans, a click picks the nearest
  // known place or marker, and a double-click (or right-click) plants a marker.
  (function bindWorldMapInput() {
    const cv = $('worldMap');
    if (!cv || !cv.addEventListener) return;
    let drag = null;
    const endDrag = () => { drag = null; cv.classList.remove('dragging'); };
    cv.addEventListener('wheel', (ev) => {
      if (S.panel !== 'map' || !S.mapView) return;
      ev.preventDefault();
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const sx = (ev.clientX - r.left) * (cv.width / r.width);
      const sy = (ev.clientY - r.top) * (cv.height / r.height);
      const dy = ev.deltaY * (ev.deltaMode === 1 ? 32 : ev.deltaMode === 2 ? 400 : 1);
      mapZoomBy(clamp(Math.exp(-dy * 0.0015), 0.55, 1.8), sx, sy);
    }, { passive: false });
    cv.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || S.panel !== 'map' || !S.mapView) return;
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return;
      drag = {
        id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, moved: false,
        view: { x: S.mapView.x, z: S.mapView.z }, k: cv.width / r.width, scale: S.mapView.scale
      };
      if (cv.setPointerCapture) { try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ } }
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!drag || ev.pointerId !== drag.id || !S.mapView) return;
      const dx = ev.clientX - drag.x0, dy = ev.clientY - drag.y0;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        cv.classList.add('dragging');
      }
      S.mapView = {
        cont: S.mapView.cont, scale: S.mapView.scale,
        x: wrapX(drag.view.x - (dx * drag.k) / drag.scale),
        z: wrapZ(drag.view.z - (dy * drag.k) / drag.scale)
      };
      drawWorldMap();
    });
    cv.addEventListener('pointerup', (ev) => {
      if (!drag || ev.pointerId !== drag.id) return;
      const click = !drag.moved;
      endDrag();
      if (click && S.panel === 'map') {
        const hit = mapWorldAt(ev);
        if (hit) mapPickAt(hit.wx, hit.wz);
      }
    });
    cv.addEventListener('pointercancel', endDrag);
    cv.addEventListener('dblclick', (ev) => {
      if (S.panel !== 'map' || !S.mapView) return;
      ev.preventDefault();
      const hit = mapWorldAt(ev);
      if (hit) addCustomMarker(hit.wx, hit.wz);
    });
    cv.addEventListener('contextmenu', (ev) => {
      if (S.panel !== 'map' || !S.mapView) return;
      ev.preventDefault();
      const hit = mapWorldAt(ev);
      if (hit) addCustomMarker(hit.wx, hit.wz);
    });
    // the map fills the viewport, so a resize (window or phone rotation) needs
    // a fresh bitmap at the new size; the css size is read on every draw
    window.addEventListener('resize', () => {
      if (S.panel === 'map' && S.world && S.player) drawWorldMap();
    });
  })();
  const weaveClear = $('weaveClear'); if (weaveClear) weaveClear.onclick = () => { S.weavePick = []; SFX.play('ui_toggle', { vol: 0.4 }); buildWeave(); };
  const weaveMake = $('weaveMake'); if (weaveMake) weaveMake.onclick = () => weaveSpells();

  // ------------------------------------------------------------------ hotbar
  function rebuildHotbar() {
    const bindsHud = $('spellBindsHud'); if (bindsHud) bindsHud.__bindSig = null;
    const bar = $('hotbar');
    if (!bar) return;
    bar.innerHTML = '';
    const base = availableSpellIds();
    S.slots = base.map((id) => ({ kind: 'base', id, spell: spellRef(id) })).filter((s) => s.spell);
    for (const spell of S.wovenList) S.slots.push({ kind: 'woven', id: spell.id, spell });
    if (S.woven && !S.wovenList.some(sp => sp.id === S.woven.id)) S.slots.push({ kind: 'woven', id: S.woven.id, spell: S.woven });
    if (S.active >= S.slots.length) S.active = Math.max(0, S.slots.length - 1);

    rebuildItemBar();
    refreshHud(true);
  }

  function itemBarLabel(id) {
    return id === 'fists' ? t('item.fists') : id === 'food' ? t('item.food') : VaelwynProgression.WEAPON_FIT[id] ? weaponLabel(id) : id;
  }

  function orderItemBar() {
    // Preserve the selected entry while grouping weapons, other items and food.
    const selected = S.itemSlot;
    const entries = S.items.map((id, index) => ({ id, index }))
      .filter(e => e.id && e.id !== 'fists');
    const rank = id => VaelwynProgression.WEAPON_FIT[id] ? 0 : id === 'food' ? 2 : 1;
    entries.sort((a, b) => rank(a.id) - rank(b.id));
    S.items = ['fists', ...entries.map(e => e.id)];
    const index = entries.findIndex(e => e.index === selected);
    S.itemSlot = index < 0 ? 0 : Math.min(index + 1, S.items.length - 1);
  }

  function selectItemSlot(slot) {
    if (slot < 0 || slot >= S.items.length) return;
    S.itemSlot = slot;
    const id = S.items[slot];
    if (id === 'fists') unequipWeapon();
    else if (VaelwynProgression.WEAPON_FIT[id]) useItem();
    rebuildItemBar();
  }

  function rebuildItemBar() {
    const bar = $('hotbar'); if (!bar) return;
    orderItemBar();
    bar.innerHTML = '';
    for (let i = 0; i < S.items.length; i++) {
      const el = document.createElement('div'), id = S.items[i];
      el.className = 'slot' + (i === S.itemSlot ? ' active' : '');
      const glyph = id === 'fists' ? '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 12V6a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-5a2 2 0 0 1 4 0v7-3a2 2 0 0 1 4 0v5c0 3-2 5-4 7H9l-5-7c-2-3 1-5 3-3l4 4"/></svg>' : id === 'food' ? '◉' : '◆';
      el.innerHTML = '<span class="key">' + ((i+1) % 10) + '</span><span class="glyph">' + glyph +
        '</span><span class="nm">' + esc(itemBarLabel(id)) + '</span>';
      el.onclick = () => selectItemSlot(i); bar.appendChild(el);
    }
    const pg = $('hotbarPage'); if (pg) pg.classList.add('hidden');
  }

  function hotbarPage() { return Math.max(0, Math.min(99, Math.floor((S.active || 0) / 10))); }
  function hotbarPages() { return Math.max(1, Math.ceil(S.slots.length / 10)); }
  function flipHotbarPage() {
    const pages = hotbarPages();
    if (pages < 2) return;
    S.active = Math.min(S.slots.length - 1, ((hotbarPage() + 1) % pages) * 10);
    SFX.play('ui_page', { vol: 0.4 });
    rebuildHotbar();
  }

  function elementGlyph(el) {
    return ({ fire: '✦', wind: '≋', water: '❄', earth: '◆', plant: '❦', light: '☀', arcane: '✧', storm: 'ϟ' })[el] || '✧';
  }
  function elemColour(el) {
    const c = VaelwynMagic.ELEMENTS[el];
    if (!c) return '#ddd';
    return 'rgb(' + c.colour.map((v) => Math.round(v * 255)).join(',') + ')';
  }

  // ------------------------------------------------------------------ weave
  function buildWeave() {
    const list = $('spellList');
    if (!list) return;
    list.innerHTML = '';
    S.weavePick = S.weavePick || [];
    const ids = availableSpellIds();
    ids.forEach((id) => {
      const s = spellRef(id);
      if (!s) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = S.weavePick.includes(id) ? 'sel' : '';
      b.dataset.spell = id;
      b.innerHTML = esc(tr.spell(s)) + '<em>' + esc(tr.element(s.element)) + ' · ' + esc(tr.form(s.form)) +
        ' · ' + s.cost + ' ' + t('panel.weave.mana') + '</em>';
      b.onclick = () => {
        const at = S.weavePick.indexOf(id);
        if (at >= 0) S.weavePick.splice(at, 1);
        else if (S.weavePick.length < 2) S.weavePick.push(id);
        else S.weavePick = [S.weavePick[1], id];
        SFX.play('ui_select', { vol: 0.5 });
        buildWeave();
      };
      list.appendChild(b);
    });

    const a = S.weavePick[0] ? spellRef(S.weavePick[0]) : null;
    const b = S.weavePick[1] ? spellRef(S.weavePick[1]) : null;
    $('pickA').innerHTML = '<small>' + esc(t('panel.weave.first')) + '</small><b>' + esc(a ? tr.spell(a) : '—') + '</b>';
    $('pickB').innerHTML = '<small>' + esc(t('panel.weave.second')) + '</small><b>' + esc(b ? tr.spell(b) : '—') + '</b>';

    const out = $('weaveResult');
    const make = $('weaveMake');
    if (S.weavePick.length === 2) {
      const r = VaelwynMagic.combine(S.weavePick[0], S.weavePick[1]);
      if (r.ok) {
        const sp = r.spell;
        out.style.display = 'block';
        out.innerHTML = '<h3>' + esc(tr.spell(sp)) + '</h3>' +
          '<span class="tag">' + esc(tr.form(sp.form)) + '</span>' +
          '<span class="tag">' + esc(tr.element(sp.element)) + '</span>' +
          '<span class="tag">' + sp.cost + ' ' + esc(t('panel.weave.mana')) + '</span>' +
          '<span class="tag">' + esc(sp.recipe ? t('panel.weave.named') : t('panel.weave.improvised')) + '</span>' +
          '<p>' + esc(tr.spellDesc(sp)) + '</p>';
        make.disabled = false;
      } else {
        out.style.display = 'block';
        out.innerHTML = '<h3>' + esc(t('panel.weave.nothing')) + '</h3><p>' + esc(t('panel.weave.badMix')) + '</p>';
        make.disabled = true;
      }
    } else {
      out.style.display = 'none';
      make.disabled = true;
    }
  }

  function weaveSpells() {
    if (!S.weavePick || S.weavePick.length < 2) return;
    const r = VaelwynMagic.combine(S.weavePick[0], S.weavePick[1]);
    if (!r.ok) return;
    S.woven = r.spell;
    if (!S.wovenList.some(sp => sp.id === r.spell.id)) S.wovenList.push(r.spell);
    const wovenIndex = availableSpellIds().length + S.wovenList.findIndex(sp => sp.id === r.spell.id);
    S.active = wovenIndex;     // the woven working sits just past the grimoire
    rebuildHotbar();
    closePanel();
    SFX.play('magic_weave', { vol: 0.8 });
    toast(t('toast.woven', { name: tr.spell(r.spell) }), 3200);
    unlockAch('weaver');
    addPoints(1);
    persist();
  }

  // ------------------------------------------------------------------ casting
  function activeSpell() {
    const slot = S.slots[S.active];
    if (slot) return slot.spell;
    if (!SPELL_REF.ember) SPELL_REF.ember = Object.assign({ id: 'ember' }, VaelwynMagic.SPELLS.ember);
    return SPELL_REF.ember;
  }

  function beginHeldCast(key) {
    if (S.casting || S.pendingSpell || S.caster.cooldown > 0) return;
    const spell = activeSpell();
    const channel = spell.form === 'flight' || spell.id === 'flamethrower';
    if (!channel && spell.form !== 'projectile' && spell.id !== 'fireball' && spell.id !== 'zoltraak') {
      castActive(); return;
    }
    const cost = VaelwynMagic.costOf(spell, S.mods || recomputeMods());
    if (S.caster.mana < cost) { toast(t('toast.noMana'), 1500); return; }
    S.casting = { key, spell, t: 0, tick: 0, channel };
    if (channel) {
      if (!castSpell(spell)) { S.casting = null; return; }
      S.casting.tick = 0.22;
    } else {
      S.castAnim = Object.assign({}, VaelwynMagic.castAnimFor(spell, 'bare'), { sustained: false, chargeHold: true });
      S.castT = S.castAnim.dur;
    }
    S.hudDirty = true;
  }
  function cancelHeldCast() {
    if (!S.casting) return;
    if (S.casting.channel && S.flight) endFlight(false);
    S.casting = null; S.castT = 0; S.hudDirty = true;
  }
  function releaseHeldCast(key) {
    if (!S.casting || S.casting.key !== key) return;
    const c = S.casting; S.casting = null;
    if (c.channel) { if (S.flight) endFlight(false); S.castT = 0; }
    else if (!S.panel && S.screen === '__game') {
      const boost = 1 + Math.min(1, c.t / 1.5) * 0.65;
      if (castSpell(Object.assign({}, c.spell, { power: Math.round(c.spell.power * boost) }), false, true) &&
          S.castAnim.gesture === 'gather_hurl') {
        S.castAnim.chargedThrow = true;
        S.castAnim.throwStart = _smooth(c.t / 0.32);
      }
    }
    S.hudDirty = true;
  }
  function updateHeldCast(dt) {
    const c = S.casting;
    if (!c) return;
    if (S.panel || S.optionsInGame || S.screen !== '__game') { cancelHeldCast(); return; }
    c.t += dt;
    if (!c.channel) {
      S.castT = S.castAnim.dur * (1 - S.castAnim.prep * _smooth(c.t / 0.32));
      return;
    }
    if (c.spell.form === 'flight') {
      if (!S.flight) { cancelHeldCast(); return; }
    } else {
      S.caster.mana = Math.max(0, S.caster.mana - dt * 9);
      S.castT = S.castAnim.dur * 0.7;
      c.tick -= dt;
      if (c.tick <= 0 && S.caster.mana > 0) {
        c.tick = 0.22;
        castSpell(Object.assign({}, c.spell, { cost: 0 }), true);
      }
    }
    if (S.caster.mana <= 0) cancelHeldCast();
  }

  function castActive() {
    if (S.caster.cooldown > 0) return;
    castSpell(activeSpell());
  }

  function castById(id) {
    const s = spellRef(id);
    if (s) return castSpell(s);
    return false;
  }

  function castSpell(spell, free, chargedRelease) {
    if (S.pendingSpell) return false;
    const mods = S.mods || recomputeMods();
    let cost = free ? 0 : VaelwynMagic.costOf(spell, mods);
    if (spell.derivedFrom) cost = Math.round(cost * (1 - Math.min(0.6, mods.fusionCost || 0)));
    if (S.caster.mana < cost) {
      toast(t('toast.noMana'), 1500);
      SFX.play('magic_fail', { vol: 0.55 });
      return false;
    }
    const focus = VaelwynCombat.spellFocus(currentCombat().cat);
    const boostedSpell = focus.spellPower !== 1 && spell.power
      ? Object.assign({}, spell, { power: Math.round(spell.power * focus.spellPower * 10) / 10 })
      : spell;
    const choreo = VaelwynMagic.castAnimFor(boostedSpell, focus.style);
    S.castAnim = choreo;
    S.castStyle = focus.style;
    S.caster.mana -= cost;
    const instant = !!(free || choreo.sustained || boostedSpell.flight);
    const prepTime = choreo.dur * choreo.prep;
    const releaseTime = choreo.dur * choreo.release;
    const windup = chargedRelease ? releaseTime : prepTime + releaseTime;
    S.caster.cooldown = Math.max(0.34 / (focus.castSpeed || 1), instant ? 0 : windup);
    S.castT = chargedRelease ? choreo.dur * (1 - choreo.prep) : choreo.dur;
    const elem = VaelwynMagic.ELEMENTS[spell.element] || {};
    SFX.play('cast_' + (elem.sfx || spell.element), { vol: 0.6, rate: 0.94 + Math.random() * 0.12 });
    unlockAch('first_spell');

    if (instant) releaseSpell(boostedSpell);
    else S.pendingSpell = { spell: boostedSpell, wait: windup };
    S.hudDirty = true;
    refreshHud();
    return true;
  }

  function releaseSpell(boostedSpell) {
    // Aim along the lens axis (the centred crosshair in both views), then
    // cast from the real hand toward whatever the crosshair is on. Anything
    // the lens or the hand ray meets first (wall, tree, rock, rise) is where
    // the working lands, and projectiles stop at obstacles on the way.
    const dir = S.camera.forward.clone().normalize();
    const aim = aimPoint(dir);
    const origin = castOrigin(dir);
    const toAim = aim.clone().sub(origin);
    const reach = toAim.length();
    const castDir = reach > 0.75 ? toAim.clone().mulScalar(1 / reach) : dir.clone();
    const land = traceRay(origin, castDir, Math.max(0.5, Math.min(70, reach)));
    // probe/diagnostic record of how a working left the hand (harmless in play)
    S.lastCast = {
      id: boostedSpell.id || boostedSpell.name || 'probe', form: boostedSpell.form, mode: S.mode, reach,
      origin: [origin.x, origin.y, origin.z], aim: [aim.x, aim.y, aim.z], land: [land.x, land.y, land.z],
      dir: [castDir.x, castDir.y, castDir.z]
    };
    if (SFXV) SFXV.castFlash(boostedSpell, origin, castDir);
    if (S.mods && S.mods.meleeSpell) S.meleeCharge = 4;

    if (!applyWorking(boostedSpell, origin, castDir, land)) switch (boostedSpell.form) {
      case 'projectile': launchProjectile(boostedSpell, origin, castDir, reach); break;
      case 'cone': castCone(boostedSpell, origin, castDir, launchReach(origin, land)); break;
      case 'beam': castBeam(boostedSpell, origin, castDir, launchReach(origin, land)); break;
      case 'field': castField(boostedSpell, land); break;
      case 'pulse': castPulse(boostedSpell, land); break;
      case 'tether': castTether(boostedSpell, origin, castDir, land, launchReach(origin, land)); break;
      case 'flight': castSelf(boostedSpell, origin); break;
      default: castSelf(boostedSpell, origin); break;
    }
    // any working woven with Wind Flight also lifts the caster (a pure flight
    // spell already opened its wind aura in castSelf)
    if (boostedSpell.flight) {
      if (boostedSpell.form !== 'flight' && SFXV) {
        const fl = new pc.Vec3(dir.x, 0, dir.z);
        if (fl.length() > 0.001) fl.normalize();
        SFXV.self(Object.assign({}, boostedSpell, { form: 'self' }), origin, fl);
      }
      startFlight(boostedSpell);
    }
    S.hudDirty = true;
    refreshHud();
  }

  // Utility workings act on the same live world state as ordinary spells.
  function applyWorking(spell, origin, dir, land) {
    if (!spell.effect) return false;
    const p = S.player.position;
    const nearby = (range) => S.enemies.filter(en => !en.dead &&
      tdist(en.x, en.z, p.x, p.z) <= range);
    const aimed = () => {
      let best = null, distance = Infinity;
      for (const en of nearby(spell.range || 20)) {
        const q = en.root.getPosition(), dx = deltaX(origin.x, q.x), dy = q.y + 1 - origin.y, dz = deltaZ(origin.z, q.z);
        const along = dx * dir.x + dy * dir.y + dz * dir.z;
        if (along > 0 && along < distance && Math.hypot(dx - along * dir.x, dy - along * dir.y, dz - along * dir.z) < 2.4) {
          best = en; distance = along;
        }
      }
      return best;
    };
    if (SFXV) {
      if (spell.form === 'self') SFXV.self(spell, origin, dir);
      else if (spell.form === 'tether') SFXV.tether(spell, origin, land, spell.radius || 2, 2);
      else if (spell.form === 'field') SFXV.field(spell, land, spell.radius || 5, spell.duration || 3);
      else SFXV.pulse(spell, new pc.Vec3(p.x, p.y + 1, p.z), spell.radius || 5);
    }
    switch (spell.effect) {
      case 'heal': case 'antidote': case 'clean':
        S.caster.health = Math.min(S.mods.maxHealth, S.caster.health + (spell.effect === 'heal' ? 30 : 12));
        toast('Health restored', 1400); break;
      case 'convertWard':
        if (S.ward) { S.ward = null; S.caster.mana = Math.min(S.mods.maxMana, S.caster.mana + 8); toast('Ward dispelled', 1400); }
        else toast('No active ward', 1400);
        break;
      case 'veil':
        S.veil = Math.max(S.veil || 0, spell.duration || 8);
        if (spell.form === 'field') spawnDecal(land, spell.radius || 5, [0.55,0.68,0.74], 'mist');
        toast('Presence concealed', 1400); break;
      case 'clearVeil':
        S.veil = null; S.caster.mana = Math.min(S.mods.maxMana, S.caster.mana + 5);
        toast('Veil cleared', 1400); break;
      case 'cleanse':
        for (const en of nearby(spell.radius || 6)) en.statuses = {};
        toast('Bindings cleared', 1400); break;
      case 'pacify': case 'pull': {
        const en = aimed();
        if (!en) { toast('No target in sight', 1400); break; }
        if (spell.effect === 'pacify') {
          en.statuses.pacified = { t: spell.duration || 6 }; en.aggro = 0;
          en.pendingHit = null; en.pendingShot = null; toast('Target pacified', 1400);
        } else {
          const q = en.root.getPosition(), dx = deltaX(q.x, p.x), dz = deltaZ(q.z, p.z), len = Math.hypot(dx, dz) || 1;
          const nx = wrapX(q.x + dx / len * Math.min(3, len / 2)), nz = wrapZ(q.z + dz / len * Math.min(3, len / 2));
          const y = S.world.height(nx, nz);
          if (!npcBlocked(nx, nz, y, 0.3) && S.world.surface(nx, nz) !== 'water') {
            en.root.setPosition(nx, y, nz); en.x = nx; en.y = y; en.z = nz;
          }
        }
        break;
      }
      case 'scan': case 'items': case 'rocks': {
        const range = spell.range || 30;
        const list = spell.effect === 'scan' ? nearby(range) : spell.effect === 'items' ? S.dropped :
          S.world.objects.filter(o => o.kind === 'rock');
        const found = list.map(o => ({ x: o.x, z: o.z, d: tdist(o.x, o.z, p.x, p.z) }))
          .filter(o => o.d <= range).sort((a,b) => a.d - b.d)[0];
        if (!found) { toast('Nothing nearby', 1500); break; }
        const dx = deltaX(p.x, found.x), dz = deltaZ(p.z, found.z);
        const bearing = ['N','NE','E','SE','S','SW','W','NW'][((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8];
        toast('Nearest trace: ' + Math.round(found.d) + ' m ' + bearing, 2200);
        break;
      }
      case 'seal': case 'unseal': {
        let target = null, nearest = Infinity;
        for (const o of S.world.objects) {
          if (o.kind !== 'building' || tdist(o.x, o.z, p.x, p.z) > (spell.range || 12) + 25) continue;
          const door = VaelwynPhysics.doorInfo(o);
          if (!door) continue;
          const dx = deltaX(origin.x, door.sill.x), dz = deltaZ(origin.z, door.sill.z);
          const along = dx * dir.x + dz * dir.z;
          const side = Math.hypot(dx - along * dir.x, dz - along * dir.z);
          if (along > 0 && along <= spell.range && side < 1.5 && along < nearest) {
            target = o; nearest = along;
          }
        }
        if (!target) { toast('No door in reach', 1400); break; }
        if (spell.effect === 'seal') {
          S.sealedDoors.add(target.id); S.openDoors.delete(target.id); S.npcDoors.delete(target.id); S.render.setDoor(target.id, false);
          toast('Door sealed', 1400);
        } else {
          S.sealedDoors.delete(target.id); toast('Seal removed', 1400);
        }
        refreshColliders(); persist(); break;
      }
      case 'plants': movePlants(land); toast('Nearby plants guided', 1400); break;
      case 'flowers': growPlants(land, spell.radius || 7); break;
      case 'frost': conjureIce(land); break;
      default: return false;
    }
    return true;
  }

  let iceMaterial = null;
  function conjureIce(point) {
    if (!iceMaterial) {
      iceMaterial = new pc.StandardMaterial();
      iceMaterial.diffuse = new pc.Color(0.55, 0.79, 0.91);
      iceMaterial.emissive = new pc.Color(0.05, 0.12, 0.17);
      iceMaterial.update();
    }
    const root = new pc.Entity('Shaved ice', S.app);
    root.setPosition(point.x, S.world.height(point.x, point.z), point.z);
    for (let i = 0; i < 12; i++) {
      const a = i * 2.39996, r = Math.sqrt(i / 12) * 0.8;
      const shard = new pc.Entity('Ice crystal', S.app);
      shard.addComponent('render', { type: 'cone', material: iceMaterial, castShadows: false });
      root.addChild(shard);
      shard.setLocalPosition(Math.cos(a) * r, 0.22 * (1 - r) + 0.09, Math.sin(a) * r);
      shard.setLocalScale(0.23, 0.25 + 0.45 * (1 - r), 0.23);
      shard.setLocalEulerAngles(Math.sin(a) * 12, 0, Math.cos(a) * 12);
    }
    if (S.icePiles.length >= 6) {
      const old = S.icePiles.shift(); old.dead = true; old.root.destroy();
    }
    const pile = { root, dead: false }; S.icePiles.push(pile);
    addEffect(root, 25, (entity, dt, t) => {
      if (pile.dead) return false;
      if (t >= 1) {
        entity.destroy(); S.icePiles = S.icePiles.filter(p => p !== pile); return false;
      }
      const scale = Math.min(1, Math.max(0.01, t * 25 * 3), (1 - t) * 12);
      entity.setLocalScale(scale, scale, scale); return true;
    });
  }

  // Where the centred crosshair points: march the lens axis out until it
  // meets the ground or the first solid face (wall, tree, rock, prop, bridge).
  function aimPoint(dir) {
    return traceRay(S.camera.getPosition(), dir, 70);
  }

  // World point a working leaves from: the casting hand's palm (hand_r, or
  // whichever hand holds the focus), nudged a palm's width along the aim.
  // The flash, the bolt and the hand orbs all agree on this point, so spells
  // respect walls and props from where the character actually stands.
  function castingHands() {
    const vm = S.mode === 'fps' && S.vm && S.vm.root.enabled && S.vm.model;
    const model = vm || S.model;
    if (!model) return [];
    const main = vm ? 'l' : 'r';
    const hands = [model.findByName('hand_' + main)];
    if (!vm && S.castAnim && S.castAnim.hands >= 2) hands.push(model.findByName('hand_l'));
    return hands.filter(Boolean);
  }
  function castOrigin(dir) {
    const hands = castingHands();
    const hand = hands[0];
    let x, y, z;
    if (hand) {
      const hp = hand.getPosition().clone();
      if (hands.length > 1) hp.add(hands[1].getPosition()).mulScalar(0.5);
      x = hp.x + dir.x * 0.14; y = hp.y + dir.y * 0.14; z = hp.z + dir.z * 0.14;
    } else {
      const c = S.camera.getPosition();
      x = c.x + dir.x * 0.4; y = c.y - 0.16 + dir.y * 0.4; z = c.z + dir.z * 0.4;
    }
    // Keep the origin above terrain. The hand can legitimately overlap the
    // capsule in first person, so retain its position in that case.
    const p = S.player;
    if (p) {
      const gh = S.world ? S.world.height(x, z) : 0;
      if (y < gh + 0.12) y = gh + 0.12;
    }
    return new pc.Vec3(x, y, z);
  }

  // distance from the hand to the point the crosshair landed on, so cones,
  // beams and tethers stop at the same obstacle the aim ray found
  function launchReach(origin, land) {
    return Math.max(0.5, land.clone().sub(origin).length());
  }

  // --- effects ----------------------------------------------------------
  function addEffect(entity, life, updateFn) {
    S.app.root.addChild(entity);
    S.effects.push({ entity, life, maxLife: life, update: updateFn, t: 0 });
    return entity;
  }

  // A volley spell (Judradjim, Nephtear, Catastravia) fans its bolts out
  // across the aim direction; a single-bolt working flies straight.
  function launchProjectile(spell, origin, dir, reach) {
    const n = Math.max(1, Math.min(9, Math.round(spell.volley || 1)));
    const speed = spell.speed || 26;
    // the fine arc drop (2.4 m/s²) is lifted just enough that a bolt passes
    // through the point the crosshair is on at the measured distance
    const lift = spell.noGravity || !Number.isFinite(reach) ? 0 : 1.2 * Math.min(70, Math.max(0, reach)) / speed;
    if (n === 1) { launchOneProjectile(spell, origin, dir, true, lift); return; }
    const right = new pc.Vec3(dir.z, 0, -dir.x);
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
    right.normalize();
    const up = new pc.Vec3().cross(right, dir).normalize();
    for (let i = 0; i < n; i++) {
      const k = i - (n - 1) / 2;
      const d = dir.clone()
        .add(right.clone().mulScalar(k * 0.16))
        .add(up.clone().mulScalar(k * 0.035))
        .normalize();
      launchOneProjectile(spell, origin, d, i === 0, lift);
    }
  }

  let boltUid = 0;

  // Lightning that leaps from the struck foe to the nearest other one.
  function chainLightning(spell, from, hops, hit) {
    if (hops <= 0) return;
    const mods = S.mods || recomputeMods();
    let best = null, bestD = 9;
    for (const en of S.enemies) {
      if (en.dead || hit.has(en)) continue;
      const ep = en.root.getPosition();
      const d = Math.hypot(deltaX(ep.x, from.x), deltaZ(ep.z, from.z));
      if (d < bestD) { bestD = d; best = en; }
    }
    if (!best) return;
    hit.add(best);
    const bp = best.root.getPosition().clone().add(new pc.Vec3(0, 0.9, 0));
    if (SFXV) {
      SFXV.tether(Object.assign({}, spell, { radius: 0.7, duration: 0.35 }), from, bp, 0.7, 0.35);
      SFXV.impact(spell, bp.x, bp.y, bp.z, 1.0);
    }
    SFX.play('impact_' + ((VaelwynMagic.ELEMENTS[spell.element] || {}).sfx || spell.element), { vol: 0.42, rate: 1.5 });
    hurtEnemy(best, VaelwynMagic.damageOf(spell, mods, best) * 0.6, spell, from);
    chainLightning(spell, bp, hops - 1, hit);
  }

  function launchOneProjectile(spell, origin, dir, flash, lift) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    // the projectile itself is drawn by the particle trail; this carrier is an
    // invisible transform that follows the flight and holds its light
    const carrier = new pc.Entity('spell', S.app);
    // leave the palm, not the lens; if a wall is right at the hand, start
    // tight against it so the first step strikes the face instead of a point
    let lead = 0.42;
    if (pointBlocked(origin.x + dir.x * lead, origin.y + dir.y * lead, origin.z + dir.z * lead, 0.06, 0.03, 0.03)) lead = 0.04;
    carrier.setPosition(origin.x + dir.x * lead, origin.y + dir.y * lead, origin.z + dir.z * lead);
    S.app.root.addChild(carrier);
    const big = (spell.power || 0) >= 24;
    const volley = (spell.volley || 1) > 1;
    const light = new pc.Entity('spelllight', S.app);
    light.addComponent('light', {
      type: 'omni', color: new pc.Color(colour[0], colour[1], colour[2]),
      intensity: big ? 0.9 : 0.45, range: volley ? 5 : big ? 9 : 6, castShadows: false
    });
    carrier.addChild(light);
    // one launch flash per cast, even when a volley fans out several bolts
    if (SFXV && flash !== false) SFXV.projectileStart(spell, origin, dir);

    const speed = spell.speed || 26;
    const vel = dir.clone().mulScalar(speed);
    if (lift) vel.y += lift;
    const world = S.world;
    const life = spell.range ? Math.min(4, spell.range / speed + 0.6) : 2.2;
    const struck = new Set();
    const maxPierce = spell.pierce ? (spell.pierce === true ? 3 : spell.pierce) : 1;
    const uid = ++boltUid;
    carrier.__age = 0;

    S.effects.push({
      entity: carrier, t: 0, maxLife: life, life,
      update: (e, dt) => {
        const p = e.getPosition();
        if (!spell.noGravity) vel.y -= 2.4 * dt;
        const nx = p.x + vel.x * dt, ny = p.y + vel.y * dt, nz = p.z + vel.z * dt;
        e.setPosition(nx, ny, nz);
        e.__age += dt;
        if (SFXV) SFXV.projectileTrail(spell, nx, ny, nz, dt, vel, e.__age, uid);

        // enemy hit: a piercing shaft passes through up to maxPierce targets,
        // anything else bursts on the first one
        for (const en of S.enemies) {
          if (en.dead || struck.has(en)) continue;
          const ep = en.root.getPosition();
          const dx = deltaX(ep.x, nx), dy = ny - (ep.y + (en.aimH || 1)), dz = deltaZ(ep.z, nz);
          const hr = (en.hitR || 0.8) + 0.25;
          if (dx * dx + dy * dy + dz * dz < hr * hr) {
            struck.add(en);
            const at = new pc.Vec3(nx, ny, nz);
            impact(spell, at);
            if (spell.chain) chainLightning(spell, at, spell.chain, new Set([en]));
            if (struck.size >= maxPierce) { e.destroy(); return false; }
            break;
          }
        }
        // wall, tree, rock or prop: burst on the face it struck
        if (pointBlocked(nx, ny, nz, 0.06, 0.03, 0.03)) {
          impact(spell, new pc.Vec3(p.x, p.y, p.z));
          e.destroy();
          return false;
        }
        // ground hit
        const gh = world.height(nx, nz);
        if (ny <= gh + 0.1) {
          impact(spell, new pc.Vec3(nx, gh + 0.1, nz));
          e.destroy();
          return false;
        }
        // stray workings fizzle out once they leave the traveller far behind
        if (e.__age >= life || Math.hypot(nx - S.player.position.x, nz - S.player.position.z) > 64) { e.destroy(); return false; }
        return true;
      }
    });
  }

  function impact(spell, point) {
    S.lastImpact = { id: spell.id || spell.name || 'probe', at: [point.x, point.y, point.z], t: S.playT };
    const radius = Math.max(0.9, spell.radius || 1.5) * ((spell.volley || 1) > 1 ? 0.85 : 1);
    const el = spell.element || 'fire';
    if (el === 'fire') SFX.play(Math.random() < 0.5 ? 'impact_fire_1' : 'impact_fire_2', { vol: 0.65 });
    else SFX.play('impact_' + ((VaelwynMagic.ELEMENTS[el] || {}).sfx || el), { vol: 0.65 });
    if ((spell.power || 0) >= 34) SFX.play('impact_big', { vol: 0.4 });

    if (SFXV) SFXV.impact(spell, point.x, point.y, point.z, radius);

    damageArea(point, radius, spell);
    applySurface(spell, point);
    addShake(0.18);
  }

  function damageArea(point, radius, spell) {
    const mods = S.mods || recomputeMods();
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const dist = Math.hypot(deltaX(ep.x, point.x), (point.y - (ep.y + 0.9)) * 0.6, deltaZ(ep.z, point.z));
      if (dist > radius + 0.6) continue;
      const dmg = VaelwynMagic.damageOf(spell, mods, en) * (1 - clamp(dist / (radius + 0.6), 0, 0.6));
      hurtEnemy(en, dmg, spell, point);
    }
  }

  function hurtEnemy(en, dmg, spell, from, opts) {
    if (en.dead) return;
    opts = opts || {};
    dmg = Math.max(0, dmg);
    en.hp -= dmg;
    en.flash = 1;
    en.aggro = 8;
    en.react = opts.heavy ? 0.42 : 0.28;
    en.hurtT = opts.heavy ? 0.5 : 0.3;
    const rawStatus = spell && spell.status;
    const st = typeof rawStatus === 'string'
      ? Object.assign({ id: rawStatus }, VaelwynMagic.STATUS[rawStatus] || {})
      : rawStatus;
    if (st && st.id) en.statuses[st.id] = { t: st.duration || 3, dps: st.dps || 0 };
    // knockback (only from a real world point; damage-over-time has none).
    // Heavier blows and Strength's knockback node push further; elites resist.
    if (from && Number.isFinite(from.x) && Number.isFinite(from.z)) {
      const ep = en.root.getPosition();
      const dx = ep.x - from.x, dz = ep.z - from.z;
      const len = Math.hypot(dx, dz) || 1;
      const mods = S.mods || {};
      const push = opts.knock !== undefined
        ? opts.knock * (1 + (mods.knockback || 0) * 2) * (en.elite ? 0.55 : 1)
        : VaelwynCombat.knockbackFor({ knock: 0.35 }, mods, en.elite);
      let nx = wrapX(ep.x + (dx / len) * push), nz = wrapZ(ep.z + (dz / len) * push);
      if (S.world.surface(nx, nz) === 'water') { nx = ep.x; nz = ep.z; }
      const gy = S.world.height(nx, nz);
      if (en.T && en.T.hop ? true : !npcBlocked(nx, nz, gy, 0.3)) {
        en.root.setPosition(nx, gy, nz);
        en.x = nx; en.z = nz; en.y = gy;
        en.home = en.home || { x: nx, z: nz };
      }
    }
    // recoil clip: a stagger frame for every rig that has one
    if (en.hp > 0) {
      if (en.bank === 'npc' && en.st && npcHasClip(en.st.bank, 'hit')) {
        npcOneShot(en.st, 'hit', 0.34, 1.15);
      } else if (en.bank === 'ual' && en.modelRoot && ANIM.bank && ANIM.bank.clips.Hit_Chest) {
        animOneShot(animState(en.modelRoot), 'Hit_Chest', 0.34, 1.1);
      }
    }
    if (en.hp <= 0) killEnemy(en);
  }

  const ENEMY_WEAPON_DROPS = {
    bandit: ['dagger_A', 'sword_A', 'axe_A'],
    hostile_knight: ['sword_B', 'shield_A', 'halberd'],
    rogue_adventurer: ['dagger_B', 'fistweapon_A', 'sword_C'],
    dark_mage: ['wand_wooden', 'staff_ember', 'staff_frost', 'wand_A'],
    bandit_archer: ['bow_A_withString', 'bow_B_withString'],
    goblin: ['dagger_A', 'staff_A', 'hammer_A'],
    skeleton: ['sword_A', 'spear_A', 'shield_B'],
    orc: ['axe_B', 'hammer_B', 'staff_B'],
    demon: ['staff_wraith', 'sword_E', 'axe_C']
  };
  function acquireWeapon(id, autoEquip) {
    if (!id || !VaelwynProgression.WEAPON_FIT[id]) return false;
    const added = VaelwynProgression.grantWeapon(S.look, id);
    if (added) {
      toast(t('toast.weaponFound', { name: weaponLabel(id) }), 2800);
      SFX.play('equip', { vol: 0.65 });
    }
    if (added && S.items.length < 10) { S.items.push(id); rebuildItemBar(); }
    if (autoEquip) {
      const res = VaelwynProgression.equipWeapon(S.look, id);
      if (res.ok) {
        S.previewWeapon = id;
        if (S.ready && S.body) dressPlayer();
      }
    }
    persist();
    return added;
  }
  function unequipWeapon() {
    if (!S.look.weapon) return false;
    VaelwynProgression.equipWeapon(S.look, '');
    S.previewWeapon = '';
    if (S.ready && S.body) dressPlayer();
    toast(t('toast.unarmed'), 2000);
    SFX.play('ui_toggle', { vol: 0.5 });
    persist();
    return true;
  }

  function killEnemy(en) {
    if (en.dead) return;
    en.dead = true;
    en.statuses = {};
    en.flash = 0.6;
    S.enemies = S.enemies.filter((x) => x !== en);
    S.stats.kills = (S.stats.kills || 0) + 1;
    if (en.elite) S.stats.eliteKills = (S.stats.eliteKills || 0) + 1;
    const T = en.T || {};
    const gain = T.points || (en.elite ? 5 : 2);
    SFX.play('defeat', { vol: 0.7, rate: en.elite ? 0.85 : 1 });
    toast((en.elite ? t('toast.killElite') : t('toast.kill')) + ' +' + t('toast.points', { n: gain }), 2600);
    addPoints(gain);
    if (S.exp) S.exp.coins = (S.exp.coins || 0) + Exploration.rewardFor(en);
    const pool = ENEMY_WEAPON_DROPS[en.type];
    if (pool && pool.length) {
      const unowned = pool.filter((w) => !VaelwynProgression.weaponOwned(S.look, w));
      if (unowned.length) acquireWeapon(unowned[S.stats.kills % unowned.length], false);
    }
    buildTree();
    addShake(en.elite ? 0.32 : 0.2);
    // fall/shrink away; rigs with a death clip play it before sinking
    const root = en.root;
    const s0 = en.scale0 || 1;
    const deathClip = en.bank === 'npc' && en.st && npcHasClip(en.st.bank, 'death') ? 'death'
      : (en.bank === 'ual' && ANIM.bank && ANIM.bank.clips.Death01 ? 'Death01' : null);
    if (deathClip) {
      if (en.bank === 'npc') npcOneShot(en.st, deathClip, 0.9, 1);
      else if (en.modelRoot) animOneShot(animState(en.modelRoot), deathClip, 0.9, 1);
    }
    const life = deathClip ? 1.0 : 0.55;
    S.effects.push({
      entity: root, t: 0, maxLife: life, life,
      update: (e, dt, k) => {
        if (deathClip) {
          if (en.st) { en.st.t += dt; npcStep(en.st, dt); }
          else if (en.modelRoot) {
            const st = animState(en.modelRoot);
            st.t += dt; animStep(st, dt);
          }
          if (k > 0.55) e.setLocalScale(s0 * (1 - (k - 0.55) * 1.6), s0 * Math.max(0.05, 1 - (k - 0.55) * 1.8), s0 * (1 - (k - 0.55) * 1.6));
        } else {
          e.setLocalScale(s0 * (1 + k * 0.4), s0 * Math.max(0.05, 1 - k), s0 * (1 + k * 0.4));
          e.translateLocal(0, dt * 0.6, 0);
        }
        if (k >= 1) { e.destroy(); return false; }
        return true;
      }
    });
  }

  function castCone(spell, origin, dir, reach) {
    const range = Math.min(spell.range || 10, (reach || 70) + 1.0);
    const half = (spell.radius || 6) / 2;
    if (SFXV) SFXV.cone(spell, origin, dir, range, half);

    // damage everything in the wedge
    const mods = S.mods || recomputeMods();
    const flat = new pc.Vec3(dir.x, 0, dir.z).normalize();
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const tx = deltaX(origin.x, ep.x), tz = deltaZ(origin.z, ep.z);
      const dist = Math.hypot(tx, tz);
      if (dist > range) continue;
      const dot = dist > 0.001 ? (tx / dist) * flat.x + (tz / dist) * flat.z : 1;
      if (dot < 0.55) continue;
      // wind workings with a `push` rating shove harder than an ordinary blast
      const knock = spell.push ? Math.max(0.35, spell.push * 0.22) : undefined;
      hurtEnemy(en, VaelwynMagic.damageOf(spell, mods, en), spell, origin, knock !== undefined ? { knock } : undefined);
    }
    applySurface(spell, origin.clone().add(dir.clone().mulScalar(Math.min(4, range))));
  }

  function castBeam(spell, origin, dir, reach) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const range = Math.min(spell.range || 14, (reach || 70) + 0.3);
    if (SFXV) SFXV.beam(spell, origin, dir, range, spell.radius || 2);

    // a short-lived light at the mouth of the beam
    const light = new pc.Entity('beamlight', S.app);
    light.addComponent('light', { type: 'omni', color: new pc.Color(colour[0], colour[1], colour[2]), intensity: 1.2, range: 12, castShadows: false });
    light.setPosition(origin.x + dir.x * 2.5, origin.y - 0.2 + dir.y * 2.5, origin.z + dir.z * 2.5);
    addEffect(light, 0.32, (ent, dt, k) => {
      if (ent.light) ent.light.intensity = 1.2 * (1 - k);
      if (k >= 1) { ent.destroy(); return false; }
      return true;
    });

    // continuous damage along the beam
    const mods = S.mods || recomputeMods();
    const perpLimit = 1.8 + (spell.radius || 2) * 0.35;
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const tx = deltaX(origin.x, ep.x), ty = ep.y + 1 - origin.y, tz = deltaZ(origin.z, ep.z);
      const along = tx * dir.x + ty * dir.y + tz * dir.z;
      if (along < 0 || along > range) continue;
      const px = tx - dir.x * along, py = ty - dir.y * along, pz = tz - dir.z * along;
      if (Math.sqrt(px * px + py * py + pz * pz) > perpLimit) continue;
      hurtEnemy(en, VaelwynMagic.damageOf(spell, mods, en) * 0.55, spell, origin);
    }
    applySurface(spell, origin.clone().add(dir.clone().mulScalar(Math.min(range, 6))));
    addShake(0.1);
  }

  // Real, temporary plants share three materials; each patch grows as one group.
  let plantMats;
  function growPlants(point, radius) {
    if (!S.world || S.world.surface(point.x, point.z) === 'water') return;
    if (!plantMats) {
      plantMats = [[0.22, 0.52, 0.17], [0.96, 0.65, 0.78], [1, 0.83, 0.26]].map(c => {
        const m = new pc.StandardMaterial(); m.diffuse = new pc.Color(...c); m.update(); return m;
      });
    }
    const root = new pc.Entity('grown flowers', S.app);
    root.setPosition(point.x, S.world.height(point.x, point.z), point.z);
    const part = (type, mat, x, y, z, sx, sy, sz) => {
      const e = new pc.Entity('plant part', S.app);
      e.addComponent('render', { type, material: plantMats[mat], castShadows: false });
      root.addChild(e); e.setLocalPosition(x, y, z); e.setLocalScale(sx, sy, sz);
    };
    for (let i = 0; i < 10; i++) {
      const a = i * 2.39996, r = radius * Math.sqrt((i + 0.5) / 10) * 0.85;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = S.world.height(point.x + x, point.z + z) - S.world.height(point.x, point.z);
      part('cylinder', 0, x, y + 0.22, z, 0.045, 0.44, 0.045);
      part('sphere', 1, x, y + 0.45, z, 0.28, 0.18, 0.28);
      part('sphere', 2, x, y + 0.53, z, 0.1, 0.08, 0.1);
    }
    if (S.plants.length >= 8) {
      const old = S.plants.shift(); old.dead = true; old.root.destroy();
    }
    const patch = { root, dead: false }; S.plants.push(patch);
    addEffect(root, 45, (ent, dt, t) => {
      if (patch.dead) return false;
      if (t >= 1) { ent.destroy(); S.plants = S.plants.filter(p => p !== patch); return false; }
      const k = Math.min(1, Math.max(0.01, t * 45 / 0.8)); ent.setLocalScale(k, k, k);
      if (patch.to) {
        const p = ent.getPosition(), q = patch.to;
        ent.setPosition(p.x + (q.x - p.x) * Math.min(1, dt * 2), p.y + (q.y - p.y) * Math.min(1, dt * 2), p.z + (q.z - p.z) * Math.min(1, dt * 2));
      }
      return true;
    });
  }
  function movePlants(point) {
    const p = S.player.position;
    for (const patch of S.plants) {
      if (patch.dead) continue;
      const q = patch.root.getPosition();
      if (tdist(q.x, q.z, p.x, p.z) <= 20)
        patch.to = { x: point.x, y: S.world.height(point.x, point.z), z: point.z };
    }
  }

  function castField(spell, point) {
    if (spell.id === 'growth' || spell.id === 'sunfield' || spell.id === 'thornvines') growPlants(point, spell.radius || 4);
    const radius = spell.radius || 5;
    if (SFXV) SFXV.field(spell, point, radius, spell.duration || 3);

    const mods = S.mods || recomputeMods();
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      if (Math.hypot(deltaX(point.x, ep.x), deltaZ(point.z, ep.z)) > radius) continue;
      hurtEnemy(en, VaelwynMagic.damageOf(spell, mods, en), spell, point);
    }
    scatterGround(point, radius, spell);
    applySurface(spell, point);
  }

  function castPulse(spell, point) {
    const colour = VaelwynMagic.ELEMENTS[spell.element].colour;
    const radius = spell.radius || 5;
    // a lamp-spell with no range opens around the caster, not far down the road
    const selfCentred = !!(spell.light && !spell.range);
    if (selfCentred) point = new pc.Vec3(S.player.position.x, S.player.position.y + 1.0, S.player.position.z);
    if (SFXV) SFXV.pulse(spell, point, radius);
    // Gleam (and light fusions) also leave a drifting lamp
    if (spell.light) summonMageLight(spell.duration || 20, selfCentred ? null : point, colour);
    damageArea(point, radius, spell);
    applySurface(spell, point);
  }

  // A drifting lamp of light for Gleam / Lantern Step. One at a time: casting
  // again replaces the old one, and it fades out after `duration` seconds.
  function summonMageLight(duration, at, colour) {
    if (S.mageLight) S.mageLight.destroy();
    const l = new pc.Entity('magelight', S.app);
    const c = colour || [1, 0.95, 0.78];
    l.addComponent('light', { type: 'omni', color: new pc.Color(c[0], c[1], c[2]), intensity: 1.5, range: 18, castShadows: false });
    const p = at || S.player.position;
    l.setPosition(p.x, (at ? p.y + 1.4 : p.y + 2.0), p.z);
    S.app.root.addChild(l);
    S.mageLight = l;
    const life = Math.max(2, duration || 20);
    addEffect(l, life, (ent, dt) => {
      if (S.mageLight !== ent) { if (ent.destroy) ent.destroy(); return false; }
      if (at) return true; // placed lamp stays where it landed
      const pp = S.player.position;
      ent.setPosition(pp.x, pp.y + 2.0, pp.z);
      return true;
    });
    // remove the light when its duration ends
    setTimeout(() => { if (S.mageLight === l) { S.mageLight = null; if (l.destroy) l.destroy(); } }, life * 1000);
    return l;
  }

  function castTether(spell, origin, dir, land, reach) {
    if (spell.id === 'vinebind') movePlants(land || aimPoint(dir));
    // find the nearest enemy in front, otherwise lash whatever the aim found
    const range = Math.min(spell.range || 18, (reach || 70) + 0.3);
    let best = null, bestDist = 1e9;
    for (const en of S.enemies) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const tx = deltaX(origin.x, ep.x), ty = ep.y + 1 - origin.y, tz = deltaZ(origin.z, ep.z);
      const along = tx * dir.x + ty * dir.y + tz * dir.z;
      if (along < 0.5 || along > range) continue;
      const px = tx - dir.x * along, py = ty - dir.y * along, pz = tz - dir.z * along;
      if (Math.sqrt(px * px + py * py + pz * pz) > 2.4) continue;
      if (along < bestDist) { bestDist = along; best = en; }
    }
    const point = best
      ? best.root.getPosition().clone().add(new pc.Vec3(0, 0.9, 0))
      : (land ? land.clone() : aimPoint(dir));
    if (best) hurtEnemy(best, VaelwynMagic.damageOf(spell, S.mods || recomputeMods(), best), spell, origin);

    const from = origin.clone().add(new pc.Vec3(0, -0.25, 0));
    if (SFXV) SFXV.tether(spell, from, point, spell.radius || 2.2, spell.duration || 2);
    if (best) scatterGround(best.root.getPosition(), 2.2, spell);
    applySurface(spell, point);
  }

  function castSelf(spell, origin) {
    const p = S.player.position;
    const fwd = S.camera.forward.clone(); fwd.y = 0;
    if (fwd.length() > 0.001) fwd.normalize();
    const cp = S.camera.getPosition();
    // the aura opens around the caster: from the palm when we have one, else the lens
    const castFrom = origin ? origin.clone() : new pc.Vec3(cp.x, cp.y, cp.z);
    if (SFXV) SFXV.self(spell, castFrom, fwd);

    if (spell.teleport) {
      const ox = p.x, oz = p.z;
      let nx = ox + fwd.x * spell.teleport;
      let nz = oz + fwd.z * spell.teleport;
      if (S.world.surface(nx, nz) !== 'water') {
        S.step = { t: 0, moved: false, spell, to: { x: nx, y: S.world.height(nx, nz) + 0.1, z: nz } };
        toast(t('toast.stepThrough'), 1600);
      }
    }
    if (spell.armour) {
      S.ward = { t: spell.duration || 8, armour: spell.armour };
      SFX.play('ward', { vol: 0.7 });
      toast(t('toast.ward', { n: Math.round(spell.duration || 8) }), 2200);
    }
    if (spell.light) summonMageLight(spell.duration || 20, null, VaelwynMagic.ELEMENTS[spell.element].colour);
    if (spell.haste) {
      // Jilwer (and wind-woven workings): the stride quickens for a while
      const dur = spell.duration || 8;
      S.haste = { t: dur, max: dur, mul: Math.min(2.1, spell.haste) };
      SFX.play('cast_wind', { vol: 0.4, rate: 1.32 });
      toast(t('toast.haste', { n: Math.round(dur) }), 2000);
    }
    applySurface(spell, S.player.position);
  }

  // --- wind flight ---------------------------------------------------------
  // Wind Flight lifts the traveller off the ground for a time: Space climbs,
  // Ctrl or C dives, Shift speeds the glide. Mana is drawn every second in
  // the air; when the working's time is up (or the pool runs dry) the wind
  // lets go and gravity brings you down. Casting it again settles you early.
  const FLIGHT_UPKEEP = 2.4;   // mana per second while airborne
  const FLIGHT_CLIMB = 5.6;    // metres per second up or down
  function startFlight(spell) {
    if (S.testFlight) return;
    if (S.flight) { endFlight(false); return; }
    if (S.mount) clearMount(true);
    const dur = Math.max(3, spell.flight || spell.duration || 12);
    S.flight = { t: dur, max: dur, upkeep: FLIGHT_UPKEEP };
    if (S.player) S.player.grounded = false;
    SFX.play('ward', { vol: 0.5, rate: 1.25 });
    toast(t('toast.flightOn', { n: Math.round(dur) }), 2300);
    S.hudDirty = true;
  }
  function endFlight(expired) {
    if (!S.flight) return;
    S.flight = null;
    if (expired) {
      toast(t('toast.flightFade'), 1800);
      SFX.play('magic_fail', { vol: 0.28, rate: 0.82 });
    } else {
      toast(t('toast.flightLand'), 1400);
      SFX.play('land_grass', { vol: 0.26, rate: 1.25 });
    }
    S.hudDirty = true;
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
      if (SFXV) SFXV.reaction(r.kind, point.x, point.y, point.z);
      if (!S.reactionNotice || Date.now() - S.reactionNotice > 4500) {
        S.reactionNotice = Date.now();
        const label = I.L('react.' + spell.element + '.' + surf, r.label);
        toast(label + '.', 2000);
      }
      if (r.kind === 'ignite' || r.kind === 'steam') scatterGround(point, 1.6, spell);
      if (r.kind === 'bloom' || r.kind === 'soak') scatterGround(point, 2.2, spell, true);
    }
  }

  function decalColour(kind, element) {
    switch (kind) {
      case 'ignite': case 'scorch': return [0.2, 0.17, 0.14];
      case 'steam': return [0.82, 0.86, 0.88];
      case 'bloom': return [0.42, 0.58, 0.3];
      case 'crack': return [0.38, 0.34, 0.3];
      case 'damp': case 'soak': return [0.3, 0.35, 0.32];
      case 'mound': return [0.42, 0.35, 0.26];
      case 'ripple': return [0.4, 0.58, 0.62];
      default: return VaelwynMagic.ELEMENTS[element] ? VaelwynMagic.ELEMENTS[element].colour.map((v) => v * 0.5) : [0.4, 0.4, 0.4];
    }
  }

  function spawnDecal(point, radius, colour, kind) {
    if (S.decals.length > 46) {
      const old = S.decals.shift();
      if (old.entity) old.entity.destroy();
    }
    const segs = 18, rings = 3;
    // The centre and every ring vertex sit on the terrain relative to point.y:
    // a surface point captured in mid-air (Wind Gust, beams) must still lay flat.
    const pos = [0, S.world.height(point.x, point.z) - point.y + 0.06, 0], idx = [], uv = [0.5, 0.5];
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
    m.useLighting = false;
    m.roughness = 1;
    m.opacity = 0.55;
    m.blendType = pc.BLEND_NORMAL;
    m.depthWrite = false;
    m.cull = pc.CULLFACE_NONE;
    // soft radial falloff from the CC0 sprite set so stains feather into the ground
    const soft = VFX && VFX.textures ? VFX.textures.circle_04 : null;
    if (soft) {
      m.opacityMap = soft;
      m.opacityMapChannel = 'a';
    }
    m.update();
    const e = buildMeshEntity('decal-' + kind, { pos, idx, uv }, m, {});
    e.render && (e.render.meshInstances[0].castShadows = false);
    e.setPosition(point.x, point.y, point.z);
    S.app.root.addChild(e);
    S.decals.push({ entity: e, life: 60, t: 0, material: m, baseOpacity: 0.55 });
  }

  // small scattering of motes / leaves / petals for surface feedback
  function scatterGround(point, radius, spell, gentle) {
    if (SFXV && point) SFXV.scatter(spell, point.x, point.y, point.z, radius, !!gentle);
  }



  // ------------------------------------------------------------------ physical combat
  // Weapon archetypes: reach/arc drive both the hit test and the swing VFX so
  // what you see on screen is the real strike volume. Damage scales with the
  // Strength/Spellblade path modifiers (mods.power).
  const VM_TWEAK = VaelwynProgression.VM_TWEAK || {};
  const WEAPON_COMBAT = VaelwynCombat.WEAPON_COMBAT;
  const WEAPON_COLOURS = VaelwynCombat.WEAPON_COLOURS;
  function currentCombat() {
    const wid = S.look.weapon || '';
    const cat = wid ? weaponCategory(wid) : 'fists';
    return { id: wid, cat, cfg: WEAPON_COMBAT[cat] || WEAPON_COMBAT.fists };
  }

  function attackWeapon() {
    if (!S.ready || S.screen !== '__game' || S.optionsInGame || S.panel || S.editing) return false;
    if (S.attackCd > 0 || !S.player) return false;
    const W = currentCombat();
    const cfg = W.cfg;
    const p = S.player.position;
    const heavy = !!cfg.heavy;
    S.attackCd = cfg.cd;
    S.attackT = cfg.dur;
    S.attackDur = cfg.dur;
    S.attackRate = cfg.rate || 1.25;
    if (cfg.altClip) {
      S.punchHand = (S.punchHand || 0) ^ 1;
      S.attackClip = S.punchHand ? cfg.altClip : cfg.clip;
    } else {
      S.attackClip = cfg.clip;
    }
    S.attackKick++;
    S.swing = {
      t: 0, dur: cfg.dur, hitAt: cfg.hitAt, cfg, cat: W.cat, heavy, ranged: !!cfg.ranged,
      x: p.x, y: p.y, z: p.z, yaw: S.yaw, done: false
    };
    if (SFXV) {
      SFXV.weaponSwing({
        x: p.x, z: p.z, y: p.y, yaw: S.yaw, reach: cfg.reach, arc: cfg.arc, dur: cfg.dur,
        motion: cfg.motion, heavy, ranged: cfg.ranged, color: WEAPON_COLOURS[W.cat],
        height: S.mode === 'fps' ? 1.15 : 1.2
      });
    }
    if (cfg.ranged) {
      SFX.play('swing_2', { vol: 0.42, rate: 1.5 });
    } else {
      SFX.play(heavy ? 'swing_1' : 'swing_2', { vol: 0.52, rate: 0.92 + Math.random() * 0.2 });
    }
    return true;
  }

  function meleeDamage(cfg, charged) {
    return VaelwynCombat.strikeDamage(cfg, S.mods, charged);
  }

  function resolveMeleeHit(sw) {
    const cfg = sw.cfg;
    const p = S.player.position;
    const yawR = sw.yaw * Math.PI / 180;
    const fx = -Math.sin(yawR), fz = -Math.cos(yawR);
    const charged = S.meleeCharge > 0;
    const dmg = meleeDamage(cfg, charged);
    if (charged) S.meleeCharge = 0;
    const from = new pc.Vec3(p.x, p.y, p.z);
    const hits = [];
    for (const en of S.enemies.slice()) {
      if (en.dead) continue;
      const ep = en.root.getPosition();
      const dx = deltaX(p.x, ep.x), dz = deltaZ(p.z, ep.z);
      const d = Math.hypot(dx, dz);
      const r = en.hitR || 0.6;
      if (!VaelwynCombat.inStrike(cfg, fx, fz, dx, dz, d, r)) continue;
      if (Math.abs((ep.y + (en.aimH || 1)) - (p.y + 1)) > 2.8) continue;
      hits.push({ en, d, ep });
    }
    hits.sort((a, b) => a.d - b.d);
    if (hits.length) {
      let anyHeavy = false;
      hits.forEach((h, i) => {
        const en = h.en;
        const mult = i === 0 ? 1 : 0.7;
        const ey = h.ep.y + (en.aimH || 1) * (en.scale0 || 1);
        if (SFXV) SFXV.weaponHit(h.ep.x, ey, h.ep.z, { heavy: sw.heavy });
        S.enemyFlashT = 0;
        hurtEnemy(en, dmg * mult, null, from, { knock: cfg.knock === undefined ? 0.6 : cfg.knock, heavy: sw.heavy });
        if (en.type === 'hostile_knight' || en.type === 'bandit' && en.T && en.T.bank === 'npc') anyHeavy = true;
      });
      const first = hits[0];
      SFX.play(anyHeavy ? 'sword_clash' : 'sword_slice', { vol: 0.62, rate: 0.94 + Math.random() * 0.16 });
      addShake(charged ? 0.3 : sw.heavy ? 0.28 : 0.18);
      S.hitStop = Math.max(S.hitStop || 0, sw.heavy || charged ? VaelwynCombat.HITSTOP.heavy : VaelwynCombat.HITSTOP.light);
      S.stats.meleeHits = (S.stats.meleeHits || 0) + hits.length;
      if (charged && SFXV) {
        SFXV.impact({ id: 'ember', element: 'fire', form: 'pulse', power: 10, radius: 1.1 }, first.ep.x, first.ep.y + 1, first.ep.z, 1.1);
      }
      S.hudDirty = true;
      return;
    }
    // nothing living in reach: the swing meets the ground, a wall or water
    const tx = wrapX(p.x + fx * cfg.reach * 0.78), tz = wrapZ(p.z + fz * cfg.reach * 0.78);
    const gy = S.world.height(tx, tz);
    let surf = S.world.surface(tx, tz);
    if (surf === 'rock') surf = 'stone';
    if (surf === 'mud' || surf === 'organic') {
      if (npcBlocked(tx, tz, gy, 0.2)) surf = 'wood';
    }
    if (SFXV) SFXV.envHit(tx, gy + 0.12, tz, surf === 'stone' ? 'stone' : surf === 'wood' ? 'wood' : surf === 'water' ? 'water' : 'soil', { heavy: sw.heavy });
    if (surf === 'water') SFX.play('impact_water', { vol: 0.32, rate: 1.25 });
    else if (surf === 'stone' || surf === 'wood') { SFX.play('sword_clash', { vol: 0.3, rate: 1.3 }); addShake(sw.heavy ? 0.14 : 0.08); }
    else if (Math.random() < 0.6) SFX.play('impact_earth', { vol: 0.26, rate: 1.35 });
    S.hitStop = Math.max(S.hitStop || 0, VaelwynCombat.HITSTOP.ground);
  }

  function resolveBowShot(sw) {
    const cfg = sw.cfg;
    const p = S.player.position;
    const start = new pc.Vec3(p.x, p.y + 1.25, p.z);
    const yawR = sw.yaw * Math.PI / 180, pitchR = S.pitch * Math.PI / 180;
    const aim = new pc.Vec3(-Math.sin(yawR) * Math.cos(pitchR), Math.sin(pitchR), -Math.cos(yawR) * Math.cos(pitchR));
    const maxD = cfg.reach;
    let end = start.clone().add(aim.clone().mulScalar(maxD));
    let hitEn = null;
    // march along the arrow: terrain and solid walls stop it before creatures
    // behind them can be hit
    for (let d = 0.8; d <= maxD; d += 0.4) {
      const x = wrapX(start.x + aim.x * d), y = start.y + aim.y * d, z = wrapZ(start.z + aim.z * d);
      const gy = S.world.height(x, z);
      if (y <= gy + 0.1 || npcBlocked(x, z, gy, 0.15)) { end = new pc.Vec3(x, Math.max(gy + 0.12, y), z); break; }
      for (const en of S.enemies.slice()) {
        if (en.dead) continue;
        const ep = en.root.getPosition();
        const ex = deltaX(x, ep.x), ey = y - (ep.y + (en.aimH || 1)), ez = deltaZ(z, ep.z);
        const rr = (en.hitR || 0.8) + 0.3;
        if (ex * ex + ey * ey + ez * ez < rr * rr) { hitEn = en; end = new pc.Vec3(x, y, z); break; }
      }
      if (hitEn) break;
    }
    if (SFXV) SFXV.strikeLine('bow', start, end);
    SFX.play('swing_1', { vol: 0.4, rate: 1.75 });
    if (hitEn) {
      const charged = S.meleeCharge > 0;
      const dmg = meleeDamage(cfg, charged);
      if (charged) S.meleeCharge = 0;
      if (SFXV) SFXV.weaponHit(end.x, end.y, end.z, { heavy: false });
      hurtEnemy(hitEn, dmg, null, new pc.Vec3(p.x, p.y, p.z), { knock: cfg.knock || 0.3 });
      SFX.play('sword_slice', { vol: 0.5, rate: 1.35 });
      addShake(0.1);
      S.stats.meleeHits = (S.stats.meleeHits || 0) + 1;
    } else {
      const surf = S.world.surface(end.x, end.z);
      if (SFXV) SFXV.envHit(end.x, end.y, end.z, surf === 'stone' ? 'stone' : surf === 'water' ? 'water' : 'soil', { heavy: false });
    }
  }

  function updateSwing(dt) {
    S.attackCd = Math.max(0, S.attackCd - dt);
    S.attackT = Math.max(0, S.attackT - dt);
    if (S.meleeCharge > 0) S.meleeCharge = Math.max(0, S.meleeCharge - dt);
    const sw = S.swing;
    if (!sw) return;
    sw.t += dt;
    if (!sw.done && sw.t >= sw.hitAt) {
      sw.done = true;
      if (sw.ranged) resolveBowShot(sw);
      else resolveMeleeHit(sw);
    }
    if (sw.t >= sw.dur) S.swing = null;
  }

  // ------------------------------------------------------------------ character rig
  // The outfit GLBs ship in a T-pose with no clips, so limbs are posed by
  // rotating bones from their rest transforms in model space.
  const RIG_BONES = ['spine_02', 'Head', 'upperarm_r', 'lowerarm_r', 'upperarm_l', 'lowerarm_l', 'thigh_l', 'calf_l', 'thigh_r', 'calf_r'];
  const _q0 = new pc.Quat(), _q1 = new pc.Quat(), _q2 = new pc.Quat(), _q3 = new pc.Quat();
  const FPS_ARM_SPREAD = [['upperarm_l', 30], ['upperarm_r', -30]];
  const _pose = {};
  const _weaponTint = new Map();

  function getRig(entity) {
    if (!entity) return null;
    if (entity.__rig) return entity.__rig;
    const rig = {};
    let any = false;
    for (const name of RIG_BONES) {
      const node = entity.findByName(name);
      if (!node) { rig[name] = null; continue; }
      const chain = [];
      for (let n = node.parent; n && n !== entity; n = n.parent) chain.push(n);
      rig[name] = { node, chain, rest: node.getLocalRotation().clone() };
      any = true;
    }
    if (!any) return null;
    entity.__rig = rig;
    return rig;
  }

  function setPose(info, dx, dy, dz) {
    if (!info) return;
    if (!dx && !dy && !dz) { info.node.setLocalRotation(info.rest); return; }
    _q0.set(0, 0, 0, 1);
    for (let i = info.chain.length - 1; i >= 0; i--) _q0.mul(info.chain[i].getLocalRotation());
    _q1.setFromEulerAngles(dx, dy, dz);
    _q2.copy(_q1).mul(_q0).mul(info.rest);
    _q3.copy(_q0).invert().mul(_q2);
    info.node.setLocalRotation(_q3);
  }

  // Turn the visible arms away from the centre of the first-person view.
  // Apply in model space after sampling the pose so the offset never accumulates.
  function spreadFirstPersonArms(model) {
    const rig = getRig(model);
    if (!rig) return;
    for (const [name, angle] of FPS_ARM_SPREAD) {
      const b = rig[name];
      if (!b) continue;
      _q0.set(0, 0, 0, 1);
      for (let i = b.chain.length - 1; i >= 0; i--) _q0.mul(b.chain[i].getLocalRotation());
      _q1.setFromEulerAngles(0, angle, 0);
      _q3.copy(_q0).invert().mul(_q1).mul(_q0).mul(b.node.getLocalRotation());
      b.node.setLocalRotation(_q3);
    }
  }

  const wearableDevices = new WeakMap();
  function prepareWearables(model) {
    if (model.__wearBind) return;
    const bind = model.__wearBind = {};
    const names = ['Head','neck_01','spine_03','pelvis','upperarm_l','upperarm_r',
      'lowerarm_l','lowerarm_r','hand_l','hand_r','thigh_l','thigh_r','calf_l','calf_r','foot_l','foot_r'];
    for (const name of names) {
      const bone = model.findByName(name);
      if (!bone) continue;
      const relative = bone.getWorldTransform().clone().invert().mul(model.getWorldTransform());
      bind[name] = { bone, pos: relative.getTranslation(), rot: relative.getEulerAngles(), scale: relative.getScale() };
    }
  }

  function wearableResources(app, id) {
    const device = app.graphicsDevice;
    let cache = wearableDevices.get(device);
    if (!cache) { cache = { materials: {}, pieces: {} }; wearableDevices.set(device, cache); }
    if (cache.pieces[id]) return cache.pieces[id];
    cache.pieces[id] = VaelwynWearables.geometry(id).map((g) => {
      let mat = cache.materials[g.mat];
      if (!mat) {
        const c = VaelwynWearables.COLORS[g.mat];
        mat = new pc.StandardMaterial();
        mat.diffuse = new pc.Color(c[0], c[1], c[2]);
        mat.useMetalness = true;
        mat.metalness = ['steel','silver','gold','copper','chain'].includes(g.mat) ? 0.65 : 0;
        mat.roughness = 0.72;
        mat.cull = pc.CULLFACE_NONE;
        mat.twoSidedLighting = true;
        mat.update();
        cache.materials[g.mat] = mat;
      }
      const mesh = new pc.Mesh(device);
      mesh.setPositions(new Float32Array(g.positions));
      mesh.setNormals(new Float32Array(g.normals));
      mesh.setIndices(new Uint16Array(g.indices));
      mesh.update();
      // Keep shared meshes alive while individual character instances come and go.
      mesh.incRefCount();
      return { bone: g.bone, mesh, mat };
    });
    return cache.pieces[id];
  }

  function applyGeneratedWearables(model, look) {
    const chosen = new Set();
    for (const group of [look.clothes || {}, look.accessories || {}]) {
      for (const id of Object.values(group)) if (VaelwynWearables.IDS.includes(id)) chosen.add(id);
    }
    // The robe already includes the same split skirt.
    if (chosen.has('mage_robe')) chosen.delete('mage_skirt');
    if (!chosen.size && !model.__wearPieces) return;
    prepareWearables(model);
    const pieces = model.__wearPieces || (model.__wearPieces = {});
    const frames = model.__wearFrames || (model.__wearFrames = {});
    for (const id of Object.keys(pieces)) for (const node of pieces[id]) node.__show = chosen.has(id);
    for (const id of chosen) {
      if (pieces[id]) continue;
      const nodes = pieces[id] = [];
      for (const g of wearableResources(model._app, id)) {
        const bind = model.__wearBind[g.bone];
        if (!bind) continue;
        let frame = frames[g.bone];
        if (!frame) {
          frame = frames[g.bone] = new pc.Entity('wear-frame-' + g.bone, model._app);
          bind.bone.addChild(frame);
          frame.setLocalPosition(bind.pos);
          frame.setLocalEulerAngles(bind.rot);
          frame.setLocalScale(bind.scale);
        }
        const node = new pc.Entity('wear-' + id + '-' + g.bone, model._app);
        node.addComponent('render', { meshInstances: [new pc.MeshInstance(g.mesh, g.mat, node)], castShadows: true, receiveShadows: true });
        node.__owned = true; node.__show = true;
        node.__wearFps = /^(lowerarm|hand)_/.test(g.bone);
        frame.addChild(node);
        nodes.push(node);
      }
    }
  }

  function prepareCharEntity(entity) {
    getRig(entity);
    prepareWearables(entity);
    // the wardrobe and the traveller both cast and receive the sun's shadows
    (function walk(n) {
      if (n.render) { n.render.castShadows = true; n.render.receiveShadows = true; }
      for (const c of n.children) walk(c);
    })(entity);
    return entity;
  }

  function idlePose(time, out) {
    out = out || {};
    out.spineX = 2 + Math.sin(time * 1.3) * 1.0;
    out.spineY = Math.sin(time * 0.6) * 2;
    out.headX = -2;
    out.headY = Math.sin(time * 0.5) * 4;
    out.urx = -8; out.urz = 64; out.frx = -22;
    out.ulx = -6; out.ulz = -70; out.flx = -16;
    out.thl = 0; out.thr = 0; out.cl = 0; out.cr = 0;
    return out;
  }

  function applyPose(entity, pose) {
    const rig = getRig(entity);
    if (!rig) return;
    setPose(rig.spine_02, pose.spineX, pose.spineY, 0);
    setPose(rig.Head, pose.headX, pose.headY, 0);
    setPose(rig.upperarm_r, pose.urx, 0, pose.urz);
    setPose(rig.lowerarm_r, pose.frx, 0, 0);
    setPose(rig.upperarm_l, pose.ulx, 0, pose.ulz);
    setPose(rig.lowerarm_l, pose.flx, 0, 0);
    setPose(rig.thigh_l, pose.thl, 0, 0);
    setPose(rig.calf_l, pose.cl, 0, 0);
    setPose(rig.thigh_r, pose.thr, 0, 0);
    setPose(rig.calf_r, pose.cr, 0, 0);
  }

  // ------------------------------------------------------------------ skeletal animation
  // assets/anim/anim.json (built by `extract-more.py anims`) holds clips from the
  // Universal Animation Library on the traveller's own 65-joint rig. A clip sets
  // local joint rotations by joint name and translates only the pelvis, so it
  // retargets by name onto either gender and outfit. If the bank cannot load the
  // procedural poses above still drive the rig.
  const ANIM = { bank: null, loading: false, failed: false };
  const MELEE_CATS = { swords: 1, axes: 1, hammers: 1, daggers: 1, polearms: 1, fighting_staffs: 1 };

  function loadAnimBank() {
    if (ANIM.bank || ANIM.loading || ANIM.failed) return;
    ANIM.loading = true;
    fetch('assets/anim/anim.json')
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((bank) => { ANIM.bank = bank; })
      .catch((e) => { ANIM.failed = true; console.warn('animation bank unavailable; using procedural poses', e); })
      .then(() => { ANIM.loading = false; });
  }

  function animState(entity) {
    if (entity.__anim) return entity.__anim;
    const bank = ANIM.bank;
    const bones = [];
    for (const name of bank.joints) {
      const node = entity.findByName(name);
      bones.push(node ? { node, pos: name === 'pelvis' ? node.getLocalPosition().clone() : null } : null);
    }
    let pelvis = null;
    for (const b of bones) if (b && b.pos) { pelvis = b; break; }
    const n = bones.length;
    const qa = new Float32Array(n * 4);
    const qb = new Float32Array(n * 4);
    for (let j = 0; j < n; j++) { qa[j * 4 + 3] = 1; qb[j * 4 + 3] = 1; }
    entity.__anim = {
      bones, n, pelvis,
      hipK: pelvis ? pelvis.pos.z / bank.hipRest[2] : 1,
      cur: '', prev: '', fade: 1, fadeDur: 0.16, t: 0, prevT: 0, rate: 1,
      one: '', oneT: 0, oneDur: 0, oneRate: 1,
      wasCast: 0, wasGrounded: true, airT: 0,
      qa, qb, ha: new Float32Array(3), hb: new Float32Array(3)
    };
    return entity.__anim;
  }

  // one clip's tracks as arrays indexed by joint (built on first use)
  function animClip(name) {
    const bank = ANIM.bank;
    if (!bank) return null;
    const clip = bank.clips[name];
    if (!clip) return null;
    if (!clip._tracks) {
      const arr = new Array(bank.joints.length);
      for (const k in clip.rot) arr[Number(k)] = clip.rot[k];
      clip._tracks = arr;
      clip._hip = clip.hip || [[], [0, 0, 0]];
      clip._loop = !!bank.loops[name];
    }
    return clip;
  }

  function sampleJoint(tr, tt, out, o) {
    if (!tr) return;
    const times = tr[0], flat = tr[1], n = times.length;
    if (!n) { out[o] = flat[0]; out[o + 1] = flat[1]; out[o + 2] = flat[2]; out[o + 3] = flat[3]; return; }
    if (tt <= times[0]) { out[o] = flat[0]; out[o + 1] = flat[1]; out[o + 2] = flat[2]; out[o + 3] = flat[3]; return; }
    if (tt >= times[n - 1]) { const e = (n - 1) * 4; out[o] = flat[e]; out[o + 1] = flat[e + 1]; out[o + 2] = flat[e + 2]; out[o + 3] = flat[e + 3]; return; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= tt) lo = mid; else hi = mid; }
    const f = times[hi] > times[lo] ? (tt - times[lo]) / (times[hi] - times[lo]) : 0;
    const a = lo * 4, b = hi * 4;
    let ax = flat[a], ay = flat[a + 1], az = flat[a + 2], aw = flat[a + 3];
    let bx = flat[b], by = flat[b + 1], bz = flat[b + 2], bw = flat[b + 3];
    if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
    const x = ax + (bx - ax) * f, y = ay + (by - ay) * f, z = az + (bz - az) * f, w = aw + (bw - aw) * f;
    const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
    out[o] = x / l; out[o + 1] = y / l; out[o + 2] = z / l; out[o + 3] = w / l;
  }

  function sampleHip(hip, tt, out) {
    const times = hip[0], flat = hip[1], n = times.length;
    if (!n) { out[0] = flat[0]; out[1] = flat[1]; out[2] = flat[2]; return; }
    if (tt <= times[0]) { out[0] = flat[0]; out[1] = flat[1]; out[2] = flat[2]; return; }
    if (tt >= times[n - 1]) { const e = (n - 1) * 3; out[0] = flat[e]; out[1] = flat[e + 1]; out[2] = flat[e + 2]; return; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= tt) lo = mid; else hi = mid; }
    const f = times[hi] > times[lo] ? (tt - times[lo]) / (times[hi] - times[lo]) : 0;
    const a = lo * 3, b = hi * 3;
    out[0] = flat[a] + (flat[b] - flat[a]) * f;
    out[1] = flat[a + 1] + (flat[b + 1] - flat[a + 1]) * f;
    out[2] = flat[a + 2] + (flat[b + 2] - flat[a + 2]) * f;
  }

  function sampleClip(clip, t, q, h) {
    const tracks = clip._tracks, dur = clip.dur;
    let tt = t;
    if (clip._loop) { tt = tt % dur; if (tt < 0) tt += dur; } else if (tt > dur) tt = dur;
    for (let j = 0; j < tracks.length; j++) {
      const tr = tracks[j];
      if (tr) sampleJoint(tr, tt, q, j * 4);
    }
    sampleHip(clip._hip, tt, h);
  }

  function blend4(a, b, o, w) {
    const ax = a[o], ay = a[o + 1], az = a[o + 2], aw = a[o + 3];
    let bx = b[o], by = b[o + 1], bz = b[o + 2], bw = b[o + 3];
    if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
    const x = ax + (bx - ax) * w, y = ay + (by - ay) * w, z = az + (bz - az) * w, ww = aw + (bw - aw) * w;
    const l = Math.sqrt(x * x + y * y + z * z + ww * ww) || 1;
    a[o] = x / l; a[o + 1] = y / l; a[o + 2] = z / l; a[o + 3] = ww / l;
  }

  function commitAnim(st, q, h) {
    const bones = st.bones;
    for (let j = 0; j < st.n; j++) {
      const b = bones[j];
      if (!b) continue;
      const o = j * 4;
      b.node.setLocalRotation(q[o], q[o + 1], q[o + 2], q[o + 3]);
    }
    if (st.pelvis) {
      const p = st.pelvis.pos, k = st.hipK;
      st.pelvis.node.setLocalPosition(p.x + h[0] * k, p.y + h[1] * k, p.z + h[2] * k);
    }
  }

  // hold a single clip at time t (the wardrobe preview's standing idle)
  function poseAnimAt(entity, name, t) {
    const clip = animClip(name);
    if (!clip) return false;
    const st = animState(entity);
    clip._loop = true;
    st.cur = name;
    sampleClip(clip, t, st.qa, st.ha);
    commitAnim(st, st.qa, st.ha);
    return true;
  }

  function animSetBase(st, name, rate) {
    if (st.cur !== name) {
      st.prev = st.cur;
      st.prevT = st.t;
      st.fade = st.prev ? 0 : 1;
      st.cur = name;
      st.t = 0;
    }
    st.rate = rate;
  }

  function animOneShot(st, name, dur, rate) {
    const clip = animClip(name);
    if (!clip) return;
    clip._loop = false;
    st.one = name;
    st.oneT = 0;
    st.oneDur = dur || clip.dur;
    st.oneRate = rate || 1;
  }

  // sample the current base clip, cross-fade from the previous one and blend
  // any one-shot on top, then write the joints
  function animStep(st, dt) {
    const bank = ANIM.bank;
    const curClip = animClip(st.cur);
    if (!curClip) return;
    curClip._loop = !!bank.loops[st.cur];
    sampleClip(curClip, st.t, st.qa, st.ha);
    if (st.prev && st.fade < 1) {
      st.fade = Math.min(1, st.fade + dt / st.fadeDur);
      const prevClip = animClip(st.prev);
      if (prevClip) {
        prevClip._loop = !!bank.loops[st.prev];
        sampleClip(prevClip, st.prevT, st.qb, st.hb);
        // weight the outgoing clip down from 1 to 0 as the fade completes
        const f = st.fade * st.fade * (3 - 2 * st.fade);
        const w = 1 - f;
        for (let j = 0; j < st.n * 4; j += 4) blend4(st.qa, st.qb, j, w);
        for (let c = 0; c < 3; c++) st.ha[c] += (st.hb[c] - st.ha[c]) * w;
      }
      if (st.fade >= 1) st.prev = '';
    }
    if (st.one) {
      st.oneT += dt * st.oneRate;
      const oneClip = animClip(st.one);
      const wIn = Math.min(1, st.oneT / 0.07);
      const wOut = Math.max(0, Math.min(1, (st.oneDur - st.oneT) / 0.14));
      const w = wIn * wOut;
      if (oneClip && w > 0.001) {
        sampleClip(oneClip, st.oneT, st.qb, st.hb);
        for (let j = 0; j < st.n * 4; j += 4) blend4(st.qa, st.qb, j, w);
        for (let c = 0; c < 3; c++) st.ha[c] += (st.hb[c] - st.ha[c]) * w;
      }
      if (st.oneT >= st.oneDur) st.one = '';
    }
    commitAnim(st, st.qa, st.ha);
  }

  // Player state machine: idle / walk / jog / sprint by speed, an air pose while
  // off the ground, a landing crouch on touchdown, and a cast gesture (a weapon
  // swing for melee weapons, the spell gesture otherwise).
  function idleClipForWeapon(wid) {
    if (!wid) return 'Idle_Loop';
    const cat = weaponCategory(wid);
    const cfg = WEAPON_COMBAT[cat];
    const clip = cfg && cfg.idleClip;
    return (clip && ANIM.bank && ANIM.bank.clips[clip]) ? clip : 'Idle_Loop';
  }

  // Ground locomotion clip. Normal travel is always the walk cycle (Walk_Loop,
  // 1.333 s) played at the rate that matches its stride speed, so the feet
  // plant at any speed; holding Shift keeps the sprint loop. The old speed
  // ladder switched to Jog_Fwd_Loop at 3.6 m/s, so the 5.2 m/s cruise never
  // showed the walk. Speeds past the sprint threshold (haste) use the sprint loop.
  const WALK_STRIDE_SPEED = 1.6;
  const SPRINT_STRIDE_SPEED = 7.6;
  function locomotionClip(speed, sprinting) {
    if (sprinting || speed > 6.6) {
      return { clip: 'Sprint_Loop', rate: Math.max(0.85, Math.min(1.3, speed / SPRINT_STRIDE_SPEED)) };
    }
    return { clip: 'Walk_Loop', rate: Math.max(0.75, Math.min(4.15, speed / WALK_STRIDE_SPEED)) };
  }

  // Apply flight offsets after the sampled clip so they never accumulate
  // between frames.
  function applyFlightLimbs(model) {
    const pose = model.__flightPose;
    if (!pose || pose.weight < 0.001) return;
    const bones = model.__flightLegs || (model.__flightLegs = [
      model.findByName('thigh_l'), model.findByName('thigh_r'),
      model.findByName('calf_l'), model.findByName('calf_r')
    ]);
    const wave = Math.sin(S.playT * 2.8) * 2.5;
    const trail = Math.max(0, pose.pitch) * 0.32;
    const angles = [trail + wave, trail - wave, -5 * pose.weight, -5 * pose.weight];
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      if (!bone) continue;
      _gripQ.setFromEulerAngles(angles[i] * pose.weight, 0, 0);
      _gripCur.copy(bone.getLocalRotation()).mul(_gripQ);
      bone.setLocalRotation(_gripCur);
    }
    // Spread the shoulders in model space while gliding. Keep casting free
    // to use its own upper-body gesture.
    if (S.castT <= 0) {
      const rig = getRig(model);
      for (const [name, sign] of [['upperarm_r', -1], ['upperarm_l', 1]]) {
        const b = rig && rig[name];
        if (!b) continue;
        _q0.set(0, 0, 0, 1);
        for (let i = b.chain.length - 1; i >= 0; i--) _q0.mul(b.chain[i].getLocalRotation());
        _q1.setFromEulerAngles(0, 0, sign * 14 * pose.weight);
        _q3.copy(_q0).invert().mul(_q1).mul(_q0).mul(b.node.getLocalRotation());
        b.node.setLocalRotation(_q3);
      }
    }
  }

  function updatePlayerAnim(model, dt) {
    const st = animState(model);
    const p = S.player;
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    const grounded = p.grounded !== false;
    const wid = S.look.weapon || '';
    let base, rate;
    if (p.swimming && ANIM.bank && ANIM.bank.clips.Swim_Fwd_Loop) {
      base = speed > 0.35 ? 'Swim_Fwd_Loop' : 'Swim_Idle_Loop';
      rate = speed > 0.35 ? Math.max(0.75, Math.min(1.4, speed / 2.6)) : 1;
    } else if (!grounded && !S.mount) {
      // airborne on wind flight: hold a hovering spell stance instead of the fall loop
      base = (S.flight || S.testFlight) && ANIM.bank && ANIM.bank.clips.Spell_Simple_Idle_Loop ? 'Spell_Simple_Idle_Loop' : 'Jump_Loop';
      rate = 1;
    } else if (S.mount) {
      base = ANIM.bank && ANIM.bank.clips.Sitting_Idle_Loop ? 'Sitting_Idle_Loop' : 'Idle_Loop';
      rate = 1;
    } else if (speed < 0.3) { base = idleClipForWeapon(wid); rate = 1; }
    else {
      const loco = locomotionClip(speed, S.locoSprint);
      base = loco.clip; rate = loco.rate;
    }
    animSetBase(st, base, rate);
    if (!S.mount && grounded && !st.wasGrounded && st.airT > 0.12) animOneShot(st, 'Jump_Land', 0.62, 1.35);
    st.wasGrounded = grounded;
    st.airT = grounded ? 0 : st.airT + dt;
    if (S.attackKick !== st.wasAttackKick) {
      st.wasAttackKick = S.attackKick;
      if (S.attackClip && !S.mount) animOneShot(st, S.attackClip, S.attackDur || 0.42, S.attackRate || 1.25);
    }
    if (S.mount) st.one = '';
    if (!S.mount && S.castT > st.wasCast + 0.02) {
      const ch = S.castAnim;
      if (wid && MELEE_CATS[VaelwynProgression.weaponCategory(wid)]) animOneShot(st, 'Sword_Attack', 0.72, 1.45);
      else animOneShot(st, ch ? ch.clip : 'Spell_Simple_Shoot', ch ? ch.dur : 0.42, ch && ch.clip === 'Spell_Simple_Idle_Loop' ? 1.15 : 1.25);
    }
    st.wasCast = S.castT;
    st.t += dt * st.rate;
    st.prevT += dt * st.rate;
    animStep(st, dt);
    applyFlightLimbs(model);
    applyHandGrip(model, wid, { fps: false, punching: S.attackT > 0 && !wid });
    applySpellGesture(model, dt, false);

  }

  function poseEmptyHand(model) {
    if (S.mode === 'fps' && !S.look.weapon && (!S.items[S.itemSlot] || S.items[S.itemSlot] === 'fists') && !S.flight && !S.testFlight &&
        !S.itemUse && S.castT <= 0.02 && S.attackT <= 0 && S.camera) {
      // Keep the open hand low in the right corner, in camera space.
      const { upper, lower, hand } = model.__emptyHandBones || (model.__emptyHandBones = {
        upper: model.findByName('upperarm_r'), lower: model.findByName('lowerarm_r'), hand: model.findByName('hand_r')
      });
      if (upper && lower && hand) {
        const cam = S.camera, target = cam.getPosition().clone()
          .add(cam.forward.clone().mulScalar(0.65))
          .add(cam.right.clone().mulScalar(0.25))
          .add(cam.up.clone().mulScalar(-0.15));
        const aim = (joint, end, weight) => {
          const from = end.getPosition().clone().sub(joint.getPosition()).normalize();
          const to = target.clone().sub(joint.getPosition()).normalize();
          const start = joint.getRotation().clone();
          const finish = new pc.Quat().mul2(new pc.Quat().setFromDirections(from, to), start);
          joint.setRotation(new pc.Quat().slerp(start, finish, weight));
        };
        aim(upper, hand, 1);
        aim(lower, hand, 1);
      }
    }
  }

  function hexRgb(hex) {
    const h = String(hex || '#52371f').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16) || 0;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  // Hair textures are pale so a diffuse tint colours them. Each preview/body
  // instance gets its own cloned material so tinting one never touches another.
  function tintNode(node, hex) {
    if (!node || !node.render || node.__tintHex === hex) return;
    node.__tintHex = hex;
    if (!node.__mats) node.__mats = [];
    const rgb = hexRgb(hex);
    node.render.meshInstances.forEach((mi, i) => {
      if (!node.__mats[i]) node.__mats[i] = mi.material.clone();
      const m = node.__mats[i];
      m.diffuse = new pc.Color(rgb[0], rgb[1], rgb[2]);
      m.update();
      mi.material = m;
    });
  }

  // The character GLBs ship five mapped hairstyles; the afro is a separate
  // low-poly cluster of puffs parented to the Head bone so it follows every
  // clip and takes the same hair tint. Coordinates are Head-bone bind space
  // (Head sits at y = 1.60 in the rig, so 0.18 is crown height 1.78 m).
  const AFRO_PUFFS = (function () {
    const out = [[0, 0.178, -0.012, 0.118, 0.105, 0.112, 0.84]];          // core
    const add = (x, y, z, r, shade) => out.push([x, y, z, r, r, r, shade]);
    const dir = (azDeg, elevDeg) => {
      const az = azDeg * Math.PI / 180, el = elevDeg * Math.PI / 180;
      return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
    };
    const ring = (elevDeg, azList, radius, jelly) => {
      azList.forEach((az, i) => {
        const d = dir(az, elevDeg);
        const j = jelly ? jelly[i] : 0.088;
        add(d[0] * j, 0.178 + d[1] * j, -0.012 + d[2] * j, radius, 0.9 + (i % 3) * 0.04);
      });
    };
    add(0, 0.178 + 0.102, -0.012 - 0.006, 0.058, 0.96);                    // crown
    ring(46, [0, 60, 120, 180, 240, 300], 0.054, [0.098, 0.094, 0.094, 0.098, 0.094, 0.094]);
    ring(22, [0], 0.05, [0.104]);                                         // hairline puff above the brow
    ring(4, [55, 100, 150, 180, 210, 260, 305], 0.055, [0.104, 0.096, 0.094, 0.092, 0.094, 0.096, 0.104]);
    ring(-30, [115, 145, 180, 215, 245], 0.052, [0.084, 0.086, 0.088, 0.086, 0.084]);
    return out;
  })();
  function afroGeo() {
    const pos = [], nrm = [], col = [], idx = [];
    const LAT = 5, LON = 8;
    for (const [cx, cy, cz, rx, ry, rz, shade] of AFRO_PUFFS) {
      const base = pos.length / 3;
      // top pole
      pos.push(cx, cy + ry, cz); nrm.push(0, 1, 0); col.push(shade, shade, shade, 1);
      for (let i = 1; i < LAT; i++) {
        const phi = (i / LAT) * Math.PI;
        const sp = Math.sin(phi), cp = Math.cos(phi);
        for (let k = 0; k < LON; k++) {
          const th = (k / LON) * Math.PI * 2;
          const dx = sp * Math.sin(th), dy = cp, dz = sp * Math.cos(th);
          pos.push(cx + dx * rx, cy + dy * ry, cz + dz * rz);
          const nx = dx / rx, ny = dy / ry, nz = dz / rz, nl = Math.hypot(nx, ny, nz) || 1;
          nrm.push(nx / nl, ny / nl, nz / nl);
          col.push(shade, shade, shade, 1);
        }
      }
      const bottom = pos.length / 3;
      pos.push(cx, cy - ry, cz); nrm.push(0, -1, 0); col.push(shade, shade, shade, 1);
      for (let k = 0; k < LON; k++) {
        const a = base + 1 + k, b = base + 1 + (k + 1) % LON;
        idx.push(base, a, b);
      }
      for (let i = 0; i < LAT - 2; i++) {
        for (let k = 0; k < LON; k++) {
          const a = base + 1 + i * LON + k, b = base + 1 + i * LON + (k + 1) % LON;
          const c = a + LON, d = b + LON;
          idx.push(a, c, b, b, c, d);
        }
      }
      const last = base + 1 + (LAT - 2) * LON;
      for (let k = 0; k < LON; k++) {
        const a = last + k, b = last + (k + 1) % LON;
        idx.push(a, bottom, b);
      }
    }
    return { pos, nrm, col, idx };
  }
  function ensureAfro(entity, app) {
    const found = entity.findByName('hair_Afro');
    if (found) return found;
    const head = entity.findByName('Head');
    if (!head) return null;
    const target = app || S.app;
    const geo = afroGeo();
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(0.32, 0.21, 0.12);
    mat.diffuseVertexColor = true;
    mat.roughness = 0.86;
    mat.metalness = 0;
    mat.update();
    const mesh = new pc.Mesh(target.graphicsDevice);
    mesh.setPositions(new Float32Array(geo.pos));
    mesh.setNormals(new Float32Array(geo.nrm));
    mesh.setColors(new Float32Array(geo.col), 4);
    mesh.setIndices(new Uint16Array(geo.idx));
    mesh.update();
    const e = new pc.Entity('hair_Afro', target);
    e.addComponent('render', {
      meshInstances: [new pc.MeshInstance(mesh, mat, e)],
      castShadows: true, receiveShadows: true
    });
    e.__owned = true;
    e.__show = false;
    head.addChild(e);
    return e;
  }

  function applyHairAndTint(entity, look, app) {
    // eyebrows share the hair colour, even when the head is bald
    const brow = entity.findByName('brows');
    if (brow) { brow.__owned = true; brow.__show = true; tintNode(brow, look.hairTint || '#52371f'); }
    for (const n of HAIR_NODE_NAMES) {
      const e = entity.findByName(n);
      if (e) { e.__owned = true; e.__show = false; }
    }
    // a shown hood covers the head: hair and beard stay hidden under it
    const hood = look.clothes && look.clothes.hood;
    if (!hood || hood === 'none') {
      const hn = hairNodeFor(look.gender, look.hair);
      if (hn === 'hair_Afro') {
        const e = ensureAfro(entity, app);
        if (e) { e.__owned = true; e.__show = true; tintNode(e, look.hairTint); }
      } else if (hn) {
        const e = entity.findByName(hn);
        if (e) { e.__owned = true; e.__show = true; tintNode(e, look.hairTint); }
      }
      if (look.gender !== 'female' && (look.facial === 'beard' || look.beard)) {
        const b = entity.findByName('hair_Beard');
        if (b) { b.__owned = true; b.__show = true; tintNode(b, look.hairTint); }
      }
    }
    applyOwnerVisibility(entity);
  }

  // ---- first-person visibility -------------------------------------------------
  // In first person the local traveller is drawn as arms, hands and the
  // equipped weapon only. Nothing here shrinks bones, moves the head or leans
  // on camera near-plane clipping: the render nodes themselves are switched.
  //  - head, hair, beard, brows, eyes, hood, pauldrons, belts, torso, legs and
  //    feet are disabled outright, so no head or face geometry can turn up
  //    during a run, jump, flight, swing or cast;
  //  - the combined `skin_body` mesh (head, neck, torso, arms, hands) and the
  //    sleeve/bracer meshes (arms plus their shoulder seams) are swapped for
  //    filtered twins that keep only triangles skinned to the arm bones
  //    (forearm, wrist, hand, fingers for skin; upper arm too for sleeves).
  //    Each twin shares the original's vertex buffer, material and skin
  //    instance, so the visible arms animate exactly like the full body, and
  //    the twin never contains head, neck, torso or shoulder geometry at all.
  // Third person swaps the untouched originals back on, so the full character
  // (with its shadows) is exactly as before. Other characters (NPCs, remote
  // players) never take this path: it only runs on the local S.model.
  const FPS_SKIN_BONES = /^(lowerarm|hand|thumb|index|middle|ring|pinky)_[lr]$/i;
  const FPS_SLEEVE_BONES = /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_[lr]$/i;
  const FPS_SKIN_TWIN = 'skin_body_fps';
  const FPS_ARM_SLEEVES_RE = /(_Arms|_Arms_Bracer)$/;
  // PlayCanvas vertex element dataType is an index into its typedArrayTypes list
  const BLEND_ARRAYS = { 0: Int8Array, 1: Uint8Array, 2: Int16Array, 3: Uint16Array, 4: Int32Array, 5: Uint32Array, 6: Float32Array, 7: Uint16Array };

  function buildFpsArmTwin(model, node, boneRe, minFrac, side) {
    if (!node || !node.render) return null;
    const twins = node.__fpsTwins || (node.__fpsTwins = {});
    if (twins[side]) return twins[side];
    const mi = node.render.meshInstances[0];
    const mesh = mi && mi.mesh;
    if (!mesh || !mesh.skin || !mesh.skin.boneNames || !mesh.vertexBuffer || !mesh.primitive || !mesh.primitive[0]) return null;
    const nv = mesh.vertexBuffer.numVertices;
    const boneNames = mesh.skin.boneNames;
    // every vertex's fraction of weight on the arm bones; the stream types
    // come from the vertex format so byte/short/float skins all read right
    const fmt = (mesh.vertexBuffer.format && mesh.vertexBuffer.format.elements) || [];
    const stream = (sem) => {
      const el = fmt.find((e) => e.name === sem);
      const Arr = el && BLEND_ARRAYS[el.dataType];
      if (!el || !Arr) return null;
      const arr = new Arr(nv * el.numComponents);
      mesh.getVertexStream(sem, arr);
      return arr;
    };
    const bi = stream(pc.SEMANTIC_BLENDINDICES);
    const bw = stream(pc.SEMANTIC_BLENDWEIGHT);
    if (!bi || !bw) return null;
    const bc = fmt.find((e) => e.name === pc.SEMANTIC_BLENDINDICES).numComponents;
    const wc = fmt.find((e) => e.name === pc.SEMANTIC_BLENDWEIGHT).numComponents;
    const armFrac = new Float32Array(nv);
    for (let v = 0; v < nv; v++) {
      let total = 0, arm = 0;
      for (let c = 0; c < 4; c++) {
        const w = bw[v * wc + c];
        if (!w) continue;
        total += w;
        if (boneRe.test(boneNames[bi[v * bc + c]] || '')) arm += w;
      }
      armFrac[v] = total > 0 ? arm / total : 0;
    }
    const idxCount = mesh.primitive[0].count;
    const idx = new Uint32Array(idxCount);
    mesh.getIndices(idx);
    const keep = new Uint32Array(idxCount);
    let k = 0;
    for (let i = 0; i < idxCount; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      if (armFrac[a] < minFrac || armFrac[b] < minFrac || armFrac[c] < minFrac) continue;
      keep[k++] = a; keep[k++] = b; keep[k++] = c;
    }
    if (k < 3) return null;
    // Copy the original vertex streams into the twin (the same positions,
    // normals, skin weights, UVs and colours, with the original's formats) and
    // give it only the arm-triangle indices, so it deforms through the same
    // skinInstance and material while the index buffer alone decides what is
    // drawn.
    const twin = new pc.Mesh(mesh.device);
    for (const el of fmt) {
      if (!el || !el.name || !el.numComponents || !BLEND_ARRAYS[el.dataType]) continue;
      const dst = new BLEND_ARRAYS[el.dataType](nv * el.numComponents);
      mesh.getVertexStream(el.name, dst);
      twin.setVertexStream(el.name, dst, el.numComponents, nv, el.dataType, !!el.normalize);
    }
    twin.setIndices(k === idxCount ? idx : keep.subarray(0, k));
    twin.update(pc.PRIMITIVE_TRIANGLES, true);
    twin.skin = mesh.skin;
    const tmi = new pc.MeshInstance(twin, mi.material, null);
    tmi.castShadows = node.render.castShadows;
    tmi.receiveShadows = node.render.receiveShadows;
    const e2 = new pc.Entity(node.name + '_fps_' + side, S.app);
    e2.addComponent('render', { meshInstances: [tmi], castShadows: node.render.castShadows, receiveShadows: node.render.receiveShadows });
    node.parent.addChild(e2);
    // Same skeleton root as the original: PlayCanvas's skin-instance cache hands
    // the twin the same skinInstance (ref-counted with the component's own
    // enable/disable lifecycle) instead of us sharing an uncounted reference.
    if (node.render.rootBone) e2.render.rootBone = node.render.rootBone;
    e2.setLocalPosition(node.getLocalPosition());
    e2.setLocalEulerAngles(node.getLocalEulerAngles());
    e2.setLocalScale(node.getLocalScale());
    e2.__owned = true;
    e2.__show = true;
    e2.__fpsClone = true;
    e2.__fpsSide = side;
    e2.__fpsSource = node;
    e2.__tris = k / 3;
    e2.enabled = false;
    twins[side] = e2;
    node.__fpsOrigin = true;
    return e2;
  }

  function ensureFpsArmTwins(model) {
    const skin = model.findByName('skin_body');
    const sides = ['l', 'r'];
    const sideRe = (re, side) => ({ test: name => re.test(name) && name.toLowerCase().endsWith('_' + side) });
    for (const side of sides) if (skin) buildFpsArmTwin(model, skin, sideRe(FPS_SKIN_BONES, side), 0.6, side);
    (function walk(n) {
      if (n.render && FPS_ARM_SLEEVES_RE.test(n.name || ''))
        for (const side of sides) buildFpsArmTwin(model, n, sideRe(FPS_SLEEVE_BONES, side), 0.5, side);
      for (const c of n.children.slice()) if (!c.__fpsClone) walk(c);
    })(model);
  }

  function fpsArmMask() {
    if (S.flight || S.testFlight) return 0;
    let mask = S.itemUse ? 1 : 0;
    const model = S.model;
    if (model && model.__weapon && model.__weaponOn !== false && !S.itemUse) {
      mask |= model.__weaponHand === 'hand_l' ? 1 : 2;
      if (model.__weaponOff) mask |= 3;
    }
    if (!S.look.weapon && (!S.items[S.itemSlot] || S.items[S.itemSlot] === 'fists')) mask |= 2;
    if (!S.look.weapon && S.attackT > 0) mask |= 3;
    if (S.castT > 0.02) mask |= S.castAnim && S.castAnim.hands >= 2 ? 3 : 2;
    return mask;
  }

  // Reconciles the look's visibility flags with the view mode. In third person
  // only the nodes marked __owned (clothes, skin, hair, eyes) are managed, as
  // before. In first person the allow-list is exhaustive: every render node
  // under the model is switched off except the arm twins (skin + sleeves), so
  // even a node nobody marked (an extra hairpiece, headwear, a future rig
  // part) cannot leak head or face geometry; the held weapon is mounted on a
  // hand bone and is hidden during first-person flight.
  function applyOwnerVisibility(model) {
    if (!model) return;
    const fps = !!model.__fpsHide;
    if (fps) ensureFpsArmTwins(model);
    const wep = model.__weapon, wepOff = model.__weaponOff;
    (function walk(n) {
      if (n === wep || n === wepOff) return;
      if (n.render && (n.__owned || fps || n.__fpsClone)) {
        let on;
        if (n.__fpsClone) on = fps && !!(fpsArmMask() & (n.__fpsSide === 'l' ? 1 : 2)) && !!n.__fpsSource && n.__fpsSource.__show !== false;
        else if (n.__fpsOrigin) on = !fps && n.__show !== false;
        else if (fps) on = !!(n.__wearFps && n.__show);
        else on = !!n.__show;
        if (n.enabled !== on) n.enabled = on;
      }
      for (const c of n.children) walk(c);
    })(model);
    const showHeld = !fps || !(S.flight || S.testFlight);
    if (model.__weapon) model.__weapon.enabled = showHeld && model.__weaponOn !== false;
    if (model.__weaponOff) model.__weaponOff.enabled = showHeld;
  }

  // The mask follows the view mode; cheap to call every frame (it only walks
  // the render tree when the mode actually changes).
  function syncFpsMask() {
    const model = S.model;
    if (!model) return;
    const hide = S.mode === 'fps';
    const mask = hide ? fpsArmMask() | ((S.flight || S.testFlight) ? 4 : 0) : -1;
    if (!!model.__fpsHide === hide && model.__fpsMask === mask) return;
    model.__fpsHide = hide;
    model.__fpsMask = mask;
    applyOwnerVisibility(model);
  }

  // Eye height of the traveller as worn: the old rig's eyes sit at 1.69 m in
  // model space, and applyRaceLook scales the body by race build x height.
  // Keeping the lens at the real eye keeps first person at head height for
  // the shortest and tallest rolled characters and stops the camera floating
  // above a bowed head or sinking into the chest at the extremes.
  const EYE_MODEL = 1.69;
  function refreshEyeHeight() {
    if (!S.player) return;
    const b = RACE_BUILD[S.look.race] || RACE_BUILD.vaelwynian;
    const k = Number.isFinite(S.look.height) ? Math.min(1.25, Math.max(0.75, S.look.height)) : 1;
    const eye = EYE_MODEL * b.height * k;
    S.eyeH = eye;
    const ride = S.mount && Mounts.get(S.mount.type);
    S.player.eye = eye + (ride ? ride.eye : 0);
  }

  // The Ranger rig ships separate hood, pauldron, bracer, belt and knee-pad
  // meshes. Show exactly the pieces the look is wearing, so a bare-headed
  // Every modular clothing mesh on the unified male/female rig toggles
  // independently from VaelwynProgression.rigParts(look).
  const RIG_PART_RE = /_(Peasant_Body|Peasant_Arms|Peasant_Legs|Peasant_Feet|Ranger_Body|Ranger_Arms|Ranger_Legs|Ranger_Feet_Boots|Acc_Pauldrons?|Arms_Bracer|Body_Belts|Head_Hood|Feet_Knee[Pp]ads)$/;
  const RIG_PART_KEY = {
    Peasant_Body: 'peasantBody', Peasant_Arms: 'peasantArms',
    Peasant_Legs: 'peasantLegs', Peasant_Feet: 'peasantFeet',
    Ranger_Body: 'rangerBody', Ranger_Arms: 'rangerArms',
    Ranger_Legs: 'rangerLegs', Ranger_Feet_Boots: 'rangerFeet',
    Acc_Pauldron: 'pauldron', Acc_Pauldrons: 'pauldron', Arms_Bracer: 'bracer', Body_Belts: 'belt',
    Head_Hood: 'hood', Feet_KneePads: 'kneePads', Feet_Kneepads: 'kneePads'
  };
  function applyClothes(entity, look) {
    const parts = VaelwynProgression.rigParts(look);
    (function walk(n) {
      const nm = n.name || '';
      if (nm === 'skin_feet') { n.__owned = true; n.__show = !!parts.baseFeet; }
      else if (nm === 'skin_body') { n.__owned = true; n.__show = true; }
      else {
        const m = RIG_PART_RE.exec(nm);
        if (m) { n.__owned = true; n.__show = !!parts[RIG_PART_KEY[m[1]]]; }
      }
      for (const c of n.children) walk(c);
    })(entity);
    applyGeneratedWearables(entity, look);
    applyOwnerVisibility(entity);
  }

  // PlayCanvas sub-assets carry the glTF material names the character GLBs
  // bake (MI_Skin_0..5, MI_Eyes_0..5_0..5). Keep them on the model instance
  // so a look can pick its baked skin and eye textures.
  function attachCharMaterials(entity, asset) {
    const map = {};
    const list = (asset && asset.resource && asset.resource.materials) || [];
    for (const a of list) {
      const m = a && a.resource;
      if (m && m.name) map[m.name] = m;
    }
    entity.__matsByName = map;
    return entity;
  }

  function setNodeMaterial(node, mat) {
    if (!node || !node.render || !mat) return;
    node.render.meshInstances.forEach((mi) => { if (mi.material !== mat) mi.material = mat; });
    for (const twin of Object.values(node.__fpsTwins || {}))
      if (twin.render) twin.render.meshInstances.forEach((mi) => { if (mi.material !== mat) mi.material = mat; });
  }

  // Skin tone and eye colour are baked per tone in the character GLBs; show
  // the chosen eye mesh and point body skin and eyelids at matching materials.
  function applySkinAndEyes(entity, look) {
    const P = VaelwynProgression;
    const mats = entity.__matsByName || {};
    const skinMat = mats[P.skinMaterialName(look.skin)];
    setNodeMaterial(entity.findByName('skin_body'), skinMat);
    setNodeMaterial(entity.findByName('skin_feet'), skinMat);
    const eye = P.eyeToneIndex(look.eye);
    for (let i = 0; i < P.EYE_TONES.length; i++) {
      const n = entity.findByName('eyes_' + i);
      if (n) { n.__owned = true; n.__show = (i === eye); }
    }
    setNodeMaterial(entity.findByName('eyes_' + eye), mats[P.eyeMaterialName(look.eye, look.skin)]);
    applyOwnerVisibility(entity);
  }

  // Weapon held in the right hand. Weapon fit data scales each piece to a
  // Pure-rotation finger grip & wrist/arm clearance overlay. Never modifies
  // finger bone translations or scales, keeping finger proportions natural.
  const FINGER_CHAINS = ['index', 'middle', 'ring', 'pinky'];
  const _gripQ = new pc.Quat();
  const _gripCur = new pc.Quat();
  function curlHandJoints(model, side, grip) {
    if (!model || !grip) return;
    const sign = side === 'r' ? 1 : -1;
    const cacheKey = '__fBones_' + side;
    let bones = model[cacheKey];
    if (!bones) {
      bones = { fingers: [], thumb: [], hand: model.findByName('hand_' + side) };
      for (const ch of FINGER_CHAINS) {
        bones.fingers.push([
          model.findByName(ch + '_01_' + side),
          model.findByName(ch + '_02_' + side),
          model.findByName(ch + '_03_' + side)
        ]);
      }
      bones.thumb = [
        model.findByName('thumb_01_' + side),
        model.findByName('thumb_02_' + side),
        model.findByName('thumb_03_' + side)
      ];
      model[cacheKey] = bones;
    }
    const c = grip.curl || [0, 0, 0];
    for (let f = 0; f < bones.fingers.length; f++) {
      const chain = bones.fingers[f];
      for (let j = 0; j < 3; j++) {
        const b = chain[j];
        if (!b || !c[j]) continue;
        _gripQ.setFromEulerAngles(0, 0, c[j] * sign);
        _gripCur.copy(b.getLocalRotation()).mul(_gripQ);
        b.setLocalRotation(_gripCur);
      }
    }
    const th = grip.thumb || [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      const b = bones.thumb[j];
      if (!b || !th[j]) continue;
      _gripQ.setFromEulerAngles(th[j] * 0.55, th[j] * 0.35 * sign, -th[j] * 0.35 * sign);
      _gripCur.copy(b.getLocalRotation()).mul(_gripQ);
      b.setLocalRotation(_gripCur);
    }
    if (bones.hand && grip.wrist && (grip.wrist[0] || grip.wrist[1] || grip.wrist[2])) {
      _gripQ.setFromEulerAngles(grip.wrist[0], grip.wrist[1] * sign, grip.wrist[2] * sign);
      _gripCur.copy(bones.hand.getLocalRotation()).mul(_gripQ);
      bones.hand.setLocalRotation(_gripCur);
    }
  }
  function applyHandGrip(model, weaponId, opts) {
    if (!model) return;
    const grips = VaelwynProgression.HAND_GRIPS;
    if (!grips) return;
    const o = opts || {};
    const fit = weaponId ? VaelwynProgression.weaponFit(weaponId) : null;
    const mainSide = model.__weaponHand === 'hand_l' ? 'l' : 'r';
    const offSide = mainSide === 'r' ? 'l' : 'r';
    if (!fit) {
      const g = o.punching ? grips.fist : grips.open;
      curlHandJoints(model, 'r', g);
      curlHandJoints(model, 'l', g);
      return;
    }
    const mainGrip = grips[fit.gripStyle] || grips.medium;
    curlHandJoints(model, mainSide, mainGrip);
    if (fit.paired || o.punching) {
      curlHandJoints(model, offSide, mainGrip);
    } else {
      curlHandJoints(model, offSide, grips.open);
    }
    // Slight outward shoulder clearance in TPS/wardrobe so long weapons never clip the torso
    if (!o.fps && fit.armOut) {
      const ua = model.__upperArmR || (model.__upperArmR = model.findByName('upperarm_' + mainSide));
      if (ua) {
        const sgn = mainSide === 'r' ? 1 : -1;
        _gripQ.setFromEulerAngles(0, 0, -fit.armOut * sgn);
        _gripCur.copy(ua.getLocalRotation()).mul(_gripQ);
        ua.setLocalRotation(_gripCur);
      }
    }
  }

  // ------------------------------------------------------------------ spell casting gestures
  // Per-gesture key poses in degrees (prep -> release, then recover to the
  // underlying locomotion clip). Layered as pure additive rotations after
  // animStep so walking/running legs continue uninterrupted while the torso,
  // shoulders, elbows and wrists perform each spell's distinctive motion.
  const SPELL_GESTURES = {
    snap: {
      prep:    { spine: [2, -5, 0], rUpper: [10, 0, -8], rLower: [-16, 0, 0], rHand: [14, 0, 0] },
      release: { spine: [-4, 8, 0], rUpper: [-30, 0, -4], rLower: [-34, 0, 0], rHand: [-24, 0, 0], lUpper: [0, 0, 6] }
    },
    gather_hurl: {
      prep:    { spine: [8, -12, 0], rUpper: [34, 0, -18], rLower: [-58, 0, 0], lUpper: [-8, 0, 12], lLower: [-18, 0, 0], rHand: [16, 0, 0] },
      release: { spine: [-10, 6, 0], rUpper: [-50, 0, -8], rLower: [-18, 0, 0], lUpper: [12, 0, 18], lLower: [-22, 0, 0], rHand: [-14, 0, 0] }
    },
    wide_sweep: {
      prep:    { spine: [4, 10, 0], rUpper: [16, 0, -34], lUpper: [16, 0, 34], rLower: [-24, 0, 0], lLower: [-24, 0, 0] },
      release: { spine: [-3, -6, 0], rUpper: [-12, 0, 58], lUpper: [-12, 0, -58], rLower: [-8, 0, 0], lLower: [-8, 0, 0], rHand: [0, 0, -14], lHand: [0, 0, 14] }
    },
    draw_thrust: {
      prep:    { spine: [3, -14, 0], rUpper: [26, 0, -22], rLower: [-64, 0, 0], rHand: [18, 0, 0], lUpper: [-22, 0, 12], lLower: [-28, 0, 0] },
      release: { spine: [-5, 12, 0], rUpper: [-58, 0, -4], rLower: [-8, 0, 0], rHand: [-16, 0, 0], lUpper: [10, 0, 10], lLower: [-24, 0, 0] }
    },
    brace_slam: {
      prep:    { spine: [12, 0, 0], rUpper: [34, 0, 22], lUpper: [34, 0, -22], rLower: [-62, 0, 0], lLower: [-62, 0, 0], rHand: [12, 0, 0], lHand: [12, 0, 0] },
      release: { spine: [-8, 0, 0], rUpper: [-12, 0, -24], lUpper: [-12, 0, 24], rLower: [-28, 0, 0], lLower: [-28, 0, 0], rHand: [-10, 0, 0], lHand: [-10, 0, 0] }
    },
    earth_bloom: {
      prep:    { spine: [20, 0, 0], rUpper: [-24, 0, 10], lUpper: [-24, 0, -10], rLower: [-20, 0, 0], lLower: [-20, 0, 0] },
      release: { spine: [-6, 0, 0], rUpper: [8, 0, -40], lUpper: [8, 0, 40], rLower: [-38, 0, 0], lLower: [-38, 0, 0], rHand: [-18, 0, 0], lHand: [-18, 0, 0] }
    },
    whip_bind: {
      prep:    { spine: [6, -10, 0], rUpper: [64, 0, -26], rLower: [-38, 0, 0], rHand: [20, 0, 0], lUpper: [-18, 0, 14], lLower: [-40, 0, 0] },
      release: { spine: [-12, 14, 0], rUpper: [-34, 0, -16], rLower: [-22, 0, 0], rHand: [-26, 0, 0], lUpper: [14, 0, 16], lLower: [-30, 0, 0] }
    },
    raise_lantern: {
      prep:    { spine: [4, -4, 0], rUpper: [22, 0, -26], rLower: [-48, 0, 0], rHand: [10, 0, 0] },
      release: { spine: [-8, 4, 0], rUpper: [-38, 0, -34], rLower: [-16, 0, 0], rHand: [-12, 0, 0] }
    },
    trace_ward: {
      prep:    { spine: [6, 0, 0], rUpper: [26, 0, 18], lUpper: [26, 0, -18], rLower: [-66, 0, 0], lLower: [-66, 0, 0], rHand: [10, 0, 0], lHand: [10, 0, 0] },
      release: { spine: [-6, 0, 0], rUpper: [-34, 0, -18], lUpper: [-34, 0, 18], rLower: [-20, 0, 0], lLower: [-20, 0, 0], rHand: [-16, 0, 0], lHand: [-16, 0, 0] }
    },
    phase_snap: {
      prep:    { spine: [10, 0, 0], rUpper: [30, 0, 32], lUpper: [30, 0, -32], rLower: [-78, 0, 0], lLower: [-78, 0, 0], rHand: [18, 0, 0], lHand: [18, 0, 0] },
      release: { spine: [-8, 0, 0], rUpper: [-20, 0, -46], lUpper: [-20, 0, 46], rLower: [-12, 0, 0], lLower: [-12, 0, 0], rHand: [-16, 0, 0], lHand: [-16, 0, 0] }
    },
    channel_stream: {
      prep:    { spine: [8, -6, 0], rUpper: [22, 0, 6], lUpper: [22, 0, -6], rLower: [-54, 0, 0], lLower: [-54, 0, 0], rHand: [8, 0, 0], lHand: [8, 0, 0] },
      release: { spine: [-4, 2, 0], rUpper: [-48, 0, -8], lUpper: [-46, 0, 8], rLower: [-16, 0, 0], lLower: [-16, 0, 0], rHand: [-6, 0, 0], lHand: [-6, 0, 0] }
    },
    shard_fan: {
      prep: { spine: [5,-8,0], rUpper: [26,0,-12], rLower: [-66,0,0], lUpper: [22,0,12], lLower: [-60,0,0] },
      release: { spine: [-8,7,0], rUpper: [-48,0,-38], lUpper: [-42,0,38], rLower: [-14,0,0], lLower: [-14,0,0], rHand: [-20,0,-10], lHand: [-20,0,10] }
    },
    orb_cradle: {
      prep: { spine: [8,0,0], rUpper: [32,0,-28], lUpper: [32,0,28], rLower: [-72,0,0], lLower: [-72,0,0], rHand: [22,0,0], lHand: [22,0,0] },
      release: { spine: [-9,0,0], rUpper: [-52,0,-8], lUpper: [-52,0,8], rLower: [-12,0,0], lLower: [-12,0,0], rHand: [-22,0,0], lHand: [-22,0,0] }
    },
    bind_draw: {
      prep: { spine: [4,-18,0], rUpper: [48,0,-28], rLower: [-78,0,0], rHand: [26,0,0], lUpper: [-10,0,20] },
      release: { spine: [-10,18,0], rUpper: [-42,0,-18], rLower: [-10,0,0], rHand: [-32,0,0], lUpper: [12,0,22] }
    },
    seal_trace: {
      prep: { spine: [4,0,0], rUpper: [-28,0,-38], lUpper: [-28,0,38], rLower: [-40,0,0], lLower: [-40,0,0] },
      release: { spine: [-5,0,0], rUpper: [-48,0,-10], lUpper: [-48,0,10], rLower: [-12,0,0], lLower: [-12,0,0], rHand: [-24,0,0], lHand: [-24,0,0] }
    },
    heal_lift: {
      prep: { spine: [10,-6,0], rUpper: [30,0,-16], rLower: [-65,0,0], rHand: [20,0,0] },
      release: { spine: [-5,4,0], rUpper: [-35,0,-20], rLower: [-24,0,0], rHand: [30,0,0] }
    },
    scan_arc: {
      prep: { spine: [2,-12,0], rUpper: [-18,0,-42], rLower: [-38,0,0], rHand: [18,0,0] },
      release: { spine: [-4,16,0], rUpper: [-32,0,32], rLower: [-18,0,0], rHand: [-20,0,0] }
    },
    mist_fold: {
      prep: { spine: [8,0,0], rUpper: [20,0,-40], lUpper: [20,0,40], rLower: [-58,0,0], lLower: [-58,0,0] },
      release: { spine: [-4,0,0], rUpper: [-22,0,12], lUpper: [-22,0,-12], rLower: [-32,0,0], lLower: [-32,0,0], rHand: [-10,0,0], lHand: [-10,0,0] }
    },
    crystal_rise: {
      prep: { spine: [22,0,0], rUpper: [36,0,-24], lUpper: [36,0,24], rLower: [-54,0,0], lLower: [-54,0,0] },
      release: { spine: [-12,0,0], rUpper: [-64,0,-24], lUpper: [-64,0,24], rLower: [-18,0,0], lLower: [-18,0,0], rHand: [20,0,0], lHand: [20,0,0] }
    },
    quake_drive: {
      prep: { spine: [14,0,0], rUpper: [42,0,-30], lUpper: [42,0,30], rLower: [-70,0,0], lLower: [-70,0,0] },
      release: { spine: [18,0,0], rUpper: [-14,0,-12], lUpper: [-14,0,12], rLower: [-8,0,0], lLower: [-8,0,0], rHand: [-32,0,0], lHand: [-32,0,0] }
    },
    // Frieren-inspired workings: one distinct silhouette each
    pierce_point: {
      prep:    { spine: [4, -12, 0], rUpper: [30, 0, -10], rLower: [-70, 0, 0], rHand: [16, 0, 0], lUpper: [22, 0, 16], lLower: [-62, 0, 0], lHand: [10, 0, 0] },
      release: { spine: [-6, 10, 0], rUpper: [-62, 0, -2], rLower: [-6, 0, 0], rHand: [-12, 0, 0], lUpper: [8, 0, 18], lLower: [-42, 0, 0], lHand: [6, 0, 0] }
    },
    lift_soar: {
      prep:    { spine: [12, 0, 0], rUpper: [18, 0, -34], lUpper: [18, 0, 34], rLower: [-28, 0, 0], lLower: [-28, 0, 0], rHand: [12, 0, 0], lHand: [12, 0, 0] },
      release: { spine: [-10, 0, 0], rUpper: [-148, 0, -26], lUpper: [-148, 0, 26], rLower: [-18, 0, 0], lLower: [-18, 0, 0], rHand: [-10, 0, 0], lHand: [-10, 0, 0] }
    },
    hellfire_sweep: {
      prep:    { spine: [16, 8, 0], rUpper: [44, 0, -40], lUpper: [44, 0, 40], rLower: [-52, 0, 0], lLower: [-52, 0, 0], rHand: [14, 0, 0], lHand: [14, 0, 0] },
      release: { spine: [-14, -8, 0], rUpper: [-64, 0, -24], lUpper: [-64, 0, 24], rLower: [-10, 0, 0], lLower: [-10, 0, 0], rHand: [-18, 0, 0], lHand: [-18, 0, 0] }
    },
    storm_cross: {
      prep:    { spine: [8, 0, 0], rUpper: [36, 0, 46], lUpper: [36, 0, -46], rLower: [-74, 0, 0], lLower: [-74, 0, 0], rHand: [18, 0, 0], lHand: [18, 0, 0] },
      release: { spine: [-12, 0, 0], rUpper: [-118, 0, -44], lUpper: [-118, 0, 44], rLower: [-12, 0, 0], lLower: [-12, 0, 0], rHand: [-20, 0, 0], lHand: [-20, 0, 0] }
    },
    swift_stride: {
      prep:    { spine: [10, -14, 0], rUpper: [30, 0, -24], rLower: [-66, 0, 0], rHand: [14, 0, 0], lUpper: [-32, 0, 14], lLower: [-30, 0, 0] },
      release: { spine: [-16, 12, 0], rUpper: [62, 0, -18], rLower: [-16, 0, 0], rHand: [8, 0, 0], lUpper: [58, 0, 18], lLower: [-14, 0, 0], lHand: [8, 0, 0] }
    }
  };
  const GESTURE_BONES = ['spine', 'rUpper', 'rLower', 'rHand', 'lUpper', 'lLower', 'lHand'];

  function _smooth(x) { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); }
  function _lerp3(a, b, w) {
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
  }
  function _poseBlend(P, R, prepW, relW) {
    // pose = neutral + P * prepW + R * relW
    const out = {};
    for (const k of GESTURE_BONES) {
      const p = (P && P[k]) || [0, 0, 0];
      const r = (R && R[k]) || [0, 0, 0];
      out[k] = [p[0] * prepW + r[0] * relW, p[1] * prepW + r[1] * relW, p[2] * prepW + r[2] * relW];
    }
    return out;
  }
  function applySpellGesture(model, dt, fps) {
    if (!model) return;
    const ch = S.castAnim;
    if (!ch || S.castT <= 0.02) return;
    const dur = ch.dur || 0.4;
    const elapsed = Math.max(0, dur - S.castT);
    const p = Math.max(0, Math.min(1, elapsed / dur));
    const prepEnd = dur * (ch.prep || 0.3);
    const relEnd = prepEnd + dur * (ch.release || 0.3);
    let prepW = 0, relW = 0;
    if (ch.chargeHold) {
      prepW = _smooth((S.casting ? S.casting.t : 0) / 0.32);
    } else if (ch.sustained) {
      // brief raise then hold the stream pose with a tremor
      prepW = 1 - _smooth(elapsed / Math.max(0.08, prepEnd));
      relW = _smooth(elapsed / Math.max(0.08, prepEnd)) * (0.88 + 0.12 * Math.sin(S.playT * 22));
    } else if (elapsed < prepEnd) {
      prepW = _smooth(elapsed / Math.max(0.02, prepEnd));
    } else if (elapsed < relEnd) {
      const t2 = (elapsed - prepEnd) / Math.max(0.02, relEnd - prepEnd);
      prepW = 1 - _smooth(t2);
      relW = _smooth(t2);
    } else {
      const t3 = (elapsed - relEnd) / Math.max(0.02, dur - relEnd);
      relW = 1 - _smooth(t3);
    }
    // fused spells combine the primary gesture (dominant side) with the secondary (off side)
    const g1 = SPELL_GESTURES[ch.gesture] || SPELL_GESTURES.snap;
    let P = g1.prep || {}, R = g1.release || {};
    if (ch.fused && ch.secondaryGesture && SPELL_GESTURES[ch.secondaryGesture]) {
      const g2 = SPELL_GESTURES[ch.secondaryGesture];
      P = Object.assign({}, g1.prep, {
        lUpper: ((g1.prep && g1.prep.lUpper) || [0, 0, 0]).map((v, i) => (v + ((g2.prep && g2.prep.lUpper) || [0, 0, 0])[i]) * 0.5),
        lLower: ((g1.prep && g1.prep.lLower) || [0, 0, 0]).map((v, i) => (v + ((g2.prep && g2.prep.lLower) || [0, 0, 0])[i]) * 0.5),
        lHand:  ((g1.prep && g1.prep.lHand)  || [0, 0, 0]).map((v, i) => (v + ((g2.prep && g2.prep.lHand)  || [0, 0, 0])[i]) * 0.5)
      });
      R = Object.assign({}, g1.release, {
        lUpper: ((g1.release && g1.release.lUpper) || [0, 0, 0]).map((v, i) => (v + ((g2.release && g2.release.lUpper) || [0, 0, 0])[i]) * 0.5),
        lLower: ((g1.release && g1.release.lLower) || [0, 0, 0]).map((v, i) => (v + ((g2.release && g2.release.lLower) || [0, 0, 0])[i]) * 0.5),
        lHand:  ((g1.release && g1.release.lHand)  || [0, 0, 0]).map((v, i) => (v + ((g2.release && g2.release.lHand)  || [0, 0, 0])[i]) * 0.5)
      });
    }
    const pose = _poseBlend(P, R, prepW, relW);
    // The mirrored viewmodel presents its left hand to the player.
    if (fps) {
      for (const part of ['Upper', 'Lower', 'Hand']) {
        const r = pose['r' + part], l = pose['l' + part];
        pose['r' + part] = [l[0], -l[1], -l[2]];
        pose['l' + part] = [r[0], -r[1], -r[2]];
      }
    }
    const style = ch.style || 'bare';
    // style adaptation: bare hands perform full two-handed gestures; wands
    // stay one-handed and crisp; wizard staffs keep the shaft upright while
    // the free hand works; martial weapons channel through the haft.
    const styleArm = style === 'bare' ? 1.0 : style === 'wand' ? 0.92 : style === 'wizard_staff' ? 0.68 : 0.62;
    let rScale = styleArm, lScale = styleArm;
    if (style === 'wand') { rScale = 1.0; lScale = 0.16; }
    else if (style === 'wizard_staff') { rScale = 0.55; lScale = 0.72; }
    else if (style === 'weapon' || style === 'fighting_staff') { rScale = 0.58; lScale = 0.5; }
    // First-person viewmodel sits inches from the lens: large shoulder swings
    // throw the sleeve across the frame, so FPS uses a compact wrist-led
    // version of the same gesture (the spell clip plays on top of it).
    if (fps) { rScale *= 0.22; lScale *= 0.34; }
    const wristK = fps ? 1.15 : 1;

    const bones = model.__castBones || (model.__castBones = {
      spine_02: model.findByName('spine_02'),
      spine_03: model.findByName('spine_03'),
      upperarm_r: model.findByName('upperarm_r'),
      lowerarm_r: model.findByName('lowerarm_r'),
      hand_r: model.findByName('hand_r'),
      upperarm_l: model.findByName('upperarm_l'),
      lowerarm_l: model.findByName('lowerarm_l'),
      hand_l: model.findByName('hand_l')
    });
    const apply = (bone, euler) => {
      if (!bone || !euler) return;
      if (Math.abs(euler[0]) < 0.01 && Math.abs(euler[1]) < 0.01 && Math.abs(euler[2]) < 0.01) return;
      _gripQ.setFromEulerAngles(euler[0], euler[1], euler[2]);
      _gripCur.copy(bone.getLocalRotation()).mul(_gripQ);
      bone.setLocalRotation(_gripCur);
    };
    if (!fps) {
      // upper-body blending: torso follows the spell while legs keep walking/running
      const sp = pose.spine;
      apply(bones.spine_02, [sp[0] * 0.55, sp[1] * 0.55, sp[2] * 0.55]);
      apply(bones.spine_03, [sp[0] * 0.45, sp[1] * 0.45, sp[2] * 0.45]);
    }
    apply(bones.upperarm_r, [pose.rUpper[0] * rScale, pose.rUpper[1] * rScale, pose.rUpper[2] * rScale]);
    apply(bones.lowerarm_r, [pose.rLower[0] * rScale * 1.35, pose.rLower[1] * rScale * 1.35, pose.rLower[2] * rScale * 1.35]);
    apply(bones.hand_r,     [pose.rHand[0] * rScale * wristK, pose.rHand[1] * rScale * wristK, pose.rHand[2] * rScale * wristK]);
    const lf = fps && style !== 'bare' ? lScale * 0.4 : lScale;
    apply(bones.upperarm_l, [pose.lUpper[0] * lf, pose.lUpper[1] * lf, pose.lUpper[2] * lf]);
    apply(bones.lowerarm_l, [pose.lLower[0] * lf, pose.lLower[1] * lf, pose.lLower[2] * lf]);
    apply(bones.hand_l,     [pose.lHand[0] * lf, pose.lHand[1] * lf, pose.lHand[2] * lf]);

    // Imported rigs have different local axes. Align the casting arm with
    // the aim direction during release using its actual world-space bones.
    if (!fps && S.mode === 'tps' && S.camera && relW > 0.01 &&
        (ch.form === 'projectile' || ch.form === 'beam')) {
      for (const side of (ch.hands >= 2 ? ['r', 'l'] : ['r'])) {
        const upper = bones['upperarm_' + side], hand = bones['hand_' + side];
        if (!upper || !hand) continue;
        const from = hand.getPosition().clone().sub(upper.getPosition()).normalize();
        const target = S.camera.forward.clone().normalize();
        const delta = new pc.Quat().setFromDirections(from, target);
        const start = upper.getRotation().clone();
        const end = new pc.Quat().mul2(delta, start);
        upper.setRotation(new pc.Quat().slerp(start, end, relW * 0.9));
      }
    }

    if (ch.chargeHold || ch.chargedThrow) {
      const upper = model.findByName(fps ? 'upperarm_l' : 'upperarm_r');
      const lower = model.findByName(fps ? 'lowerarm_l' : 'lowerarm_r');
      const hand = model.findByName(fps ? 'hand_l' : 'hand_r');
      const head = model.findByName('Head');
      if (upper && lower && hand && head) {
        const yaw = (S.bodyYaw == null ? S.yaw : S.bodyYaw) * Math.PI / 180;
        const forward = new pc.Vec3(-Math.sin(yaw), 0, -Math.cos(yaw));
        const right = new pc.Vec3(Math.cos(yaw), 0, -Math.sin(yaw));
        const h = head.getPosition();
        const back = h.clone().add(right.clone().mulScalar(0.30)).sub(forward.clone().mulScalar(0.16));
        back.y -= 0.24;
        if (S.mode === 'fps') {
          back.copy(h).add(forward.clone().mulScalar(0.38)).add(right.clone().mulScalar(0.25));
          back.y -= 0.30;
        }
        const front = h.clone().add(forward.clone().mulScalar(0.72)).add(right.clone().mulScalar(0.12));
        front.y -= 0.24;
        const release = ch.chargeHold ? 0 : _smooth((elapsed - prepEnd) / Math.max(0.02, dur * ch.release));
        const weight = ch.chargeHold ? prepW : (ch.throwStart + (1 - ch.throwStart) * release) *
          (1 - _smooth((elapsed - relEnd) / Math.max(0.02, dur - relEnd)));
        const target = back.clone().lerp(back, front, release);
        const aim = (joint, endBone, destination) => {
          const origin = joint.getPosition();
          const from = endBone.getPosition().clone().sub(origin).normalize();
          const to = destination.clone().sub(origin).normalize();
          if (from.lengthSq() < 0.01 || to.lengthSq() < 0.01) return;
          const delta = new pc.Quat().setFromDirections(from, to);
          const start = joint.getRotation().clone(), end = new pc.Quat().mul2(delta, start);
          joint.setRotation(new pc.Quat().slerp(start, end, weight));
        };
        // Solve the elbow position first so the hand folds back beside the head.
        const shoulder = upper.getPosition().clone();
        const upperLen = lower.getPosition().clone().sub(shoulder).length();
        const lowerLen = hand.getPosition().clone().sub(lower.getPosition()).length();
        const axis = target.clone().sub(shoulder);
        const distance = axis.length();
        if (upperLen > 0.001 && lowerLen > 0.001 && distance > 0.001) {
          axis.normalize();
          const reach = Math.max(Math.abs(upperLen - lowerLen) + 0.001,
            Math.min(upperLen + lowerLen - 0.001, distance));
          const along = (upperLen * upperLen - lowerLen * lowerLen + reach * reach) / (2 * reach);
          const pole = right.clone().sub(forward.clone().mulScalar(0.6));
          pole.y -= 0.35;
          pole.sub(axis.clone().mulScalar(pole.dot(axis))).normalize();
          const elbow = shoulder.clone().add(axis.clone().mulScalar(along))
            .add(pole.mulScalar(Math.sqrt(Math.max(0, upperLen * upperLen - along * along))));
          aim(upper, lower, elbow);
          aim(lower, hand, target);
        }
      }
    }

    // bare-hand finger choreography: open/spread hands release magic
    const grips = VaelwynProgression.HAND_GRIPS;
    if (style === 'bare' && grips && grips.open) {
      const tight = (ch.gesture === 'gather_hurl' || ch.gesture === 'brace_slam' || ch.gesture === 'phase_snap') && prepW > 0.55;
      const g = tight ? grips.medium : grips.open;
      curlHandJoints(model, 'r', g);
      curlHandJoints(model, 'l', g);
    }
  }

  // Per-hand emission timers. The pooled VFX sprites follow the hand bones.
  function ensureCastOrbs() {
    if (!S.castOrbs.length) S.castOrbs = [{ enabled: false }, { enabled: false }];
    return S.castOrbs;
  }
  function castEnergyIntensity(ch, remaining) {
    if (!ch) return 0;
    const dur = ch.dur || 0.4;
    const elapsed = Math.max(0, dur - remaining);
    const prep = dur * (ch.prep || 0.3), rel = dur * (ch.release || 0.3);
    if (ch.chargeHold) return 0.2 + 0.8 * _smooth((S.casting ? S.casting.t : 0) / 1.5);
    if (ch.sustained) {
      return 0.35 + 0.65 * _smooth(elapsed / Math.max(0.06, prep)) * (0.88 + 0.12 * Math.sin(S.playT * 18));
    }
    if (elapsed < prep) return 0.15 + 0.85 * _smooth(elapsed / Math.max(0.03, prep));
    if (elapsed < prep + rel) {
      const t = (elapsed - prep) / Math.max(0.03, rel);
      return 1.05 - 0.45 * _smooth(t);
    }
    const t = (elapsed - prep - rel) / Math.max(0.03, dur - prep - rel);
    return Math.max(0, 0.6 * (1 - _smooth(t)));
  }
  function updateCastOrbs(dt) {
    const ch = S.castAnim;
    const active = !!(S.ready && S.screen === '__game' && !S.editing && ch && S.castT > 0.02);
    const orbs = ensureCastOrbs();
    if (!orbs.length) return;
    if (!active) {
      for (const o of orbs) if (o.enabled) o.enabled = false;
      return;
    }
    const useVm = S.mode === 'fps' && S.vm && S.vm.root && S.vm.root.enabled && S.vm.model;
    const model = useVm ? S.vm.model : S.model;
    if (!model) { for (const o of orbs) o.enabled = false; return; }
    const handsNeeded = (ch.style === 'wand' || ch.style === 'weapon') ? 1 : (ch.hands || 1);
    // The first-person viewmodel is mirrored and raises its left arm, so the
    // visible casting hand there is hand_l; TPS casts with the right hand.
    const mainSide = useVm ? 'l' : 'r';
    const otherSide = mainSide === 'l' ? 'r' : 'l';
    const sides = (handsNeeded >= 2 && !useVm) ? [mainSide, otherSide] : [mainSide];
    const intensity = castEnergyIntensity(ch, S.castT);
    for (let i = 0; i < 2; i++) {
      const o = orbs[i];
      const side = sides[i];
      const bone = side ? (model.findByName('hand_' + side)) : null;
      if (!side || !bone) { if (o.enabled) o.enabled = false; continue; }
      const wp = bone.getPosition();
      o.__emitT = (o.__emitT || 0) - dt;
      if (SFXV && o.__emitT <= 0) {
        o.__emitT = 0.065;
        SFXV.chargeHand({ id: ch.id, element: ch.element }, wp, intensity, S.playT * 13 + i * Math.PI);
        if (ch.chargeHold && ch.gesture === 'gather_hurl' && i === 0 && SFXV.chargeCore)
          SFXV.chargeCore({ id: ch.id, element: ch.element }, wp, intensity, S.playT * 5);
      }
      if (!o.enabled) o.enabled = true;
    }
  }
  function castInfo() {
    const ch = S.castAnim;
    if (!ch || S.castT <= 0.02) return { active: false, orbs: (S.castOrbs || []).filter((o) => o.enabled).length };
    const elapsed = Math.max(0, ch.dur - S.castT);
    const p = elapsed / ch.dur;
    const prepEnd = ch.prep || 0.3;
    const relEnd = prepEnd + (ch.release || 0.3);
    const phase = p < prepEnd ? 'prep' : p < relEnd ? 'release' : 'recover';
    return {
      active: true, id: ch.id, gesture: ch.gesture, secondaryGesture: ch.secondaryGesture || null,
      fused: !!ch.fused, style: ch.style, hands: ch.hands, sustained: !!ch.sustained,
      dur: ch.dur, prep: ch.prep, release: ch.release, recover: ch.recover,
      clip: ch.clip, phase, progress: Math.round(p * 1000) / 1000,
      prepEnd: Math.round(prepEnd * 1000) / 1000, relEnd: Math.round(relEnd * 1000) / 1000,
      intensity: Math.round(castEnergyIntensity(ch, S.castT) * 1000) / 1000,
      orbs: (S.castOrbs || []).filter((o) => o.enabled).length
    };
  }

  // sensible length and puts its grip in the palm; the mount turns it there.
  function mountWeapon(model, w, id, asset) {
    const mainHandName = model.__weaponHand || 'hand_r';
    const hand = model.findByName(mainHandName);
    if (!hand) { w.destroy(); return null; }
    if (model.__weaponOff) { model.__weaponOff.destroy(); model.__weaponOff = null; }
    const fit = VaelwynProgression.weaponFit(id);
    // the first-person mount rides the raised hand ('hand_l'); the body and
    // wardrobe mount uses the relaxed-arm pitch (rotTps)
    const fpsMount = mainHandName === 'hand_l';
    const rot = fit ? (fpsMount ? fit.rot : (fit.rotTps || fit.rot)) : [90, 0, 0];
    const s = fit ? fit.scale : 0.88;
    const thick = (fit && fit.thick) || [1, 1];
    const sx = s * thick[0], sy = s, sz = s * thick[1];
    const grip = fit ? fit.grip : [0, 0, 0];
    const palm = fit ? fit.palm : [0, 0.072, 0];
    const q = new pc.Quat().setFromEulerAngles(rot[0], rot[1], rot[2]);
    const held = q.transformVector(new pc.Vec3(grip[0] * sx, grip[1] * sy, grip[2] * sz));
    hand.addChild(w);
    w.setLocalPosition(palm[0] - held.x, palm[1] - held.y, palm[2] - held.z);
    w.setLocalEulerAngles(rot[0], rot[1], rot[2]);
    w.setLocalScale(sx, sy, sz);
    model.__weapon = w;
    model.__weaponId = id;
    // Paired fist weapons mount one on the right hand and one on the left hand
    if (fit && fit.paired && asset && asset.resource) {
      const offHandName = mainHandName === 'hand_r' ? 'hand_l' : 'hand_r';
      const offHand = model.findByName(offHandName);
      if (offHand) {
        const w2 = asset.resource.instantiateRenderEntity();
        w2.name = (w.name || 'weapon') + '-off';
        const rot2 = [rot[0], -rot[1], -rot[2]];
        const q2 = new pc.Quat().setFromEulerAngles(rot2[0], rot2[1], rot2[2]);
        const held2 = q2.transformVector(new pc.Vec3(grip[0] * sx, grip[1] * sy, grip[2] * sz));
        offHand.addChild(w2);
        w2.setLocalPosition(-palm[0] - held2.x, palm[1] - held2.y, palm[2] - held2.z);
        w2.setLocalEulerAngles(rot2[0], rot2[1], rot2[2]);
        w2.setLocalScale(sx, sy, sz);
        model.__weaponOff = w2;
      }
    }
    return w;
  }

  // ------------------------------------------------------------------ wardrobe 3D preview
  const prev = {
    app: null, canvas: null, hold: null, cam: null, chars: {}, assets: {}, yaw: -22,
    dragging: false, lx: 0, t: 0
  };
  let previewSeq = 0;

  function setPreviewStatus(text) {
    const el = $('previewStatus');
    if (el) el.textContent = text || '';
  }

  // The preview is a second PlayCanvas application. PlayCanvas keeps a
  // module-level "current application" that points at whichever app ticked
  // last, so the preview is torn down as soon as the wardrobe closes and
  // only exists while its screen is open.
  function teardownPreview() {
    if (!prev.app) return;
    const app = prev.app;
    prev.app = null; prev.hold = null; prev.cam = null; prev.chars = {}; prev.assets = {};
    previewSeq++;
    S.previewReady = false;
    try { app.destroy(); } catch (e) { /* ignore */ }
  }

  function ensurePreview() {
    const canvas = $('previewCanvas');
    if (!canvas) return null;
    if (prev.app) return prev.app;
    const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: false } });
    app.setCanvasFillMode(pc.FILLMODE_NONE);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    app.scene.ambientLight = new pc.Color(0.4, 0.43, 0.48);
    app.scene.toneMapping = pc.TONEMAP_ACES;
    app.scene.gammaCorrection = pc.GAMMA_SRGB;
    app.scene.exposure = 1.05;

    const cam = new pc.Entity('PreviewCamera', app);
    cam.addComponent('camera', { clearColor: new pc.Color(0.07, 0.1, 0.12), nearClip: 0.1, farClip: 30, fov: 32 });
    app.root.addChild(cam);
    cam.setPosition(0, 1.2, 3.95);
    cam.lookAt(new pc.Vec3(0, 0.98, 0));

    const key = new pc.Entity('PreviewKey', app);
    key.addComponent('light', {
      type: 'directional', color: new pc.Color(1.0, 0.93, 0.82), intensity: 1.9, castShadows: true,
      shadowDistance: 5, shadowResolution: 1024, normalOffsetBias: 0.05, shadowBias: 0.08, numCascades: 1
    });
    key.rotate(42, 28, 0);
    app.root.addChild(key);
    const fill = new pc.Entity('PreviewFill', app);
    fill.addComponent('light', { type: 'directional', color: new pc.Color(0.6, 0.72, 0.95), intensity: 0.55, castShadows: false });
    fill.rotate(-30, 210, 0);
    app.root.addChild(fill);
    const rim = new pc.Entity('PreviewRim', app);
    rim.addComponent('light', { type: 'directional', color: new pc.Color(0.95, 0.8, 0.6), intensity: 0.7, castShadows: false });
    rim.rotate(20, 160, 0);
    app.root.addChild(rim);

    // a stone disc and an inlaid ring under the traveller's feet
    const stageMat = new pc.StandardMaterial();
    stageMat.diffuse = new pc.Color(0.16, 0.2, 0.21);
    stageMat.roughness = 0.96;
    stageMat.update();
    const stage = buildMeshEntity('preview-stage', discGeo(1.9, 44), stageMat, { receiveShadows: true }, app);
    app.root.addChild(stage);
    const ringMat = new pc.StandardMaterial();
    ringMat.diffuse = new pc.Color(0.5, 0.4, 0.2);
    ringMat.emissive = new pc.Color(0.34, 0.25, 0.09);
    ringMat.emissiveIntensity = 0.55;
    ringMat.roughness = 0.7;
    ringMat.update();
    const ring = buildMeshEntity('preview-ring', discGeo(1.14, 40), ringMat, {}, app);
    ring.setLocalPosition(0, 0.006, 0);
    app.root.addChild(ring);
    prev.ringMat = ringMat;

    const hold = new pc.Entity('PreviewHold', app);
    app.root.addChild(hold);

    app.on('update', (dt) => {
      if (!prev.app || !prev.app.autoRender) return;
      prev.t += Math.min(dt, 0.05);
      if (!prev.dragging && prev.autoSpin !== false) prev.yaw += dt * 7;
      hold.setEulerAngles(0, prev.yaw, 0);
      for (const keyName of Object.keys(prev.chars)) {
        const e = prev.chars[keyName];
        if (e && e.enabled) {
          const pWid = e.__weaponId || '';
          const clipName = idleClipForWeapon(pWid);
          if (!ANIM.bank || !poseAnimAt(e, clipName, prev.t)) applyPose(e, idlePose(prev.t, _pose));
          applyHandGrip(e, pWid, { fps: false });
        }
      }
    });
    app.start();
    prev.app = app; prev.canvas = canvas; prev.hold = hold; prev.cam = cam;

    if (!canvas.__prevBound) {
      canvas.__prevBound = true;
      canvas.addEventListener('pointerdown', (e) => {
        prev.dragging = true; prev.lx = e.clientX;
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        e.preventDefault();
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!prev.dragging) return;
        prev.yaw -= (e.clientX - prev.lx) * 0.65;
        prev.lx = e.clientX;
      });
      const endDrag = () => { prev.dragging = false; };
      canvas.addEventListener('pointerup', endDrag);
      canvas.addEventListener('pointercancel', endDrag);
    }
    return app;
  }

  function loadPrevAsset(url) {
    if (!prev.assets[url]) {
      prev.assets[url] = new Promise((ok, bad) => {
        prev.app.assets.loadFromUrl(url, 'container', (e, a) => {
          if (e) { delete prev.assets[url]; bad(e); } else ok(a);
        });
      });
    }
    return prev.assets[url];
  }

  async function refreshPreview() {
    const app = ensurePreview();
    if (!app) return;
    const look = S.look;
    const key = look.gender === 'female' ? 'female' : 'male';
    const seq = ++previewSeq;
    setPreviewStatus(t('wardrobe.previewLoading'));
    try {
      if (!prev.chars[key]) {
        const asset = await loadPrevAsset('assets/chars/' + key + '.glb');
        if (seq !== previewSeq) return;
        if (!prev.chars[key]) {
          const e = asset.resource.instantiateRenderEntity();
          e.name = 'preview-' + key;
          prepareCharEntity(e);
          attachCharMaterials(e, asset);
          prev.hold.addChild(e);
          prev.chars[key] = e;
        }
      }
      const active = prev.chars[key];
      for (const k of Object.keys(prev.chars)) prev.chars[k].enabled = (k === key);
      applyClothes(active, look);
      applySkinAndEyes(active, look);
      applyHairAndTint(active, look, prev.app || S.app);
      if (active.__weapon) { active.__weapon.destroy(); active.__weapon = null; active.__weaponId = null; }
      if (active.__weaponOff) { active.__weaponOff.destroy(); active.__weaponOff = null; }
      const previewWid = S.previewWeapon !== null ? S.previewWeapon : look.weapon;
      if (previewWid) {
        const wa = await loadPrevAsset('assets/weapons/' + previewWid + '.glb');
        if (seq !== previewSeq) return;
        const curWid = S.previewWeapon !== null ? S.previewWeapon : S.look.weapon;
        if (previewWid === curWid && prev.chars[key] === active && active.enabled) {
          const w = wa.resource.instantiateRenderEntity();
          mountWeapon(active, w, previewWid, wa);
        }
      }
      applyRaceLook(active, look.race, look.height);
      raceRing(look.race);
      const prevClip = idleClipForWeapon(previewWid);
      if (!ANIM.bank || !poseAnimAt(active, prevClip, prev.t)) applyPose(active, idlePose(prev.t, _pose));
      applyHandGrip(active, previewWid, { fps: false });
      S.previewReady = true;
      setPreviewStatus('');
    } catch (e) {
      console.warn('wardrobe preview failed', e);
      if (seq === previewSeq) { S.previewReady = false; setPreviewStatus(t('wardrobe.previewError')); }
    }
  }

  // ------------------------------------------------------------------ race build
  // Every people shares the same traveller rig, so the rolled race is carried
  // by the body's silhouette (height and breadth), the traveller's own height
  // setting, and the colour of the focus ring underfoot.
  const RACE_BUILD = {
    vaelwynian: { height: 1.0, girth: 1.0 },
    sylvani: { height: 1.045, girth: 0.97 },
    stoneborn: { height: 0.95, girth: 1.07 },
    ironblood: { height: 1.02, girth: 1.08 },
    feykin: { height: 0.82, girth: 1.0 }
  };
  function applyRaceLook(entity, raceId, height) {
    if (!entity) return;
    const b = RACE_BUILD[raceId] || RACE_BUILD.vaelwynian;
    const k = Number.isFinite(height) ? Math.min(1.25, Math.max(0.75, height)) : 1;
    entity.setLocalScale(b.girth, b.height * k, b.girth);
  }
  function raceRing(raceId) {
    const P = VaelwynProgression;
    const r = P && P.raceById[raceId];
    if (!r || !prev.ringMat) return;
    const rgb = hexRgb(r.colour || '#c9a34a');
    prev.ringMat.diffuse = new pc.Color(rgb[0] * 0.72, rgb[1] * 0.72, rgb[2] * 0.72);
    prev.ringMat.emissive = new pc.Color(rgb[0] * 0.68, rgb[1] * 0.68, rgb[2] * 0.68);
    prev.ringMat.emissiveIntensity = 0.85;
    prev.ringMat.update();
  }
  function applyRaceToPreview(raceId) {
    const look = S.look;
    const key = look.gender === 'female' ? 'female' : 'male';
    const active = prev.chars[key];
    if (active && active.enabled) applyRaceLook(active, raceId, look.height);
    raceRing(raceId);
  }

  // ------------------------------------------------------------------ wardrobe ui
  function randomRace(exclude) {
    const pool = VaelwynProgression.RACES.filter((r) => r.id !== exclude);
    return (pool.length ? pool : VaelwynProgression.RACES)[Math.floor(Math.random() * (pool.length || VaelwynProgression.RACES.length))].id;
  }

  function renderRaceCard(finalId) {
    const P = VaelwynProgression;
    const card = $('raceCard');
    if (!card || !P) return;
    const r = P.raceById[finalId || S.look.race] || P.RACES[0];
    card.style.setProperty('--tint', r.colour);
    card.dataset.race = r.id;
    const chips = Object.keys(r.affinity).map((b) =>
      '<span class="chip" style="--c:' + P.BRANCHES[b].colour + '">+' + r.affinity[b] + ' ' + tr.branch(P.BRANCHES[b], b) + '</span>').join('');
    card.innerHTML =
      '<div class="rcHead"><span class="sigil">' + r.sigil + '</span>' +
      '<span><b>' + tr.race(r) + '</b><span class="rcRole">' + tr.epithet(r) + '</span></span></div>' +
      '<p>' + tr.raceBlurb(r) + '</p>' +
      '<div class="rcBonus">' + bonusLine(r.bonuses) + '</div>' +
      '<div class="chips">' + chips + '</div>';
  }

  // Roll tokens: leaving the wardrobe mid-roll cancels the remaining ticks.
  let rollSeq = 0;
  function stopRaceRoll() {
    rollSeq++;
    S.raceRolling = false;
    S.rollPreviewRace = null;
  }

  // Unlimited rerolls, both while creating a traveller and on a saved one
  // (kept open for testing). Every tick updates the preview model (build +
  // ring), the race card (description, bonuses, affinity chips) and the stat
  // sheet at once. A saved traveller's race only changes in the save when
  // Save & Done is pressed; Back restores the saved race.
  function rollRaceAnimated() {
    if (S.raceRolling || S.entering) return;
    S.raceRolling = true;
    S.rollPreviewRace = S.look.race;
    const seq = ++rollSeq;
    const card = $('raceCard');
    if (card) card.classList.add('rolling');
    const reroll = $('reroll'); if (reroll) reroll.disabled = true;
    const note = $('fateNote'); if (note) note.textContent = t('wardrobe.rolling');
    updateWardrobeSummary();
    let ticks = 0;
    const total = 9;
    let shown = S.look.race;
    const spin = () => {
      if (seq !== rollSeq || S.screen !== 'wardrobe') return;
      ticks++;
      shown = randomRace(shown);
      S.rollPreviewRace = shown;
      renderRaceCard(shown);
      applyRaceToPreview(shown);
      updateWardrobeSummary();
      SFX.play('roll_tick', { vol: 0.55, rate: 0.88 + ticks * 0.04 });
      if (ticks < total) {
        setTimeout(spin, 40 + ticks * 10);
      } else {
        S.look.race = shown;
        S.pendingRace = shown;
        S.rollPreviewRace = null;
        S.rolledOnce = true;
        S.raceRolling = false;
        if (card) card.classList.remove('rolling');
        if (note) note.textContent = t('wardrobe.fateNote');
        if (reroll) { reroll.hidden = false; reroll.disabled = false; }
        SFX.play('roll_done', { vol: 0.7 });
        renderRaceCard();
        updateWardrobeSummary();
        applyRaceToPreview(shown);
        if (!S.previewReady) refreshPreview();
      }
    };
    setTimeout(spin, 50);
  }

  function segButtons(wrap, items, current, onPick, dataKey) {
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const it of items) {
      const val = Array.isArray(it) ? it[0] : it;
      const label = Array.isArray(it) ? it[1] : it;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.className = current === val ? 'sel' : '';
      if (dataKey) b.dataset[dataKey] = val === '' ? 'none' : String(val);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', current === val ? 'true' : 'false');
      b.onclick = () => onPick(val);
      wrap.appendChild(b);
    }
  }

  function swatchRow(wrap, tones, current, kind, onPick, dataKey) {
    if (!wrap) return;
    wrap.innerHTML = '';
    tones.forEach(([hex, key], i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch ' + kind + (current === i ? ' sel' : '');
      b.style.background = hex;
      b.title = t(key);
      b.dataset[dataKey] = String(i);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', current === i ? 'true' : 'false');
      b.setAttribute('aria-label', t(key));
      b.onclick = () => onPick(i);
      wrap.appendChild(b);
    });
  }

  function pieceLabel(P, slot, id) {
    const p = P.pieceById(slot, id);
    return p ? t(p.label) : id;
  }
  function equippedPiece(look, slot) {
    const c = look.clothes && look.clothes[slot], a = look.accessories && look.accessories[slot];
    return (c && c !== 'none') ? c : (a || 'none');
  }

  // One wrap of piece buttons per slot: label on top, every piece for that
  // slot below. Locked pieces stay visible but disabled so the road ahead is
  // readable; incompatible ones explain what they clash with.
  function pieceGroups(P, wrap, look, slots, pieces, dataKey) {
    if (!wrap) return;
    wrap.innerHTML = '';
    const busy = !!S.entering;
    for (const slot of slots) {
      const list = pieces[slot.id] || [];
      const row = document.createElement('div');
      row.className = 'subOpt';
      const label = document.createElement('span');
      label.className = 'optLabel';
      label.textContent = t(slot.label);
      row.appendChild(label);
      const seg = document.createElement('div');
      seg.className = 'seg wrap';
      const current = (dataKey === 'cloth' ? look.clothes : look.accessories)[slot.id];
      for (const p of list) {
        const fitted = P.visualPart(slot.id, p.id) !== null;
        const unlocked = fitted && P.pieceUnlocked(look, slot.id, p.id);
        const clashes = unlocked ? P.pieceClashes(look, slot.id, p.id) : [];
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset[dataKey + 'Slot'] = slot.id;
        b.dataset[dataKey] = p.id;
        b.className = (current === p.id ? 'sel' : '') + (unlocked ? '' : ' locked');
        b.disabled = !unlocked || busy;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', current === p.id ? 'true' : 'false');
        const name = t(p.label);
        b.innerHTML = '<span class="pn">' + esc(name) + '</span>' +
          (unlocked ? '' : '<span class="lk">' + esc(t(fitted ? 'wardrobe.locked' : 'wardrobe.fitting')) + '</span>');
        b.setAttribute('aria-label', name);
        if (!unlocked) b.title = t(fitted ? 'wardrobe.lockedHint' : 'wardrobe.fittingHint');
        else if (clashes.length) {
          const names = clashes.map((s) => pieceLabel(P, s, equippedPiece(look, s))).filter(Boolean);
          b.title = t('wardrobe.clashHint', { name: names.join(', ') });
        } else b.title = name;
        b.onclick = () => {
          if (S.entering) return;
          const clashSlots = P.pieceClashes(look, slot.id, p.id);
          const names = clashSlots.map((s) => pieceLabel(P, s, equippedPiece(look, s))).filter(Boolean);
          const r = P.equipPiece(look, slot.id, p.id);
          if (!r.ok) return;
          if (r.cleared.length && names.length) {
            toast(t('wardrobe.clashCleared', { name: names.join(', ') }), 2800);
          }
          SFX.play(r.cleared.length ? 'ui_cancel' : 'equip', { vol: 0.6 });
          buildWardrobe();
          refreshPreview();
        };
        seg.appendChild(b);
      }
      row.appendChild(seg);
      wrap.appendChild(row);
    }
  }

  function buildWardrobe() {
    const P = VaelwynProgression;
    if (!P) return;
    S.look = prepareLook(S.look);
    const look = S.look;
    const saved = !!(S.hasSave && S.progress && S.progress.race && P.raceById[S.progress.race]);
    if (saved) look.race = S.progress.race;
    if (!P.raceById[look.race]) look.race = S.pendingRace = randomRace(null);
    if (TINTS[look.tint] && TINTS[look.tint][0] !== look.hairTint) look.hairTint = TINTS[look.tint][0];

    const nameInput = $('charName');
    if (nameInput) {
      if (document.activeElement !== nameInput) nameInput.value = S.charName || '';
      nameInput.placeholder = t('wardrobe.namePh');
    }

    // ---- Race section: fate's dice roll only while creating a new traveller
    const otherInputsBusy = S.raceRolling || S.entering;
    const reroll = $('reroll'), fate = $('fateNote'), savedNote = $('savedRaceNote');
    if (savedNote) { savedNote.hidden = !saved; savedNote.textContent = t('wardrobe.savedRace'); }
    if (reroll) {
      reroll.hidden = false;
      reroll.style.display = '';
      reroll.disabled = otherInputsBusy;
    }
    if (fate) {
      fate.hidden = saved;
      fate.textContent = S.raceRolling ? t('wardrobe.rolling') : t('wardrobe.fateNote');
    }

    // ---- Body
    segButtons($('genderPick'), [['male', t('wardrobe.male')], ['female', t('wardrobe.female')]], look.gender, (v) => {
      if (look.gender === v) return;
      look.gender = v;
      if (v === 'female') { look.facial = 'none'; look.beard = false; }
      SFX.play('ui_select');
      buildWardrobe(); refreshPreview();
    }, 'gender');

    segButtons($('hairPick'), hairChoices(look.gender), look.hair, (v) => {
      if (look.hair === v) return;
      look.hair = v;
      SFX.play('ui_select');
      buildWardrobe(); refreshPreview();
    }, 'hair');

    const facialGroup = $('facialGroup');
    if (facialGroup) facialGroup.hidden = look.gender === 'female';
    segButtons($('facialPick'), [['none', t('wardrobe.facial.none')], ['beard', t('wardrobe.facial.beard')]], look.facial || 'none', (v) => {
      if ((look.facial || 'none') === v) return;
      look.facial = v; look.beard = v === 'beard';
      SFX.play('ui_select');
      buildWardrobe(); refreshPreview();
    }, 'facial');

    const heightInput = $('heightPick'), heightVal = $('heightVal');
    if (heightInput) {
      heightInput.value = String(Math.round(look.height * 100));
      const showHeight = () => { if (heightVal) heightVal.textContent = Math.round(look.height * 100) + '%'; };
      showHeight();
      heightInput.oninput = () => {
        look.height = Math.min(P.HEIGHT_MAX, Math.max(P.HEIGHT_MIN, Math.round(+heightInput.value) / 100));
        showHeight();
        applyRaceToPreview(look.race);
      };
      heightInput.onchange = () => { SFX.play('ui_toggle', { vol: 0.5 }); };
    }

    swatchRow($('skinPick'), P.SKIN_TONES, look.skin, 'skin', (i) => {
      if (look.skin === i) return;
      look.skin = i;
      SFX.play('ui_toggle', { vol: 0.5 });
      buildWardrobe(); refreshPreview();
    }, 'skin');

    const tintWrap = $('tintPick');
    if (tintWrap) {
      tintWrap.innerHTML = '';
      TINTS.forEach(([hex, key], i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'swatch' + (look.tint === i ? ' sel' : '');
        b.style.background = hex;
        b.title = t(key);
        b.dataset.tint = String(i);
        b.setAttribute('aria-label', t(key));
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', look.tint === i ? 'true' : 'false');
        b.onclick = () => {
          look.tint = i; look.hairTint = hex;
          SFX.play('ui_toggle', { vol: 0.5 });
          buildWardrobe(); refreshPreview();
        };
        tintWrap.appendChild(b);
      });
    }

    swatchRow($('eyePick'), P.EYE_TONES, look.eye, 'eye', (i) => {
      if (look.eye === i) return;
      look.eye = i;
      SFX.play('ui_toggle', { vol: 0.5 });
      buildWardrobe(); refreshPreview();
    }, 'eye');

    // ---- Clothes: every slot, then weapon category tabs and pieces
    pieceGroups(P, $('clothesPick'), look, P.CLOTH_SLOTS, P.CLOTH_PIECES, 'cloth');
    pieceGroups(P, $('accPick'), look, P.ACCESSORY_SLOTS, P.ACCESSORY_PIECES, 'acc');
    const setBox = $('accPick');
    if (setBox) {
      const remaining = P.CLOTHING_SETS.filter(set => !(look.unlocked || []).includes(set));
      if (remaining.length) {
        const details = document.createElement('details');
        details.className = 'subOpt';
        const summary = document.createElement('summary');
        summary.textContent = t('wardrobe.sets');
        details.appendChild(summary);
        const note = document.createElement('p');
        note.textContent = t('wardrobe.setsNote', { n: P.CLOTHING_SET_PRICE });
        details.appendChild(note);
        const row = document.createElement('div'); row.className = 'seg wrap';
        for (const set of remaining) {
          const b = document.createElement('button'); b.type = 'button';
          b.textContent = t('wardrobe.setBuy', { name: t('wardrobe.set.' + set), n: P.CLOTHING_SET_PRICE });
          b.disabled = !S.started || !S.exp || S.exp.coins < P.CLOTHING_SET_PRICE;
          b.onclick = () => {
            if (!S.started) return;
            const r = P.buyClothingSet(look, S.exp, set);
            if (!r.ok) return;
            persist(); SFX.play('ui_confirm', { vol: 0.6 }); buildWardrobe();
          };
          row.appendChild(b);
        }
        details.appendChild(row); setBox.appendChild(details);
      }
    }

    if (!WEAPON_CATS.some((c) => c.id === S.previewCat)) S.previewCat = 'fists';
    const activePreviewWid = S.previewWeapon !== null ? S.previewWeapon : look.weapon;
    if (activePreviewWid) {
      const cat = weaponCategory(activePreviewWid);
      if (cat && !S.previewCat) S.previewCat = cat;
    }
    const catWrap = $('weaponCat');
    if (catWrap) {
      catWrap.innerHTML = '';
      for (const c of WEAPON_CATS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = t('wcat.' + c.id);
        b.className = S.previewCat === c.id ? 'sel' : '';
        b.dataset.cat = c.id;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', S.previewCat === c.id ? 'true' : 'false');
        b.onclick = () => {
          S.previewCat = c.id;
          SFX.play('ui_page', { vol: 0.5 });
          // Browse the category without changing the equipped weapon.
          const first = c.items[0];
          if (first !== undefined) {
            S.previewWeapon = first;
            refreshPreview();
          }
          buildWardrobe();
        };
        catWrap.appendChild(b);
      }
    }
    const cat = WEAPON_CATS.find((c) => c.id === S.previewCat) || WEAPON_CATS[0];
    const wWrap = $('weaponPick');
    if (wWrap) {
      wWrap.innerHTML = '';
      for (const id of cat.items) {
        const owned = P.weaponOwned(look, id);
        const equipped = (look.weapon || '') === id;
        const previewing = (activePreviewWid || '') === id;
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = id ? weaponLabel(id) : t('wunarmed');
        b.className = (equipped ? 'sel' : (previewing ? 'sel' : '')) + (owned ? '' : ' locked');
        b.dataset.weapon = id || 'none';
        b.dataset.owned = owned ? '1' : '0';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', equipped ? 'true' : 'false');
        if (!owned) b.title = t('wpreviewBadge');
        b.onclick = () => {
          S.previewWeapon = id;
          if (owned) {
            P.equipWeapon(look, id);
            SFX.play('equip', { vol: 0.6 });
          } else {
            SFX.play('ui_page', { vol: 0.45 });
            const note = $('wardrobeNote');
            if (note) note.textContent = t('wpreviewBadge');
          }
          buildWardrobe(); refreshPreview();
        };
        wWrap.appendChild(b);
      }
    }

    renderRaceCard();
    updateWardrobeSummary();
  }

  const WEAPON_NAMED = {
    staff_crystal: 'wnCrystal', wand_wooden: 'wnWoodenWand', staff_oak: 'wnOak',
    staff_ember: 'wnEmber', staff_frost: 'wnFrost', staff_willow: 'wnWillow',
    staff_cleric: 'wnCleric', staff_wraith: 'wnWraith', staff_archmage: 'wnArchmage'
  };

  function weaponLabel(id) {
    // sword_A -> "Sword A", bow_B_withString -> "Bow B", fistweapon_A_stacked -> "Knuckles A (stacked)"
    if (WEAPON_NAMED[id]) return t(WEAPON_NAMED[id]);
    const m = /^([a-z]+)_?([A-Z]?)(.*)$/.exec(id || '');
    if (!m) return id;
    const word = ({ sword: 'wsword', axe: 'waxe', hammer: 'whammer', spear: 'wspear', halberd: 'whalberd', bow: 'wbow', staff: 'wstaff', wand: 'wwand', dagger: 'wdagger', shield: 'wshield', fistweapon: 'wfist' })[m[1]];
    let label = (word ? t(word) : m[1]) + (m[2] ? ' ' + m[2] : '');
    if (id === 'bow_A_withString' || id === 'bow_B_withString') label += ' (' + t('wstring') + ')';
    if (/_stacked$/.test(id)) label += ' (' + t('wstacked') + ')';
    return label;
  }

  // Stat sheet: eight labelled bars with exact numbers, and race, calling and
  // path points shown separately above them.
  function updateWardrobeSummary() {
    const P = VaelwynProgression;
    if (!P) return;
    const saved = !!(S.hasSave && S.progress && S.progress.race && P.raceById[S.progress.race]);
    const rollingRace = (S.raceRolling && S.rollPreviewRace && P.raceById[S.rollPreviewRace]) ? S.rollPreviewRace : null;
    const raceId = rollingRace || S.look.race;
    const race = P.raceById[raceId] || P.RACES[0];
    const sheet = P.statSheet(saved ? Object.assign({}, S.progress, { race: raceId }) : P.createState(0, { race: raceId }));
    const pts = saved ? (S.progress.points || 0) : P.startingPoints({ race: raceId });
    const clsLabel = saved ? tr.cls(S.grown || P.classOf(S.progress)) : t('wardrobe.callingUnbound');

    const meta = $('statMeta');
    if (meta) {
      const cell = (label, val) => '<div><small>' + esc(label) + '</small><b>' + esc(val) + '</b></div>';
      meta.innerHTML =
        cell(t('stat.race'), tr.race(race)) +
        cell(t('stat.calling'), clsLabel) +
        cell(t('wardrobe.ptsAvailable'), String(pts)) +
        cell(t('wardrobe.ptsSpent'), String(sheet.spent));
    }
    const sheetEl = $('statSheet');
    if (sheetEl) {
      sheetEl.innerHTML = sheet.stats.map((row) => {
        const pct = Math.round(row.frac * 100);
        return '<div class="statRow" data-stat="' + row.key + '" style="--tone:' + row.tone + '">' +
          '<span class="sName">' + esc(t(row.label)) + '</span>' +
          '<span class="sBar" role="meter" aria-label="' + esc(t(row.label)) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '">' +
          '<i style="width:' + pct + '%"></i></span>' +
          '<span class="sVal">' + esc(row.text) + '</span></div>';
      }).join('');
    }

    const done = $('wardrobeDone');
    if (done) done.disabled = !(window.vaelwynBooted && !S.raceRolling && !S.entering);
    const note = $('wardrobeNote');
    if (note) {
      if (S.entering) note.textContent = t('wardrobe.loading');
      else if (saved) {
        note.textContent = t('wardrobe.noteSaved', {
          name: S.progress.name || S.charName || t('wardrobe.namePh'), race: tr.race(race),
          cls: clsLabel, points: pts
        });
      } else note.textContent = t('wardrobe.noteUnsaved');
    }
  }

  function openWardrobe() {
    const P = VaelwynProgression;
    if (!P) return;
    stopRaceRoll();
    const saved = !!(S.hasSave && S.progress && S.progress.race && P.raceById[S.progress.race]);
    S.look = prepareLook(S.look);
    let roll = false;
    if (saved) {
      S.look.race = S.progress.race;
    } else if (!S.started) {
      // a new traveller: fate rolls the people, and can be rerolled freely
      if (!P.raceById[S.look.race]) S.look.race = randomRace(null);
      S.pendingRace = S.look.race;
      roll = !S.rolledOnce;
    }
    showScreen('wardrobe');
    if (roll) { S.rolledOnce = true; setTimeout(() => { if (S.screen === 'wardrobe') rollRaceAnimated(); }, 160); }
  }

  // Save & Done: writes the look (and name) and returns to the screen the
  // wardrobe was opened from. When creating the first traveller from
  // Singleplayer, saving steps straight onto the road.
  async function saveWardrobe() {
    if (S.raceRolling || S.entering) return;
    const P = VaelwynProgression;
    const nameInput = $('charName');
    if (nameInput) S.charName = nameInput.value.trim().slice(0, 26);
    const saved = !!(S.hasSave && S.progress && S.progress.race && P.raceById[S.progress.race]);
    S.look = prepareLook(S.look);
    if (saved && P.raceById[S.look.race] && S.progress.race !== S.look.race) {
      S.progress.race = S.look.race;
      recomputeMods();
      // a traveller on the road keeps their current health and mana, clamped to the new pools
      if (S.started) {
        S.caster.health = Math.min(S.caster.health, S.mods.maxHealth);
        S.caster.mana = Math.min(S.caster.mana, S.mods.maxMana);
      }
      refreshHud(true);
    }
    if (S.progress && S.charName) S.progress.name = S.charName;
    if (S.wardrobeReturn === 'start') {
      S.wardrobeReturn = 'title';
      await enterGame();
      return;
    }
    persist();
    SFX.play('ui_confirm', { vol: 0.6 });
    if (S.started) {
      dressPlayer();
    }
    leaveWardrobe();
    if (S.started) toast(t('wardrobe.saved'), 1800);
  }

  // ------------------------------------------------------------------ options
  // Minecraft-style Options: a two-column menu where every button opens its
  // own page. Rows reuse the same controls, settings object and persistence.
  const OPTION_ROWS = [
    {
      id: 'quality', page: 'video', section: 'options.graphics', label: 'options.quality', kind: 'choice',
      options: ['options.quality.low', 'options.quality.medium', 'options.quality.high'],
      get: () => settings.quality,
      set: (v) => { applyQualityPreset(v); applySettings(); }
    },
    {
      id: 'resolution', page: 'video', label: 'options.resolution', kind: 'slider', min: 50, max: 100, step: 5, defer: true,
      get: () => settings.resolution, set: (v) => { settings.resolution = v; applySettings(); }, fmt: (v) => v + '%'
    },
    {
      id: 'render', page: 'video', label: 'options.render', kind: 'slider', min: 1, max: 3, step: 0.25, defer: true,
      get: () => settings.render,
      set: (v) => { settings.render = v; applySettings(); }, fmt: (v) => v + '×'
    },
    {
      id: 'shadows', page: 'video', label: 'options.shadows', kind: 'choice',
      options: ['options.shadows.0', 'options.shadows.1', 'options.shadows.2'],
      get: () => settings.shadows, set: (v) => { settings.shadows = v; applySettings(); }
    },
    {
      id: 'foliage', page: 'video', label: 'options.grass', kind: 'slider', min: 0, max: 100, step: 10, defer: true,
      get: () => settings.foliage, set: (v) => { settings.foliage = v; applySettings(); }, fmt: (v) => v + '%'
    },
    {
      id: 'vfx', page: 'video', label: 'options.vfx', kind: 'choice',
      options: ['options.vfx.0', 'options.vfx.1', 'options.vfx.2'],
      get: () => settings.vfx, set: (v) => { settings.vfx = v; applySettings(); }
    },
    {
      id: 'fov', page: 'video', label: 'options.fov', kind: 'slider', min: 50, max: 100, step: 1,
      get: () => settings.fov, set: (v) => { settings.fov = v; applySettings(); }, fmt: (v) => v + '°'
    },
    {
      id: 'master', page: 'sound', section: 'options.audio', label: 'options.master', kind: 'slider', min: 0, max: 100, step: 5,
      get: () => settings.master, set: (v) => { settings.master = v; applySettings(); }, fmt: (v) => v + '%'
    },
    {
      id: 'sfx', page: 'sound', label: 'options.sfx', kind: 'slider', min: 0, max: 100, step: 5,
      get: () => settings.sfx, set: (v) => { settings.sfx = v; applySettings(); }, fmt: (v) => v + '%'
    },
    {
      id: 'ambience', page: 'sound', label: 'options.ambience', kind: 'slider', min: 0, max: 100, step: 5,
      get: () => settings.ambience, set: (v) => { settings.ambience = v; applySettings(); }, fmt: (v) => v + '%'
    },
    {
      id: 'sens', page: 'controls', label: 'options.sens', kind: 'slider', min: 25, max: 300, step: 5,
      get: () => settings.sens, set: (v) => { settings.sens = v; applySettings(); }, fmt: (v) => v + '%'
    },
    {
      id: 'view', page: 'controls', label: 'options.view', kind: 'choice',
      options: ['options.view.first', 'options.view.third'],
      get: () => (settings.view === 'third' ? 1 : 0),
      set: (i) => { settings.view = i === 1 ? 'third' : 'first'; applySettings(); }
    },
    {
      id: 'headBob', page: 'accessibility', label: 'options.headBob', kind: 'choice',
      options: ['options.off', 'options.on'],
      get: () => (settings.headBob ? 1 : 0),
      set: (i) => { settings.headBob = i === 1; applySettings(); }
    },
    {
      id: 'flash', page: 'accessibility', label: 'options.flash', kind: 'choice',
      options: ['options.off', 'options.on'],
      get: () => (settings.screenFlash ? 1 : 0),
      set: (i) => { settings.screenFlash = i === 1; applySettings(); }
    },
    {
      id: 'shake', page: 'accessibility', label: 'options.shake', kind: 'slider', min: 0, max: 100, step: 10,
      get: () => settings.shake, set: (v) => { settings.shake = v; applySettings(); }, fmt: (v) => v + '%'
    },
    {
      id: 'lang', page: 'language', section: 'options.interface', label: 'options.language', kind: 'choice',
      options: ['English', 'Português'],
      get: () => (settings.lang === 'pt' ? 1 : 0),
      set: (i) => { settings.lang = i === 1 ? 'pt' : 'en'; applySettings(); },
      fmtValue: (i) => (i === 0 ? 'English' : 'Português')
    }
  ];

  const OPTION_PAGES = {
    video: { title: 'options.video', lead: 'options.videoLead' },
    sound: { title: 'options.sound', lead: 'options.soundLead' },
    controls: { title: 'options.controls', lead: 'options.controlsLead' },
    accessibility: { title: 'options.accessibility', lead: 'options.accessibilityLead' },
    language: { title: 'options.language', lead: 'options.languageLead' }
  };

  // Left column: Skin Customisation, Video Settings, Language, Accessibility.
  // Right column: Music & Sounds, Controls, Chat Settings (multiplayer only).
  const OPTION_MENU = [
    [
      { id: 'skin', label: 'options.skin', sub: 'options.skinSub', action: 'skin' },
      { id: 'video', label: 'options.video', sub: 'options.videoSub', page: 'video' },
      { id: 'language', label: 'options.language', sub: 'options.languageSub', page: 'language' },
      { id: 'accessibility', label: 'options.accessibility', sub: 'options.accessibilitySub', page: 'accessibility' }
    ],
    [
      { id: 'sound', label: 'options.sound', sub: 'options.soundSub', page: 'sound' },
      { id: 'controls', label: 'options.controls', sub: 'options.controlsSub', page: 'controls' },
      { id: 'chat', label: 'options.chat', sub: 'options.chatSoon', disabled: true }
    ]
  ];

  function applyQualityPreset(q) {
    const p = QUALITY_PRESETS[q] || QUALITY_PRESETS[1];
    settings.quality = Number(q);
    settings.resolution = p.resolution;
    settings.render = p.render;
    settings.shadows = p.shadows;
    settings.foliage = p.foliage;
    settings.vfx = p.vfx;
  }

  function openOptionPage(page) {
    listeningFor = null;
    S.optionsPage = OPTION_PAGES[page] ? page : 'main';
    $('menu').scrollTop = 0;
    SFX.play('ui_page', { vol: 0.5 });
    buildOptions();
  }

  function openSkinFromOptions() {
    S.wardrobeReturn = 'options';
    openWardrobe();
  }

  function bindText(key) {
    const words = settings.lang === 'pt' ? {
      heading: 'Teclas', movement: 'Movimento', panels: 'Painéis', actions: 'Ações',
      spells: 'Feitiços', items: 'Itens', prompt: 'Escolhe uma tecla para alterar.',
      listen: 'Prima uma tecla…', invalid: 'Tecla indisponível. Tenta outra.',
      hint: 'Uma tecla já atribuída troca de função com a selecionada. Esc cancela.',
      reset: 'Repor teclas'
    } : {
      heading: 'Keybindings', movement: 'Movement', panels: 'Panels', actions: 'Actions',
      spells: 'Spells', items: 'Items', prompt: 'Select a key to change it.',
      listen: 'Press a key…', invalid: 'Key unavailable. Try another.',
      hint: 'An assigned key swaps actions. Esc cancels.', reset: 'Reset keys'
    };
    return words[key] || key;
  }
  function renderKeybinds() {
    const el = $('keybindList');
    if (!el) return;
    el.innerHTML = '<div class="optSection">' + bindText('heading') + '</div>' +
      '<p class="bindNotice" id="bindNotice" role="status">' + bindText(listeningFor ? 'listen' : 'hint') + '</p>';
    for (const [group, rows] of Keys.groups) {
      const title = document.createElement('div');
      title.className = 'optSection'; title.textContent = bindText(group); el.appendChild(title);
      for (const [id, en, pt] of rows) {
        const row = document.createElement('div'), label = document.createElement('span'), btn = document.createElement('button');
        row.className = 'bindRow'; label.textContent = settings.lang === 'pt' ? pt : en;
        btn.type = 'button'; btn.dataset.keybind = id;
        btn.textContent = listeningFor === id ? bindText('listen') : settings.bindings[id].map(Keys.display).join(' / ');
        btn.classList.toggle('listening', listeningFor === id);
        btn.setAttribute('aria-label', label.textContent + ': ' + btn.textContent);
        btn.onclick = () => {
          listeningFor = listeningFor === id ? null : id;
          renderKeybinds();
          const focus = el.querySelector('[data-keybind="' + id + '"]'); if (focus) focus.focus({ preventScroll: true });
        };
        row.append(label, btn); el.appendChild(row);
      }
    }
  }

  function buildOptions() {
    const menu = $('optionsMenu');
    const list = $('optionsList');
    const mainEl = $('optionsMain');
    const pageEl = $('optionsPage');
    if (!list || !menu || !mainEl || !pageEl) return;
    const page = OPTION_PAGES[S.optionsPage] ? S.optionsPage : 'main';
    S.optionsPage = page;
    const sub = page !== 'main';
    const keyList = $('keybindList');
    if (keyList) keyList.hidden = page !== 'controls';
    if (page !== 'controls') listeningFor = null;
    if ($('optionsReset')) $('optionsReset').textContent = page === 'controls' ? bindText('reset') : t('common.reset');
    mainEl.hidden = sub;
    pageEl.hidden = !sub;
    const title = $('optionsTitle'), lead = $('optionsLead');
    if (title) title.textContent = sub ? t(OPTION_PAGES[page].title) : t('options.title');
    if (lead) { lead.textContent = ''; lead.hidden = true; }

    if (!sub) {
      menu.innerHTML = '';
      for (const col of OPTION_MENU) {
        const colEl = document.createElement('div');
        colEl.className = 'optCol';
        for (const item of col) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mc-btn' + (item.id === 'skin' ? ' primary' : '');
          btn.id = 'optMenu-' + item.id;
          btn.dataset.optmenu = item.id;
          if (item.disabled) { btn.disabled = true; btn.setAttribute('aria-disabled', 'true'); }
          btn.innerHTML = '<span>' + esc(t(item.label)) + '</span>';
          if (!item.disabled) btn.onclick = () => {
            SFX.play('ui_click', { vol: 0.5 });
            if (item.action === 'skin') openSkinFromOptions();
            else if (item.page) openOptionPage(item.page);
          };
          colEl.appendChild(btn);
        }
        menu.appendChild(colEl);
      }
      return;
    }

    list.innerHTML = '';
    for (const row of OPTION_ROWS) {
      if (row.page !== page) continue;
      if (row.section) {
        const h = document.createElement('div');
        h.className = 'optSection';
        h.textContent = t(row.section);
        list.appendChild(h);
      }
      if (!row.id) continue;
      const el = document.createElement('div');
      el.className = 'optRow';
      el.dataset.option = row.id;
      const name = document.createElement('div');
      name.className = 'optName';
      name.textContent = t(row.label);
      const ctrl = document.createElement('div');
      ctrl.className = 'optCtrl';
      if (row.kind === 'slider') {
        const input = document.createElement('input');
        input.type = 'range';
        input.className = 'mc-slider';
        input.min = row.min; input.max = row.max; input.step = row.step;
        input.value = row.get();
        input.dataset.opt = row.id;
        input.setAttribute('aria-label', t(row.label));
        const val = document.createElement('span');
        val.className = 'optVal';
        val.textContent = row.fmt ? row.fmt(+input.value) : input.value;
        input.addEventListener('input', () => {
          const v = +input.value;
          val.textContent = row.fmt ? row.fmt(v) : String(v);
          SFX.play('roll_tick', { vol: 0.18, rate: 1.7 });
          if (!row.defer) row.set(v);
        });
        input.addEventListener('change', () => {
          if (row.defer) row.set(+input.value);
          SFX.play('ui_toggle', { vol: 0.5 });
        });
        ctrl.appendChild(input);
        ctrl.appendChild(val);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mc-choice';
        btn.dataset.choice = row.id;
        const label = () => {
          const v = row.get();
          btn.textContent = row.fmtValue ? row.fmtValue(v) : t(row.options[v]);
        };
        label();
        btn.onclick = () => {
          SFX.play('ui_toggle', { vol: 0.6 });
          row.set((row.get() + 1) % row.options.length);
          if (row.id === 'lang') return;   // applySettings rebuilt the screen in the new language
          buildOptions();
        };
        ctrl.appendChild(btn);
      }
      el.appendChild(name);
      el.appendChild(ctrl);
      list.appendChild(el);
    }
    if (page === 'controls') renderKeybinds();
  }

  function applyAudioSettings() {
    if (!window.VaelwynAudio) return;
    SFX.setVolumes({ master: settings.master / 100, sfx: settings.sfx / 100, ambience: settings.ambience / 100 });
  }

  let rebuildTimer = null;
  function scheduleWorldRebuild() {
    if (!S.world || !S.player) return;
    const worldRadius = S.world.config && S.world.config.radius;
    const need = (worldRadius !== streamRadiusFor(settings.render)) || (S.foliageApplied !== settings.foliage);
    if (!need) return;
    if (rebuildTimer) clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(() => { rebuildTimer = null; applyWorldRebuild(); }, 350);
  }

  async function applyWorldRebuild() {
    if (!S.world || !S.player || S.optionsInGame) { if (S.optionsInGame) scheduleWorldRebuild(); return; }
    const pos = { x: S.player.position.x, z: S.player.position.z };
    await buildRegion();
    if (!S.world || !S.player) return;
    S.player.position.x = pos.x; S.player.position.z = pos.z;
    S.player.position.y = S.world.height(pos.x, pos.z) + 0.05;
    S.player.velocity.x = 0; S.player.velocity.y = 0; S.player.velocity.z = 0;
    streamNow();
    S.mapDirty = true;
  }

  function applySettings() {
    normalizeSettings();
    const prevLang = I.getLang();
    I.setLang(settings.lang);
    cfg.radius = streamRadiusFor(settings.render);
    const fog = fogDensityFor(settings.render);
    if (S.app) {
      try {
        S.app.scene.fog.density = fog;
        if (S.camera && S.camera.camera) {
          S.camera.camera.fov = settings.fov;
          S.camera.camera.farClip = 900 + settings.render * 320;
        }
        const base = Math.min(window.devicePixelRatio || 1, settings.quality === 2 ? 1.5 : 1);
        const ratio = Math.max(0.35, base * settings.resolution / 100);
        S.app.graphicsDevice.maxPixelRatio = ratio;
        if (S.started) S.app.resizeCanvas();
      } catch (e) { /* app still warming up */ }
    }
    applyRenderQuality();
    if (VFX && VFX.setQuality) VFX.setQuality(settings.vfx);
    applyAudioSettings();
    saveSettings();
    S.hudRev++;
    S.labelsDirty = true;
    if (I.getLang() !== prevLang) refreshLanguageUI();
    if (!S.optionsInGame) scheduleWorldRebuild();
  }

  function refreshLanguageUI() {
    I.apply();
    if (S.screen === 'wardrobe') buildWardrobe();
    else if (S.screen === 'achievements') buildAchievements();
    else if (S.screen === 'options') buildOptions();
    else if (S.screen === 'title') { const tl = $('titleLang'); if (tl) tl.textContent = I.LANGS[settings.lang]; }
    if (S.panel === 'tree') buildTree();
    if (S.panel === 'weave') buildWeave();
    if (S.panel === 'map') buildWorldMap();
    if (S.progress) {
      S.labels.place = ''; S.labels.where = ''; S.labels.hint = '';
      S.lastPlace = '';
      if (S.started) { rebuildHotbar(); renderBadge(); refreshHud(true); }
    }
  }

  // ------------------------------------------------------------------ achievements ui
  function buildAchievements() {
    const list = $('achList');
    if (!list) return;
    const done = ACHIEVEMENTS.filter((a) => S.achievements[a.id]).length;
    const meta = $('achMeta');
    if (meta) meta.textContent = t('achievements.progress', { done, total: ACHIEVEMENTS.length });
    list.innerHTML = '';
    for (const a of ACHIEVEMENTS) {
      const got = !!S.achievements[a.id];
      const card = document.createElement('div');
      card.className = 'achCard' + (got ? ' got' : '');
      card.dataset.ach = a.id;
      let when = t('achievements.locked');
      if (got) {
        try {
          when = new Date(S.achievements[a.id]).toLocaleDateString(settings.lang === 'pt' ? 'pt-PT' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        } catch (e) { when = ''; }
      }
      card.innerHTML = '<span class="achIcon">' + (got ? a.icon : '·') + '</span><div><b>' +
        esc(I.L('ach.' + a.id + '.name', a.id)) + '</b><p>' + esc(I.L('ach.' + a.id + '.desc', '')) +
        '</p><span class="achWhen">' + esc(when) + '</span></div>';
      list.appendChild(card);
    }
  }

  function unlockAch(id) {
    if (!id || S.achievements[id]) return false;
    S.achievements[id] = Date.now();
    try { localStorage.setItem(ACH_KEY, JSON.stringify(S.achievements)); } catch (e) { /* ignore */ }
    if (S.started) toast(t('toast.achievement', { name: I.L('ach.' + id + '.name', id) }), 2800);
    SFX.play('achievement', { vol: 0.7 });
    if (S.screen === 'achievements') buildAchievements();
    return true;
  }

  function checkAchievements() {
    const st = S.progress;
    if (!st) return;
    const allocated = st.allocated || {};
    const owned = Object.keys(allocated).filter((k) => allocated[k]).length;
    if (owned >= 1) unlockAch('path_walker');
    if (owned >= 15) unlockAch('master');
    if (st.cls && st.cls !== 'wanderer') unlockAch('called');
    if ((S.earned || 0) >= 30) unlockAch('power');
    if ((S.stats.kills || 0) >= 10) unlockAch('slayer');
    if ((S.stats.eliteKills || 0) >= 1) unlockAch('elite');
    if ((S.stats.biomes || []).length >= 4) unlockAch('traveler');
    if (S.discovered && S.discovered.size >= 5) unlockAch('explorer');
    if ((S.stats.walked || 0) >= 1000) unlockAch('walker');
  }

  // ------------------------------------------------------------------ screens
  function showScreen(name) {
    S.screen = name;
    const menu = $('menu');
    const open = name !== '__game';
    if (menu) {
      menu.classList.toggle('on', open);
      menu.classList.toggle('pause', name === 'pause');
      menu.classList.toggle('inGameOptions', name === 'options' && S.optionsInGame);
    }
    const hud = $('hud');
    if (hud) hud.classList.toggle('on', name === '__game');
    document.querySelectorAll('#menu .screen').forEach((el) => el.classList.toggle('active', el.id === 'screen-' + name));
    if (name === 'wardrobe') {
      buildWardrobe();
      ensurePreview();
      if (prev.app) {
        prev.app.autoRender = true;
        requestAnimationFrame(() => { try { if (prev.app) prev.app.resizeCanvas(); } catch (e) { /* ignore */ } });
      }
      refreshPreview();
    } else {
      // leaving the wardrobe: the preview application must not keep ticking
      teardownPreview();
      if (name === 'achievements') buildAchievements();
      else if (name === 'options') buildOptions();
      else if (name === 'pause') {
        const pp = $('pausePlace');
        if (pp) pp.textContent = (S.world && S.player) ? S.world.regionAt(S.player.position.x, S.player.position.z).name : '';
      }
      else if (name === 'title') {
        const tl = $('titleLang'); if (tl) tl.textContent = I.LANGS[settings.lang];
      }
    }
    if (S.app) {
      // the world keeps rendering behind the pause overlay and in-game options
      const behind = S.started && (name === '__game' || name === 'pause' || (name === 'options' && S.optionsInGame));
      S.app.autoRender = behind;
      if (S.app.autoRender) { try { S.app.resizeCanvas(); } catch (e) { /* ignore */ } }
    }
    if (name === '__game' && S.started) SFX.startAmbience();
  }

  // ------------------------------------------------------------------ pause menu
  // Escape opens the pause overlay. The world keeps running underneath (time
  // passes, shades can still strike) but movement, look and casting ignore input.
  function openPause() {
    if (!S.ready || S.screen !== '__game') return;
    S.keys.clear();
    document.exitPointerLock && document.exitPointerLock();
    S.locked = false;
    showScreen('pause');
    SFX.play('ui_page', { vol: 0.5 });
  }

  function resumeFromPause() {
    if (S.screen !== 'pause' || !S.ready) return;
    S.keys.clear();
    S.labelT = 0;
    showScreen('__game');
    SFX.play('ui_confirm', { vol: 0.5 });
  }

  function quitToTitle() {
    if (S.screen === 'pause' || S.screen === 'options' || S.screen === '__game') {
      clearMount(true);
      S.optionsInGame = false;
      S.optionsReturn = 'title';
      S.optionsPage = 'main';
      S.wardrobeReturn = 'title';
      exitToTitle();
    }
  }

  function openOptionsInGame(from) {
    if (!S.ready || S.screen === 'options') return;
    const fromPause = from === 'pause' || S.screen === 'pause';
    S.optionsInGame = true;
    S.optionsReturn = fromPause ? 'pause' : '__game';
    S.optionsPage = 'main';
    S.keys.clear();
    document.exitPointerLock && document.exitPointerLock();
    S.locked = false;
    showScreen('options');
    SFX.play('ui_page', { vol: 0.5 });
  }

  function backOptions() {
    if (S.optionsPage !== 'main') {
      $('menu').scrollTop = 0; openOptionPage('main'); return;
    }
    SFX.play('ui_cancel', { vol: 0.4 }); closeOptions();
  }

  function closeOptions() {
    listeningFor = null;
    const from = S.optionsReturn || (S.optionsInGame ? '__game' : 'title');
    S.optionsPage = 'main';
    if (S.optionsInGame) {
      if (from === 'pause' && S.ready) {
        // back to the pause overlay; the world never stopped
        S.optionsInGame = false;
        S.optionsReturn = 'title';
        S.labelT = 0;
        showScreen('pause');
        scheduleWorldRebuild();
        return;
      }
      S.optionsInGame = false;
      S.optionsReturn = 'title';
      S.labelT = 0;
      showScreen('__game');
      if (S.world && ((S.world.config && S.world.config.radius !== streamRadiusFor(settings.render)) || S.foliageApplied !== settings.foliage)) scheduleWorldRebuild();
      return;
    }
    S.optionsReturn = 'title';
    showScreen('title');
  }

  function leaveWardrobe() {
    stopRaceRoll();
    const back = S.wardrobeReturn;
    S.wardrobeReturn = 'title';
    if (S.hasSave && S.progress && S.progress.race && VaelwynProgression.raceById[S.progress.race]) {
      S.look.race = S.progress.race;
    }
    if (back === 'options') {
      if (S.screen === 'wardrobe') showScreen('options');
      return;
    }
    showScreen('title');
  }

  async function enterGame() {
    if (S.entering || S.raceRolling) return;
    const P = VaelwynProgression;
    const nameInput = $('charName');
    if (nameInput && S.screen === 'wardrobe') S.charName = nameInput.value.trim().slice(0, 26);
    S.look = prepareLook(S.look);
    if (S.hasSave && S.progress && S.progress.race) S.look.race = S.progress.race;
    else {
      S.progress = null;
      S.waypoints = [];
      S.exp = Exploration.newState();
      if (!P.raceById[S.look.race]) S.look.race = randomRace(null);
    }
    S.entering = true;
    const btn = $('wardrobeDone'); if (btn) btn.disabled = true;
    const note = $('wardrobeNote'); if (note) note.textContent = t('wardrobe.loading');
    try {
      ensureCharacter({ race: S.look.race, name: S.charName || '' });
      if (S.progress && S.progress.race) S.hasSave = true;
      S.ready = false; S.panel = null; S.optionsInGame = false; S.testFlight = false;
      S.optionsReturn = 'title'; S.optionsPage = 'main'; S.wardrobeReturn = 'title';
      S.started = true;
      showScreen('__game');
      await startGame(S.app);
      S.entering = false;
      if (btn) { btn.disabled = false; }
      if (note) note.textContent = '';
    } catch (e) {
      console.error(e);
      S.entering = false; S.started = false;
      if (btn) btn.disabled = false;
      S.screen = 'title';
      openWardrobe();
      const n2 = $('wardrobeNote'); if (n2) n2.textContent = t('load.failed', { msg: (e && e.message) || e });
    }
  }

  // ------------------------------------------------------------------ boot
  let templates = {}, cobbleTexture = null;

  const worldMaterialCache = new Map(), worldModelLoads = new Map();
  function loadWorldModel(n) {
    if (worldModelLoads.has(n)) return worldModelLoads.get(n);
    const loading = (async () => {
      try {
        const asset = await new Promise((ok, bad) =>
          S.app.assets.loadFromUrl('assets/' + n + '.glb', 'container', (e, a) => (e ? bad(e) : ok(a)))
        );
        const model = asset.resource.instantiateRenderEntity();
        model.name = n;
        for (const r of model.findComponents('render')) {
          for (const mi of r.meshInstances) {
            const m = mi.material;
            if (!m || !/^MI_/.test(m.name || '')) continue;
            if (worldMaterialCache.has(m.name)) mi.material = worldMaterialCache.get(m.name);
            else worldMaterialCache.set(m.name, m);
          }
        }
        S.app.root.addChild(model);
        model.enabled = false;
        templates[n] = model;
      } catch (e) {
        console.warn('missing model', n, e);
      }
    })();
    worldModelLoads.set(n, loading);
    return loading;
  }

  let interiorLoad = null;
  function loadInteriorAssets() {
    if (!interiorLoad) interiorLoad = (async () => {
      const queue = VaelwynRender.INTERIOR_ASSETS.slice();
      const worker = async () => { while (queue.length) await loadWorldModel(queue.shift()); };
      await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
    })();
    return interiorLoad;
  }

  async function loadAssets() {
    const names = VaelwynRender.ASSETS.filter(n => !VaelwynRender.INTERIOR_ASSETS.includes(n));
    const bar = $('progress').firstElementChild;
    let done = 0;
    const note = $('loadnote');
    note.textContent = t('load.carving');
    const queue = names.slice();
    const worker = async () => {
      while (queue.length) {
        const n = queue.shift();
        note.textContent = t('load.loading', { name: n.toLowerCase().replace(/_/g, ' ') });
        await loadWorldModel(n);
        done++;
        bar.style.width = Math.round((done / names.length) * 96) + '%';
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
    try {
      const img = await new Promise((ok, bad) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => {
          if (i.getAttribute('src') === 'assets/cobblestone.webp') i.src = 'assets/cobblestone.png';
          else bad(new Error('Cobblestone texture missing'));
        };
        i.src = 'assets/cobblestone.webp';
      });
      cobbleTexture = VaelwynTextures.roadStone(pc, S.app.graphicsDevice, img, 512);
    } catch (e) {
      cobbleTexture = VaelwynTextures.grass(pc, S.app.graphicsDevice, 256);
    }
    note.textContent = t('load.settling');
    bar.style.width = '99%';
  }

  function initMenu() {
    I.apply();
    applyAudioSettings();
    const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
    on('btnSingle', () => {
      SFX.unlock(); SFX.play('ui_confirm');
      // a saved traveller steps straight onto the road; a new one is made in the wardrobe
      if (S.hasSave && S.progress && S.progress.race) { enterGame(); return; }
      S.wardrobeReturn = 'start';
      openWardrobe();
    });
    on('btnWardrobe', () => { S.wardrobeReturn = 'title'; SFX.unlock(); SFX.play('ui_click'); openWardrobe(); });
    on('btnAchievements', () => { SFX.unlock(); SFX.play('ui_click'); showScreen('achievements'); });
    on('btnOptions', () => { S.wardrobeReturn = 'title'; S.optionsPage = 'main'; S.optionsInGame = false; SFX.unlock(); SFX.play('ui_click'); showScreen('options'); });
    on('wardrobeBack', () => { SFX.play('ui_cancel'); leaveWardrobe(); });
    on('achBack', () => { SFX.play('ui_cancel'); showScreen('title'); });
    on('optionsBack', backOptions);
    on('pauseResume', resumeFromPause);
    on('pauseOptions', () => { SFX.unlock(); openOptionsInGame('pause'); });
    on('pauseQuit', () => { SFX.unlock(); SFX.play('ui_confirm', { vol: 0.5 }); quitToTitle(); });
    on('optionsReset', () => {
      if (S.optionsPage === 'controls') {
        listeningFor = null; setBindings(Keys.defaults()); saveSettings(); buildOptions();
        SFX.play('ui_toggle'); return;
      }
      const lang = settings.lang;
      Object.assign(settings, DEFAULT_SETTINGS, { lang });
      setBindings(Keys.defaults());
      applySettings(); buildOptions();
      SFX.play('ui_toggle');
      toast(t('options.resetDone'), 1800);
    });
    on('wardrobeDone', () => { SFX.unlock(); saveWardrobe(); });
    on('reroll', () => { SFX.unlock(); rollRaceAnimated(); });
    const nameInput = $('charName');
    if (nameInput) nameInput.addEventListener('input', () => { S.charName = nameInput.value.trim().slice(0, 26); });
    const unlock = () => {
      SFX.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    const note = $('loadnote'); if (note) note.textContent = t('load.terrain');
    const foot = $('titleLang'); if (foot) foot.textContent = I.LANGS[settings.lang];
    if (foot) {
      foot.style.cursor = 'pointer';
      foot.title = t('options.language');
      foot.setAttribute('role', 'button');
      foot.setAttribute('tabindex', '0');
      foot.onclick = () => {
        settings.lang = settings.lang === 'en' ? 'pt' : 'en';
        SFX.play('ui_toggle', { vol: 0.6 });
        applySettings();
      };
    }
  }

  async function boot() {
    const canvas = $('canvas');
    const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: false } });
    app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    window.addEventListener('resize', () => {
      app.resizeCanvas();
      if (prev.app && prev.app.autoRender) { try { prev.app.resizeCanvas(); } catch (e) { /* ignore */ } }
    });
    document.addEventListener('visibilitychange', () => {
      S.keys.clear();
      if (document.hidden) SFX.stopAmbience();
      else if (S.started && !S.optionsInGame) SFX.startAmbience();
    });
    app.start();
    app.autoRender = false;
    S.app = app;

    const cam = new pc.Entity('Camera', app);
    cam.addComponent('camera', { clearColor: new pc.Color(0.7, 0.79, 0.85), nearClip: 0.08, farClip: 900 + settings.render * 320, fov: settings.fov });
    app.root.addChild(cam);
    S.camera = cam;
    applySettings();
    if (VFX && VFX.init && SFXV) {
      VFX.init(pc, app, cam, { quality: settings.vfx });
      // spell particle textures and the pooled quad batches, loaded off to the side
      VFX.load();
      SFXV.init({
        pc, vfx: VFX,
        heightAt: (x, z) => (S.world && S.world.height ? S.world.height(x, z) : null),
        playerPos: () => (S.player ? S.player.position : null)
      });
    }

    try {
      const raw = JSON.parse(localStorage.getItem(ACH_KEY) || 'null');
      if (raw && typeof raw === 'object') S.achievements = raw;
    } catch (e) { /* ignore */ }

    // load saved world edits and traveller
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (saved) {
        if (saved.seed) cfg.seed = saved.seed;
        if (saved.overrides) { cfg.overrides = saved.overrides; S.overrides = saved.overrides; }
        if (saved.progress) S.progress = saved.progress;
        if (saved.look && typeof saved.look === 'object') S.look = prepareLook(saved.look);
        if (typeof saved.name === 'string') S.charName = saved.name.slice(0, 26);
        if (saved.progress && saved.progress.race && VaelwynProgression.raceById[saved.progress.race]) S.look.race = saved.progress.race;
        else if (saved.race && VaelwynProgression.raceById[saved.race]) S.look.race = saved.race;
        if (Array.isArray(saved.discovered)) S.discovered = new Set(saved.discovered);
        if (Array.isArray(saved.waypoints)) S.waypoints = saved.waypoints.filter((id) => typeof id === 'string');
        if (saved.exploration) S.exp = Exploration.deserialize(saved.exploration);
        if (Array.isArray(saved.customMarkers)) S.customMarkers = VaelwynMap.sanitizeMarkers(saved.customMarkers, Exploration.HALF);
        if (saved.navTarget) S.navTarget = VaelwynMap.sanitizeTarget(saved.navTarget);
        if (saved.stats && typeof saved.stats === 'object') Object.assign(S.stats, saved.stats);
        const restore = {};
        if (saved.player && typeof saved.player === 'object') {
          const p = saved.player;
          restore.player = {
            worldGeneration: saved.worldGeneration,
            x: Number.isFinite(p.x) ? p.x : null,
            z: Number.isFinite(p.z) ? p.z : null,
            yaw: Number.isFinite(p.yaw) ? p.yaw : null,
            pitch: Number.isFinite(p.pitch) ? p.pitch : null,
            mode: p.mode === 'tps' || p.mode === 'fps' ? p.mode : null
          };
        }
        if (saved.vitals && typeof saved.vitals === 'object') {
          const v = saved.vitals;
          restore.vitals = {
            hp: Number.isFinite(v.hp) ? v.hp : null,
            mana: Number.isFinite(v.mana) ? v.mana : null
          };
        }
        if (saved.spell && typeof saved.spell === 'object') {
          const sp = saved.spell;
          restore.spell = {
            wovenFrom: Array.isArray(sp.wovenFrom) && sp.wovenFrom.length === 2 &&
              sp.wovenFrom.every((id) => typeof id === 'string') ? sp.wovenFrom : null,
            active: Number.isInteger(sp.active) ? sp.active : null
          };
        }
        if (saved.ui && typeof saved.ui === 'object') restore.ui = saved.ui;
        S.restore = restore.player || restore.vitals || restore.spell ? restore : null;
        S.hasSave = !!(saved.progress && (saved.progress.race || saved.progress.points || Object.keys(saved.progress.allocated || {}).length));
        S.earned = Number(saved.earned) || 0;
      }
    } catch (e) { /* ignore corrupt saves */ }

    // sanitise the look (old saves only carried `outfit`; the sanitiser migrates)
    S.look = prepareLook(S.look);
    if (TINTS[S.look.tint] && TINTS[S.look.tint][0] !== S.look.hairTint) S.look.hairTint = TINTS[S.look.tint][0];
    if (!S.stats.biomes) S.stats.biomes = [];
    S.charName = (S.progress && S.progress.name) || S.charName || '';
    if (S.hasSave && S.progress) {
      if (S.progress.cls === undefined) S.progress.cls = null;
      S.progress.allocated = S.progress.allocated || {};
      if (S.progress.points === undefined) S.progress.points = 0;
      S.earned = Math.max(S.earned, estimateEarned(S.progress));
      S.charName = S.progress.name || S.charName;
      recomputeMods();
    }
    S.look.race = (S.hasSave && S.progress && S.progress.race && VaelwynProgression.raceById[S.progress.race])
      ? S.progress.race
      : (VaelwynProgression.raceById[S.look.race] ? S.look.race : randomRace(null));
    S.pendingRace = S.look.race;
    cfg.radius = streamRadiusFor(settings.render);

    await loadAssets();
    loadAnimBank();
    $('loadnote').textContent = t('load.ready');
    $('progress').firstElementChild.style.width = '100%';
    const single = $('btnSingle');
    if (single) single.disabled = false;
    for (const id of ['btnWardrobe', 'btnAchievements', 'btnOptions']) { const b = $(id); if (b) b.disabled = false; }
    const foot = $('titleLang'); if (foot) foot.textContent = I.LANGS[settings.lang];

    // public hooks; world hooks are added once the game starts
    window.vaelwyn = {
      state: S, settings: () => settings, inputCode, look: () => S.look, audio: SFX, i18n: I,
      anim: () => ({ ready: !!ANIM.bank, failed: ANIM.failed }),
      mount: (type) => toggleMount(type),
      previewView: (yaw, spin) => { prev.yaw = yaw; prev.autoSpin = spin !== false; },
      previewModel: () => { const l = S.look; return prev.chars[l.gender === 'female' ? 'female' : 'male'] || null; },
      showScreen, openWardrobe, saveWardrobe, buildWardrobe, refreshPreview, buildOptions, buildAchievements, takeCalling, unlockAch, applySettings, enterGame,
      openPause, resumeFromPause, quitToTitle, closeOptions, openOptionsInGame, openOptionPage,
      rollRace: (silent) => {
        if (silent) {
          S.look.race = randomRace(S.look.race); S.pendingRace = S.look.race;
          renderRaceCard(); updateWardrobeSummary(); applyRaceToPreview(S.look.race);
          return S.look.race;
        }
        rollRaceAnimated();
        return null;
      }
    };
    window.vaelwynBooted = true;

    app.on('update', (dt) => {
      // options opened straight from the road (O) freezes time like before;
      // the pause menu and options reached from it keep the world ticking
      if (!S.ready || (S.optionsInGame && S.optionsReturn !== 'pause')) return;
      // the local Test Bench can slow the simulation down to inspect casts
      const slow = S.testSlow && S.screen === '__game' ? S.testSlow : 1;
      tick(Math.min(dt * slow, 0.05), dt);
    });
    window.vaelwynReady = false;
  }

  // ------------------------------------------------------------------ tick
  const LOW_FPS = 24;
  function tick(dt, rawDt) {
    const world = S.world;
    if (!world) return;
    // autosave the road state (position, facing, vitals, spell) while playing
    S._saveT = (S._saveT || 0) + dt;
    if (S._saveT > 15) { S._saveT = 0; if (persist()) markSaved(); }
    S.playT += dt;

    // frame-rate estimate. On machines that stay under the threshold the low
    // preset is applied once (it can be raised again in Options).
    S._fpsAcc += (rawDt || dt); S._fpsN++;
    if (S._fpsAcc >= 0.5) {
      S.fps = S._fpsN / S._fpsAcc; S._fpsAcc = 0; S._fpsN = 0;
      if (document.visibilityState !== 'hidden' && S.started && !S.entering && S.screen === '__game' && !S.optionsInGame) {
        if (S.fps < LOW_FPS) S._slowAcc++; else S._slowAcc = Math.max(0, S._slowAcc - 1);
        if (S._slowAcc >= 4 && !S.autoLow && settings.quality > 0 && S.playT > 3) {
          S.autoLow = true;
          applyQualityPreset(0);
          applySettings();
          if (S.screen === 'options') buildOptions();
          toast(t('toast.autoQuality'), 4600);
        }
      }
    }

    // stream the open world around the player before moving, so the ground,
    // colliders and shades under the next step are already there
    if (S.render && S.player) {
      const changed = S.render.update(dt, S.player.position);
      if (changed) syncStream();
    }

    // hit-stop: a brief freeze on landed blows. It slows simulation only,
    // never the real-time camera shake or the swing/attack timers.
    const rdt = Math.min(rawDt || dt, 0.05);
    let simDt = dt;
    if (S.hitStop > 0) {
      S.hitStop = Math.max(0, S.hitStop - rdt);
      simDt = dt * 0.06;
    }

    // cooldowns
    S.caster.cooldown = Math.max(0, S.caster.cooldown - dt);
    S.caster.lastCast += dt;
    S.castT = Math.max(0, S.castT - dt);
    updateSwing(dt);

    // regeneration
    const mods = S.mods || recomputeMods();
    const combat = S.enemies.some((e) => {
      const p = e.root.getPosition();
      return !e.dead && tdist(p.x, p.z, S.player.position.x, S.player.position.z) < 16;
    });
    if (S.guard) S.guard.parry = Math.max(0, S.guard.parry - dt);
    if (!S.flight && !(S.casting && S.casting.channel))
      S.caster.mana = Math.min(mods.maxMana, S.caster.mana + mods.manaRegen * dt * (combat ? 0.7 : 1.35));
    updateHeldCast(dt);
    if (S.step) {
      S.step.t += dt;
      if (!S.step.moved && S.step.t >= 0.18) {
        S.step.moved = true;
        const q = S.step.to, from = S.player.position.clone ? S.player.position.clone() : new pc.Vec3(S.player.position.x, S.player.position.y, S.player.position.z);
        Object.assign(S.player.position, q);
        Object.assign(S.player.velocity, { x: 0, y: 0, z: 0 });
        if (SFXV) SFXV.blinkArrive(S.step.spell, from, new pc.Vec3(q.x, q.y, q.z));
        if (S.render && S.render.update(0, S.player.position)) syncStream();
      }
      if (S.step.t >= 0.36) S.step = null;
    }
    if (!combat) S.caster.health = Math.min(mods.maxHealth, S.caster.health + mods.regen * dt);
    if (S.ward) { S.ward.t -= dt; if (S.ward.t <= 0) S.ward = null; }
    if (S.veil) { S.veil -= dt; if (S.veil <= 0) S.veil = null; }
    if (S.haste) { S.haste.t -= dt; if (S.haste.t <= 0) S.haste = null; }
    if (S.flight) {
      // wind flight draws mana every second and lets go when either runs out
      S.caster.mana = Math.max(0, S.caster.mana - (S.flight.upkeep || FLIGHT_UPKEEP) * dt);
      if (S.caster.mana <= 0) endFlight(true);
    }

    if (S.editing) {
      updateEdit(dt);
    } else if (!S.panel && S.screen === '__game' && !S.optionsInGame) {
      const before = { x: S.player.position.x, y: S.player.position.y, z: S.player.position.z };
      updateMovement(simDt);
      checkWallWard(before);
    }
    S.wallWardT = Math.max(0, (S.wallWardT || 0) - dt);
    updateMount(dt);

    // the traveller's real body is live in both views: first person switches on
    // only the arm twins (forearms, hands, sleeves) and the held weapon, see
    // applyOwnerVisibility
    syncFpsMask();
    if (S.model && S.player) {
      if (S.body) {
        const ride = S.mount && Mounts.get(S.mount.type);
        S.body.setPosition(S.player.position.x, S.player.position.y + (ride ? ride.riderY : 0), S.player.position.z);
        // Third-person locomotion follows travel with or without pointer lock.
        // Aiming, mounted poses and first person remain camera-led.
        S.bodyYaw = VaelwynPlayerFacing.step(S.bodyYaw, {
          yaw: S.yaw, vx: S.player.velocity.x, vz: S.player.velocity.z,
          followMovement: S.mode === 'tps' && !S.mount &&
            !S.casting && !S.guard && !S.swing && S.attackT <= 0 && S.castT <= 0
        }, dt);
        S.body.setEulerAngles(0, S.bodyYaw + 180, 0);
      }
      updateBodyPose(dt);
    }
    updateItemUse(dt);
    updateCamera(dt, rdt);
    updateViewModel(dt);
    if (S.pendingSpell) {
      S.pendingSpell.wait -= dt;
      if (S.pendingSpell.wait <= 0) {
        const spell = S.pendingSpell.spell;
        S.pendingSpell = null;
        if (S.screen === '__game') releaseSpell(spell);
      }
    }
    updateCastOrbs(dt);
    updateEnemies(simDt, combat);
    updateEnemyShots(simDt);
    updateLife(dt);
    updateEffects(dt);
    updateDecals(dt);
    if (SFXV) SFXV.update(dt);
    if (VFX) VFX.update(dt);

    // HUD work is throttled: bars at 10 Hz (or at once when marked dirty),
    // labels at 5 Hz, the minimap a few times a second.
    S.labelT -= dt;
    if (S.labelT <= 0) { S.labelT = 0.2; updateHudLabels(); }
    S.hudT -= dt;
    if (S.hudT <= 0 || S.hudDirty) { S.hudT = 0.1; S.hudDirty = false; refreshHud(); }
    S.mapT -= dt;
    if (S.mapT <= 0 || S.mapDirty) {
      S.mapT = settings.quality === 0 ? 0.3 : 0.18;
      S.mapDirty = false;
      drawMinimap();
    }
    // while the continent map is open its places stream in slice by slice
    if (S.panel === 'map' && mapAtlas && mapAtlas.siteScan) {
      const done = scanSites(12);
      drawWorldMap();
      if (done) buildMapSide(mapAtlas, S.exp || (S.exp = Exploration.newState()));
    }
    S.perfT -= dt;
    if (S.perfT <= 0) { S.perfT = 0.5; updatePerf(); }
    S.achT -= dt;
    if (S.achT <= 0) { S.achT = 1.0; checkAchievements(); }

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
    const shifting = k.has('ShiftLeft');
    // locomotion mode for the animation state machine: Shift + a movement key
    // is sprint; everything else is the default walk cycle
    S.locoSprint = shifting && (wishX !== 0 || wishZ !== 0);

    const p = S.player;
    const ride = S.mount && Mounts.get(S.mount.type);
    const flying = !!S.flight || S.testFlight;
    const wasGrounded = p.grounded;
    const bx = p.position.x, bz = p.position.z;
    const buffered = (S.jumpBuffer || 0) > 0;
    if (buffered) S.jumpBuffer = Math.max(0, S.jumpBuffer - dt);
    const jumpRequested = k.has('Space') || buffered;
    const jumping = jumpRequested && (!ride || ride.jump);
    const diving = k.has('ControlLeft');
    p.speed = Mounts.speed(S.mods.moveSpeed, S.mount && S.mount.type, false);
    p.sprintSpeed = Mounts.speed(8.2, S.mount && S.mount.type, true);
    p.radius = ride ? ride.radius : 0.38;
    p.eye = (S.eyeH || p.eye) + (ride ? ride.eye : 0);
    p.jumpSpeed = S.mods.jump;
    const haste = S.haste ? S.haste.mul : 1;
    if (S.step || (S.casting && !S.casting.channel && !p.grounded)) {
      p.velocity.x = p.velocity.y = p.velocity.z = 0;
      return;
    }
    p.update(dt, {
      wish: { x: wishX, z: wishZ },
      sprint: shifting,
      jump: jumping,
      fly: flying,
      ascend: flying && jumping,
      descend: flying && diving,
      climbSpeed: S.testFlight ? 45 : FLIGHT_CLIMB,
      speedMult: haste * (S.testFlight ? 20 : flying ? 1.15 : 1)
    });
    if (flying) {
      // Space is held to climb, so it is not consumed like a jump here
      S.jumpBuffer = 0;
      if (SFXV) SFXV.flightWind(p.position.x, p.position.y, p.position.z, p.velocity.y, dt);
    } else if (jumpRequested && !jumping) {
      S.jumpBuffer = 0;
    } else if (jumping) {
      // the physics controller only leaves the ground when it was grounded
      if (wasGrounded) {
        S.jumpBuffer = 0;
        SFX.play('jump', { vol: 0.6, rate: 0.95 + Math.random() * 0.1 });
      }
      k.delete('Space');
    }

    if (S.mount && p.swimming) clearMount(true);
    if (p.swimming && !S.wasSwimming) toast(t('toast.swim'), 2200);
    S.wasSwimming = p.swimming;
    const moved = Math.hypot(deltaX(bx, p.position.x), deltaZ(bz, p.position.z));
    if (moved > 0 && moved < 1.5) S.stats.walked = (S.stats.walked || 0) + moved;

    // landing
    if (!wasGrounded && p.grounded) {
      const wet = p.wading || p.surface === 'water' || p.surface === 'mud';
      SFX.play(wet ? 'land_dirt' : 'land_grass', { vol: 0.62, rate: 0.92 + Math.random() * 0.16 });
    }
    // footsteps follow the stride phase
    const step = Math.floor(p.stepPhase / Math.PI);
    if (step !== S.stepIdx) {
      S.stepIdx = step;
      if (p.grounded && Math.hypot(p.velocity.x, p.velocity.z) > 0.6) SFX.footstep(p.surface, p.wading);
    }
  }

  // Is a point inside a solid world collider? `pad` widens the footprint and
  // `up`/`down` widen the vertical span. The camera keeps a 0.24 m margin so
  // the near plane never slices a face; aim rays and projectiles pass much
  // tighter pads so they land on the surface the crosshair is on.
  function pointBlocked(x, y, z, pad, up, down) {
    const cols = (S.player && S.player.colliders) || [];
    const ph = pad === undefined ? 0.24 : pad;
    const pu = up === undefined ? 0.2 : up;
    const pd = down === undefined ? 0.25 : down;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      // building walls keep the roof volume solid for the chase camera
      const top = c.camTop === undefined ? c.top : c.camTop;
      if (y > top + pu || y < c.base - pd) continue;
      const dx = x - c.x, dz = z - c.z;
      if (c.type === 'cylinder') {
        const rr = c.radius + ph;
        if (dx * dx + dz * dz < rr * rr) return true;
      } else {
        if (dx * dx + dz * dz > 196) continue;
        const cs = Math.cos(-c.yaw), sn = Math.sin(-c.yaw);
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (Math.abs(lx) < c.halfW + ph && Math.abs(lz) < c.halfD + ph) return true;
      }
    }
    return false;
  }
  // is a point inside a solid world collider (with a little pad for the near plane)?
  function camBlocked(x, y, z) {
    return pointBlocked(x, y, z, 0.24, 0.2, 0.25);
  }

  // Where a ray from `o` along `dir` runs into terrain or a solid collider
  // (tight pads: the result lies on the face the crosshair is on). Returns
  // the far end of the ray when nothing stands in the way before `maxD`.
  function traceRay(o, dir, maxD) {
    const w = S.world;
    const step = 0.22;
    for (let d = 0.3; d < maxD; d += step) {
      const x = o.x + dir.x * d, y = o.y + dir.y * d, z = o.z + dir.z * d;
      const gh = w.height(x, z);
      if (y <= gh + 0.02) return new pc.Vec3(x, gh + 0.02, z);
      if (pointBlocked(x, y, z, 0.06, 0.03, 0.03)) {
        const b = Math.max(0.15, d - step);
        return new pc.Vec3(o.x + dir.x * b, o.y + dir.y * b, o.z + dir.z * b);
      }
    }
    return new pc.Vec3(o.x + dir.x * maxD, o.y + dir.y * maxD, o.z + dir.z * maxD);
  }

  function updateCamera(dt, realDt) {
    const cam = S.camera;
    const P = S.player;
    const eye = P.eyePosition();
    const yawR = S.yaw * Math.PI / 180, pitchR = S.pitch * Math.PI / 180;
    const cp = Math.cos(pitchR);
    const fwd = new pc.Vec3(-Math.sin(yawR) * cp, Math.sin(pitchR), -Math.cos(yawR) * cp);
    // horizontal right-hand vector of the look direction (the shoulder the
    // chase camera rides over)
    const right = new pc.Vec3(Math.cos(yawR), 0, -Math.sin(yawR));
    const w = S.world;
    const groundAt = (x, z) => (w && typeof w.height === 'function' ? w.height(x, z) : 0);

    // head bob while walking; a slower swell while swimming
    const speed = Math.hypot(P.velocity.x, P.velocity.z);
    const bob = settings.headBob === false ? 0 : Math.sin(P.stepPhase) * Math.min(0.055, speed * 0.008);
    const swimBob = P.swimming ? Math.sin((S.playT || 0) * 3.1) * 0.04 : 0;

    // ---- first person: the lens sits at the traveller's real eye height, kept
    // above the terrain even when the camera is jostled while casting
    const eyeBase = Math.max(eye.y, groundAt(eye.x, eye.z) + 0.34) + bob + swimBob;
    const fpsPos = new pc.Vec3(eye.x, eyeBase, eye.z);

    // ---- third person: over-the-shoulder. The pivot rides beside the right
    // shoulder so the traveller stands left of centre, and the camera looks
    // straight down the aim axis (pitch, yaw) so the centred crosshair is true.
    const shoulder = S.camShoulder === undefined ? 0.58 : S.camShoulder;
    const pivot = new pc.Vec3(eye.x + right.x * shoulder, eye.y + 0.14, eye.z + right.z * shoulder);
    const want = Math.max(1.5, Math.min(7.5, S.camDist || 4.2));
    const wantPos = pivot.clone().sub(fwd.clone().mulScalar(want));
    // never aim the boom below the ground behind the traveller
    const wantMin = groundAt(wantPos.x, wantPos.z) + 1.15;
    if (wantPos.y < wantMin) wantPos.y = wantMin;

    // sweep out from the pivot (an unobstructed point beside the head) toward
    // the desired camera and stop short of terrain, buildings, trees, rocks
    // and props; ease back out once the way is clear
    const STEPS = 28;
    const dx = wantPos.x - pivot.x, dy = wantPos.y - pivot.y, dz = wantPos.z - pivot.z;
    const wantDist = Math.max(0.3, Math.hypot(dx, dy, dz));
    const standOff = 0.42 / wantDist;   // keep nearly half a metre of air off any surface
    let allow = 1;
    for (let i = 1; i <= STEPS; i++) {
      const f = i / STEPS;
      const sx = pivot.x + dx * f, sy = pivot.y + dy * f, sz = pivot.z + dz * f;
      if (sy < groundAt(sx, sz) + 0.32 || camBlocked(sx, sy, sz)) {
        allow = Math.max(0.015, f - standOff);
        break;
      }
    }
    if (S.camBlock === undefined) S.camBlock = allow;
    // snap in ahead of an obstruction, ease back out once it is clear
    S.camBlock = allow < S.camBlock ? allow : Math.min(allow, S.camBlock + dt * 1.6);
    const cf = Math.min(allow, S.camBlock);
    // Follow the same ground-adjusted segment that was swept. Reconstructing
    // it from the look direction can drop the lens back toward the terrain.
    const len = wantDist * cf;
    const tpsPos = pivot.clone().lerp(pivot, wantPos, cf);
    const tpsMin = groundAt(tpsPos.x, tpsPos.z) + 0.3;
    if (tpsPos.y < tpsMin) tpsPos.y = tpsMin;

    const finalPos = S.mode === 'fps' ? fpsPos : tpsPos;
    // smooth view switch: ease the lens from wherever it was to the new view
    if (S.camPrevMode !== S.mode) {
      const c0 = cam.getPosition();
      S.camBlendFrom = new pc.Vec3(c0.x, c0.y, c0.z);
      S.camBlendDur = 0.22;
      S.camBlendT = 0;
      S.camPrevMode = S.mode;
    }
    let pos = finalPos;
    if (S.camBlendT < 1 && S.camBlendFrom) {
      S.camBlendT = Math.min(1, S.camBlendT + dt / (S.camBlendDur || 0.22));
      const k = S.camBlendT * S.camBlendT * (3 - 2 * S.camBlendT);
      const bl = S.camBlendFrom.clone().lerp(S.camBlendFrom, finalPos, k);
      // mid-blend positions that would dip under the ground or into solid
      // geometry are skipped: the lens finishes the switch on the clear point
      const blMin = groundAt(bl.x, bl.z) + (S.mode === 'fps' ? 0.3 : 0.28);
      const blOk = bl.y >= blMin && !camBlocked(bl.x, bl.y, bl.z);
      pos = blOk ? bl : finalPos;
      if (S.camBlendT >= 1) S.camBlendFrom = null;
    }
    cam.setPosition(pos.x, pos.y, pos.z);
    // both views look down the same aim axis, so the centred crosshair means
    // the same thing in first and third person
    cam.setEulerAngles(S.pitch, S.yaw, 0);

    if (S.body) {
      // first person shows only the real arm twins and weapon; third person
      // fades the traveller out only when a chase camera is squeezed up against it
      const tooClose = S.mode !== 'fps' && len < 0.95;
      const vis = !tooClose;
      if (S.body.enabled !== vis) S.body.enabled = vis;
    }
    // diagnostics for probes: true when the lens ended up underground or in a
    // solid (should never stay true after an update)
    S.camBlockedNow = pos.y < groundAt(pos.x, pos.z) + 0.26 || camBlocked(pos.x, pos.y, pos.z);

    // trauma shake: squared so taps barely move and heavy blows punch; decay
    // runs on real time so it keeps settling during hit-stop. Summed sines at
    // unrelated rates read as a rattle, not per-frame static.
    if (S.shake > 0.0005) {
      const rdt = realDt === undefined ? dt : realDt;
      S.shake = VaelwynCombat.decayTrauma(S.shake, rdt);
      S.shakeT = (S.shakeT || 0) + rdt;
      const off = VaelwynCombat.shakeOffset(S.shake, S.shakeT, settings.shake === undefined ? 100 : settings.shake);
      const cp2 = cam.getPosition();
      const sx = cp2.x + off.x, sy = cp2.y + off.y, sz = cp2.z + off.z;
      // a blast must never kick the lens under the ground or through a wall:
      // drop the positional kick when it would, keep the rotational punch
      if (sy > groundAt(sx, sz) + 0.2 && !camBlocked(sx, sy, sz)) cam.setPosition(sx, sy, sz);
      const e = cam.getLocalEulerAngles();
      cam.setEulerAngles(e.x + off.pitch, e.y + off.yaw, off.roll);
    } else if (S.shake !== 0) {
      S.shake = 0;
    }
    syncCrosshair();
  }

  // The crosshair is centred in both views and shows whenever the pointer is
  // captured in play (first person or over-the-shoulder aim).
  function syncCrosshair() {
    const ch = $('crosshair');
    if (!ch) return;
    const on = !!S.locked && S.screen === '__game' && !S.panel && !S.optionsInGame && !S.editing;
    if (ch.classList.contains('on') !== on) ch.classList.toggle('on', on);
  }

  function moveEnemy(en, tx, tz, speed, dt, frozen) {
    if (frozen) return 0;
    const w = S.world;
    const p = en.root.getPosition();
    const dx = deltaX(p.x, tx), dz = deltaZ(p.z, tz);
    const len = Math.hypot(dx, dz);
    if (len < 0.04) return 0;
    const step = Math.min(speed * dt, len);
    const ux = dx / len, uz = dz / len;
    let nx = wrapX(p.x + ux * step), nz = wrapZ(p.z + uz * step);
    // never stray far from home (the pack or lair they streamed in with)
    if (Math.hypot(deltaX(nx, en.home.x), deltaZ(nz, en.home.z)) > 34) return 0;
    const dry = (x, z) => w.surface(x, z) !== 'water';
    if (!dry(nx, nz)) {
      if (dry(nx, p.z)) nz = p.z;
      else if (dry(p.x, nz)) nx = p.x;
      else return 0;
    }
    // walkers keep clear of walls, furniture and houses
    if (!en.T.hop) {
      const gy = p.y;
      if (npcBlocked(nx, nz, gy, 0.36)) {
        if (!npcBlocked(nx, p.z, gy, 0.36)) nz = p.z;
        else if (!npcBlocked(p.x, nz, gy, 0.36)) nx = p.x;
        else return 0;
      }
    }
    const moved = Math.hypot(deltaX(p.x, nx), deltaZ(p.z, nz));
    en.x = nx; en.z = nz;
    en.y = w.height(nx, nz);
    return moved;
  }

  let packFrame = 0;
  function updatePackAnchor(pack, dt) {
    const w = S.world;
    if (pack._frame === packFrame) return;
    pack._frame = packFrame;
    pack.timer -= dt;
    if (pack.alertT > 0) pack.alertT = Math.max(0, pack.alertT - dt);
    const d = Math.hypot(deltaX(pack.x, pack.tx), deltaZ(pack.z, pack.tz));
    if (pack.timer <= 0 || d < 0.8) {
      pack.timer = 5 + Math.random() * 7;
      const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 13;
      let tx = wrapX(pack.hx + Math.cos(a) * r), tz = wrapZ(pack.hz + Math.sin(a) * r);
      if (w.surface(tx, tz) === 'water') { tx = pack.hx; tz = pack.hz; }
      pack.tx = tx; pack.tz = tz;
    }
    const dx = deltaX(pack.x, pack.tx), dz = deltaZ(pack.z, pack.tz);
    const len = Math.hypot(dx, dz);
    if (len > 0.2) {
      const step = Math.min(0.95 * dt, len);
      const nx = wrapX(pack.x + dx / len * step), nz = wrapZ(pack.z + dz / len * step);
      if (w.surface(nx, nz) !== 'water') { pack.x = nx; pack.z = nz; }
    }
  }

  // Line of sight from a foe's eyes to the traveller's chest: terrain and any
  // collider (buildings, walls, trunks, props) in between block the view.
  function enemyLOS(x0, z0, x1, z1) {
    const w = S.world;
    const dx = deltaX(x0, x1), dz = deltaZ(z0, z1);
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(dist / 3));
    const y0 = w.height(x0, z0);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = wrapX(x0 + dx * t), z = wrapZ(z0 + dz * t);
      const sightY = 1.5 + t * (1.1 - 1.5);            // eye (1.5 m) down to chest (1.1 m)
      const gy = w.height(x, z);
      if (gy - y0 > sightY + 0.35) return false;                  // a rise stands in the way
      if (npcBlocked(x, z, gy, 0.05)) return false;               // a building, wall, trunk or prop
    }
    return true;
  }

  function updateEnemies(dt, inCombat) {
    const w = S.world;
    const pp = S.player.position;
    packFrame++;
    for (const en of S.enemies.slice()) {
      if (en.dead) continue;
      const T = en.T;
      const p = en.root.getPosition();
      const dist = Math.hypot(deltaX(p.x, pp.x), deltaZ(p.z, pp.z));
      if (dist > 95) {
        if (en.root.enabled) en.root.enabled = false;
        continue;
      }
      if (!en.root.enabled) en.root.enabled = true;

      // status ticks: entangle roots the feet, chill slows the limbs
      let frozen = false, slow = 1;
      for (const key of Object.keys(en.statuses)) {
        const st = en.statuses[key];
        st.t -= dt;
        if (st.dps) en.hp -= st.dps * dt;
        if (key === 'entangle' || key === 'root') frozen = true;
        if (key === 'chill' || key === 'slow') slow = Math.min(slow, 0.55);
        if (st.t <= 0) delete en.statuses[key];
      }
      const pacified = !!en.statuses.pacified;
      if (pacified) { frozen = true; en.pendingHit = null; en.pendingShot = null; }
      if (en.hp <= 0) { killEnemy(en); continue; }

      updateEnemyFlash(en, dt);
      en.aggro = Math.max(0, (en.aggro || 0) - dt);
      en.react = Math.max(0, en.react - dt);
      en.lunge = Math.max(0, en.lunge - dt * 2.4);

      // a blow lands part-way through the swing, so stepping back can evade it
      if (en.pendingHit) {
        en.pendingHit.t -= dt;
        if (en.pendingHit.t <= 0) {
          if (!frozen && tdist(en.x, en.z, pp.x, pp.z) < (T.range || 1.9) + 0.9) {
            damagePlayer(en.pendingHit.dmg, T.heavy ? 0.4 : 0.28);
          }
          en.pendingHit = null;
        }
      }
      if (en.pendingShot) {
        en.pendingShot.t -= dt;
        if (en.pendingShot.t <= 0) {
          if (!frozen) fireEnemyShot(en, T);
          en.pendingShot = null;
        }
      }
      en.attackTimer = Math.max(0, en.attackTimer - dt);

      if (en.pack) updatePackAnchor(en.pack, dt);

      // awareness: a foe notices the traveller only inside its field of view
      // (or very close by) and with clear line of sight; a roused pack shares
      // the alarm, and anyone already provoked keeps tracking on a longer leash
      const neutral = en.disposition === 'neutral';
      const aware = en.aggro > 0 || (en.pack && en.pack.alertT > 0);
      const effRange = S.veil ? Math.min(2.2, en.detect) : neutral ? Math.min(en.detect, en.proximity || 6.5) : en.detect;
      let sees = false;
      if (!frozen) {
        if (aware && !S.veil) sees = dist < en.detect * 1.8;
        else if (dist < effRange) {
          sees = VaelwynEncounters.canDetect({
            x: p.x, z: p.z, yaw: en.yaw,
            range: effRange,
            fov: en.fov || (neutral ? 360 : T.demon ? 200 : (T.keepRange || /^wolf_/.test(en.type)) ? 220 : 125),
            proximity: S.veil ? 2.2 : en.proximity || (neutral ? 6.5 : T.demon ? 5 : 2.2)
          }, pp.x, pp.z, { wrap: w.size, los: enemyLOS });
        }
      }
      if (sees && en.pack && !(en.pack.alertT > 0)) en.pack.alertT = 3.2;
      const alert = !frozen && sees;
      const keep = T.keepAway || (T.ranged ? 6 : 0);
      const meleeR = T.range || 1.9;
      let speed = 0, moved = 0, wantMove = false;
      let faceYaw = en.yaw;

      if (alert) {
        if (keep && dist < keep * 0.85) {
          // ranged casters and circling wolves give ground
          const ax = -deltaX(p.x, pp.x), az = -deltaZ(p.z, pp.z);
          const al = Math.hypot(ax, az) || 1;
          const side = T.keepRange ? (en.packOff ? (en.packOff.x >= 0 ? 0.7 : -0.7) : 0.7) : 0;
          const tx = wrapX(p.x + (ax / al) * 2.4 + (az / al) * side * 2.4);
          const tz = wrapZ(p.z + (az / al) * 2.4 - (ax / al) * side * 2.4);
          speed = (T.keepRange ? 2.5 : 1.8) * en.speed * slow;
          moved = moveEnemy(en, tx, tz, speed, dt, frozen);
          wantMove = true;
        } else if (dist > (T.ranged ? keep + 1.2 : meleeR * 0.8)) {
          speed = (T.hop ? 2.6 : T.speed >= 1.25 ? 3.5 : 2.5) * en.speed * slow;
          moved = moveEnemy(en, pp.x, pp.z, speed, dt, frozen);
          wantMove = true;
        } else if (en.attackTimer <= 0) {
          en.attackTimer = T.cd / (en.aggression || 1);
          triggerEnemyAttack(en, T, dist);
          if (T.ranged) {
            en.pendingShot = { t: T.ranged === 'arrow' ? 0.24 : 0.34 };
          } else if (T.hop) {
            en.lunge = 0.36;
            const yawR = faceYaw * Math.PI / 180;
            const step = Math.min(Math.max(0, dist - 0.5), 1.4);
            if (step > 0.2) {
              const nx = wrapX(p.x + Math.sin(yawR) * step), nz = wrapZ(p.z + Math.cos(yawR) * step);
              if (w.surface(nx, nz) !== 'water') { en.x = nx; en.z = nz; en.y = w.height(nx, nz); }
            }
            en.pendingHit = { t: 0.16, dmg: en.dmg };
          } else {
            en.pendingHit = { t: T.heavy ? 0.44 : 0.27, dmg: en.dmg };
          }
        }
      } else {
        if (en.pack) {
          // hunt as a pack: every wolf drifts with the shared anchor
          const tx = wrapX(en.pack.x + (en.packOff ? en.packOff.x : 0));
          const tz = wrapZ(en.pack.z + (en.packOff ? en.packOff.z : 0));
          if (Math.hypot(deltaX(p.x, tx), deltaZ(p.z, tz)) > 0.7) {
            speed = 1.35 * en.speed * slow;
            moved = moveEnemy(en, tx, tz, speed, dt, frozen);
            wantMove = true;
          }
        } else {
          en.wanderTimer -= dt;
          if (en.wanderTimer <= 0) {
            en.wanderTimer = 3 + Math.random() * 5;
            const a = Math.random() * Math.PI * 2, rr = 3 + Math.random() * 7;
            en.wander.x = wrapX(en.home.x + Math.cos(a) * rr);
            en.wander.z = wrapZ(en.home.z + Math.sin(a) * rr);
          }
          if (Math.hypot(deltaX(p.x, en.wander.x), deltaZ(p.z, en.wander.z)) > 0.6) {
            speed = 1.05 * en.speed * slow;
            moved = moveEnemy(en, en.wander.x, en.wander.z, speed, dt, frozen);
            wantMove = true;
          }
        }
        if (wantMove) {
          const fx = en.pack ? wrapX(en.pack.x + (en.packOff ? en.packOff.x : 0)) : en.wander.x;
          const fz = en.pack ? wrapZ(en.pack.z + (en.packOff ? en.packOff.z : 0)) : en.wander.z;
          faceYaw = Math.atan2(deltaX(p.x, fx), deltaZ(p.z, fz)) * 180 / Math.PI;
        }
      }

      // face smoothly
      let dy = faceYaw - en.yaw;
      while (dy > 180) dy -= 360;
      while (dy < -180) dy += 360;
      en.yaw += dy * Math.min(1, dt * 8);

      const moving = moved > 0.0001;
      let py = en.y;
      if (en.bank === 'static') {
        en.hopPhase += dt * (moving || alert ? 8.5 : 2.6) * (en.speed || 1);
        const hop = Math.abs(Math.sin(en.hopPhase));
        py += hop * (alert ? 0.2 : 0.07) + en.lunge * 0.22;
        const s0 = en.scale0 || 1;
        const l = en.lunge;
        en.root.setLocalScale(s0 * (1 + l * 0.22), s0 * (1 - hop * 0.07 - en.react * 0.2), s0 * (1 + l * 0.22));
      }
      en.root.setPosition(en.x, py, en.z);
      en.root.setEulerAngles(0, en.yaw, 0);

      if (en.bank === 'static') {
        en.state = alert ? 'chase' : 'wander';
        continue;
      }
      if (dist > 48) { en.state = alert ? 'idle' : 'wander'; continue; }

      if (en.bank === 'ual') {
        if (!en.modelRoot || !ANIM.bank) continue;
        const st = animState(en.modelRoot);
        const base = moving ? 'Jog_Fwd_Loop' : 'Idle_Loop';
        animSetBase(st, base, moving ? clamp(speed / 4.0, 0.8, 1.3) : 1);
        st.t += dt * st.rate;
        st.prevT += dt * st.rate;
        animStep(st, dt);
      } else if (en.bank === 'npc' && en.st) {
        const bank = en.st.bank;
        let base, rate = 1;
        if (moving) {
          const sp = speed || 1.5;
          if (sp >= 2.5) {
            base = npcPickClip(bank, ['run', 'gallop', 'trot', 'walk'], 'walk');
            rate = clamp(sp / 3.2, 0.85, 1.35);
          } else if (sp >= 1.5) {
            base = npcPickClip(bank, ['trot', 'walk'], 'walk');
            rate = clamp(sp / 1.9, 0.85, 1.3);
          } else {
            base = npcPickClip(bank, ['walk', 'trot'], 'walk');
            rate = 1.05;
          }
        } else if (alert) {
          base = npcPickClip(bank, ['aggressive', 'idle'], 'idle');
        } else {
          base = npcPickClip(bank, ['idle', 'sit'], 'idle');
        }
        npcSetBase(en.st, base, rate);
        en.st.t += dt * en.st.rate;
        en.st.prevT += dt * en.st.rate;
        npcStep(en.st, dt);
      }
      en.state = alert ? (wantMove ? 'chase' : 'attack') : 'wander';
    }
    if (inCombat) S.combatTimer = 0;
  }

  function flashDamage() {
    if (settings.screenFlash === false) return;
    const d = $('damage');
    if (!d) return;
    d.classList.add('on');
    setTimeout(() => d.classList.remove('on'), 120);
  }

  function die() {
    S.pendingSpell = null;
    S.casting = null;
    S.castT = 0;
    const respawn = S.world.spawn;
    S.player.position.x = respawn.x;
    S.player.position.z = respawn.z;
    S.player.position.y = S.world.height(respawn.x, respawn.z) + 0.1;
    S.player.velocity.x = 0; S.player.velocity.y = 0; S.player.velocity.z = 0;
    S.caster.health = Math.round(S.mods.maxHealth * 0.6);
    S.caster.mana = S.mods.maxMana;
    S.flight = null;
    S.haste = null;
    streamNow();
    S.mapDirty = true;
    SFX.play('defeat', { vol: 0.7 });
    toast(t('toast.wake'), 4200);
    persist();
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
        d.material.opacity = Math.max(0, (d.baseOpacity || 0.55) * (1 - (d.t - d.life * 0.75) / (d.life * 0.25)));
        d.material.update();
      }
      if (d.t >= d.life) {
        d.entity.destroy();
        S.decals.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ hud
  function renderBadge() {
    const el = $('charBadge');
    const P = VaelwynProgression;
    if (!el || !P || !S.progress) return;
    const race = P.raceById[S.progress.race] || P.RACES[0];
    const cls = P.classOf(S.progress);
    const calling = P.classById[S.progress.cls];
    const sig = [S.progress.name, race.id, cls.id, calling ? calling.id : '', settings.lang, S.progress.race].join('|');
    if (el.__sig === sig) return;
    el.__sig = sig;
    const name = S.progress.name || t('wardrobe.namePh');
    const sub = tr.race(race) + ' · ' + tr.cls(cls) +
      (calling && calling.id !== cls.id ? ' · ' + t('panel.tree.calledAs', { name: tr.cls(calling) }) : '');
    el.innerHTML =
      '<span class="badgeRace" style="--tint:' + race.colour + '"><span class="badgeSigil">' + race.sigil + '</span>' +
      '<span class="badgeText"><span class="badgeName">' + esc(name) + '</span>' +
      '<small>' + esc(sub) + '</small></span></span>';
  }

  // The spell bindings have their own pages, independent of the item bar.
  function renderSpellBindsHud() {
    const el = $('spellBindsHud');
    if (!el) return;
    const keys = VaelwynGrimoire.keys;
    const ids = (S.binds || []).slice(S.bindPage * keys.length, (S.bindPage + 1) * keys.length);
    const labels = keys.map(keyLabel);
    const next = keyLabel('Tab');
    const sig = JSON.stringify([S.bindPage, ids, labels, next, settings.lang]);
    if (el.__bindSig === sig) return;
    el.__bindSig = sig;
    el.setAttribute('aria-label', t('hud.spellBinds'));
    const pages = Array.from({ length: 4 }, (_, i) =>
      '<span' + (i === S.bindPage ? ' class="current" aria-current="page"' : '') + '>' + (i + 1) + '</span>').join('');
    const rows = keys.map((_, i) => {
      const slot = S.slots.find(s => s.id === ids[i]);
      const name = slot ? tr.spell(slot.spell) : t('hud.bindEmpty');
      return '<div class="bindHudRow' + (slot ? '' : ' empty') + '"><kbd>' + esc(labels[i]) +
        '</kbd><span title="' + esc(name) + '">' + esc(name) + '</span></div>';
    }).join('');
    el.innerHTML = '<div class="bindHudHead"><span>' + esc(t('hud.spellBinds')) + '</span><span>' +
      esc(t('hud.bindPage', { n: S.bindPage + 1, total: 4 })) + '</span></div><div class="bindHudPages">' +
      pages + '</div>' + rows + '<div class="bindHudNext">' + esc(t('hud.bindNext', { key: next })) + '</div>';
  }

  function refreshHud(force) {
    if (!S.started && !force) return;
    renderSpellBindsHud();
    const mods = S.mods || recomputeMods();
    if (!mods) return;
    const hp = Math.max(0, S.caster.health);
    const pts = (S.progress && S.progress.points) || 0;
    const slot = S.slots[S.active];
    const sig = [Math.ceil(hp), Math.round(mods.maxHealth), Math.ceil(S.caster.mana), Math.round(mods.maxMana), pts, S.active,
      slot ? slot.id + ':' + (slot.kind || '') : '', settings.lang, S.progress ? (S.progress.cls || '') : '',
      S.testFlight ? 'testFlight' : '', S.flight ? 'f' + Math.ceil(S.caster.mana) : '', S.haste ? 'h' + Math.ceil(S.haste.t) : ''].join('|');
    if (!force && sig === S._hudSig) return;
    S._hudSig = sig;

    setBar('hpfill', hp / mods.maxHealth);
    setBar('manafill', S.caster.mana / mods.maxMana);
    setBar('xpfill', Math.min(1, pts / 12));
    setText('hptext', Math.ceil(hp) + ' / ' + Math.round(mods.maxHealth));
    setText('manatext', Math.ceil(S.caster.mana) + ' / ' + Math.round(mods.maxMana));
    setText('treePoints', t(pts === 1 ? 'panel.tree.pointsOne' : 'panel.tree.pointsMany', { n: pts }));

    // live status chips: wind flight time and Jilwer haste, visible in both views
    const chips = $('statusChips');
    if (chips) {
      const parts = [];
      if (S.testFlight) parts.push('<span class="chip fly">TEST FLIGHT</span>');
      if (S.flight) parts.push('<span class="chip fly">≋ ' + esc(t('hud.flight')) + ' <b>' + Math.ceil(S.flight.t) + 's</b></span>');
      if (S.haste) parts.push('<span class="chip haste">≫ ' + esc(t('hud.haste')) + ' <b>' + Math.ceil(S.haste.t) + 's</b></span>');
      setHtml(chips, parts.join(''));
    }
    if (S.progress) {
      const cls = VaelwynProgression.classOf(S.progress);
      setText('className', tr.cls(cls));
      renderBadge();
    }
  }

  function updatePerf() {
    const el = $('perf');
    if (!el) return;
    const stats = (S.app && S.app.stats) || null;
    const calls = stats && stats.drawCalls ? stats.drawCalls.total : 0;
    const batches = S.render ? S.render.stats.batches : 0;
    const chunks = S.render ? S.render.stats.chunks : 0;
    setHtml(el, '<b>' + Math.round(S.fps || 0) + '</b> fps · <b>' + calls + '</b> draws · <b>' +
      batches + '</b> batches · <b>' + chunks + '</b> chunks');
  }

  // A small parchment-style chart of the land around the traveller. Every
  // offset is measured around the torus seam, so the chart is continuous
  // anywhere in the world.
  // The navigation target's world position (custom marker or settlement).
  function navTargetPos() {
    const tgt = S.navTarget;
    if (!tgt || !S.world) return null;
    if (tgt.kind === 'custom') {
      const m = VaelwynMap.findMarker(S.customMarkers, tgt.id);
      return m ? { x: m.x, z: m.z, name: m.name, kind: 'custom' } : null;
    }
    if (tgt.kind === 'site') {
      for (const m of S.world.markers || []) {
        if (m && (m.siteId === tgt.id || m.id === tgt.id)) return { x: m.x, z: m.z, name: m.label || m.name || '', kind: m.kind };
      }
      for (const m of (mapAtlas ? mapAtlas.markers : []) || []) {
        if (m && (m.siteId === tgt.id || m.id === tgt.id)) return { x: m.x, z: m.z, name: m.label || m.name || '', kind: m.kind };
      }
    }
    return null;
  }
  // Heading arrow for a wrapped offset, relative to where the camera looks:
  // the same rotation the minimap uses, so the arrow agrees with the minimap.
  function navArrowFor(dx, dz) {
    const p = VaelwynMap.rotOffset(dx, dz, S.yaw * Math.PI / 180);
    const ang = Math.atan2(p.u, -p.v);
    const idx = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
    return ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][idx];
  }
  // HUD chip under the minimap: name, distance and bearing of the destination.
  function updateNavChip() {
    const chip = $('navChip');
    if (!chip) return;
    const tgt = navTargetPos();
    if (!tgt || !S.player) { if (!chip.hidden) chip.hidden = true; return; }
    const p = S.player.position;
    const dx = deltaX(p.x, tgt.x), dz = deltaZ(p.z, tgt.z);
    const dist = Math.hypot(dx, dz);
    const arrow = navArrowFor(dx, dz);
    chip.hidden = false;
    chip.textContent = dist < 3
      ? t('hud.navHere', { arrow, name: tgt.name })
      : t('hud.nav', { arrow, name: tgt.name, dist: fmtMapDist(dist) });
  }

  // Player-centred, view-rotated minimap: the traveller's arrow sits in the
  // middle and always points up; the terrain, roads, markers and compass turn
  // around it with the camera yaw. The selected destination is ringed where it
  // stands, or shown as an arrow on the rim when it lies beyond the window.
  function drawMinimap() {
    const cv = $('minimap');
    if (!cv || !cv.getContext || !S.world || !S.player) return;
    const w = S.world, p = S.player.position;
    const W = cv.width, H = cv.height;
    const ctx = cv.getContext('2d');
    const R = 130;                      // metres shown from centre to edge
    const scale = (W / 2) / R;
    const rad = S.yaw * Math.PI / 180;
    const toPx = (x, z) => {
      const r = VaelwynMap.rotOffset(deltaX(p.x, x), deltaZ(p.z, z), rad);
      return [W / 2 + r.u * scale, H / 2 + r.v * scale];
    };
    const nearHome = tdist(p.x, p.z, 0, 0) < 4700;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#1a2318';
    ctx.fillRect(0, 0, W, H);

    // terrain: sample the same field physics uses, inverting the view rotation
    const step = 5;                     // pixels per sample cell
    for (let py = 0; py < H; py += step) {
      for (let px = 0; px < W; px += step) {
        const o = VaelwynMap.unrotOffset((px + step / 2 - W / 2) / scale, (py + step / 2 - H / 2) / scale, rad);
        const wx = p.x + o.dx, wz = p.z + o.dz;
        const surf = w.surface(wx, wz);
        const biome = w.biomeAt(wx, wz);
        let col;
        if (surf === 'water') col = '#35596b';
        else if (surf === 'stone') col = '#8a8578';
        else if (surf === 'rock') col = '#6e6a5c';
        else if (surf === 'mud') col = '#5e5140';
        else {
          const h = w.height(wx, wz);
          // relief shading is lit from the world's north-west, so it turns with the map
          const shade = clamp(0.78 + (h - w.height(wx + 2, wz)) * 0.09, 0.55, 1.1);
          const base = biome && biome.grass ? biome.grass : [0.34, 0.45, 0.27];
          col = 'rgb(' + Math.round(clamp(base[0] * 255 * shade, 0, 255)) + ',' +
            Math.round(clamp(base[1] * 255 * shade, 0, 255)) + ',' +
            Math.round(clamp(base[2] * 255 * shade, 0, 255)) + ')';
        }
        ctx.fillStyle = col;
        ctx.fillRect(px, py, step, step);
      }
    }

    ctx.lineCap = 'round';
    if (nearHome) {
      // great roads: sample the road curves across the visible window
      ctx.strokeStyle = 'rgba(206,188,142,0.85)';
      ctx.lineWidth = 2.2;
      for (const axis of ['ew', 'ns']) {
        ctx.beginPath();
        let pen = false;
        const lo = axis === 'ew' ? p.x - R : p.z - R;
        const hi = axis === 'ew' ? p.x + R : p.z + R;
        for (let t = lo; t <= hi; t += 6) {
          const x = axis === 'ew' ? t : w.roadNS(t);
          const z = axis === 'ew' ? w.roadEW(t) : t;
          const [sx, sy] = toPx(x, z);
          if (!pen) { ctx.moveTo(sx, sy); pen = true; } else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // the river
      ctx.strokeStyle = '#4b7f96';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      let pen = false;
      for (let z = p.z - R - 8; z <= p.z + R + 8; z += 5) {
        const [sx, sy] = toPx(w.river(z), z);
        if (!pen) { ctx.moveTo(sx, sy); pen = true; } else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // town disc + bridge
      const [tx, ty] = toPx(0, 0);
      ctx.strokeStyle = 'rgba(226,204,150,0.75)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(tx, ty, w.town.radius * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(226,204,150,0.14)';
      ctx.fill();
      const b = w.bridge;
      const [bx, by] = toPx(b.x, b.z);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rad);
      ctx.fillStyle = '#d8c294';
      ctx.fillRect(-b.length * scale / 2, -2.2, b.length * scale, 4.4);
      ctx.restore();
    } else if (w.roadAt) {
      // continental roads from the settlement lattice: stamp the road bed
      ctx.fillStyle = 'rgba(206,188,142,0.9)';
      for (let mz = -R; mz <= R; mz += 9) {
        for (let mx = -R; mx <= R; mx += 9) {
          const wx = p.x + mx, wz = p.z + mz;
          const ri = w.roadAt(wx, wz);
          if (!ri || ri.dist > ri.width * 0.5 + 1.2) continue;
          if (w.height(wx, wz) < w.waterLevel + 0.05) continue;
          const [sx, sy] = toPx(wx, wz);
          const sz = Math.max(2.4, ri.width * scale * 0.8);
          ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
        }
      }
    }

    // soft vignette so the map sits inside its frame (under the markers)
    const grad = ctx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.62);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(4,8,10,0.72)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // objects of note in the streamed area
    for (const o of w.objects) {
      const dx = deltaX(p.x, o.x), dz = deltaZ(p.z, o.z);
      if (Math.abs(dx) > R || Math.abs(dz) > R) continue;
      if (o.kind === 'building') {
        const [sx, sy] = toPx(o.x, o.z);
        ctx.fillStyle = '#b9724f';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      } else if (o.kind === 'ruin') {
        const [sx, sy] = toPx(o.x, o.z);
        ctx.fillStyle = '#a99bcd';
        ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
      }
    }

    // markers: known landmarks, settlements, inns and ruins
    const wpSet = S.waypoints && S.waypoints.length ? new Set(S.waypoints) : null;
    for (const m of w.markers) {
      const dx = deltaX(p.x, m.x), dz = deltaZ(p.z, m.z);
      if (Math.hypot(dx, dz) > R * 0.96) continue;
      const [sx, sy] = toPx(m.x, m.z);
      const kind = m.kind;
      const col = kind === 'town' || kind === 'city' || kind === 'home' ? '#f0d58a'
        : kind === 'ruins' || kind === 'abandoned village' || kind === 'abandoned town' ? '#c9a8ff'
          : kind === 'hamlet' || kind === 'village' ? '#9fe0a0'
            : kind === 'inn' ? '#f0b27a' : '#e8e2d0';
      if (m.waypoint && wpSet && m.wpId && wpSet.has(m.wpId)) {
        // kindled waypoint: an outer ring around the diamond
        ctx.strokeStyle = 'rgba(255,224,150,0.9)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(sx, sy, 6.2, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = col;
      ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
      ctx.strokeStyle = 'rgba(10,12,10,0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-3.2, -3.2, 6.4, 6.4);
      ctx.restore();
    }

    // custom markers: small pennants in the destination colour
    for (const m of S.customMarkers || []) {
      const dx = deltaX(p.x, m.x), dz = deltaZ(p.z, m.z);
      if (Math.hypot(dx, dz) > R * 0.96) continue;
      const [sx, sy] = toPx(m.x, m.z);
      ctx.fillStyle = '#ffb46e';
      ctx.strokeStyle = 'rgba(24,14,6,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, sy + 4.5);
      ctx.lineTo(sx - 3.4, sy - 0.6);
      ctx.lineTo(sx - 1.3, sy - 4.2);
      ctx.lineTo(sx + 1.3, sy - 4.2);
      ctx.lineTo(sx + 3.4, sy - 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // shades: only those close enough to notice
    for (const en of S.enemies) {
      if (!en.root || en.dead) continue;
      const pos = en.root.getPosition();
      const dx = deltaX(p.x, pos.x), dz = deltaZ(p.z, pos.z);
      if (Math.hypot(dx, dz) > R * 0.94) continue;
      const [sx, sy] = toPx(pos.x, pos.z);
      // hostile red, Demon Realm violet, elite magenta, wary sellswords amber
      ctx.fillStyle = en.disposition === 'neutral' ? '#ffc46b' : en.elite ? '#e07cff' : en.demon ? '#b470ff' : '#ff6b6b';
      ctx.beginPath();
      ctx.arc(sx, sy, en.elite ? 3.4 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // friendly road companies: small pale-blue dots
    for (const n of S.npcs) {
      if (!n.travel) continue;
      const dx = deltaX(p.x, n.x), dz = deltaZ(p.z, n.z);
      if (Math.hypot(dx, dz) > R * 0.94) continue;
      const [sx, sy] = toPx(n.x, n.z);
      ctx.fillStyle = '#a9e4ff';
      ctx.strokeStyle = 'rgba(14,30,44,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // navigation target: a ring where it stands, or an arrow on the rim
    const tgt = navTargetPos();
    if (tgt) {
      const dx = deltaX(p.x, tgt.x), dz = deltaZ(p.z, tgt.z);
      const rr = VaelwynMap.rotOffset(dx, dz, rad);
      // the rim arrow rides inside the compass ring so it never hides under
      // an N/E/S/W disc
      const edge = W / 2 - 28;
      const as = Math.max(0.62, W / 184);
      const sx = W / 2 + rr.u * scale, sy = H / 2 + rr.v * scale;
      ctx.save();
      if (Math.hypot(rr.u, rr.v) * scale < edge - 5) {
        ctx.strokeStyle = 'rgba(255,180,110,0.95)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, 8.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const len = Math.hypot(rr.u, rr.v) || 1;
        ctx.translate(W / 2 + rr.u / len * edge, H / 2 + rr.v / len * edge);
        ctx.rotate(Math.atan2(rr.v, rr.u) + Math.PI / 2);
        ctx.fillStyle = '#ffb46e';
        ctx.strokeStyle = 'rgba(20,14,8,0.9)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -7 * as);
        ctx.lineTo(5 * as, 4 * as);
        ctx.lineTo(-5 * as, 4 * as);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // the traveller: centred, always pointing up, with the view cone ahead
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.fillStyle = 'rgba(255,240,200,0.11)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 27, -Math.PI / 2 - 0.52, -Math.PI / 2 + 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff6dc';
    ctx.strokeStyle = '#221a10';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5.5);
    ctx.lineTo(0, 2.6);
    ctx.lineTo(-5, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // rotating compass: N sits wherever north lies for the current view
    const ringR = W / 2 - 12;
    ctx.strokeStyle = 'rgba(244,232,204,0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const L of ['E', 'S', 'W', 'N']) {
      const c = VaelwynMap.compassScreen(L, rad, ringR);
      const cx = W / 2 + c.x, cy = H / 2 + c.y;
      if (L === 'N') {
        const nr = Math.max(5.5, W * 0.0408);
        ctx.fillStyle = 'rgba(12,16,14,0.8)';
        ctx.beginPath();
        ctx.arc(cx, cy, nr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,214,140,0.98)';
        ctx.font = (W < 140 ? '700 9px' : '700 11px') + ' Georgia, serif';
        ctx.fillText('N', cx, cy + 0.5);
      } else {
        ctx.fillStyle = 'rgba(244,232,204,0.62)';
        ctx.font = '600 8.5px Georgia, serif';
        ctx.fillText(L, cx, cy + 0.5);
      }
    }
    updateNavChip();
  }

  // ------------------------------------------------------------------ world map
  // The map is a full torus atlas sampled once per world from geography.js
  // (continent landness, biome colour and relief shading). Fog is the same
  // 128 x 128 grid the exploration rules track; sites, waypoints, charts and
  // fast travel all come from src/exploration.js.
  let mapAtlas = null;

  function mapAtlasData() {
    if (mapAtlas && mapAtlas.seed === cfg.seed && mapAtlas.world === S.world) return mapAtlas;
    const geo = S.world.geo;
    const N = Exploration.GRID;
    const RES = 192;                      // painted finer than the fog grid so coasts read cleanly
    const HALF = Exploration.HALF, SIZE = Exploration.SIZE;
    const base = document.createElement('canvas');
    base.width = RES; base.height = RES;
    const bctx = base.getContext('2d');
    const img = bctx.createImageData(RES, RES);
    // which continent owns each atlas pixel (-1 = open ocean); the continent
    // map paints every other pixel as open sea so only the current continent
    // is ever shown
    const fine = new Int8Array(RES * RES);
    for (let iz = 0; iz < RES; iz++) {
      for (let ix = 0; ix < RES; ix++) {
        const x = ((ix + 0.5) / RES) * SIZE - HALF;
        const z = ((iz + 0.5) / RES) * SIZE - HALF;
        const L = geo.landness(x, z);
        fine[iz * RES + ix] = L.value > 0.04 ? L.continent : -1;
        let r, g, b;
        if (L.value <= 0.04) {
          const k = clamp((L.value + 0.22) / 0.26, 0, 1);
          r = 13 + k * 20; g = 34 + k * 28; b = 52 + k * 32;
        } else {
          const bio = geo.farBiomeAt(x, z);
          const gc = (bio && bio.grass) ? bio.grass : [0.4, 0.5, 0.3];
          const h = geo.farHeight(x, z);
          const hx = geo.farHeight(x + 700, z);
          // gentle west-lit relief so ranges and basins read without noise
          const shade = clamp(0.86 + (h - hx) * 0.005 + clamp(h * 0.002, -0.07, 0.07), 0.66, 1.12);
          r = clamp(gc[0] * 255 * shade, 0, 255);
          g = clamp(gc[1] * 255 * shade, 0, 255);
          b = clamp(gc[2] * 255 * shade, 0, 255);
          if (bio && bio.id === 'snowy') {
            r = r * 0.55 + 176 * 0.45; g = g * 0.55 + 190 * 0.45; b = b * 0.55 + 200 * 0.45;
          } else if (bio && bio.id === 'demon') {
            r = 124 + Math.max(0, (h - hx) * 0.5); g = 48 + shade * 14; b = 44 + shade * 8;
          } else if (bio && bio.id === 'beach') {
            r = Math.min(255, r * 1.12); g = Math.min(255, g * 1.08); b = b * 0.94;
          }
        }
        const o = (iz * RES + ix) * 4;
        img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
      }
    }
    // two soft box-blur passes turn the sampled terrain into a painted atlas
    // (coastlines blend, snowfields read as patches instead of speckle)
    let srcPix = img.data;
    for (let pass = 0; pass < 2; pass++) {
      const outPix = new Uint8ClampedArray(srcPix.length);
      for (let y = 0; y < RES; y++) {
        for (let x = 0; x < RES; x++) {
          let rr = 0, gg = 0, bb = 0, nn = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const yy = y + dy < 0 ? 0 : y + dy >= RES ? RES - 1 : y + dy;
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx < 0 ? 0 : x + dx >= RES ? RES - 1 : x + dx;
              const q = (yy * RES + xx) * 4;
              rr += srcPix[q]; gg += srcPix[q + 1]; bb += srcPix[q + 2]; nn++;
            }
          }
          const o = (y * RES + x) * 4;
          outPix[o] = rr / nn; outPix[o + 1] = gg / nn; outPix[o + 2] = bb / nn; outPix[o + 3] = 255;
        }
      }
      srcPix = outPix;
    }
    img.data.set(srcPix);
    bctx.putImageData(img, 0, 0);
    // continent index per fog square (-1 = open ocean)
    const cont = new Int8Array(N * N);
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const c = Exploration.cellCenter(ix, iz);
        const L = geo.landness(c.x, c.z);
        cont[iz * N + ix] = L.value > 0.04 ? L.continent : -1;
      }
    }
    const fog = document.createElement('canvas');
    fog.width = N; fog.height = N;
    const fogCtx = fog.getContext('2d');
    const fogImg = fogCtx.createImageData(N, N);
    const fd = fogImg.data;
    for (let i = 0; i < N * N; i++) {
      fd[i * 4] = 7; fd[i * 4 + 1] = 11; fd[i * 4 + 2] = 12; fd[i * 4 + 3] = 214;
    }
    // places: Hollowmere is always known; every other settled cell of the
    // torus lattice (plus the home ruin) is collected by scanSites() in slices
    // so the map can paint at once instead of freezing while it enumerates
    // thousands of sites
    const home = {
      id: 'home-hollowmere', label: S.world.town.name, name: S.world.town.name, kind: 'home',
      x: 0, z: 0, continent: 0, continentName: 'Vaelwyn', waypoint: true, wpId: 'wp-home-hollowmere'
    };
    const halfC = geo.NCELLS / 2;
    mapAtlas = {
      seed: cfg.seed, world: S.world, N, RES, base, cont, fineCont: fine, contBases: [], fog, fogCtx, fogImg,
      markers: [home], siteScan: { next: -halfC, halfC }
    };
    return mapAtlas;
  }

  // Collect up to `budgetMs` worth of site rows into mapAtlas.markers. Returns
  // true when the scan has finished (the home ruin is appended then).
  function scanSites(budgetMs) {
    const A = mapAtlas;
    if (!A || !A.siteScan) return true;
    const geo = S.world.geo, sc = A.siteScan, halfC = sc.halfC, t0 = performance.now();
    while (sc.next < halfC) {
      const cz = sc.next;
      for (let cx = -halfC; cx < halfC; cx++) {
        const st = geo.siteInCell(cx, cz);
        if (!st || st.home) continue;
        const kind = st.kind === 'abandoned_village' ? 'abandoned village'
          : st.kind === 'abandoned_town' ? 'abandoned town'
            : st.kind === 'abandoned_city' ? 'abandoned city'
              : st.kind === 'abandoned_hamlet' ? 'abandoned hamlet' : st.label;
        A.markers.push({
          id: st.id, label: st.name, name: st.name, kind, x: st.x, z: st.z,
          continent: st.continent, continentName: st.continentName,
          waypoint: !!st.waypoint, wpId: st.wpId, demon: !!st.demon
        });
      }
      sc.next++;
      if (performance.now() - t0 >= budgetMs) break;
    }
    if (sc.next >= halfC) {
      const ru = S.world.ruin;
      if (ru) A.markers.push({ id: 'fixed-ruin', label: ru.name, name: ru.name, kind: 'ruins', x: ru.x, z: ru.z, continent: 0, continentName: 'Vaelwyn' });
      A.siteScan = null;
      return true;
    }
    return false;
  }
  // Complete the scan immediately (fast travel and probes need every place).
  function finishSiteScan() {
    const A = mapAtlasData();
    scanSites(1e9);
    return A;
  }

  function fmtMapDist(d) {
    return d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km';
  }

  function buildMapSide(A, ex) {
    const w = S.world, p = S.player.position;
    const cart = Exploration.cartographerAt(w, p.x, p.z);
    const pct = Math.round(Exploration.exploredFraction(ex) * 100);
    const purse = $('mapPurse');
    if (purse) {
      purse.innerHTML = '<h3>' + esc(t('panel.map.purse')) + '</h3>' +
        '<p>' + esc(t('panel.map.purseLine', { n: ex.coins || 0, pct })) + '</p>' +
        '<p>' + esc(cart ? t('panel.map.atSite', { place: cart.site.name || w.town.name }) : t('panel.map.needSite')) + '</p>';
    }
    // my markers: destination line, saved markers (rename / steer / remove)
    const target = S.navTarget;
    const nav = navTargetPos();
    let mkHtml = '<h3>' + esc(t('panel.map.markers')) + '</h3><p>' + esc(t('panel.map.markersHint')) + '</p>';
    if (nav) {
      const d = tdist(p.x, p.z, nav.x, nav.z);
      const line = d < 3 ? t('panel.map.selectedHere', { name: nav.name }) : t('panel.map.selected', { name: nav.name, dist: fmtMapDist(d) });
      mkHtml += '<div class="mapWp"><span><b>' + esc(line) + '</b></span>' +
        '<button type="button" class="mapBtn" data-clear-target="1">' + esc(t('panel.map.clearTarget')) + '</button></div>';
    } else {
      mkHtml += '<p>' + esc(t('panel.map.nothingSelected')) + '</p>';
    }
    const mine = S.customMarkers || [];
    if (!mine.length) mkHtml += '<p>' + esc(t('panel.map.noMarkers')) + '</p>';
    for (const m of mine) {
      const sel = !!(target && target.kind === 'custom' && target.id === m.id);
      mkHtml += '<div class="mapRow' + (sel ? ' sel' : '') + '">' +
        '<input class="mapName" type="text" maxlength="' + VaelwynMap.MAX_NAME + '" data-rename="' + esc(m.id) + '" aria-label="' + esc(t('panel.map.markerName')) + '" value="' + esc(m.name) + '">' +
        '<button type="button" class="mapBtn' + (sel ? ' on' : '') + '" data-steer="' + esc(m.id) + '">' + esc(sel ? t('panel.map.clearTarget') : t('panel.map.markerSteer')) + '</button>' +
        '<button type="button" class="mapBtn" data-remove="' + esc(m.id) + '">' + esc(t('panel.map.markerRemove')) + '</button>' +
        '</div>';
    }
    mkHtml += '<div class="mapRow"><button type="button" class="mapBtn" data-plant="1">' + esc(t('panel.map.markerCenter')) + '</button></div>';
    const mkBox = $('mapMarkers');
    if (mkBox) mkBox.innerHTML = mkHtml;

    const wps = Exploration.kindledWaypoints(A.markers, S.waypoints, p.x, p.z);
    let wpHtml = '<h3>' + esc(t('panel.map.waypoints')) + '</h3>';
    if (!wps.length) wpHtml += '<p>' + esc(t('panel.map.noWaypoints')) + '</p>';
    else {
      for (const wp of wps) {
        const meta = (wp.continentName || '') + (wp.dist < 1 ? '' : ' · ' + fmtMapDist(wp.dist));
        wpHtml += '<div class="mapWp"><span><b>' + esc(wp.label) + '</b><small>' + esc(meta) + '</small></span>' +
          '<button type="button" class="mapBtn" data-travel="' + esc(wp.wpId) + '">' + esc(t('panel.map.travel')) + '</button></div>';
      }
    }
    const wpBox = $('mapWaypoints');
    if (wpBox) wpBox.innerHTML = wpHtml;

    let chHtml = '<h3>' + esc(t('panel.map.charts')) + '</h3>';
    if (!cart) chHtml += '<p>' + esc(t('panel.map.needSite')) + '</p>';
    else {
      const cidx = cart.continent;
      const cname = cart.continentName || (w.continents[cidx] ? w.continents[cidx].name : '');
      const place = cart.site.name || w.town.name;
      const chartCost = Exploration.price('chart'), atlasCost = Exploration.price('atlas');
      const ownsChart = Exploration.owns(ex, 'chart', cidx);
      const ownsAtlas = Exploration.owns(ex, 'atlas');
      chHtml += '<p>' + esc(t('panel.map.atSite', { place })) + '</p>';
      chHtml += '<div class="mapWp"><span><b>' + esc(t('panel.map.chart', { continent: cname, price: chartCost })) + '</b>' +
        (ownsChart ? '<small>' + esc(t('panel.map.chartOwned', { continent: cname })) + '</small>' : '') + '</span>' +
        (ownsChart || ownsAtlas ? '' : '<button type="button" class="mapBtn" data-buy="chart" data-cont="' + cidx + '"' +
          (ex.coins >= chartCost ? '' : ' disabled') + '>' +
          esc(ex.coins >= chartCost ? t('panel.map.shopBtnChart') : t('panel.map.notEnough', { have: ex.coins || 0, price: chartCost })) + '</button>') + '</div>';
      chHtml += '<div class="mapWp"><span><b>' + esc(t('panel.map.atlas', { price: atlasCost })) + '</b>' +
        (ownsAtlas ? '<small>' + esc(t('panel.map.atlasOwned')) + '</small>' : '') + '</span>' +
        (ownsAtlas ? '' : '<button type="button" class="mapBtn" data-buy="atlas"' +
          (ex.coins >= atlasCost ? '' : ' disabled') + '>' +
          esc(ex.coins >= atlasCost ? t('panel.map.shopBtnAtlas') : t('panel.map.notEnough', { have: ex.coins || 0, price: atlasCost })) + '</button>') + '</div>';
    }
    const chBox = $('mapCharts');
    if (chBox) chBox.innerHTML = chHtml;

    const legend = $('mapLegend');
    if (legend) {
      legend.innerHTML = '<h3>' + esc(t('panel.map.legend')) + '</h3>' +
        '<div class="mapKey"><i style="background:#fff6dc"></i>' + esc(t('panel.map.legendYou')) + '</div>' +
        '<div class="mapKey"><i style="background:#ecd28c;box-shadow:0 0 0 1px #ecd28c, inset 0 0 0 1.5px #2a1f10"></i>' + esc(t('panel.map.legendCity')) + '</div>' +
        '<div class="mapKey"><i style="background:#ffb46e"></i>' + esc(t('panel.map.legendMarker')) + '</div>' +
        '<div class="mapKey"><i style="background:#f0d58a"></i>' + esc(t('panel.map.legendPlace')) + '</div>' +
        '<div class="mapKey"><i style="background:#c9a8ff"></i>' + esc(t('panel.map.legendRuin')) + '</div>' +
        '<div class="mapKey"><i style="background:transparent;border:1px solid #ffe096;border-radius:50%;transform:none"></i>' + esc(t('panel.map.legendWay')) + '</div>' +
        '<div class="mapKey"><i style="background:repeating-linear-gradient(45deg,#0b1011,#0b1011 2px,#1c2725 2px,#1c2725 4px)"></i>' + esc(t('panel.map.legendFog')) + '</div>';
    }
  }

  // A continent-only copy of the atlas: every pixel that is not land of `ci`
  // becomes open sea, so other continents and their coasts never appear.
  function continentBase(A, ci) {
    if (A.contBases[ci]) return A.contBases[ci];
    const c = document.createElement('canvas');
    c.width = A.RES; c.height = A.RES;
    const ctx = c.getContext('2d');
    ctx.drawImage(A.base, 0, 0);
    const img = ctx.getImageData(0, 0, A.RES, A.RES);
    const d = img.data;
    for (let i = 0; i < A.RES * A.RES; i++) {
      if (A.fineCont[i] === ci) continue;
      d[i * 4] = 11; d[i * 4 + 1] = 30; d[i * 4 + 2] = 44; d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    A.contBases[ci] = c;
    return c;
  }
  function continentOfPoint(x, z) {
    const L = S.world && S.world.geo ? S.world.geo.landness(x, z) : null;
    return L && Number.isInteger(L.continent) && L.continent >= 0 ? L.continent : 0;
  }
  // Bounding box of a continent's land in metres relative to (px, pz).
  function continentBounds(A, ci, px, pz) {
    const CELL = Exploration.CELL, HALF = Exploration.HALF, N = A.N;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, n = 0;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        if (A.cont[iz * N + ix] !== ci) continue;
        const dx = deltaX(px, ix * CELL - HALF + CELL / 2), dz = deltaZ(pz, iz * CELL - HALF + CELL / 2);
        if (dx < minX) minX = dx;
        if (dx > maxX) maxX = dx;
        if (dz < minZ) minZ = dz;
        if (dz > maxZ) maxZ = dz;
        n++;
      }
    }
    if (!n) return { minX: -30000, maxX: 30000, minZ: -30000, maxZ: 30000 };
    return { minX, maxX, minZ, maxZ };
  }
  function mapSiteColour(kind) {
    if (kind === 'city' || kind === 'town' || kind === 'home') return '#ecd28c';
    if (/^ruin|^abandoned/.test(kind || '')) return '#bd9fe6';
    if (kind === 'hamlet' || kind === 'village') return '#a9cf96';
    if (kind === 'inn') return '#d9b384';
    return '#d8d1bd';
  }

  // Full-screen continent map. `S.mapView = { cont, x, z, scale }` (world
  // metres, pixels per metre) pans and zooms across the traveller's current
  // continent only. Major cities are common knowledge; every other site waits
  // for exploration, a chart or the grand atlas, and none of those reveal
  // kindles a waypoint, so fast travel rules are untouched. Custom markers,
  // the destination and the traveller are drawn on top, and labels are laid
  // out greedily so names never sit on each other or on a marker at any zoom.
  const MAP_MAX_SCALE = 1.4;          // px per metre (closest zoom)
  function drawWorldMap() {
    if (!S.world || !S.player) return;
    const ex = S.exp || (S.exp = Exploration.newState());
    const A = mapAtlasData();
    const HALF = Exploration.HALF, SIZE = Exploration.SIZE, N = A.N;
    const cv = $('worldMap');
    if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d');
    const rect = cv.getBoundingClientRect ? cv.getBoundingClientRect() : null;
    const W = Math.max(320, Math.round(rect && rect.width > 10 ? rect.width : 960));
    const H = Math.max(240, Math.round(rect && rect.height > 10 ? rect.height : 640));
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    const p = S.player.position;
    const ci = continentOfPoint(p.x, p.z);
    const bounds = continentBounds(A, ci, p.x, p.z);
    const minS = VaelwynMap.clampScale(0, bounds, W, H, MAP_MAX_SCALE);
    if (!S.mapView || S.mapView.cont !== ci) {
      // opened (or the traveller reached another continent): centre on the
      // traveller, zoomed in enough to read the land around them
      S.mapView = { cont: ci, x: p.x, z: p.z, scale: Math.min(MAP_MAX_SCALE, minS * 2.6) };
    }
    const scale = VaelwynMap.clampScale(S.mapView.scale, bounds, W, H, MAP_MAX_SCALE);
    const rel = { x: deltaX(p.x, S.mapView.x), z: deltaZ(p.z, S.mapView.z) };
    const c = VaelwynMap.clampCenter(rel.x, rel.z, scale, bounds, W, H, 50);
    const view = S.mapView = { cont: ci, x: wrapX(p.x + c.x), z: wrapZ(p.z + c.z), scale };
    const toS = (wx, wz) => [W / 2 + deltaX(view.x, wx) * scale, H / 2 + deltaZ(view.z, wz) * scale];
    const inView = (sx, sy, m) => sx > -(m || 0) && sy > -(m || 0) && sx < W + (m || 0) && sy < H + (m || 0);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b1e2c';          // open sea around the charted continent
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;

    // torus tiles: the copy of the continent nearest the view centre plus its
    // wrapped neighbours, so panning across the seam stays seamless
    const offX = (() => { let d = view.x + HALF; d -= Math.round(d / SIZE) * SIZE; return d; })();
    const offZ = (() => { let d = view.z + HALF; d -= Math.round(d / SIZE) * SIZE; return d; })();
    const sz = SIZE * scale;
    const tiles = [];
    for (let kx = -1; kx <= 1; kx++) {
      for (let kz = -1; kz <= 1; kz++) {
        const sx = W / 2 + (-offX + kx * SIZE) * scale, sy = H / 2 + (-offZ + kz * SIZE) * scale;
        if (sx > W || sx + sz < 0 || sy > H || sy + sz < 0) continue;
        tiles.push([sx, sy]);
      }
    }
    const base = continentBase(A, ci);
    for (const [sx, sy] of tiles) ctx.drawImage(base, sx, sy, sz, sz);

    // fog of knowledge (walked squares, charted continents, grand atlas)
    const fd = A.fogImg.data;
    for (let k = 0; k < N * N; k++) {
      const kc = A.cont[k];
      const open = ex.atlas || ex.explored.has(k) || (kc >= 0 && ex.charts.has(kc));
      fd[k * 4 + 3] = open ? 0 : 214;
    }
    A.fogCtx.putImageData(A.fogImg, 0, 0);
    for (const [sx, sy] of tiles) ctx.drawImage(A.fog, sx, sy, sz, sz);

    // the continent's name, quiet, behind the marks
    const cont = (S.world.continents || []).find((k) => k.index === ci) || (S.world.continents || [])[ci];
    const cname = cont ? cont.name : '';
    const subEl = $('mapSub');
    if (subEl && cname) {
      const txt = t('panel.map.subCont', { continent: cname });
      if (subEl.textContent !== txt) subEl.textContent = txt;
    }
    if (cname) {
      const mxW = wrapX(p.x + (bounds.minX + bounds.maxX) / 2), mzW = wrapZ(p.z + (bounds.minZ + bounds.maxZ) / 2);
      const [mx, my] = toS(mxW, mzW);
      if (inView(mx, my, -30)) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '600 ' + Math.round(clamp(W * 0.024, 15, 24)) + 'px Georgia, serif';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(8,12,12,0.7)';
        ctx.fillStyle = cont && cont.demon ? 'rgba(240,170,160,0.6)' : 'rgba(244,232,204,0.5)';
        ctx.strokeText(cname, mx, my);
        ctx.fillText(cname, mx, my);
      }
    }

    // Ocean names appear once on the chart when the surrounding water is known.
    for (const sea of S.world.oceanRegions()) {
      const cell = Exploration.cellOf(sea.x, sea.z);
      if (!Exploration.revealed(ex, cell.ix, cell.iz, -1)) continue;
      const [mx, my] = toS(sea.x, sea.z);
      if (!inView(mx, my, -25)) continue;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'italic 16px Georgia, serif';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,20,30,0.8)';
      ctx.fillStyle = 'rgba(185,219,231,0.85)';
      ctx.strokeText(sea.name, mx, my); ctx.fillText(sea.name, mx, my);
    }

    // ---- marks: known sites, custom markers, the traveller --------------------
    const wpSet = S.waypoints && S.waypoints.length ? new Set(S.waypoints) : null;
    const discovered = S.discovered || new Set();
    const target = S.navTarget;
    const icons = [], blocked = [], labelItems = [], marks = [];
    const addLabel = (id, text, x, y, font, size, color, priority, force) => {
      ctx.font = font;
      const w = ctx.measureText(text).width + 4;
      labelItems.push({ id, text, px: x, py: y, w, h: size + 4, priority, font, color, force: !!force, gap: 9 });
    };
    for (const m of A.markers) {
      if (m.continent !== undefined && m.continent !== null && m.continent !== ci) continue;
      const exploration = Exploration.known(ex, m, discovered);
      if (!VaelwynMap.placeKnown(m, exploration)) continue;
      const [mx, my] = toS(m.x, m.z);
      if (!inView(mx, my, 26)) continue;
      const kind = m.kind, col = mapSiteColour(kind);
      const major = VaelwynMap.isMajor(kind);
      const kindled = !!(m.waypoint && wpSet && m.wpId && wpSet.has(m.wpId));
      const visited = !!(m.name && discovered.has(m.name));
      const sel = !!(target && target.kind === 'site' && (target.id === (m.siteId || m.id) || target.id === m.id));
      icons.push({ x: mx, y: my, r: major ? 8 : 5.5 });
      marks.push({ type: 'site', m, mx, my, col, major, kindled, visited, sel });
      if (major || visited || kindled || sel) {
        addLabel('s:' + m.id, m.label || m.name || '', mx, my, major ? '600 12px Georgia, serif' : '600 11px Georgia, serif', major ? 12 : 11,
          sel ? '#ffe2c0' : (kind === 'home' ? '#fff0c4' : '#f4e8cc'), sel ? 96 : major ? 60 : 40, sel);
      }
    }
    for (const m of S.customMarkers || []) {
      const [mx, my] = toS(m.x, m.z);
      if (!inView(mx, my, 26)) continue;
      const sel = !!(target && target.kind === 'custom' && target.id === m.id);
      icons.push({ x: mx, y: my, r: 7 });
      marks.push({ type: 'custom', m, mx, my, col: '#ffb46e', sel });
      addLabel('c:' + m.id, m.name || '', mx, my, '600 11.5px Georgia, serif', 11.5, sel ? '#ffe2c0' : '#ffcf9e', sel ? 98 : 72, sel);
    }
    const [px, py] = toS(p.x, p.z);
    const playerIn = inView(px, py, -6);
    if (playerIn) icons.push({ x: px, y: py, r: 9 });
    for (const ic of icons) blocked.push({ x: ic.x - ic.r, y: ic.y - ic.r, w: ic.r * 2, h: ic.r * 2 });

    for (const k of marks) {
      const { mx, my, col } = k;
      ctx.save();
      ctx.translate(mx, my);
      if (k.type === 'custom') {
        ctx.strokeStyle = 'rgba(20,12,6,0.92)'; ctx.lineWidth = 1.2;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, 7.5); ctx.lineTo(-4.6, 0); ctx.lineTo(-2.6, -6); ctx.lineTo(2.6, -6); ctx.lineTo(4.6, 0);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(30,18,8,0.9)';
        ctx.beginPath(); ctx.arc(0, -1.4, 1.4, 0, Math.PI * 2); ctx.fill();
      } else if (!(k.major || k.visited || k.kindled || k.sel)) {
        // known only from a chart, the atlas or a square walked through: a
        // quiet dot so the land still reads underneath
        const s = k.m.kind === 'city' ? 1.9 : k.m.kind === 'town' ? 1.5 : k.m.kind === 'village' ? 1.15 : 1.0;
        ctx.globalAlpha = 0.66;
        ctx.fillStyle = col;
        ctx.fillRect(-s, -s, s * 2, s * 2);
      } else {
        const size = k.m.kind === 'home' || k.m.kind === 'city' ? 3.4 : k.m.kind === 'town' ? 2.8 : 2.2;
        if (k.kindled) {
          ctx.strokeStyle = 'rgba(255,224,150,0.92)'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(0, 0, size + 3.6, 0, Math.PI * 2); ctx.stroke();
        }
        if (k.major) {
          // major city: a square wall ring with a dark keep, distinct from the
          // rotated diamonds of visited places
          ctx.strokeStyle = 'rgba(236,210,140,0.9)'; ctx.lineWidth = 1;
          ctx.strokeRect(-size - 2.4, -size - 2.4, size * 2 + 4.8, size * 2 + 4.8);
        }
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = col; ctx.fillRect(-size, -size, size * 2, size * 2);
        ctx.strokeStyle = 'rgba(10,12,10,0.85)'; ctx.lineWidth = 0.8;
        ctx.strokeRect(-size, -size, size * 2, size * 2);
        if (k.major) { ctx.fillStyle = '#2a1f10'; ctx.fillRect(-1.1, -1.1, 2.2, 2.2); }
      }
      if (k.sel) {
        ctx.strokeStyle = 'rgba(255,180,110,0.96)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }

    // the traveller (or an edge pointer back to them after panning away)
    ctx.save();
    if (playerIn) {
      ctx.translate(px, py);
      ctx.rotate(-S.yaw * Math.PI / 180);
      ctx.fillStyle = '#fff6dc';
      ctx.strokeStyle = '#221a10';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      const cx0 = clamp(px, 18, W - 18), cy0 = clamp(py, 18, H - 18);
      ctx.translate(cx0, cy0);
      ctx.fillStyle = 'rgba(14,18,16,0.88)'; ctx.strokeStyle = 'rgba(255,246,220,0.85)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.rotate(Math.atan2(py - cy0, px - cx0));
      ctx.fillStyle = '#fff6dc';
      ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-3, 4.4); ctx.lineTo(-3, -4.4); ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // labels, placed so none sits on an icon or on another label
    const placed = VaelwynMap.layoutLabels(labelItems, W, H, blocked, 2);
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = 'rgba(8,12,12,0.88)';
    for (const l of placed) {
      const it = labelItems.find((k) => k.id === l.id);
      if (!it) continue;
      ctx.font = it.font;
      ctx.textAlign = l.align;
      ctx.fillStyle = it.color;
      ctx.strokeText(it.text, l.tx, l.ty);
      ctx.fillText(it.text, l.tx, l.ty);
    }
    ctx.textAlign = 'left';
  }

  function buildWorldMap() {
    if (!S.world || !S.player) return;
    const A = mapAtlasData();
    scanSites(10);
    drawWorldMap();
    buildMapSide(A, S.exp || (S.exp = Exploration.newState()));
  }

  // ---- custom markers and the navigation destination -------------------------
  function addCustomMarker(wx, wz) {
    const nextId = VaelwynMap.nextMarkerId(S.customMarkers || []);
    const res = VaelwynMap.addMarker(S.customMarkers || [], wrapX(wx), wrapZ(wz), t('panel.map.markerDefault', { n: parseInt(nextId.slice(1), 10) }), Exploration.HALF);
    if (!res.marker) return null;
    S.customMarkers = res.markers;
    S.navTarget = { kind: 'custom', id: res.marker.id };
    S.hudDirty = true; S.mapDirty = true;
    SFX.play('ui_confirm', { vol: 0.4 });
    persist();
    buildWorldMap();
    return res.marker;
  }
  // Plant a marker at the middle of the current view (the traveller's feet
  // if the map has not been drawn yet).
  function plantMarkerAtCenter() {
    if (!S.player) return null;
    return addCustomMarker(S.mapView ? S.mapView.x : S.player.position.x,
      S.mapView ? S.mapView.z : S.player.position.z);
  }
  function selectNavTarget(tgt) {
    S.navTarget = VaelwynMap.sanitizeTarget(tgt);
    S.mapDirty = true; S.hudDirty = true;
    SFX.play('ui_toggle', { vol: 0.35 });
    persist();
    if (S.panel === 'map') buildWorldMap();
    updateNavChip();
  }
  function renameCustomMarker(id, name) {
    S.customMarkers = VaelwynMap.renameMarker(S.customMarkers || [], id, name);
    S.mapDirty = true;
    persist();
    if (S.panel === 'map') buildWorldMap();
  }
  function removeCustomMarker(id) {
    S.customMarkers = VaelwynMap.removeMarker(S.customMarkers || [], id);
    if (S.navTarget && S.navTarget.kind === 'custom' && S.navTarget.id === id) S.navTarget = null;
    S.mapDirty = true; S.hudDirty = true;
    SFX.play('ui_cancel', { vol: 0.4 });
    persist();
    if (S.panel === 'map') buildWorldMap();
    updateNavChip();
  }
  // world coordinates under a pointer/mouse event on the map canvas
  function mapWorldAt(ev) {
    const cv = $('worldMap'), view = S.mapView;
    if (!cv || !view || !S.player) return null;
    const r = cv.getBoundingClientRect();
    if (!r || r.width < 1 || r.height < 1) return null;
    const sx = (ev.clientX - r.left) * (cv.width / r.width);
    const sy = (ev.clientY - r.top) * (cv.height / r.height);
    return {
      sx, sy,
      wx: wrapX(view.x + (sx - cv.width / 2) / view.scale),
      wz: wrapZ(view.z + (sy - cv.height / 2) / view.scale)
    };
  }
  // click on the map: pick the nearest known site or custom marker
  function mapPickAt(wx, wz) {
    const view = S.mapView;
    if (!view) return;
    const maxD = 20 / view.scale;
    const cm = VaelwynMap.nearestMarker(S.customMarkers || [], wx, wz, maxD, tdist);
    if (cm) { selectNavTarget({ kind: 'custom', id: cm.marker.id }); return; }
    const A = mapAtlasData(), ex = S.exp || Exploration.newState(), discovered = S.discovered || new Set();
    let best = null, bestD = maxD;
    for (const m of A.markers) {
      if (m.continent !== undefined && m.continent !== null && m.continent !== view.cont) continue;
      if (!VaelwynMap.placeKnown(m, Exploration.known(ex, m, discovered))) continue;
      const d = tdist(wx, wz, m.x, m.z);
      if (d <= bestD) { best = m; bestD = d; }
    }
    if (best) selectNavTarget({ kind: 'site', id: best.siteId || best.id });
  }
  // zoom about a screen anchor (defaults to the centre), keeping the world
  // point under the cursor fixed
  function mapZoomBy(factor, sx, sy) {
    const view = S.mapView, cv = $('worldMap');
    if (!view || !cv || !S.player) return;
    const p = S.player.position;
    const rel = { x: deltaX(p.x, view.x), z: deltaZ(p.z, view.z) };
    const ax = sx === undefined ? cv.width / 2 : sx, ay = sy === undefined ? cv.height / 2 : sy;
    const z = VaelwynMap.zoomAt({ x: rel.x, z: rel.z, scale: view.scale }, ax, ay, cv.width, cv.height, view.scale * factor);
    S.mapView = { cont: view.cont, x: wrapX(p.x + z.x), z: wrapZ(p.z + z.z), scale: z.scale };
    drawWorldMap();
  }

  function buyMapChart(kind, contRaw) {
    if (!S.exp || !S.world || !S.player) return false;
    const cart = Exploration.cartographerAt(S.world, S.player.position.x, S.player.position.z);
    if (!cart) { toast(t('panel.map.needSite'), 2400); SFX.play('ui_cancel', { vol: 0.45 }); return false; }
    const parsed = contRaw === null || contRaw === undefined || contRaw === '' ? NaN : Number(contRaw);
    const cidx = kind === 'atlas' ? -1 : (Number.isFinite(parsed) && parsed >= 0 ? parsed : cart.continent);
    const res = Exploration.buy(S.exp, kind, cidx);
    if (!res.ok) {
      SFX.play('ui_cancel', { vol: 0.45 });
      if (res.reason === 'coins') toast(t('panel.map.notEnough', { have: res.coins, price: res.cost }), 2400);
      else if (res.reason === 'owned') toast(t(kind === 'atlas' ? 'panel.map.atlasOwned' : 'panel.map.chartOwned', {
        continent: S.world.continents[cidx] ? S.world.continents[cidx].name : ''
      }), 2200);
      return false;
    }
    const cname = cidx >= 0 && S.world.continents[cidx] ? S.world.continents[cidx].name : '';
    toast(t(kind === 'atlas' ? 'toast.atlasBought' : 'toast.chartBought', { continent: cname }), 2800);
    SFX.play('ui_confirm', { vol: 0.55 });
    S.mapDirty = true;
    persist();
    buildWorldMap();
    return true;
  }

  function fastTravelTo(wpId) {
    if (!S.world || !S.player || !S.ready || !wpId) return false;
    const A = finishSiteScan();
    const wp = A.markers.find((m) => m.wpId === wpId && m.waypoint);
    if (!wp || !S.waypoints || S.waypoints.indexOf(wpId) < 0) return false;
    const p = S.player.position;
    const danger = S.enemies.some((e) => {
      if (e.dead || !e.root) return false;
      const q = e.root.getPosition();
      return tdist(p.x, p.z, q.x, q.z) < 14;
    });
    if (danger) { toast(t('toast.travelBlocked'), 2400); SFX.play('ui_cancel', { vol: 0.5 }); return false; }
    // stream the destination first so its colliders exist, then step off the stone
    const wx = wp.wpX == null ? wp.x : wp.wpX, wz = wp.wpZ == null ? wp.z : wp.wpZ;
    const previousPosition = { x: p.x, y: p.y, z: p.z };
    const velocity = S.player.velocity;
    const previousVelocity = { x: velocity.x, y: velocity.y, z: velocity.z };
    S.player.position.x = wx; S.player.position.z = wz;
    S.player.position.y = S.world.height(wx, wz) + 0.05;
    S.player.velocity.x = 0; S.player.velocity.y = 0; S.player.velocity.z = 0;
    streamNow();
    const spot = Exploration.travelSpot(wx, wz, (tx, tz) => {
      const gy = S.world.height(tx, tz);
      if (gy < S.world.waterLevel + 0.05) return false;
      if (S.world.surface(tx, tz) === 'water') return false;
      return !S.player.blockedByCollider(tx, tz, gy);
    });
    if (!spot) {
      Object.assign(p, previousPosition);
      Object.assign(velocity, previousVelocity);
      streamNow();
      toast(t('toast.travelBlocked'), 2400);
      return false;
    }
    const tx = spot.x, tz = spot.z;
    S.player.position.x = tx; S.player.position.z = tz;
    S.player.position.y = S.player.groundAt(tx, tz) + 0.05;
    S.player.velocity.x = 0; S.player.velocity.y = 0; S.player.velocity.z = 0;
    S.player.swimming = false; S.player.wading = false; S.player.grounded = true; S.wasSwimming = false;
    S.flight = null;
    S.attackT = 0; S.swing = null; S.attackKick++;
    streamNow();
    if (S.exp) Exploration.touch(S.exp, tx, tz, Exploration.TOUCH_RADIUS);
    S.lastPlace = ''; S.lastRegion = '';
    S.mapDirty = true;
    if (S.panel === 'map') closePanel();
    toast(t('toast.travel', { place: wp.label }), 3000);
    SFX.play('discover', { vol: 0.4, rate: 0.95 });
    persist();
    return true;
  }

  function updateHudLabels() {
    if (!S.world || !S.player) return;
    const p = S.player.position;
    const w = S.world;
    // walking uncovers the world map a little at a time
    if (S.exp) {
      const added = Exploration.touch(S.exp, p.x, p.z, Exploration.TOUCH_RADIUS);
      if (added) {
        S.mapDirty = true;
        if (S.panel === 'map') buildWorldMap();
      }
    }
    const region = w.regionAt(p.x, p.z);
    const homeBiome = tdist(p.x, p.z, 0, 0) < 3500;
    const hs = w.nearestHamlet(p.x, p.z);
    const inHamlet = hs && tdist(p.x, p.z, hs.x, hs.z) < hs.radius + 6;
    const rs = w.nearestRuin(p.x, p.z);
    const nearRuin = rs && tdist(p.x, p.z, rs.x, rs.z) < rs.radius + 9;
    const inTown = tdist(p.x, p.z, 0, 0) < w.town.radius + 4;
    const site = w.siteAt ? w.siteAt(p.x, p.z, 2) : null;
    const inSite = site && !site.home ? site : null;
    const placeKey = inTown ? w.town.name : inSite ? inSite.name : inHamlet ? hs.name : nearRuin ? rs.name : region.name;
    const placeLabel = inTown ? I.L('biome.town', w.town.name) : placeKey;
    if (placeLabel !== S.labels.place) {
      S.labels.place = placeLabel;
      const placeEl = $('placeName');
      if (placeEl) placeEl.textContent = placeLabel;
    }

    // biome + surface (for the environment-sensitive spells)
    const biome = w.biomeAt(p.x, p.z);
    const surf = w.surface(p.x, p.z);
    const biomeLabel = biome
      ? (homeBiome ? I.L('biome.' + biome.id, biome.label) : I.L('gbiome.' + biome.id, biome.label))
      : '';
    const where = biomeLabel + ' · ' + t('surface.' + surf, surf);
    if (where !== S.labels.where) {
      S.labels.where = where;
      const whereEl = $('where');
      if (whereEl) whereEl.textContent = where;
    }
    if (biome && biome.id && S.stats.biomes.indexOf(biome.id) < 0) S.stats.biomes.push(biome.id);

    // gentle pointer toward the nearest place of interest (wrapped distance)
    let hint = '';
    let best = null, bestD = 1e9;
    for (const m of w.markers) {
      if (m.kind === 'town' && tdist(m.x, m.z, 0, 0) < 5) continue;   // Hollowmere itself
      const d = tdist(p.x, p.z, m.x, m.z);
      if (d < bestD) { bestD = d; best = m; }
    }
    if (best && bestD > 18) {
      const bx = deltaX(p.x, best.x), bz = deltaZ(p.z, best.z);
      const bearing = Math.atan2(bx, -bz) * 180 / Math.PI;
      const rel = ((bearing - S.yaw + 540) % 360) - 180;
      const arrow = Math.abs(rel) < 25 ? '▲' : Math.abs(rel) > 155 ? '▼' : rel > 0 ? '▶' : '◀';
      const kind = best.kind === 'ruins' ? 'ruin' : (best.kind === 'hamlet' || best.kind === 'village') ? 'hamlet' : 'site';
      hint = arrow + ' ' + best.label + ' · ' + Math.round(bestD) + ' m ' + t('hint.' + kind, kind);
    }
    if (hint !== S.labels.hint) {
      S.labels.hint = hint;
      const hintEl = $('hint');
      if (hintEl) hintEl.textContent = hint;
    }

    if (region.name !== S.lastRegion) {
      S.lastRegion = region.name;
      if (region.kind !== 'ocean' && !S.discovered.has(region.name)) {
        S.discovered.add(region.name);
        toast(t('toast.newLand', { region: region.name }), 3200);
        addPoints(2);
        persist();
        buildTree();
      }
    }
    if (placeKey !== S.lastPlace) {
      const first = !S.discovered.has(placeKey);
      S.lastPlace = placeKey;
      if (first && placeKey !== region.name) {
        S.discovered.add(placeKey);
        toast(t('toast.discovered', { place: placeLabel }), 3200);
        addPoints(2);
        persist();
        buildTree();
      }
      S.mapDirty = true;
    }

    // stepping into an inhabited settlement's waypoint marker kindles it
    if (S.waypoints) {
      for (const m of w.markers) {
        if (!m.waypoint || !m.wpId) continue;
        if (S.waypoints.indexOf(m.wpId) >= 0) continue;
        if (tdist(p.x, p.z, m.x, m.z) > m.radius + 2) continue;
        S.waypoints.push(m.wpId);
        addPoints(3);
        toast(t('toast.waypoint', { place: m.label }), 3400);
        SFX.play('discover', { vol: 0.4, rate: 1.05 });
        persist();
        buildTree();
        S.mapDirty = true;
      }
    }

    // crossing into the Demon Realm
    const cont = w.continentAt ? w.continentAt(p.x, p.z) : null;
    if (cont) {
      if (cont.demon && !S.inDemon) {
        S.inDemon = true;
        toast(t('toast.demonRealm'), 4800);
        SFX.play('discover', { vol: 0.45, rate: 0.8 });
      } else if (!cont.demon && S.inDemon) S.inDemon = false;
    }
  }

  // ------------------------------------------------------------------ progression ui
  function progReason(reason) {
    const s = String(reason || '');
    if (s === 'Unknown node.' || s === 'Already learned.') return t('panel.tree.already');
    if (s === 'Not enough points.') return t('panel.tree.noPoints');
    const m = /^Requires (.+)\.$/.exec(s);
    if (m) {
      const P = VaelwynProgression;
      const node = Object.keys(P.NODES).map((k) => P.NODES[k]).find((n) => n.name === m[1]);
      return t('panel.tree.requires', { name: node ? tr.node(node) : m[1] });
    }
    return s || t('panel.tree.cannot');
  }

  function buildTree() {
    const list = $('branchList');
    const P = VaelwynProgression;
    const state = S.progress;
    if (!list || !P || !state) return;
    recomputeMods();
    const byBranch = P.byBranch();
    const calling = P.callingOf(state);
    const grown = P.classOf(state);
    const race = P.raceById[state.race] || P.RACES[0];

    // header: race, calling and the class grown from the path so far
    const raceEl = $('treeRace');
    if (raceEl) {
      raceEl.innerHTML = '<span class="treeSigil" style="--tint:' + race.colour + '">' + race.sigil + '</span>' +
        '<span><b>' + esc(tr.race(race) + ', ' + tr.cls(calling)) + '</b><small>' + esc(tr.epithet(race) +
        (grown.id !== calling.id ? ' · ' + t('panel.tree.become', { name: tr.cls(grown) }) : ' · ' + tr.role(calling))) + '</small></span>';
    }

    // the calling is chosen here, mid-journey, once. The class still grows
    // from the branches walked after that.
    const box = $('callingBox');
    if (box) {
      if (!state.cls) {
        let html = '<h3>' + esc(t('panel.tree.callingTitle')) + '</h3><p>' + esc(t('panel.tree.callingLead')) + '</p><div class="callingGrid">';
        for (const c of P.CLASSES) {
          if (c.id === 'wanderer') continue;
          const startNode = c.start && c.start[0] ? P.NODES[c.start[0]] : null;
          html += '<button type="button" class="callCard" data-call="' + c.id + '" style="--tint:' + c.colour + '">' +
            '<b><i>' + c.sigil + '</i>' + esc(tr.cls(c)) + '</b>' +
            '<small>' + esc(tr.role(c)) + '</small>' +
            '<span>' + esc(tr.clsBlurb(c)) + '</span>' +
            (startNode ? '<em>' + esc(t('panel.tree.begins', { name: tr.node(startNode) })) + '</em>' : '') +
            '</button>';
        }
        html += '</div><p style="margin:9px 0 0"><button type="button" class="mc-btn small" data-call="wanderer">' +
          esc(t('panel.tree.stayUnbound')) + '</button></p>';
        box.innerHTML = html;
        box.querySelectorAll('[data-call]').forEach((b) => { b.onclick = () => takeCalling(b.dataset.call); });
      } else {
        box.innerHTML = '<p class="calledNote">' + esc(t('panel.tree.calledAs', { name: tr.cls(calling) })) + ' · ' +
          esc(t('panel.tree.calledNote')) + '</p>';
      }
    }

    list.innerHTML = '';
    for (const key of Object.keys(P.BRANCHES)) {
      const b = P.BRANCHES[key];
      const col = document.createElement('div');
      col.className = 'branch';
      col.dataset.branch = key;
      col.innerHTML = '<h4 style="color:' + b.colour + '"><span>' + esc(tr.branch(b, key)) + '</span><i id="bp-' + key + '"></i></h4>';
      for (const node of byBranch[key]) {
        const owned = !!state.allocated[node.id];
        const can = !owned && P.canAllocate(state, node.id).ok;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.node = node.id;
        btn.className = 'node ' + (owned ? 'owned' : can ? 'avail' : 'locked') + (node.crossover ? ' cross' : '');
        btn.innerHTML = '<b>' + esc(tr.node(node)) + '</b><small>' + node.cost + ' ' +
          esc(t(node.cost > 1 ? 'panel.tree.pts' : 'panel.tree.pt')) +
          (node.crossover ? ' · ' + esc(t('panel.tree.cross')) : '') + '</small>';
        btn.title = tr.nodeBlurb(node);
        btn.onclick = () => {
          if (owned) return;
          const r = P.allocate(state, node.id);
          if (!r.ok) { toast(progReason(r.reason), 1800); SFX.play('magic_fail', { vol: 0.4 }); return; }
          recomputeMods();
          S.caster.health = Math.min(S.caster.health, S.mods.maxHealth);
          S.caster.mana = Math.min(S.caster.mana, S.mods.maxMana);
          SFX.play('ui_confirm', { vol: 0.55 });
          checkAchievements();
          persist();
          buildTree();
          refreshHud(true);
        };
        col.appendChild(btn);
      }
      list.appendChild(col);
    }

    const pts = P.branchPoints(state);
    for (const key of Object.keys(P.BRANCHES)) {
      const el = $('bp-' + key);
      if (el) {
        el.textContent = pts[key] || '';
        el.style.background = P.BRANCHES[key].colour;
      }
    }
    setText('treePoints', t(state.points === 1 ? 'panel.tree.pointsOne' : 'panel.tree.pointsMany', { n: state.points }));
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
    if (!obj) { toast(t('toast.nothingToMove'), 1600); return; }
    S.editing = {
      obj,
      start: { x: obj.x, y: obj.y, z: obj.z, rotation: obj.rotation || 0, disabled: !!obj.disabled },
      live: { x: obj.x, y: obj.y, z: obj.z, rotation: obj.rotation || 0 },
      entity: S.render.objectEntity(obj.id),
      ghost: null
    };
    document.exitPointerLock && document.exitPointerLock();
    $('editbar').classList.add('on');
    setText('editName', obj.id);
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
    SFX.play('ui_select', { vol: 0.5 });
    toast(t('toast.editing', { id: obj.id }), 4200);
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
    if (e.code === 'KeyQ') { ed.live.rotation = (ed.live.rotation + 15) % 360; SFX.play('roll_tick', { vol: 0.3, rate: 1.2 }); }
    if (e.code === 'KeyE') { ed.live.rotation = (ed.live.rotation + 345) % 360; SFX.play('roll_tick', { vol: 0.3, rate: 1.2 }); }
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
    SFX.play('ui_confirm', { vol: 0.6 });
    toast(t('toast.editSaved', { id: ed.obj.id }), 2600);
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
      // when saving from the title before a world exists, keep the stored road
      // state (position, vitals, spell) from the last session intact
      let prev = null;
      try { prev = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { prev = null; }
      const pp = S.player && S.player.position;
      const live = !!pp && !!S.world;
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        seed: cfg.seed,
        worldGeneration: live ? 2 : (prev && prev.worldGeneration) || null,
        overrides: S.overrides,
        progress: S.progress,
        race: (S.progress && S.progress.race) || S.look.race,
        cls: S.progress ? S.progress.cls : null,
        name: (S.progress && S.progress.name) || S.charName || '',
        discovered: Array.from(S.discovered || []),
        waypoints: Array.from(S.waypoints || []),
        exploration: Exploration.serialize(S.exp),
        customMarkers: VaelwynMap.sanitizeMarkers(S.customMarkers || [], Exploration.HALF),
        navTarget: VaelwynMap.sanitizeTarget(S.navTarget),
        look: S.look,
        stats: S.stats,
        earned: S.earned || 0,
        player: live ? {
          x: +pp.x.toFixed(3), z: +pp.z.toFixed(3),
          yaw: +S.yaw.toFixed(2), pitch: +S.pitch.toFixed(2), mode: S.mode
        } : (prev && prev.player) || null,
        vitals: live ? {
          hp: Math.round(S.caster.health * 10) / 10,
          mana: Math.round(S.caster.mana * 10) / 10
        } : (prev && prev.vitals) || null,
        ui: live ? { learned: S.learned, sealedDoors: Array.from(S.sealedDoors), dropped: S.dropped.map(({id,x,z}) => ({id,x,z})), openDoors: Array.from(S.openDoors).filter(id => !S.npcDoors.has(id)), binds: S.binds, style: S.bookStyle, colour: S.bookColour, items: S.items } : (prev && prev.ui),
        spell: live ? {
          recipes: S.wovenList.map(sp => sp.derivedFrom),
          wovenFrom: S.woven && Array.isArray(S.woven.derivedFrom) ? S.woven.derivedFrom.slice(0, 2) : null,
          active: S.active
        } : (prev && prev.spell) || null
      }));
      S.savedAt = Date.now();
      return true;
    } catch (e) { return false; /* storage may be unavailable */ }
  }

  // Quiet autosaves used to be invisible; a small chip under the minimap
  // acknowledges each one for a moment without interrupting play.
  let saveChipTimer = 0;
  function markSaved() {
    const chip = $('saveChip');
    if (!chip) return;
    chip.classList.add('on');
    clearTimeout(saveChipTimer);
    saveChipTimer = setTimeout(() => chip.classList.remove('on'), 1700);
  }

  function saveWorld() {
    const ok = persist();
    if (ok) markSaved();
    SFX.play('ui_confirm', { vol: 0.6 });
    toast(t('toast.saved'), 1800);
  }

  async function rebuildRegion() {
    if (!S.world || !S.render || !S.render.refresh) { await buildRegion(); refreshHud(true); return; }
    // overrides only change local objects: rebuild the streamed chunks in place
    S.world.reload();
    S.render.refresh();
    if (S.player) {
      const ground = S.world.height(S.player.position.x, S.player.position.z) + 0.02;
      if (S.player.position.y < ground) S.player.position.y = ground;
    }
    syncStream();
    S.mapDirty = true;
    refreshHud(true);
  }

  // ------------------------------------------------------------------ go
  initInput();
  initMenu();
  window.addEventListener('beforeunload', () => { try { persist(); } catch (e) {} });
  boot().catch((e) => {
    console.error(e);
    const note = $('loadnote');
    if (note) note.textContent = t('load.failed', { msg: (e && e.message) || e });
    window.vaelwynError = String((e && e.message) || e);
  });
})();
