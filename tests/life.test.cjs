/*
 * Life plans: settlement populations, wildlife and wolf packs are deterministic
 * engine-free plans in src/life.js. Guards are city-only, each settlement kind
 * has its own cast and livestock, packs are alpha-led, and every enemy type
 * carries its own combat stats and model. When the extracted assets are present
 * on disk, every model and clip bank a plan can ask for is checked too.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../src/life.js');

let n = 0;
function check(name, fn) {
  try { fn(); n++; } catch (e) { console.error('FAIL: ' + name + '\n', e); process.exit(1); }
}

const RADII = { hamlet: 26, village: 62, town: 128, city: 212, inn: 17 };
const marker = (kind, id, x, z, radius, extra) => Object.assign({
  id, kind, x, z, radius,
  safe: !/^abandoned_/.test(kind) && kind !== 'ruin',
  abandoned: /^abandoned_/.test(kind) || kind === 'ruin',
  ruin: kind === 'ruin'
}, extra || {});

check('deterministic plans', () => {
  for (const kind of ['hamlet', 'village', 'town', 'city', 'inn']) {
    const m = marker(kind, 'site-' + kind, 1000, -2000, RADII[kind]);
    assert.deepStrictEqual(L.planSettlement(m, 14281), L.planSettlement(m, 14281));
    assert.notDeepStrictEqual(L.planSettlement(m, 14281), L.planSettlement(m, 14282));
  }
  for (const biome of ['woodland', 'pinewood', 'highland', 'demon', 'meadow', 'snowy']) {
    assert.deepStrictEqual(L.planWild(14281, 20, -14, biome), L.planWild(14281, 20, -14, biome));
  }
});

check('guards only in cities; every safe kind has its leaders and trades', () => {
  const kinds = ['hamlet', 'village', 'town', 'city', 'inn'];
  for (let i = 0; i < 24; i++) {
    for (const kind of kinds) {
      const R = RADII[kind];
      const m = marker(kind, 's-' + i + '-' + kind, i * 90, -i * 70, R);
      const plan = L.planSettlement(m, 14281 + i);
      assert(plan.npcs.length > 0, kind + ' has people');
      const roles = plan.npcs.map((p) => p.role);
      const guards = plan.npcs.filter((p) => p.role === 'guard');
      if (kind === 'city') {
        assert(guards.length >= 3, 'city has professional guards');
        assert(guards.every((g) => g.model === 'knight'));
        assert(roles.includes('prefect') && roles.includes('blacksmith') && roles.includes('merchant'));
      } else {
        assert.strictEqual(guards.length, 0, kind + ' must have no professional guards');
      }
      if (kind === 'hamlet') {
        assert(roles.includes('chief') && roles.includes('farmer'), 'hamlet has a chief and farmers');
        assert(!roles.includes('prefect') && !roles.includes('blacksmith'), 'hamlets have no prefecture or smithy');
        assert(plan.npcs.length >= 4 && plan.npcs.length <= 8, 'hamlet population ' + plan.npcs.length);
      }
      if (kind === 'village') {
        assert(roles.includes('chief') && roles.includes('farmer'));
      }
      if (kind === 'town') {
        assert(roles.includes('prefect') && roles.includes('blacksmith') && roles.includes('merchant'));
      }
      if (kind === 'inn') assert(roles.includes('innkeeper'));
      // every person stays inside the settlement footprint (with a small margin)
      for (const p of plan.npcs) {
        const d = Math.hypot(p.x - m.x, p.z - m.z);
        assert(d < R * 1.02 + 2, kind + ' npc ' + p.role + ' at ' + d.toFixed(1) + ' outside R ' + R);
      }
      for (const a of plan.animals) {
        assert(L.ENEMY_TYPES[a.type] !== undefined || a.model, 'animal has a model');
        assert(['npc', 'static', 'ual'].includes(a.bank));
      }
    }
  }
});

check('villages keep livestock, towns and cities keep mounts/pets', () => {
  const m = marker('village', 'v1', -500, 900, 34);
  const p = L.planSettlement(m, 14281);
  const sp = new Set(p.animals.map((a) => a.species));
  for (const s of ['cow', 'sheep', 'pig', 'rooster', 'dog']) assert(sp.has(s), 'village has ' + s);
  assert(p.animals.filter((a) => a.species === 'sheep').length >= 3, 'village flock');
  const tc = L.planSettlement(marker('city', 'c1', 400, 800, 212), 77);
  const tsp = new Set(tc.animals.map((a) => a.species));
  assert(tsp.has('horse') && tsp.has('dog'), 'city has horses and dogs');
  const inn = L.planSettlement(marker('inn', 'i1', 300, 300, 17), 12);
  assert(inn.animals.some((a) => a.species === 'horse'), 'inn has a traveller horse');
  // a hamlet keeps a few farm animals on the lane verges, inside its 26 m footprint
  for (let i = 0; i < 12; i++) {
    const hm = marker('hamlet', 'h-' + i, -300 + i * 40, 700, 26);
    const hp = L.planSettlement(hm, 14281 + i);
    const hsp = new Set(hp.animals.map((a) => a.species));
    for (const s of ['cow', 'sheep', 'pig', 'rooster']) assert(hsp.has(s), 'hamlet has ' + s);
    for (const a of hp.animals) {
      const d = Math.hypot(a.x - hm.x, a.z - hm.z);
      if (a.role === 'graze' || a.role === 'wander') assert(d < 10, 'hamlet livestock on the green/verge, got ' + d.toFixed(1));
      else assert(d < 26, 'hamlet pet inside the settlement, got ' + d.toFixed(1));
    }
  }
});

check('abandoned sites and ruins have no residents', () => {
  for (const kind of ['abandoned_hamlet', 'abandoned_village', 'abandoned_town', 'abandoned_city', 'ruin']) {
    const p = L.planSettlement(marker(kind, 'ab-' + kind, -4355, -20252, 32), 14281);
    assert.strictEqual(p.npcs.length, 0);
    assert.strictEqual(p.animals.length, 0);
  }
  const unsafe = L.planSettlement(Object.assign(marker('village', 'u1', 0, 0, 34), { safe: false }), 14281);
  assert.strictEqual(unsafe.npcs.length, 0);
});

check('wildlife: deer, goats, fairies and alpha-led packs', () => {
  let stag = 0, goat = 0, fairy = 0, packs = 0, demonPacks = 0, white = 0;
  for (let cx = -4; cx <= 4; cx++) {
    for (let cz = -4; cz <= 4; cz++) {
      for (const biome of ['woodland', 'pinewood', 'highland', 'snowy', 'demon', 'meadow', 'swamp']) {
        const w = L.planWild(14281, cx, cz, biome);
        for (const a of w.animals) {
          assert(a.ox >= 0 && a.ox <= L.CHUNK && a.oz >= 0 && a.oz <= L.CHUNK, 'wild offset inside chunk');
          if (a.species === 'stag') stag++;
          if (a.species === 'goat') goat++;
          if (a.species === 'fairy') { fairy++; assert.strictEqual(biome, 'woodland'); }
          if (biome === 'demon') assert.strictEqual(a.species, 'fairy', 'no mortal deer or goats in the Demon Realm');
        }
        for (const pk of w.packs) {
          packs++;
          assert(pk.members.length >= 2, 'pack has members');
          assert.strictEqual(pk.members[0].type, 'wolf_alpha', 'alpha leads the pack');
          if (biome === 'demon') demonPacks++;
          for (const m of pk.members) {
            assert(L.ENEMY_TYPES[m.type] && m.type.startsWith('wolf_'), 'pack member is a wolf');
            if (m.type === 'wolf_white') { white++; assert.strictEqual(biome, 'demon'); }
            if (m.type === 'wolf_alpha') assert.strictEqual(pk.members[0], m, 'only the leader is alpha');
          }
          if (biome === 'woodland' && pk.members.every((m) => m.type === 'wolf_pup')) assert.fail('pup-only pack');
        }
      }
    }
  }
  assert(stag > 0 && goat > 0 && fairy > 0 && packs > 0 && demonPacks > 0, 'biomes yield wildlife and packs');
  assert(white > 0, 'Demon Realm packs include white wolves');
  const wood = L.planWild(14281, 42, 42, 'woodland');
  for (const pk of wood.packs) {
    for (const m of pk.members) assert.strictEqual(m.type === 'wolf_white', false, 'no white wolves outside Demon Realm');
  }
});

check('enemy roster per biome and Demon Realm strength', () => {
  const rng = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  const demonPool = new Set(['imp', 'puglin', 'dark_mage', 'hostile_knight']);
  for (const biome of ['woodland', 'pinewood', 'meadow', 'wetland', 'swamp', 'highland', 'snowy', 'desert', 'beach', 'town']) {
    for (let i = 0; i < 30; i++) {
      const r = L.enemyRoster(biome, false, rng, 3);
      assert.strictEqual(r.length, 3);
      for (const t of r) {
        assert(L.ENEMY_TYPES[t], 'known type ' + t);
        assert(!['imp', 'puglin', 'wolf_white', 'wolf_pup'].includes(t), 'no demon beasts in mortal lands: ' + t);
      }
    }
  }
  for (let i = 0; i < 60; i++) {
    for (const t of L.enemyRoster('demon', true, rng, 4)) assert(demonPool.has(t), 'demon roster: ' + t);
  }
  // every type has distinct combat stats and a model
  const types = Object.keys(L.ENEMY_TYPES);
  assert(types.length >= 10);
  const sigs = new Set();
  for (const k of types) {
    const T = L.ENEMY_TYPES[k];
    assert(T.label && T.model && T.bank && T.hp > 0 && T.dmg > 0 && T.speed > 0 && T.detect > 0 && T.cd > 0, k + ' stats');
    assert(['ual', 'npc', 'static'].includes(T.bank), k + ' bank');
    if (T.bank === 'ual') assert(L.UAL_MODELS.includes(T.model), k + ' ual model');
    sigs.add([T.hp, T.dmg, T.speed, T.detect, T.model, T.ranged || '', T.atk || T.cast || ''].join('|'));
  }
  assert.strictEqual(sigs.size, types.length, 'enemy archetypes are distinct');
  for (const k of ['dark_mage', 'archer']) {
    const T = L.ENEMY_TYPES[k];
    assert(T.ranged && T.keepAway > 0, k + ' is ranged');
  }
  for (const k of ['imp', 'puglin']) assert(L.ENEMY_TYPES[k].demon === true && L.ENEMY_TYPES[k].bank === 'static');
  assert(L.ENEMY_TYPES.wolf_alpha.elite && L.ENEMY_TYPES.wolf_alpha.hp > L.ENEMY_TYPES.wolf_grey.hp);
  assert(L.ENEMY_TYPES.wolf_white.demon === true);
});

check('npc roles carry occupation metadata', () => {
  for (const [k, r] of Object.entries(L.NPC_ROLES)) {
    assert(r.model && r.activity && r.speed > 0 && r.wander > 0, k);
    if (r.guard) assert.strictEqual(k, 'guard');
  }
  assert(L.NPC_ROLES.adventurer.bank === 'ual');
  assert(L.NPC_ROLES.fairy.fly > 0);
});

const root = path.resolve(__dirname, '..');
const npcDir = path.join(root, 'assets/npc');
if (fs.existsSync(npcDir)) {
  check('extracted npc models and clip banks exist for every plan', () => {
    const models = new Set();
    for (const [k, T] of Object.entries(L.ENEMY_TYPES)) {
      if (T.bank !== 'ual') models.add(T.model);
    }
    for (const [k, r] of Object.entries(L.NPC_ROLES)) {
      if (!/^(male|female)_/.test(r.model)) models.add(r.model);
    }
    for (const kind of ['hamlet', 'village', 'town', 'city', 'inn']) {
      for (const seed of [1, 77, 14281]) {
        const m = marker(kind, 'chk-' + seed, 10, 20, RADII[kind]);
        const plan = L.planSettlement(m, seed);
        for (const p of plan.npcs.concat(plan.animals)) if (p.bank !== 'ual') models.add(p.model);
      }
    }
    for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
      for (const biome of ['woodland', 'pinewood', 'highland', 'demon', 'snowy']) {
        const w = L.planWild(14281, cx, cz, biome);
        for (const a of w.animals) models.add(a.model);
      }
    }
    for (const m of models) {
      const glb = path.join(npcDir, m + '.glb');
      const bank = path.join(npcDir, m + '.json');
      assert(fs.existsSync(glb), 'missing ' + glb);
      assert(fs.existsSync(bank), 'missing ' + bank);
      const j = JSON.parse(fs.readFileSync(bank, 'utf8'));
      assert(Array.isArray(j.joints), m + ' joints list');
    }
    for (const g of ['male', 'female']) {
      assert(fs.existsSync(path.join(root, 'assets/chars', g + '.glb')), 'missing unified modular character ' + g);
    }
    // banks used for animations have clips and their loop flags
    for (const m of ['knight', 'farmer', 'villager_woman', 'fairy', 'horse', 'stag', 'wolf_grey', 'wolf_alpha', 'wolf_white', 'sw_cow']) {
      const j = JSON.parse(fs.readFileSync(path.join(npcDir, m + '.json'), 'utf8'));
      assert(j.order.length > 0, m + ' has clips');
      assert(j.order.every((c) => j.clips[c] && j.clips[c].dur > 0), m + ' clip data');
    }
  });
}

console.log('PASS: life — ' + n + ' checks (settlement casts, livestock, wildlife packs, enemy roster, assets)');
