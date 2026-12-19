/*
 * Vaelwyn spellcraft.
 * Engine-independent: no pc.* here, so node tests and the browser use the same rules.
 *
 * A spell is data: { element, form, power, cost, status }. New spells are additions
 * to SPELLS; new combinations are additions to FUSIONS / RECIPES; environmental
 * behaviour is a REACTIONS table row. Utility effects are handled by the world.
 */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./frieren-spells') : root.VaelwynFrieren);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynMagic = api;
})(typeof globalThis === 'object' ? globalThis : this, function (frieren) {
  'use strict';

  const ELEMENTS = {
    fire: { name: 'Fire', colour: [1.0, 0.45, 0.12], damage: 1.0, key: 'ember' },
    wind: { name: 'Wind', colour: [0.72, 0.93, 0.86], damage: 0.55, key: 'gust' },
    water: { name: 'Water', colour: [0.35, 0.66, 0.95], damage: 0.7, key: 'tide' },
    earth: { name: 'Earth', colour: [0.62, 0.48, 0.32], damage: 0.9, key: 'stone' },
    plant: { name: 'Growth', colour: [0.45, 0.85, 0.4], damage: 0.45, key: 'bloom' },
    light: { name: 'Light', colour: [1.0, 0.96, 0.7], damage: 0.4, key: 'gleam' },
    arcane: { name: 'Arcane', colour: [0.72, 0.55, 1.0], damage: 0.8, key: 'rune' },
    storm: { name: 'Storm', colour: [0.78, 0.84, 1.0], damage: 0.85, key: 'thunder', sfx: 'wind' }
  };

  // How a spell reaches the world. Higher priority wins when two spells fuse.
  const FORMS = {
    self: { name: 'Aura', priority: 1, cost: 0.8 },
    flight: { name: 'Flight', priority: 2, cost: 0.9 },
    projectile: { name: 'Bolt', priority: 3, cost: 1.0 },
    tether: { name: 'Tether', priority: 4, cost: 1.1 },
    cone: { name: 'Cone', priority: 5, cost: 1.15 },
    beam: { name: 'Beam', priority: 6, cost: 1.35 },
    field: { name: 'Field', priority: 7, cost: 1.25 },
    pulse: { name: 'Pulse', priority: 8, cost: 1.3 }
  };

  const STATUS = {
    burn: { name: 'Burning', duration: 4, dps: 4 },
    chill: { name: 'Chilled', duration: 4, slow: 0.45 },
    wet: { name: 'Soaked', duration: 6, slow: 0.1 },
    entangle: { name: 'Entangled', duration: 3.5, speed: 0 },
    scorch: { name: 'Scorched', duration: 6, dps: 1 },
    bloom: { name: 'Blooming', duration: 20, heal: 1 }
  };

  // The starting grimoire. cost/power are relative units, tuned so a full pool
  // casts ~6 basics or ~2 fused spells.
  const SPELLS = {
    ember: {
      name: 'Ember', element: 'fire', form: 'projectile', cost: 7, power: 14,
      radius: 1.1, range: 34, description: 'A snapping spark. Lights dry grass.'
    },
    fireball: {
      name: 'Fireball', element: 'fire', form: 'projectile', cost: 16, power: 34,
      radius: 3.2, range: 40, status: 'burn', description: 'A rolling ball of flame that bursts on impact.'
    },
    gust: {
      name: 'Wind Gust', element: 'wind', form: 'cone', cost: 6, power: 8,
      radius: 7, range: 12, push: 6, description: 'A shove of air. Scatters embers, feeds flame, pushes foes.'
    },
    frostshard: {
      name: 'Frost Shard', element: 'water', form: 'projectile', cost: 11, power: 16,
      radius: 1.6, range: 30, status: 'chill', description: 'A needle of cold. Freezes still water.'
    },
    stoneskin: {
      name: 'Stone Skin', element: 'earth', form: 'self', cost: 14, power: 0,
      radius: 0, range: 0, duration: 12, armour: 0.35, description: 'Hardens the caster\'s skin against blows.'
    },
    growth: {
      name: 'Flower Growth', element: 'plant', form: 'field', cost: 9, power: 2,
      radius: 4.5, range: 16, duration: 20, status: 'bloom', description: 'Coaxes flowers and grass from soil or mud.'
    },
    vinebind: {
      name: 'Plant Manipulation', element: 'plant', form: 'tether', cost: 12, power: 9,
      radius: 2.2, range: 20, duration: 3.5, status: 'entangle', description: 'Whips nearby plants into a binding hold.'
    },
    gleam: {
      name: 'Gleam', element: 'light', form: 'pulse', cost: 5, power: 0,
      radius: 14, range: 0, duration: 25, light: true, description: 'A drifting lamp of light for caves and night roads.'
    },
    runeward: {
      name: 'Rune Ward', element: 'arcane', form: 'self', cost: 18, power: 0,
      radius: 0, range: 0, duration: 10, armour: 0.25, description: 'A humming ward that turns aside magic.'
    },
    blink: {
      name: 'Waystep', element: 'arcane', form: 'self', cost: 10, power: 0,
      radius: 0, range: 14, duration: 0, teleport: 14, description: 'Step through a seam in space.'
    },

    // --- spells drawn from Frieren: Beyond Journey's End -------------------
    // (names and effects are a fan tribute; numbers are tuned to Vaelwyn's own
    // mana pool and damage curve)
    zoltraak: {
      name: 'Zoltraak', element: 'arcane', form: 'beam', cost: 18, power: 44,
      radius: 1.2, range: 30,
      description: 'Offensive magic: a piercing lance of concentrated mana, the foundation of modern battle magic.'
    },
    flight: {
      name: 'Wind Flight', element: 'wind', form: 'flight', cost: 12, power: 0,
      radius: 0, range: 0, duration: 14, flight: 14,
      description: 'Ride the wind: Space climbs, Ctrl or C dives, Shift soars swiftly. Lasts 14 seconds and drinks 2.4 mana a second. Cast again to land.'
    },
    vollzanbel: {
      name: 'Vollzanbel', element: 'fire', form: 'cone', cost: 22, power: 42,
      radius: 5.2, range: 17, status: 'burn',
      description: 'Hellfire summoned in a wide blast that engulfs everything before the caster.'
    },
    judradjim: {
      name: 'Judradjim', element: 'storm', form: 'projectile', cost: 20, power: 14,
      radius: 1.8, range: 34, volley: 5, chain: 2, speed: 48, noGravity: true,
      description: 'Destructive lightning: a fan of bolts that leaps from foe to foe.'
    },
    jilwer: {
      name: 'Jilwer', element: 'wind', form: 'self', cost: 8, power: 0,
      radius: 0, range: 0, duration: 9, haste: 1.6,
      description: 'High-speed movement magic: the wind carries your stride, quickening you for 9 seconds.'
    }
  };

  const STARTER_IDS = Object.keys(SPELLS);
  const LEARNABLE = frieren || {};
  Object.assign(SPELLS, LEARNABLE);
  function knownSpells(learned, testing = false) {
    return STARTER_IDS.concat(Object.keys(LEARNABLE).filter(id => testing || (learned || []).includes(id)));
  }

  // Authored, order-independent combinations. These are the named spells.
  const RECIPES = [
    {
      of: ['fireball', 'gust'], id: 'flamethrower', name: 'Flamethrower',
      form: 'beam', element: 'fire', cost: 26, power: 58, radius: 2.6, range: 14,
      status: 'burn', duration: 0.4,
      description: 'Sustained cone of fire. Burns everything it touches and sets grass alight.'
    },
    {
      of: ['growth', 'vinebind'], id: 'thornvines', name: 'Thorned Vines',
      form: 'field', element: 'plant', cost: 30, power: 34, radius: 6, range: 18,
      status: 'entangle', duration: 5,
      description: 'A choking thicket of thorned vines. Immobilises and bleeds anything inside.'
    },
    {
      of: ['fireball', 'frostshard'], id: 'steamburst', name: 'Steam Burst',
      form: 'pulse', element: 'water', cost: 26, power: 40, radius: 5.5, range: 6,
      status: 'wet', duration: 3,
      description: 'Fire and ice collapse into scalding vapour that blinds and soaks.'
    },
    {
      of: ['gust', 'frostshard'], id: 'sleet', name: 'Sleet', cost: 20, power: 26,
      form: 'cone', element: 'water', radius: 8, range: 14, status: 'chill', duration: 4,
      description: 'Freezing wind that slicks stone and chills limbs.'
    },
    {
      of: ['stoneskin', 'fireball'], id: 'magmaarmour', name: 'Magma Armour',
      form: 'self', element: 'earth', cost: 28, power: 0, armour: 0.45, duration: 10,
      status: 'burn', radius: 3,
      description: 'Cracked rock bleeding heat. Armoured, and sears anything that closes in.'
    },
    {
      of: ['gleam', 'growth'], id: 'sunfield', name: 'Sunlit Field',
      form: 'field', element: 'light', cost: 18, power: 4, radius: 9, range: 12,
      duration: 25, status: 'bloom',
      description: 'Daylight pooled on the ground; plants surge and wounds close slowly.'
    },
    {
      of: ['ember', 'gust'], id: 'emberswarm', name: 'Ember Swarm',
      form: 'cone', element: 'fire', cost: 12, power: 20, radius: 6, range: 10, status: 'burn',
      description: 'A cloud of sparks thrown on the wind. Cheap, wide, sets things alight.'
    },
    {
      of: ['blink', 'gleam'], id: 'lanternstep', name: 'Lantern Step',
      form: 'self', element: 'light', cost: 13, power: 0, teleport: 12, duration: 6,
      description: 'Blink, leaving a light where you stood and arriving wreathed in it.'
    },
    {
      of: ['flight', 'gust'], id: 'waldgose', name: 'Waldgose',
      form: 'cone', element: 'wind', cost: 22, power: 30, radius: 7, range: 18, push: 9, duration: 4,
      description: 'Tornado winds: a howling vortex that tears across the ground and hurls foes back.'
    },
    {
      of: ['flight', 'vollzanbel'], id: 'daosdorg', name: 'Daosdorg',
      form: 'cone', element: 'fire', cost: 30, power: 52, radius: 6, range: 19, status: 'burn',
      description: 'Wind becomes hellfire: the gale ignites into a rolling blaze.'
    },
    {
      of: ['flight', 'frostshard'], id: 'nephtear', name: 'Nephtear',
      form: 'projectile', element: 'water', cost: 18, power: 14, radius: 1.6, range: 32,
      status: 'chill', volley: 4, pierce: 3, speed: 40, noGravity: true,
      description: 'Arrows of ice: a volley of frozen spears that pierces through foes.'
    },
    {
      of: ['gleam', 'fireball'], id: 'catastravia', name: 'Catastravia',
      form: 'projectile', element: 'light', cost: 24, power: 20, radius: 2.8, range: 38,
      volley: 3, speed: 38, noGravity: true,
      description: 'Lights of judgement: arrows of light loosed in a spread, each bursting where it lands.'
    },
    {
      of: ['vinebind', 'runeward'], id: 'sorganeil', name: 'Sorganeil',
      form: 'tether', element: 'arcane', cost: 18, power: 12, radius: 2.4, range: 20,
      duration: 4, status: 'entangle',
      description: 'A binding gaze: ribbons of force seize a foe and hold it where it stands.'
    }
  ];

  // Generic fusions: any two spells of these elements combine without an authored recipe.
  const FUSIONS = {
    'fire+wind': { element: 'fire', name: 'Flame', form: 'cone', status: 'burn', mult: 1.15 },
    'fire+water': { element: 'water', name: 'Steam', form: 'pulse', status: 'wet', mult: 1.1 },
    'fire+earth': { element: 'earth', name: 'Magma', form: 'projectile', status: 'burn', mult: 1.2 },
    'fire+plant': { element: 'fire', name: 'Wildfire', form: 'field', status: 'burn', mult: 1.1 },
    'fire+light': { element: 'light', name: 'Radiance', form: 'beam', status: 'scorch', mult: 1.05 },
    'fire+arcane': { element: 'arcane', name: 'Spellflame', form: 'projectile', status: 'burn', mult: 1.15 },
    'wind+water': { element: 'water', name: 'Rime', form: 'cone', status: 'chill', mult: 1.0 },
    'wind+earth': { element: 'earth', name: 'Sandstorm', form: 'field', status: null, mult: 1.0 },
    'wind+plant': { element: 'plant', name: 'Seedstorm', form: 'cone', status: 'entangle', mult: 1.0 },
    'wind+light': { element: 'light', name: 'Glimmer', form: 'pulse', status: null, mult: 1.0 },
    'wind+arcane': { element: 'arcane', name: 'Gale Rune', form: 'cone', status: null, mult: 1.05 },
    'water+earth': { element: 'earth', name: 'Mud', form: 'field', status: 'wet', mult: 1.0 },
    'water+plant': { element: 'plant', name: 'Bloom', form: 'field', status: 'bloom', mult: 1.0 },
    'water+light': { element: 'light', name: 'Mistlight', form: 'pulse', status: 'wet', mult: 1.0 },
    'water+arcane': { element: 'arcane', name: 'Tide Sigil', form: 'projectile', status: 'chill', mult: 1.05 },
    'earth+plant': { element: 'plant', name: 'Bramble', form: 'tether', status: 'entangle', mult: 1.05 },
    'earth+light': { element: 'light', name: 'Sunstone', form: 'self', status: null, mult: 1.0 },
    'earth+arcane': { element: 'arcane', name: 'Wardstone', form: 'self', status: null, mult: 1.1 },
    'plant+light': { element: 'light', name: 'Verdance', form: 'field', status: 'bloom', mult: 1.0 },
    'plant+arcane': { element: 'plant', name: 'Wyrding', form: 'tether', status: 'entangle', mult: 1.05 },
    'light+arcane': { element: 'arcane', name: 'Aether', form: 'pulse', status: null, mult: 1.1 },
    'arcane+storm': { element: 'storm', name: 'Thunder Rune', form: 'beam', status: 'scorch', mult: 1.1 },
    'earth+storm': { element: 'storm', name: 'Shardstorm', form: 'cone', status: null, mult: 1.05 },
    'fire+storm': { element: 'storm', name: 'Thunderfire', form: 'projectile', status: 'burn', mult: 1.1 },
    'light+storm': { element: 'storm', name: 'Starlight Bolt', form: 'pulse', status: null, mult: 1.05 },
    'plant+storm': { element: 'storm', name: 'Stormseed', form: 'tether', status: 'entangle', mult: 1.0 },
    'storm+water': { element: 'storm', name: 'Tempest', form: 'cone', status: 'wet', mult: 1.05 },
    'storm+wind': { element: 'storm', name: 'Gale Storm', form: 'cone', status: null, mult: 1.1 }
  };

  // spell element x world surface -> world reaction. `surface` matches world.surface().
  const REACTIONS = [
    { element: 'fire', surface: 'organic', kind: 'ignite', label: 'The grass catches', radius: 3 },
    { element: 'fire', surface: 'water', kind: 'steam', label: 'A sheet of steam rises', radius: 4 },
    { element: 'fire', surface: 'stone', kind: 'scorch', label: 'The stones blacken' },
    { element: 'fire', surface: 'mud', kind: 'dry', label: 'The mud hardens and cracks' },
    { element: 'water', surface: 'water', kind: 'ripple', label: 'The water answers' },
    { element: 'water', surface: 'stone', kind: 'slick', label: 'The stone turns slick' },
    { element: 'water', surface: 'organic', kind: 'soak', label: 'The soil darkens with water' },
    { element: 'plant', surface: 'organic', kind: 'bloom', label: 'Flowers push up through the grass' },
    { element: 'plant', surface: 'mud', kind: 'bloom', label: 'Reeds and lilies unfurl' },
    { element: 'plant', surface: 'stone', kind: 'crack', label: 'Roots pry at the paving' },
    { element: 'earth', surface: 'mud', kind: 'set', label: 'The mud sets like clay' },
    { element: 'earth', surface: 'organic', kind: 'raise', label: 'A low mound of soil rises' },
    { element: 'wind', surface: 'organic', kind: 'sway', label: 'The grass bows in a wave' },
    { element: 'wind', surface: 'water', kind: 'ripple', label: 'The river shivers' },
    { element: 'light', surface: 'stone', kind: 'gleam', label: 'The stone catches the light' },
    { element: 'light', surface: 'organic', kind: 'bloom', label: 'Pale flowers open in the light' }
  ];

  function key(a, b) {
    return [a, b].sort().join('+');
  }

  function statusFrom(id) {
    if (!id || !STATUS[id]) return null;
    return { id: id, name: STATUS[id].name, duration: STATUS[id].duration };
  }

  function findRecipe(a, b) {
    const set = [a, b].sort().join('+');
    return RECIPES.find((r) => r.of.slice().sort().join('+') === set) || null;
  }

  function spellsOf() {
    return Object.keys(SPELLS);
  }

  /*
   * Combine two grimoire spells. Returns a derived spell object that behaves like
   * a normal spell, so the caster code never has to know about combinations.
   */
  function combine(aId, bId) {
    const a = SPELLS[aId];
    const b = SPELLS[bId];
    if (!a || !b) return { ok: false, reason: 'Unknown spell.' };
    if (aId !== bId && (a.effect || b.effect)) return { ok: false, reason: 'Utility workings cannot be woven.' };
    if (aId === bId) {
      return {
        ok: true,
        spell: Object.assign({}, a, {
          id: aId + '~empowered',
          name: 'Empowered ' + a.name,
          cost: Math.round(a.cost * 1.7),
          power: Math.round(a.power * 1.55),
          radius: (a.radius || 0) * 1.15,
          // doubled travel workings hold longer and bite harder
          duration: a.flight ? Math.round((a.duration || a.flight) * 1.5) : a.duration,
          flight: a.flight ? Math.round(a.flight * 1.5) : a.flight,
          haste: a.haste ? Math.round((a.haste + 0.25) * 100) / 100 : a.haste,
          derivedFrom: [aId, aId]
        })
      };
    }

    const authored = findRecipe(aId, bId);
    if (authored) {
      const spell = {
        id: authored.id,
        name: authored.name,
        element: authored.element || a.element,
        form: authored.form || a.form,
        cost: authored.cost,
        power: authored.power,
        radius: authored.radius || Math.max(a.radius || 0, b.radius || 0),
        range: authored.range || Math.max(a.range || 0, b.range || 0),
        duration: authored.duration || 0,
        status: statusFrom(authored.status),
        armour: authored.armour || 0,
        teleport: authored.teleport || 0,
        description: authored.description,
        recipe: true,
        derivedFrom: [aId, bId]
      };
      // optional behaviour flags authored on the recipe (flight, haste, push, volley, chain...)
      for (const k of ['flight', 'haste', 'push', 'volley', 'chain', 'speed', 'noGravity', 'pierce', 'light']) {
        if (authored[k] !== undefined) spell[k] = authored[k];
      }
      return { ok: true, spell };
    }

    const pair = [a.element, b.element].sort().join('+');
    const fusion = FUSIONS[pair] || {
      element: a.element,
      name: ELEMENTS[a.element].name,
      form: a.form,
      status: null,
      mult: 0.9
    };

    const form = FORMS[fusion.form].priority >= FORMS[a.form].priority &&
      FORMS[fusion.form].priority >= FORMS[b.form].priority
      ? fusion.form
      : [a, b].sort((x, y) => FORMS[y.form].priority - FORMS[x.form].priority)[0].form;

    const formCost = FORMS[form].cost;
    const cost = Math.round((a.cost + b.cost) * 0.62 * formCost);
    const power = Math.round((a.power + b.power) * fusion.mult);

    return {
      ok: true,
      spell: {
        id: [aId, bId].sort().join('+') + ':' + form,
        name: fusion.name + ' ' + FORMS[form].name,
        element: fusion.element,
        form,
        cost,
        power,
        radius: Math.max(a.radius || 0, b.radius || 0) * 1.15,
        range: Math.max(a.range || 0, b.range || 0) * 1.05,
        duration: Math.max(a.duration || 0, b.duration || 0),
        status: statusFrom(fusion.status),
        armour: Math.max(a.armour || 0, b.armour || 0),
        teleport: Math.max(a.teleport || 0, b.teleport || 0),
        // a working woven with a travel or wind spell still carries its gift
        flight: Math.max(a.flight || 0, b.flight || 0),
        haste: Math.max(a.haste || 0, b.haste || 0),
        push: Math.max(a.push || 0, b.push || 0),
        recipe: false,
        derivedFrom: [aId, bId]
      }
    };
  }

  // Every possible combination, for the grimoire UI.
  function combinations() {
    const ids = spellsOf();
    const out = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i; j < ids.length; j++) {
        const r = combine(ids[i], ids[j]);
        if (r.ok) out.push({ a: ids[i], b: ids[j], spell: r.spell });
      }
    }
    return out;
  }

  // Does this element react with the ground underfoot, and how?
  function react(element, surface) {
    const hit = REACTIONS.filter((r) => r.element === element && r.surface === surface);
    return hit.map((r) => ({ kind: r.kind, label: r.label, radius: r.radius || 0, surface }));
  }

  // Terrain edits a spell leaves behind, keyed by the target surface.
  const SURFACE_EDITS = {
    scorch: 'charred',
    ignite: 'charred',
    dry: 'cracked',
    soak: 'damp',
    bloom: 'blooming',
    raise: 'mound',
    set: 'cracked',
    crack: 'cracked'
  };

  // Effective damage after progress modifiers and target status.
  function damageOf(spell, mods, target) {
    let dmg = (spell.power || 0) * ((mods && mods.power) || 1);
    if (spell.element && mods && mods.elements && mods.elements[spell.element]) {
      dmg *= mods.elements[spell.element];
    }
    if (target && target.statuses) {
      if (target.statuses.chill) dmg *= 0.85;
      if (target.statuses.wet) dmg *= 1.12;
    }
    return Math.max(0, dmg);
  }

  // Mana cost after progress modifiers.
  function costOf(spell, mods) {
    const disc = (mods && mods.costDiscount) || 0;
    return Math.max(1, Math.round(spell.cost * (1 - Math.min(0.5, disc))));
  }

  // Unique per-spell casting choreography (prep -> release -> recovery, plus
  // sustained channeling for Flamethrower). Durations match each spell's weight.
  const SPELL_ANIMS = {
    ember:        { dur: 0.3, prep: 0.25, release: 0.45, recover: 0.30, gesture: 'snap',           hands: 1, clip: 'Spell_Simple_Shoot',     sustained: false },
    fireball:     { dur: 1.2, prep: 0.48, release: 0.24, recover: 0.28, gesture: 'gather_hurl',    hands: 1, clip: 'Spell_Simple_Enter',     sustained: false },
    gust:         { dur: 0.7, prep: 0.30, release: 0.40, recover: 0.30, gesture: 'wide_sweep',     hands: 2, clip: 'Spell_Simple_Shoot',     sustained: false },
    frostshard:   { dur: 0.9, prep: 0.42, release: 0.28, recover: 0.30, gesture: 'draw_thrust',    hands: 1, clip: 'OverhandThrow',          sustained: false },
    stoneskin:    { dur: 1.5, prep: 0.44, release: 0.28, recover: 0.28, gesture: 'brace_slam',     hands: 2, clip: 'Spell_Simple_Enter',     sustained: false },
    growth:       { dur: 1.0, prep: 0.40, release: 0.32, recover: 0.28, gesture: 'earth_bloom',    hands: 2, clip: 'Farm_PlantSeed',         sustained: false },
    vinebind:     { dur: 1.3, prep: 0.38, release: 0.34, recover: 0.28, gesture: 'whip_bind',      hands: 2, clip: 'Spell_Simple_Enter',     sustained: false },
    gleam:        { dur: 0.6, prep: 0.35, release: 0.35, recover: 0.30, gesture: 'raise_lantern',  hands: 1, clip: 'Spell_Simple_Shoot',     sustained: false },
    runeward:     { dur: 1.8, prep: 0.52, release: 0.24, recover: 0.24, gesture: 'trace_ward',     hands: 2, clip: 'Spell_Simple_Enter',     sustained: false },
    blink:        { dur: 1.2, prep: 0.36, release: 0.30, recover: 0.34, gesture: 'phase_snap',     hands: 2, clip: 'Spell_Simple_Exit',      sustained: false },
    flamethrower: { dur: 1.4, prep: 0.20, release: 0.62, recover: 0.18, gesture: 'channel_stream', hands: 2, clip: 'Spell_Simple_Idle_Loop', sustained: true },
    // Frieren-inspired workings (see SPELLS): each keeps its own cadence
    zoltraak:     { dur: 0.8, prep: 0.42, release: 0.24, recover: 0.34, gesture: 'pierce_point',   hands: 1, clip: 'Spell_Simple_Shoot',     sustained: false },
    flight:       { dur: 1.0, prep: 0.46, release: 0.24, recover: 0.30, gesture: 'lift_soar',      hands: 2, clip: 'Spell_Simple_Enter',     sustained: false },
    vollzanbel:   { dur: 1.5, prep: 0.42, release: 0.30, recover: 0.28, gesture: 'hellfire_sweep', hands: 2, clip: 'Spell_Simple_Enter',     sustained: false },
    judradjim:    { dur: 1.3, prep: 0.36, release: 0.38, recover: 0.26, gesture: 'storm_cross',    hands: 2, clip: 'Spell_Simple_Enter',     sustained: false },
    jilwer:       { dur: 0.5, prep: 0.34, release: 0.34, recover: 0.32, gesture: 'swift_stride',   hands: 1, clip: 'Spell_Simple_Shoot',     sustained: false }
  };

  // Learned spells share gesture families with deliberately different timings.
  const LEARNED_ANIMS = {};
  const learnedFamilies = [
    ['shard_fan', 2, 'icearrows petalsteel spears judgement'],
    ['draw_thrust', 1, 'waterlash rockshot'],
    ['pierce_point', 1, 'cutting threads'],
    ['orb_cradle', 2, 'manasphere'],
    ['hellfire_sweep', 2, 'windfire'],
    ['quake_drive', 2, 'earthwave tornado freeze'],
    ['bind_draw', 1, 'stonepuppet bloodbind curse hairbind obedience'],
    ['seal_trace', 2, 'barrier wardbreak doorseal unseal'],
    ['lift_soar', 2, 'levitation bogpull'],
    ['swift_stride', 1, 'swiftwind'],
    ['heal_lift', 1, 'healing antidote cleanse'],
    ['scan_arc', 1, 'detectmana tracks jewels ore'],
    ['mist_fold', 2, 'disguise illusion cursebreak fog clearmist'],
    ['crystal_rise', 2, 'bloomfield shavedice bendsprouts']
  ];
  for (const [gesture, hands, ids] of learnedFamilies) {
    for (const id of ids.split(' ')) {
      if (!LEARNABLE[id]) continue;
      const sp = LEARNABLE[id];
      const dur = Math.round(Math.min(1.65, 0.48 + sp.cost * 0.047) * 100) / 100;
      LEARNED_ANIMS[id] = { gesture, hands, dur, prep: 0.43, release: 0.29, recover: 0.28,
        clip: hands === 2 ? 'Spell_Simple_Enter' : 'Spell_Simple_Shoot', sustained: false };
    }
  }

  function castAnimFor(spell, castStyle) {
    const style = castStyle || 'bare';
    const id = spell && spell.id ? String(spell.id).split('~')[0] : 'ember';
    let base = SPELL_ANIMS[id] || LEARNED_ANIMS[id];
    let fused = false;
    let secondaryGesture = null;
    if (!base && spell && Array.isArray(spell.derivedFrom) && spell.derivedFrom.length === 2) {
      fused = true;
      const a = SPELL_ANIMS[spell.derivedFrom[0]] || LEARNED_ANIMS[spell.derivedFrom[0]] || SPELL_ANIMS.ember;
      const b = SPELL_ANIMS[spell.derivedFrom[1]] || LEARNED_ANIMS[spell.derivedFrom[1]] || SPELL_ANIMS.gust;
      base = {
        dur: Math.round(((a.dur + b.dur) * 0.58) * 100) / 100,
        prep: Math.round(((a.prep + b.prep) * 0.5) * 100) / 100,
        release: Math.round(((a.release + b.release) * 0.5) * 100) / 100,
        recover: Math.round(((a.recover + b.recover) * 0.5) * 100) / 100,
        gesture: a.gesture,
        hands: 2,
        clip: spell.form === 'beam' ? 'Spell_Simple_Idle_Loop' : 'Spell_Simple_Enter',
        sustained: spell.form === 'beam'
      };
      secondaryGesture = b.gesture;
    }
    if (!base) {
      const formFallback = {
        beam: SPELL_ANIMS.flamethrower,
        flight: SPELL_ANIMS.flight,
        cone: SPELL_ANIMS.gust,
        field: SPELL_ANIMS.growth,
        tether: SPELL_ANIMS.vinebind,
        pulse: SPELL_ANIMS.gleam,
        self: SPELL_ANIMS.runeward
      };
      base = formFallback[spell && spell.form] || SPELL_ANIMS.ember;
    }
    const speedScale = style === 'wand' ? 1.18 : 1.0;
    const dur = Math.max(0.24, Math.round((base.dur / speedScale) * 100) / 100);
    const el = ELEMENTS[(spell && spell.element) || 'arcane'] || ELEMENTS.arcane;
    let color = el.colour.slice();
    if (fused && spell.derivedFrom) {
      const spA = SPELLS[spell.derivedFrom[0]], spB = SPELLS[spell.derivedFrom[1]];
      const cA = (spA && ELEMENTS[spA.element] && ELEMENTS[spA.element].colour) || color;
      const cB = (spB && ELEMENTS[spB.element] && ELEMENTS[spB.element].colour) || color;
      color = [(cA[0] + cB[0]) * 0.5, (cA[1] + cB[1]) * 0.5, (cA[2] + cB[2]) * 0.5];
    }
    const hands = (style === 'wand' || style === 'weapon') ? 1 : base.hands;
    return {
      id, dur, prep: base.prep, release: base.release, recover: base.recover,
      gesture: base.gesture, secondaryGesture, fused, hands, style,
      clip: base.clip, sustained: !!base.sustained, color, element: (spell && spell.element) || 'arcane',
      form: spell && spell.form
    };
  }

  return {
    ELEMENTS, FORMS, STATUS, SPELLS, RECIPES, FUSIONS, REACTIONS, SURFACE_EDITS, SPELL_ANIMS,
    STARTER_IDS, LEARNABLE, LEARNED_ANIMS, knownSpells, combine, combinations, react, damageOf, costOf, spellsOf, castAnimFor
  };
});
