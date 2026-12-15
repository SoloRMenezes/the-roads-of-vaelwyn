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
    jump: 5.4,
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

  return {
    BRANCHES, NODES, BASE_STATS, CLASSES, RACES,
    createState, canAllocate, allocate, refund, takeCalling, modifiers, branchPoints, classOf, callingOf, raceOf,
    classById, raceById, startingPoints, byBranch
  };
});
