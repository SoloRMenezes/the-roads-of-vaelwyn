/*
 * Vaelwyn geography — the finite, wrapping world.
 *
 * The world is a torus of SIZE x SIZE metres (SIZE / 5.2 m/s = 12.03 real hours
 * of walking, so the far side is 6.01 hours away in either direction). Every
 * function here is a pure function of (seed, world position): nothing is stored
 * across sessions, every player on every device derives the same continents,
 * coastlines, biomes, settlement sites and roads.
 *
 * Coordinates are centred on Hollowmere: x, z run in [-HALF, HALF). Anything
 * outside is wrapped in by the exported helpers, so all features are periodic
 * and the seam (x = +-HALF, z = +-HALF) is just more world.
 *
 * Engine-free: runs in the browser (globalThis.VaelwynGeography) and in node
 * (module.exports) for the rule tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynGeography = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const TAU = Math.PI * 2;

  const CHUNK = 64;
  const WALK_SPEED = 5.2;                       // metres per second, normal walking pace
  const CHUNKS_PER_SIDE = 3520;                 // 3520 * 64 = 225,280 m
  const SIZE = CHUNK * CHUNKS_PER_SIDE;
  const HALF = SIZE / 2;                        // 112,640 m
  const CELL = 1024;                            // settlement lattice cell (metres)
  const NCELLS = SIZE / CELL;                   // 220 cells per side -> exact tiling
  const WATER_LEVEL = -0.62;
  const WALK_HOURS = SIZE / WALK_SPEED / 3600;  // 12.03 h around, 6.01 h to the far side
  const HOME_CLEAR = 3100;                      // global sites/roads stay out of the hand-built home region
  const HOME_KEEP = 2800;                       // local terrain is untouched inside this radius
  const HOME_BLEND = 1800;                      // and blends into the continental terrain over this distance

  // A permanent island town reserved for the future first-class wizard exam.
  const LAKE = Object.freeze({ x: 8192, z: -6144, island: 292, shore: 540, rim: 760,
    floor: 2.4, siteId: 'site-merehold' });

  function hash(seed, x, z) {
    let n = (seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263)) >>> 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function rng(seed) {
    let n = seed >>> 0;
    return function () {
      n = (n + 0x6d2b79f5) | 0;
      let t = Math.imul(n ^ (n >>> 15), 1 | n);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- torus helpers -------------------------------------------------------
  function wrap(v) {
    let r = (v + HALF) % SIZE;
    if (r < 0) r += SIZE;
    return r - HALF;
  }
  // signed shortest offset from `from` to `to` (in (-HALF, HALF])
  function wrapDelta(from, to) {
    let d = (to - from) % SIZE;
    if (d > HALF) d -= SIZE;
    else if (d < -HALF) d += SIZE;
    return d;
  }
  const dx = (from, to) => wrapDelta(from, to);
  const dz = (from, to) => wrapDelta(from, to);
  function distance(ax, az, bx, bz) {
    return Math.hypot(wrapDelta(ax, bx), wrapDelta(az, bz));
  }
  // chunk index in [-CHUNKS_PER_SIDE/2, CHUNKS_PER_SIDE/2)
  function wrapChunk(c) {
    let r = (c + CHUNKS_PER_SIDE / 2) % CHUNKS_PER_SIDE;
    if (r < 0) r += CHUNKS_PER_SIDE;
    return r - CHUNKS_PER_SIDE / 2;
  }
  function chunkDelta(a, b) {
    let d = (a - b) % CHUNKS_PER_SIDE;
    if (d > CHUNKS_PER_SIDE / 2) d -= CHUNKS_PER_SIDE;
    else if (d < -CHUNKS_PER_SIDE / 2) d += CHUNKS_PER_SIDE;
    return d;
  }
  // settlement-lattice cell containing (x, z); cells are centred on multiples of CELL
  function wrapCell(c) {
    let r = (c + NCELLS / 2) % NCELLS;
    if (r < 0) r += NCELLS;
    return r - NCELLS / 2;
  }
  function cellOf(v) { return wrapCell(Math.floor(v / CELL + 0.5)); }
  const u01 = (x) => (wrap(x) + HALF) / SIZE;

  // ---- periodic value noise -----------------------------------------------
  // u, v are world-normalised coordinates in [0, 1); the lattice wraps every
  // `cells` points, so the field is periodic with period SIZE in both axes.
  function pnoise(seed, u, v, cells) {
    const fx = u * cells, fz = v * cells;
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = smoother(fx - i), tz = smoother(fz - j);
    const w = (k) => ((k % cells) + cells) % cells;
    const i0 = w(i), i1 = w(i + 1), j0 = w(j), j1 = w(j + 1);
    return mix(
      mix(hash(seed, i0, j0), hash(seed, i1, j0), tx),
      mix(hash(seed, i0, j1), hash(seed, i1, j1), tx),
      tz
    );
  }
  function pfbm(seed, u, v, cells, octaves, gain) {
    let amp = 1, sum = 0, norm = 0, c = cells;
    const g = gain === undefined ? 0.5 : gain;
    for (let o = 0; o < octaves; o++) {
      sum += amp * pnoise(seed + o * 101, u, v, c);
      norm += amp;
      amp *= g;
      c *= 2;
    }
    return sum / norm;
  }

  // ---- name tables ---------------------------------------------------------
  const A = ['Bram', 'Alder', 'Thistle', 'Ash', 'Oakh', 'Marl', 'Wen', 'Der', 'Fen', 'Harrow', 'Cald', 'Elm',
    'Rook', 'Sable', 'Tor', 'Dun', 'Mor', 'Gal', 'Lark', 'Elder', 'Briar', 'Crow', 'Dusk', 'Ever', 'Frost',
    'Glen', 'Hazel', 'Iron', 'Kestrel', 'Linden', 'Mist', 'Nettle', 'Orrin', 'Pike', 'Quill', 'Raven', 'Stone',
    'Tarn', 'Umber', 'Vale', 'Wold', 'Yew', 'Amber', 'Birch', 'Cinder', 'Dove', 'Ember', 'Flint', 'Gorse', 'Hollow'];
  const MID = ['', '', '', '', 'en', 'in', 'er', 'al', 'or', 'as', 'un', 'el'];
  const B = ['well', 'ford', 'mere', 'ton', 'by', 'combe', 'stead', 'wick', 'hollow', 'brook', 'field', 'moss',
    'dale', 'ridge', 'moor', 'shire', 'ham', 'ley', 'worth', 'bury', 'croft', 'gate', 'haven', 'mark'];
  // rural prefixes: most settlements carry none, the rest take a direction or age marker
  const PRE = ['', '', '', '', '', '', '', 'Upper', 'Lower', 'Old', 'New', 'North'];
  // each entry here is distinct: the name-list builder deduplicates rendered
  // names, and the city space must still hold more names than lattice cells
  const CITY_A = ['Aure', 'Valen', 'High', 'Kor', 'Mor', 'Silver', 'Thorn', 'Dawn', 'Elder', 'Onyx', 'Sol', 'Lumen',
    'Cael', 'Vesper', 'Regal', 'Iron', 'Gold', 'Storm', 'Crown', 'Ember', 'Bastion', 'Cinder', 'Frost', 'Gale',
    'Haven', 'Jade', 'Kings', 'Lark', 'Moon', 'Night', 'Pearl', 'Raven'];
  const CITY_B = ['spire', 'haven', 'reach', 'hold', 'gate', 'crest', 'march', 'crown', 'watch', 'bastion', 'gard',
    'fell', 'port', 'hearth', 'wall', 'shire', 'vault', 'moor', 'ridge', 'burg'];
  const CITY_C = ['', 'shire', 'march', 'reach', 'vault', 'crown', 'gard', 'haven', 'fell', 'port',
    'gate', 'hold', 'watch', 'spire', 'wall', 'hearth', 'crest', 'moor', 'ridge', 'bury'];
  const CITY_PRE = ['', '', '', '', '', '', 'New', 'Old', 'High', 'Grand', 'Royal', 'Free', 'Far', 'Bright', 'Grey', 'Wide'];
  const RUIN_ADJ = ['Silver', 'Grey', 'Mossy', 'Weeping', 'Hollow', 'Amber', 'Dusky', 'Windworn', 'Thistle',
    'Stony', 'Quiet', 'Bramble', 'Gilded', 'Frosted', 'Old', 'Sundered', 'Whispering', 'Cinder', 'Marrow', 'Long'];
  const RUIN_NOUN = ['Ring', 'Barrow', 'Standing Stones', 'Vault', 'Watch', 'Cairn', 'Arch', 'Circle', 'Temple', 'Keep'];
  const INN_NOUN = ['Hart', 'Boar', 'Lantern', 'Wheel', 'Crown', 'Fox', 'Hound', 'Kettle', 'Bell', 'Bridge', 'Sheaf', 'Flagon'];
  const ROAD_NOUN = ['Road', 'Way', 'Reach', 'Trail', 'March', 'Track'];
  // Global rivers (see farHeightU): RIVER_CORE / RIVER_BANK are half-widths of
  // the wet channel and its bank shoulder in zero-set field units, RIVER_DEPTH
  // is how far the bed is cut below WATER_LEVEL, CURRENT_MAX the downstream
  // drift speed (m/s) at the centre of a full river.
  const RIVER_CORE = 0.0075, RIVER_BANK = 0.022, RIVER_DEPTH = 2.35, CURRENT_MAX = 1.45;
  const REALM_A = ['Kor', 'Elar', 'Dusk', 'Thal', 'Vor', 'Sable', 'Ily', 'Grim', 'Aure', 'Mor', 'Cael', 'Nym',
    'Orn', 'Syl', 'Dra', 'Fen'];
  const REALM_B = ['vath', 'ion', 'mere', 'yra', 'heim', 'reach', 'thys', 'hold', 'graven', 'moria', 'dorn', 'lune',
    'sara', 'vald', 'rune', 'tir'];
  const DEMON_A = ['Mal', 'Vrak', 'Mor', 'Ash', 'Dus', 'Gor', 'Nyx', 'Bael', 'Khar', 'Zul', 'Ruv', 'Ith'];
  const DEMON_B = ['goroth', 'harrow', 'moor', 'graave', 'drakor', 'thul', 'zir', 'nok', 'vaash', 'rend', 'mor', 'gath'];
  // "of ..." epithets for ruins and inns so every site on the torus can carry its own name
  const PLACE_TAGS = ['the Ford', 'the Old Road', 'the Grey Hills', 'the Long Mere', 'Ashfen', 'the Weeping Wood',
    'the King\'s Reach', 'the North Way', 'Cinderfall', 'the Misty Vale', 'the Broken Crown', 'Silverwater',
    'the Thistle Downs', 'the Hollow Road', 'Ravensmoor', 'the Amber Fields', 'the Windworn Coast', 'Old Karrow',
    'the Quiet Stones', 'the Ember Hills', 'Frostmere', 'the Green Gate', 'Duskwater', 'the Sundered Bridge', 'the Lark Hills',
    'the Salt Coast', 'the Sable Downs', 'Brightwater', 'the Widow\'s Walk', 'the Copper Hills', 'the Mended Gate',
    'the Sleeping Stones', 'Thornmere', 'the Drowned Ford', 'the Shepherd\'s Rest', 'Greywater', 'the Pale Cliffs',
    'the Rowan Wood', 'the Sunk Road', 'the Hollowmere', 'the Storm Coast', 'the Vintner\'s Vale', 'the Crooked Arch',
    'the Lantern Road', 'the Last Bridge'];
  const PAIR_TAGS = ['', '', '', '', 'Vesper', 'Marrow', 'Thistle', 'Cinder', 'Linden', 'Orrin'];

  function pick(list, h) { return list[Math.min(list.length - 1, Math.floor(h * list.length))]; }

  // "Hollowhollow" / "Crowncrown" style names: a repeated syllable at the end
  const DOUBLED_END = /([a-z]{3,})\1$/;
  function cleanName(nm) {
    if (DOUBLED_END.test(nm.toLowerCase())) return false;
    const words = nm.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);
    for (let i = 1; i < words.length; i++) {
      if (words[i] === words[i - 1]) return false;
      // "Silver ... Silverwater": same stem twice in one name reads as a repeat
      if (words[i].slice(0, 5) === words[i - 1].slice(0, 5) && words[i].length > 3) return false;
    }
    return true;
  }

  /*
   * Unique stable names. For each kind of place, render every combination in
   * its tables, drop empty/duplicated/doubled-syllable results, shuffle the
   * survivors once with a fixed seed, and record the list at module scope.
   * A cell takes the entry at its own lattice index k in [0, NCELLS^2). Each
   * list is larger than the lattice (checked below), so two cells of the same
   * kind can never share a name, and later lists skip any name an earlier
   * list already took. A site's name therefore depends only on its kind and
   * cell, never on which other sites happen to exist or on query order.
   */
  const NAME_SPACES = {
    rural: {
      key: 'rural',
      cap: A.length * MID.length * B.length * PRE.length,
      render: (i) => {
        const pre = PRE[i % PRE.length]; i = Math.floor(i / PRE.length);
        const b = B[i % B.length]; i = Math.floor(i / B.length);
        const mid = MID[i % MID.length]; i = Math.floor(i / MID.length);
        const a = A[i % A.length];
        return (pre ? pre + ' ' : '') + a + mid + b;
      }
    },
    city: {
      key: 'city',
      cap: CITY_A.length * CITY_B.length * CITY_C.length * CITY_PRE.length,
      render: (i) => {
        const pre = CITY_PRE[i % CITY_PRE.length]; i = Math.floor(i / CITY_PRE.length);
        const c = CITY_C[i % CITY_C.length]; i = Math.floor(i / CITY_C.length);
        const b = CITY_B[i % CITY_B.length]; i = Math.floor(i / CITY_B.length);
        const a = CITY_A[i % CITY_A.length];
        return (pre ? pre + ' ' : '') + a + b + c;
      }
    },
    ruin: {
      key: 'ruin',
      cap: RUIN_ADJ.length * RUIN_NOUN.length * PLACE_TAGS.length * PAIR_TAGS.length,
      render: (i) => {
        const pair = PAIR_TAGS[i % PAIR_TAGS.length]; i = Math.floor(i / PAIR_TAGS.length);
        const tag = PLACE_TAGS[i % PLACE_TAGS.length]; i = Math.floor(i / PLACE_TAGS.length);
        const noun = RUIN_NOUN[i % RUIN_NOUN.length]; i = Math.floor(i / RUIN_NOUN.length);
        const adj = RUIN_ADJ[i % RUIN_ADJ.length];
        // half of the names skip the "of ..." tail so short names stay common
        const tail = (i + adj.length) % 2 === 0 && pair === '' ? '' : ' of ' + tag + (pair ? ' and ' + pair : '');
        return 'The ' + adj + ' ' + noun + tail;
      }
    },
    inn: {
      key: 'inn',
      cap: RUIN_ADJ.length * INN_NOUN.length * PLACE_TAGS.length * PAIR_TAGS.length,
      render: (i) => {
        const pair = PAIR_TAGS[i % PAIR_TAGS.length]; i = Math.floor(i / PAIR_TAGS.length);
        const tag = PLACE_TAGS[i % PLACE_TAGS.length]; i = Math.floor(i / PLACE_TAGS.length);
        const noun = INN_NOUN[i % INN_NOUN.length]; i = Math.floor(i / INN_NOUN.length);
        const adj = RUIN_ADJ[i % RUIN_ADJ.length];
        const tail = (i + adj.length) % 3 === 0 && pair === '' ? '' : (pair ? ' of ' + tag + ' and ' + pair : ' of ' + tag);
        return 'The ' + adj + ' ' + noun + ' Inn' + tail;
      }
    }
  };
  const NN = NCELLS * NCELLS;
  const NAME_SEED = 0x4e414d45;
  // Deterministic Fisher-Yates (fixed seed, independent of the world seed) so
  // neighbouring cells draw names from all over the tables.
  function shuffleNames(list, salt) {
    let n = (NAME_SEED ^ Math.imul(salt | 0, 2654435761)) >>> 0;
    const rnd = () => {
      n = (n + 0x6d2b79f5) | 0;
      let t = Math.imul(n ^ (n >>> 15), 1 | n);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }
  let namesBuilt = false;
  function buildNames() {
    if (namesBuilt) return;
    const taken = new Set(['Hollowmere']);
    const order = [NAME_SPACES.rural, NAME_SPACES.city, NAME_SPACES.ruin, NAME_SPACES.inn];
    for (let s = 0; s < order.length; s++) {
      const space = order[s];
      const seen = new Set(), list = [];
      for (let i = 0; i < space.cap; i++) {
        const nm = space.render(i);
        if (seen.has(nm) || taken.has(nm) || !cleanName(nm)) continue;
        seen.add(nm);
        list.push(nm);
      }
      shuffleNames(list, s + 1);
      if (list.length < NN) throw new Error('name space too small: ' + space.key + ' (' + list.length + ' < ' + NN + ')');
      for (let i = 0; i < list.length; i++) taken.add(list[i]);
      space.list = list;
    }
    namesBuilt = true;
  }
  function nameIndex(cx, cz) {
    return (((cx + NCELLS / 2) % NCELLS) + NCELLS) % NCELLS +
      ((((cz + NCELLS / 2) % NCELLS) + NCELLS) % NCELLS) * NCELLS;
  }
  function siteName(kind, cx, cz) {
    buildNames();
    const space = kind === 'ruin' ? NAME_SPACES.ruin : kind === 'inn' ? NAME_SPACES.inn
      : (kind === 'city' || kind === 'abandoned_city') ? NAME_SPACES.city : NAME_SPACES.rural;
    return space.list[nameIndex(cx, cz)];
  }

  // ---- biomes --------------------------------------------------------------
  const PALETTE = {
    ocean:   { id: 'ocean',   label: 'the open sea',      tree: 0,  conifer: 0,    rock: 0,  bush: 0,  grass: [0.32, 0.43, 0.42] },
    beach:   { id: 'beach',   label: 'the shore',         tree: 1,  conifer: 0,    rock: 2,  bush: 2,  grass: [0.72, 0.66, 0.48] },
    meadow:  { id: 'meadow',  label: 'the wide plains',   tree: 9,  conifer: 0.1,  rock: 5,  bush: 9,  grass: [0.42, 0.58, 0.26] },
    woodland:{ id: 'woodland',label: 'the deep woods',    tree: 46, conifer: 0.2,  rock: 4,  bush: 14, grass: [0.30, 0.49, 0.22] },
    elderwood:{ id: 'elderwood', label: 'the elder wood', tree: 52, conifer: 0.16, rock: 5,  bush: 18, grass: [0.24, 0.42, 0.19] },
    pinewood:{ id: 'pinewood',label: 'the pine woods',    tree: 46, conifer: 0.88, rock: 7,  bush: 10, grass: [0.27, 0.43, 0.24] },
    wetland: { id: 'wetland', label: 'the wetlands',      tree: 15, conifer: 0.1,  rock: 2,  bush: 13, grass: [0.30, 0.46, 0.25] },
    highland:{ id: 'highland',label: 'the highlands',     tree: 10, conifer: 0.9,  rock: 16, bush: 4,  grass: [0.44, 0.47, 0.32] },
    desert:  { id: 'desert',  label: 'the desert',        tree: 1,  conifer: 0,    rock: 7,  bush: 3,  grass: [0.71, 0.60, 0.36] },
    snowy:   { id: 'snowy',   label: 'the snowfields',    tree: 10, conifer: 0.74, rock: 7,  bush: 3,  grass: [0.76, 0.82, 0.86] },
    swamp:   { id: 'swamp',   label: 'the swamp',         tree: 24, conifer: 0.05, rock: 1,  bush: 16, grass: [0.23, 0.35, 0.22] },
    demon:   { id: 'demon',   label: 'the Demon Realm',   tree: 9,  conifer: 0.55, rock: 18, bush: 6,  grass: [0.27, 0.15, 0.16] }
  };

  // ---- continent archetypes ------------------------------------------------
  // Each outer continent gets a different landmass character. The northern
  // outer realm is the elongated forest-and-mountain continent (Duskthys on
  // seed 14281), the western southern one the cold fjord continent (Ornion),
  // the eastern southern one the warm crescent (Nymlune) and the demon
  // continent the jagged volcanic one (Nyxdrakor).
  const ARCHETYPES = {
    mainland:    { label: 'irregular fertile mainland', stretch: [1.05, 0.95], ridge: 1.0,  hills: 1.0 },
    forestridge: { label: 'elongated forest and mountain realm', stretch: [1.52, 0.72], ridge: 1.6, hills: 0.95 },
    fjord:       { label: 'cold rugged fjord realm', stretch: [0.98, 1.06], ridge: 1.25, hills: 1.15 },
    crescent:    { label: 'warm crescent realm', stretch: [1.0, 1.0], ridge: 0.42, hills: 0.55 },
    volcanic:    { label: 'jagged volcanic demon realm', stretch: [1.04, 0.88], ridge: 1.45, hills: 1.25 }
  };

  // Demon Realm difficulty modifiers. Configurable through world options
  // (`demonModifiers`); neutral = 1 for every other continent.
  const DEMON_MODIFIERS = {
    health: 2.2,        // enemy health multiplier
    damage: 1.8,        // enemy damage multiplier
    speed: 1.35,        // enemy movement speed multiplier
    detection: 1.8,     // how far enemies notice the player
    spawnDensity: 2.4,  // enemy spawn count multiplier
    aggression: 1.6,    // shorter attack/pursuit hesitation
    magic: 1.7          // enemy spell power multiplier
  };
  const NEUTRAL_MODIFIERS = { health: 1, damage: 1, speed: 1, detection: 1, spawnDensity: 1, aggression: 1, magic: 1 };

  // Residential house counts per settlement size (commercial and public
  // buildings are extra and never counted towards these bands).
  const RESIDENTIAL = {
    inn: [4, 7],
    hamlet:  [4, 7],
    village: [100, 150],
    town:    [300, 500],
    city:    [1000, 1500],
    abandoned_hamlet:  [5, 15],
    abandoned_village: [24, 40],
    abandoned_town:    [300, 500],
    abandoned_city:    [1000, 1300]
  };

  const KINDS = {
    home:              { radius: 48,  safe: true,  waypoint: true,  tier: 3, inhabited: true },
    hamlet:            { radius: 58,  safe: true,  waypoint: false, tier: 1, inhabited: true },
    village:           { radius: 170, safe: true,  waypoint: true,  tier: 1, inhabited: true },
    town:              { radius: 260, safe: true,  waypoint: true,  tier: 2, inhabited: true },
    city:              { radius: 430, safe: true,  waypoint: true,  tier: 3, inhabited: true },
    inn:               { radius: 58,  safe: true,  waypoint: false, tier: 1, inhabited: true },
    abandoned_hamlet:  { radius: 24,  safe: false, waypoint: false, tier: 1, abandoned: true },
    abandoned_village: { radius: 58,  safe: false, waypoint: false, tier: 1, abandoned: true },
    abandoned_town:    { radius: 118, safe: false, waypoint: false, tier: 2, abandoned: true },
    abandoned_city:    { radius: 190, safe: false, waypoint: false, tier: 3, abandoned: true },
    ruin:              { radius: 16,  safe: false, waypoint: false, tier: 0, abandoned: true, ruin: true }
  };
  const SITE_LABELS = {
    home: 'town', hamlet: 'hamlet', village: 'village', town: 'town', city: 'city', inn: 'inn',
    abandoned_hamlet: 'abandoned hamlet', abandoned_village: 'abandoned village',
    abandoned_town: 'abandoned town', abandoned_city: 'abandoned city', ruin: 'ruins'
  };
  const MAX_RADIUS = Math.max.apply(null, Object.keys(KINDS).map((k) => KINDS[k].radius));

  function create(options) {
    const opts = options || {};
    if (!Number.isInteger(opts.seed)) throw Error('Use an integer seed.');
    const s = opts.seed >>> 0;
    const demonMods = Object.assign({}, DEMON_MODIFIERS, opts.demonModifiers || {});

    // ---- five continents on the torus --------------------------------------
    // Home (Vaelwyn) sits at the centre of the coordinate system; the other
    // four are spread through the quadrants, each with a seeded jitter/radius.
    const spots = [[0.2, 0.22], [0.82, 0.2], [0.2, 0.8], [0.8, 0.8]];
    const demonIndex = 1 + Math.floor(hash(s ^ 0xde3a, 7, 13) * 4); // one of the four outer continents
    const usedNames = new Set(['Vaelwyn']);
    function realmName(i, demon) {
      for (let t = 0; t < 8; t++) {
        const a = pick(demon ? DEMON_A : REALM_A, hash(s ^ 0x9e11, i * 5 + t, 3 + i));
        const b = pick(demon ? DEMON_B : REALM_B, hash(s ^ 0x4c2b, 11 + i, i * 7 + t * 3 + 1));
        const nm = a + b;
        if (!usedNames.has(nm)) { usedNames.add(nm); return nm; }
      }
      return (demon ? 'Demon' : 'Realm') + ' ' + (i + 1);
    }
    const continents = [
      { index: 0, name: 'Vaelwyn', home: true, demon: false, archetype: 'mainland', u: 0.5, v: 0.5,
        radius: 0.150, stretch: ARCHETYPES.mainland.stretch.slice(), rot: 0.35 + hash(s ^ 0x101, 1, 2) * 0.5 }
    ];
    for (let i = 0; i < 4; i++) {
      const k = i + 1;
      const u = spots[i][0] + (hash(s ^ 0x11a, k, 3) - 0.5) * 0.055;
      const v = spots[i][1] + (hash(s ^ 0x22b, 5, k) - 0.5) * 0.055;
      const radius = 0.108 + hash(s ^ 0x33c, k, 9) * 0.040;
      continents.push({ index: k, name: realmName(k, k === demonIndex), home: false, demon: k === demonIndex, u, v, radius });
    }
    // archetypes: the demon continent is volcanic; of the three mortal outer
    // continents the northernmost is the elongated forest-and-mountain realm,
    // the western of the two southern ones is the fjord realm and the eastern
    // one the warm crescent.
    {
      const demonC = continents.find((c) => c.demon);
      demonC.archetype = 'volcanic';
      const rest = continents.filter((c) => !c.home && !c.demon).sort((a, b) => a.v - b.v || a.u - b.u);
      rest[0].archetype = 'forestridge';
      const south = rest.slice(1).sort((a, b) => a.u - b.u);
      south[0].archetype = 'fjord';
      south[1].archetype = 'crescent';
    }
    for (const c of continents) {
      c.fieldSeed = (s * 7 + c.index * 977 + 17) >>> 0;
      const arch = ARCHETYPES[c.archetype];
      c.stretch = arch.stretch.slice();
      c.ridge = arch.ridge;
      c.hills = arch.hills;
      c.harm = [0, 1, 2, 3, 4].map((j) => hash(s ^ 0x7a01, c.index * 11 + j, j * 5 + 3));
      if (c.archetype === 'forestridge') {
        // long axis: along the line from the world centre through the realm, so
        // the continent reads as a stretched ridge on the seed map
        c.rot = Math.atan2(c.v - 0.5, c.u - 0.5) + (hash(s ^ 0x6b1, c.index, 5) - 0.5) * 0.7;
      } else if (c.archetype === 'crescent') {
        c.rot = 0;
        // bay opens away from the world's heart, so the crescent hugs the ocean side
        const ou = c.u - 0.5, ov = c.v - 0.5, ol = Math.hypot(ou, ov) || 1;
        c.bayDir = [ou / ol, ov / ol];
      } else if (c.archetype === 'fjord') {
        c.rot = hash(s ^ 0x3f1, c.index, 2) * 0.9;
        // inlets: seeded notch bearings and depths
        c.notches = [];
        for (let j = 0; j < 6; j++) {
          c.notches.push({
            th: (j / 6) * TAU + (hash(s ^ 0x4a2, c.index, j) - 0.5) * 0.55,
            depth: 0.16 + hash(s ^ 0x4b3, c.index + 3, j + 1) * 0.16,
            width: 0.10 + hash(s ^ 0x4c4, c.index, j + 4) * 0.07
          });
        }
      } else if (c.archetype === 'volcanic') {
        c.rot = hash(s ^ 0x5d1, c.index, 4) * 1.4;
      } else {
        c.rot = hash(s ^ 0x2c1, c.index, 6) * 1.2;
      }
    }

    function circDelta(a, b) { let d = (a - b) % 1; if (d > 0.5) d -= 1; else if (d < -0.5) d += 1; return d; }
    function continentDistance(c, u, v) { return Math.hypot(circDelta(u, c.u), circDelta(v, c.v)); }

    // Rotated, stretched offsets from a continent centre and the angular
    // profile of its outline (before coastline noise).
    function contMetrics(c, u, v) {
      const du = circDelta(u, c.u), dv = circDelta(v, c.v);
      const ca = Math.cos(c.rot), sa = Math.sin(c.rot);
      let p = du * ca + dv * sa, q = -du * sa + dv * ca;
      p /= c.stretch[0]; q /= c.stretch[1];
      const d = Math.hypot(p, q);
      const th = Math.atan2(q, p);
      const H = c.harm;
      let hs = 1;
      if (c.archetype === 'forestridge') {
        hs = 1 + 0.085 * Math.sin(2 * th + H[0] * TAU) + 0.075 * Math.sin(3 * th + H[1] * TAU) +
          0.05 * Math.sin(5 * th + H[2] * TAU) + 0.03 * Math.sin(8 * th + H[3] * TAU);
      } else if (c.archetype === 'fjord') {
        let cut = 0;
        for (let i = 0; i < c.notches.length; i++) {
          const nt = c.notches[i];
          let a = Math.abs(th - nt.th) % TAU;
          if (a > Math.PI) a = TAU - a;
          if (a < nt.width) { const k = 1 - a / nt.width; const c2 = Math.cos(k * Math.PI * 0.5); cut = Math.max(cut, nt.depth * c2 * c2); }
        }
        hs = 1.02 + 0.06 * Math.sin(2 * th + H[0] * TAU) + 0.05 * Math.sin(3 * th + H[1] * TAU) + 0.035 * Math.sin(6 * th + H[2] * TAU) - cut;
      } else if (c.archetype === 'volcanic') {
        // jagged, needle-pointed outline
        hs = 1 + 0.07 * Math.sin(2 * th + H[0] * TAU) + 0.06 * Math.sin(4 * th + H[1] * TAU) +
          0.055 * Math.sin(7 * th + H[2] * TAU) + 0.04 * Math.abs(Math.sin(5.5 * th + H[3] * TAU)) - 0.02;
      } else if (c.archetype === 'mainland') {
        hs = 1 + 0.10 * Math.sin(2 * th + H[0] * TAU) + 0.09 * Math.sin(3 * th + H[1] * TAU) +
          0.06 * Math.sin(5 * th + H[2] * TAU) + 0.035 * Math.sin(8 * th + H[3] * TAU);
      } else {
        hs = 1;
      }
      return { du, dv, p, q, d, th, hs };
    }
    // signed margin (in world-normalised units) inside the raw outline; the
    // crescent subtracts an offset bay from its outer disc.
    function shapeMargin(c, m) {
      if (c.archetype === 'crescent') {
        const bx = c.bayDir[0] * c.radius * 0.58, by = c.bayDir[1] * c.radius * 0.58;
        const d2 = Math.hypot(m.du - bx, m.dv - by);
        return Math.min(c.radius * 0.99 - m.d, d2 - c.radius * 0.80);
      }
      return c.radius * m.hs - m.d;
    }

    // Sparse archipelagos: islands only grow where a slow "archipelago sea"
    // mask opens, and within it only the highest peaks of a finer field break
    // the surface. Most of the ocean stays clear open water.
    function islandField(u, v) {
      const gate = pfbm(s ^ 0x7a11, u, v, 7, 2, 0.5);
      if (gate < 0.60) return -1;
      const isl = pfbm(s ^ 0x15f3, u, v, 40, 2, 0.5) - 0.585;
      return (isl + (gate - 0.65) * 0.14) * 5.2;
    }

    // Landness: > 0.04 is land, <= 0 is open ocean. Continents plus the sparse
    // archipelago field. Positive everywhere inside a landmass.
    function landnessU(u, v) {
      let best = -1, idx = 0;
      for (let i = 0; i < continents.length; i++) {
        const c = continents[i];
        const m = contMetrics(c, u, v);
        if (m.d > 2.4 * c.radius + 0.08) continue;
        const n = pfbm(c.fieldSeed, u, v, 20, 3, 0.5) - 0.5;
        let margin = shapeMargin(c, m);
        // fjords and volcanic coasts get an extra fine ragged edge
        if (c.archetype === 'fjord' || c.archetype === 'volcanic') {
          margin += (pfbm(c.fieldSeed ^ 0x99, u, v, 76, 2, 0.5) - 0.5) * 0.55 / 7.5;
        }
        const q = margin * 7.5 + n * 1.35;
        if (q > best) { best = q; idx = i; }
      }
      const qi = islandField(u, v);
      if (qi > best) {
        best = qi;
        let nearD = 9, nearI = 0;   // islands belong to the nearest continent's realm
        for (let i = 0; i < continents.length; i++) {
          const d = continentDistance(continents[i], u, v);
          if (d < nearD) { nearD = d; nearI = i; }
        }
        idx = nearI;
      }
      return { value: best, continent: idx };
    }
    function landness(x, z) { return landnessU(u01(x), u01(z)); }

    function continentAt(x, z) {
      const L = landness(x, z);
      const c = continents[L.continent];
      return {
        index: c.index, name: c.name, demon: c.demon && L.value > 0.04, home: c.home && L.value > 0.04,
        land: L.value > 0.04, landness: L.value
      };
    }

    // Find a dry point on each named continent for the test travel menu.
    function continentDestinations() {
      const result = [];
      for (const c of continents) {
        const cx = (c.u - 0.5) * SIZE, cz = (c.v - 0.5) * SIZE;
        let found = null;
        for (let r = 0; r <= 256 && !found; r++) {
          const samples = r === 0 ? 1 : 32;
          for (let i = 0; i < samples; i++) {
            const a = i * Math.PI / 16;
            const x = Math.round(cx + r * 128 * Math.cos(a));
            const z = Math.round(cz + r * 128 * Math.sin(a));
            const land = continentAt(x, z);
            if (land.index === c.index && land.landness > 0.35) {
              found = { name: c.name, x, z, demon: c.demon };
              break;
            }
          }
        }
        if (found) result.push(found);
      }
      return result;
    }

    // ---- global climate: zonal warmth + moisture + noise ---------------------
    // A periodic world: a warm lobe over the east-south seas (Nymlune), a cold
    // current over the west-south (Ornion), cool north-west (Duskthys) and a
    // temperate heart (Vaelwyn). All terms are smooth and periodic on the torus.
    function climateU(u, v) {
      const warm = Math.cos(TAU * (u - 0.82)) * 0.155 + Math.cos(TAU * (v - 0.36)) * 0.115;
      const wave = pfbm(s ^ 0x7e31, u, v, 9, 3, 0.5) - 0.5;
      const temp = 0.495 + warm + wave * 0.20;
      const mWave = pfbm(s ^ 0x3c57, u, v, 11, 3, 0.5) - 0.5;
      const mSlow = pfbm(s ^ 0x5a91, u, v, 6, 2, 0.5) - 0.5;
      const moist = 0.50 + mWave * 0.42 + mSlow * 0.22;
      return { temp, moist };
    }

    // Height without settlement shelves (so site floors can be measured on it).
    function farHeightU(u, v, L, cont) {
      L = L === undefined ? landnessU(u, v) : L;
      cont = cont || continents[L.continent];
      const val = L.value;
      if (val <= 0.04) {
        // Preserve a shallow coastal shelf, then descend into the open basin.
        const offshore = 0.04 - val;
        const basin = smooth(clamp(offshore / 0.34, 0, 1));
        return WATER_LEVEL + 0.02 - offshore * 55 - 90 * basin;
      }
      const lt = smooth(clamp((val - 0.04) / 0.10, 0, 1));
      let h = WATER_LEVEL + 0.02 + 3.8 * lt + Math.max(0, val - 0.18) * 11;
      const arch = cont.archetype;
      const hillAmp = (0.7 + 5.2 * lt) * (cont.hills === undefined ? 1 : cont.hills);
      h += (pfbm(s ^ 0x4b21, u, v, 40, 3, 0.5) - 0.5) * 2 * hillAmp;

      // mountain ranges where a slow mask allows, scaled per archetype
      const ridgeBias = cont.ridge === undefined ? 1 : cont.ridge;
      const mMask = smooth(clamp((pfbm(s ^ 0x6d03, u, v, 13, 2, 0.5) - (0.565 - 0.045 * (ridgeBias - 1))) / 0.13, 0, 1));
      const ridge = clamp(1 - Math.abs(2 * pfbm(s ^ 0x6f17, u, v, 46, 2, 0.5) - 1), 0, 1);
      let mtn = mMask * lt * (3.5 + 44 * Math.pow(ridge, 2.2)) * ridgeBias;
      if (arch === 'forestridge') {
        // a long mountain spine down the middle of the stretched realm
        const m = contMetrics(cont, u, v);
        const across = Math.abs(m.q) / (cont.radius * 0.52);
        const spine = Math.exp(-across * across) * smooth(clamp((val - 0.05) / 0.12, 0, 1));
        mtn += spine * (4 + 30 * Math.pow(ridge, 1.6));
      } else if (arch === 'fjord') {
        // rugged shoulders rising close behind the inlets
        const coast = 1 - smooth(clamp((val - 0.04) / 0.26, 0, 1));
        mtn += coast * lt * (2 + 18 * Math.pow(ridge, 1.8));
      } else if (arch === 'crescent') {
        // low rolling ridge along the spine of the arc
        const m = contMetrics(cont, u, v);
        const across = Math.abs(m.q) / (cont.radius * 0.4);
        mtn *= 0.5;
        mtn += Math.exp(-across * across) * lt * 4.5 * (0.4 + ridge);
      } else if (arch === 'volcanic') {
        const cone = clamp(1 - Math.abs(2 * pfbm(s ^ 0xc0de, u, v, 30, 2, 0.5) - 1), 0, 1);
        mtn += lt * (4 + 22 * Math.pow(cone, 3));
      }
      h += mtn;

      // lakes: broad low basins
      const lakeN = pfbm(s ^ 0x1d05, u, v, 24, 2, 0.5);
      const lakeT = smooth(clamp((lakeN - 0.605) / 0.06, 0, 1)) * (1 - smooth(clamp((h - 4) / 10, 0, 1))) * lt;
      if (lakeT > 0.01) h = mix(h, WATER_LEVEL - 1.9, lakeT);

      // Mountain relief spans kilometres. Keep river valleys low enough for
      // the channel to reach the surface without cutting vertical trenches.
      const ch = Math.abs(2 * pfbm(s ^ 0x7a33, u, v, 26, 2, 0.5) - 1);
      const mountainValley = smooth(clamp((ch - 0.025) / 0.11, 0, 1));
      const relief = Math.max(0, mtn - 12) * smooth(clamp((mtn - 12) / 28, 0, 1));
      // Sharper ridgelines and lower saddles break the broad elevated mass
      // into individual peaks while retaining its maximum elevation.
      // Smaller ridges break up the broad mass into shoulders and summits.
      if (relief > 0 && mountainValley > 0) {
        const crest = 1 - Math.abs(2 * pfbm(s ^ 0x683c, u, v, 180, 3, 0.5) - 1);
        h += relief * 18 * mountainValley * (0.50 + 0.62 * Math.pow(crest, 3));
        const crags = 1 - Math.abs(2 * pfbm(s ^ 0x341e, u, v, 512, 2, 0.5) - 1);
        const gullies = pfbm(s ^ 0x419b, u, v, 1600, 2, 0.5);
        h += smooth(clamp(relief / 22, 0, 1)) * mountainValley *
          (55 * (crags * crags - 0.65) + 22 * (gullies - 0.5));
      }

      // rivers: carved channels along the zero set of a noise field, with a
      // wide gentle bank shoulder and a deep wet riverbed (2.35 m below the
      // water line) so they read as real rivers and can be swum. RIVER_CORE /
      // RIVER_BANK are in zero-set field units; riverAt() exposes the same
      // channel (core, banks, flow direction and current strength).
      const bank = smooth(clamp((RIVER_BANK - ch) / (RIVER_BANK - RIVER_CORE), 0, 1)) * lt;
      const valley = (1 - smooth(clamp((ch - RIVER_BANK) / 0.065, 0, 1))) * lt;
      h = mix(h, Math.min(h, WATER_LEVEL + 2), valley * 0.92);
      if (bank > 0.01) h = mix(h, Math.min(h, WATER_LEVEL + 0.22), bank * 0.45);
      const t = clamp((RIVER_CORE - ch) / RIVER_CORE, 0, 1);
      if (t > 0.01 && lt > 0.02) {
        // gentle shelf approaching the channel, then a guaranteed wet cut: even
        // on high ground the channel axis always reaches the riverbed, so a
        // river is never a dry crease across a hill
        h = mix(h, Math.min(h, WATER_LEVEL - RIVER_DEPTH), smooth(t) * lt * 0.55);
        const cut = smooth(clamp((t - 0.44) / 0.12, 0, 1)) * lt;
        if (cut > 0.01) h = mix(h, WATER_LEVEL - RIVER_DEPTH, cut);
      }

      // the Demon Realm is jagged and broken
      if (cont.demon) {
        const jag = clamp(1 - Math.abs(2 * pfbm(s ^ 0xda77, u, v, 34, 2, 0.5) - 1), 0, 1);
        h += lt * (1.4 + 7.5 * Math.pow(jag, 2.5));
      }
      return h;
    }
    function farHeight(x, z) {
      const u = u01(x), v = u01(z);
      const L = landnessU(u, v);
      return farHeightU(u, v, L);
    }

    // River channel at a world point: null away from any channel, otherwise
    // { ch, core, bank, fx, fz, strength }. `core` is 1 on the channel axis and
    // fades to 0 at the wet-bank line, `bank` is the wider shoulder, (fx, fz)
    // the unit flow direction along the channel (smoothly oriented per basin,
    // perpendicular to the channel gradient) and `strength` = core * CURRENT_MAX.
    function riverAt(x, z) {
      const wx = wrap(x), wz = wrap(z);
      const u = u01(wx), v = u01(wz);
      const F = (uu, vv) => 2 * pfbm(s ^ 0x7a33, uu, vv, 26, 2, 0.5) - 1;
      const f = F(u, v);
      const ch = Math.abs(f);
      if (ch > RIVER_BANK) return null;
      const L = landnessU(u, v);
      const lt = smooth(clamp((L.value - 0.04) / 0.10, 0, 1));
      if (lt <= 0.02) return null;
      const core = smooth(clamp((RIVER_CORE - ch) / RIVER_CORE, 0, 1)) * lt;
      const bank = smooth(clamp((RIVER_BANK - ch) / (RIVER_BANK - RIVER_CORE), 0, 1)) * lt;
      if (core < 0.002 && bank < 0.004) return null;
      // channel tangent: perpendicular to the field gradient (finite difference
      // in metres so the step is the same everywhere on the torus)
      const e = 2.5;
      const gx = (F(u01(wx + e), v) - F(u01(wx - e), v)) / (2 * e);
      const gz = (F(u, u01(wz + e)) - F(u, u01(wz - e))) / (2 * e);
      const gl = Math.hypot(gx, gz) || 1e-12;
      let tx = -gz / gl, tz = gx / gl;
      // smooth basin orientation so a river keeps flowing one way along its
      // length and reverses only across a gentle divide
      const sg = pfbm(s ^ 0x4f1b, u, v, 5, 2, 0.5) - 0.5;
      if (sg < 0) { tx = -tx; tz = -tz; }
      return { ch, core, bank, fx: tx, fz: tz, strength: core * CURRENT_MAX };
    }
    // Downstream current for a swimmer/wader: { x, z, speed } unit direction × m/s.
    function currentAt(x, z) {
      const r = riverAt(x, z);
      if (!r || r.core < 0.05) return null;
      return { x: r.fx, z: r.fz, speed: r.strength };
    }

    function farBiomeU(u, v, L, cont) {
      L = L || landnessU(u, v);
      cont = cont || continents[L.continent];
      const val = L.value;
      if (val <= 0.04) return PALETTE.ocean;
      if (cont.demon) return PALETTE.demon;
      if (val <= 0.058) return PALETTE.beach;
      const cl = climateU(u, v);
      const h = farHeightU(u, v, L, cont);
      const arch = cont.archetype;
      // temperature falls with elevation; coastal ranges are wetter, the warm crescent drier
      const temp = cl.temp - Math.max(0, h - 10) * 0.0052;
      const moist = cl.moist + (arch === 'forestridge' ? 0.045 : arch === 'crescent' ? -0.035 : arch === 'fjord' ? 0.02 : 0);
      if (h > 27) return PALETTE.highland;
      if (temp < 0.405) return PALETTE.snowy;
      if (temp > 0.575 && moist < 0.475) return PALETTE.desert;
      if (moist > 0.60 && h < 6.5) return PALETTE.swamp;
      if (h > 19) return PALETTE.highland;
      if (temp < 0.47 && moist > 0.455) return PALETTE.pinewood;
      if (moist > 0.63 && temp >= 0.44 && temp < 0.54 && h >= 5 && h < 19) return PALETTE.elderwood;
      if (moist > 0.52) return PALETTE.woodland;
      return PALETTE.meadow;
    }
    function farBiomeAt(x, z) { return farBiomeU(u01(x), u01(z)); }

    // ---- settlement sites on a 1024 m lattice ------------------------------
    // Cells are indexed in [-110, 110); cell (cx, cz) is centred on (cx*1024, cz*1024).
    // Each site is jittered by at most CELL/2 - radius - 100 metres, so any two
    // sites in neighbouring cells keep at least 200 m of open country between
    // their built-up edges without any neighbour lookups (no recursion, pure).
    const siteCache = new Map();
    const HOME_SITE = {
      id: 'home-hollowmere', cx: 0, cz: 0, kind: 'home', label: 'town', x: 0, z: 0,
      radius: KINDS.home.radius, safe: true, waypoint: true, inhabited: true, abandoned: false,
      tier: 3, home: true, continent: 0, continentName: 'Vaelwyn', demon: false, floor: 0.5, wpId: 'wp-home-hollowmere',
      name: 'Hollowmere'
    };
    function homeYield() { return { species: 0, ore: 0, arcane: 0 }; }

    // ---- road-first settlement lattice -------------------------------------
    // Travel corridors: a slow seeded field on the cell lattice. Sites are
    // seeded along these corridors (denser where the field is high); cells on
    // a corridor with many populated neighbours grow into towns and cities,
    // while quiet, isolated cells keep only wayside inns, ruins or abandoned
    // shells. Because the fields are smooth over ~10 cells, a region feels
    // like a settled valley or a lonely frontier instead of hash noise.
    const SITE_MARGIN = 60;               // clear metres inside a cell edge (min edge gap 300 m)
    function corridorAt(cx, cz) {
      return pfbm(s ^ 0x9c41, u01(cx * CELL), u01(cz * CELL), 9, 2, 0.5);
    }
    function rawExists(cx, cz) {
      if (cx === 0 && cz === 0) return true;
      const c = corridorAt(cx, cz);
      const p = 0.46 + 0.36 * smooth(clamp((c - 0.28) / 0.44, 0, 1));
      return hash(s ^ 0x51e7, cx, cz) < p;
    }
    // populated neighbours (8-way) as a fraction: the cell's centrality
    function centralityAt(cx, cz) {
      let n = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (i === 0 && j === 0) continue;
        if (rawExists(cx + i, cz + j)) n++;
      }
      return n / 8;
    }
    // organic alignment: slow waves the east-west road drifts along in z and
    // the north-south road in x, so roads meander across the lattice instead
    // of zig-zagging between independent random jitters
    function meanderZ(cx, cz) {
      return clamp((pfbm(s ^ 0x1e0a, u01(cx * CELL), u01(cz * CELL), 11, 2, 0.5) - 0.5) * 3.4, -1, 1);
    }
    function meanderX(cx, cz) {
      return clamp((pfbm(s ^ 0x2f1b, u01(cx * CELL), u01(cz * CELL), 11, 2, 0.5) - 0.5) * 3.4, -1, 1);
    }

    function rawSite(cx, cz) {
      if (cx === 0 && cz === 0) return HOME_SITE;
      if (cx === 8 && cz === -6) return {
        id: LAKE.siteId, cx, cz, x: LAKE.x, z: LAKE.z, kind: 'town', label: 'town',
        radius: KINDS.town.radius, safe: true, waypoint: true, inhabited: true, abandoned: false,
        tier: 2, continent: 0, continentName: 'Vaelwyn', demon: false, biome: 'grassland',
        name: 'Merehold', wpId: 'wp-merehold', lakeTown: true, examSite: 'first-class-wizard',
        importance: 0.79, centrality: 0.875,
        seed: (s ^ 0x4d657265) >>> 0
      };
      if (!rawExists(cx, cz)) return null;
      // importance: fertile, busy country (slow field + centrality) grows large
      // settlements; the hash roll decides where inside that band it lands
      const c = corridorAt(cx, cz);
      const centrality = centralityAt(cx, cz);
      const score = clamp(0.50 * c + 0.36 * centrality + 0.14 * 0.5, 0, 1);
      const r = hash(s ^ 0x73c3, cx * 13 + 3, cz * 7 + 5);
      const q = score + (r - 0.5) * 0.28;
      // second, independent roll for what stands on poor or lonely ground:
      // wayside inns at sparse crossings, old ruins and abandoned shells
      const r2 = hash(s ^ 0x74d4, cx * 5 + 11, cz * 3 + 7);
      let kind = null;
      if (q >= 0.86) kind = 'city';
      else if (q >= 0.78) kind = 'town';
      else if (q >= 0.64) kind = 'village';
      else if (q >= 0.46) kind = 'hamlet';
      else if (centrality <= 0.25 && c < 0.60 && r2 < 0.70) kind = 'inn';
      else if (r2 < 0.42) kind = 'ruin';
      else if (r2 < 0.68) kind = 'abandoned_hamlet';
      else if (r2 < 0.87) kind = 'abandoned_village';
      else if (r2 < 0.975) kind = 'abandoned_town';
      else kind = 'abandoned_city';
      if (!kind) return null;
      const def0 = KINDS[kind];
      // keep the whole settlement inside its own cell with 150 m to spare, so
      // any two neighbours keep at least 300 m of open country between their
      // built-up edges. Positions drift along the meander fields (organic road
      // curves) with a local jitter so no two neighbours line up.
      const jit = Math.max(0, CELL / 2 - def0.radius - SITE_MARGIN);
      const ox = 0.74 * meanderX(cx, cz) + 0.26 * (hash(s ^ 0x61a1, cx, cz) * 2 - 1);
      const oz = 0.74 * meanderZ(cx, cz) + 0.26 * (hash(s ^ 0x62b2, cx + 5, cz + 9) * 2 - 1);
      const x = wrap(cx * CELL + clamp(ox, -1, 1) * jit);
      const z = wrap(cz * CELL + clamp(oz, -1, 1) * jit);
      if (distance(0, 0, x, z) < HOME_CLEAR + def0.radius) return null;
      if (distance(LAKE.x, LAKE.z, x, z) < LAKE.rim + def0.radius) return null;
      const u = u01(x), v = u01(z);
      const L = landnessU(u, v);
      const cont = continents[L.continent];
      const big = kind === 'city' || kind === 'town' || kind === 'abandoned_city' || kind === 'abandoned_town';
      if (L.value <= (big ? 0.125 : 0.10)) return null;
      // Small settlements can occupy a broad summit or saddle. Reject steep
      // faces before levelling the footprint.
      const siteH = farHeightU(u, v, L, cont);
      if (distance(x, z, LAKE.x, LAKE.z) > 7000) {
        const small = kind === 'village' || kind === 'hamlet';
        if (siteH > (small ? 550 : 150)) return null;
        const probe = def0.radius + 28;
        for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4;
          const edgeH = farHeight(x + Math.cos(a) * probe, z + Math.sin(a) * probe);
          if (Math.abs(edgeH - siteH) > 12 + def0.radius * 0.16) return null;
        }
      }
      let biome = farBiomeU(u, v, L, cont);
      const badForCity = biome.id === 'snowy' || biome.id === 'swamp' || biome.id === 'desert' || biome.id === 'beach';
      // Rare summit villages survive in the Demon Realm.
      const summitVillage = kind === 'village' && siteH > 80 &&
        hash(s ^ 0x771a, cx, cz) < 0.35;
      if (cont.demon && !summitVillage) {
        if (kind === 'inn') return null;
        if (kind === 'ruin') { /* ruins stay ruins */ }
        else if (kind === 'city' || kind === 'abandoned_city') kind = 'ruin';
        else if (!/^abandoned_/.test(kind)) kind = 'abandoned_' + kind;
      }
      if (badForCity && kind === 'city') kind = 'town';
      if (badForCity && kind === 'abandoned_city') kind = 'abandoned_town';
      const kd = KINDS[kind];
      biome = farBiomeU(u, v, L, cont);
      const bands = RESIDENTIAL[kind] || null;
      // Preserve a nearby natural channel through some settlements. Keep the
      // market centre on dry ground so it can still anchor the street network.
      const centreRiver = (kind === 'village' || kind === 'town') ? riverAt(x, z) : null;
      const riverVillage = !!(centreRiver && centreRiver.core < 0.015 && centreRiver.bank > 0.18);
      return {
        riverVillage,
        id: 'site-' + cx + 'x' + cz, cx, cz, x, z, kind, label: SITE_LABELS[kind],
        radius: riverVillage ? Math.round(kd.radius * 1.15) : kd.radius, safe: !!kd.safe, waypoint: !!kd.waypoint, inhabited: !!kd.inhabited,
        abandoned: !!kd.abandoned, ruin: !!kd.ruin, tier: kd.tier,
        importance: Math.round(score * 1000) / 1000, centrality: Math.round(centrality * 1000) / 1000,
        continent: cont.index, continentName: cont.name, demon: cont.demon,
        biome: biome.id, name: siteName(kind, cx, cz),
        wpId: kd.waypoint ? 'wp-' + cx + 'x' + cz : null,
        residential: bands ? bands.slice() : null,
        seed: (hash(s ^ 0x8a4d, cx * 11 + 1, cz * 17 + 3) * 4294967296) >>> 0
      };
    }

    function siteInCell(cx, cz) {
      cx = wrapCell(cx); cz = wrapCell(cz);
      const key = cx + ',' + cz;
      if (siteCache.has(key)) return siteCache.get(key);
      const site = rawSite(cx, cz);
      if (siteCache.size > 12000) siteCache.delete(siteCache.keys().next().value);
      siteCache.set(key, site);
      return site;
    }

    // ---- roads: each site links to the next site east and south ------------
    const roadCache = new Map();  // per-cell link lists
    function siteLinks(site) {
      if (!site || site.home) return [];
      const key = site.cx + ',' + site.cz;
      if (roadCache.has(key)) return roadCache.get(key);
      const out = [];
      if (site.lakeTown) {
        const south = neighbourSite(site, 0, 1);
        if (south) out.push(lakeLink(site, south));
        roadCache.set(key, out);
        return out;
      }
      const east = neighbourSite(site, 1, 0);
      if (east) { const l = makeLink(site, east, 'east'); if (l) out.push(l); }
      const south = neighbourSite(site, 0, 1);
      if (south) { const l = makeLink(site, south, 'south'); if (l) out.push(l); }
      roadCache.set(key, out);
      return out;
    }
    function neighbourSite(site, dx, dz) {
      for (let step = 1; step <= 2; step++) {
        const c = siteInCell(site.cx + dx * step, site.cz + dz * step);
        if (c) return c;
      }
      return null;
    }
    // Find the stretches of a road polyline that cross a river channel (the
    // global terrain is below the water line there) and describe one masonry
    // bridge over each: centre in the link's unwrapped frame, span (wet width
    // + 11 m of abutment), deck top height, and the road direction as both the
    // PlayCanvas Y euler (`rot`, degrees) and the physics box yaw (`yaw`, rad).
    function detectBridges(pts, width) {
      // Sample the polyline and evaluate terrain height near water corridors.
      const samples = [];
      let s0 = 0;
      const STEP = 4;
      for (let k = 0; k < pts.length - 1; k++) {
        const ax = pts[k][0], az = pts[k][1], bx = pts[k + 1][0], bz = pts[k + 1][1];
        const seg = Math.hypot(bx - ax, bz - az);
        if (seg < 1e-6) continue;
        const tx = (bx - ax) / seg, tz = (bz - az) / seg;
        const n = Math.max(1, Math.ceil(seg / STEP));
        for (let j = (k === 0 ? 0 : 1); j <= n; j++) {
          const t = j / n;
          samples.push({ s: s0 + seg * t, x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx, tz });
        }
        s0 += seg;
      }
      if (samples.length < 3) return [];
      const at = (s) => {
        let lo = 0, hi = samples.length - 1;
        while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (samples[mid].s < s) lo = mid; else hi = mid; }
        const A = samples[lo], B = samples[hi];
        const f = B.s > A.s ? clamp((s - A.s) / (B.s - A.s), 0, 1) : 0;
        const tx = A.tx + (B.tx - A.tx) * f, tz = A.tz + (B.tz - A.tz) * f;
        const tl = Math.hypot(tx, tz) || 1;
        return { x: A.x + (B.x - A.x) * f, z: A.z + (B.z - A.z) * f, tx: tx / tl, tz: tz / tl };
      };
      // a sample is wet only when it is genuinely inside a river channel
      // (zero-set field near zero) AND the carved bed actually lies below the
      // water line there — low dry plains must never be mistaken for water
      const wet = samples.map((p) => {
        const wx = wrap(p.x), wz = wrap(p.z);
        const u = u01(wx), v = u01(wz), L = landnessU(u, v);
        if (L.value <= 0.04) return true;
        const ch = Math.abs(2 * pfbm(s ^ 0x7a33, u, v, 26, 2, 0.5) - 1);
        if (ch > RIVER_CORE && pfbm(s ^ 0x1d05, u, v, 24, 2, 0.5) < 0.605) return false;
        return farHeightU(u, v, L) < WATER_LEVEL + 0.04;
      });
      const out = [];
      let i = 0;
      while (i < samples.length) {
        if (!wet[i]) { i++; continue; }
        let j = i;
        // a run may skip one dry sample (small islet/rock) but no more
        let gap = 0;
        for (let k = i + 1; k < samples.length; k++) {
          if (wet[k]) { j = k; gap = 0; }
          else if (++gap > 1) break;
        }
        const sA = Math.max(0, samples[i].s - 5.5), sB = Math.min(s0, samples[j].s + 5.5);
        const span = Math.max(12, sB - sA);
        const sMid = (sA + sB) / 2;
        const mid = at(sMid);
        const a0 = at(sA), a1 = at(sB);
        const bankA = farHeight(wrap(a0.x - a0.tx * 2.5), wrap(a0.z - a0.tz * 2.5));
        const bankB = farHeight(wrap(a1.x + a1.tx * 2.5), wrap(a1.z + a1.tz * 2.5));
        const y = Math.max(WATER_LEVEL + 1.25, Math.max(bankA, bankB) + 0.18);
        const rot = (Math.atan2(-mid.tz, mid.tx) * 180) / Math.PI;
        const yaw = Math.atan2(mid.tz, mid.tx);
        out.push({
          id: 'gribridge-' + Math.round(sMid) + '-' + Math.round(mid.x) + '-' + Math.round(mid.z),
          cx: mid.x, cz: mid.z, tx: mid.tx, tz: mid.tz, s0: sA, s1: sB,
          span, width: width + 1.6, y, rot, yaw
        });
        i = j + 1;
      }
      return out;
    }

    // The only approach to Merehold runs straight across the lake on a causeway.
    // The road resumes its natural curve after reaching the southern shore.
    function lakeLink(a, b) {
      const x = LAKE.x, z = LAKE.z, shoreZ = z + 710;
      const bx = x + wrapDelta(x, b.x), bz = z + wrapDelta(z, b.z);
      const pts = [[x, z + 220], [x, z + 280], [x, z + 560], [x, shoreZ]];
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, u = 1 - t;
        pts.push([u * u * x + 2 * u * t * x + t * t * bx,
          u * u * shoreZ + 2 * u * t * (shoreZ + (bz - shoreZ) * 0.6) + t * t * bz]);
      }
      const span = 286, cx = x, cz = z + 417;
      const bridge = { id: 'merehold-causeway', cx, cz, tx: 0, tz: 1, s0: 274, s1: 560,
        span, width: 8.6, y: LAKE.floor + 0.22, rot: -90, yaw: Math.PI / 2 };
      return { id: 'merehold-road', name: 'Merehold Causeway', from: { cx: a.cx, cz: a.cz, x, z },
        to: { cx: b.cx, cz: b.cz, x: b.x, z: b.z }, pts,
        length: pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0),
        width: 7, surface: 'cobblestone', dir: 'south', bridges: [bridge],
        minX: Math.min(x, bx) - 7, maxX: Math.max(x, bx) + 7,
        minZ: Math.min(z + 220, bz) - 7, maxZ: Math.max(z + 220, bz) + 7 };
    }

    function crossesLake(pts) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const ax = wrapDelta(LAKE.x, a[0]), az = wrapDelta(LAKE.z, a[1]);
        const bx = ax + wrapDelta(a[0], b[0]), bz = az + wrapDelta(a[1], b[1]);
        if (segDist2(0, 0, ax, az, bx, bz) < LAKE.rim * LAKE.rim) return true;
      }
      return false;
    }

    function makeLink(a, b, dir) {
      if (a.lakeTown || b.lakeTown) return null;
      const bx = a.x + wrapDelta(a.x, b.x);
      const bz = a.z + wrapDelta(a.z, b.z);
      const len = Math.hypot(bx - a.x, bz - a.z);
      if (len < 200 || len > 3300) return null;
      const h = hash(s ^ 0xbe11, a.cx * 2 + (dir === 'east' ? 0 : 1), a.cz * 2 + 5);
      const bend = (h - 0.5) * 0.42 * len;
      const nx = -(bz - a.z) / len, nz = (bx - a.x) / len;
      const cx = (a.x + bx) / 2 + nx * bend, czc = (a.z + bz) / 2 + nz * bend;
      const SEG = 12;
      const pts = [];
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG, w0 = (1 - t) * (1 - t), w1 = 2 * (1 - t) * t, w2 = t * t;
        pts.push([w0 * a.x + w1 * cx + w2 * bx, w0 * a.z + w1 * czc + w2 * bz]);
      }
      if (crossesLake(pts)) return null;
      // must stay on land and outside the hand-built home region
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (distance(0, 0, wrap(p[0]), wrap(p[1])) < HOME_CLEAR + 160) return null;
        const L = landness(p[0], p[1]);
        if (L.value <= 0.075) return null;
        if (continents[L.continent].demon !== a.demon) return null;
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1];
      }
      const cobbled = a.tier >= 2 && b.tier >= 2;
      const width = cobbled ? 7 : 6;
      const name = 'the ' + pick(RUIN_ADJ, hash(s ^ 0x77f1, a.cx * 3 + (dir === 'east' ? 1 : 2), a.cz * 5 + 3)) +
        ' ' + pick(ROAD_NOUN, hash(s ^ 0x78f2, a.cx + 7, a.cz * 3 + 1));
      return {
        id: 'groad-' + a.cx + 'x' + a.cz + '-' + (dir === 'east' ? 'e' : 's'), name,
        from: { cx: a.cx, cz: a.cz, x: a.x, z: a.z }, to: { cx: b.cx, cz: b.cz, x: b.x, z: b.z },
        pts, length: len, width, surface: cobbled ? 'cobblestone' : 'dirt', dir,
        bridges: detectBridges(pts, width),
        minX: minX - width, maxX: maxX + width, minZ: minZ - width, maxZ: maxZ + width
      };
    }

    // ---- branch roads: secondary tracks leaving a main link at a T-junction --
    // A branch splits off the centre line of an existing link at a seeded point
    // (30-70% along it) and curves smoothly to a nearby settlement that the
    // east/south lattice does not already road to (a corner-cell site). Its
    // first knot lies exactly on the parent carriageway and its initial tangent
    // follows the parent, so the junction reads as one continuous surface.
    // `branch: true` with `parent`/`junction` marks it as a real link: roadAt,
    // roadsForChunk, terrain grading, vegetation clearing and encounter
    // routing all treat branches like any other road.
    const branchCache = new Map();
    function pointOnLink(L, t) {
      const pts = L.pts;
      let total = 0;
      const segs = [];
      for (let k = 0; k < pts.length - 1; k++) {
        const d = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
        segs.push(d); total += d;
      }
      let want = t * total;
      for (let k = 0; k < segs.length; k++) {
        const d = segs[k];
        if (want <= d || k === segs.length - 1) {
          const f = d > 0.001 ? clamp(want / d, 0, 1) : 0;
          return {
            x: pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f,
            z: pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f,
            tx: d > 0.001 ? (pts[k + 1][0] - pts[k][0]) / d : 1,
            tz: d > 0.001 ? (pts[k + 1][1] - pts[k][1]) / d : 0
          };
        }
        want -= d;
      }
      return { x: pts[0][0], z: pts[0][1], tx: 1, tz: 0 };
    }
    function linkedDirect(a, b) {
      const has = (p, q) => p && q && siteLinks(p).some((L) => L.to.cx === q.cx && L.to.cz === q.cz);
      return has(a, b) || has(b, a) || (b && siteLinks(b).some((L) => L.to.cx === a.cx && L.to.cz === a.cz));
    }
    function makeBranch(parent, t, target) {
      if (target.lakeTown || parent.id === 'merehold-road') return null;
      const P = pointOnLink(parent, t);
      const bx = P.x + wrapDelta(P.x, target.x), bz = P.z + wrapDelta(P.z, target.z);
      const len = Math.hypot(bx - P.x, bz - P.z);
      if (len < 220 || len > 1500) return null;
      // control point: leave along the parent's tangent, then bend toward the target
      const nx = -P.tz, nz = P.tx;
      const side = (bx - P.x) * nx + (bz - P.z) * nz >= 0 ? 1 : -1;
      const h = hash(s ^ 0xb4a1, Math.round(P.x), Math.round(P.z));
      const d1 = Math.min(len * 0.42, 190);
      const bend = Math.min(len * (0.06 + 0.05 * h), d1 * 0.30);   // keep the departure tangent within ~17° of the parent
      const c1x = P.x + P.tx * d1 + nx * side * bend, c1z = P.z + P.tz * d1 + nz * side * bend;
      const SEG = 9;
      const pts = [];
      for (let i = 0; i <= SEG; i++) {
        const u = i / SEG, a0 = (1 - u) * (1 - u), a1 = 2 * (1 - u) * u, a2 = u * u;
        pts.push([a0 * P.x + a1 * c1x + a2 * bx, a0 * P.z + a1 * c1z + a2 * bz]);
      }
      // curve must stay on the target's landmass, outside the home valley,
      // and clear of other settlements' footprints (only its target is entered)
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (distance(0, 0, wrap(p[0]), wrap(p[1])) < HOME_CLEAR + 150) return null;
        const L = landness(p[0], p[1]);
        if (L.value <= 0.075) return null;
        if (continents[L.continent].demon !== target.demon) return null;
        const ns = i >= SEG - 1 ? null : (i > 0 ? nearestSite(wrap(p[0]), wrap(p[1]), 0) : null);
        if (ns && ns.site !== target && ns.dist < ns.site.radius + 7) return null;
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1];
      }
      if (crossesLake(pts)) return null;
      const width = parent.surface === 'cobblestone' && target.tier >= 2 ? 5.4 : 4.4;
      const surface = parent.surface === 'cobblestone' && target.tier >= 2 ? 'cobblestone' : 'dirt';
      const name = 'the ' + pick(RUIN_ADJ, hash(s ^ 0xa711, parent.from.cx * 5 + 1, parent.from.cz * 3 + 2)) +
        ' ' + pick(ROAD_NOUN, hash(s ^ 0xa812, parent.from.cx * 3 + 7, parent.from.cz * 5 + 1)) + ' Branch';
      return {
        id: 'branch-' + parent.id + '-' + target.cx + 'x' + target.cz, name,
        from: { x: P.x, z: P.z }, to: { cx: target.cx, cz: target.cz, x: target.x, z: target.z },
        pts, length: len, width, surface, dir: 'branch', branch: true, parent: parent.id,
        junction: { x: P.x, z: P.z }, bridges: detectBridges(pts, width),
        minX: minX - width, maxX: maxX + width, minZ: minZ - width, maxZ: maxZ + width
      };
    }
    function siteBranches(site) {
      if (!site || site.home) return [];
      const key = site.cx + ',' + site.cz;
      if (branchCache.has(key)) return branchCache.get(key);
      const out = [];
      for (const parent of siteLinks(site)) {
        const a = site, b = siteInCell(parent.to.cx, parent.to.cz);
        if (!b) continue;
        const h = hash(s ^ 0xc5b2, a.cx * 7 + 1, a.cz * 11 + 3);
        if (h >= 0.62) continue;
        const t = 0.30 + 0.40 * hash(s ^ 0xc6c3, a.cx * 5 + 2, a.cz * 3 + 7);
        const P = pointOnLink(parent, t);
        const cand = [];
        if (parent.dir === 'east') {
          for (let col = Math.min(a.cx, b.cx); col <= Math.max(a.cx, b.cx); col++) {
            for (const dz of [-1, 1]) {
              const c = siteInCell(col, a.cz + dz);
              if (c) cand.push(c);
            }
          }
        } else {
          for (let row = Math.min(a.cz, b.cz); row <= Math.max(a.cz, b.cz); row++) {
            for (const dx of [-1, 1]) {
              const c = siteInCell(a.cx + dx, row);
              if (c) cand.push(c);
            }
          }
        }
        const ok = [];
        for (const c of cand) {
          if (c.home || c === a || c === b) continue;
          if (linkedDirect(c, a) || linkedDirect(c, b)) continue;
          const d0 = Math.hypot(wrapDelta(P.x, c.x), wrapDelta(P.z, c.z));
          if (d0 >= 220 && d0 <= 1500) ok.push({ c, d: d0 });
        }
        ok.sort((u, v) => u.d - v.d || u.c.cx - v.c.cx || u.c.cz - v.c.cz);
        for (let i = 0; i < ok.length; i++) {
          const br = makeBranch(parent, t, ok[i].c);
          if (br) { out.push(br); break; }
        }
      }
      branchCache.set(key, out);
      return out;
    }
    // Every road owned by a cell: the main east/south links plus its branches.
    function cellLinks(site) {
      const main = siteLinks(site);
      const br = siteBranches(site);
      return br.length ? main.concat(br) : main;
    }

    function segDist2(px, pz, ax, az, bx, bz) {
      const vx = bx - ax, vz = bz - az;
      const l2 = vx * vx + vz * vz || 1;
      const t = clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1);
      const qx = ax + vx * t, qz = az + vz * t;
      return (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
    }

    // Nearest global road at a world point, or null when further than 70 m.
    function roadAt(x, z) {
      const cx = cellOf(x), cz = cellOf(z);
      let best = null, bestScore = Infinity;
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          const site = siteInCell(cx + i, cz + j);
          if (!site || site.home) continue;
          const links = cellLinks(site);
          if (!links.length) continue;
          for (let li = 0; li < links.length; li++) {
            const L = links[li];
            const ax = L.pts[0][0], az = L.pts[0][1];
            // the point's image in this link's unwrapped frame (links are stored
            // around their own cell, possibly a world-width away from x, z)
            const px = ax + wrapDelta(ax, x), pz = az + wrapDelta(az, z);
            if (px < L.minX || px > L.maxX || pz < L.minZ || pz > L.maxZ) continue;
            let d2 = Infinity;
            const pts = L.pts;
            for (let k = 0; k < pts.length - 1; k++) {
              const d = segDist2(px, pz, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
              if (d < d2) d2 = d;
            }
            const d = Math.sqrt(d2);
            const score = d - L.width / 2;
            if (score < bestScore) {
              bestScore = score;
              best = { id: L.id, name: L.name, dist: d, width: L.width, surface: L.surface, kind: 'global', link: L, branch: !!L.branch };
            }
          }
        }
      }
      return best && best.dist < 70 ? best : null;
    }

    // ---- clipping a link polyline into a chunk (for the renderer) ----------
    function clipSeg(ax, az, bx, bz, x0, z0, x1, z1) {
      let t0 = 0, t1 = 1;
      const dxs = bx - ax, dzs = bz - az;
      const p = [-dxs, dxs, -dzs, dzs];
      const q = [ax - x0, x1 - ax, az - z0, z1 - az];
      for (let i = 0; i < 4; i++) {
        if (Math.abs(p[i]) < 1e-9) { if (q[i] < 0) return null; continue; }
        const r = q[i] / p[i];
        if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
        else { if (r < t0) return null; if (r < t1) t1 = r; }
      }
      if (t1 - t0 < 1e-5) return null;
      return [t0, t1];
    }

    // Bridges whose deck footprint (padded 12 m) touches this chunk. Positions
    // are wrapped world coordinates; renderer converts to chunk-local.
    function bridgesForChunk(cx, cz) {
      cx = wrapChunk(cx); cz = wrapChunk(cz);
      const x0 = cx * CHUNK, z0 = cz * CHUNK, x1 = x0 + CHUNK, z1 = z0 + CHUNK;
      const midX = x0 + CHUNK / 2, midZ = z0 + CHUNK / 2;
      const out = [];
      const seen = new Set();
      const ccx = cellOf(midX), ccz = cellOf(midZ);
      const reach = Math.ceil((CHUNK / 2 + 1300) / CELL) + 1;
      for (let j = -reach; j <= reach; j++) {
        for (let i = -reach; i <= reach; i++) {
          const site = siteInCell(ccx + i, ccz + j);
          if (!site || site.home) continue;
          for (const L of cellLinks(site)) {
            if (!L.bridges || !L.bridges.length) continue;
            for (const b of L.bridges) {
              if (seen.has(b.id)) continue;
              seen.add(b.id);
              const wx = wrap(midX + wrapDelta(midX, b.cx)), wz = wrap(midZ + wrapDelta(midZ, b.cz));
              const half = b.span / 2 + 12;
              if (wx + half < x0 || wx - half > x1 || wz + half < z0 || wz - half > z1) continue;
              out.push({
                id: b.id + '-deck', bridge: b.id, x: wx, z: wz, y: b.y, length: b.span, width: b.width,
                rot: b.rot, yaw: b.yaw, tx: b.tx, tz: b.tz, name: L.name
              });
            }
          }
        }
      }
      return out;
    }

    function roadsForChunk(cx, cz) {
      const x0 = cx * CHUNK, z0 = cz * CHUNK, x1 = x0 + CHUNK, z1 = z0 + CHUNK;
      const mx = x0 + CHUNK / 2, mz = z0 + CHUNK / 2;
      const ccx = cellOf(mx), ccz = cellOf(mz);
      const out = [];
      const seen = new Set();
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          const site = siteInCell(ccx + i, ccz + j);
          if (!site || site.home) continue;
          const links = cellLinks(site);
          for (let li = 0; li < links.length; li++) {
            const L = links[li];
            if (seen.has(L.id)) continue;
            seen.add(L.id);
            const ax = L.pts[0][0], az = L.pts[0][1];
            // image of the polyline nearest to this chunk
            const ox = mx + wrapDelta(mx, ax), oz = mz + wrapDelta(mz, az);
            const sArr = [0];
            for (let k = 1; k < L.pts.length; k++) {
              sArr.push(sArr[k - 1] + Math.hypot(L.pts[k][0] - L.pts[k - 1][0], L.pts[k][1] - L.pts[k - 1][1]));
            }
            const pts = L.pts.map((p) => [ox + (p[0] - ax), oz + (p[1] - az)]);
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            for (const p of pts) { if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1]; }
            if (maxX < x0 - 6 || minX > x1 + 6 || maxZ < z0 - 6 || minZ > z1 + 6) continue;
            // Clip segment by segment to the exact chunk rect (no overlap with the
            // neighbour), merging contiguous pieces into polylines. Each point
            // carries its arc length s along the link so the paving texture lines
            // up across chunk borders, and each line remembers the neighbouring
            // unclipped vertices as lead/trail for matching end cross-sections.
            const lines = [];
            let cur = null;
            for (let k = 0; k < pts.length - 1; k++) {
              const a = pts[k], b = pts[k + 1];
              const cl = clipSeg(a[0], a[1], b[0], b[1], x0, z0, x1, z1);
              if (!cl) { cur = null; continue; }
              const mk = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, sArr[k] + (sArr[k + 1] - sArr[k]) * t];
              const pa = mk(cl[0]), pb = mk(cl[1]);
              const contiguous = cur && cl[0] < 1e-4 && Math.abs(cur.points[cur.points.length - 1][0] - pa[0]) < 1e-3 && Math.abs(cur.points[cur.points.length - 1][1] - pa[1]) < 1e-3;
              if (contiguous) {
                cur.points.push(pb);
              } else {
                const lead = cl[0] > 1e-4 ? [a[0], a[1]] : (k > 0 ? [pts[k - 1][0], pts[k - 1][1]] : null);
                cur = { points: [pa, pb], lead, trail: null };
                lines.push(cur);
              }
              if (cl[1] < 1 - 1e-4) {
                cur.trail = [b[0], b[1]];
                cur = null;
              }
            }
            for (const line of lines) {
              if (line.points.length < 2) continue;
              if (!line.trail) {
                const lastP = line.points[line.points.length - 1];
                for (let k = 0; k < pts.length - 1; k++) {
                  if (Math.abs(pts[k][0] - lastP[0]) < 1e-3 && Math.abs(pts[k][1] - lastP[1]) < 1e-3 && k + 1 < pts.length) {
                    line.trail = [pts[k + 1][0], pts[k + 1][1]];
                    break;
                  }
                }
              }
              out.push({ id: L.id, name: L.name, width: L.width, surface: L.surface, branch: !!L.branch, junction: L.junction || null, points: line.points, lead: line.lead, trail: line.trail });
            }
          }
        }
      }
      return out;
    }

    // ---- site queries --------------------------------------------------------
    function sitesNear(x, z, range) {
      const out = [];
      const r = Math.max(1, Math.min(3, Math.ceil((range + MAX_RADIUS + 16) / CELL) + 1));
      const cx = cellOf(x), cz = cellOf(z);
      for (let j = -r; j <= r; j++) {
        for (let i = -r; i <= r; i++) {
          const site = siteInCell(cx + i, cz + j);
          if (!site) continue;
          const d = distance(x, z, site.x, site.z);
          if (d <= range + site.radius) out.push({ site, dist: d });
        }
      }
      out.sort((a, b) => a.dist - b.dist);
      return out;
    }
    function siteAt(x, z, extra) {
      const pad = extra === undefined ? 4 : extra;
      const near = sitesNear(x, z, 0);
      for (const n of near) if (n.dist <= n.site.radius + pad) return n.site;
      return null;
    }
    function nearestSite(x, z, extra) {
      const pad = extra === undefined ? 8 : extra;
      const cx = cellOf(x), cz = cellOf(z);
      let best = null, bestD = Infinity;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const site = siteInCell(cx + i, cz + j);
          if (!site) continue;
          const d = distance(x, z, site.x, site.z);
          if (d < bestD) { bestD = d; best = site; }
        }
      }
      return best && bestD <= best.radius + pad ? { site: best, dist: bestD } : null;
    }
    // nearest inhabited settlement (for no-spawn zones and regional laws)
    function safeSiteAt(x, z, extra) {
      const pad = extra === undefined ? 6 : extra;
      const cx = cellOf(x), cz = cellOf(z);
      let best = null, bestD = Infinity;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const site = siteInCell(cx + i, cz + j);
          if (!site || !site.safe) continue;
          const d = distance(x, z, site.x, site.z);
          if (d < bestD) { bestD = d; best = site; }
        }
      }
      return best && bestD <= best.radius + pad ? { site: best, dist: bestD } : null;
    }

    /*
     * Nearest dry land to a world point (used when a save made with an older
     * world generation lands in what is now open sea). Spiral search on a
     * coarse 96 m grid with a short refinement around the first hit, so it is
     * deterministic and cheap. Returns { x, z, dist } or null.
     */
    function nearestLand(x, z, extraMargin) {
      x = wrap(x); z = wrap(z);
      const need = 0.075 + (extraMargin || 0);
      if (landnessU(u01(x), u01(z)).value > need) return { x, z, dist: 0 };
      const STEP_M = 128, MAX_RINGS = 120;   // up to ~15 km across open water
      for (let r = 1; r <= MAX_RINGS; r++) {
        for (let k = 0; k < 8 * r; k++) {
          // walk the square ring of radius r cells
          let ix, iz;
          const side = Math.floor(k / (2 * r)), t = k % (2 * r);
          if (side === 0) { ix = -r + t; iz = -r; }
          else if (side === 1) { ix = r; iz = -r + t; }
          else if (side === 2) { ix = r - t; iz = r; }
          else { ix = -r; iz = r - t; }
          const px = wrap(x + ix * STEP_M), pz = wrap(z + iz * STEP_M);
          if (landnessU(u01(px), u01(pz)).value > need) {
            // refine toward the original point in a small local grid
            let bx = px, bz = pz, bd = distance(x, z, px, pz);
            for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
              const qx = wrap(px + a * 24), qz = wrap(pz + b * 24);
              if (landnessU(u01(qx), u01(qz)).value > need) {
                const d = distance(x, z, qx, qz);
                if (d < bd) { bd = d; bx = qx; bz = qz; }
              }
            }
            return { x: bx, z: bz, dist: bd };
          }
        }
      }
      return null;
    }

    function difficultyAt(x, z) {
      const cont = continentAt(x, z);
      return cont.demon ? demonMods : NEUTRAL_MODIFIERS;
    }

    // climate at a world point, with elevation lapse applied
    function climateAt(x, z) {
      const u = u01(x), v = u01(z);
      const cl = climateU(u, v);
      const L = landnessU(u, v);
      const h = farHeightU(u, v, L);
      return { temp: cl.temp - Math.max(0, h - 10) * 0.0052, moist: cl.moist, height: h, landness: L.value };
    }

    const api = {
      seed: opts.seed, SIZE, HALF, CHUNK, CHUNKS_PER_SIDE, NCELLS, CELL, WALK_SPEED, WALK_HOURS, WATER_LEVEL,
      HOME_KEEP, HOME_CLEAR, HOME_BLEND, MAX_RADIUS, lake: LAKE,
      wrap, wrapDelta, dx, dz, distance, wrapChunk, chunkDelta, wrapCell, cellOf, u01,
      pnoise, pfbm, hash, rng,
      RIVER_CORE, RIVER_BANK, RIVER_DEPTH, CURRENT_MAX, riverAt, currentAt,
      continents, demonIndex, demonModifiers: demonMods, ARCHETYPES, RESIDENTIAL,
      landness, continentAt, continentDestinations, farHeight, farBiomeAt, farBiomeU, climateU, climateAt, farHeightU,
      islandField, shapeMargin: (cont, u, v) => shapeMargin(cont, contMetrics(cont, u, v)),
      PALETTE, KINDS, SITE_LABELS,
      SITE_MARGIN, corridorAt, centralityAt, rawExists,
      siteInCell, siteAt, nearestSite, safeSiteAt, sitesNear, siteLinks, siteBranches, cellLinks,
      bridgesForChunk, roadsForChunk, roadAt,
      nearestLand, difficultyAt, homeSite: HOME_SITE
    };
    return api;
  }

  return { create, SIZE, HALF, CHUNK, CHUNKS_PER_SIDE, NCELLS, CELL, WALK_SPEED, WALK_HOURS, WATER_LEVEL,
    HOME_KEEP, HOME_CLEAR, HOME_BLEND, PALETTE, KINDS, RESIDENTIAL, ARCHETYPES, DEMON_MODIFIERS, NEUTRAL_MODIFIERS };
});
