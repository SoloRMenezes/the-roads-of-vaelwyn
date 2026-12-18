/*
 * Vaelwyn life — engine-free plans for NPCs, farm and wild animals and the
 * hostile roster. No PlayCanvas, no DOM: the runtime turns these plans into
 * rigged entities, and the node tests assert settlement roles, guards only in
 * cities, animal placement and deterministic output.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynLife = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  function mulberry(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rngFor(seed, salt) {
    return mulberry((hashStr(String(seed)) ^ Math.imul(hashStr(String(salt)), 2654435761)) >>> 0);
  }
  function pick(list, r) { return list[Math.floor(r() * list.length) % list.length]; }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // the four customisable character GLBs (UBC/outfits) share the UAL rig
  const UAL_MODELS = ['male_peasant', 'male_ranger', 'female_peasant', 'female_ranger'];

  // ------------------------------------------------------------------ enemies
  // Each type carries its own stats, model, clip bank and attack style:
  //   melee  — closes to `range` and swings; `atk` is the one-shot clip
  //   ranged — holds `keepAway` distance and fires projectiles
  //   hop    — static rig (Imp/Puglin): procedural hop/lunge, no clip bank
  const ENEMY_TYPES = {
    bandit: {
      label: 'Bandit', model: 'male_peasant', bank: 'ual', tint: [0.78, 0.66, 0.56],
      hp: 38, dmg: 8, speed: 1.0, detect: 15, range: 1.9, cd: 1.15, atk: 'Sword_Attack',
      attackGesture: 'slash', points: 2
    },
    hostile_knight: {
      label: 'Hostile Knight', model: 'male_ranger', bank: 'ual', tint: [0.66, 0.7, 0.82],
      hp: 92, dmg: 15, speed: 0.8, detect: 16, range: 2.1, cd: 1.55, atk: 'Sword_Attack',
      attackGesture: 'slash', points: 4, heavy: true
    },
    rogue: {
      label: 'Rogue Adventurer', model: 'female_ranger', bank: 'ual', tint: [0.74, 0.62, 0.7],
      hp: 32, dmg: 7, speed: 1.38, detect: 17, range: 1.7, cd: 0.85, atk: 'Sword_Regular_A',
      attackGesture: 'slash', points: 3
    },
    dark_mage: {
      label: 'Dark Mage', model: 'female_peasant', bank: 'ual', tint: [0.62, 0.5, 0.86],
      hp: 28, dmg: 9, speed: 0.85, detect: 20, range: 11, cd: 2.1, cast: 'Spell_Simple_Shoot',
      ranged: 'bolt', keepAway: 6, points: 3
    },
    archer: {
      label: 'Bandit Archer', model: 'male_ranger', bank: 'ual', tint: [0.68, 0.76, 0.54],
      hp: 30, dmg: 8, speed: 0.95, detect: 23, range: 14, cd: 1.9, cast: 'OverhandThrow',
      ranged: 'arrow', keepAway: 8, points: 3
    },
    imp: {
      label: 'Imp', model: 'imp', bank: 'static',
      hp: 40, dmg: 9, speed: 1.25, detect: 15, range: 1.8, cd: 1.0, hop: true,
      demon: true, points: 3
    },
    puglin: {
      label: 'Puglin', model: 'puglin', bank: 'static',
      hp: 26, dmg: 6, speed: 1.05, detect: 13, range: 1.6, cd: 0.9, hop: true,
      demon: true, points: 2
    },
    wolf_grey: {
      label: 'Grey Wolf', model: 'wolf_grey', bank: 'npc',
      hp: 32, dmg: 8, speed: 1.45, detect: 15, range: 1.8, cd: 1.0, atk: 'attack',
      keepRange: true, points: 2
    },
    wolf_alpha: {
      label: 'Alpha Wolf', model: 'wolf_alpha', bank: 'npc', scale: 1.12,
      hp: 60, dmg: 12, speed: 1.35, detect: 17, range: 2.1, cd: 1.15, atk: 'attack',
      elite: true, keepRange: true, points: 4
    },
    wolf_white: {
      label: 'White Wolf', model: 'wolf_white', bank: 'npc',
      hp: 46, dmg: 10, speed: 1.5, detect: 18, range: 1.9, cd: 1.0, atk: 'attack',
      demon: true, keepRange: true, points: 3
    },
    wolf_pup: {
      label: 'Wolf Pup', model: 'wolf_pup', bank: 'npc', scale: 0.95,
      hp: 16, dmg: 4, speed: 1.4, detect: 12, range: 1.5, cd: 0.9, atk: 'attack',
      keepRange: true, points: 1
    }
  };

  // which enemy types a chunk settles with (before the Demon Realm multiplier)
  function enemyRoster(biome, demon, r, count) {
    const out = [];
    const mortal = {
      woodland: ['bandit', 'bandit', 'archer', 'rogue', 'dark_mage', 'bandit', 'hostile_knight'],
      pinewood: ['bandit', 'archer', 'archer', 'rogue', 'dark_mage', 'hostile_knight'],
      meadow: ['bandit', 'rogue', 'archer', 'dark_mage', 'bandit'],
      wetland: ['bandit', 'dark_mage', 'rogue', 'archer'],
      swamp: ['bandit', 'dark_mage', 'rogue', 'archer'],
      highland: ['hostile_knight', 'bandit', 'rogue', 'archer'],
      snowy: ['hostile_knight', 'archer', 'dark_mage', 'rogue'],
      desert: ['bandit', 'rogue', 'archer', 'dark_mage'],
      beach: ['bandit', 'rogue'],
      town: ['bandit', 'rogue']
    };
    const demons = ['imp', 'imp', 'puglin', 'puglin', 'dark_mage', 'imp', 'hostile_knight', 'imp'];
    for (let i = 0; i < count; i++) {
      const pool = demon ? demons : (mortal[biome] || mortal.meadow);
      const t = pick(pool, r);
      // knights are rare outside the Demon Realm
      if (!demon && t === 'hostile_knight' && r() < 0.55) out.push(pick(mortal[biome] || mortal.meadow, r));
      else out.push(t);
    }
    return out;
  }

  // ---------------------------------------------------------------- NPC roles
  // Every friendly human uses one of the four shared human models or a
  // UBC/outfits character; tint + scale + role make the customised people
  // (chief, prefect, merchant, blacksmith, adventurer, guard...) distinct.
  // Each calling gets its own silhouette or tint so a chief, prefect, merchant
  // and blacksmith never look like copies of one farmer.
  // No whole-model tints on villagers: the imported NPCs can share one
  // combined body/clothing/skin atlas, so multiplying a role colour over every
  // material darkens skin and cloth alike (blacksmith 0.54/0.45/0.4 read as
  // scorched brown). Roles are told apart by model, bank, scale, silhouette,
  // activity and placement; any clothing recolour belongs to validated clothing
  // slots in game.js (dressRig), never to a blanket tint or a forced skin tone.
  const NPC_ROLES = {
    chief:     { model: 'farmer', tint: null, scale: 1.05, activity: 'talk', speed: 1.0, wander: 6 },
    prefect:   { model: 'male_peasant', bank: 'ual', tint: null, scale: 1.04, activity: 'talk', speed: 1.05, wander: 7 },
    guard:     { model: 'knight', tint: null, scale: 1.02, activity: 'patrol', speed: 1.25, wander: 22, guard: true },
    merchant:  { model: 'villager_woman', tint: null, scale: 1.0, activity: 'trade', speed: 0.95, wander: 5 },
    blacksmith:{ model: 'farmer', tint: null, scale: 1.07, activity: 'forge', speed: 0.95, wander: 4 },
    farmer:    { model: 'farmer', tint: null, scale: 0.99, activity: 'farm', speed: 1.0, wander: 14 },
    villager:  { model: 'villager_woman', tint: null, scale: 0.97, activity: 'stroll', speed: 0.95, wander: 16 },
    villager_m:{ model: 'farmer', tint: null, scale: 1.0, activity: 'stroll', speed: 1.0, wander: 16 },
    adventurer:{ model: 'male_ranger', bank: 'ual', tint: null, scale: 1.0, activity: 'adventurer', speed: 1.05, wander: 18 },
    innkeeper: { model: 'villager_woman', tint: null, scale: 1.0, activity: 'trade', speed: 0.95, wander: 5 },
    fairy:     { model: 'fairy', scale: 2.0, activity: 'fairy', speed: 1.6, wander: 9, fly: 1.0, tint: null }
  };

  function lanePoint(rng, R, roadHalf, minT) {
    const t = minT + rng() * Math.max(1, R * 0.62 - minT);
    const side = rng() < 0.5 ? -1 : 1;
    const lat = (rng() * 2 - 1) * Math.min(roadHalf - 0.4, 1.9);
    if (rng() < 0.5) return { x: side * t, z: lat };
    return { x: lat, z: side * t };
  }
  function plazaPoint(rng, clear) {
    const a = rng() * Math.PI * 2;
    const rr = Math.max(4.4, clear * 0.7) + rng() * 1.4;
    return { x: Math.cos(a) * rr, z: Math.sin(a) * rr };
  }

  function addNpc(list, marker, r, roleName, spot) {
    const role = NPC_ROLES[roleName];
    const bank = role.bank || (/^(male|female)_/.test(role.model) ? 'ual' : 'npc');
    const model = role.model;
    list.npcs.push({
      role: roleName,
      model: bank === 'ual' ? (role.model || role.actor) : model,
      bank: bank === 'ual' ? 'ual' : 'npc',
      activity: role.activity,
      speed: role.speed,
      wander: role.wander,
      fly: role.fly || 0,
      guard: !!role.guard,
      tint: role.tint || null,
      scale: role.scale || 1,
      x: marker.x + spot.x,
      z: marker.z + spot.z,
      yaw: Math.round(r() * 360),
      homeX: marker.x + spot.x,
      homeZ: marker.z + spot.z,
      siteId: marker.id,
      siteKind: marker.kind,
      siteX: marker.x, siteZ: marker.z, siteR: marker.radius || 40
    });
  }
  function addAnimal(list, marker, r, species, model, spot, role) {
    list.animals.push({
      species, model,
      bank: ['imp', 'puglin'].includes(model) ? 'static' : 'npc',
      role: role || 'farm',
      scale: 1,
      x: marker.x + spot.x,
      z: marker.z + spot.z,
      yaw: Math.round(r() * 360),
      homeX: marker.x + spot.x,
      homeZ: marker.z + spot.z,
      siteId: marker.id,
      siteKind: marker.kind,
      siteX: marker.x, siteZ: marker.z, siteR: marker.radius || 40
    });
  }

  // Each yard is streamed with its own chunk, even in a large city.
  function planLivestock(yard, seed) {
    const marker = { id: yard.id, kind: 'farm', x: yard.x, z: yard.z, radius: 16 };
    const r = rngFor(seed, yard.id), out = { animals: [] };
    const species = ['cow', 'sheep', 'pig', 'sheep', 'goat', 'cow', 'pig', 'sheep', 'goat'];
    const models = {
      cow: pick(['hp_cow', 'sw_cow'], r), sheep: pick(['hp_sheep', 'sw_sheep'], r),
      pig: pick(['hp_pig', 'sw_pig'], r), goat: 'sw_goat'
    };
    for (let i = 0; i < species.length; i++) {
      const s = species[i];
      addAnimal(out, marker, r, s, models[s], { x: (i % 3 - 1) * 3.7,
        z: (Math.floor(i / 3) - 1) * 3 }, 'graze');
      out.animals[out.animals.length - 1].yard = yard;
    }
    for (const side of [-1, 1]) {
      addAnimal(out, marker, r, 'rooster', 'rooster', { x: side * 5.2, z: 3.8 }, 'wander');
      out.animals[out.animals.length - 1].yard = yard;
    }
    return out.animals;
  }

  // Deterministic settlement population: roles, occupations and livestock.
  // Guards (knight model) appear only in cities.
  function planSettlement(marker, seed) {
    const r = rngFor(seed, marker.id + '|' + marker.kind);
    const R = marker.radius || 40;
    const kind = marker.kind;
    const roadHalf = kind === 'city' ? 3.2 : kind === 'town' ? 2.9 : 2.2;   // matches settlements.js
    const clear = kind === 'city' ? 9 : kind === 'town' ? 7.5 : 5.5;
    const out = { npcs: [], animals: [] };
    if (marker.abandoned || marker.ruin || !marker.safe) return out;
    const lane = () => lanePoint(r, R, roadHalf, 7);
    const plaza = () => plazaPoint(r, clear);

    if (kind === 'hamlet') {
      // hamlets: a chief's household and two or three farm families around the
      // green. No guards, no prefect, no market; everyone is within the lanes.
      const verge = () => {
        const s = r() < 0.5 ? -1 : 1, t = 8.2 + r() * 1.1, lat = (r() < 0.5 ? -1 : 1) * 1.8;
        return r() < 0.5 ? { x: s * t, z: lat } : { x: lat, z: s * t };
      };
      addNpc(out, marker, r, 'chief', { x: 3.4, z: 3.3 });
      addNpc(out, marker, r, 'farmer', lane());
      addNpc(out, marker, r, 'farmer', lane());
      addNpc(out, marker, r, 'villager', lane());
      if (r() < 0.7) addNpc(out, marker, r, 'villager_m', lane());
      if (r() < 0.35) addNpc(out, marker, r, 'merchant', lane());
      if (r() < 0.25) addNpc(out, marker, r, 'adventurer', lane());
      const models = { cow: pick(['hp_cow', 'sw_cow'], r), sheep: pick(['hp_sheep', 'sw_sheep'], r), pig: pick(['hp_pig', 'sw_pig'], r) };
      addAnimal(out, marker, r, 'cow', models.cow, verge(), 'graze');
      addAnimal(out, marker, r, 'sheep', models.sheep, verge(), 'graze');
      if (r() < 0.7) addAnimal(out, marker, r, 'sheep', models.sheep, verge(), 'graze');
      addAnimal(out, marker, r, 'pig', models.pig, verge(), 'graze');
      addAnimal(out, marker, r, 'goat', 'sw_goat', verge(), 'graze');
      addAnimal(out, marker, r, 'rooster', 'rooster', verge(), 'wander');
      if (r() < 0.8) addAnimal(out, marker, r, 'dog', 'hp_dog', lane(), 'pet');
      if (r() < 0.3) addAnimal(out, marker, r, 'horse', pick(['hp_horse', 'horse'], r), verge(), 'graze');
    } else if (kind === 'village') {
      addNpc(out, marker, r, 'chief', plaza());
      addNpc(out, marker, r, 'farmer', lane());
      addNpc(out, marker, r, 'farmer', lane());
      addNpc(out, marker, r, 'villager', lane());
      addNpc(out, marker, r, 'villager_m', plaza());
      if (r() < 0.75) addNpc(out, marker, r, 'merchant', plaza());
      if (r() < 0.6) addNpc(out, marker, r, 'adventurer', lane());
      if (r() < 0.5) addNpc(out, marker, r, 'fairy', { x: (r() < 0.5 ? -1 : 1) * R * 0.6, z: (r() < 0.5 ? -1 : 1) * R * 0.45 });
      // livestock around the crofts (handpainted rigged models + shared props)
      const models = { cow: pick(['hp_cow', 'sw_cow'], r), sheep: pick(['hp_sheep', 'sw_sheep'], r), pig: pick(['hp_pig', 'sw_pig'], r) };
      const spots = [[R * 0.52, R * 0.52], [-R * 0.52, R * 0.52], [R * 0.52, -R * 0.52], [-R * 0.52, -R * 0.52]];
      const field = (i) => {
        const s = spots[i % spots.length];
        return { x: s[0] + (r() - 0.5) * 4, z: s[1] + (r() - 0.5) * 4 };
      };
      addAnimal(out, marker, r, 'cow', models.cow, field(0), 'graze');
      addAnimal(out, marker, r, 'cow', models.cow, field(1), 'graze');
      addAnimal(out, marker, r, 'sheep', models.sheep, field(0), 'graze');
      addAnimal(out, marker, r, 'sheep', models.sheep, field(2), 'graze');
      addAnimal(out, marker, r, 'sheep', models.sheep, field(3), 'graze');
      addAnimal(out, marker, r, 'pig', models.pig, field(1), 'graze');
      addAnimal(out, marker, r, 'goat', 'sw_goat', field(2), 'graze');
      addAnimal(out, marker, r, 'rooster', 'rooster', lane(), 'wander');
      addAnimal(out, marker, r, 'rooster', 'rooster', plaza(), 'wander');
      addAnimal(out, marker, r, 'dog', 'hp_dog', lane(), 'pet');
      if (r() < 0.5) addAnimal(out, marker, r, 'horse', pick(['hp_horse', 'horse'], r), field(3), 'graze');
    } else if (kind === 'town') {
      addNpc(out, marker, r, 'prefect', plaza());
      addNpc(out, marker, r, 'blacksmith', { x: clear * 0.62 + 1, z: -clear * 0.58 - 1 });
      addNpc(out, marker, r, 'merchant', plaza());
      addNpc(out, marker, r, 'merchant', plaza());
      addNpc(out, marker, r, 'farmer', lane());
      addNpc(out, marker, r, 'farmer', lane());
      addNpc(out, marker, r, 'villager', lane());
      addNpc(out, marker, r, 'villager', lane());
      addNpc(out, marker, r, 'villager_m', plaza());
      if (r() < 0.7) addNpc(out, marker, r, 'adventurer', lane());
      if (r() < 0.3) addNpc(out, marker, r, 'fairy', lane());
      const models = { cow: pick(['hp_cow', 'sw_cow'], r), sheep: pick(['hp_sheep', 'sw_sheep'], r), pig: pick(['hp_pig', 'sw_pig'], r) };
      const spots = [[R * 0.42, R * 0.42], [-R * 0.42, R * 0.42], [R * 0.42, -R * 0.42], [-R * 0.42, -R * 0.42]];
      const field = (i) => ({ x: spots[i][0] + (r() - 0.5) * 4, z: spots[i][1] + (r() - 0.5) * 4 });
      addAnimal(out, marker, r, 'cow', models.cow, field(0), 'graze');
      addAnimal(out, marker, r, 'sheep', models.sheep, field(1), 'graze');
      addAnimal(out, marker, r, 'sheep', models.sheep, field(2), 'graze');
      addAnimal(out, marker, r, 'pig', models.pig, field(3), 'graze');
      addAnimal(out, marker, r, 'horse', pick(['hp_horse', 'horse'], r), lane(), 'idle');
      addAnimal(out, marker, r, 'dog', 'hp_dog', plaza(), 'pet');
      addAnimal(out, marker, r, 'rooster', 'rooster', lane(), 'wander');
      addAnimal(out, marker, r, 'goat', 'sw_goat', field(0), 'graze');
    } else if (kind === 'city') {
      // professional guards exist only in cities: gate and castle watch
      for (let i = 0; i < 2; i++) {
        const a = Math.PI * (0.1 + i * 0.8) + r() * 0.3;
        addNpc(out, marker, r, 'guard', { x: Math.cos(a) * R * 0.5, z: Math.sin(a) * R * 0.5 });
      }
      for (let i = 0; i < 3; i++) addNpc(out, marker, r, 'guard', lane());
      addNpc(out, marker, r, 'prefect', plaza());
      addNpc(out, marker, r, 'blacksmith', { x: clear * 0.6, z: -clear * 0.6 });
      addNpc(out, marker, r, 'blacksmith', { x: -R * 0.3, z: R * 0.42 });
      for (let i = 0; i < 3; i++) addNpc(out, marker, r, 'merchant', plaza());
      for (let i = 0; i < 2; i++) addNpc(out, marker, r, 'adventurer', lane());
      for (let i = 0; i < 4; i++) addNpc(out, marker, r, i % 2 ? 'villager' : 'villager_m', lane());
      addNpc(out, marker, r, 'farmer', lane());
      if (r() < 0.25) addNpc(out, marker, r, 'fairy', lane());
      const lane2 = () => lanePoint(r, R, roadHalf, 12);
      addAnimal(out, marker, r, 'horse', pick(['hp_horse', 'horse'], r), lane2(), 'idle');
      addAnimal(out, marker, r, 'horse', pick(['hp_horse', 'horse'], r), lane2(), 'idle');
      addAnimal(out, marker, r, 'dog', 'hp_dog', plaza(), 'pet');
      addAnimal(out, marker, r, 'dog', 'hp_dog', lane2(), 'pet');
      addAnimal(out, marker, r, 'rooster', 'rooster', plaza(), 'wander');
      addAnimal(out, marker, r, 'goat', 'sw_goat', lane2(), 'wander');
    } else if (kind === 'inn') {
      addNpc(out, marker, r, 'innkeeper', { x: 5.8, z: -5.2 });
      addNpc(out, marker, r, 'adventurer', { x: -5.4, z: 5.6 });
      if (r() < 0.7) addNpc(out, marker, r, 'villager', { x: 5.6, z: 5.4 });
      addAnimal(out, marker, r, 'horse', pick(['hp_horse', 'horse'], r), { x: -5.6, z: -5.2 }, 'idle');
      addAnimal(out, marker, r, 'rooster', 'rooster', { x: 4.4, z: 6.2 }, 'wander');
      addAnimal(out, marker, r, 'dog', 'hp_dog', { x: -5.8, z: 5.4 }, 'pet');
    }
    if (Array.isArray(marker.livestockYards)) {
      // Farm animals belong to the fenced yard that the settlement builder made.
      const farm = new Set(['cow', 'sheep', 'pig', 'goat', 'rooster']);
      out.animals = out.animals.filter(a => !farm.has(a.species));
      for (const yard of marker.livestockYards) out.animals.push(...planLivestock(yard, seed));
    }
    return out;
  }

  // ------------------------------------------------------------------ wildlife
  // Per-chunk wild animals and wolf packs. Offsets are metres from the chunk
  // corner (CHUNK = 64); the runtime nudges them clear of water, roads and
  // settlements before spawning.
  const CHUNK = 64;
  function planWild(seed, cx, cz, biome) {
    const r = rngFor(seed, 'wild|' + cx + '|' + cz);
    const out = { animals: [], packs: [] };
    const pos = () => ({ ox: 7 + r() * (CHUNK - 14), oz: 7 + r() * (CHUNK - 14) });
    const demon = biome === 'demon';
    // deer herds in woodland and pinewood, grazing goats in the highlands and pines
    const deerP = biome === 'woodland' ? 0.46 : biome === 'pinewood' ? 0.32 :
      (biome === 'meadow' || biome === 'snowy' || biome === 'highland') ? 0.16 : 0;
    if (r() < deerP) {
      const p = pos();
      const n = 1 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        out.animals.push({ species: 'stag', model: 'stag', bank: 'npc', role: 'wild', scale: 1,
          ox: p.ox + (r() - 0.5) * 7, oz: p.oz + (r() - 0.5) * 7, yaw: Math.round(r() * 360) });
      }
    }
    if (!demon && (biome === 'pinewood' || biome === 'highland' || biome === 'snowy') && r() < 0.36) {
      const p = pos();
      out.animals.push({ species: 'goat', model: 'sw_goat', bank: 'npc', role: 'wild', scale: 1,
        ox: p.ox, oz: p.oz, yaw: Math.round(r() * 360) });
    }
    if (biome === 'woodland' && r() < 0.2) {
      const p = pos();
      out.animals.push({ species: 'fairy', model: 'fairy', bank: 'npc', role: 'fairy', scale: 1,
        ox: p.ox, oz: p.oz, yaw: 0 });
    }
    // wolf packs travel together: alpha leading, grey/white wolves, a pup
    const packP = demon ? 0.46 : biome === 'woodland' ? 0.09 :
      (biome === 'pinewood' || biome === 'highland') ? 0.11 : biome === 'snowy' ? 0.1 :
      biome === 'swamp' || biome === 'desert' ? 0.02 : 0.035;
    if (r() < packP) {
      const p = pos();
      const n = demon ? 2 + Math.floor(r() * 3) : 2 + Math.floor(r() * 2);
      const members = [];
      for (let i = 0; i < n; i++) {
        let type;
        if (demon) type = i === 0 ? 'wolf_alpha' : (r() < 0.6 ? 'wolf_white' : 'wolf_grey');
        else type = i === 0 ? 'wolf_alpha' : 'wolf_grey';
        members.push({ type, dx: (r() - 0.5) * 5, dz: (r() - 0.5) * 5 });
      }
      if (r() < 0.35) members.push({ type: 'wolf_pup', dx: (r() - 0.5) * 4, dz: (r() - 0.5) * 4 });
      out.packs.push({ ox: p.ox, oz: p.oz, members });
    }
    return out;
  }

  return { mulberry, hashStr, rngFor, ENEMY_TYPES, NPC_ROLES, UAL_MODELS, enemyRoster, planSettlement, planLivestock, planWild, CHUNK };
});
