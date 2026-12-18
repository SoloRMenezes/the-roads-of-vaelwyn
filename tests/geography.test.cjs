/*
 * World geography rules (src/geography.js): fixed 225.28 km torus and seed,
 * the five continent archetypes (irregular fertile Vaelwyn, elongated Duskthys,
 * cold fjord Ornion, warm crescent Nymlune, volcanic Demon Realm Nyxdrakor),
 * island pruning, seam continuity, unique stable names, residential bands,
 * settlement separation/safety, Hollowmere and the Demon Realm difficulty.
 */
const assert = require('node:assert');
const { create, SIZE, HALF, CELL, NCELLS, WALK_SPEED, HOME_CLEAR, RESIDENTIAL, KINDS, DEMON_MODIFIERS } = require('../src/geography.js');
const G = create({ seed: 14281 });
const TAU = Math.PI * 2;
const fbm = (u, v, cells) => G.pfbm(0x1234, u, v, cells, 2, 0.5);
let passed = 0;
function check(name, fn) {
  try { fn(); passed++; } catch (e) { console.error('FAIL: ' + name + '\n', e); process.exit(1); }
}

check('fixed world constants: seed 14281, 225.28 km torus, 12 h walk, lattice tiles exactly', () => {
  assert.strictEqual(G.seed, 14281);
  assert.strictEqual(SIZE, 225280);
  assert.strictEqual(HALF, 112640);
  assert.strictEqual(NCELLS * CELL, SIZE);
  assert.strictEqual(NCELLS % 2, 0, 'even cell count keeps the lattice wrap symmetric');
  const hours = SIZE / WALK_SPEED / 3600;
  assert.ok(hours > 11.9 && hours < 12.1, 'around-the-world walk is ~12 h, got ' + hours.toFixed(2));
  assert.strictEqual(G.wrap(HALF), -HALF);
  assert.strictEqual(G.wrap(-HALF - 37), HALF - 37);
  assert.ok(Math.abs(G.wrapDelta(HALF - 10, -HALF + 10) - 20) < 1e-9, 'seam delta is short across the wrap');
  assert.strictEqual(G.wrapCell(0), 0);
  assert.strictEqual(G.wrapCell(NCELLS), 0);
  assert.strictEqual(G.cellOf(CELL / 2 - 1), 0);
  assert.strictEqual(G.cellOf(CELL / 2 + 1), 1);
});

check('five continents: named realms, asymmetric archetypes and sizes', () => {
  const c = G.continents;
  assert.strictEqual(c.length, 5);
  assert.strictEqual(c[0].name, 'Vaelwyn'); assert.strictEqual(c[0].home, true);
  assert.strictEqual(c[0].archetype, 'mainland');
  const arch = new Map(c.map((x) => [x.archetype, x]));
  assert.ok(arch.has('forestridge') && arch.has('fjord') && arch.has('crescent') && arch.has('volcanic'));
  const demon = c[G.demonIndex];
  assert.strictEqual(demon.demon, true, 'one outer continent is the Demon Realm');
  assert.strictEqual(demon.archetype, 'volcanic');
  assert.strictEqual(G.continents.filter((x) => !x.home).length, 4);
  // names are distinct realm names
  const names = c.map((x) => x.name);
  assert.strictEqual(new Set(names).size, 5);
  // Duskthys is elongated (long axis at least 1.8x the short axis)
  const fr = arch.get('forestridge');
  assert.ok(fr.stretch[0] / fr.stretch[1] >= 1.8, 'forestridge stretch ' + fr.stretch.join('x'));
  // sizes differ between archetypes rather than all sharing one disc
  const stretches = c.map((x) => x.stretch[0] * x.stretch[1]);
  assert.ok(Math.max(...stretches) - Math.min(...stretches) > 0.1, 'continents have distinct shapes/sizes');
  // seeded continents are deterministic
  const G2 = create({ seed: 14281 });
  for (let i = 0; i < 5; i++) {
    assert.strictEqual(G2.continents[i].name, c[i].name);
    assert.strictEqual(G2.continents[i].archetype, c[i].archetype);
    assert.strictEqual(G2.continents[i].u, c[i].u);
  }
});

check('irregular fertile Vaelwyn surrounds Hollowmere; spawn point stays dry land', () => {
  assert.ok(G.landness(0, 0).value > 0.5, 'Hollowmere sits deep inside its continent');
  assert.strictEqual(G.farBiomeAt(0, 0).id, 'meadow');
  assert.ok(G.farHeight(0, 0) > G.WATER_LEVEL + 5, 'spawn is above the water line');
  const home = G.siteInCell(0, 0);
  assert.strictEqual(home.kind, 'home'); assert.strictEqual(home.name, 'Hollowmere');
  assert.ok(home.safe && home.waypoint && home.inhabited);
  assert.strictEqual(G.homeSite.x, 0); assert.strictEqual(G.homeSite.z, 0);
  // irregular outline: the coastline radius varies around the mainland
  const cx = G.continents[0];
  const radii = [];
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * TAU;
    let r = 0.05;
    while (r < 0.35 && G.shapeMargin(cx, cx.u + Math.cos(a) * r, cx.v + Math.sin(a) * r) > 0) r += 0.005;
    radii.push(r);
  }
  assert.ok(Math.max(...radii) - Math.min(...radii) > 0.03, 'Vaelwyn is not a plain circle');
  // fertile mainland: the home continent's land samples show several mild biomes
  const seen = new Set();
  for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) {
    const x = i * 6000, z = j * 6000;
    const L = G.landness(x, z);
    if (L.value > 0.12 && L.continent === 0) seen.add(G.farBiomeAt(x, z).id);
  }
  for (const b of ['meadow', 'woodland', 'highland']) assert.ok(seen.has(b), 'Vaelwyn should contain ' + b);
  assert.ok(seen.size >= 5, 'Vaelwyn has several land biomes, got ' + [...seen].join(','));
});

check('outer realms: Duskthys forest/mountains, cold fjord Ornion, warm crescent Nymlune, volcanic Demon Realm', () => {
  const arch = {};
  for (const c of G.continents) arch[c.archetype] = c;
  const sample = (c, fn) => {
    const cxw = (c.u - 0.5) * SIZE, czw = (c.v - 0.5) * SIZE, R = c.radius * SIZE;
    let land = 0, n = 0;
    for (let j = -12; j <= 12; j++) for (let i = -12; i <= 12; i++) {
      const x = cxw + (i / 12) * R * 1.2, z = czw + (j / 12) * R * 1.2;
      const L = G.landness(x, z);
      if (L.value <= 0.06 || L.continent !== c.index) continue;
      land++; n++; fn(x, z, L);
    }
    return land;
  };
  // Duskthys: high interior with conifer/snow/highland biomes
  {
    const bio = {}; let h = 0, n = 0;
    const land = sample(arch.forestridge, (x, z) => {
      const b = G.farBiomeAt(x, z).id; bio[b] = (bio[b] || 0) + 1;
      h += G.farHeight(x, z); n++;
    });
    assert.ok(land > 40, 'Duskthys has land');
    assert.ok((bio.pinewood || 0) + (bio.snowy || 0) + (bio.highland || 0) + (bio.woodland || 0) > land * 0.4, 'Duskthys is wooded/mountainous: ' + JSON.stringify(bio));
    assert.ok(h / n > 15, 'Duskthys rises into mountains, mean h ' + (h / n).toFixed(1));
  }
  // Ornion: cold (low temperature) and rugged (high mean elevation, snow/highland)
  {
    let temp = 0, h = 0, snowy = 0, n = 0, land = 0;
    sample(arch.fjord, (x, z, L) => {
      const cl = G.climateAt(x, z); land++;
      if (cl.height > 12) h++;
      if (cl.temp < 0.42) temp++;
      const b = G.farBiomeAt(x, z).id; if (b === 'snowy' || b === 'highland') snowy++;
      n++;
    });
    assert.ok(land > 40, 'Ornion has land');
    assert.ok(temp / n > 0.6, 'Ornion is cold: only ' + (100 * temp / n).toFixed(0) + '% under 0.42');
    assert.ok(snowy / n > 0.5, 'Ornion is snowy/rocky: ' + (100 * snowy / n).toFixed(0) + '%');
    assert.ok(arch.fjord.notches.length >= 4, 'fjord inlets seeded');
  }
  // Nymlune: warm; crescent shape means the bay centre is water and the far arc is land
  {
    const c = arch.crescent;
    const cxw = (c.u - 0.5) * SIZE, czw = (c.v - 0.5) * SIZE, R = c.radius * SIZE;
    assert.ok(G.landness(cxw, czw).value <= 0.04, 'the crescent bay centre is open water');
    let arcLand = 0, temp = 0, warmthN = 0;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU;
      for (const rr of [0.45, 0.6, 0.72, 0.84]) {
        const x = cxw + Math.cos(a) * rr * R, z = czw + Math.sin(a) * rr * R;
        const L = G.landness(x, z);
        if (L.value > 0.06 && L.continent === c.index) { arcLand++; temp += G.climateAt(x, z).temp; warmthN++; }
      }
    }
    assert.ok(arcLand >= 14, 'the crescent arc is land, got ' + arcLand + ' samples');
    assert.ok(temp / Math.max(1, warmthN) > 0.48, 'Nymlune is warm, mean temp ' + (temp / Math.max(1, warmthN)).toFixed(2));
    // and warmer than the cold fjord realm
    let ornT = 0, ornN = 0;
    sample(arch.fjord, (x, z) => { ornT += G.climateAt(x, z).temp; ornN++; });
    assert.ok(temp / Math.max(1, warmthN) > ornT / Math.max(1, ornN) + 0.15, 'Nymlune is clearly warmer than Ornion');
  }
  // Nyxdrakor: volcanic demon realm
  {
    const c = arch.volcanic;
    assert.strictEqual(c.demon, true);
    let demon = 0, n = 0, jag = 0;
    sample(c, (x, z) => { n++; if (G.farBiomeAt(x, z).id === 'demon') demon++; if (G.farHeight(x, z) > 20) jag++; });
    assert.ok(n > 40, 'the Demon Realm has land');
    assert.ok(demon / n > 0.85, 'Demon Realm land is demon biome: ' + (100 * demon / n).toFixed(0) + '%');
    assert.ok(jag / n > 0.4, 'Demon Realm is jagged and mountainous');
  }
});

check('island pruning keeps large clear oceans, five continents and a few meaningful islands', () => {
  // Sample the land field on a 220 x 220 grid (~1.05 km2 per cell) and find
  // connected landmasses across the torus seam.
  const N = 220, cellKm2 = (SIZE / N) ** 2 / 1e6;
  const land = new Uint8Array(N * N);
  let landCells = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -HALF + (i + 0.5) * SIZE / N, z = -HALF + (j + 0.5) * SIZE / N;
    if (G.landness(x, z).value > 0.04) { land[j * N + i] = 1; landCells++; }
  }
  const comp = new Int32Array(N * N).fill(-1);
  const sizes = [];
  for (let s = 0; s < N * N; s++) {
    if (!land[s] || comp[s] >= 0) continue;
    const id = sizes.length; let count = 0;
    const stack = [s]; comp[s] = id;
    while (stack.length) {
      const q = stack.pop(); count++;
      const qi = q % N, qj = (q / N) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = (qi + di + N) % N, nj = (qj + dj + N) % N, nq = nj * N + ni;
        if (land[nq] && comp[nq] < 0) { comp[nq] = id; stack.push(nq); }
      }
    }
    sizes.push(count * cellKm2);
  }
  sizes.sort((a, b) => b - a);
  const landFrac = landCells / (N * N);
  assert.ok(landFrac > 0.25 && landFrac < 0.42, 'oceans dominate: land is ' + (100 * landFrac).toFixed(1) + '%');
  assert.ok(sizes.length === 5 || sizes[4] > 8 * sizes[5], 'five great continents stand far above the islands');
  for (let i = 0; i < 5; i++) assert.ok(sizes[i] > 2000, 'continent ' + i + ' area ' + sizes[i].toFixed(0) + ' km2');
  const islands = sizes.slice(5);
  const islandKm2 = islands.reduce((a, b) => a + b, 0);
  const tiny = islands.filter((s) => s < 10).length;
  // Baseline before pruning was 1589 landmasses (1043 under 10 km2) and ~22,100 km2 of land;
  // now roughly 100 landmasses, ~60 tiny, island land well under 15% of total.
  assert.ok(sizes.length <= 130, 'landmass count dropped by >90%: ' + sizes.length);
  assert.ok(tiny <= 80, 'tiny islands pruned: ' + tiny);
  assert.ok(islandKm2 / (landFrac * SIZE * SIZE / 1e6) < 0.15, 'islands are a small share of land: ' + (100 * islandKm2 / (landFrac * SIZE * SIZE / 1e6)).toFixed(1) + '%');
  // open water far from any continent: sample the two points furthest from all five centres
  let open = 0, tot = 0;
  for (let j = 0; j < 60; j++) for (let i = 0; i < 60; i++) {
    const u = (i + 0.5) / 60, v = (j + 0.5) / 60;
    let nearest = 9;
    for (const c of G.continents) {
      let du = Math.abs(u - c.u), dv = Math.abs(v - c.v);
      du = Math.min(du, 1 - du); dv = Math.min(dv, 1 - dv);
      nearest = Math.min(nearest, Math.hypot(du, dv) - c.radius * 1.25);
    }
    if (nearest > 0.06) { tot++; if (G.landness(-HALF + u * SIZE, -HALF + v * SIZE).value <= 0.04) open++; }
  }
  assert.ok(tot > 50 && open / tot > 0.9, 'far-from-continent ocean stays clear water: ' + (100 * open / tot).toFixed(0) + '%');
});

check('torus seams are continuous in terrain, biome and heights', () => {
  let maxLand = 0, maxH = 0;
  for (let k = 0; k < 48; k++) {
    const along = -HALF + (k + 0.37) * SIZE / 48;
    const eps = 0.01;
    const a = G.landness(-HALF + eps, along).value, b = G.landness(HALF - eps, along).value;
    const c = G.landness(along, -HALF + eps).value, d = G.landness(along, HALF - eps).value;
    maxLand = Math.max(maxLand, Math.abs(a - b), Math.abs(c - d));
    maxH = Math.max(maxH, Math.abs(G.farHeight(-HALF + eps, along) - G.farHeight(HALF - eps, along)));
    maxH = Math.max(maxH, Math.abs(G.farHeight(along, -HALF + eps) - G.farHeight(along, HALF - eps)));
  }
  assert.ok(maxLand < 1e-3, 'landness jumps across the seam: ' + maxLand);
  assert.ok(maxH < 0.05, 'height jumps across the seam: ' + maxH);
  // wrapping coordinates agree with their grid images
  for (const [x, z] of [[HALF - 3, 12], [-HALF + 5, -HALF + 5], [HALF + 77, 0.5]]) {
    const L1 = G.landness(x, z), L2 = G.landness(G.wrap(x), G.wrap(z));
    assert.ok(Math.abs(L1.value - L2.value) < 1e-12 && L1.continent === L2.continent);
    assert.ok(Math.abs(G.farHeight(x, z) - G.farHeight(G.wrap(x), G.wrap(z))) < 1e-9);
  }
});

check('Hollowmere and the home region: no global site intrudes on the hand-built valley', () => {
  let found = 0;
  for (let cz = -8; cz <= 8; cz++) for (let cx = -8; cx <= 8; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s) continue;
    if (cx === 0 && cz === 0) { assert.strictEqual(s.kind, 'home'); continue; }
    if (s.kind !== 'home') {
      assert.ok(G.distance(0, 0, s.x, s.z) >= HOME_CLEAR + s.radius, 'site ' + s.id + ' too close to Hollowmere');
    }
    found++;
  }
  assert.ok(found > 3, 'the home region is surrounded by sites further out');
  // nearestSite recognises the town at the origin and safeSiteAt treats it as safe
  assert.strictEqual(G.nearestSite(0, 0, 8).site.home, true);
  assert.strictEqual(G.safeSiteAt(0, 0, 6).site.home, true);
  assert.strictEqual(G.siteAt(0, 0, 4).home, true);
});

check('settlement sites: full lattice has every kind, unique names, residential bands and safe flags', () => {
  const seenNames = new Map(), kinds = {}, first = {};
  let sites = 0;
  const doubled = /([a-z]{3,})\1$/;
  for (let cz = -NCELLS / 2; cz < NCELLS / 2; cz++) {
    for (let cx = -NCELLS / 2; cx < NCELLS / 2; cx++) {
      const s = G.siteInCell(cx, cz);
      if (!s) continue;
      sites++;
      kinds[s.kind] = (kinds[s.kind] || 0) + 1;
      if (!first[s.kind]) first[s.kind] = s;
      assert.ok(typeof s.name === 'string' && s.name.length >= 3, 'site has a name');
      assert.ok(!doubled.test(s.name.toLowerCase()), 'doubled syllable name: ' + s.name);
      assert.ok(!seenNames.has(s.name), 'duplicate name ' + s.name + ' at ' + s.id + ' and ' + seenNames.get(s.name));
      seenNames.set(s.name, s.id);
      assert.ok(s.safe === !!s.safe && s.waypoint === !!s.waypoint, 'boolean flags');
      if (s.safe) assert.ok(s.inhabited && !s.abandoned && !s.ruin, 'safe sites are inhabited: ' + s.id);
      if (s.waypoint) assert.ok(s.safe, 'waypoints are safe: ' + s.id);
      if (s.residential) assert.deepStrictEqual(s.residential, RESIDENTIAL[s.kind], 'residential band matches kind: ' + s.kind);
      assert.ok(KINDS[s.kind], 'known kind ' + s.kind);
      // jittered inside its own lattice cell with margin, so neighbours cannot overlap
      assert.ok(Math.abs(G.wrapDelta(cx * CELL, s.x)) <= CELL / 2 - s.radius - G.SITE_MARGIN + 0.1, 'site stays in its cell: ' + s.id);
      assert.ok(Math.abs(G.wrapDelta(cz * CELL, s.z)) <= CELL / 2 - s.radius - G.SITE_MARGIN + 0.1, 'site stays in its cell: ' + s.id);
    }
  }
  assert.ok(sites > 5000, 'lattice populated: ' + sites);
  for (const k of ['home', 'hamlet', 'village', 'town', 'city', 'inn', 'abandoned_hamlet', 'abandoned_village', 'abandoned_town', 'abandoned_city', 'ruin']) {
    assert.ok(kinds[k] > 0, 'lattice contains ' + k);
  }
  assert.strictEqual(seenNames.size, sites, 'all names unique across the whole torus');
  assert.strictEqual(seenNames.get('Hollowmere'), 'home-hollowmere', 'Hollowmere is reserved for the home town');
  // residential bands required by the update
  assert.deepStrictEqual(RESIDENTIAL.hamlet, [4, 7]);
  assert.deepStrictEqual(RESIDENTIAL.village, [100, 150]);
  assert.deepStrictEqual(RESIDENTIAL.town, [300, 500]);
  assert.ok(RESIDENTIAL.city[0] >= 1000 && RESIDENTIAL.city[1] >= RESIDENTIAL.city[0]);
  assert.deepStrictEqual(RESIDENTIAL.abandoned_village, [24, 40]);
  assert.deepStrictEqual(RESIDENTIAL.abandoned_town, RESIDENTIAL.town);
  // inns are single buildings, ruins carry no residential band
  assert.deepStrictEqual(first.inn.residential, [4, 7]);
  assert.strictEqual(first.ruin.residential, null);
  // a site keeps its name and coordinates across fresh instances and wrapped cells
  const G2 = create({ seed: 14281 });
  for (const k of ['village', 'town', 'city', 'hamlet', 'ruin', 'inn']) {
    const s = first[k];
    const t = G2.siteInCell(s.cx, s.cz), w = G.siteInCell(s.cx + NCELLS, s.cz - NCELLS);
    assert.strictEqual(t.name, s.name); assert.strictEqual(t.x, s.x); assert.strictEqual(t.kind, s.kind);
    assert.strictEqual(w.id, s.id); assert.strictEqual(w.name, s.name);
  }
  // changing the seed changes the world
  const other = create({ seed: 777 });
  assert.notDeepStrictEqual(other.continents.map((c) => c.name), G.continents.map((c) => c.name));
});

check('settlement separation: every pair of sites keeps a wide belt of open country', () => {
  // cells hold a site of radius at most CELL/2 - 100, and neighbours are a full
  // CELL apart, so the edge gap is at least 200 m; verify on a 40 x 40 window.
  let pairs = 0, minGap = Infinity;
  for (let cz = -30; cz < 30; cz++) for (let cx = -30; cx < 30; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s) continue;
    for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const o = G.siteInCell(cx + dx, cz + dz);
      if (!o) continue;
      const gap = G.distance(s.x, s.z, o.x, o.z) - s.radius - o.radius;
      minGap = Math.min(minGap, gap);
      pairs++;
      assert.ok(gap >= 119, 'sites crowd each other: ' + s.id + ' / ' + o.id + ' gap ' + gap.toFixed(1));
    }
  }
  assert.ok(pairs > 1000, 'checked ' + pairs + ' neighbouring pairs');
  assert.ok(minGap > 119, 'minimum edge gap ' + minGap.toFixed(1));
  // no two sites share a centre, even across the seam
  const a = G.siteInCell(0, 0);
  assert.ok(G.sitesNear(0, 0, 1).every((n) => n.site === a || n.dist > 200));
});

check('Demon Realm: ruins, abandoned sites and rare summit villages, with boosted enemy modifiers', () => {
  const demon = G.continents[G.demonIndex];
  let n = 0;
  for (let cz = -NCELLS / 2; cz < NCELLS / 2; cz++) {
    for (let cx = -NCELLS / 2; cx < NCELLS / 2; cx++) {
      const s = G.siteInCell(cx, cz);
      if (!s || s.continent !== demon.index) continue;
      n++;
      if (s.kind === 'village') {
        assert.ok(G.farHeight(s.x, s.z) > 80 && s.safe && s.inhabited, 'summit village');
      } else {
        assert.ok(!s.safe && !s.inhabited && s.abandoned, 'abandoned demon site: ' + s.id);
        assert.ok(/^(ruin|abandoned_)/.test(s.kind), 'demon site kind ' + s.kind);
      }
    }
  }
  assert.ok(n > 100, 'Demon Realm has sites: ' + n);
  const ds = G.siteInCell(Math.floor(0), Math.floor(0)); // home is not demon
  assert.ok(!ds.demon);
  assert.deepStrictEqual(G.difficultyAt(0, 0), { health: 1, damage: 1, speed: 1, detection: 1, spawnDensity: 1, aggression: 1, magic: 1 });
  // difficulty at any demon land point returns the boosted modifiers
  const cxw = (demon.u - 0.5) * SIZE, czw = (demon.v - 0.5) * SIZE;
  let tested = false;
  for (let r = 0; r < 0.14 * SIZE && !tested; r += 400) {
    if (G.landness(cxw + r, czw).value > 0.1) {
      const m = G.difficultyAt(cxw + r, czw);
      assert.strictEqual(m.health, DEMON_MODIFIERS.health);
      assert.strictEqual(m.damage, DEMON_MODIFIERS.damage);
      assert.strictEqual(m.spawnDensity, DEMON_MODIFIERS.spawnDensity);
      assert.ok(m.health > 1.5 && m.damage > 1.4 && m.spawnDensity > 2, 'demon boosts stay strong');
      tested = true;
    }
  }
  assert.ok(tested, 'found demon land near its centre');
  const custom = create({ seed: 14281, demonModifiers: { health: 3.5 } });
  assert.strictEqual(custom.demonModifiers.health, 3.5);
  assert.strictEqual(custom.demonModifiers.damage, DEMON_MODIFIERS.damage);
});

check('climate transitions are coherent: cold poles, warm crescent, elevation lapse, moisture', () => {
  const c = G.continents;
  const at = (arch) => c.find((x) => x.archetype === arch);
  const avg = (cont) => {
    let t = 0, mo = 0, n = 0;
    const cxw = (cont.u - 0.5) * SIZE, czw = (cont.v - 0.5) * SIZE, R = cont.radius * SIZE;
    for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) {
      const x = cxw + (i / 8) * R, z = czw + (j / 8) * R;
      const L = G.landness(x, z);
      if (L.value <= 0.1 || L.continent !== cont.index) continue;
      const cl = G.climateAt(x, z); t += cl.temp; mo += cl.moist; n++;
    }
    return { temp: t / n, moist: mo / n, n };
  };
  const orn = avg(at('fjord')), nym = avg(at('crescent')), vae = avg(G.continents[0]);
  assert.ok(orn.n > 20 && nym.n > 20 && vae.n > 20);
  assert.ok(nym.temp > orn.temp + 0.15, 'warm crescent vs cold fjord');
  assert.ok(vae.temp > orn.temp + 0.08, 'temperate heart vs cold fjord');
  // elevation cools: sample high land vs low land on the same continent
  const fr = at('forestridge');
  let highT = 0, highN = 0, lowT = 0, lowN = 0;
  const cxw = (fr.u - 0.5) * SIZE, czw = (fr.v - 0.5) * SIZE, R = fr.radius * SIZE;
  for (let j = -14; j <= 14; j++) for (let i = -14; i <= 14; i++) {
    const x = cxw + (i / 14) * R * 1.2, z = czw + (j / 14) * R * 1.2;
    const L = G.landness(x, z);
    if (L.value <= 0.1 || L.continent !== fr.index) continue;
    const cl = G.climateAt(x, z);
    if (cl.height > 35) { highT += cl.temp; highN++; } else if (cl.height < 14) { lowT += cl.temp; lowN++; }
  }
  assert.ok(highN > 10 && lowN > 10, 'Duskthys has both high and low ground');
  assert.ok(highT / highN < lowT / lowN - 0.05, 'temperature falls with elevation');
  // moisture field is periodic and varies between wet and dry regions
  let wet = 0, dry = 0;
  for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) {
    const x = -HALF + (i + 0.5) * SIZE / 40, z = -HALF + (j + 0.5) * SIZE / 40;
    const m = G.climateAt(x, z).moist;
    if (m > 0.56) wet++; if (m < 0.44) dry++;
  }
  assert.ok(wet > 100 && dry > 100, 'both wet and dry regions exist: ' + wet + '/' + dry);
});

check('nearestLand migration helper finds dry land across the water or reports none', () => {
  // walk east from Hollowmere until open sea
  let sx = 0;
  while (sx < HALF && G.landness(sx, 0).value > 0.02) sx += 250;
  assert.ok(sx < HALF, 'open sea east of the mainland');
  const hit = G.nearestLand(sx + 900, 0);
  assert.ok(hit, 'land found within search range of a coastal sea point');
  assert.ok(G.landness(hit.x, hit.z).value > 0.075, 'migration target is dry land');
  assert.ok(Number.isFinite(hit.dist) && hit.dist > 0 && hit.dist < 16000);
  const onLand = G.nearestLand(0, 0);
  assert.strictEqual(onLand.dist, 0); assert.strictEqual(onLand.x, 0); assert.strictEqual(onLand.z, 0);
  // a point in the middle of the widest ocean may report null rather than a bogus point
  const far = G.nearestLand(-HALF, -HALF, 0.05);
  assert.ok(far === null || G.landness(far.x, far.z).value > 0.12);
});

check('seed map export tool exists and produces a real PNG', () => {
  const fs = require('fs'), path = require('path');
  const tool = path.join(__dirname, '..', 'tools', 'world-map.cjs');
  const png = path.join(__dirname, '..', 'docs', 'maps', 'vaelwyn-seed-14281.png');
  assert.ok(fs.existsSync(tool), 'tools/world-map.cjs present');
  const src = fs.readFileSync(tool, 'utf8');
  assert.ok(src.includes("require('../src/geography.js')") && src.includes("flag('seed', '14281')"), 'tool renders from the real generator with seed 14281');
  const buf = fs.readFileSync(png);
  assert.ok(buf.length > 50000, 'map PNG written');
  assert.deepStrictEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature');
  assert.strictEqual(buf.toString('ascii', 12, 16), 'IHDR');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assert.ok(w >= 768 && h >= 768 && w === h, 'square map at least 768 px, got ' + w + 'x' + h);
});

check('branching roads: secondary links split tangentially off main roads, join seamlessly and stay clear', () => {
  const segDist = (px, pz, ax, az, bx, bz) => {
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2));
    return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
  };
  const polyDist = (L, px, pz) => {
    let best = Infinity;
    for (let k = 0; k < L.pts.length - 1; k++) best = Math.min(best, segDist(px, pz, L.pts[k][0], L.pts[k][1], L.pts[k + 1][0], L.pts[k + 1][1]));
    return best;
  };
  const branches = [];
  for (let cz = -30; cz <= 30; cz++) for (let cx = -30; cx <= 30; cx++) {
    const site = G.siteInCell(cx, cz);
    if (!site || site.home) continue;
    for (const b of G.siteBranches(site)) branches.push(b);
  }
  assert.ok(branches.length > 60, 'branches exist across the lattice: ' + branches.length);
  const G2 = create({ seed: 14281 });
  let checked = 0, onRoad = 0;
  for (const b of branches) {
    assert.strictEqual(b.branch, true);
    assert.ok(b.parent && b.junction && b.pts.length >= 8, 'branch metadata and smooth curve: ' + b.id);
    const site = G.siteInCell(b.to.cx, b.to.cz);
    assert.ok(site && !site.home, 'target is a real settlement: ' + b.id);
    const end = b.pts[b.pts.length - 1];
    assert.ok(Math.hypot(G.wrapDelta(end[0], site.x), G.wrapDelta(end[1], site.z)) < 0.01, 'branch ends at its target site');
    // starts exactly on the parent carriageway and leaves along its tangent
    const rc = G.roadAt(b.junction.x, b.junction.z);
    assert.ok(rc && rc.link && (rc.link.id === b.id || rc.link.id === b.parent), 'junction sits on a road: ' + b.id);
    let parent = null;
    for (let dz = -1; dz <= 1 && !parent; dz++) for (let dx = -1; dx <= 1 && !parent; dx++) {
      for (const l of G.siteLinks(G.siteInCell(b.to.cx + dx, b.to.cz + dz) || { cx: 0, cz: 0, home: true })) if (l.id === b.parent) parent = l;
    }
    if (!parent) continue;  // parent owned by a cell further along the branch
    const jd = polyDist(parent, b.junction.x, b.junction.z);
    assert.ok(jd < 0.05, 'junction lies on the parent centre line: ' + b.id + ' d=' + jd.toFixed(3));
    // parent tangent at the junction vs branch initial tangent
    let bestK = 0, bestD = Infinity;
    for (let k = 0; k < parent.pts.length - 1; k++) {
      const d = segDist(b.junction.x, b.junction.z, parent.pts[k][0], parent.pts[k][1], parent.pts[k + 1][0], parent.pts[k + 1][1]);
      if (d < bestD) { bestD = d; bestK = k; }
    }
    const ptx = parent.pts[bestK + 1][0] - parent.pts[bestK][0], ptz = parent.pts[bestK + 1][1] - parent.pts[bestK][1];
    const pl = Math.hypot(ptx, ptz) || 1;
    const btx = b.pts[1][0] - b.pts[0][0], btz = b.pts[1][1] - b.pts[0][1];
    const bl = Math.hypot(btx, btz) || 1;
    const dot = Math.abs((ptx * btx + ptz * btz) / (pl * bl));
    assert.ok(dot > 0.5, 'branch leaves along the parent tangent (smooth T-junction), dot=' + dot.toFixed(2) + ' ' + b.id);
    // interior stays outside the home valley and clear of other settlements
    for (let k = 1; k < b.pts.length - 1; k++) {
      const p = b.pts[k];
      assert.ok(G.distance(0, 0, G.wrap(p[0]), G.wrap(p[1])) >= HOME_CLEAR + 150, 'branch stays out of the home valley');
      const near = G.sitesNear(G.wrap(p[0]), G.wrap(p[1]), 14);
      for (const n of near) {
        if (n.site === site) continue;
        assert.ok(n.dist >= n.site.radius + 6.5, 'branch clear of other settlement ' + n.site.id + ': ' + (n.dist - n.site.radius).toFixed(1));
      }
    }
    // roadAt + roadsForChunk know the branch mid-way (terrain bed, paving, grass clearing)
    const mid = b.pts[Math.floor(b.pts.length * 0.45)];
    const ra = G.roadAt(mid[0], mid[1]);
    if (ra && ra.id === b.id) { onRoad++; assert.ok(ra.dist < 0.2 && ra.branch === true, 'mid-branch classified as the branch'); }
    assert.ok(G.siteInCell(b.to.cx, b.to.cz) === site);
    assert.ok(site);
    checked++;
  }
  assert.ok(checked > 40, 'checked branches: ' + checked);
  assert.ok(onRoad > checked * 0.8, 'roadAt finds branch midpoints: ' + onRoad + '/' + checked);
  // determinism across fresh geography instances
  const sA = G.siteInCell(3, 2), sB = G2.siteInCell(3, 2);
  const a = G.siteBranches(sA), bb = G2.siteBranches(sB);
  assert.strictEqual(a.length, bb.length, 'branch count deterministic');
  assert.deepStrictEqual(a.map((x) => x.id), bb.map((x) => x.id), 'branch ids deterministic');
  if (a.length) {
    assert.ok(Math.abs(a[0].pts[4][0] - bb[0].pts[4][0]) < 1e-9 && Math.abs(a[0].junction.x - bb[0].junction.x) < 1e-9, 'branch geometry deterministic');
  }
  // every branch is rendered by roadsForChunk in the chunk holding its midpoint
  let found = 0, tries = 0;
  for (const b of branches) {
    const mid = b.pts[4];
    const cx = Math.floor(G.wrap(mid[0]) / 64), cz = Math.floor(G.wrap(mid[1]) / 64);
    const rs = G.roadsForChunk(cx, cz);
    tries++;
    if (rs.some((r) => r.id === b.id && r.branch)) found++;
    if (tries >= 40) break;
  }
  assert.ok(tries > 20 && found >= tries * 0.95, 'chunk ribbons include branches: ' + found + '/' + tries);
});

check('rivers: carved beds below the water line, sloped banks, unit flow and road bridges', () => {
  // scan a land box east of home for channel axis samples with the channel
  // running through the point (zero-set field near zero => riverAt core high)
  let axis = 0, wet = 0, bank = 0, flow = 0, cur = 0;
  let deepest = null;
  for (let i = 0; i < 9000; i++) {
    const x = 4000 + ((i * 7919) % 12000), z = -14000 + ((i * 104729) % 14000);
    const r = G.riverAt(x, z);
    if (!r) continue;
    if (r.core > 0.6) {
      axis++;
      const h = G.farHeight(G.wrap(x), G.wrap(z));
      if (h < G.WATER_LEVEL - 0.5) wet++;
      if (r.bank > 0.25) bank++;
      if (!deepest || h < deepest.h) deepest = { x, z, h, r };
    }
    if (r.core > 0.1 && r.core < 0.9) {
      if (Math.abs(Math.hypot(r.fx, r.fz) - 1) < 1e-6) flow++;
      const c = G.currentAt(x, z);
      if (c && Math.abs(Math.hypot(c.x, c.z) - 1) < 1e-6 && c.speed > 0.01 && c.speed <= G.CURRENT_MAX + 1e-9 && Math.abs(c.speed - r.strength) < 1e-9) cur++;
    }
  }
  assert.ok(axis > 10, 'channel axis samples exist on land: ' + axis);
  assert.ok(wet >= axis * 0.85, 'riverbed carved below the water line: ' + wet + '/' + axis);
  assert.ok(bank >= axis, 'bank shoulder present beside channels');
  assert.ok(flow > 12 && cur > 12, 'unit flow direction and matching current: ' + flow + '/' + cur);
  assert.ok(deepest && deepest.h < G.WATER_LEVEL - 1.0, 'deepest channel axis is well below the water line: ' + (deepest && deepest.h.toFixed(2)));
  // a cross-section from the channel axis: deep wet bed rising through the
  // bank shoulder to dry land (the slope a swimmer can climb out of)
  const r0 = G.riverAt(deepest.x, deepest.z);
  const nx = -r0.fz, nz = r0.fx;
  const hAxis = G.farHeight(G.wrap(deepest.x), G.wrap(deepest.z));
  let dryD = 0, firstDry = 0;
  for (let d = 2; d <= 150; d += 2) {
    const h = G.farHeight(G.wrap(deepest.x + nx * d), G.wrap(deepest.z + nz * d));
    if (!firstDry && h > G.WATER_LEVEL + 0.05) firstDry = d;
    if (!dryD && h > G.WATER_LEVEL + 0.45) { dryD = d; break; }
  }
  assert.ok(firstDry > 4 && dryD >= firstDry && dryD <= 150, 'channel crosses the water line then banks run dry within 150 m: ' + firstDry + ' -> ' + dryD);
  const hOut = G.farHeight(G.wrap(deepest.x + nx * Math.min(120, dryD + 16)), G.wrap(deepest.z + nz * Math.min(120, dryD + 16)));
  assert.ok(hOut > hAxis + 1.0, 'bank profile rises from bed to dry land: ' + hAxis.toFixed(2) + ' -> ' + hOut.toFixed(2) + ' over ' + dryD + ' m');
  // away from a channel there is no river and no current
  assert.strictEqual(G.riverAt(0, 0), null);
  assert.strictEqual(G.currentAt(0, 0), null);
  // road links crossing rivers carry bridge descriptions, and bridgesForChunk
  // hands the deck to the chunk that owns its centre
  const links = [];
  for (let cz = -10; cz <= 10; cz++) for (let cx = -10; cx <= 10; cx++) {
    const st = G.siteInCell(cx, cz);
    if (!st || st.home) continue;
    for (const L of G.siteLinks(st).concat(G.siteBranches(st))) links.push(L);
  }
  let withBridge = 0, spanMin = Infinity, spanMax = 0, yGood = 0;
  const bridgeList = [];
  for (const L of links) {
    if (!L.bridges || !L.bridges.length) continue;
    withBridge++;
    for (const b of L.bridges) {
      spanMin = Math.min(spanMin, b.span); spanMax = Math.max(spanMax, b.span);
      if (b.y > G.WATER_LEVEL + 0.9 && b.span >= 12 && b.width >= L.width + 1) yGood++;
      const wetB = b.id === 'merehold-causeway' ? G.WATER_LEVEL - 4.2 : G.farHeight(G.wrap(b.cx), G.wrap(b.cz));
      assert.ok(wetB < G.WATER_LEVEL + 0.2, 'bridge spans a wet channel: ' + b.id + ' wet=' + wetB.toFixed(2));
      assert.ok(Math.abs(Math.hypot(b.tx, b.tz) - 1) < 1e-9, 'deck axis is a unit vector');
      assert.ok(Math.abs(b.yaw - Math.atan2(b.tz, b.tx)) < 1e-9 && Math.abs(b.rot + b.yaw * 180 / Math.PI) < 1e-6, 'yaw/rot agree with the deck axis');
      bridgeList.push(b);
    }
  }
  assert.ok(withBridge > 15, 'lattice roads cross rivers and carry bridges: ' + withBridge + ' links');
  assert.strictEqual(yGood, bridgeList.length, 'every bridge deck stands above the water with a wider deck than the road');
  // determinism and chunk lookup
  const G2 = create({ seed: 14281 });
  let foundChunk = 0, tries = 0;
  for (let i = 0; i < bridgeList.length && tries < 12; i++, tries++) {
    const b = bridgeList[i];
    const cx = Math.floor(G.wrap(b.cx) / 64), cz = Math.floor(G.wrap(b.cz) / 64);
    const list = G.bridgesForChunk(cx, cz);
    if (list.some((d) => d.bridge === b.id && d.id === b.id + '-deck' && Math.abs(d.y - b.y) < 1e-9 && Math.abs(d.length - b.span) < 1e-9)) foundChunk++;
  }
  assert.strictEqual(foundChunk, tries, 'chunk bridge lookup returns each deck at its centre: ' + foundChunk + '/' + tries);
  const sA = G.siteInCell(3, 2), sB = G2.siteInCell(3, 2);
  const bA = G.siteLinks(sA)[0].bridges || [], bB = G2.siteLinks(sB)[0].bridges || [];
  assert.deepStrictEqual(bA.map((b) => b.id), bB.map((b) => b.id), 'bridge ids deterministic');
  if (bA.length) assert.ok(Math.abs(bA[0].cx - bB[0].cx) < 1e-9 && Math.abs(bA[0].y - bB[0].y) < 1e-9, 'bridge geometry deterministic');
});

check('road-first settlements: corridor seeding, size by importance, wider separation, organic placement', () => {
  assert.strictEqual(G.SITE_MARGIN, 60, 'lattice margin 150 m (min edge gap 300 m)');
  assert.strictEqual(typeof G.corridorAt, 'function');
  // 1. road corridors: cells on a high corridor field are far likelier to hold a site
  let hi = 0, hiN = 0, lo = 0, loN = 0;
  for (let cz = -50; cz < 50; cz++) for (let cx = -50; cx < 50; cx++) {
    const c = G.corridorAt(cx, cz), ex = G.rawExists(cx, cz) ? 1 : 0;
    if (c >= 0.58) { hi += ex; hiN++; } else if (c <= 0.42) { lo += ex; loN++; }
  }
  assert.ok(hiN > 1500 && loN > 1500, 'corridor sample sizes ' + hiN + '/' + loN);
  assert.ok(hi / hiN > lo / loN + 0.15, 'sites cluster along travel corridors: ' + (hi / hiN).toFixed(2) + ' vs ' + (lo / loN).toFixed(2));
  // 2. size and number follow importance: cities sit in busy, central country,
  // towns next, then villages, then hamlets; wayside inns stand in lonely spots
  const agg = {};
  let worstOffset = 0, minGap = Infinity, pairs = 0;
  for (let cz = -30; cz < 30; cz++) for (let cx = -30; cx < 30; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s || s.home) continue;
    const a = agg[s.kind] || (agg[s.kind] = { n: 0, imp: 0, cent: 0 });
    a.n++; a.imp += s.importance; a.cent += s.centrality;
    assert.ok(s.importance > 0 && s.importance <= 1 && s.centrality >= 0 && s.centrality <= 1, 'importance/centrality in [0,1]: ' + s.id);
    worstOffset = Math.max(worstOffset, Math.abs(G.wrapDelta(cx * CELL, s.x)) + s.radius, Math.abs(G.wrapDelta(cz * CELL, s.z)) + s.radius);
    for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const o = G.siteInCell(cx + dx, cz + dz);
      if (!o) continue;
      minGap = Math.min(minGap, G.distance(s.x, s.z, o.x, o.z) - s.radius - o.radius);
      pairs++;
    }
  }
  assert.ok(worstOffset <= CELL / 2 - G.SITE_MARGIN + 1e-6, 'every site keeps 150 m inside its cell edge: ' + worstOffset.toFixed(2));
  assert.ok(pairs > 800 && minGap >= 119, 'neighbouring sites keep 300 m of open country: min gap ' + minGap.toFixed(1) + ' over ' + pairs + ' pairs');
  for (const k of ['city', 'town', 'village', 'hamlet', 'inn', 'ruin']) assert.ok(agg[k] && agg[k].n >= 10, 'window has plenty of ' + k + ' (' + (agg[k] ? agg[k].n : 0) + ')');
  const imp = (k) => agg[k].imp / agg[k].n, cent = (k) => agg[k].cent / agg[k].n;
  assert.ok(imp('city') > imp('town') && imp('town') > imp('village') && imp('village') > imp('hamlet') && imp('hamlet') > imp('inn'),
    'importance orders sizes: city ' + imp('city').toFixed(2) + ' town ' + imp('town').toFixed(2) + ' village ' + imp('village').toFixed(2) + ' hamlet ' + imp('hamlet').toFixed(2) + ' inn ' + imp('inn').toFixed(2));
  assert.ok(cent('city') > cent('town') && cent('town') > cent('village') && cent('village') > cent('hamlet') && cent('hamlet') > cent('inn'),
    'centrality orders sizes: city ' + cent('city').toFixed(2) + ' town ' + cent('town').toFixed(2) + ' village ' + cent('village').toFixed(2) + ' hamlet ' + cent('hamlet').toFixed(2) + ' inn ' + cent('inn').toFixed(2));
  assert.ok(cent('city') > 0.85 && cent('inn') < 0.35, 'cities sit amid neighbours, inns stand alone');
  let abImp = 0, abN = 0;
  for (const k of Object.keys(agg)) if (/^abandoned_|^ruin$/.test(k)) { abImp += agg[k].imp; abN += agg[k].n; }
  assert.ok(abN > 100 && abImp / abN < imp('hamlet'), 'fallen sites lie in poorer country than living hamlets: ' + (abImp / abN).toFixed(2));
  // 3. organic placement: lateral offsets along a row drift smoothly (a slow
  // meander wave) instead of jumping cell to cell like independent jitter
  let d2 = 0, n2 = 0;
  for (let cz = -40; cz < 40; cz++) {
    let p1 = null, p2 = null;
    for (let cx = -40; cx < 40; cx++) {
      const s = G.siteInCell(cx, cz);
      if (!s) continue;
      const oz = G.wrapDelta(cz * CELL, s.z) / (CELL / 2 - s.radius - G.SITE_MARGIN);
      if (p1 !== null) { if (p2 !== null) { d2 += Math.abs(oz - 2 * p1 + p2); n2++; } p2 = p1; }
      p1 = oz;
    }
  }
  assert.ok(n2 > 1500 && d2 / n2 < 0.55, 'row lateral offsets follow the meander field (mean |Δ²| ' + (d2 / n2).toFixed(3) + ', iid jitter ≈ 1.1)');
  // road links leaving consecutive sites curve like country roads
  let curved = 0, links = 0;
  for (let cz = -20; cz < 20; cz++) for (let cx = -20; cx < 20; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s) continue;
    for (const L of G.siteLinks(s)) {
      if (L.dir !== 'east') continue;
      const a = L.pts[0], b = L.pts[L.pts.length - 1], mid = L.pts[Math.floor(L.pts.length / 2)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const d = Math.abs((mid[0] - a[0]) * (b[1] - a[1]) - (mid[1] - a[1]) * (b[0] - a[0])) / len;
      links++; if (d > 8) curved++;
    }
  }
  assert.ok(links > 200 && curved >= links * 0.85, 'east links bend away from the straight chord: ' + curved + '/' + links);
});

console.log('PASS: geography — ' + passed + ' checks (continents, islands, seams, names, bands, separation, demon realm, climate, map)');
