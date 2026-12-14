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

  const CLASSES = [
    { id: 'archmage', name: 'Archmage', test: (b) => b.arcane >= 8 && b.mana >= 5 },
    { id: 'battlemage', name: 'Battlemage', test: (b) => b.arcane >= 4 && b.strength >= 4 },
    { id: 'warden', name: 'Warden', test: (b) => b.defence >= 5 && b.health >= 4 },
    { id: 'druid', name: 'Druid', test: (b) => b.utility >= 4 && b.arcane >= 4 },
    { id: 'scout', name: 'Scout', test: (b) => b.agility >= 4 && b.utility >= 4 },
    { id: 'juggernaut', name: 'Juggernaut', test: (b) => b.strength >= 6 && b.defence >= 4 },
    { id: 'wanderer', name: 'Wanderer', test: () => true }
  ];

  function createState(points) {
    return { points: points === undefined ? 0 : points, allocated: {}, element: 'fire' };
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

  function modifiers(state) {
    const mods = Object.assign({}, BASE_STATS, { elements: {} });
    mods.power = 1;
    mods.costDiscount = 0;
    mods.moveSpeed = BASE_STATS.moveSpeed;
    for (const id of Object.keys(state.allocated)) {
      if (!state.allocated[id]) continue;
      const fx = NODES[id].effects || {};
      for (const k of Object.keys(fx)) {
        if (k === 'element' || k === 'elementChoice') continue;
        if (typeof fx[k] === 'boolean') mods[k] = fx[k];
        else mods[k] = (mods[k] || 0) + fx[k];
      }
      if (fx.element) {
        for (const el of Object.keys(fx.element)) mods.elements[el] = (mods.elements[el] || 1) + fx.element[el];
      }
    }
    // element choice node
    if (Object.keys(state.allocated).some((k) => state.allocated[k] && NODES[k].effects && NODES[k].effects.elementChoice)) {
      mods.elements[state.element || 'fire'] = (mods.elements[state.element || 'fire'] || 1) + 0.2;
    }
    return mods;
  }

  function branchPoints(state) {
    const out = {};
    for (const b of Object.keys(BRANCHES)) out[b] = 0;
    for (const id of Object.keys(state.allocated)) {
      if (!state.allocated[id]) continue;
      const node = NODES[id];
      out[node.branch] = (out[node.branch] || 0) + node.cost;
      if (node.second) out[node.second] = (out[node.second] || 0) + node.cost;
    }
    return out;
  }

  function classOf(state) {
    const b = branchPoints(state);
    return CLASSES.find((c) => c.test(b)) || CLASSES[CLASSES.length - 1];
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
    BRANCHES, NODES, BASE_STATS, CLASSES,
    createState, canAllocate, allocate, refund, modifiers, branchPoints, classOf, byBranch
  };
});
