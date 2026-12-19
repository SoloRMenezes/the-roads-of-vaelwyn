/*
 * Vaelwyn progression.
 * A single graph with seven branches that cross over at shared nodes, then split
 * into distinct builds. Pure data + pure functions; the UI only reads this.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynProgression = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const BRANCHES = {
    strength: { name: 'Strength', colour: '#c96b4a', blurb: 'Heavy blows, carried weight, shoving through a fight.' },
    health: { name: 'Health', colour: '#b04a4a', blurb: 'Endurance on long roads and in long fights.' },
    mana: { name: 'Mana', colour: '#5b8fd6', blurb: 'Deeper wells, faster recovery, more casts.' },
    agility: { name: 'Agility', colour: '#4fa88a', blurb: 'Speed, jumps, quiet feet.' },
    arcane: { name: 'Arcane', colour: '#9b6bd6', blurb: 'Spell power, new forms, and cheaper craft.' },
    defence: { name: 'Defence', colour: '#8c8f99', blurb: 'Armour, wards, and standing your ground.' },
    utility: { name: 'Utility', colour: '#c9a34a', blurb: 'Exploration, gathering, sensing what is hidden.' }
  };

  const NODES = {
    // --- roots -----------------------------------------------------------
    'str-1': { name: 'Packed Blows', branch: 'strength', tier: 1, cost: 1, requires: [], effects: { power: 0.08 }, blurb: 'Melee hits land a little harder.' },
    'hp-1': { name: 'Road Legs', branch: 'health', tier: 1, cost: 1, requires: [], effects: { maxHealth: 20 }, blurb: 'You have walked further than most.' },
    'mana-1': { name: 'Open Well', branch: 'mana', tier: 1, cost: 1, requires: [], effects: { maxMana: 25 }, blurb: 'A first deliberate widening of the well.' },
    'agi-1': { name: 'Light Step', branch: 'agility', tier: 1, cost: 1, requires: [], effects: { moveSpeed: 0.07 }, blurb: 'Move a little faster over any ground.' },
    'arc-1': { name: 'First Rune', branch: 'arcane', tier: 1, cost: 1, requires: [], effects: { power: 0.06, costDiscount: 0.03 }, blurb: 'Spellwork becomes slightly cheaper.' },
    'def-1': { name: 'Set Shoulders', branch: 'defence', tier: 1, cost: 1, requires: [], effects: { armour: 0.06 }, blurb: 'Brace against a hit.' },
    'util-1': { name: 'Wayfarer', branch: 'utility', tier: 1, cost: 1, requires: [], effects: { sprint: 0.08 }, blurb: 'Sprint lasts longer.' },

    // --- strength --------------------------------------------------------
    'str-2': { name: 'Heavy hands', branch: 'strength', tier: 2, cost: 2, requires: ['str-1'], effects: { power: 0.1 }, blurb: 'Heavier strikes.' },
    'str-3': { name: 'Cleaving Arc', branch: 'strength', tier: 3, cost: 2, requires: ['str-2'], effects: { cleave: 0.35 }, blurb: 'Melee hits splash to a nearby foe.' },
    'str-4': { name: 'Unshakeable', branch: 'strength', tier: 4, cost: 3, requires: ['str-3', 'hp-2'], effects: { power: 0.16, knockback: 0.25 }, blurb: 'Hits stagger enemies. Armour and muscle meet.' },

    // --- health ----------------------------------------------------------
    'hp-2': { name: 'Hard Winter', branch: 'health', tier: 2, cost: 2, requires: ['hp-1'], effects: { maxHealth: 35 }, blurb: 'Cold roads do not slow you.' },
    'hp-3': { name: 'Second Wind', branch: 'health', tier: 3, cost: 2, requires: ['hp-2'], effects: { regen: 0.6 }, blurb: 'Health recovers out of combat.' },
    'hp-4': { name: 'Long-Lived', branch: 'health', tier: 4, cost: 3, requires: ['hp-3', 'def-2'], effects: { maxHealth: 60, regen: 0.5 }, blurb: 'The body refuses to give out.' },

    // --- mana ------------------------------------------------------------
    'mana-2': { name: 'Still Water', branch: 'mana', tier: 2, cost: 2, requires: ['mana-1'], effects: { manaRegen: 0.55 }, blurb: 'Mana returns while you walk.' },
    'mana-3': { name: 'Deep Reservoir', branch: 'mana', tier: 3, cost: 2, requires: ['mana-2'], effects: { maxMana: 45 }, blurb: 'A larger pool.' },
    'mana-4': { name: 'Twin Currents', branch: 'mana', tier: 4, cost: 3, requires: ['mana-3', 'arc-2'], effects: { manaRegen: 0.7, spellSlots: 1 }, blurb: 'Two spells held at once; a third slot opens.' },

    // --- agility ---------------------------------------------------------
    'agi-2': { name: 'Long Stride', branch: 'agility', tier: 2, cost: 2, requires: ['agi-1'], effects: { moveSpeed: 0.08, jump: 0.1 }, blurb: 'Jump higher, cover more ground.' },
    'agi-3': { name: 'Rooftops', branch: 'agility', tier: 3, cost: 2, requires: ['agi-2'], effects: { jump: 0.22 }, blurb: 'Scramble onto carts and low roofs.' },
    'agi-4': { name: 'Ghostfoot', branch: 'agility', tier: 4, cost: 3, requires: ['agi-3', 'util-2'], effects: { moveSpeed: 0.12, stealth: 0.3 }, blurb: 'Enemies notice you late.' },

    // --- arcane ----------------------------------------------------------
    'arc-2': { name: 'Focused Cast', branch: 'arcane', tier: 2, cost: 2, requires: ['arc-1'], effects: { power: 0.1, costDiscount: 0.04 }, blurb: 'Spells hit harder and cost less.' },
    'arc-3': { name: 'Elemental Bias', branch: 'arcane', tier: 3, cost: 2, requires: ['arc-2'], effects: { elementChoice: 1 }, blurb: 'Choose a favoured element: +20% damage with it.' },
    'arc-4': { name: 'Fusion', branch: 'arcane', tier: 4, cost: 3, requires: ['arc-3', 'mana-3'], effects: { fusionCost: 0.15 }, blurb: 'Combined spells cost 15% less.' },
    'arc-5': { name: 'Archmage\'s Ear', branch: 'arcane', tier: 5, cost: 4, requires: ['arc-4', 'util-3'], effects: { power: 0.25, costDiscount: 0.08 }, blurb: 'You hear spellwork in the world and answer it.' },

    // --- defence ---------------------------------------------------------
    'def-2': { name: 'Warded Skin', branch: 'defence', tier: 2, cost: 2, requires: ['def-1'], effects: { armour: 0.1 }, blurb: 'Reduce incoming damage.' },
    'def-3': { name: 'Bulwark', branch: 'defence', tier: 3, cost: 2, requires: ['def-2'], effects: { armour: 0.12, block: 0.2 }, blurb: 'Blocking absorbs more.' },
    'def-4': { name: 'Stand Fast', branch: 'defence', tier: 4, cost: 3, requires: ['def-3', 'hp-2'], effects: { armour: 0.15, staggerResist: 0.4 }, blurb: 'Hard to move, harder to break.' },

    // --- utility ---------------------------------------------------------
    'util-2': { name: 'Herbwise', branch: 'utility', tier: 2, cost: 2, requires: ['util-1'], effects: { gather: 0.5 }, blurb: 'Gather plants and reagents faster.' },
    'util-3': { name: 'Read the Land', branch: 'utility', tier: 3, cost: 2, requires: ['util-2'], effects: { survey: 1 }, blurb: 'Nearby points of interest appear on the compass.' },
    'util-4': { name: 'Waystone', branch: 'utility', tier: 4, cost: 3, requires: ['util-3', 'arc-2'], effects: { recall: 1 }, blurb: 'Bind a waystone and return to it.' },

    // --- crossovers (two branches, distinct builds) ----------------------
    'x-battlemage': {
      name: 'Battlemage', branch: 'arcane', second: 'strength', tier: 4, cost: 3,
      requires: ['str-2', 'arc-2'], effects: { power: 0.12, meleeSpell: 0.2 },
      blurb: 'Spell into steel: casting briefly empowers your next melee hit.'
    },
    'x-warden': {
      name: 'Warden', branch: 'defence', second: 'health', tier: 4, cost: 3,
      requires: ['def-2', 'hp-2'], effects: { armour: 0.1, maxHealth: 30, taunt: 0.3 },
      blurb: 'Hold a line. Enemies prefer you over your allies.'
    },
    'x-druid': {
      name: 'Druid', branch: 'utility', second: 'arcane', tier: 4, cost: 3,
      requires: ['util-2', 'arc-2'], effects: { element: { plant: 0.25 }, regen: 0.4 },
      blurb: 'Growth spells strengthen; terrain answers you sooner.'
    },
    'x-scout': {
      name: 'Scout', branch: 'agility', second: 'utility', tier: 4, cost: 3,
      requires: ['agi-2', 'util-2'], effects: { moveSpeed: 0.1, survey: 1, stealth: 0.2 },
      blurb: 'Read ground, move unseen, find the way first.'
    },
    'x-elementalist': {
      name: 'Elementalist', branch: 'arcane', second: 'mana', tier: 5, cost: 4,
      requires: ['arc-3', 'mana-3'], effects: { power: 0.2, fusionCost: 0.1 },
      blurb: 'All elements sharpen; combinations open earlier.'
    },
    'x-juggernaut': {
      name: 'Juggernaut', branch: 'strength', second: 'defence', tier: 5, cost: 4,
      requires: ['str-3', 'def-3'], effects: { power: 0.15, armour: 0.1, maxHealth: 40 },
      blurb: 'Walk into the fight and stay there.'
    }
  };

  const BASE_STATS = {
    maxHealth: 100,
    maxMana: 100,
    moveSpeed: 5.2,
    jump: 8.2,
    regen: 0.15,
    manaRegen: 1.4,
    armour: 0,
    power: 1,
    costDiscount: 0,
    spellSlots: 2
  };

  // Playable races. Bonuses use the same additive units as node effects, and
  // `affinity` seeds branch points so a race leans toward certain paths.
  const RACES = [
    {
      id: 'vaelwynian', name: 'Vaelwynian', epithet: 'River-town human', colour: '#c9a44c', sigil: '☼',
      blurb: 'Farmers, boatmen and road-wardens of the river towns. Unhurried, adaptable, and at home anywhere a road goes.',
      bonuses: { maxHealth: 8, maxMana: 8, moveSpeed: 0.15, manaRegen: 0.15 },
      affinity: { utility: 1 }, points: 1
    },
    {
      id: 'sylvani', name: 'Sylvani', epithet: 'Grove-born', colour: '#4fa88a', sigil: '❧',
      blurb: 'Long-lived folk of the deep groves. Quick on their feet, slow to tire of a spell, and not built for a shield wall.',
      bonuses: { moveSpeed: 0.45, jump: 0.5, maxMana: 15, manaRegen: 0.35, maxHealth: -12 },
      affinity: { agility: 2, arcane: 1 }, points: 0
    },
    {
      id: 'stoneborn', name: 'Stoneborn', epithet: 'Hold-dweller', colour: '#8c8f99', sigil: '◆',
      blurb: 'Masons and shieldbreakers of the mountain holds. Slow to start, very hard to stop, and wary of open sky-magic.',
      bonuses: { maxHealth: 22, armour: 0.08, maxMana: -10, moveSpeed: -0.3 },
      affinity: { health: 2, defence: 1 }, points: 0
    },
    {
      id: 'ironblood', name: 'Ironblood', epithet: 'Highland clansman', colour: '#c96b4a', sigil: '⚔',
      blurb: 'Clan fighters from the cold highlands. Their blows land like hammers; their patience for rune-reading is thinner.',
      bonuses: { power: 0.1, maxHealth: 14, armour: 0.03, maxMana: -12 },
      affinity: { strength: 2, health: 1 }, points: 0
    },
    {
      id: 'feykin', name: 'Feykin', epithet: 'Hedge-folk', colour: '#5b8fd6', sigil: '✦',
      blurb: 'Small, curious people of the hedgerows and old barrows. Spells come cheap to them and trouble rarely catches them first.',
      bonuses: { maxMana: 14, costDiscount: 0.05, manaRegen: 0.25, moveSpeed: 0.25, maxHealth: -8 },
      affinity: { utility: 2, mana: 1 }, points: 0
    }
  ];

  // Callings you can begin with. The branch thresholds below still decide the
  // class you *become* as you spend points; a calling is where you started.
  const CLASSES = [
    {
      id: 'archmage', name: 'Archmage', role: 'Pure caster', colour: '#9b6bd6', sigil: '✧', element: 'arcane',
      blurb: 'You learned magic before you learned to hold a sword. Deep wells of mana, cheaper workings, and a hunger for the deeper runes.',
      start: ['arc-1'], affinity: { arcane: 2, mana: 2 },
      bonuses: { maxMana: 18, power: 0.05 },
      test: (b) => b.arcane >= 8 && b.mana >= 5
    },
    {
      id: 'battlemage', name: 'Battlemage', role: 'Spellblade', colour: '#d07a52', sigil: '✦', element: 'fire',
      blurb: 'A fighter who reads runes by firelight. Your spells hit harder and your shoulders are used to armour.',
      start: ['str-1'], affinity: { strength: 2, arcane: 2 },
      bonuses: { power: 0.08, maxHealth: 10 },
      test: (b) => b.arcane >= 4 && b.strength >= 4
    },
    {
      id: 'warden', name: 'Warden', role: 'Shield of the road', colour: '#a9adb8', sigil: '⛨', element: 'earth',
      blurb: 'You promised to hold the line, and you keep promises. More health, sturdier footing, and a talent for standing fast.',
      start: ['def-1'], affinity: { defence: 2, health: 2 },
      bonuses: { armour: 0.07, maxHealth: 18 },
      test: (b) => b.defence >= 5 && b.health >= 4
    },
    {
      id: 'druid', name: 'Druid', role: 'Grove-speaker', colour: '#5fae5a', sigil: '❦', element: 'plant',
      blurb: 'You listen to soil and season. Growth magic answers you more readily, and the road heals you as you walk it.',
      start: ['util-1'], affinity: { utility: 2, arcane: 2 },
      bonuses: { maxMana: 12, regen: 0.3, element: { plant: 0.15 } },
      test: (b) => b.utility >= 4 && b.arcane >= 4
    },
    {
      id: 'scout', name: 'Scout', role: 'Skirmisher', colour: '#4fa88a', sigil: '➶', element: 'wind',
      blurb: 'You travel light and see trouble before it sees you. Longer strides, higher jumps, and a quickness that keeps you out of reach.',
      start: ['agi-1'], affinity: { agility: 2, utility: 2 },
      bonuses: { moveSpeed: 0.4, jump: 0.4, maxMana: 6 },
      test: (b) => b.agility >= 4 && b.utility >= 4
    },
    {
      id: 'juggernaut', name: 'Juggernaut', role: 'Vanguard', colour: '#c0503f', sigil: '▲', element: 'earth',
      blurb: 'You walk into the fight and make it about weight. Heavy health, heavy blows, and no interest in retreat.',
      start: ['hp-1'], affinity: { strength: 2, health: 2, defence: 1 },
      bonuses: { maxHealth: 25, power: 0.05, moveSpeed: -0.15 },
      test: (b) => b.strength >= 6 && b.defence >= 4
    },
    {
      id: 'wanderer', name: 'Wanderer', role: 'Unbound', colour: '#c9a44c', sigil: '◇', element: 'fire',
      blurb: 'No oaths, no school, no plan beyond the next bend in the road. A little of everything, and the freedom to become anything.',
      start: [], affinity: { utility: 1, agility: 1 },
      bonuses: { maxHealth: 10, maxMana: 10, moveSpeed: 0.2 },
      test: () => true
    }
  ];

  const raceById = {};
  for (const r of RACES) raceById[r.id] = r;
  const classById = {};
  for (const c of CLASSES) classById[c.id] = c;

  function createState(points, opts) {
    opts = opts || {};
    const cls = classById[opts.cls] || null;
    const state = {
      points: points === undefined ? 0 : points,
      allocated: {},
      element: opts.element || (cls && cls.element) || 'fire',
      race: raceById[opts.race] ? opts.race : null,
      cls: cls ? cls.id : null,
      name: opts.name || ''
    };
    // a calling starts with its signature root node, free of charge
    if (cls && opts.applyStart !== false) {
      for (const id of cls.start) if (NODES[id]) state.allocated[id] = true;
    }
    return state;
  }

  function branchAffinity(state) {
    const out = {};
    const add = (src) => {
      if (!src || !src.affinity) return;
      for (const k of Object.keys(src.affinity)) out[k] = (out[k] || 0) + src.affinity[k];
    };
    add(raceById[state.race]);
    add(classById[state.cls]);
    return out;
  }

  function canAllocate(state, id) {
    const node = NODES[id];
    if (!node) return { ok: false, reason: 'Unknown node.' };
    if (state.allocated[id]) return { ok: false, reason: 'Already learned.' };
    if (state.points < node.cost) return { ok: false, reason: 'Not enough points.' };
    for (const req of node.requires) {
      if (!state.allocated[req]) return { ok: false, reason: 'Requires ' + NODES[req].name + '.' };
    }
    return { ok: true };
  }

  function allocate(state, id) {
    const check = canAllocate(state, id);
    if (!check.ok) return check;
    state.allocated[id] = true;
    state.points -= NODES[id].cost;
    return { ok: true, node: NODES[id] };
  }

  function refund(state, id) {
    if (!state.allocated[id]) return { ok: false, reason: 'Not learned.' };
    // refuse refunds that would orphan a dependent node
    const dependants = Object.keys(state.allocated).filter(
      (k) => state.allocated[k] && NODES[k].requires.includes(id)
    );
    if (dependants.length) return { ok: false, reason: 'A later node depends on this.' };
    delete state.allocated[id];
    state.points += NODES[id].cost;
    return { ok: true };
  }

  function applyEffects(mods, fx) {
    if (!fx) return;
    for (const k of Object.keys(fx)) {
      if (k === 'element' || k === 'elementChoice') continue;
      if (typeof fx[k] === 'boolean') mods[k] = fx[k];
      else mods[k] = (mods[k] || 0) + fx[k];
    }
    if (fx.element) {
      for (const el of Object.keys(fx.element)) mods.elements[el] = (mods.elements[el] || 1) + fx.element[el];
    }
  }

  function modifiers(state) {
    const mods = Object.assign({}, BASE_STATS, { elements: {} });
    mods.power = 1;
    mods.costDiscount = 0;
    mods.moveSpeed = BASE_STATS.moveSpeed;
    // race, then calling, then everything bought on the path
    const race = raceById[state.race];
    const cls = classById[state.cls];
    if (race) applyEffects(mods, race.bonuses);
    if (cls) applyEffects(mods, cls.bonuses);
    for (const id of Object.keys(state.allocated)) {
      if (!state.allocated[id]) continue;
      const node = NODES[id];
      if (node) applyEffects(mods, node.effects);
    }
    // element choice node
    if (Object.keys(state.allocated).some((k) => state.allocated[k] && NODES[k] && NODES[k].effects && NODES[k].effects.elementChoice)) {
      mods.elements[state.element || 'fire'] = (mods.elements[state.element || 'fire'] || 1) + 0.2;
    }
    mods.race = state.race || null;
    mods.cls = state.cls || null;
    return mods;
  }

  function branchPoints(state) {
    const out = {};
    for (const b of Object.keys(BRANCHES)) out[b] = 0;
    const aff = branchAffinity(state);
    for (const b of Object.keys(aff)) out[b] = (out[b] || 0) + aff[b];
    for (const id of Object.keys(state.allocated)) {
      if (!state.allocated[id]) continue;
      const node = NODES[id];
      if (!node) continue;
      out[node.branch] = (out[node.branch] || 0) + node.cost;
      if (node.second) out[node.second] = (out[node.second] || 0) + node.cost;
    }
    return out;
  }

  // Take up a calling during play (not at creation). Once taken it stays on
  // record; its signature root nodes are granted free of charge and its
  // element becomes the default attunement. Passing 'wanderer' (or null)
  // deliberately stays unbound and closes the choice.
  function takeCalling(state, id) {
    if (!state) return { ok: false, reason: 'No traveller.' };
    if (state.cls) return { ok: false, reason: 'A calling has already been taken.' };
    if (!id || id === 'wanderer') {
      state.cls = 'wanderer';
      return { ok: true, cls: classById.wanderer, roots: [], stayedUnbound: true };
    }
    const cls = classById[id];
    if (!cls || cls.id === 'wanderer') return { ok: false, reason: 'Unknown calling.' };
    state.cls = cls.id;
    state.allocated = state.allocated || {};
    const roots = [];
    for (const nodeId of cls.start) {
      if (NODES[nodeId] && !state.allocated[nodeId]) {
        state.allocated[nodeId] = true;
        roots.push(nodeId);
      }
    }
    // the calling sets the default attunement (a fresh state carries 'fire' as a placeholder)
    if (!state.element || state.element === 'fire') state.element = cls.element || 'fire';
    return { ok: true, cls, roots };
  }

  // The class you have grown into, or the calling you set out with.
  function classOf(state) {
    const b = branchPoints(state);
    const grown = CLASSES.find((c) => c.id !== 'wanderer' && c.test(b));
    if (grown) return grown;
    return classById[state.cls] || CLASSES[CLASSES.length - 1];
  }

  function callingOf(state) {
    return classById[state.cls] || classById.wanderer;
  }

  function raceOf(state) {
    return raceById[state.race] || null;
  }

  // Points a new character starts with: base 6 plus any race gift.
  function startingPoints(stateOrOpts) {
    const s = stateOrOpts || {};
    const race = raceById[s.race];
    return 6 + ((race && race.points) || 0);
  }

  // Nodes revealed for a branch at a given tier (used by the UI tree).
  function byBranch() {
    const out = {};
    for (const b of Object.keys(BRANCHES)) out[b] = [];
    for (const id of Object.keys(NODES)) {
      const node = NODES[id];
      out[node.branch].push(Object.assign({ id }, node));
      if (node.second) out[node.second].push(Object.assign({ id, crossover: true }, node));
    }
    for (const b of Object.keys(out)) out[b].sort((x, y) => x.tier - y.tier);
    return out;
  }

  // ------------------------------------------------------------------ traveller appearance
  // Engine-free rules for the Wardrobe: body, clothes, accessories and the
  // stat sheet. The renderer and UI read these tables; nothing here touches
  // the DOM or PlayCanvas, so tests run them in node.
  const SKIN_TONES = [
    ['#f2cfae', 'skin.0'], ['#e5b892', 'skin.1'], ['#cf9e76', 'skin.2'],
    ['#ad7a54', 'skin.3'], ['#82573c', 'skin.4'], ['#5c3d2c', 'skin.5']
  ];
  const EYE_TONES = [
    ['#5b3a22', 'eye.0'], ['#7c5c2d', 'eye.1'], ['#4d6c3e', 'eye.2'],
    ['#40658c', 'eye.3'], ['#6c7783', 'eye.4'], ['#8a5da0', 'eye.5']
  ];
  // Material names baked into assets/chars by extract-more.py. Body skin and
  // eyelids are recoloured per tone at build time, so a look picks matching
  // materials instead of tinting them at runtime.
  function skinToneIndex(index) {
    const n = Number(index);
    return Math.max(0, Math.min(SKIN_TONES.length - 1, Number.isFinite(n) ? Math.round(n) : 0));
  }
  function eyeToneIndex(index) {
    const n = Number(index);
    return Math.max(0, Math.min(EYE_TONES.length - 1, Number.isFinite(n) ? Math.round(n) : 0));
  }
  function skinMaterialName(index) {
    return 'MI_Skin_' + skinToneIndex(index);
  }
  function eyeMaterialName(eye, skin) {
    return 'MI_Eyes_' + eyeToneIndex(eye) + '_' + skinToneIndex(skin);
  }
  const HEIGHT_MIN = 0.88;
  const HEIGHT_MAX = 1.08;

  // Each piece belongs to a set. Sets in `unlocked` (Peasant and Ranger at the
  // start) are free to wear; the rest are earned or purchased in gameplay.
  const CLOTH_SLOTS = [
    { id: 'top', label: 'clothes.top' },
    { id: 'trousers', label: 'clothes.trousers' },
    { id: 'boots', label: 'clothes.boots' },
    { id: 'gloves', label: 'clothes.gloves' },
    { id: 'armour', label: 'clothes.armour' },
    { id: 'hood', label: 'clothes.hood' },
    { id: 'cloak', label: 'clothes.cloak' }
  ];
  const CLOTH_PIECES = {
    top: [
      { id: 'peasant_tunic', set: 'peasant', label: 'clothes.peasantTunic' },
      { id: 'ranger_jerkin', set: 'ranger', label: 'clothes.rangerJerkin' },
      { id: 'mage_robe', set: 'mage', label: 'clothes.mageRobe' },
      { id: 'noble_doublet', set: 'noble', label: 'clothes.nobleDoublet' }
    ],
    trousers: [
      { id: 'peasant_trousers', set: 'peasant', label: 'clothes.peasantTrousers' },
      { id: 'ranger_trousers', set: 'ranger', label: 'clothes.rangerTrousers' },
      { id: 'mage_skirt', set: 'mage', label: 'clothes.mageSkirt' },
      { id: 'plate_greaves', set: 'plate', label: 'clothes.plateGreaves' }
    ],
    boots: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'peasant_shoes', set: 'peasant', label: 'clothes.peasantShoes' },
      { id: 'ranger_boots', set: 'ranger', label: 'clothes.rangerBoots' },
      { id: 'mage_slippers', set: 'mage', label: 'clothes.mageSlippers' },
      { id: 'plate_sabatons', set: 'plate', label: 'clothes.plateSabatons' }
    ],
    gloves: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'ranger_bracers', set: 'ranger', label: 'clothes.rangerBracers' },
      { id: 'leather_gloves', set: 'leather', label: 'clothes.leatherGloves' },
      { id: 'plate_gauntlets', set: 'plate', label: 'clothes.plateGauntlets' }
    ],
    armour: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'ranger_pauldrons', set: 'ranger', label: 'clothes.rangerPauldrons' },
      { id: 'chain_hauberk', set: 'chain', label: 'clothes.chainHauberk' },
      { id: 'plate_cuirass', set: 'plate', label: 'clothes.plateCuirass' },
      { id: 'rune_plate', set: 'rune', label: 'clothes.runePlate' }
    ],
    hood: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'ranger_hood', set: 'ranger', label: 'clothes.rangerHood' },
      { id: 'mage_hood', set: 'mage', label: 'clothes.mageHood' },
      { id: 'iron_helm', set: 'plate', label: 'clothes.ironHelm' },
      { id: 'horned_helm', set: 'rune', label: 'clothes.hornedHelm' }
    ],
    cloak: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'traveller_cloak', set: 'traveller', label: 'clothes.travellerCloak' },
      { id: 'fur_cloak', set: 'fur', label: 'clothes.furCloak' },
      { id: 'royal_mantle', set: 'royal', label: 'clothes.royalMantle' },
      { id: 'shadow_mantle', set: 'shadow', label: 'clothes.shadowMantle' }
    ]
  };

  const ACCESSORY_SLOTS = [
    { id: 'neck', label: 'acc.neck' },
    { id: 'belt', label: 'acc.belt' },
    { id: 'bag', label: 'acc.bag' },
    { id: 'trinket', label: 'acc.trinket' }
  ];
  const ACCESSORY_PIECES = {
    neck: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'copper_amulet', set: 'jewel', label: 'acc.copperAmulet' },
      { id: 'silver_pendant', set: 'jewel', label: 'acc.silverPendant' },
      { id: 'rune_torque', set: 'rune', label: 'acc.runeTorque' }
    ],
    belt: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'ranger_belt', set: 'ranger', label: 'acc.rangerBelt' },
      { id: 'leather_belt', set: 'leather', label: 'acc.leatherBelt' },
      { id: 'studded_belt', set: 'chain', label: 'acc.studdedBelt' }
    ],
    bag: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'traveller_satchel', set: 'traveller', label: 'acc.travellerSatchel' },
      { id: 'herb_pouch', set: 'herb', label: 'acc.herbPouch' },
      { id: 'scholar_satchel', set: 'scholar', label: 'acc.scholarSatchel' }
    ],
    trinket: [
      { id: 'none', set: '', label: 'clothes.none' },
      { id: 'wayfarer_charm', set: 'traveller', label: 'acc.wayfarerCharm' },
      { id: 'feather_charm', set: 'herb', label: 'acc.featherCharm' },
      { id: 'star_locket', set: 'scholar', label: 'acc.starLocket' }
    ]
  };

  // Native rig meshes and original bone-mounted pieces in wearables.js.
  const VISUAL_PARTS = {
    top: { peasant_tunic: 'peasantBody', ranger_jerkin: 'rangerBody', mage_robe: '@', noble_doublet: '@' },
    trousers: { peasant_trousers: 'peasantLegs', ranger_trousers: 'rangerLegs', mage_skirt: '@', plate_greaves: '@' },
    boots: { none: 'baseFeet', peasant_shoes: 'peasantFeet', ranger_boots: 'rangerFeet', mage_slippers: '@', plate_sabatons: '@' },
    gloves: { none: '', ranger_bracers: 'bracer', leather_gloves: '@', plate_gauntlets: '@' },
    armour: { none: '', ranger_pauldrons: 'pauldron', chain_hauberk: '@', plate_cuirass: '@', rune_plate: '@' },
    hood: { none: '', ranger_hood: 'hood', mage_hood: '@', iron_helm: '@', horned_helm: '@' },
    cloak: { none: '', traveller_cloak: '@', fur_cloak: '@', royal_mantle: '@', shadow_mantle: '@' },
    neck: { none: '', copper_amulet: '@', silver_pendant: '@', rune_torque: '@' },
    belt: { none: '', ranger_belt: 'belt', leather_belt: '@', studded_belt: '@' },
    bag: { none: '', traveller_satchel: '@', herb_pouch: '@', scholar_satchel: '@' },
    trinket: { none: '', wayfarer_charm: '@', feather_charm: '@', star_locket: '@' }
  };
  function visualPart(slot, id) {
    const parts = VISUAL_PARTS[slot];
    if (!parts || !Object.prototype.hasOwnProperty.call(parts, id)) return null;
    return parts[id] === '@' ? '@' + id : parts[id];
  }

  const DEFAULT_UNLOCKED = ['peasant', 'ranger'];
  const CLOTHING_SET_PRICE = 20;
  const CLOTHING_SETS = [...new Set(Object.values(CLOTH_PIECES).concat(Object.values(ACCESSORY_PIECES))
    .flat().map(p => p.set).filter(Boolean))];
  function buyClothingSet(look, purse, set) {
    if (!look || !purse || !CLOTHING_SETS.includes(set)) return { ok: false, reason: 'unknown' };
    const unlocked = look.unlocked || DEFAULT_UNLOCKED.slice();
    if (unlocked.includes(set)) return { ok: false, reason: 'owned' };
    if (!Number.isFinite(purse.coins) || purse.coins < CLOTHING_SET_PRICE) return { ok: false, reason: 'coins' };
    purse.coins -= CLOTHING_SET_PRICE;
    look.unlocked = unlocked.concat(set);
    return { ok: true, cost: CLOTHING_SET_PRICE };
  }


  // Pairs of pieces that cannot be worn together (armour over a robe, for
  // instance). Equipping one takes the other off.
  const PIECE_CONFLICTS = [
    ['armour:plate_cuirass', 'top:mage_robe'],
    ['armour:plate_cuirass', 'top:noble_doublet'],
    ['armour:plate_cuirass', 'hood:mage_hood'],
    ['armour:chain_hauberk', 'top:mage_robe'],
    ['armour:rune_plate', 'top:mage_robe'],
    ['armour:rune_plate', 'hood:mage_hood']
  ];

  function defaultClothes() {
    return { top: 'ranger_jerkin', trousers: 'ranger_trousers', boots: 'ranger_boots', gloves: 'ranger_bracers', armour: 'none', hood: 'none', cloak: 'none' };
  }
  function defaultAccessories() {
    return { neck: 'none', belt: 'none', bag: 'none', trinket: 'none' };
  }
  function clothesFromOutfit(outfit) {
    if (outfit === 'peasant') return { top: 'peasant_tunic', trousers: 'peasant_trousers', boots: 'peasant_shoes', gloves: 'none', armour: 'none', hood: 'none', cloak: 'none' };
    return defaultClothes();
  }
  function defaultLook() {
    return {
      gender: 'male', outfit: 'modular', hair: 'short', beard: false, facial: 'none',
      tint: 2, hairTint: '#52371f', weapon: '', ownedWeapons: [], skin: 1, eye: 0, height: 1.0,
      clothes: defaultClothes(), accessories: defaultAccessories(), unlocked: DEFAULT_UNLOCKED.slice()
    };
  }
  function slotsWith(slot) { return CLOTH_PIECES[slot] ? CLOTH_PIECES : ACCESSORY_PIECES; }
  function pieceById(slot, id) {
    const table = slotsWith(slot)[slot];
    if (!table) return null;
    for (const p of table) if (p.id === id) return p;
    return null;
  }
  function pieceUnlocked(look, slot, id) {
    const p = pieceById(slot, id);
    if (!p) return false;
    if (!p.set) return true;
    if (p.locked) return false;
    const unlocked = (look && look.unlocked) || DEFAULT_UNLOCKED;
    return unlocked.indexOf(p.set) >= 0;
  }
  function piecesConflict(slotA, idA, slotB, idB) {
    if (!idA || !idB || idA === 'none' || idB === 'none') return false;
    const a = slotA + ':' + idA, b = slotB + ':' + idB;
    for (const pair of PIECE_CONFLICTS) {
      if ((pair[0] === a && pair[1] === b) || (pair[0] === b && pair[1] === a)) return true;
    }
    return false;
  }
  // Which equipped pieces clash with wearing (slot, id)?
  function pieceClashes(look, slot, id) {
    const out = [];
    const groups = [['cloth', look.clothes || {}, CLOTH_SLOTS], ['acc', look.accessories || {}, ACCESSORY_SLOTS]];
    for (const [kind, map, slots] of groups) {
      for (const s of slots) {
        const other = s.id;
        if (kind === 'cloth' && other === slot) continue;
        const cur = map[other];
        if (cur && cur !== 'none' && piecesConflict(slot, id, other, cur)) out.push(other);
      }
    }
    return out;
  }
  // What a slot falls back to when its piece is taken off: 'none' where that
  // is allowed, otherwise the first unlocked base piece so the traveller is
  // never left without a top, trousers or boots.
  function emptyPiece(look, slot) {
    const list = CLOTH_PIECES[slot] || ACCESSORY_PIECES[slot] || [];
    for (const p of list) {
      if (p.id === 'none' || pieceUnlocked(look, slot, p.id)) return p.id;
    }
    return 'none';
  }
  // Equip a piece, taking off anything incompatible. Returns what changed.
  function equipPiece(look, slot, id) {
    if (!pieceById(slot, id)) return { ok: false, reason: 'unknown', cleared: [] };
    if (!pieceUnlocked(look, slot, id)) return { ok: false, reason: 'locked', cleared: [] };
    const cleared = pieceClashes(look, slot, id);
    for (const s of cleared) {
      if (look.clothes && CLOTH_PIECES[s]) look.clothes[s] = emptyPiece(look, s);
      if (look.accessories && ACCESSORY_PIECES[s]) look.accessories[s] = emptyPiece(look, s);
    }
    if (CLOTH_PIECES[slot]) { look.clothes = look.clothes || defaultClothes(); look.clothes[slot] = id; }
    else { look.accessories = look.accessories || defaultAccessories(); look.accessories[slot] = id; }
    look.outfit = 'modular';
    return { ok: true, cleared };
  }
  // Every clothing slot toggles its own 3D mesh node independently on the
  // unified modular character rig (assets/chars/male.glb and female.glb).
  // There is no majority-vote outfit switching: Peasant tops mix freely with
  // Ranger trousers, boots, bracers, pauldrons, hoods and belts, and 'none'
  // removes that mesh (revealing bare feet when boots === 'none').
  function rigParts(look) {
    const c = (look && look.clothes) || {};
    const a = (look && look.accessories) || {};
    const top = c.top || 'ranger_jerkin';
    const trousers = c.trousers || 'ranger_trousers';
    const boots = c.boots === undefined ? 'ranger_boots' : c.boots;
    const isPeasantTop = top === 'peasant_tunic';
    const isRangerTop = top === 'ranger_jerkin';
    const isPeasantLegs = trousers === 'peasant_trousers';
    const isRangerLegs = trousers !== 'peasant_trousers' && trousers !== 'mage_skirt';
    const isPeasantBoots = boots === 'peasant_shoes';
    const isRangerBoots = boots === 'ranger_boots';
    return {
      peasantBody: isPeasantTop,
      peasantArms: isPeasantTop,
      rangerBody: isRangerTop,
      rangerArms: isRangerTop,
      peasantLegs: isPeasantLegs,
      rangerLegs: isRangerLegs,
      peasantFeet: isPeasantBoots,
      rangerFeet: isRangerBoots,
      baseFeet: boots === 'none',
      pauldron: c.armour === 'ranger_pauldrons',
      bracer: c.gloves === 'ranger_bracers',
      belt: a.belt === 'ranger_belt',
      hood: c.hood === 'ranger_hood',
      kneePads: trousers === 'ranger_trousers'
    };
  }
  // Validate and fill in a look loaded from storage or edited by hand.
  function sanitiseLook(raw) {
    const d = defaultLook();
    const out = Object.assign({}, d, raw && typeof raw === 'object' ? raw : {});
    if (out.gender !== 'female') out.gender = 'male';
    if (['long', 'buns', 'parted', 'short', 'afro', 'none'].indexOf(out.hair) < 0) out.hair = out.gender === 'female' ? 'long' : 'short';
    if (!Number.isFinite(out.tint) || out.tint < 0) out.tint = d.tint;
    if (!Number.isFinite(out.skin) || out.skin < 0) out.skin = d.skin;
    out.skin = Math.min(SKIN_TONES.length - 1, Math.round(out.skin));
    if (!Number.isFinite(out.eye) || out.eye < 0) out.eye = d.eye;
    out.eye = Math.min(EYE_TONES.length - 1, Math.round(out.eye));
    if (!Number.isFinite(out.height)) out.height = 1.0;
    out.height = Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, Math.round(out.height * 100) / 100));
    if (typeof out.hairTint !== 'string' || !/^#[0-9a-fA-F]{3,6}$/.test(out.hairTint)) out.hairTint = d.hairTint;
    if (typeof out.weapon !== 'string') out.weapon = '';
    // Weapons are owned in inventory, separate from wardrobe previews. New
    // travellers start completely unarmed (ownedWeapons: []). Legacy saves that
    // already carried a weapon before ownedWeapons existed preserve that weapon.
    const owned = [];
    if (raw && Array.isArray(raw.ownedWeapons)) {
      for (const w of raw.ownedWeapons) {
        if (typeof w === 'string' && w && WEAPON_FIT[w] && owned.indexOf(w) < 0) owned.push(w);
      }
    } else if (raw && typeof raw.weapon === 'string' && raw.weapon && WEAPON_FIT[raw.weapon]) {
      owned.push(raw.weapon);
    }
    out.ownedWeapons = owned;
    if (out.weapon && (!WEAPON_FIT[out.weapon] || owned.indexOf(out.weapon) < 0)) out.weapon = '';
    if (out.facial !== 'beard') out.facial = out.beard ? 'beard' : 'none';
    out.beard = out.facial === 'beard' && out.gender !== 'female';
    if (!out.beard) out.facial = 'none';
    if (!Array.isArray(out.unlocked)) out.unlocked = d.unlocked.slice();
    const unlocked = DEFAULT_UNLOCKED.slice();
    for (const s of out.unlocked) if (typeof s === 'string' && unlocked.indexOf(s) < 0) unlocked.push(s);
    out.unlocked = unlocked;
    // clothes: migrate old saves that only had `outfit`
    const clothes = defaultClothes();
    const rawClothes = raw && raw.clothes && typeof raw.clothes === 'object' ? raw.clothes : clothesFromOutfit(raw && raw.outfit);
    for (const s of CLOTH_SLOTS) {
      const id = rawClothes[s.id];
      if (pieceById(s.id, id) && pieceUnlocked(out, s.id, id)) clothes[s.id] = id;
    }
    // no incompatible combination survives
    for (const s of CLOTH_SLOTS) {
      if (pieceClashes(Object.assign({}, out, { clothes, accessories: defaultAccessories() }), s.id, clothes[s.id]).length) clothes[s.id] = d.clothes[s.id];
    }
    out.clothes = clothes;
    const accessories = defaultAccessories();
    const rawAcc = raw && raw.accessories && typeof raw.accessories === 'object' ? raw.accessories : accessories;
    for (const s of ACCESSORY_SLOTS) {
      const id = rawAcc[s.id];
      if (pieceById(s.id, id) && pieceUnlocked(out, s.id, id)) accessories[s.id] = id;
    }
    out.accessories = accessories;
    out.outfit = 'modular';
    if (raw && typeof raw.race === 'string') out.race = raw.race;
    return out;
  }

  // ------------------------------------------------------------------ held weapons
  // Weapon meshes from the pack are authored far larger than a 1.77 m
  // traveller and their origins are not at the handle. Each entry records the
  // source long-axis length (`len`), the length the piece should have in the
  // hand (`target`) and the grip point in source coordinates (`grip`).
  // `cat` chooses the mount: how the mesh is turned inside the right hand and
  // where the palm sits in the hand bone's space (fingers +Y, thumb side +Z,
  // back of hand +X).
  const WEAPON_CATS = [
    { id: 'swords', items: ['sword_A', 'sword_B', 'sword_C', 'sword_D', 'sword_E'] },
    { id: 'axes', items: ['axe_A', 'axe_B', 'axe_C'] },
    { id: 'hammers', items: ['hammer_A', 'hammer_B', 'hammer_C'] },
    { id: 'polearms', items: ['spear_A', 'halberd'] },
    { id: 'bows', items: ['bow_A_withString', 'bow_B_withString', 'bow_A', 'bow_B'] },
    { id: 'fighting_staffs', items: ['staff_A', 'staff_B'] },
    { id: 'wizard_staffs', items: ['staff_crystal', 'staff_oak', 'staff_ember', 'staff_frost', 'staff_willow', 'staff_cleric', 'staff_wraith', 'staff_archmage'] },
    { id: 'wands', items: ['wand_A', 'wand_wooden'] },
    { id: 'daggers', items: ['dagger_A', 'dagger_B'] },
    { id: 'shields', items: ['shield_A', 'shield_B', 'shield_C'] },
    { id: 'fists', items: ['', 'fistweapon_A', 'fistweapon_A_stacked', 'fistweapon_B', 'fistweapon_B_stacked'] }
  ];
  // Pure-rotation finger grip presets (degrees around each phalanx curl axis).
  // Never scales or translates finger bones, preserving natural finger lengths.
  const HAND_GRIPS = {
    open:   { curl: [8, 12, 10],  thumb: [10, 14, 8],  spread: 0,  wrist: [0, 0, 0] },
    tight:  { curl: [56, 66, 46], thumb: [36, 40, 24], spread: 0,  wrist: [4, 0, -6] },
    medium: { curl: [46, 54, 38], thumb: [30, 34, 20], spread: 0,  wrist: [6, 0, -8] },
    wide:   { curl: [36, 42, 30], thumb: [24, 26, 16], spread: 2,  wrist: [4, 0, -6] },
    fist:   { curl: [66, 76, 58], thumb: [46, 50, 34], spread: 0,  wrist: [0, 0, 0] },
    bow:    { curl: [42, 48, 34], thumb: [26, 30, 18], spread: 2,  wrist: [0, 0, -4] },
    shield: { curl: [50, 58, 42], thumb: [32, 36, 22], spread: 0,  wrist: [0, 0, 0] }
  };

  // `rot` is the first-person mount (the raised hand's thumb side is up);
  // `rotTps` is the body/wardrobe mount, leaning the weapon outward and clear
  // of the torso so blades, hafts, and staffs never clip into the body.
  const WEAPON_MOUNT = {
    default:         { rot: [90, 0, 0],   rotTps: [125, 0, 0],   palm: [-0.024, 0.072, 0.008], armOut: 10 },
    swords:          { rot: [90, 0, 0],   rotTps: [122, 0, -14], palm: [-0.026, 0.074, 0.012], armOut: 14 },
    daggers:         { rot: [90, 0, 0],   rotTps: [118, 0, -10], palm: [-0.022, 0.070, 0.008], armOut: 8 },
    axes:            { rot: [90, 0, 0],   rotTps: [124, 0, -16], palm: [-0.028, 0.074, 0.012], armOut: 15 },
    hammers:         { rot: [90, 0, 0],   rotTps: [124, 0, -16], palm: [-0.028, 0.074, 0.012], armOut: 15 },
    polearms:        { rot: [90, 0, 0],   rotTps: [130, 0, 18],  palm: [-0.030, 0.076, 0.016], armOut: 18 },
    fighting_staffs: { rot: [90, 0, 0],   rotTps: [128, 0, 16],  palm: [-0.028, 0.074, 0.014], armOut: 16 },
    wizard_staffs:   { rot: [90, 0, 0],   rotTps: [136, 0, 26],  palm: [-0.032, 0.076, 0.016], armOut: 18 },
    wands:           { rot: [90, 0, 0],   rotTps: [108, 0, -8],  palm: [-0.020, 0.068, 0.008], armOut: 8 },
    bows:            { rot: [0, -90, -90], rotTps: [-90, 0, 90], palm: [-0.030, 0.072, 0.012], armOut: 14 },
    shields:         { rot: [0, 0, 180],  rotTps: [0, 14, 180],  palm: [-0.042, 0.072, 0.018], armOut: 16 },
    fists:           { rot: [0, 0, -90],  rotTps: [0, 0, -90],   palm: [0.014, 0.092, 0.004],  armOut: 6 }
  };
  const WEAPON_FIT = {
    sword_A: { cat: 'swords', len: 1.77, target: 1.02, grip: [0, -0.02, 0], thick: [0.64, 0.72], gripStyle: 'medium' },
    sword_B: { cat: 'swords', len: 1.79, target: 1.08, grip: [0, -0.04, 0], thick: [0.72, 0.76], gripStyle: 'medium' },
    sword_C: { cat: 'swords', len: 2.13, target: 1.14, grip: [0, 0.02, 0],  thick: [0.74, 0.78], gripStyle: 'medium' },
    sword_D: { cat: 'swords', len: 2.04, target: 1.24, grip: [0, -0.08, 0], thick: [0.72, 0.78], gripStyle: 'medium' },
    sword_E: { cat: 'swords', len: 3.25, target: 1.44, grip: [0, 0, 0],     thick: [0.78, 0.80], gripStyle: 'wide' },
    dagger_A: { cat: 'daggers', len: 1.29, target: 0.42, grip: [0, -0.07, 0], thick: [0.68, 0.74], gripStyle: 'tight' },
    dagger_B: { cat: 'daggers', len: 1.36, target: 0.45, grip: [0, -0.04, 0], thick: [0.70, 0.74], gripStyle: 'tight' },
    axe_A: { cat: 'axes', len: 1.16, target: 0.76, grip: [0, 0, 0],     thick: [0.76, 0.76], gripStyle: 'medium' },
    axe_B: { cat: 'axes', len: 1.66, target: 0.96, grip: [0, 0.04, 0],  thick: [0.78, 0.78], gripStyle: 'medium' },
    axe_C: { cat: 'axes', len: 1.35, target: 0.86, grip: [0, -0.12, 0], thick: [0.76, 0.76], gripStyle: 'medium' },
    hammer_A: { cat: 'hammers', len: 1.14, target: 0.74, grip: [0, 0, 0],    thick: [0.78, 0.78], gripStyle: 'medium' },
    hammer_B: { cat: 'hammers', len: 1.51, target: 0.88, grip: [0, 0, 0],    thick: [0.78, 0.78], gripStyle: 'wide' },
    hammer_C: { cat: 'hammers', len: 1.39, target: 0.90, grip: [0, 0.1, 0],  thick: [0.80, 0.80], gripStyle: 'wide' },
    spear_A: { cat: 'polearms', len: 3.14, target: 1.95, grip: [0, -0.2, 0],  thick: [0.82, 0.82], gripStyle: 'wide' },
    halberd: { cat: 'polearms', len: 2.75, target: 2.02, grip: [0, -0.15, 0], thick: [0.82, 0.82], gripStyle: 'wide' },
    staff_A: { cat: 'fighting_staffs', len: 2.15, target: 1.72, grip: [0, 0, 0],    thick: [0.78, 0.78], gripStyle: 'medium' },
    staff_B: { cat: 'fighting_staffs', len: 2.32, target: 1.78, grip: [0, 0.35, 0], thick: [0.80, 0.80], gripStyle: 'medium' },
    wand_A: { cat: 'wands', len: 1.16, target: 0.44, grip: [0, -0.05, 0], thick: [0.74, 0.74], gripStyle: 'tight' },
    // approved new packs: StationSupply sample (grip pivots, real scale) and
    // Fantasy Staffs (shaft-bottom pivots, 1.84–2.08 m tall, held at the shaft)
    staff_crystal:  { cat: 'wizard_staffs', len: 1.60, target: 1.65, grip: [0, 0, 0],    thick: [0.92, 0.92], gripStyle: 'medium' },
    wand_wooden:    { cat: 'wands',         len: 0.35, target: 0.38, grip: [0, 0, 0],    thick: [0.90, 0.90], gripStyle: 'tight' },
    staff_oak:      { cat: 'wizard_staffs', len: 1.87, target: 1.68, grip: [0, 0.80, 0], thick: [0.90, 0.90], gripStyle: 'medium' },
    staff_ember:    { cat: 'wizard_staffs', len: 1.88, target: 1.70, grip: [0, 0.80, 0], thick: [0.90, 0.90], gripStyle: 'medium' },
    staff_frost:    { cat: 'wizard_staffs', len: 2.02, target: 1.74, grip: [0, 0.88, 0], thick: [0.90, 0.90], gripStyle: 'medium' },
    staff_willow:   { cat: 'wizard_staffs', len: 1.84, target: 1.66, grip: [0, 0.78, 0], thick: [0.90, 0.90], gripStyle: 'medium' },
    staff_cleric:   { cat: 'wizard_staffs', len: 1.92, target: 1.74, grip: [0, 0.84, 0], thick: [0.90, 0.90], gripStyle: 'medium' },
    staff_wraith:   { cat: 'wizard_staffs', len: 2.08, target: 1.78, grip: [0, 0.90, 0], thick: [0.90, 0.90], gripStyle: 'medium' },
    staff_archmage: { cat: 'wizard_staffs', len: 1.96, target: 1.82, grip: [0, 0.86, 0], thick: [0.90, 0.90], gripStyle: 'medium' },
    bow_A:            { cat: 'bows', len: 1.96, target: 1.55, grip: [0, 0, 0], thick: [0.85, 0.85], gripStyle: 'bow' },
    bow_A_withString: { cat: 'bows', len: 1.96, target: 1.55, grip: [0, 0, 0], thick: [0.85, 0.85], gripStyle: 'bow' },
    bow_B:            { cat: 'bows', len: 1.92, target: 1.50, grip: [0, 0, 0], thick: [0.85, 0.85], gripStyle: 'bow' },
    bow_B_withString: { cat: 'bows', len: 1.92, target: 1.50, grip: [0, 0, 0], thick: [0.85, 0.85], gripStyle: 'bow' },
    shield_A: { cat: 'shields', len: 0.98, target: 0.78, grip: [0, -0.06, -0.135], thick: [0.95, 0.90], gripStyle: 'shield' },
    shield_B: { cat: 'shields', len: 1.33, target: 0.90, grip: [0, -0.11, -0.14],  thick: [0.95, 0.90], gripStyle: 'shield' },
    shield_C: { cat: 'shields', len: 1.33, target: 0.90, grip: [0, 0, -0.14],      thick: [0.95, 0.90], gripStyle: 'shield' },
    fistweapon_A:         { cat: 'fists', len: 0.32, target: 0.13, grip: [0, 0, 0],    thick: [0.92, 0.92], gripStyle: 'fist', paired: true },
    fistweapon_A_stacked: { cat: 'fists', len: 0.43, target: 0.17, grip: [0, 0, 0],    thick: [0.92, 0.92], gripStyle: 'fist', paired: true },
    fistweapon_B:         { cat: 'fists', len: 0.52, target: 0.20, grip: [0, 0.02, 0], thick: [0.90, 0.90], gripStyle: 'fist', paired: true },
    fistweapon_B_stacked: { cat: 'fists', len: 0.69, target: 0.26, grip: [0, 0.02, 0], thick: [0.88, 0.88], gripStyle: 'fist', paired: true }
  };
  // First-person viewmodel pose tweaks per weapon category. The mirrored
  // viewmodel rides the raised hand (Idle_Torch_Loop), so `pos`/`rot` nudge
  // the whole arm in camera space, `hand` is a wrist euler delta in hand
  // space, and `scale`/`off` adjust only the weapon (hand-local offset) so a
  // shield can sit lower-left without dragging the arm with it. `mirror:
  // false` keeps the arm on the left of the screen for shields.
  const VM_TWEAK = {
    default: { pos: [0, 0, 0], rot: [0, 180, 0], hand: [0, 0, 0], scale: 1 },
    axes: { pos: [0, 0, 0], rot: [0, 180, 0], hand: [-30, 0, 0], scale: 1 },
    hammers: { pos: [0, 0, 0], rot: [0, 180, 0], hand: [-30, 0, 0], scale: 1 },
    polearms: { pos: [0, 0, 0], rot: [0, 180, 0], hand: [-35, 0, 0], scale: 1 },
    fighting_staffs: { pos: [0.02, -0.02, 0], rot: [0, 180, 0], hand: [-38, 8, 0], scale: 1 },
    wizard_staffs: { pos: [0.04, -0.03, 0.02], rot: [0, 180, 0], hand: [-52, 0, 0], scale: 1 },
    wands: { pos: [-0.01, 0.02, -0.02], rot: [0, 180, 0], hand: [-18, -6, 0], scale: 1 },
    shields: { pos: [0, 0, 0], rot: [0, 180, 0], hand: [-90, 0, 180], scale: 0.62, off: [0.05, 0.02, 0.05], mirror: false }
  };
  function weaponCategory(id) {
    for (const c of WEAPON_CATS) if (c.items.indexOf(id) >= 0) return c.id;
    return 'swords';
  }
  function weaponFit(id) {
    const f = WEAPON_FIT[id];
    if (!f) return null;
    const m = WEAPON_MOUNT[f.cat] || WEAPON_MOUNT.default;
    return {
      id, cat: f.cat, len: f.len, target: f.target, scale: f.target / f.len,
      thick: (f.thick || [1, 1]).slice(),
      gripStyle: f.gripStyle || 'medium',
      paired: !!f.paired,
      armOut: m.armOut || 0,
      grip: f.grip.slice(), rot: m.rot.slice(), rotTps: (m.rotTps || m.rot).slice(), palm: m.palm.slice()
    };
  }

  // ------------------------------------------------------------------ stat sheet
  // The eight traveller attributes shown as bars in the Wardrobe. Strength and
  // Agility are derived ratings (50 is the common baseline) that follow the
  // real rule outputs — spell/melee power, health, speed, jump and path nodes.
  const STAT_SHEET = [
    { key: 'maxHealth', label: 'stat.health', tone: '#a94b46' },
    { key: 'maxMana', label: 'stat.mana', tone: '#4f7fb5' },
    { key: 'power', label: 'stat.power', tone: '#9b6bd6' },
    { key: 'strength', label: 'stat.strength', tone: '#c96b4a' },
    { key: 'agility', label: 'stat.agility', tone: '#4fa88a' },
    { key: 'defence', label: 'stat.defence', tone: '#8c8f99' },
    { key: 'moveSpeed', label: 'stat.speed', tone: '#c9a44c' },
    { key: 'manaRegen', label: 'stat.manaRegen', tone: '#5b8fd6' }
  ];

  function statSheet(state) {
    const st = state || createState(0);
    const m = modifiers(st);
    const b = branchPoints(st);
    const str = Math.max(1, Math.min(150, Math.round(50 + (m.power - 1) * 90 + (m.maxHealth - 100) * 0.35 + (b.strength || 0) * 4)));
    const agi = Math.max(1, Math.min(150, Math.round(50 + (m.moveSpeed - BASE_STATS.moveSpeed) * 40 + (m.jump - BASE_STATS.jump) * 14 + (b.agility || 0) * 4)));
    const def = Math.min(0.75, Math.max(0, m.armour));
    const rows = [
      { key: 'maxHealth', value: m.maxHealth, text: String(Math.round(m.maxHealth)), min: 0, max: 250 },
      { key: 'maxMana', value: m.maxMana, text: String(Math.round(m.maxMana)), min: 0, max: 250 },
      { key: 'power', value: m.power, text: (m.power >= 1 ? '+' : '') + Math.round((m.power - 1) * 100) + '%', min: 0.5, max: 2.5 },
      { key: 'strength', value: str, text: String(str), min: 0, max: 150 },
      { key: 'agility', value: agi, text: String(agi), min: 0, max: 150 },
      { key: 'defence', value: def, text: Math.round(def * 100) + '%', min: 0, max: 0.75 },
      { key: 'moveSpeed', value: m.moveSpeed, text: m.moveSpeed.toFixed(1) + ' m/s', min: 3, max: 9 },
      { key: 'manaRegen', value: m.manaRegen, text: m.manaRegen.toFixed(1) + '/s', min: 0, max: 5 }
    ];
    const stats = STAT_SHEET.map((meta) => {
      const r = rows.find((x) => x.key === meta.key);
      const frac = Math.max(0.02, Math.min(1, (r.value - r.min) / (r.max - r.min)));
      return { key: meta.key, label: meta.label, tone: meta.tone, value: r.value, text: r.text, frac: Math.round(frac * 1000) / 1000 };
    });
    return {
      stats,
      race: st.race || null,
      calling: st.cls || null,
      points: Number(st.points) || 0,
      spent: Object.keys(st.allocated || {}).filter((k) => st.allocated[k]).length
    };
  }

  function weaponOwned(look, id) {
    if (!id) return true; // bare hands (unarmed) are always available
    const list = (look && Array.isArray(look.ownedWeapons)) ? look.ownedWeapons : [];
    return list.indexOf(id) >= 0;
  }
  function grantWeapon(look, id) {
    if (!look || !id || !WEAPON_FIT[id]) return false;
    if (!Array.isArray(look.ownedWeapons)) look.ownedWeapons = [];
    if (look.ownedWeapons.indexOf(id) >= 0) return false;
    look.ownedWeapons.push(id);
    return true;
  }
  function equipWeapon(look, id) {
    if (!look) return { ok: false, reason: 'invalid' };
    if (!id) { look.weapon = ''; return { ok: true, id: '' }; }
    if (!WEAPON_FIT[id]) return { ok: false, reason: 'unknown' };
    if (!weaponOwned(look, id)) return { ok: false, reason: 'locked' };
    look.weapon = id;
    return { ok: true, id };
  }

  return {
    BRANCHES, NODES, BASE_STATS, CLASSES, RACES,
    createState, canAllocate, allocate, refund, takeCalling, modifiers, branchPoints, classOf, callingOf, raceOf,
    classById, raceById, startingPoints, byBranch,
    SKIN_TONES, EYE_TONES, HEIGHT_MIN, HEIGHT_MAX, CLOTH_SLOTS, CLOTH_PIECES, ACCESSORY_SLOTS, ACCESSORY_PIECES, visualPart,
    DEFAULT_UNLOCKED, CLOTHING_SETS, CLOTHING_SET_PRICE, buyClothingSet, PIECE_CONFLICTS, STAT_SHEET,
    skinToneIndex, eyeToneIndex, skinMaterialName, eyeMaterialName,
    WEAPON_CATS, WEAPON_MOUNT, WEAPON_FIT, VM_TWEAK, HAND_GRIPS, weaponCategory, weaponFit,
    weaponOwned, grantWeapon, equipWeapon,
    defaultLook, defaultClothes, defaultAccessories, clothesFromOutfit, pieceById, pieceUnlocked, piecesConflict,
    pieceClashes, equipPiece, emptyPiece, rigParts, sanitiseLook, statSheet
  };
});
