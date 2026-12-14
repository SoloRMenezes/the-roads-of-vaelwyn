/*
 * Vaelwyn spellcraft.
 * Engine-independent: no pc.* here, so node tests and the browser use the same rules.
 *
 * A spell is data: { element, form, power, cost, status }. New spells are additions
 * to SPELLS; new combinations are additions to FUSIONS / RECIPES; environmental
 * behaviour is a REACTIONS table row. Nothing is special-cased in gameplay code.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynMagic = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const ELEMENTS = {
    fire: { name: 'Fire', colour: [1.0, 0.45, 0.12], damage: 1.0, key: 'ember' },
    wind: { name: 'Wind', colour: [0.72, 0.93, 0.86], damage: 0.55, key: 'gust' },
    water: { name: 'Water', colour: [0.35, 0.66, 0.95], damage: 0.7, key: 'tide' },
    earth: { name: 'Earth', colour: [0.62, 0.48, 0.32], damage: 0.9, key: 'stone' },
    plant: { name: 'Growth', colour: [0.45, 0.85, 0.4], damage: 0.45, key: 'bloom' },
    light: { name: 'Light', colour: [1.0, 0.96, 0.7], damage: 0.4, key: 'gleam' },
    arcane: { name: 'Arcane', colour: [0.72, 0.55, 1.0], damage: 0.8, key: 'rune' }
  };

  // How a spell reaches the world. Higher priority wins when two spells fuse.
  const FORMS = {
    self: { name: 'Aura', priority: 1, cost: 0.8 },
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
    }
  };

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
    'light+arcane': { element: 'arcane', name: 'Aether', form: 'pulse', status: null, mult: 1.1 }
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
    if (aId === bId) {
      return {
        ok: true,
        spell: Object.assign({}, a, {
          id: aId + '~empowered',
          name: 'Empowered ' + a.name,
          cost: Math.round(a.cost * 1.7),
          power: Math.round(a.power * 1.55),
          radius: (a.radius || 0) * 1.15,
          derivedFrom: [aId, aId]
        })
      };
    }

    const authored = findRecipe(aId, bId);
    if (authored) {
      return {
        ok: true,
        spell: {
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
        }
      };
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

  return {
    ELEMENTS, FORMS, STATUS, SPELLS, RECIPES, FUSIONS, REACTIONS, SURFACE_EDITS,
    combine, combinations, react, damageOf, costOf, spellsOf
  };
});
