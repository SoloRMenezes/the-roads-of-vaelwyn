## Compact item hotbar

The hotbar shows occupied slots only. Slot 1 is reserved for fists, followed
by weapons, other items and food. Number keys follow the displayed order.
Fists cannot be dropped. Existing saves are migrated on load, retaining up
to nine inventory entries alongside fists. The tenth slot uses key 0.
Ordering happens when the bar changes, outside the frame loop.

The focused browser check passed on the preview and local build. The broad
playtest and English/Portuguese key checks passed. The local build copy was
updated without publishing.

## Camera ground clearance

The third-person camera now follows the exact ground-adjusted segment used
for collision checks. Its desired position stays at least 1.15 m above
terrain. This prevents the camera dropping near the ground when looking up.
The click regression probe checks actual attacks in both views at three
pitch angles.

## Spell bind HUD

The right side of the HUD shows the five spell bindings for the current page
below the minimap. Tab cycles four pages. Labels follow key remaps and language
changes, and the panel updates after editing quick binds in H. The item bar
remains at the bottom. The panel only rebuilds when its contents change.

The focused browser check passed on the preview and local dist, covering page
cycling, assignment, remapping and narrow layouts. The broad playtest passed.

## HUD and water rendering

The HUD keeps the item hotbar and status effects. Spell names are available
through G and H and the side panel shows the current bind page. The test catalogue defaults
to all spells on every host; use `?progression=1` to test lesson purchases.
Saved learning progress remains unchanged.

Water uses a subtle blue emissive texture to remain visible under red Demon
Realm lighting. Distant shoreline meshes now clip to the coarse terrain grid.
Ocean geometry, river seams, magic and grimoire checks passed. The browser
check verified the book and item-only HUD. An ocean screenshot was inspected.

## Menu, street and door polish

Removed pause and options hint copy, the options Done button and the grimoire
footer. Page arrows retain mouse navigation. Escape and Back now return from
an options page to the options menu. Empty hotbar slots show a hand and
selecting one unequips the held weapon.

Street lamps face their lanes and extend along residential approaches.
Windows are part of the exterior shell. Doors start closed, open on
interaction or for visiting residents, and retain player-opened state in saves.
Older saves start with doors closed.

The focused menus/streets browser check passed on the preview and local dist.
Grimoire and keybinding browser checks, indoor routing and the broad playtest
also passed. The full unit run still has three pre-existing
failures in anim, dressing and settlements; each also fails on the previous
commit. The local dist runtime was updated without publishing.

## Test spell catalogue

Local previews and URLs with `?test=1` expose all 55 existing spells in the
grimoire, quick binds and weaving. The index identifies the test catalogue.
The market skips spell lessons already available in testing. Test access
does not mark lessons as purchased in the save. Normal hosted play retains
its learned-spell progression.

Magic, Frieren catalogue and grimoire tests passed. The desktop and mobile
browser check also verified a formerly locked spell appears in search and
opens in the book. No extra per-frame work is required.

## Grimoire book layout

The grimoire fills the screen with a portrait-proportioned cover and a
two-leaf spread. The numbered leaves begin with Search, Index and the first
element chapter. Q/E turn leaves, chapter entries jump to their page and search
results open the corresponding spell. Narrow screens show one leaf at a time.

Each existing spell has an engraved diagram, an origin and a field note in
English and Portuguese. Blank leaves precede the back cover. The book uses
inline SVG and CSS without additional image downloads. Page motion respects
reduced-motion settings.

Verified with `node tests/grimoire.test.cjs`,
`node tests/frieren-spells.test.cjs` and
`BASE=http://127.0.0.1:8933/ node tools/grimoire-check.cjs`. The browser
check covers desktop and narrow layouts, search, binding and panel navigation.

## Spell motion and VFX

Spell preparation, release and recovery now use the configured duration fractions.
Ordinary casts release at the end of the throw, while charged casts release
after their release gesture. Sustained effects and flight still start immediately.
Projectiles and beams steer the third-person casting arm toward the aim axis.
All 40 learned spells have timed gesture families. Several spells share a family.
Hand charge uses pooled inward-moving sprites and release flashes follow the
hand or two-hand midpoint. Solid hand spheres and their per-frame material
updates were removed.

The browser cast-motion check passed in first and third person, including
release position and third-person arm direction. The browser Frieren check
passed all 40 spells and door sealing. VFX, magic and catalogue tests passed.
The full Node suite still has the three previously documented failures in
anim, dressing and settlements. First-person hand visibility remains dependent
on the existing body rig and camera placement.

## Furnished homes and learnable workings

Large houses can include a separate dining room, with a table and seats.
Living areas have rugs and seating, and kitchens can have collidable worktops.
Small homes retain their open-plan layout.

Market stalls now sell 40 additional anime-inspired spell lessons. Purchased
spells enter the grimoire and quick-bind list and persist with the save.
Combat workings use the existing spell forms. Utility workings include healing,
sensing, concealment, pacification, pulling, plant movement, door seals and
conjured ice. Utility effects cannot be combined with a different spell.

Verified with the house-plan, house traversal, decor, magic and catalogue tests,
the grimoire browser check, the house interior browser check and
`node tools/frieren-check.cjs` against port 8933. The latter casts every lesson
and checks sealing and unsealing a real door. Full Node suite has three
pre-existing failures in anim, dressing and settlements, reproduced at the
previous commit. Some anime concepts remain approximations using existing
combat forms. Unique animations for each new spell and disease or poison
systems remain future work. Learned spells now use shared gesture families.

## Village life, forests and world time

Hollowmere now uses inhabited town markers, a market square with four stalls,
larger wells, and the same furnished house plans as other settlements where
space permits. Street lanterns and wells use shared procedural meshes.
Nearby lanterns illuminate the ground after dusk. The minimap bridge follows
the world rotation.

Forest trees use per-position biome sampling and jittered placement across
chunk boundaries. Tree meshes cast shadows. Collision uses wood-only branch
boxes generated from the bundled GLBs with `tools/build-tree-colliders.py`.
The controller indexes colliders spatially.

The world clock runs 20 minutes of daylight and 20 minutes of night. Press T locally, or use `?test=1` on a hosted build, for the Time tab with pause, speed,
hour and dawn/noon/dusk/midnight controls. The sun, moon, lighting, fog and
grass follow the clock.

Run `node tests/world-time-forest.test.cjs` and
`node tools/village-forest-time-check.cjs 8933` against the worktree preview.
The browser check covers the village, clock controls, celestial bodies and
a dense forest. The full Node run also has three pre-existing failures in
anim, dressing and settlements tests, reproduced on the previous commit.

## First-person hand placement

The visible arms turn 30 degrees outward in first person after the body pose
is sampled. Third-person poses remain unchanged. The adjustment uses cached
rig data and existing quaternion scratch objects.

Run `BASE=http://127.0.0.1:8933/ node tools/fps-hand-check.cjs` to check
the projected hand position and perspective switching in the worktree preview.

## Town walls and castles

Town walls now stand 4.2 m high, with lower gate lookouts. City walls remain
18 m high and use round masonry towers at gates and along the perimeter.
The central castle has a rectangular bailey, four corner towers and a stone
keep with a flat crenellated roof. Residential plots leave the bailey clear.

Tower geometry joins the existing per-chunk masonry batches. Tower collision
uses matching cylinders. Run `node tests/castle.test.cjs` and
`node tests/fortifications.test.cjs` for the layout and collision checks.
The castle was also inspected in the browser.

## Reference-inspired house plans

Larger houses now use five deterministic variations on the supplied plan.
A front entrance and cross corridor connect bedrooms, bathroom, kitchen and
living room. The flex space can remain open, become a bedroom or study, or
serve the stairs. Open door leaves and timber frames match the collision
layout. Small cottages remain open-plan. Shared layout data and existing
merged house materials avoid extra dependencies and per-frame planning.

Run `node tests/house-plan.test.cjs`, `node tests/houses.test.cjs` and
`node tests/settlement-designs.test.cjs`. The interior browser check verifies
loading and unloading with `tools/interior-check.cjs`.

## Mounted travel and fortified interiors

Horse clip clocks now advance, and mounted casts retain the seated pose.
Town walls have one ring. Cities have an outer ring and a taller, thicker
castle ring. Wall-top guards turn back travellers crossing defended crests.
Interior ceilings, stairs, partition spacing, plaster and furniture grounding
were adjusted together with the shared physics layout.

Checks include the house walking simulations, fortification geometry and
crest tests, and the browser mount and interior checks.

# Handover — The Roads of Vaelwyn

Status of the project for whoever picks it up next. The player-facing guide is
[README.md](README.md); this file is the engineering handover: how the code is
put together, what is finished, what is not, and the traps that already cost
time once.

## Fitted wardrobe pieces

The 29 previously pending wardrobe entries now use original geometry in
`src/wearables.js`. Sections attach to the traveller's bind-space bones and
follow the existing animation. Meshes and materials are shared per graphics
device. The wardrobe's Tailor’s sets section unlocks sets for 20 earned crowns
after entering the world. Purchases persist immediately.

These designs cover the in-game wardrobe entries. The separate third-party
asset catalog still contains unlicensed or unfitted candidates. Run
`node tests/wearable-visuals.test.cjs` and
`node tools/flight-clothing-check.cjs` against port 8931. The browser check
covers 40 selections per rig and the purchase/save flow. Set `WEARSHOT` or
`WEARSETS=1` for visual probes.

## Flight poses and wardrobe audit

Flight adds smoothed velocity-based pitch and banking, shoulder spread and
trailing legs after the sampled animation. It leaves movement physics intact.
The wardrobe marks entries without fitted meshes as pending. The traveller
GLBs contain Peasant and Ranger clothing, Ranger bracers, pauldrons, hood and
belt. Other named pieces and the separate candidate asset catalog still need
fitting and, where applicable, licence verification before integration.

Run `node tests/flight-pose.test.cjs`,
`node tests/wearable-visuals.test.cjs` and
`node tools/flight-clothing-check.cjs` against a running preview (default
8931). The browser check exercises both traveller rigs and flight response.
Set `SHOT` to capture a third-person flight screenshot.

## House foundations

Settlement shelf cores retain their foundation height after road grading and
the home-valley transition. This prevents terrain from covering floors and
furniture. Run `node tests/house-ground.test.cjs` for footprint samples and
`node tools/house-ground-check.cjs` against a running preview (default 8924)
for the Caldalbrook interior regression check.

## Livestock yards

Procedural hamlets, villages, towns and cities reserve fenced barn yards before
placing houses. Each yard streams with its own chunk and contains two cows,
three sheep, two pigs, two goats and two roosters. Farm animals stay within
the yard. Hollowmere has no generated livestock yard. Run
`node tests/livestock.test.cjs` and `node tools/livestock-check.cjs` against
a running preview (default port 8923) to verify the change.

## Settlement redesign

Inhabited villages target 100–150 homes, towns 300–500 and cities
1,000–1,500. Roadside stops contain 4–7 homes and an inn. City districts
run from upper-class homes around the castle through a mixed middle district
to village-style outer homes. Streets and plots share a deterministic bend
function, with fixed gate approaches. Houses use shared room and collision
layouts, five floor plans and tier-specific exterior styles.

Run `node tests/settlement-designs.test.cjs`, the full Node test suite, and
`NODE_PATH="$PWD/node_modules" node tools/settlement-check.cjs 8812` against
`node tools/serve.cjs 8812`. The browser check visits a village, town and city.
House interiors and lights are built when the player enters the rotated
footprint and released on exit. Interior-only models load on first entry and
remain shared for the session. Models also used by outdoor ruins load at boot.
Storeys use taller walls for jump clearance. Upper floors and top ceilings
stop upward movement. Run `node tests/interior-loading.test.cjs` and
`NODE_PATH="$PWD/node_modules" node tools/interior-check.cjs 8811` to check
the footprint, jump clearance and browser loading. The broad playtest avoids
returning engine objects across Playwright's pipe.

## Sparse wild populations

Roaming wildlife, warbands and travellers share deterministic spawn slots.
Slots are at least 6.5 km apart across the wrapping world. Each holds one
group or a solitary spawn. Rare ruin guardians also respect this spacing,
with the fixed Fallen Ring guardian reserved near Hollowmere. Settlement
residents remain tied to their homes. Moving groups can travel beyond their
initial spawn area.

Run `node tests/wild-spawns.test.cjs` for spacing and grouping checks.
`NODE_PATH="$PWD/node_modules" node tools/wild-spawns-check.cjs` checks
normal streaming. The encounter and broad playtest tools use the explicit
`?test=1&encounterFixture=1` dense fixture to exercise combat and routes.

## Test travel

Open the game with `?test=1`, press T and select Travel. Load destinations
lists dry points on each continent for the current seed. Infinite fast flight
uses Space to rise, Ctrl/C to descend and Shift to sprint. It has no mana or
time cost and resets when leaving the game. Run `node tests/test-travel.test.cjs`
and `NODE_PATH="$PWD/node_modules" node tools/test-travel-check.cjs` with
`BASE=http://127.0.0.1:8811/` for the browser check.

## 1. What this is

A browser-based 3D open-world fantasy RPG on **PlayCanvas 2.24.4** (`node_modules/playcanvas`).
The game is this repository, served as static files: `index.html` + `src/*.js`.
There is no build step. Open the folder over a local HTTP server and it runs.

- Engine: PlayCanvas (do not switch engines, do not create a second project).
- Hosted PlayCanvas scene `2705480` is untouched and empty; connecting the
  repo to that scene is still **not done** (see §6).
- Original asset archives (`*.zip`, `*.rar`, `SourceCode.zip`, …) are
  read-only inputs and git-ignored. Never edit or commit them. The `extract-*.py`
  scripts read them and write generated files into git-ignored `assets/`.

## 2. Run and test

```sh
# Play
./Play\ Vaelwyn.command            # macOS launcher (dev server + open browser)
python3 dev-server.py --open       # → http://127.0.0.1:8765/ (live reload, loopback only)

# Static server for the test tools (keep-alive + Range; use this, not python's http.server)
node tools/serve.cjs 8811

# Rules (node, no browser) — all pass
for t in tests/*.test.cjs; do node "$t"; done

# Browser tools (Playwright driving the system Google Chrome, headless)
NODE_PATH="$PWD/node_modules" node tools/playtest.cjs 8811   # PASS
NODE_PATH="$PWD/node_modules" node tools/ui.cjs 8811         # ok (desktop + 390×844 phone)
NODE_PATH="$PWD/node_modules" node tools/street.cjs 8811     # ok
NODE_PATH="$PWD/node_modules" node tools/wardrobe.cjs 8811   # RESULT fails=0, ERRORS none
```

The tools share `tools/browser.cjs`: `/Applications/Google Chrome.app` with
`--enable-webgl --ignore-gpu-blocklist --use-angle=metal --enable-gpu
--no-proxy-server` (ANGLE Metal, real GPU; `VAELWYN_SOFTWARE_GL=1` falls back
to `--enable-unsafe-swiftshader`). `--no-proxy-server` matters: without it some
machines stall every loopback request for seconds on a PAC/WPAD lookup.
`wardrobe.cjs` also adds `--autoplay-policy=no-user-gesture-required`.
`tools/serve.cjs` speaks HTTP/1.1 keep-alive with a large backlog; python's
`http.server` dropped Chrome's parallel requests under load. Even so, the host
can intermittently throttle bulk loopback transfers in Chrome; browser tools
use generous boot timeouts and `src/game.js` loads world GLBs 4 at a time.

If `assets/` is missing:

```sh
python3 extract-assets.py && python3 extract-props.py    # world models
python3 extract-more.py all                              # chars/, weapons/, anim/, audio/
python3 extract-new.py                                   # approved new-pack props + staves/wands
```

Online the game is published on GitHub Pages:
<https://solormenezes.github.io/the-roads-of-vaelwyn/> (public repo,
`gh-pages` branch). `node tools/publish.cjs` builds `dist/` from the local
runtime files + built `assets/`, verifies every expected model/weapon/anim/audio
file is in it, and force-pushes `dist/` as the only commit of `gh-pages`;
`--dry` only builds `dist/`. The PlayCanvas engine is vendored at
`vendor/playcanvas.js` (unmodified 2.24.4) so `index.html` loads it without
`node_modules`.

Browser check for the open world (torus seam, settlements, waypoints, Demon
Realm, far streaming):

```sh
NODE_PATH="$PWD/node_modules" node tools/world-check.cjs 8811  # RESULT fails=0
NODE_PATH="$PWD/node_modules" node tools/fort-check.cjs 8811   # RESULT fails=0 (walls, gates, jump/flight, real walks)
NODE_PATH="$PWD/node_modules" node tools/fps-check.cjs 8811    # RESULT fails=0 (text-only first-person audit; GENDER=female for the other rig)
NODE_PATH="$PWD/node_modules" node tools/locomotion.cjs 8811   # walk/sprint clip probe (World chat #2)
NODE_PATH="$PWD/node_modules" node tools/map-check.cjs 8811    # RESULT fails=0 (text-only minimap rotation + continent map, markers, zoom/pan)
NODE_PATH="$PWD/node_modules" node tools/flight-alt.cjs 8811   # RESULT fails=0 (climb past 36 m, recast aloft, far ring grows with height)
```

### Open world status (update 1)

- **Torus world**: `src/geography.js` (engine-free) defines a 225,280 m square
  torus (3520 × 64 m chunks, 12.03 h to circle at 5.2 m/s, `HALF = 112640`),
  five seeded continents (Vaelwyn at the centre + four outer; seed 14281 makes
  **Nyxdrakor**, index 2, the Demon Realm) plus islands, biomes via periodic
  climate, a 220 × 220 settlement lattice (1024 m cells) and graded global roads.
  `src/settlements.js` builds each settlement layout (houses, green, well, lamps,
  market stalls and goods, waypoint standing stones).
- **Home valley preserved** inside radius `HOME_KEEP = 2800` m, blended to the
  continental terrain up to `HOME_CLEAR = 3100` m. `tests/world.test.cjs` still
  guards the original valley.
- **Streaming**: `active` near chunks (25 for radius 2) + `farActive` low-detail
  outer ring (56 for default `farRadius = 4`), all wrapped via `wrapChunk`.
  Renderer draws the far ring as coarse 9 × 9 terrain + sea sheets, global road
  ribbons, waypoint standing stones and a Demon Realm atmosphere switch.
- **Physics**: `Controller` wraps position and colliders across the seam when
  the world exposes `wrap` / `wrapDelta` (plain mock worlds in
  `tests/physics.test.cjs` keep the old hard edge).
- **Runtime**: every relative offset (enemy AI, spell hits, minimap, HUD hints,
  walked distance) uses the wrapped helpers in `src/game.js`. Inhabited
  settlements are safe ground; abandoned sites and ruins still spawn shades.
  Demon Realm shades use `world.difficultyAt` (hp ×2.2, damage ×1.8, speed 1.35,
  detection ×1.8, density ×2.4, aggression ×1.6). Waypoint standing stones
  kindle by proximity, award +3 points, are saved as `waypoints` and drawn with
  a ring on the minimap.
- **Natural movement audio** (on top of `dcec2eb`): `jump.wav` in the 400 pack
  is a pure-tone synth blip (reads as a water drop) and `digital_footstep_*`
  is all clicks. `MIXES` in `extract-more.py` now builds layered clips with
  ffmpeg: jump = fabric whoosh + cloth thump + rustle; grass = soft carpet
  thump + low-passed grass rustle; stone = concrete foley + quiet low knock;
  gravel = foley gravel + soft thump; mud = new `step_mud_*` (wet dirt +
  short squelch + thump); landings add a body thump to the land foley.
  `src/audio.js` `SURFACES` maps `mud → step_mud`, `rock → step_gravel`.
  `assets/audio/` is git-ignored — run `python3 extract-more.py audio`.
- **Street furniture at the top of the band**: `LAMP_SCALE = 2.78` → 3.475 m
  and `WELL_SCALE = 1.98` → 3.0 m (same literals in `src/world.js`), colliders
  in `src/physics.js` widened to lamp 0.32 m radius / 3.55 m top, well 1.45 m
  radius / 3.05 m top. `index.html` now writes every `src/*.js` tag with a
  per-visit `?v=` query so a soft reload on a cache-happy static server
  (e.g. python's `http.server` on 8813) can never mix stale and fresh modules.
- **Seamless roads** (on top of `0a7b304`): `makeRibbon` in `src/renderer.js`
  is now a true strip generator: one shared cross-section per sample
  (miter-joined, no per-piece wedge gaps), subdivided every ≤2 m so ribbons
  hug terrain (continental Bézier links are ~37 m segments otherwise and sank
  under hills), and UV V comes from an optional third point value `s` (arc
  length along the source curve) so the cobble pattern continues across chunk
  borders instead of restarting. `opts.lead` / `opts.trail` give the end
  cross-sections the unclipped neighbour direction so two chunks cut at the
  same border emit an identical seam edge. Home EW/NS roads pass absolute
  `x`/`z` as `s` and 2 m ghost lead/trail points; lanes pass `sA`/`sB`
  (added in `src/world.js` `lanesForChunk`); `roadsForChunk` in
  `src/geography.js` now clips to the exact chunk rect (it used to expand by
  3 m, overlapping the neighbour and z-fighting), returns `[x, z, s]` points
  and `lead`/`trail`. `tests/roads.test.cjs` guards seam position/UV match,
  shared cross-sections, subdivision and exact global clipping.
- **Building proportions for the tallest traveller** (on top of `5843db9`):
  `buildHouse` scales walls `HOUSE_STOREY_SCALE = 1.15` vertically (exported
  with `HOUSE_STOREY_H = 3.588` and `HOUSE_DOOR_TOP = 2.4725`), keeping panel
  widths true to the footprint. The authored 2.15 m door opening becomes
  2.42 m in the world (`× 0.98` root scale) against a tallest traveller of
  `1.84 × 1.045 × 1.08 ≈ 2.08 m`, leaving about 0.35 m headroom; floors, roofs
  and chimney follow the new storey height. `tools/world-check.cjs` asserts
  the 0.25 m minimum clearance.
- **Dense biome-coloured instanced grass** (same change series): `tuftCount`
  is `Math.round(9000 + 66000 * foliage / 100)` (75,000 at the default 80%
  foliage, ~60k placed tufts across 25 chunks). `makeMaterials` builds a
  cached pair of tuft materials per biome (base + sunlit) from `biome.grass`,
  with 42% of tufts assigned to the sunlit set; `buildChunkTufts` emits up to
  two instanced entities per chunk. A chunk tagged `town` still grows grass
  outside the town radius by testing `world.biomeAt` per accepted tuft;
  ocean/desert/snowy chunks stay bare. The old per-candidate slope test was
  dropped because `surface()` already rejects steep ground.
- **Street furniture proportions** (on top of `e2bd632`): `lamp.glb` (1.25 m)
  and `well.glb` (1.514 m) were far shorter than the traveller. All placement
  scales now use `LAMP_SCALE = 2.6` → 3.25 m and `WELL_SCALE = 1.75` → 2.65 m
  (settlements in `src/settlements.js`, Hollowmere square and hamlets in
  `src/world.js`); half-buried ruin altar wells (`kind:'ruin'`, `sink`) stay
  small. Colliders in `src/physics.js` match (lamp top 3.3 m / radius 0.3,
  well top 2.7 m / radius 1.3). `tests/world.test.cjs` asserts the 3–3.5 m lamp
  and 2.5–3 m well height bands.
- **Full road persistence** (on top of `fd0bf61`): reload resumes at the same
  position, facing, camera mode (1st/3rd), health, mana, woven spell and active
  hotbar slot as well as progress, look, discovered sites and waypoints.
- **Wardrobe redesign** (in progress, on top of `ba8145d`): with a saved
  traveller, Singleplayer enters the world directly and Wardrobe is reachable
  from the title; **Save & Done** saves and returns. No editable seed (fixed
  world seed 14281). Accordion sections **Body / Clothes / Accessories / Race /
  Stats**; clothes and accessories equip per piece (Peasant and Ranger unlocked
  at creation, the rest shown locked), a piece clash takes the clashing slot
  off, outfit GLB chosen by majority set vote; stat sheet shows 8 labelled bars
  with exact values, race, calling and available points. Race reroll stays
  available on saved travellers for testing: Save & Done commits it, Back
  discards it. `tools/wardrobe.cjs` and `tests/progression.test.cjs` guard this.
- **New assets**: `extract-new.py` re-anchors 16 approved props to bottom-centre
  and scales them to metres. See `docs/new-assets-audit.md` and the credits in
  `README.md`. `assets/waypoint.glb` (standing stones) is now the waypoint model.

**Still not built** (later milestones): fast travel between waypoints, full world
map, accounts/multiplayer, guilds, city laws, professions.

## 3. Where things are

| Path | What it is |
| --- | --- |
| `index.html` | The whole interface: markup, CSS, responsive rules, script order (playcanvas → world → textures → renderer → physics → magic → progression → i18n → audio → game). |
| `src/world.js` | Engine-free seeded world: river, roads, bridge, terrain height, biomes, town/hamlets/ruins, objects, overrides, chunk streaming. |
| `src/magic.js` | Engine-free spells, recipes, generic fusion, element × surface reactions, damage/cost maths. |
| `src/physics.js` | Engine-free kinematic capsule controller (collision, step-up, sliding, wading, jumping, `collidersFor(world)`). |
| `src/progression.js` | Engine-free races, callings, 35-node path graph, allocation, derived modifiers, grown class, `takeCalling`. |
| `src/i18n.js` | EN + PT dictionaries, `VaelwynI18n.{t,L,apply,setLang,getLang,listLangs,weaponName}`, DOM translation via `data-i18n` / `data-i18n-title`. |
| `src/audio.js` | Engine-free pooled HTMLAudio player with ambience scheduler, volumes, surfaces, play log (`count(key)`, `recent()`). |
| `src/textures.js` | Procedural canvas textures (grass, water, bark, tuft, cobble, coursed-ashlar fortification masonry). |
| `src/wallmesh.js` | Engine-free geometry builder for intact fortifications (`VaelwynWallMesh.build(objects, x0, z0)` → one merged mesh per wall class in chunk-local space). |
| `src/settlements.js` | Engine-free settlement builder for every site kind (houses, walls, gatehouses, landmarks, dressing) and `siteLanes`. |
| `src/geography.js` | Engine-free torus geography: continents, coasts, settlement lattice, names, `nearestLand`. |
| `src/renderer.js` | PlayCanvas chunk renderer: `VaelwynRender.create(pc, app, world, hooks)`. |
| `src/life.js` | Engine-free NPC / animal / enemy roster and settlement + wilderness population plans. |
| `src/vfx.js` | Engine-coupled pooled sprite-particle engine (`window.VaelwynVFX`, 39 CC0 Brackeys sprites, per-(texture, blend) batches, quality caps 150/340/760, distance fade). |
| `src/spellfx.js` | Per-spell visual library (`window.VaelwynSpellFX`): cast flash, projectile trails, cone/beam/field/pulse/tether/self/blink, reactions, scatter; base spells keyed by id, fused spells blend element profiles. |
| `src/game.js` | Runtime: boot, menu, wardrobe + 3D preview, options, achievements, input, cameras, casting, enemies, streaming driver, HUD, minimap, panels, world editor, persistence, `window.vaelwyn`. |
| `src/testbench.js` | Test Bench overlay is enabled with `?test=1` on local or hosted builds (toggle with `T` in game). Spells tab auditions every base spell; Summon tab lists runtime props, houses, enemies, NPCs and animals with a 50-summon cap and clear control. Assets preview remains local-only and reads git-ignored `test-assets/lab/manifest.json`. Exposes `window.vaelwynTestBench`. |
| `tools/asset-lab.html` | Standalone orbit/turntable review bench for local candidate GLBs (`test-assets/lab/`); not copied into `dist/`. |
| `test-assets/` | Git-ignored local staging: `raw/` (extracted copies of the new downloads) and `lab/` (converted candidate GLBs + `manifest.json`). Original downloads stay untouched in `New Assets to Check Out/`. |
| `tests/*.test.cjs` | Node rule tests (incl. `vfx.test.cjs`: sprite keys on disk, script order, quality option, FX hooks in casting). |
| `tools/*.cjs` | Playwright checks and screenshot tools. |
| `extract-assets.py`, `extract-props.py`, `extract-more.py`, `extract-npc.py`, `extract-vfx.py` | Asset extraction (idempotent; outputs in git-ignored `assets/`). |
| `dev-server.py`, `Play Vaelwyn.command` | Local server + launcher. |
| Root `world.js`, `renderer.js`, `vaelwyn-region.js`, `editor-adapter.js`, `world-config.json`, `preview.html`, `test-world.cjs`, `test-preview.cjs` | **Legacy v0 prototype** (old single-mesh region + PlayCanvas script adapter). Not loaded by the game; kept for reference only. `src/` supersedes all of it. |

Git: `origin` = `https://github.com/SoloRMenezes/the-roads-of-vaelwyn.git`, branch `main`.
History highlights: `e804755` (streaming world, races, callings, HUD) → `e6fc611`
(main menu, wardrobe, mid-game callings, options, EN/PT, sound, laptop
optimisations) → the commit on top of `e6fc611` that adds the north-road river
detour (`roadNS`), its regression test, README refresh and this file.

## 4. How it works

**Boot → title.** `game.js` creates `S.app` (PlayCanvas), loads world GLB
templates into `templates{}`, builds the world (seed from save or 14281) and
enables the title buttons. `showScreen(name)` switches between `title`,
`wardrobe`, `options`, `achievements` and `__game`; it owns `S.app.autoRender`
(true only while in `__game`) and the wardrobe preview app lifecycle.

**Screens.**
- Title: Singleplayer, Multiplayer (disabled), Wardrobe, Achievements, Options,
  EN/PT footer toggle.
- Pause menu (`Esc` in game): **Back to Game / Options / Save and Quit to
  Title**; the world keeps running while input is disabled, `autoRender` stays
  on.
- Wardrobe (`openWardrobe`): fate roll (`rollRaceAnimated`, `randomRace`),
  accordion sections Body (gender, skin, hair, hair colour, height), Clothes,
  Accessories, Race (race card + reroll), Stats (8 bar sheet); live 3D preview
  (`prev`, second PlayCanvas app on `#previewCanvas`); name; **Save & Done** (or
  **Back**). Only Peasant and Ranger pieces are unlocked at creation.
- Options (`buildOptions` from `OPTION_ROWS`): Minecraft-style two-column menu
  with submenus (Skin Customisation, Video Settings, Language, Accessibility |
  Music & Sounds, Controls, Chat Settings disabled): quality presets
  (`QUALITY_PRESETS`), resolution, render distance (1/2/3 → 3×3/5×5/7×7 chunks,
  rebuilds the region), shadows, foliage, FOV, sensitivity, view, master/sfx/
  ambience, language. In game: `O`, or `Esc` → Options.
- Achievements: 12 entries from `ACHIEVEMENTS`.
- Paths (`P`): calling cards (6 + stay unbound) until a calling is taken, then
  branches/nodes; weaves panel (`R`); help (`H`); editor (`E`).

**Game loop.** `app.on('update')` → `tick(dt)` throttles HUD (10 Hz), labels
(5 Hz), minimap, achievements, drives physics, casting, enemies, effects,
streaming and the auto-low check (fps < 24 for 4 half-second samples after 3 s
of play → Low preset once).

**Streaming.** 25 chunks (radius 2). `world.update` swaps chunk object lists;
`renderer.sync` builds/destroys chunk entities; `syncStream()` refreshes
physics colliders and enemy list. Enemies live in `S.enemyChunks` keyed by chunk.

**Persistence (`localStorage`).**
- `vaelwyn.settings.v1` — `{ lang:'en', fov:68, sens:100, master:80, sfx:80, ambience:60, resolution:100, render:2, shadows:2, foliage:80, quality:1 }`. Presets: Low `{65, 2, 1, 40}`, Medium `{100, 2, 2, 80}`, High `{100, 3, 2, 100}` (resolution, render, shadows, foliage — note Low foliage is 40, a slider step value).
- `vaelwyn.save.v1` — `{ seed, overrides, progress, race, cls, name, discovered, waypoints, look, stats, earned, player, vitals, spell }`.
  `player` is `{ x, z, yaw, pitch, mode }`, `vitals` is `{ hp, mana }`, `spell` is
  `{ wovenFrom:[a,b], active }` (hotbar slot). `persist()` writes them live when a
  world exists, autosaves every 15 s in `tick`, and keeps the stored road state
  intact when saving from the title before a world exists. Saving from the pause
  menu / exit-to-title captures the live state. On boot `S.restore` holds them;
  `startGame` re-applies position (wrapped), facing, camera mode (and
  `settings.view`), clamped vitals, rebuilding the woven spell via
  `VaelwynMagic.combine` and selecting the active slot before `rebuildHotbar()`.
- `vaelwyn.achievements.v1` — `{ [id]: { at } }`.

**Debug/automation surface.** `window.vaelwyn` before entering: `state`,
`settings()`, `look()`, `audio`, `i18n`, `showScreen`, `openWardrobe`,
`buildOptions`, `buildAchievements`, `takeCalling`, `unlockAch`, `applySettings`,
`enterGame`, `rollRace(silent)`, `openOptionsInGame`; after `startGame` it also
has `world()`, `render()`, `overrides()`, `exportOverrides()`, `teleport(x,z)`,
`streamTo(x,z)`, `chunks()`, `region()`, `cast(id)`, `getEnemies()`,
`givePoints(n)`, `exitToTitle()`, `dressPlayer()`, … Flags: `window.vaelwynBooted`,
`window.vaelwynReady`, `window.vaelwynError`.

## 5. Invariants and traps (read before changing renderer/game)

1. **PlayCanvas has a module-level "current application".** `AppBase.tick`
   calls `setApplication(this)` every frame, and `new pc.Entity(name)` without
   an app joins whichever app ticked last. This caused world entities to land in
   the wardrobe preview app (blank game world, thousands of draw calls).
   **Rule: always pass the app explicitly** — `new pc.Entity(name, app)` in the
   renderer (`app` is in scope) and `new pc.Entity(name, S.app)` / `buildMeshEntity(name, geo, mat, opts, appOrTarget)` in `game.js`. `grep -n "new pc.Entity(" src/*.js` should only ever show a second argument.
2. **Wardrobe preview is a second app and is torn down on leaving the Wardrobe**
   (`teardownPreview()` in `showScreen`): destroys the app, resets `prev.app/hold/cam/chars/assets`, bumps `previewSeq`, sets `S.previewReady = false`.
   `ensurePreview()` recreates it. Preview canvas pointer handlers are bound once
   (`canvas.__prevBound`). Never expose `prev` globally.
3. **One stage entity per build.** `VaelwynRender.create` puts sun, fill light,
   sky dome and `regionRoot` under `VaelwynStage`; `api.root` is the stage and
   `api.regionRoot` is the region. `buildRegion()` destroys `S.render.root`
   (the stage) before regenerating — destroying only `regionRoot` would stack
   duplicate suns and inflate draw calls. `applyRenderQuality()` runs after each
   build.
4. **GLBs are bottom-anchored** (base at y = 0): `GROUND_OFFSET = {}` in
   `renderer.js`; objects sit at `world.height(x, z)` directly.
5. **Roads and the river.**
   - East–west road (`roadEW`): crosses the river exactly once, at `bridge`
     (`bridgeX` from the fixed point `x = river(roadEW(x))`, `BRIDGE_HALF = 12`).
     The bridge deck is a physics box collider (`refreshColliders`), drawn by
     `buildBridge`, and marked on the minimap. Terrain near the crossing is
     graded to `crossingY`.
   - North–south road (`roadNS`): **yields to the river.** Far from town the
     river's big swing crosses the road's line; `roadNS` is
     `min(base, river(z) - RIVER_CLEARANCE)` with a rounded blend of width
     `ROAD_BEND` (`RIVER_CLEARANCE = 27`, `ROAD_BEND = 14` at the top of
     `src/world.js`). Keep it ≥ 27 so the road stays out of the 20 m river
     valley carve and the 17 m water ribbon. Everything else (terrain grading,
     cobble ribbon in `renderer.js`, minimap in `game.js`, `surface()` = `stone`)
     derives from `roadNS`, so don't hard-code a straight north road anywhere.
     `tests/world.test.cjs` enforces ≥ 26.9 m clearance and dry road over
     ±2600 m on several seeds, and pins seed 336 z = −1132 (the old fording spot
     in *the Windworn Thicket*).
6. **Rules stay engine-free.** `world.js`, `magic.js`, `physics.js`,
   `progression.js`, `i18n.js`, `audio.js` must not reference `pc` or the DOM
   beyond `globalThis` exports; they are required directly by node tests.
7. **i18n**: every player-visible string needs an EN and a PT entry; UI built
   in JS uses `t('key')`; static markup uses `data-i18n`. After a language
   change, `applySettings()` → `I.apply()` re-translates the DOM and the
   dynamic builders (`buildOptions`, `buildTree`, `refreshHud`, toasts) rebuild.
   `tests/i18n.test.cjs` checks EN/PT key parity and that every `data-i18n` /
`t('...')` key used in markup/code exists.
8. **Jump buffering**: Space keydown sets `S.jumpBuffer = 0.15`; consumed in
   `updateMovement`, jump SFX only when `wasGrounded`. Don't remove.
9. **Auto-low quality** applies `applyQualityPreset(0)` once (`S.autoLow`), and
   shows a toast; it must never loop.
10. **Assets/shots are git-ignored** (`assets/`, `shots/`, `*.zip`, `*.rar`).
11. **Never share a `pc.Mesh` between entities in different chunks.** Destroying
    a streamed-out chunk destroys its render mesh instances, which destroys the
    mesh; any other entity still holding it then crashes `WebglGraphicsDevice.draw`
    (`indexBuffer.impl`). Share geometry arrays, create a `pc.Mesh` per entity
    (`addFlame` in `src/renderer.js` is the pattern).
12. **House extras and merge order**: anything added to a house root as a child
    render entity must exist *before* `mergeEntity` (which destroys children),
    or be a non-render entity such as a light added after it (`addHouseLights`).
    `houseLayout` lives in `src/physics.js` and must stay the only source of
    wall/door/stair/furniture positions; the renderer reads it, never re-derives
    `Math.round(W/2)` or a left-edge door.

## 6. Unfinished tasks

1. **Connect to the hosted PlayCanvas scene (biggest one).**
   - Cloud editor access is blocked for the agent: `https://playcanvas.com/editor/scene/2705480`
     redirects to login; no API token is configured; `gh` is not logged in.
   - The scene is untouched; in-editor moving/rotating/editing of 3D objects is
     **unverified**.
   - Intended plan (README §"PlayCanvas editor integration"): upload the GLBs
     and the generator to the project, keep one disabled template entity per
     model named after its GLB basename, generate the runtime hierarchy under a
     single `Region` entity; runtime entities are not editor entities, so
     drag-and-drop editing in the editor needs a bake step. The legacy
     `editor-adapter.js` targets the old v0 `VaelwynRenderer.build` API and will
     need rewriting for `VaelwynRender.create` if it is revived.
   - What is needed from the user: either PlayCanvas login in a browser session
     the agent can drive, or a PlayCanvas personal access token / project setup
     instructions.
2. **Listen to the audio.** Clips are wired and verified via the audio play
   log (`VaelwynAudio.recent()`), never auditioned by ear in headless Chrome.
   Jump/footstep/landing clips were re-layered from foley sources because the
   former jump.wav was a tonal blip and digital_footstep_* all clicks; a human
   pass on volumes/mix is still worthwhile. Every cue key maps to an existing
   `assets/audio/<key>.mp3`.
3. **Real-GPU performance pass.** Headless numbers (≈600–900 draws, 25 chunks)
   are SwiftShader; confirm on a low-end laptop. Auto-low triggers under 14×
   CPU throttle in ~4.4 s, but no frame-time profiling on real hardware exists.
4. **Combat feel — remaining polish.** Physical strikes, swing trails, hit and
   surface impacts, trauma shake, hit-stop, enemy projectile trails and the
   first-person viewmodel are in (see §8). Still missing: dedicated combo /
   heavy-charge input beyond Spellblade's charged strike, enemy attack
   telegraphs beyond their existing lunge/`pendingHit` timing, and a listen-by-
   ear pass on the swing/clash mix. Overtop/wall clipping of the viewmodel
   arms when pressed against geometry is not clipped separately.
5. **Character animation.** The player GLBs (`assets/chars/male.glb` /
   `female.glb`, unified modular parts + shared skeleton, git-ignored) ship in
   T-pose; motion comes from `assets/anim/anim.json`, 38 clips retargeted by
   joint name from UAL1 + UAL2 (`extract-more.py anims`). First-person now has a
   full mirrored viewmodel arm + weapon and spell clips, swimming has clips, and
   every spell has its own gesture/choreography (Milestone 5). Still missing:
   clips for crouching, sitting, climbing and player hit reactions, and footstep
   audio is still timed by physics `stepPhase` rather than the walk/jog clip, so
   a slow walk and a sprint keep the same step cadence. Cast gestures are
   additive rotations over the existing clip bank, not authored mocap.
6. **Multiplayer** is a greyed-out menu button only.
7. **PlayCanvas cloud preview check / freecode Chrome session** was unavailable
   (`DevToolsActivePort` missing); the user must open the game in their own tab.
8. **Second asset batch (tunic, basic clothes, cape, wooden staff, 2 spears, 2 shields, UE5 humanoid bases) — blocked on licence, staged locally.**
   - Reviewed and rendered in the Asset Lab / Test Bench; verdicts and numbers are in `docs/new-assets-audit.md` §7.
   - Blocker: no licence file ships with any of these downloads, and `sources.json` still says `pending_account_login` / omits licence fields — so nothing may go into `assets/`, `dist/` or `gh-pages` yet. Originals untouched in `New Assets to Check Out/`; lab copies in git-ignored `test-assets/`.
   - Runtime-readiness gaps even once licensed: the tunic/coat/jacket/cape are unrigged, high-poly and (except the tunic) in millimetre units; the wooden staff's embedded textures had to be carved from the FBX (done locally: `test-assets/lab/wooden-staff-textures/`); the two shields are ~45k tris each; the UE5 humanoid bases use a different skeleton and should stay reference only (replacing the UAL rig would break the 38-clip bank).
   - Next: when the user confirms the licence terms, convert the chosen items to runtime GLBs (rescale, grip pivots, `WEAPON_FIT` + publish whitelist entries), try them via the Test Bench, then place in `assets/`.

## 7. Known issues and limitations

- **North road in very low ground.** Outside the river channel the terrain is
  lifted to `WATER_LEVEL + 0.16` (so low-lying fens sit barely above the water
  line); the road ribbon is then lowered up to 0.1 m, giving a road height of
  about −0.56 m against water at −0.62 m. The road is dry (water ribbon is
  ±8.5 m, road is ≥ 27 m from the river's centre), but in wetland stretches it
  can look almost level with the water. Raising the road grade in low ground is
  a possible polish item; it would change saved-world terrain heights for
  existing seeds.
- **Steep road grades on macro hills.** Roads follow macro terrain (only fine
  detail is damped near them); the north road can hit a grade above 2 (≈ 65°)
  far from town. Pre-existing (the old river dive was worse); a road-grade
  limiter is not implemented.
- **Road bend sampling.** `curveDistNS` samples `roadNS` every 7 m; the tightest
  bend radius is ≈ 17 m, sagitta ≈ 0.35 m — acceptable, not visually obvious in
  screenshots, but denser sampling would be cleaner if roads get tighter.
- **Neckline edge up close.** The rescued chest skin under the collar
  (`rescue_chest`/`tuck_chest` in `extract-more.py`) keeps whole triangles, so
  in a close studio close-up the collar boundary shows a small sawtooth. It is
  not visible at gameplay or wardrobe framing; a boundary cut would need
  per-triangle clipping.
- **Wardrobe preview** shows "The dice are rolling…" while the roll is running
  (buttons disabled) — expected, not a bug.
- **Spell casting gestures** are procedural additive rotations on top of the
  UAL clip bank, tuned by eye in TPS/FPS stills; they have not been reviewed in
  motion by a person. A wand shortens casts by 1.18×, so Ember with a wand is
  0.25 s — snappy but brief. Hand-energy orbs are unlit emissive spheres (two
  pooled meshes, disabled when idle) rather than particle systems.
- **Weapon pickups in earlier builds** threw `saveState is not defined` when
  acquiring/stowing a weapon; fixed in Milestone 5 (`persist()`).
- **`window.vaelwynEntered`-style globals** are test hooks; don't rely on them
  as a stable public API.
- **Legacy root prototype** (`preview.html`, root `world.js`/`renderer.js`,
  `editor-adapter.js`, `test-world.cjs`, `test-preview.cjs`, `world-config.json`)
  is stale and not covered by tests.
- **Audio autoplay policy**: browsers need a user gesture; `SFX.unlock()` is
  called on menu buttons/canvas click. Headless tests pass
  `--autoplay-policy=no-user-gesture-required`.
- **Seed handling**: there is no seed input in the UI. New worlds use 14281;
  a saved seed is restored on load. `cfg.seed` still exists internally so
  tests/tools can pass another seed to `world()`/overrides.
- **Test Bench access:** add `?test=1` to a local or hosted game URL and press
  `T` in-game. Summon is available on both builds; Asset Lab previews still need
  local `test-assets/lab/manifest.json` (git-ignored and absent from `dist/`).
  Summons are temporary, capped at 50, and can be removed from the Summon tab.
- **Shadow cascades (Milestone 8).** Medium quality now uses a single 2048
  shadow cascade out to 70 m (High keeps two out to 100 m). Headless SwiftShader
  numbers in Hollowmere: ~2220 draws / ~40 fps at medium vs ~3600 draws / ~21 fps
  at high (was ~3100 draws / ~29 fps before the change); real-GPU confirmation
  is still outstanding (see §6 item 3).
- **World-check flakiness.** `tools/world-check.cjs` waits 600–700 ms after two
  `streamTo` jumps for the HUD place name/waypoint to update; under CPU load
  (e.g. two browser tools in parallel) those checks can fail spuriously. Run it
  alone; exit code is 1 whenever any request was logged in `ERRORS` (the four
  aborted wall/roof loads at the village arrival are pre-existing on HEAD).

## 8. Verification log (latest change: second-list §7 — road-first settlement distribution by importance, wider separation and organic placement; also logged below: World W7 enterable buildings — residents walk the lanes home, step inside and come back out, W6 standard doorways + indoor routing, W5/W5b road-first layouts + taller fences + global-site paving, W4a procedural paving. Before that: second-list §2 rivers/currents/bridges + §3 branching roads, §5 meaningful encounters, raised settlement walls/watchtower lookout posts, §4 unlimited flight altitude, §6/§8 minimap + continent map, first-person fix, World W3 fortifications)

### World W7b — home-route hardening: walked sidesteps, blocked-start walk-around, doorway corridor height (2026-12-17; `src/game.js`, `src/indoors.js`, `tests/indoors.test.cjs`, `tools/indoor-check.cjs`)

- **Progress-based stall handling (`updateHome` in `src/game.js`):** a walker is now flagged when it isn't 0.15 m closer to its current waypoint for > 3.5 s (`H.bestD`/`H.progT`) or when `moveLife` moves nothing for > 1.4 s (`H.stuck`) — sliding along a wall into a jamb no longer counts as progress. Waypoints are never skipped and no one is teleported: on a stall the walker first tries up to 8 walked sidesteps (`H.detour`, 0.3/0.2/0.12 m, 16 directions forward-biased, each leg midpoint checked, 1.2 s timeout) heading toward the waypoint, then re-plans from where it stands via `enterRoute` (max 2 retries), and only then abandons the trip in place (`ph = 'out'`, tracked as `toHome>out` in the probe).
- **Blocked start spot (`localWalkToLane` in `src/indoors.js` `laneRoute`):** when every direct ramp leg from a walker's spot is blocked, a 0.4 m breadth-first grid (±12 m, 8-neighbour with corner checks) walks to the nearest reachable lane point, then greedy line-of-sight shortcuts with the same `blockedLeg` test; `siteIndoor` passes `blockedAt` (point test in the local collider grid) as `routeOpts.blockedAt`. The walker starts from its actual position, so a yard behind a lamp post or a fenced corner still reaches a lane. `pickRamp`'s nearest-ramp fallback stays for the no-`blockedAt` case.
- **Raised doorway floors (`updateHome`):** the floor-slab height blend now applies only inside the door corridor (`dIn < 1.5`, perpendicular distance to the door's `out` line < 0.75 m, not past the interior spot) and the height eases back to terrain elsewhere — a walker passing under a raised house on a hillside corner no longer gets lifted into the wall collider band and boxed in. The stall sidestep also accepts a step that is clear at the ground height there (for a walker still standing on a raised doorway floor).
- **Slope allowance (`moveLife`, `okStep`):** a walker already standing on ground steeper than the 0.62 slope limit may step to ground no steeper than where it stands, so it can walk back to gentler land instead of being frozen on a steep corner (city spawn pockets sit on 0.66 slopes).
- **Tests:** `tests/indoors.test.cjs` gains "blocked start leg: walk round a lamp post to the nearest reachable lane point" (routes round the lamp at ≥ radius + body, leaves the straight line, old nearest-ramp fallback still answers when no `blockedAt`, walled-in walker falls back without throwing). All 22 `tests/*.test.cjs` suites pass.
- **Browser probes (`tools/indoor-check.cjs [port] [watch] [village|town|city|inn]`):** `KIND` picks the site; city probe relocates to the largest cluster of residents before sampling (residents only head home within 60 m of the player and are frozen beyond 92 m); the stall check ignores out-of-range walkers and requires < 2 m moved in the last 10 s after > 70 s in a walk phase; `trans.aborted` (`toHome>out`) is reported separately from `leaving>out`. Results on 8811, seed 14281: **village 20/20 (90 s, 1 abort reported)**, **town 20/20 (180 s, 0 aborts)**, **city 20/20 (200 s, 1 abort: a merchant that made progress then gave up in place near its lane)**, **inn 20/20 (90 s, 0 aborts, ran twice)**; walk rates ≤ 1.14 m/s, no teleport steps, no resident stuck. `tools/locomotion.cjs 8811` all PASS. `tools/playtest.cjs 8811` streamed the world, cast, wove and picked a target, then hit a Playwright transport `ERR_STRING_TOO_LONG` (tool-side, not reproduced in the game logs).
- **Remaining:** the intermittent city merchant abort (walker gives up in place; never teleports or skips). The probe's pass criteria do not fail on aborts; a future pass can log `H.esc`/`H.retries` at the moment of a `toHome>out` to find what held it up.

### Second list §7 — road-first settlement distribution, size by importance, wider separation, organic placement (2026-12-17; `src/geography.js`, `src/settlements.js`, `tests/geography.test.cjs`, `tests/dressing.test.cjs`, `tools/fort-check.cjs` walk ceilings)

- **Corridor field and existence (`src/geography.js` `rawSite`/`siteInCell`):** settlements are no longer seeded by one flat hash roll per cell. A slow seeded field `corridorAt(cx, cz)` (9-octave `pfbm` over the 1024 m cell lattice, smooth over ~10 cells) marks travel corridors. `rawExists(cx, cz)` keeps a site with probability `0.46 + 0.36 * smooth(clamp((c - 0.28) / 0.44, 0, 1))` (≈ 48% in the quietest cells, ≈ 80% on the busiest corridors), so a region reads as a settled valley or a lonely frontier instead of hash noise. `centralityAt(cx, cz)` = fraction of the 8 neighbouring cells that also hold a site (0–1, smooth in practice because existence follows the corridor field). A full 220×220 lattice scan finds 9012 sites (18.6%) vs 8594 (17.8%) before: hamlet 31.5% (28.0%), village 20.3% (17.2%), town 6.0% (6.6%), city 0.9% (0.9%), inn 3.6% (5.5%), ruin 10.7% (9.9%), abandoned_hamlet 13.4% (15.8%), abandoned_village 9.0% (11.6%), abandoned_town 4.3% (4.1%), abandoned_city 0.4% (0.3%).
- **Size and kind from importance:** `score = clamp(0.50 * c + 0.36 * centrality + 0.07, 0, 1)` measures how busy and central a cell is; a hash roll `q = score + (r - 0.5) * 0.28` picks the band: `q ≥ 0.86` city, `≥ 0.78` town, `≥ 0.64` village, `≥ 0.46` hamlet. Below that a second independent roll `r2` decides what stands on poor or lonely ground: wayside `inn` when `centrality ≤ 0.25 && c < 0.60 && r2 < 0.70`, otherwise `ruin` (< 0.42), `abandoned_hamlet` (< 0.68), `abandoned_village` (< 0.87), `abandoned_town` (< 0.975), `abandoned_city`. On the 60×60 window this orders sizes as intended: mean `importance` city 0.77 > town 0.73 > village 0.68 > hamlet 0.57 > inn 0.29; mean `centrality` city 0.97 > town 0.89 > village 0.81 > hamlet 0.67 > inn 0.20; fallen sites average importance ≈ 0.40, below living hamlets. `site.importance` and `site.centrality` are stored on every site (rounded to 3 decimals) for later UI/life use; `SITE_MARGIN`, `corridorAt`, `centralityAt`, `rawExists` are exported.
- **Wider separation and organic placement:** `SITE_MARGIN` rises 100 → 150 m (`jit = CELL/2 - radius - SITE_MARGIN`), so any two neighbours keep ≥ 300 m of open country between built-up edges (was 200 m). Positions follow slow meander fields (`meanderX`/`meanderZ`, 11-octave `pfbm`, `0.74` weight) plus a `0.26` local jitter, so consecutive sites in a row share a gentle road curve instead of independent zig-zag: mean |Δ offset| along rows falls 0.67 → 0.19 of the cell slack and mean |Δ²| 1.18 → 0.32 (i.i.d. jitter ≈ 1.1); 849 of 914 sampled east links bend > 8 m from their straight chord (mean deviation 67 m).
- **Home valley, Demon Realm, climate and branches unchanged:** the home cell is still `HOME_SITE`, sites within `HOME_CLEAR + radius` are dropped, landness/biome/Demon Realm rules still apply after placement, and `siteLinks`/`siteBranches` still connect neighbouring sites in adjacent rows/columns.
- **Knock-on fixes forced by the new layouts (`src/settlements.js`):** (1) crop-pen props carried ids without a pen index (`-scarecrow`, `-hay-p`, `-hay-q`, `-trough`), so a village with several pens emitted duplicate ids and the chunk dropped all but one; they now carry `-<i>`. (2) Town forecourt and city district dressing props (dummy, cart, hay, benches, trough, tents, coop) were placed at fixed offsets that on some seeds landed in a house doorway or its steps; a new `spotClear(ox, oz, clearance)` tries the nominal offset first and then a small spiral (4 rings × 8, 2.2 m steps) rejecting houses/step footprints, lanes, the city divide/inner wall bands, the town/city wall corridor and previously placed district props, so each prop is nudged clear (and omitted only if no free ground exists).
- **Tests:** `tests/geography.test.cjs` gains a 16th check ("road-first settlements…"): corridor contrast (≥ +0.15 existence rate on high vs low corridor cells), every site inside its cell edge by 150 m, neighbours ≥ 295 m apart (min gap over the window), importance/centrality ordering across city > town > village > hamlet > inn with cities > 0.85 and inns < 0.35, fallen sites poorer than living hamlets, smooth lateral offsets (mean |Δ²| < 0.55) and ≥ 85% of east links bending > 8 m. `tests/dressing.test.cjs` village check now samples villages in the window until one carries a windmill (windmills are on most, not all, villages and seed/trade decide) and asserts every prop/ruin in a village has a unique id. `node tests/geography.test.cjs` → PASS 16 checks; a duplicate-id scan over 434 sites in the 31×21 window (all kinds) finds none; all 22 node suites PASS.
- **Browser probes (run alone on 8823):** `tools/encounter-check.cjs` RESULT fails=0; `tools/map-check.cjs` RESULT fails=0; `tools/river-check.cjs` RESULT fails=0 (20 checks, bridge `gribridge-512--5686--14355`, walk across span, swimmer drifted); `tools/flight-alt.cjs` RESULT fails=0 (climbed to 62.2 m on one Wind Flight, hover/dive/expiry/second cast/far ring all pass); `tools/fort-check.cjs` RESULT fails=0 (58 checks). The first runs of `fort-check` and `flight-alt` right after the machine rebooted happened under external load (load average 12–145, headless Chrome ~10 fps with `dt` clamped to 0.05 s) and ended their fixed-duration gate walks / 14 s flight early (fort-check 2–5 timing failures, flight-alt 5); `tools/fort-check.cjs` gate-walk ceilings were relaxed (town gate 14 s→30 s, sprint 12 s→24 s; city outer 16 s→36 s, sprint 24 s; inner 14 s→30 s — `walk()` still ends on its stop predicate or when the walker settles, so only the safety limit changed) and the probe then passed on the same build.

### World update W7 — enterable buildings live in the game: residents walk the lanes home, go inside and come back out (2026-12-17; commit `63d226b`; `src/game.js`, `index.html`, `tools/indoor-check.cjs` new, `NEXT-WORLD-GAMEPLAY.md`)

- **`index.html`:** the `document.write` module list now loads `indoors` right after `physics` (before `magic`/`game`), so `VaelwynIndoors` exists when `game.js` initialises.
- **Per-settlement routing context (`siteIndoor(marker)` in `src/game.js`):** runs once per settlement whose marker spawns life (hamlet/village/town/city/inn; abandoned/ruin sites get none). Everything is put in one **site-local frame** (offsets from the site centre with `world.wrapDelta`): lanes from `VaelwynSettlements.siteLanes(site)` converted to that frame; building/prop copies with `y = 0` for `VaelwynPhysics.collidersFor` so the walker-height filter (`top > 0.5 && base <= 1.5`) keeps fences, wells, lamps, the standing-stone waypoint and building walls; a spatial-hash `blockedLeg(a, b)` probe; clearance circles from `VaelwynIndoors.laneObstacles(lanes, cols, 0, {body: 0.36, pad: 0.15})`. Doorways are additionally read from the original world objects (`VaelwynPhysics.doorInfo`) into `doors[id]` for true world `floorY` and world doorway points. Hollowmere (home town) uses its own market-lane + great-road lane list around the origin and the streamed town objects within `town.radius + 8` (trees skipped).
- **Homes (`giveHome(rec, ind)`):** for residents whose role is in `VaelwynIndoors.HOMED_ROLES` (`chief, prefect, innkeeper, blacksmith, merchant, farmer, villager, villager_m`) and that are not travellers, calls `VaelwynIndoors.homeFor` with the site's lanes and the NPC's home spot, so walled city districts never hand a resident a door in another district. Guards, adventurers, fairies and travelling companies never get a home door. About 24% of homed residents start hidden indoors (`root.enabled = false`, on the floor slab at the door's interior spot) and step out a few seconds later.
- **State machine (`homeDoor` on the NPC record; `startHome`, `hideInside`, `updateHome`):** phases `out → toHome → inside → leaving → out`. Going home: `VaelwynIndoors.enterRoute(lanes, door, currentPos, 0, {avoid, blockedLeg})` (lane route with obstacle detours, then street point → outside → sill → inside), walked with `moveLife` at `1.05 * rec.speed` m/s (≤ ~1.1 m/s observed), body radius 0.36; on arrival at the interior spot the root is disabled and the NPC holds 12–36 s; leaving: `outPath` = inside → sill → outside → street point, root re-enabled visible at the interior spot (`yaw = door.rotation + 180`), then ordinary `updateNpcRecord` life resumes at the doorstep. While `inside` the animation/visibility code keeps the root disabled even when the player walks back into range. `updateNpcRecord` checks `pdist > 92` first (distant residents pause), then routes to `updateHome` when a phase other than `out` is active, and when idle cools down (`cool`) it may call `startHome` (player within 60 m, 50% roll per idle expiry).
- **Stuck handling:** if a walker cannot move for 1.4 s it never skips waypoints: a `toHome` trip is re-planned once from the current position via `enterRoute` (up to 2 retries) and, if still blocked, the trip is abandoned in place (`ph = 'out'`, cooldown, no teleport); a `leaving` walker that is still within 1.3 m of the interior spot steps back inside for 2–5 s. A 100 s safety valve ends any unfinished trip on the spot (only hides inside if already within 1.3 m of the interior spot).
- **Bugs found & fixed while verifying live:** (1) the lanes were first passed to routing in world coordinates while buildings were site-local, so routes aimed at shifted points and the old stuck-skip loop could jump an NPC indoors from far away — fixed by converting lanes with `wrapDelta` and replacing waypoint skipping with re-plan/abort. (2) local collider copies kept world `y` (~4.7 m at that site), so the height filter dropped every obstacle (the waypoint stone was not in `avoid`) — fixed with `y = 0` planning copies and world-space doorway points from the original objects.
- **`window.vaelwyn.getLife().npcs`** now also reports `indoor` (phase or null) and `home` (building id or null) for probes.
- **Verification:** `tools/indoor-check.cjs 8811 70` (new text-only Playwright probe: boots a fresh save, finds the nearest non-home global village, teleports in, reads live state through `window.vaelwyn.state`) → **RESULT fails=0, 20/20 PASS**: every homed resident has a home door of its own site, guards/adventurers/fairies/travellers none, homes are distinct inhabited buildings with chief/prefect on the chief house and villagers on non-public houses; residents indoors are hidden (root disabled), stand at their door's interior spot (off-spot 0) on `floorY` (off-floor 0); entering residents reach the door from the threshold side (no jump), leaving residents start visible at the interior spot; routes/exits walk smoothly (max rate 1.06 m/s, no teleport steps); a resident walks the lanes home and goes inside, a resident comes back out to the street and at the doorstep; no resident stalls on a route; 0 page/console errors. A second run (another village) and a Hollowmere spawn probe (9/10 residents homed, all four phases `out/toHome/inside/leaving` observed over 49 s, 0 errors) agree. Node: all 22 suites PASS (incl. `indoors`, `settlements`, `houses`, `physics`, `fortifications`, `encounters`, `geography`, `paving`, `world`). Browser: `tools/locomotion.cjs 8811` all PASS. Screenshots: `shots/indoor-1-villager_m-leaving.png`, `shots/indoor-2-villager-toHome.png` (open doorway with interior visible), `shots/indoor-3-chief-toHome.png` (chief walking the cobbles to the chief's house).
- **Notes:** the probe shows occasional re-spawns of chunk life (auto quality preset rebuilds life; each spawn re-rolls who starts indoors) — harmless. `NEXT-WORLD-GAMEPLAY.md` has the coordination entries. Only `src/game.js`, `index.html`, `tools/indoor-check.cjs` and the log were changed; encounters/travellers/maps code and `src/geography.js`/`src/world.js`/`src/settlements.js` were not touched. **Not published** — `dist/` / Pages publish remains ChatGPT's step; coordinate before running `tools/publish.cjs`.

### World update W6 — standard doorways, engine-free indoor routing, lane-clear city/inn layouts (2026-12-17; commit `1562a75`; `src/settlements.js`, `src/physics.js`, `src/indoors.js` new, `tests/indoors.test.cjs` new)

- **Layouts (`src/settlements.js`):** intact city main lanes stop at the castle ring (`ring = plan.S.pitch`): `-lane-x` runs to `site.x - ring`, new `-lane-x2` runs `site.x + ring → +lenX` (same for `-lane-z`/`-lane-z2`); ring sides added as back lanes; new `-lane-keep` spur from `(site.x, site.z + 4.4)` to `(site.x, site.z + ring)` so the keep (door faces +z) opens onto the lane network; `gateDirs`/gate mouths/paving ids unchanged. Inn sites: the inn stands beside the lane at local `(0, 6*side)` (rotation `side > 0 ? 180 : 0`, `side = site.seed % 2 ? 1 : -1`), door facing the lane; yard props mirrored by `side`; `-lane-link` removed.
- **Doors (`src/physics.js`):** `doorInfo(o)` → `{ building, rotation, outside, sill, inside, floorY, halfWidth, width, depth, out:{x:sin r, z:cos r} }` for every inhabited building (house, inn, chief's house, prefecture, keep) from `houseLayout`; `null` for abandoned/collapsed shells, which now have a solid ground-floor front wall.
- **Routing module (`src/indoors.js`, new; UMD, engine-free, loads `VaelwynPhysics`, exposes `VaelwynIndoors`):** `wrapShort`, `wrapCoord`, `nearestLanePoint`, `laneObstacles(lanes, colliders, size, opts)` (upright cylinder colliders reaching into a carriageway → `{x,z,r: cr+body+pad}`), `avoidCircles(points, avoid, size)` (arc detours round clearance circles, PAD 0.3, STEP π/4), `laneRoute(lanes, from, to, size, opts)` with `opts.avoid` and `opts.blockedLeg(a,b)` (on/off-ramp picks nearest lane projection whose straight leg is not blocked), `streetPoint`, `enterRoute(lanes, door, from, size, opts)` → `{points, street, routed}`, `exitRoute(door, size)`, `homeFor(npc, buildings, size, opts)` (nearest non-abandoned building of the NPC's site; `-1000` preference for `b.chief` on chief/prefect and `b.inn` on innkeeper, `+80` penalty for public non-inn buildings for other roles; with `opts.lanes` sorts candidates by score and returns the first whose `enterRoute` is routed, falling back to best-scoring with `routed: false`), `HOMED_ROLES`.
- **Verification:** `tests/indoors.test.cjs` PASS — 1671 inhabited doors (4 rotations, hamlet/village/town/city) consistent with `houseLayout`, approach clear at 0.36 m, abandoned/collapsed shells null, inn door faces the lane and lane does not cross the inn; synthetic routing (block, on/off-ramp, straight fallback, obstacle detour straight/reverse/turn/off-centre); torus seam; 166/166 sampled lane→door routes clear (hamlet 21/7, village 60/20, town 48/16, city 37/14); keep door reachable from plaza/green/spokes; disconnected walled lanes return `routed: false`; `homeFor` roles/preferences/reachability/order-independence. All 22 node suites PASS, including `settlements`, `houses`, `physics`, `fortifications`, `paving`, `world`, `encounters`, `geography`.

### World update W5 / W5b — road-first settlement layout, taller connected village fences, global-site paving inside the home radius (2026-12-17; commits `ac30a20`, `f941e70`, log `b69c9c4`; `src/settlements.js`, `src/physics.js`, `src/world.js`, `tests/settlements.test.cjs`, `tests/physics.test.cjs`, `tests/paving.test.cjs`)

- **Road-first layout (`src/settlements.js`):** lanes first (cardinal cross + parallel back streets from the seed-only row axis), houses on frontage slots facing the lane with varied rotation; conservative footprint probes (walls + front steps) keep plots clear of lanes, the green, crofts/landmarks and each other.
- **Villages & fences:** `sw_fence` pieces at scale 1.18 (1.18 m tall, 3.42 m long) laid as a continuous ring with openings only at lane mouths, houses beside the ring and green; house-aligned chief yard with an open walkway to the lane; fenced crop pens with scarecrow/hay/trough inside the square. `src/physics.js` scales `PROP_COLLIDERS.sw_fence` (`{hw:1.45, hd:0.14, h:1.0}` at scale 1 → 1.71 × 0.17 half extents, 1.18 m tall) with the object scale and the `-rotation` box yaw.
- **Back streets:** `siteLanes` carries `back: true`; back streets produce no external road mouths or gate aprons in `world.js`.
- **W5b (`f941e70`):** `world.lanesForChunk` used to return early for every chunk within 4.2 km of spawn, so continental settlements there had grass suppressed by `surface()` but no street ribbons; continental `siteAllPaving` lanes are now pushed for every chunk before the home-only extras, and the home-only cutoff still skips the rest beyond 4.2 km. Test added in `tests/paving.test.cjs`.
- **Verification:** `tests/settlements.test.cjs` (rotated footprint overlap by SAT, door-to-lane distance, boundary containment, orientation variety, fence-ring gap classification, chief-yard walkway, scaled fence collider yaw/ring continuity, walls/gates/city districts/castle), `tests/physics.test.cjs`, `tests/paving.test.cjs` PASS; live village probe confirmed the fenced ring blocks the walker and the scaled fence collider matches.

### World update W4a — procedural paving inside settlements and on their approaches (2026-12-16; commit `def749e`; `src/world.js`, `tests/paving.test.cjs` new)

- **`src/world.js`:** `siteAllPaving` generates, per site kind, street lanes (`siteLanes`), door→street footpaths (start at the door, end on the street edge, never cross a house) and lane-mouth → external-road links (through the gate and round an outside apron for walled towns/cities); cobblestone in towns/cities, dirt/gravel in hamlets/villages/inns. `pavingAt()`/`pavingTile()` tile cache; `surface()` reports paving as stone so grass tufts, footsteps and spell impacts match (Hollowmere house footpaths to the great roads included). `lanesForChunk` delivers every paving segment crossing a chunk in any direction, clipped with stride info.
- **Verification:** `tests/paving.test.cjs` PASS (material per kind, door/street/road geometry, no house intersections, chunk delivery, grass suppression, determinism, reload; later extended by W5b and checked again in W6/W7).

### Second list §2 — rivers, bank slopes, directional currents, road bridges (2026-12-17; `src/geography.js`, `src/world.js`, `src/renderer.js`, `src/physics.js`, `tests/geography.test.cjs`, `tests/physics.test.cjs`, `tools/river-check.cjs`)

- **Deep river channels with sloping banks (`src/geography.js`):** the continental streams are now real rivers carved along the zero set of the same `0x7a33` noise field. Constants `RIVER_CORE = 0.0075`, `RIVER_BANK = 0.022` (field half-widths of the wet channel and its shoulder), `RIVER_DEPTH = 2.35` m below the water line, `CURRENT_MAX = 1.45` m/s. `farHeightU` raises a wide gentle bank shoulder (`WATER_LEVEL + 0.22`, half-blend) and then cuts the channel: a soft shelf followed by a guaranteed wet cut from `core > 0.48` to the riverbed, so a river is never a dry crease over high ground. `globalHeight` re-applies the same cut after detail and shelf blending (settlements stay levelled above it).
- **Exposed river API:** `geo.riverAt(x, z)` → `null` away from any channel, else `{ ch, core, bank, fx, fz, strength }` (axis `core` 1→0 at wet bank, wider `bank` shoulder, unit flow direction perpendicular to the channel gradient and oriented along a smooth 5-cell basin field, `strength = core * CURRENT_MAX`). `geo.currentAt(x, z)` → `{ x, z, speed }` or `null`. Both are mirrored on `world.riverAt`/`world.currentAt` (wrapped). `world.currentAt(x, z)` is what the controller reads.
- **Bridges where roads cross rivers:** `detectBridges(pts, width)` samples each link/branch every 6 m and marks a sample wet only when it is genuinely inside a channel (zero-set field within `0.78 * RIVER_CORE`, on land, and `farHeight < WATER_LEVEL + 0.04`); each run becomes a bridge `{ id, cx, cz, tx, tz, s0, s1, span (wet width + 11 m abutment), width (road + 1.6), y (>= WATER_LEVEL + 1.25 from banks + 0.18), rot, yaw }` attached as `link.bridges`. `geo.bridgesForChunk(cx, cz)` returns decks whose footprint touches the chunk (ids `<bridge>-deck`), and `world.chunkData` emits a `kind: 'bridge'` object once in the chunk holding its centre.
- **Terrain, surface, renderer:** `globalHeight` leaves the channel open below a deck (`bridgeFrame` in the road's unwrapped frame — note `ax + wrapDelta(ax, x)`, not the other way round), grades the approach ramps up to `deckY - 0.22` in the last 14 m before each abutment, and `surface` returns `'stone'` on a deck before the `water` test. `renderer.buildChunkRoads` draws each global bridge as a group in the chunk: stone deck (`mats.bridgeStone`), two raised rails along the edges and 2–6 piers down to `waterLevel - 3.2`; the road ribbon's `dry` filter already drops the wet run. `roadsForChunk` ribbons subtract at the abutments (they stop where the deck starts).
- **Physics:** `collidersFor` turns `kind: 'bridge'` into a box collider (`halfW = length/2`, `halfD = width/2`, `base = y - 0.9`, `top = y`, `yaw`). `Controller.update` adds `currentAt` downstream drift to the displacement for swimmers and waders (`dx += cur.x * cur.speed * dt`, `dz += cur.z * cur.speed * dt`; no drift while flying), so banks still collide and the torus still wraps. Depth for the swim/wade decision is now measured to the surface actually underfoot (`ground` after `standableAt`) rather than raw terrain: previously standing on a bridge deck over a 2.3 m-deep channel still put the player into `swimming` state because terrain depth was used, so they fell through the deck in the water.
- **Verification:** `node tests/geography.test.cjs` → PASS 15 checks (new "rivers" check: axis samples on land, 85%+ carved below the water line, bank shoulder, unit flow/current, cross-section bed→dry within 150 m and rising > 1 m, `riverAt(0,0)` null, 15+ links with bridges, every deck above water and wider than the road, yaw/rot agree, deterministic ids/geometry, `bridgesForChunk` returns each deck in its centre chunk). `node tests/physics.test.cjs` PASS (new current-drift tests: idle swimmer drifts downstream, upstream swimming slowed vs calm water, wader nudged, no drift while flying; bridge collider box + walk across deck and drop off far abutment into swim state). `tools/river-check.cjs 8823` (fresh save, text-only) → **RESULT fails=0**, 20 checks: channels/beds/banks/flow, bridge `gribridge-794--5879--13774` over a full channel on "the Grey March" (deck 0.84, bed −3.03), streamed object + collider, teleport mid-span = grounded on stone, real `KeyW` walk across the 100 m span staying on the deck (min y 0.62, 63/63 over-water samples) and onto the far bank on foot, open-channel swimmer drifting 1.04–1.67 m along the 1.41 m/s current in 1.2 s, no page errors. All 22 node suites pass.
- **Notes:** the home-valley river (`world.river`, single `world.bridge` at the `east`/`ns` crossing) is unchanged; §2 touched only the continental network. `siteLinks`/`siteInCell` near the home region is expensive on the first cold calls (~80 ms/cell; pre-existing; `detectBridges` adds < 1 ms per link). No new visible strings (i18n unchanged). `src/physics.js` hunks are this work only; World chat #2's `src/game.js`, `index.html`, `NEXT-WORLD-GAMEPLAY.md` edits were left untouched.

### Second list §3 — branching global roads with seamless T-junctions (2026-12-17; commit `ee1fbb9`; `src/geography.js`, `src/world.js`, `src/renderer.js`, `tests/geography.test.cjs`)

- **Branches (`src/geography.js`):** `siteBranches(site)` grows secondary links off each main east/south link: for 62% of links a junction is placed 30–70% along the parent (`pointOnLink`), a candidate target is looked up in the adjacent row/column of cells the parent does not already road to (`linkedDirect`), and `makeBranch` builds a 9-knot quadratic from the junction (first knot exactly on the parent centre line, initial tangent within ~17° of the parent: `bend = min(len*(0.06+0.05*h), d1*0.30)`) to the target site. Branch length 220–1500 m, must stay outside `HOME_CLEAR + 150`, on land of the same continent, and clear of every other settlement footprint (`radius + 7`). Each branch carries `branch: true, parent, junction, bridges`, a name `the X Y Branch`, width 4.4 m dirt (or 5.4 m cobblestone when the parent is cobbled and the target is a town+). `cellLinks(site)` = `siteLinks + siteBranches`; both `roadAt` and `roadsForChunk` iterate `cellLinks`, and `roadAt`/`roadsForChunk` entries carry `branch`.
- **World/renderer:** `world.chunkData` `addLink` also pulls branches from the 8 neighbours whose `to` is this site, so branch arrivals connect to the settlement's lane connectors; terrain grading (`roadBedHeight`), vegetation clearing (`roadInfo`/`wildBlocked`) and encounter routing (`sample.link`) all see branches through `roadAt`. `renderer.buildChunkRoads` lifts branch ribbons 2 cm (`bump` on `addRibbon`) above the main carriageway so the T overlap never z-fights.
- **Verification:** `tests/geography.test.cjs` PASS 15 checks (new branch check: > 60 branches in a 61×61 cell box, metadata, ends within 0.01 m of target site, junction on parent centre line < 0.05 m, departure tangent dot > 0.5, stays out of home valley and clear of other sites by 6.5 m, `roadAt` finds > 80% of midpoints as the branch with `branch: true`, deterministic ids/geometry, ≥ 95% of sampled chunks carry the branch ribbon). Live probe: teleported to the midpoint of `branch-groad--6x-8-e--5x-9` — `roadAt` returns the branch with `branch: true`, `roadInfo` 0.5 m, surface `stone`, 0 trees/rocks within 7 m, 361 colliders. All node suites pass.

### Settlement walls + watchtower lookout posts raised (2026-12-17; commit `5cb6e02`; `src/settlements.js`, `src/renderer.js`, `src/physics.js` prop-collider branch, `tests/settlements.test.cjs`)

- **Walls (`WALLS` in `src/settlements.js`):** town 7.0 → 9.0 m, city outer 11.4 → 15.2 m, inner 7.8 → 10.4 m, dividing walls 6.8 → 8.8 m; battlements (`merlon`) raised with the bodies to 1.0 / 1.2 / 1.05 / 0.95. Gatehouse arches still stand `height + 1.1` above the foot with the old clearances (4.8 / 5.8 / 5.2 / 4.4 m headroom). Wall mesh (`src/wallmesh.js`) and wall colliders (`src/physics.js` `o.kind === 'wall'`) read these fields, so masonry, battlements and collision all rose together.
- **Watchtowers (the lookout posts flanking each gate + the keep's four corner towers):** `sw_watchtower` props now carry `sy` (vertical stretch) on the object: `TOWER_STRETCH = 1.45` for town/city/inner gate towers, `KEEP_TOWER_STRETCH = 1.8` for the city castle's corner towers. Footprint and `scale` are unchanged (gate-tower positions still derive from `towerScale`), so no tower moved. `src/renderer.js` honours `sy` in both `buildPropBatches` (`scl.set(sc, sc * sy, sc)`) and `placeTemplate` (`setLocalScale(psc, psc * sy, psc)`), and `src/physics.js` `collidersFor` prop branch scales box/cylinder collider height by `sc * sy` so the tops match. Final tops: town gate 13.05 m (vs 11.1 m gatehouse battlement), city gate 20.3 m (17.5), inner gate 13.78 m (12.55), keep towers 12.96 m (11.45 inner wall top).
- **Tests/verification:** `tests/settlements.test.cjs` now asserts every town gate tower clears the gatehouse battlements (not just the arch), city outer gate towers clear the city battlement, inner gate towers clear the inner battlement, and the keep's corner towers clear the inner wall — using `10 * scale * sy`. All 21 node suites pass. `tools/fort-check.cjs 8823` (text-only browser probe) → fails=0: city walls still stop walk/sprint from both sides at 201.35 m outside / 198.57 m inside, gates clear, ring coverage unchanged (the taller wall colliders use the same footprint). `src/physics.js` committed via `git hash-object`/`update-index` with only this branch so World chat #2's uncommitted `abandoned`/`doorInfo` edits stay unstaged.

### Second list §5 — meaningful encounters (2026-12-17; `src/encounters.js` new, `src/game.js`, `index.html`, `tests/encounters.test.cjs`, `tools/encounter-check.cjs`)

- **New engine-free module `src/encounters.js`** (`window.VaelwynEncounters`, loaded after `life` and before `combat` in `index.html`): deterministic per-chunk plans `planChunk(seed, cx, cz, ctx)` → `{groups}` (at most 3 per chunk) with archetypes `traveller, merchant, adventurers, pilgrims, patrol, sellswords, bandits, demons`; `MOOD`/`DEMON_MOOD` per archetype (`friendly` / `neutral` / `hostile`), `FOLLOWER_SLOTS`, `FOE_SLOTS`. `routeFor(anchor, link, opts)` densifies a road link polyline (wrapping torus frame, trimming inside settlement rims, pausing at the end it starts from, `patrol` span for patrols) and falls back to `loopRoute`; `formationPoint(lx, lz, yawDeg, {f, s}, wrap)`; `followSpeed(d)`; `canDetect(obs, tx, tz, {los, wrap})` = FOV half-angle + range + proximity + LOS callback. `wrapCoord` uses the game's half-centred torus frame `(-size/2, size/2]` matching `geography.wrap`.
- **Friendly companies (travellers, merchants, adventurers, pilgrims, patrols):** spawned by `spawnChunkEncounters` as travelling NPCs — the leader carries `rec.travel = {kind, speed, route, leg, dir, dwell, stuckT, rx, rz, followers}` and walks a real multi-waypoint route: global road links use `sample.link` (the actual link polyline from `roadAt`), the hand-built home great roads are followed curve-for-curve (`roadLineForSample` → `roadEW`/`roadNS`), settlement lanes run along their tangent. Followers and pack horses are placed with `settleSpot` clear of fences/walls/water, follow in formation via `formationPoint` + `followSpeed`, and a follower blocked for >1.6 s or separated by >26 m steps free into its slot instead of being left behind. Companies change chunks of waypoints, dwell at the far end, then walk back; `MAX_TRAVELLERS = 16`. Pack horses use `rec.followRec`/`rec.followOff`.
- **Hostiles and neutrals (bandits, sellswords, demons, lone ruins guardians):** random enemy scatter is removed from `spawnChunkEnemies`; foes spawn from the same plan via `makeEnemy` as packs sharing one `pack` anchor `{x, z, tx, tz, hx, hz, timer, alertT}` and carrying `disposition`, `fov`, `proximity`. `updateEnemies` awareness uses `VaelwynEncounters.canDetect` with an `enemyLOS` terrain/collider march (samples every 3 m, eye 1.5 → chest 1.1 m, rejects rises > sightY + 0.35 and collider hits): hostiles detect, approach and attack inside their forward cone with line of sight or at proximity; foes behind them are unseen. A foe that spots the traveller raises `pack.alertT = 3.2` (alarm shared by the pack, decays in `updatePackAnchor`); neutral sellswords ignore a traveller passing at 13 m and rouse when approached to arm's reach. Minimap: neutral foes `#ffc46b`, travelling companies pale-blue `#a9e4ff`.
- **Verification:** `node tests/encounters.test.cjs` → PASS, 14 checks (plans, routes, formation, senses, hygiene). `tools/encounter-check.cjs 8823` (fresh save, text-only) → **RESULT fails=0**, 15 checks: deterministic capped plans over 49 chunks (15 groups: bandits 5, adventurers 2, traveller 3, sellswords 2, merchant 3); 7 companies / 14 travellers / 3 pack horses spawn in formation (nobody flung across the world); every leader keeps to its road sample centreline (max perpendicular 0.06 m) and walks a real multi-waypoint route (lane 9, home roads 21); a company advances 7.54 m with both followers advancing 7.51 m (max spread 6.15 m); route is walked leg by leg and a paused company wakes; a company on the **global link "the Stony March" near Old Valeelcroft** has a 172-waypoint route, advances 9 m along the link with both members (spread ≤ 2.68 m) staying on the carriageway; a hostile band detects the traveller 6.3 m ahead at 0° with clear LOS (state `chase`, alert 3.03); it stays unseen at 180° over 8 samples; a wall blocks LOS across 6 m while open ground beside stays visible; neutral sellswords stay `wander` at 13.3 m and rouse when approached; 9 foes, 0 lone wanderers; 0 page/console/network errors, elapsed 7.7 s.
- **Notes:** no new visible strings were added by this commit (i18n keys unchanged, `tests/i18n.test.cjs` PASS). `src/physics.js` (World chat #2's uncommitted `abandoned`/`doorInfo`/`src/indoors.js`) was not staged or modified by this commit.

### Second list §4 — no flight altitude ceiling, altitude-aware far streaming (2026-12-16; `src/physics.js` flight branch, `src/renderer.js` `update`, `tests/physics.test.cjs`, `tools/flight-alt.cjs`)

- **Physics:** removed the `ceilY = Math.max(ground, waterFloor) + 36` clamp from the `if (fly)` branch of `Controller` (`src/physics.js` ~line 613). While flight is active the traveller still never sinks below `max(ground, waterLevel + 0.05)`, still hovers with no vertical input, still climbs at `climbSpeed` (5.6 m/s from `updateMovement`) and dives with Ctrl/C; there is now no upper bound in physics. Flight is still the Wind Flight working (14 s, 12 mana, upkeep 2.4/s), and `startFlight` still toggles off if already flying, so altitude is bounded only by the working's duration/mana — cast it again while falling to start a fresh climb from the current height.
- **Streaming:** `renderer.update(dt, focus)` now passes a `farRadius` to `world.update(x, z, radius, farRadius)` when the focus is above ground: `base = max(radius + 2, 4)` plus `min(8, floor((AGL - 24) / 32))` low-detail ring chunks (AGL = `focus.y - world.height(x, z)`). Full-detail near chunks stay at the walking 5×5 (25 chunks, 64 m each); on the ground `farRadius` is undefined so the ring is the baseline 56 far chunks (9×9 minus near); at 62 m AGL it is 96 (11×11−25), at 107 m AGL 144 (13×13−25). `world.update`/`addFar` already handle arbitrary `farRadius` and the torus wrap; no `src/world.js` change was needed. `streamNow()` passes `S.player.position` (with `y`), so teleports also get the altitude rule. `tests/physics.test.cjs` flight section now asserts 10 s + 5 s of climbing passes the old cap (y ≈ 58.5 → ~86 m) and keeps rising, then that letting the working lapse lands the traveller.
- **Verification:** `node tests/physics.test.cjs` PASS (all 19 suites that do not belong to World chat #2's in-flight WIP pass; `tests/settlements.test.cjs` is red on their uncommitted `src/settlements.js`). `tools/flight-alt.cjs 8823` (fresh save, real Space/C keys, real `vaelwyn.cast('flight')`, text-only) → **RESULT fails=0**: baseline 25 near / 56 far chunks at AGL 0; holding Space climbed to **62.6 m AGL** while the flight was still active (t 13.8 → expired ~14 s later) with no stop or clip at 36 m; releasing Space hovered (63.55 → 64.0 m); holding C dived to 44.8 m; at 62.6 m AGL the far ring was 96 chunks (near still 25, 531 streamed objects); the working lapsed at 43.9 m AGL with the player airborne; a second `cast('flight')` 200 ms later started a fresh flight at 39.0 m AGL and climbed to **106.8 m AGL** (peak 2 = peak 1 + 44 m) with 144 far chunks (13×13−25, near 25, fps 56); ending flight (recast) dropped the player to ground (AGL 0, grounded) and the far ring returned to 56. 0 page/console errors. `tests/settlements.test.cjs`, `src/world.js`, `src/settlements.js` untouched by this commit.

### Second list §6/§8 — rotating centred minimap + full-screen continent map (2026-12-16; `src/mapui.js` new, `src/game.js` map section, `index.html`, `src/i18n.js`, `tests/mapui.test.cjs`, `tools/map-check.cjs`)

- **New engine-free module `src/mapui.js`** (loaded before `game` in `index.html`): minimap rotation `rotOffset`/`unrotOffset` and `compassScreen`; custom markers (`addMarker`/`renameMarker`/`removeMarker`/`findMarker`/`nearestMarker`, names trimmed to 36 chars, max 80 markers, `sanitizeMarkers` for saves); reveal rule `placeKnown(place, explorationKnown)` — `isMajor(kind)` (`city`, `home`) is always known, everything else needs exploration/chart/atlas; view clamping (`clampScale`, `clampCenter`), zoom-about-cursor (`zoomAt`); greedy label placement (`layoutLabels`, candidate sides right/left/above/below, forced labels take the least-crowded side); `serializeTarget`/`sanitizeTarget` for the destination.
- **Minimap (§6):** the player is at the centre with the arrow fixed pointing up; terrain samples, great roads, river, bridge, town disc, continental road bed, buildings, landmarks, custom markers, enemies and the compass ring are all rotated by `S.yaw` (`VaelwynMap.rotOffset`), lighting stays world-fixed. Compass N/E/S/W sit on the ring (N has a dark disc); a selected destination is ringed where it stands or pinned as a rim arrow inside the ring (never under the compass discs; scaled for the small phone minimap). `#navChip` under the HUD shows `arrow name · distance` (8-way arrow, wrapped distance).
- **Continent map (§8):** `#map` is now full-viewport flex (`#map{left:0;top:0;width:100vw;height:100vh}`), `#worldMap` fills its wrap and resizes its bitmap on window resize; `togglePanel('map')` resets `S.mapView` so it opens centred on the traveller at readable zoom. `S.mapView = { cont, x, z, scale }` (px per metre, clamped `[fit×0.98, 1.4]`); `drawWorldMap` draws only the traveller's continent (`continentBase` paints every atlas pixel not owned by that continent as open sea, `fineCont` from `geo.landness`), torus tiles around the view centre, fog from `ex.atlas || ex.explored || ex.charts`; canvas is `W×H` in device-independent px read from its CSS box. Wheel zooms about the cursor (factor `exp(-dy×0.0015)` clamped 0.55–1.8), pointer drag pans (view centre moves `-dx/scale`), click picks the nearest known site/custom marker within 20 px as destination, double-click or right-click plants a marker there.
- **Reveal rules:** `mapAtlasData` no longer filters or unlocks anything; `drawWorldMap` uses `Exploration.known(ex, m, discovered)` then `VaelwynMap.placeKnown` — major cities/home show their wall-ring + keep icon + label from the start even when undiscovered, **without** touching `discovered`/`waypoints`, so `fastTravelTo` still refuses unkindled waypoints; towns, villages, hamlets, abandoned kinds, inns and ruins stay hidden (and north-starved: unvisited sites known only via chart/atlas/walked cell draw as a quiet dot, label only when visited/kindled/selected). `siteList` kinds now include `abandoned city` and `abandoned hamlet` from `st.kind`; `mapSiteColour` colours `/^ruin|^abandoned/` violet, hamlet/village green, towns/cities/home gold.
- **Custom markers + navigation:** `S.customMarkers` (`{id:'m1'.., x, z, name}`) and `S.navTarget` (`{kind:'custom'|'site', id}`) are saved in `persist()` (`customMarkers`, `navTarget` sanitised) and restored on load; side panel `#mapMarkers` lists the destination line with distance, a rename input per marker (`change` → `renameCustomMarker`), steer/clear toggle, remove, and "Plant marker at centre"; legend gained city + marker entries. Selected target ringed on the map, ringed/pinned on the minimap, and shown in `#navChip`; `navTargetPos` falls back to `mapAtlas.markers` for sites outside the streamed area.
- **Sidebar:** `#mapSideBtn` toggles `#map.sideCollapsed` (label Hide/Show side panel), map canvas takes the freed width; on ≤700 px the panel stacks below the map. New i18n keys (EN + PT): `panel.map.zoomHint/subCont/hideSide/showSide/markers/markersHint/markerDefault/markerName/markerSteer/markerRemove/markerCenter/noMarkers/selected/selectedHere/clearTarget/nothingSelected/legendCity/legendMarker`, `hud.nav`, `hud.navHere`.
- **Label overlap:** all map labels (major cities, visited sites, kindled waypoints, custom markers, selected) are measured and placed by `VaelwynMap.layoutLabels` against icon boxes (`blocked`), other labels (padding 2 px) and the canvas edge; a label that finds no free side is dropped unless forced (selected marker, top priority).
- **Progressive site scan:** `geo.siteInCell` over the 128×128 lattice costs ~1.25 s cold, so `mapAtlasData` starts with the home marker and `scanSites(budgetMs)` appends rows in slices (10 ms on open, 12 ms per tick while the map is open, repainting each slice, side panel rebuilt when done); `finishSiteScan()` completes synchronously for `fastTravelTo`/`mapInfo`. Open time measured 2.1 s → 0.9 s (`openMs` probe).
- **Verification:** `node tests/mapui.test.cjs` → 11 checks passed (forward always maps to screen up for 7 yaws; inverse; compass N/E/S/W at 0/90/270 and ring/opposite for 4 yaws; markers add/rename/remove/limits/sanitise; nearest with wrapped distance; major-city reveal matrix; scale/centre clamp; zoom anchor; label layout with 30 clustered sites + blocked icons + forced labels + edge; target persistence; engine-free + load order). All 19 other suites pass except `tests/settlements.test.cjs` which is red on World chat #2's uncommitted `src/settlements.js` WIP (abandoned_hamlet residential 4 outside 5–15) — not touched here. `tests/i18n.test.cjs` PASS (479 keys EN/PT). `tools/map-check.cjs 8823` (fresh save, real keys/pointer/wheel, text-only, no screenshots) → **RESULT fails=0**: opens 1280×800 flex with canvas 930×665, centred on traveller (d=0), continent Vaelwyn; 80 major sites shown undiscovered with 0 kindled waypoints and `fastTravel` refused; 8,595 sites in 9 non-major kinds (incl. 1,353 abandoned hamlets, 23 abandoned cities) all hidden until discovered; walking into Stoneinmoor reveals it; buying a chart at a town (coins 999→939) reveals 1,960 continent-0 sites, 0 unlocked, fast travel still refused, 6,573 sites elsewhere stay hidden; canvas 334 colours, 99% land on a charted continent; wheel zoom 0.02048→0.03687 with anchor error 0.33 px; clamps 1.4 max / 0.00788 fit; drag pans exactly (−597, −336) m with `.dragging` set/cleared; double-click plants `m1` within 1.08 px of the clicked pixel and selects it; rename to "Camp by the ford" via the input; destination line "Steering by Camp by the ford · 28.9 km"; sidebar collapses 930→1244 px canvas and reopens; Escape closes; reopening after teleport recentres (d=0) and chip reads "→ Camp by the ford · 28.6 km"; steer toggles target/chip; plant-at-centre places at view centre (err 0); remove deletes and clears target; reload keeps `[Camp by the ford]` + target `m1`; minimap: arrow fill (255,246,220) at centre, 40 m north marker at (91,63) vs expected (92,64) at yaw 0 with compass N at (89,31), at yaw 90 marker (120,91) right of centre and N at (152,89), at yaw 180 marker (92,120) below centre and N at (94,152), rim arrow 28 px at top for a 970 m destination with chip "↑ Marker 1 · 970 m"; 430×840 phone viewport canvas 407×408 stacked over the side panel; 0 page/console errors. TPS/FPS toggle and gameplay untouched.
- **Notes:** the cartographer still only sells at real geography settlements (`Exploration.cartographerAt` needs `site.inhabited && site.safe`; Hollowmere is not a geography site), so charts are bought after reaching a town/city, as before. `src/world.js`, `src/settlements.js`, `src/physics.js` were **not** modified by this commit (World chat #2 editing them concurrently).

### First-person rendering fix (2026-12-16, `src/game.js` FPS sections, `tools/fps-check.cjs`; also commits the World chat #2 walk-cycle/NPC-material hunks in `src/game.js`)

- **Problem:** first person only hid a short list of node names, so running/jumping/flight/cast poses still brought head, face, hair, hood, torso, legs and boots into view, and the held weapon's `_Arms` sleeve contained shoulder triangles weighted to `clavicle_*`/`upperarm_*`/`spine_*`.
- **Fix (no bone scaling, no head movement, no reliance on camera clipping):** `applyOwnerVisibility` in `src/game.js` now uses an exhaustive allow-list in first person: every render node under `S.model` is switched off except filtered arm **twins** plus the hand-mounted weapon. Twins are built once per model by `buildFpsArmTwin`: the original vertex streams are copied (same format/types), only triangles whose three vertices are ≥60% (skin) / ≥50% (sleeves) weighted to arm bones are kept in the index buffer (`skin_body_fps`: `lowerarm|hand|thumb|index|middle|ring|pinky`; `*_Arms`/`*_Arms_Bracer` twins: also `upperarm`), and the twin takes the original's material and `rootBone`, so PlayCanvas's skin-instance cache hands it the same deforming skeleton. `syncFpsMask` flips `model.__fpsHide`; third person switches the untouched originals back on and the twins off, so the full character, its shadows and other characters (NPCs/remote players, never on this path) are unchanged.
- **Also in `src/game.js` (World chat #2, verified with this commit):** `locomotionClip` — default travel uses `Walk_Loop` at `speed/1.6`, Shift uses `Sprint_Loop` at `speed/7.6` (no `Jog_Fwd_Loop`), used by player and viewmodel; `dressRig` tints only `MI_Outfit*` slots so atlas NPCs keep their own textures; `varyUalSkin` gives shared-rig NPCs deterministic skin/eye tones; `attachRig` calls `attachCharMaterials` for shared-rig NPCs; `spawnChunkLife` treats the home Hollowmere marker (no `safe` flag) as inhabited so the town streams its residents; tests `tests/anim.test.cjs`, `tools/locomotion.cjs`.
- **Verification:** all 19 Node suites PASS. `tools/fps-check.cjs 8823` (fresh save, real keys, text-only — no screenshots) → RESULT fails=0: FPS enabled nodes are exactly `skin_body_fps`, `Male_Ranger_Arms_fps`, `Male_Ranger_Arms_Bracer_fps`; the skin twin has 818 of 6666 triangles (all vertices ≥60% forearm/hand/finger, max bind-pose Y 1.503 m vs neck floor 1.535 m); the worn sleeve twins 998/1238 and 6616/6616 triangles (0 non-arm vertices); TPS restores `skin_body`, `_Arms`, `_Body`, `_Legs`, `_Feet_*`, hair, eyes; allow-list held across idle, walk (4.9 m/s), sprint (8.2 m/s), jump (apex +1.26 m), backpedal/strafe, flight (0.43 → 8.15 m climb and landing), F-key melee, ember spellcast, equipped sword attack and live V toggles while running/attacking; 10 townsfolk streamed with full models (prefect rig 8 render nodes on, no twins). `GENDER=female` run → RESULT fails=0 too: FPS enabled nodes exactly `skin_body_fps`, `Female_Ranger_Arms_fps`, `Female_Ranger_Arms_Bracer_fps`; skin twin 592 of 6442 triangles (max Y 1.440 m vs neck floor 1.486 m), sleeve twins 922/1052 and 3636/3636 triangles, 0 non-arm vertices; full walk/run/jump/flight/attack/cast/V-toggle matrix passed.\n
### World update W3 — intact fortifications (2026-12-16, `src/settlements.js`, `src/wallmesh.js`, `src/textures.js`, `src/renderer.js`, `src/physics.js`, `src/life.js`, `index.html`, `tests/settlements.test.cjs`, `tests/dressing.test.cjs`, `tests/fortifications.test.cjs`, `tools/fort-check.cjs`)

- **Intact masonry, no damaged dungeon walls in inhabited sites:** towns and cities now emit `kind: 'wall'` objects (`asset: 'rov_wall'` / `'rov_gate'`, `wall: 'stone'`, `wallClass`) from `stoneRing()` in `src/settlements.js`; `kk_wall_broken/cracked/half` stay reserved for ruins, `abandoned_*` and dungeon debris. `WALLS` = town (7.0 m body, 1.4 m thick, 0.85 m merlons, 5.6 m segments), city outer (11.4 m, 2.0 m, 1.0 m, 6.4 m), city inner (7.8 m), city dividers (6.8 m, no gatehouses, ends buried in both rings). Jump apex is 1.53 m, so no town/city ring can be jumped; wind flight above the crest still crosses. Gatehouses: `height ≈ +1.1 m`, `clearance` 4.8–5.8 m, solid piers (`pier` 1.45–2.1 m) flank a clear opening (`openHalf` 3.65–3.95 m, lane half-widths 2.9–3.2 m) with segmental arch, impost, plinth, cornice and crenellations; two `sw_watchtower` props flank each outer gate, siege launcher + bricks beside it. Villages keep low `sw_fence` boundaries.
- **Original procedural mesh + texture:** `src/wallmesh.js` is engine-free (`build(objects, ox, oz)` → `{ byClass: { town|city|inner|divide }, batches, count }`, positions/normals/uvs/uint8 colours/indices, chunk-local metres, UV = metres / `TILE` 2.4 m so texel density is uniform; piece-hash brightness × height shading in vertex colour). `src/textures.js` adds `ashlarPixels(size)` / `ashlar(pc, device)` — deterministic 4-course wrapping ashlar, recessed mortar joints, mid-light neutral so the material tint decides hue. `src/renderer.js` builds the ashlar texture once in `makeMaterials`, four tinted lit materials (`town` warm sandstone `[0.98,0.91,0.8]`, `city` cool granite `[0.8,0.84,0.9]`, `inner` `[0.92,0.88,0.82]`, `divide` `[0.9,0.83,0.74]`, `vertexColor: true`), and `buildChunkWalls` adds one merged mesh entity per wall class per chunk on a group positioned at `(chunk.x0, 0, chunk.z0)` (the first browser run caught the missing group offset: physics was right, the mesh was drawn at the origin). `index.html` loads `wallmesh` before `renderer`. No new assets or downloads.
- **Colliders:** `collidersFor` in `src/physics.js` gained the `kind === 'wall'` branch: straight walls one box (`halfW len/2+0.16`, `halfD thickness/2`, `base y−embed`, `top y+height+merlon`), gatehouses three boxes (`:piera` / `:pierb` solid piers to the battlements outside the opening, `:arch` lintel from `y+clearance` up). All rotated prop/ruin box colliders now use `yaw = −rotation`, matching the renderer's Y rotation and the `cos(−yaw)` in `collideCircleBox` / `pointBlocked` (the 45° probe at (1.2, −1.2) hits, its mirror misses); house colliders were already negated. `tests/fortifications.test.cjs` audits every prop box in a town/city against the renderer tangent.
- **NPC tints (`src/life.js`):** `NPC_ROLES` whole-model tints are now `null`; roles read by model, bank, scale, silhouette and activity, so imported NPC atlases keep real skin and cloth tones (material handling itself belongs to the rig/NPC chat in `src/game.js`).
- **Node verification:** `tests/fortifications.test.cjs` PASS — mesh bounds/UV density/battlements per piece, gate arch underside ≥ clearance + 0.1 m with solid piers and curved apex, collider yaw audit, 720-ray ring coverage (town 21 clear + 693 blocked, city outer 12 + 700, inner 28 + 684, zero gaps, zero wrongly blocked gate rays, full collider set check), `Controller` walks/sprints at non-cardinal angles from both sides blocked at the ring, ramp/sprint gate passage in both directions, sprint-jumping cannot cross, low flight is stopped by masonry while flight above the crest crosses, chunk-boundary joints covered from both sides, torus seam gate pass + blocked 37° approaches. `settlements.test.cjs` and `dressing.test.cjs` updated (one gatehouse + two towers + launcher per town gate, 8 gatehouses/16 towers in a city, procedural masonry wiring, no `kk_wall_*` in inhabited sites). Full suite 18/18.
- **Browser verification (`tools/fort-check.cjs 8823`, fresh save, real keyboard/controller):** RESULT fails=0 (54 checks, 0 page/console errors, 4 benign aborted audio request log lines). Seed sites North Bramelmark (town, 1 gate dir 0, ring 114.4 m) and Grey Highcrowngate (city, outer ring 200.0 m / 11.4 m high, inner 106.4 m, gates dir 0). Walks/sprints at −70°, −50°, −24°, 74° (town) and −68°, −26°, 68° (city outer), −20° (inner) stop at the wall face from outside and inside; sprint-jump apex 1.34 m vs 7.85 m crest; town gate, city outer gate and city inner gate pass walking in and sprinting out; no `kk_wall_*` streamed in either footprint; masonry entities carry the ashlar map and their class tint with mesh centres at the settlement. Screenshots `shots/fort-town-wall.png`, `fort-town-gate.png`, `fort-town-gate-inside.png`, `fort-city-gate.png`, `fort-city-inner-gate.png` inspected: intact coursed sandstone town wall with crenellations, arched gatehouse between two wooden watchtowers with the street visible through the opening.
- **Notes:** headless Chrome ran at ~10 fps here and the game clamps `dt` to 0.05 s, so `fort-check.cjs` ends walks on settle/threshold rather than fixed durations and picks approach angles where streamed colliders confirm the corridor to the wall is free of houses/lamps/trees. `sw_watchtower` at gate sides is not meant as a tower stair; no ladder/rope asset is placed on the curtain walls.

### World update W2 — settlements builder and life plans (2026-12-16, `src/settlements.js`, `src/life.js`, `src/world.js`, `tests/settlements.test.cjs`, `tests/life.test.cjs`)

- **Residential layout:** the old lane-row offsets are replaced by a staggered lattice (`LAYOUT` per kind: pitch, shelf edge, lane clearance, wall fraction) that fills circular sites from the green out to the wall/shelf edge. Every lattice house is 5.2–6.3 x 4.4–5.05 m facing +z (front steps 0.76 m) so rows never collide; `want` is drawn deterministically inside `RESIDENTIAL[kind]` and clamped to available plots. Public buildings (town prefecture, city castle keep) are extra and carry `residential: false`; village/hamlet chiefs' houses are homes and count. Residential plots are counted as houses + fallen plaster shells in abandoned sites.
- **Kinds:** `hamlet` and `abandoned_hamlet` (5–15 homes, 0.94 R shelf edge, no walls/watchtower/waypoint, one small stall, hay/coop dressing), `abandoned_city` now builds the full city plan (outer 0.94 R + inner 0.5 R broken walls, 1,000–1,300 residential plots, ruins + damaged houses, chapel/shrine, chest) instead of falling through as a village.
- **Town gates:** `townGateDirs(seed)` picks 1–3 gated lane mouths; the wall ring only opens at gated mouths, each gate gets one watchtower + siege launcher + bricks (city outer ring keeps 4 gates, inner ring + castle towers unchanged).
- **Landmarks:** barn/windmill spots are reserved before house plots (`LANDMARKS`: barn 6.4 m, windmill 5.2 m centre exclusion) for village/town/city, then placed at the reserved spot; hamlets fit barn/windmill into leftover gaps. Landmarks avoid city wall corridors; hedges keep 4.2 m from plot centres; village field keep/dressing uses the same reserved fields.
- **Site reach (world.js):** `chunkData` now asks `sitesNear(mid, 150)` (was 130 — smaller than the 212 m city radius, so outer city chunks were missing) and matches the ~100 m harbour reach; `lanesForChunk` uses 60; `wildBlocked` keeps scatter out of every site footprint (trees no longer grow through abandoned houses); `siteMarker` carries `residential` and `seed`.
- **Life plans:** `planSettlement` has a `hamlet` cast (chief, 2 farmers, villagers, optional merchant/adventurer, cow/sheep/pig/goat/rooster on the lane verges, dog, optional horse), no guards/prefect; abandoned kinds unchanged (empty). `spawnChunkLife` in shared `src/game.js` still only spawns `village/town/city/inn` — queued for the rig chat's shared-file handoff.
- **Verification:** `node tests/settlements.test.cjs` (hamlet rules, residential bands for every kind on sampled sites, no house overlap with entry steps, 1–3 gates on every town with matching launchers, abandoned hamlet/city) and `node tests/life.test.cjs` (hamlet cast/livestock, abandoned hamlet/city empty) pass; full Node suite 17/17 (`for t in tests/*.test.cjs; do node "$t"; done`). Seed sweep outside the test window: 482 random cells / 515 local-window sites across all eight residential kinds — 0 band violations; city build 1–8 ms, 1,000–2,100 objects. Browser playtest of cities/hamlets pending shared-file integration.

### World update W1 — geography (2026-12-16, `src/geography.js`, `tools/world-map.cjs`, `tests/geography.test.cjs`, `docs/maps/`)

### World update W1 — geography (2026-12-16, `src/geography.js`, `tools/world-map.cjs`, `tests/geography.test.cjs`, `docs/maps/`)

- **Continents (seed 14281 unchanged):** Vaelwyn irregular fertile mainland (home), Duskthys elongated forest/mountain ridge (`stretch 1.52 x 0.72`, long axis aimed through the world centre), Ornion cold rugged fjord realm (seeded inlets, snow/highland climate), Nymlune warm crescent (off-centre bay cut from the disc, warm/dry lobe), Nyxdrakor jagged volcanic Demon Realm (`demonIndex`, jagged harmonic outline, demon biome, `demonModifiers` unchanged: health 2.2, damage 1.8, speed 1.35, detection 1.8, spawnDensity 2.4, aggression 1.6, magic 1.7).
- **Islands pruned:** the archipelago island field (`islandField`) is gated by a slow sea mask and only opens beyond `0.60`; on a 220 x 220 land sample the torus now has 99 land components (62 under 10 km², 1,990 km² of island land) versus 1,589 components (1,043 tiny, ~6,270 km² island land) before — >90% fewer small islands, five continents 2,553–3,612 km² each, 34.2% land, open ocean at points far from any continent.
- **Settlement lattice:** new kinds `hamlet` (r 26, 5–15 homes) and `abandoned_city` (r 190, 1,000–1,300) plus enlarged radii: village 62 (50–100 homes), town 128 (300–500), city 212 (1,000–1,500); `RESIDENTIAL` exported; jitter keeps every site inside its 1024 m cell (min edge gap observed 252 m). Demon Realm sites are only ruins/abandoned kinds. `nearestLand(x, z, margin)` now searches up to ~15 km (120 rings of 128 m, refined at 24 m) and returns `null` cleanly if no land is found — ready for save migration.
- **Unique stable names:** each name space (rural / city / ruin / inn) renders all table combinations, drops invalid or doubled-syllable entries, shuffles once with a fixed seed, and assigns cell index `k` directly; spaces are built in order with a shared `taken` set (`Hollowmere` reserved). Full 48,400-cell lattice: 8,594 sites, 8,594 distinct names, zero duplicates (was 1,758 sites / 1,547 names with duplicates). Tables expanded (CITY_A 32, CITY_B 20, CITY_C 20 distinct, CITY_PRE 16, PLACE_TAGS 45) so every space exceeds the lattice size and the builder throws if it ever does not.
- **Map export:** `node tools/world-map.cjs [out.png] [--seed 14281] [--size 1024]` renders biome colours, bathymetry, hillshade, snow caps, site dots by kind, Hollowmere and continent labels from the real generator with no external dependencies; committed `docs/maps/vaelwyn-seed-14281.png` (1024², land 34.2%, 8,594 sites).
- **Verification:** `node tests/geography.test.cjs` — PASS 13 checks (1.7 s): torus constants/wrap, continent archetypes, Vaelwyn/Hollowmere spawn, outer realm climate/biomes, island pruning, seam continuity (landness jump < 1e-3, height < 0.05), home clearance, full-lattice names/kinds/bands/safe flags, separation, Demon Realm, climate coherence, `nearestLand`, PNG tool. All other 16 Node suites still pass (`for t in tests/*.test.cjs; do node "$t"; done`).
- **Pending / coordinated next:** settlement builder (`src/settlements.js`, `src/life.js`) must be upgraded to honour the new radii, house counts and `hamlet`/`abandoned_city` kinds, and town walls changed to 1–3 gates (existing `tests/settlements.test.cjs` and `tests/dressing.test.cjs` currently encode the old 4-gate town). Shared `src/game.js` still needs: hamlet population spawn (currently only village/town/city/inn), save migration via `G.nearestLand` when a saved position is now ocean, and the new kinds in map/labels. Shared-file editing waits for the rig chat to finish its `src/game.js`/`src/physics.js`/`src/progression.js` edits (see `NEXT-CHARACTER-RIG.md`).


### Asset integration batch — 42 ArtStation downloads (2026-12-16, local preview only)

- **Catalogue** (`src/asset-catalog.js`, generated by `tools/build-catalog.py`;
  loaded by `index.html` as `window.VaelwynAssetCatalog`; full local index in
  git-ignored `test-assets/catalog.json`): 42 extracted packs + link-only `nJzW`
  = 66 entries, 550 indexed files, every pack keyed by the 5-char ArtStation id
  with source URL, licence, category, sample reality, archive names, mesh /
  texture / rig paths and state. States: 42 `preview`, 8 `pending-poly`,
  6 `pending-materials`, 5 `unavailable-tool` (CLO/MD `.zprj` only: `5N3vv`,
  `jjq6r`, `Jwz1W`, `ov1np`, `w2gdk` zprj), 2 `pending-textures`, 1 `pending-rig`,
  1 `unavailable-source` (`nJzW` Drive link, not followed), 1 `duplicate`
  (`women-basic` = `basic-clothes`); 18 offered packs never downloaded.
  Registered: starter-only tiers (peasant/ranger; merchant, guard, mage, noble,
  royal locked), `NPC_OUTFIT_POOLS` per role, `FIT_STATES`.
- **Licence**: every pack is `unverified` (free library offer, no redistribution
  grant on record) → local-only in `test-assets/`; nothing added to `assets/`,
  `dist/` or `gh-pages`; this batch was not published. Originals untouched.
- **Conversion** (`tools/import-library.py` + `tools/glbtool.py`, assimp 6.0.6):
  29 new textured/fallback GLBs in `test-assets/lab/` + 13 earlier candidates =
  42 previews; tri counts kept (no decimation), albedo ≤1024 JPEG, normal ≤512.
  No Blender; `.zprj/.zpac/.sbsar/.spsm` are not converted.
- **Fitting** (`fitState`): 13 `rigid-attach` candidates (hat `00lM3`,
  headbands `2Neol`/`xkxdO`, necklaces `502xW`, cloaks `w2gdk`/`wyaMB`/`cape-23`,
  pants `VRW9B`, shoes `agerN`) tried on the male and female traveller at true
  scale in the local Test Bench (also checked at 1.08 male and 0.88 female:
  the piece follows character height) — standing fit/length check only, no
  skin weights. `pending-skinning`: T-pose tops/armour (`drxqk`, `9V0nx`, `wj95g`,
  `tunic`, `women-38/43`, bra). `pending-fit`: coiled belts (`W8eJg`, `kVmYz`
  lie coiled, not a waist loop), T-pose pairs (`Xk927` bracers, socks, leg
  warmers), oversized unwrapped scarves (`AYnM2` 1.8–2.9 m across), group rows
  (rings, bags, `women-81`). `prop`: breads, spears, staff, shields, rigs.
- **Test Bench** (`src/testbench.js`, `tools/asset-lab.html`): Assets tab has
  category chips (18 categories incl. food/weapon/shield/rig), a **Pending**
  toggle listing all 23 pending/unavailable entries with state + reason (never
  loads them), a **Try on** toggle for the 13 rigid-attach pieces (follows the
  bone as the traveller animates), and fit/pack/tier/licence lines in the
  status readout. Asset Lab renders normal maps and colour fallbacks too.
- **Checks**: new `tests/catalog.test.cjs`; all 16 `tests/*.test.cjs` pass
  (i18n 459 keys). Bench probe: all 42 candidates load, 0 console/page errors;
  filters (`food` → 4 breads), pending list (23), try-on for rigid + pending
  fallback, look/save state unchanged. `tools/wardrobe.cjs` fails=0 /
  ERRORS none, `tools/ui.cjs` ok, `tools/playtest.cjs` PASS, Asset Lab 43
  buttons with items rendering and no page errors.
- **Still pending**: licence verification before any public runtime use;
  weighted skinning for T-pose garments, uncoiling belts, splitting pair/group
  meshes, re-fitting `AYnM2` scarves; CLO/MD for zprj-only packs; Substance for
  `.sbsar`/`.spsm`; `qNqe` not downloaded. Live integration is local Test Bench
  try-on + catalogue registration only.

- **Autosave feedback** (`index.html`, `src/game.js`, `src/i18n.js`):
  - `#saveChip` (`role="status" aria-live="polite"`, `<span data-i18n="hud.saved">`) sits inside `#mapBox` under the place name; CSS fades/slides it in with a gold dot.
  - `persist()` now returns `true`/`false` and stamps `S.savedAt`; `markSaved()` shows the chip for 1.7 s; `saveWorld()` and the 15 s tick autosave (`if (persist()) markSaved()`) both trigger it. Removed the redundant 20 s `S.saveT` block in `tick`. i18n `hud.saved` = `Saved` / `Salvo` (459 keys EN+PT).
  - Probe (headless, local): forcing `S._saveT = 14.7` → chip `.on` after ~0.37 s, `localStorage['vaelwyn.save.v1']` present, `S.savedAt` set, `#saveChip` opacity transitions, chip off again after 2 s.
- **TPS camera vs house walls/roofs** (`src/physics.js`, `src/game.js`):
  - `houseLayout` marks wall boxes (`add(..., wall)`), `collidersFor` gives walls `camTop = o.y + 6.4 * L.storeys * S` so the roof volume over the wall line is solid for the camera; `camBlocked` uses `camTop` and a 0.24 m padding.
  - `updateCamera` (TPS) marches 24 steps from the eye, stops a real 0.46 m stand-off before the first hit (terrain clearance 0.32 m), snaps in when blocked and eases back out at 1.6/s, and hides the traveller body when the camera is closer than 0.95 m.
  - Probe standing with the back to a Hollowmere house wall (`house-12-w0`) at pitch −30/−18/0/+14: camera stayed outside every collider (`insideCollider: null`), body hidden; open field: `cf 1`, 4.42 m from the eye, body visible. (The first probe showed the old 0.34 m minimum kept the camera inside the wall when the wall was right behind the head — that is what the stand-off fixes.)
- **Lighter medium shadows** (`src/game.js`):
  - New shared `applyRenderQuality()` (used by boot and `applySettings()`): High (quality 2 + shadows 2) keeps 2 cascades @ 100 m / 2048; Medium uses 1 cascade @ 70 m / 2048; Low uses 1024 @ 55 m, 1 cascade.
  - Headless SwiftShader, 1280×760: town medium 2220 draws / 40 fps vs town high 3601 draws / 21 fps (before this change medium was 3113 draws / 29 fps); town low 2220 / 43; spawn medium 1133 / 41, high 1641 / 40, low 1104 / 60. Shadows-off in town: 1327 draws / 50 fps.
- **Test Bench + Asset Lab** (`src/testbench.js`, `tools/asset-lab.html`, `index.html`, git-ignored `test-assets/`):
  - `?test=1` on localhost/127.0.0.1 arms the bench (`T` opens it; `window.vaelwynTestBench` hooks for probes). Spells tab lists all 15 base spells with **Cycle all**, **Slow ×0.35** (`S.testSlow`, scales `tick`), and a live readout of id / clip / style / hands / gesture(s) / phase / progress / prep-release-recover / orbs / intensity. Assets tab loads `test-assets/lab/manifest.json` and previews candidates in front of the camera or beside the traveller at true scale (albedo sRGB + normal map linear; fixed the normal map rendering the tunic black).
  - Probe: 15 spell buttons, Fireball readout `Spell_Simple_Enter · bare · 2H · gather_hurl · prep 7% · dur 1.20 s (0.48 / 0.24 / 0.28)`, orbs 1; cycle advanced fireball → gust → frostshard → stoneskin in 9 s; `Slow` reset to 1. Asset measurements: tunic 1.01 × 0.82 × 0.36 m / 68,535 tris, wooden staff 0.19 × 1.65 × 0.09 m / 152 tris (textures carved from the FBX's three embedded 1024² PNGs and rendering as wood), spear-3 0.08 × 2.01 × 0.05 m / 1,724 tris, spear-4 0.08 × 1.74 × 0.02 m / 4,112 tris, shield-5 0.83 × 0.83 × 0.18 m / 44,704 tris, shield-9 0.89 × 0.89 × 0.19 m / 45,152 tris, cape 0.38 × 1.23 × 0.41 m / 49,928 tris; beside placement 1.05 m right / 0.8 m ahead of the traveller. 0 console/page errors.
  - New asset review results, licence blocker and verdicts: `docs/new-assets-audit.md` §7; nothing from this batch was added to `assets/`, `dist/` or `gh-pages`.
  - Spell audition through the bench (TPS, screenshot-aware probe): every sampled base spell reports its own gesture and full `prep+release+recover = 1` — ember `snap` (0.3 s), gust `wide_sweep`, frostshard `draw_thrust` (OverhandThrow), stoneskin `brace_slam`, growth `earth_bloom` (Farm_PlantSeed), vinebind `whip_bind`, gleam `raise_lantern`, runeward `trace_ward`, blink `phase_snap`, judradjim `storm_cross`, jilwer `swift_stride`, zoltraak `pierce_point` (0.8 s), vollzanbel `hellfire_sweep` (1.5 s), flight `lift_soar` (1.0 s) — 15 distinct gestures across the 15 base spells (fireball `gather_hurl` came from the earlier bench read and its `m8-cast-fireball.png` frame); FPS spot-checks reproduce zoltraak `pierce_point` and flight `lift_soar` through all three phases. Screenshots: `shots/m8-cast-*.png`. (The probe's own screenshot call outlasts the shortest casts, so four TPS rows lost their post-cast readout; the frames themselves are mid-cast and correct.)
- **Verification**:
  - All 15 `tests/*.test.cjs` pass (i18n 459 keys).
  - `tools/ui.cjs` ok (title fit, wardrobe, 390×844 phone HUD no overflow); `tools/playtest.cjs` PASS; `tools/wardrobe.cjs` `RESULT fails=0, ERRORS none`; `tools/street.cjs` ok; `tools/world-check.cjs` `RESULT fails=0` on two consecutive solo runs (a parallel run with `ui.cjs` failed two village-arrival timing checks spuriously; a clean HEAD worktree was also checked and gives fails=0 with the same pre-existing 4 aborted wall/roof request log lines, so the tool's exit code is 1 regardless of fails=0).
  - Published with `node tools/publish.cjs` (598 files, 57.1 MB, 156 GLBs, 38 weapons, 75 audio clips, 39 spell sprites, 284 shared textures; `dist/` has no `tools/` or `test-assets/`). Live probe of `https://solormenezes.github.io/the-roads-of-vaelwyn/index.html?test=1`: cold boot 3.7 s, **0 console/page errors**; Test Bench script loads but stays inert on the public host (`window.vaelwynTestBench` undefined, no bench DOM, `T` opens nothing); `#saveChip` present and lights ~0.5 s after the forced autosave tick with a `player` save stored; Zoltraak casts (`zoltraak · 0.8 s · pierce_point · prep → end`); 25 chunks, medium shadows = 1 cascade. (13 aborted spell-sprite fetches were logged because the probe closes the browser while VFX sprites are still preloading.)

### Earlier verification (Milestone 7 — Frieren-inspired workings incl. Wind Flight, storm element, hotbar paging)

- **New spells + Wind Flight** (`src/magic.js`, `src/physics.js`, `src/game.js`, `src/spellfx.js`, `src/i18n.js`, `index.html`, `tests/magic.test.cjs`, `tests/physics.test.cjs`, `tests/i18n.test.cjs`):
  - New element `storm` (colour `[0.78,0.84,1]`, sfx fallback `wind`) and new form `flight` (priority 2, cost 0.9). Five new base spells (16 total) → 120 combinations, 13 named recipes: `zoltraak` (arcane beam, 18 mana, 44 power, 30 range), `flight` ("Wind Flight": wind/flight, 12 mana, 14 s, `flight:14`), `vollzanbel` (fire cone, 22 mana, 42 power, radius 5.2, range 17, burn), `judradjim` (storm projectile volley 5, chain 2, speed 48, no gravity, 14 power), `jilwer` (wind self, 8 mana, 9 s, `haste:1.6`). New authored recipes: `waldgose` (flight+gust, wind cone, push 9, 4 s), `daosdorg` (flight+vollzanbel, fire cone), `nephtear` (flight+frostshard, water piercing volley 4, pierce 3, speed 40, no gravity), `catastravia` (gleam+fireball, light volley 3, no gravity), `sorganeil` (vinebind+runeward, arcane tether, entangle). Seven generic storm fusions added. `combine()` carries `flight/haste/push/volley/chain/speed/noGravity/pierce/light` from authored recipes, carries `flight/haste/push` via `Math.max` through generic fusions, and `~empowered` doubles flight duration, boosts haste and (for flight spells) duration.
  - `Controller.update` (`src/physics.js`) gains a flight branch driven by `input.fly/ascend/descend/climbSpeed`: no gravity, vertical speed eased to ±`climbSpeed` (default 5.6), horizontal accel 46, floor = max(ground, waterLevel+0.05), ceiling = floor + 36, slope-wall blocking skipped, `grounded/swimming/wading` forced false; leaving flight restores gravity/landing unchanged.
  - `src/game.js`: `S.flight = { t, max, upkeep }` (2.4 mana/s), `S.haste = { t, max, mul }`, reset in new-game reset, `die()`, fast travel, and saved-slot restore; flight toggles on recast (landing), ends on duration/mana expiry, 1.15× air speed while flying; Space climbs / Ctrl or C dives / Shift soars; air hover pose uses `Spell_Simple_Idle_Loop`. Any spell carrying `flight` (recipes or generic fusions) also lifts the caster and plays the wind aura. `launchProjectile` now supports `speed`, `noGravity`, `range`-based lifetime, `pierce`, `chain` (leaps to the nearest unhit foe within 9 m for 60 % damage with a 0.35 s tether flash), `volley` (fan of up to 9 bolts, one shared launch flash), and a per-bolt `uid` so trails don't share a throttle key. `castCone` passes `knock: push*0.22` to `hurtEnemy`. SFX lookups fall back to `ELEMENTS[el].sfx || el` so Storm uses `cast_wind`/`impact_wind`. HUD: `#statusChips` shows Flight/Haste seconds; `refreshHud` signature includes them.
  - Hotbar paging: all 15 base spells + woven slot now populate `S.slots`; `rebuildHotbar` shows ten per page (keys 1–9, 0), `#hotbarPage` button shows `n/pages` and flips on click or `Tab`; `Backquote` still jumps to the woven slot (and therefore its page). Desktop 10 + pager; 390×844 phone 8 + 2 slots over two rows with the pager column, no overflow.
  - `SPELL_GESTURES` adds five unique upper-body gestures (`pierce_point`, `lift_soar`, `hellfire_sweep`, `storm_cross`, `swift_stride`) and `SPELL_ANIMS` five rows (`zoltraak` 0.8 s, `flight` 1.0 s, `vollzanbel` 1.5 s, `judradjim` 1.3 s, `jilwer` 0.5 s; `formFallback.flight`). `src/spellfx.js`: `EL.storm` + `RING_TEX.storm`; signature visuals for Zoltraak (tight muzzle flare + violet/white lance), Judradjim (white-blue dart trail, fork sparks, star-crack impact), Vollzanbel/Daosdorg (rolling hellfire cone with heat rings and smoke), Waldgose (spinning tornado funnel rings), Jilwer (wind ribbons + light runner aura, player-anchored), Wind Flight (lift spiral + `FX.flightWind` per-frame hover/climb/dive rings and gusts).
  - i18n: EN + PT for `toast.flightOn/flightFade/flightLand/haste`, `hud.flight/haste/pagesTitle`, `help.pages/pagesVal/fly/flyUp/flyDown`, `element.storm`, `form.flight`, and spell names/descriptions for all nine new recipes/spells; Help panel rows for hotbar pages and flight controls; README controls/weaving/HUD updated.
- **Verification**:
  - All 15 `tests/*.test.cjs` pass (`magic`: 120 combinations, 16 cast choreographies, flight/haste propagation, 13 named recipes; `physics`: flight climb/hover/travel/dive/ceiling/landing/sea-surface; `i18n`: 458 keys EN+PT; `vfx`: gestures + 39 sprites + casting hooks).
  - Headless Chrome probe (`spells-probe.cjs`, 0 console/page errors): hotbar 15 slots → page 1 (10, `1/2`) / page 2 (5, `2/2`, keys 1–5), `Tab` flips, `3` on page 2 selects Vollzanbel; 10 new/recipe/fusion casts × TPS+FPS all ok with phases `prep → release → recover` and expected gestures/clips. Flight: cast sets 14 s, holding Space 1.5 s climbs 1.68 → 9.33 m (vy 5.6, grounded false), hover+move keeps altitude, `C` dives vy −5.6, recast toggles off and gravity lands (grounded true, chip clears), expiry auto-lands. Haste: chip `≫ Haste 9s`, run speed 9.04 m/s (base 5.2), clears after 9 s. Judradjim volley hit an enemy (28 → 21 hp). Perf while flying ~51 fps headless, 0 errors. Second probe (`spells-visual2-probe.cjs`): screenshots `shots/spellfx2-*.png` inspected for zoltraak, judradjim, vollzanbel, jilwer, waldgose, daosdorg, nephtear, catastravia; combat hits confirmed (vollzanbel kills a 28 hp foe, waldgose 102→72, daosdorg 72→20, nephtear 20→8, catastravia 8→2); zoltraak isolated check 30→6 hp on an archer. Fixed after inspection: volley launch flash now fires once per cast (was one full-screen ring per bolt in FPS) and Zoltraak's muzzle flash/ring shrunk so it no longer domes the first-person view.
  - `tools/ui.cjs` ok (desktop; 390×844 phone HUD no horizontal overflow, hotbar 10 per page in 2 rows + pager); `tools/playtest.cjs` PASS (woven slot 16, active 15 on page 2); `tools/wardrobe.cjs` `RESULT fails=0, ERRORS none`; `tools/street.cjs` ok; `tools/world-check.cjs` `RESULT fails=0` (24/24).
  - Published with `node tools/publish.cjs` (597 files, 57.1 MB, 156 GLBs, 38 weapons, 75 audio clips, 39 spell sprites, 284 shared textures, pushed `gh-pages`). Live probe of `https://solormenezes.github.io/the-roads-of-vaelwyn/`: cold boot ~10.2 s, **0 console/page errors**; hotbar 15 slots, pager `1/2`, `Tab` → page 2 (`2/2`: Zoltraak, Wind Flight, Vollzanbel, Judradjim, Jilwer); Zoltraak/Vollzanbel/Judradjim/Jilwer + `flight+gust`, `flight+vollzanbel`, `flight+frostshard`, `gleam+fireball`, `vinebind+runeward` all cast with the expected gestures and phases; Wind Flight 14 s → climbed 1.68 → 9.19 m (chip `≋ Flight 12s`, grounded false) → recast landed (grounded true, chip cleared); 25 chunks, ~2214 draws (higher while airborne over the meadow). Local storm-fusion probe: all seven storm pairings (`zoltraak/ember/gust/gleam/vinebind/frostshard + judradjim`) plus `flight+zoltraak` cast ok, 0 errors. The 44 aborted requests were in-flight assets cancelled by the intentional cache-busting reload.
  - Open notes: chain-lightning hop damage and Sorganeil's tether damage were not isolated against clustered/standing foes in a probe (logic mirrors existing `castTether`/`hurtEnemy` paths; no errors raised); flight upkeep is partly offset by mana regen out of combat (net ≈ 0.5 mana/s at base regen), the 14 s timer still bounds every flight.

### Earlier verification (Milestone 6 — review fixes, regression suites refreshed, all browser tools green)

- **Streamed chunk lifetime + publish hygiene** (`src/renderer.js`, `src/audio.js`, `tools/publish.cjs`, `tools/optimize-assets.py`, `tests/roads.test.cjs`):
  - `instancedEntity` releases its instancing `pc.VertexBuffer` on entity destroy (PlayCanvas does not free it by default, so chunk streaming leaked VRAM).
  - `scheduleAmbience` guards `document.hidden` when `document` is absent.
  - `publish.cjs` treats `im.bufferView === undefined` as absent (not `0`) and a missing `byteOffset` as aligned.
  - `optimize-assets.py` keys the texture cache by `(sha1, normal, has_alpha)`, writes GLB texture URIs via `os.path.relpath`, and encodes GLBs' textures in a `ThreadPoolExecutor` (≤6 workers) with lock-protected dedupe and atomic file replace, cutting publish time while keeping deterministic output.
- **Procedural settlement names** (`src/geography.js`, `tests/settlements.test.cjs`): removed the duplicate `march` city suffix; `villageName` / `cityName` skip candidates that would end in a repeated syllable (`Hollowhollow`, `Crowncrown`, `Highmarchmarch`); regression scans a 61×61 cell window (>500 named sites).
- **Browser tools refreshed to current UI** (`tools/wardrobe.cjs`, `tools/playtest.cjs`, `tools/world-check.cjs`): 11 weapon categories, `outfit === 'modular'` + `rigParts` assertions, preview weapon without ownership, `vfx` options row; the demon-stat check now derives expected values from `VaelwynLife.ENEMY_TYPES` × difficulty modifiers instead of stale hard-coded numbers.
- **Verification**:
  - All 15 `tests/*.test.cjs` pass.
  - `tools/ui.cjs` ok (desktop + 390×844 phone); `tools/wardrobe.cjs` `RESULT fails=0, ERRORS none`; `tools/playtest.cjs` PASS; `tools/street.cjs` ok; `tools/world-check.cjs` `RESULT fails=0` (24/24).
  - Published with `node tools/publish.cjs` (63 s wall, 597 files, 57.1 MB, 156 GLBs, 433 image slots → 284 shared WebP textures, pushed `gh-pages`). Live probe of `https://solormenezes.github.io/the-roads-of-vaelwyn/`: cold boot + reload ~11.4 s over the network, wardrobe → game, FPS Fireball cast (`dur 1.2`, `gather_hurl`, 1 hand orb mid-cast, clears after), 25 chunks / ~1287 draws, **0 console/page errors**; `shots/live-site.png` inspected. The 43 aborted requests in the probe all came from the intentional reload right after clearing localStorage (in-flight assets cancelled); sample live assets (`assets/chars/male.glb`, `assets/anim/anim.json`, `assets/vfx/flame_01.png`) all return 200.

### Earlier verification (Milestone 5 — unique spell casting animations, gestures, hand energy)

- **Per-spell choreography** (`src/magic.js`, `tests/magic.test.cjs`):
  - Engine-free `SPELL_ANIMS` + `castAnimFor(spell, style)` returns `{ id, dur, prep, release, recover, gesture, secondaryGesture, fused, hands, style, clip, sustained, color }` for all 11 spells: Ember 0.3 s (`snap`), Fireball 1.2 s (`gather_hurl`), Wind Gust 0.7 s (`wide_sweep`), Frost Shard 0.9 s (`draw_thrust`), Stone Skin 1.5 s (`brace_slam`), Flower Growth 1.0 s (`earth_bloom`), Plant Manipulation 1.3 s (`whip_bind`), Gleam 0.6 s (`raise_lantern`), Rune Ward 1.8 s (`trace_ward`), Waystep 1.2 s (`phase_snap`), Flamethrower 1.4 s sustained (`channel_stream`).
  - Fused spells without an authored row derive a blended duration/pose from their two `derivedFrom` parents (`secondaryGesture` drives the off-hand, colour averages the two parent elements); unknown spells fall back by form.
  - Weapon adaptation in `castAnimFor`: wand = 1 hand + 1.18× faster (0.25 s floor for Ember), wizard staff = two-handed, same duration; `weapon` focus = 1 hand.
- **Procedural gestures + hand energy** (`src/game.js`, `tests/vfx.test.cjs`):
  - `SPELL_GESTURES` holds per-gesture prep/release upper-body key poses; `applySpellGesture(model, dt, fps)` layers them after `animStep` on `spine_02/03`, upper/lower arms and hands only, so walking/running legs keep the underlying locomotion clip (upper-body blending). FPS scales the gesture down to a compact wrist-led version so the viewmodel sleeve never fills the frame.
  - `style` scales the arms (bare 1.0, wand right-hand only, wizard staff keeps the staff arm mostly still and works the free hand, martial `weapon`/`fighting_staff` channel through the haft); bare hands open/spread fingers at release via `HAND_GRIPS.open`.
  - `castSpell` stores `S.castAnim` / `S.castStyle` / `S.castT`, plays the choreography clip on the TPS body and FPS viewmodel, scales the existing VFX unchanged, and `updateCastOrbs()` drives two pooled unlit emissive orbs parked on the casting hand(s) (`hand_l` on the mirrored FPS viewmodel, `hand_r` + off-hand in TPS), scaled/coloured by `castEnergyIntensity` and disabled when idle. `window.vaelwyn.castInfo()` reports phase, progress, intensity and active orb count.
  - Fixed pre-existing `ReferenceError`: `acquireWeapon` / `unequipWeapon` called undefined `saveState()`; now `persist()` (guarded by `tests/vfx.test.cjs`).
- **Verification**:
  - All 15 `tests/*.test.cjs` pass (`magic`: 11 cast choreographies + fused blend + wand/staff adaptation; `vfx`: 9 checks incl. gesture table coverage/wiring).
  - Headless Chrome probe (`24/24` casts, 0 console/page errors): all 11 spells + sustained Flamethrower + fused Steam Burst cast in TPS and FPS, phases `prep → release → recover`, orbs appear and clear to 0, cast duration/gesture/clip match `castAnimFor`.
  - Weapon-adapted probe (`6/6`, 0 errors): bare / wand / Ember Torch Staff in TPS + FPS; TPS walking continues during Rune Ward (player advanced 6.2 m while casting, arm gesture active); screenshots `shots/cast-tps-ember.png`, `cast-tps-fireball.png`, `cast-tps-runeward.png`, `cast-fps-ember.png`, `cast-fps-runeward.png`, `cast-style-bare-tps.png`, `cast-style-wand-tps.png`, `cast-style-staff-tps.png`, `cast-style-staff-ward.png`, `cast-style-bare-fps.png`, `cast-style-ward-fps.png`, `cast-style-staff-fps.png`.

### Earlier verification (world map, fog-of-war, cartographer charts, waypoint fast travel, swimming & sea chunk fix)

- **Exploration rules & fog-of-war** (`src/exploration.js`, `tests/exploration.test.cjs`):
  - Engine-free `VaelwynExploration` tracks a 128×128 torus fog grid (`TOUCH_RADIUS = 2`), purse coins (`REWARD_SHADE`, `REWARD_ELITE`), continent charts (`60` crowns) and the Grand Atlas (`180` crowns) sold by cartographers at inhabited safe settlements (`cartographerAt`), kindled waypoints (`kindledWaypoints`), safe landing offsets (`travelSpot`), and save `serialize`/`deserialize`.
- **World map panel & fast travel** (`index.html`, `src/game.js`, `src/i18n.js`):
  - `M` toggles `#map` (640×640 five-continent atlas canvas with live fog overlay, kindled waypoint list with Travel buttons, cartographer chart/atlas purchase controls, purse/progress, legend, full EN/PT translation, and responsive mobile stacking).
  - `refreshLanguageUI()` rebuilds `#map` live on language switch.
  - `fastTravelTo()` checks nearby enemies, streams the destination, uses `player.groundAt(tx, tz)`, resets `swimming`/`wading`/`grounded`/`wasSwimming`, and calls `Exploration.touch()` on arrival.
  - `exploration` state persists in `vaelwyn.save.v1` across reload + Continue.
- **Swimming & near-chunk sea rendering** (`src/physics.js`, `src/game.js`, `src/renderer.js`, `tests/physics.test.cjs`):
  - Deep water (`depth > 1.25 m`) enters `player.swimming` (`floatY = waterLevel - 1.12`, `0.5×` speed, jumping disabled), drives a horizontal swimming pose/bob in TPS and a first-time swimming toast.
  - Fixed `buildChunk` in `src/renderer.js` to call `sea.setPosition(chunk.x0, 0, chunk.z0)` so near-chunk ocean sheets render at the chunk's world coordinates instead of stacking at `(0, y, 0)`.
- **Verification**:
  - All 15 `tests/*.test.cjs` suites pass (`exploration`: 10 checks; `physics`: swimming; `i18n`: 440 EN/PT keys).
  - End-to-end headless Chrome probe (`20/20` PASS, 0 console/page errors): `KeyM` open/close, fog-of-war canvas render, cartographer chart + Grand Atlas purchase, live EN→PT map translation, TPS & FPS swimming (float height, no deep-water jump, ocean surface visually verified in `shots/swim-tps.png` / `shots/swim-fps.png`), fast travel from deep water to solid ground, reload persistence of charts/atlas/explored cells/coins, and 390×844 mobile map layout (`shots/map-mobile.png`, 0 overflow).
  - `tools/ui.cjs` PASS (desktop + mobile); `tools/world-check.cjs` 23/24 PASS (1 pre-existing demon-enemy HP threshold check).

### Earlier verification (wardrobe — afro, FPS/wardrobe weapon mounts, preview server retries)

- **Afro hairstyle** (`src/game.js`, `src/progression.js`, `src/i18n.js`,
  `tests/wardrobe.test.cjs`):
  - No afro mesh ships in the character rigs, so `AFRO_PUFFS`/`afroGeo()`/
    `ensureAfro(entity, app)` generate one low-poly clumped-sphere `pc.Mesh`
    (vertex-coloured, `diffuseVertexColor = true`) parented to the `Head` bone
    as entity `hair_Afro`, created once per rig instance.
  - `HAIR_NODE_NAMES` includes `hair_Afro`; `hairNodeFor` maps
    `afro → hair_Afro`; `hairChoices` lists `[long, buns, parted, short, afro,
    none]`; `sanitiseLook` accepts `hair: 'afro'` for both genders; EN/PT
    labels are `Afro`.
  - `applyHairAndTint(entity, look, app)` takes the app (preview or game),
    hides every hair node, returns early for `ranger_hood` before showing any
    hair or beard, and never shows a beard on the female rig. The afro tints
    through `tintNode` with all eight `TINTS` swatches (verified for male and
    female: `shots/sheet-afrotintM.png`, `shots/afrot-hood.png`); all 8 tint
    colours already existed for every hairstyle.
  - Clothing/hair clipping checked visually: long hair + pauldron (back view),
    beard on peasant male, and afro under the ranger hood show no poke-through.
- **First-person viewmodel mount** (`src/game.js`, `src/progression.js`):
  - Root cause of floating weapons: `Idle_Torch_Loop` raises the **left**
    hand (`hand_l` at camera-space `[-0.2, -0.17, -0.47]`) while weapons were
    mounted on `hand_r` (off-screen). `buildViewModel` now mirrors the root
    (`setLocalScale(-1, 1, 1)`) and sets `model.__weaponHand = 'hand_l'`
    before `mountWeapon`; `mountWeapon` looks up
    `model.__weaponHand || 'hand_r'`. `tests/combat.test.cjs` still passes.
  - `VM_TWEAK` (exported from `src/progression.js`) adds per-category FPS pose
    tweaks applied in `updateViewModel`: `hand` euler delta on the weapon
    hand (axes/hammers `-30°`, polearms `-35°`, staves `-45°`) so long heads
    stay in frame; shields use `mirror: false` (left arm), `hand: [-90, 0,
    180]`, `scale: 0.62` and `off: [0.05, 0.02, 0.05]` so they sit tucked
    lower-left with the boss visible instead of filling the screen. The wrist
    delta multiplies a fresh copy of the animated rotation every frame, and
    weapon-only scale/offset starts from the stored base transform.
  - `WEAPON_MOUNT` gains `rotTps` (body/wardrobe pitch): default `[125, 0, 0]`
    so relaxed-arm weapons stand upright instead of pointing at the camera;
    bows use `rotTps: [-90, 0, 90]` (visible bow arc in the wardrobe while the
    FPS mount stays `[0, -90, -90]`). `weaponFit` exposes `rotTps`, and
    `mountWeapon` selects `fit.rot` on the FPS hand (`__weaponHand ===
    'hand_l'`) and `fit.rotTps` on the body.
  - Stacked knuckle `WEAPON_FIT` lengths corrected to their measured GLB spans
    (`fistweapon_A_stacked` 0.32 → 0.43, target 0.13 → 0.17;
    `fistweapon_B_stacked` 0.52 → 0.69, target 0.21 → 0.28) so their scale is
    honest and they stay readable.
- **Preview server** (`tools/serve.cjs`): directory stream reads could emit
  `ETIMEDOUT` on the slow volume and leave a response hanging (stalling a page
  boot). The handler now reads files through `readFileRetry` (4 attempts, 250
  ms backoff) and serves buffered ranges; restarting the server on 8811 fixed
  the intermittent "NOT READY" probe stalls.
- **Verification**: new `tests/wardrobe.test.cjs` (12 checks: afro accepted
  for both genders, hood guard before hair enable, female beard guard, EN/PT
  label, `VM_TWEAK` coverage/bounds, mirror/scale for shields, `rotTps` on all
  categories, bow mount angle, stacked fist lengths, FPS mirror/left-hand
  wiring, bounded wrist delta). All 15 `tests/*.test.cjs` suites pass. Headless
  probes: `/tmp/probe-fpsall.cjs` + `sheet-fps3a/b.png`, `sheet-fps4.png` (28
  weapons in FPS after the mirror fix), `/tmp/probe-fpsatk.cjs` +
  `sheet-fatk1.png` (swing/cast one-shots read correctly for sword, hammer,
  shield, staff, bow, axe, spear), `/tmp/probe-ward2.cjs` + `sheet-wd3.png`,
  `sheet-wd4.png` (wardrobe/TPS mounts incl. bows and fists),
  `/tmp/probe-afrotint.cjs` + `sheet-afrotintM.png` (8 tints × male/female,
  hood hidden), 0 page errors throughout.

### Earlier verification (settlement dressing — barns, windmills, hedges, siege gates, harbours)

- **Physical combat** (`src/game.js`, `src/spellfx.js`, `tests/combat.test.cjs`,
  `src/i18n.js`, `index.html`, `README.md`):
  - **Rules module**: `src/combat.js` (`window.VaelwynCombat`, loaded before
    `vfx`/`game` in `index.html`) holds the engine-free tables and pure rules:
    `WEAPON_COMBAT`, `WEAPON_COLOURS`, `HITSTOP` (light 0.045 / heavy 0.075 /
    ground 0.025 / max 0.15), `strikeDamage`, `knockbackFor`, `inStrike`
    (reach + facing arc + point-blank), `addTrauma`/`decayTrauma` (cap 1,
    2.1/s) and `shakeOffset` (summed sines, squared trauma, setting-scaled).
    `tests/combat.test.cjs` exercises the rules headlessly; `game.js` only
    wires them to input, animation, audio and the camera.
  - **Weapon archetypes**: `WEAPON_COMBAT` gives every `WEAPON_CATS` category
    (plus `fists`) `dmg`, `reach`, `arc`, `cd`, `dur`, `hitAt`, `clip`,
    `motion` and `rate`. Swords `15/2.7 m/100°`, axes `19/2.6/100°` heavy,
    hammers `23/2.45/85°` smash, daggers `10/2.0/80°` fast, polearms
    `18/3.4/55°` thrust, bows `14/40 m` ranged arrow, staves `9/2.7/80°`
    smash, shields `8/2.0/80°` bash, fists `7/1.9/75°` punch. Damage is
    `dmg * mods.power`; `mods.meleeSpell` charges the next strike for 4 s
    after any cast (×`1 + 2 * meleeSpell` damage). `mods.knockback` widens
    the push in `hurtEnemy` (elites resist ×0.55).
  - **Input**: right mouse button or `F` = `attackWeapon()`; left click still
    casts. Help panel row `help.strike` (EN/PT), README controls updated.
  - **Swing FX** (`VaelwynSpellFX`): `weaponSwing` draws a ground reach ring
    plus a swept arc of `slash_*`/`trace_*` glints along the real reach/arc
    from the player's yaw (thrust is a straight lunge, smash drops with dust,
    fists throw a short flurry, bows skip the arc and use `strikeLine`);
    `weaponHit` bursts slash flash, flare and hot sparks (+dust on heavy);
    `envHit` picks water ring/splash, stone sparks/chips, wood splinters or
    soil dust; `enemyShotTrail`/`enemyShotImpact` render arrow and bolt trails
    and hits. `fireEnemyShot`/`updateEnemyShots` now use an invisible carrier
    entity (no `sphereGeo`/`coneGeo`/`shotMaterial`), emitting the trail at
    ~30 Hz per shot and the impact on player/terrain/water.
  - **Hit reactions**: `hurtEnemy` takes `opts` (`knock`, `heavy`), sets
    `react` 0.28 s (0.42 heavy), `hurtT`, `aggro` 8, plays `Hit_Chest` for
    UAL rigs, pushes with knockback (blocked by water/buildings), and strike
    hits add SFX (`sword_slice`/`sword_clash`), shake and hit-stop
    (0.045 s normal, 0.075 s heavy/charged, 0.025 s ground/stone).
  - **Camera shake**: trauma pool capped at 1 (`addShake`), decays in real
    time at 2.1/s, squared amplitude, summed-sine offsets at unrelated rates,
    slight roll; strength scales with new `settings.shake` (default 100,
    clamped 0–100, Options → Accessibility slider, EN "Camera shake strength" /
    PT "Intensidade do tremor da câmera"). Old per-frame random jitter and
    ad-hoc `S.shake = Math.min(...)` sites removed.
  - **Hit-stop**: `S.hitStop` timer in `tick`; simulation `simDt` scales to
    6 % while `rdt` keeps decaying the timer, so the freeze never lingers.
  - **FPS viewmodel**: `buildViewModel` instantiates the traveller rig under
    `S.camera` (only arm/bracer/skin meshes enabled, no shadows, unlit-safe),
    mounts the held weapon with `mountWeapon`, `updateViewModel` shows it only
    in `fps`, holds `Idle_Torch_Loop` at rest, crossfades walk/jog/sprint by
    speed, plays `S.attackClip` on `S.attackKick` and `Spell_Simple_Shoot` on
    cast, and adds look sway, bob and a swing dip. Third-person plays the same
    attack clip on the same trigger. Rebuilt on ward/dress change.
  - **Verification**: `tests/combat.test.cjs` (11 checks, all suites pass). `/tmp/probe-combat.cjs` + `/tmp/probe-vm.cjs` in headless Chrome:
    0 page errors, 60 fps, FPS viewmodel visible and carrying `sword_A`,
    swing emits ring+arc sprites, strike on a bandit at (40, −1900) logged
    `meleeHits` 1, hit-stop 0.045, shake > 0, knockback moved the target,
    screenshots `shots/combat-fps-idle.png`, `combat-fps-swing.png`,
    `combat-tps-swing.png`, `combat-fps-hit.png`, `shots/vm-idle-*.png`,
    `vm-swing-*.png` reviewed. Known visual note: during `Sword_Attack` the
    arms swing out of frame near the start of the clip; the slash trail covers
    the strike.

- **Spell VFX** (`src/vfx.js`, `src/spellfx.js`, `tools/extract-vfx.py`,

- **Spell VFX** (`src/vfx.js`, `src/spellfx.js`, `tools/extract-vfx.py`,
  `tests/vfx.test.cjs`, `index.html`, `src/game.js`, `src/i18n.js`,
  `tools/publish.cjs`):
  - **Sprites**: `tools/extract-vfx.py` pulls 39 curated CC0 sprites (256 px,
    873 KB total) from `brackeys_vfx_bundle.zip` into git-ignored
    `assets/vfx/`; published by `tools/publish.cjs` and validated against
    `TEX_KEYS` (39/39 load in headless Chrome, `failed: []`).
  - **Engine**: `VaelwynVFX` packs CPU billboards / ground rings into one
    dynamic mesh per (texture, blend) batch (capacity 2304 verts each), hard
    particle cap by quality (Low 150 / Medium 340 / High 760), distance fade
    from 58 m to 108 m via `uCamPos`; additive batches premultiply rgb; output
    is kept linear under the renderer's `GAMMA_SRGB` + ACES pipeline.
  - **Library**: `VaelwynSpellFX` drives every cast through
    `castFlash` / `projectileStart` / `projectileTrail` / `impact` / `cone` /
    `beam` / `field` / `pulse` / `tether` / `self` / `blinkArrive` /
    `reaction` / `scatter`, keyed per base spell (`ember`, `fireball`, `gust`,
    `frostshard`, `stoneskin`, `growth`, `vinebind`, `gleam`, `runeward`,
    `blink`) and blended by element profile for fused spells; radius, range
    and duration come from the spell object. Emitter list + `FX.emitter` for
    persistent fields/auras; persistent emitters stop when their spell does.
  - **Placeholders removed**: `launchProjectile` is now an invisible carrier
    with an omni light; `castCone`/`castField`/`castPulse`/`castTether`/
    `castSelf`/`castBeam` no longer build sphere/cone/disc/aura meshes
    (`castBeam` keeps a short omni light); `summonMageLight` replaced the
    inline lamp builder. `sphereGeo`/`coneGeo`/`discGeo` remain only for the
    wardrobe preview, the edit ghost and enemy shots.
  - **Ground decals softened**: `spawnDecal` now anchors the centre vertex on
    the terrain height too (a surface point captured in mid-air, e.g. Wind
    Gust, previously drew a dark cone down to the rim), uses an unlit
    `StandardMaterial` with `circle_04` alpha as an opacity map (soft feathered
    stain), 0.55 opacity, `CULLFACE_NONE`, 60 s life; no shadows.
  - **Quality option**: `settings.vfx` (0/1/2) in `DEFAULT_SETTINGS` and
    `QUALITY_PRESETS`, options row `vfx` (EN "Spell effects" / PT "Efeitos de
    magia" + Low/Medium/High), applied through `VFX.setQuality` in
    `applySettings`.
  - **Verification**: `/tmp/probe-vfx.cjs base|recipe|fusion` and
    `/tmp/probe-vfxq.cjs` in headless Chrome: 39 textures, 0 errors, 60 fps,
    all 10 base spells, 8 recipes (`flamethrower`, `thornvines`, `steamburst`,
    `sleet`, `magmaarmour`, `sunfield`, `emberswarm`, `lanternstep`) and 6
    fusions cast with expected particle/emitter counts and drain afterwards;
    combat-free spot at `(20, -58)`; `settings.vfx` caps 150/340/760 and
    quality labels resolve in EN. All 11 test suites pass;
    `node tools/publish.cjs --dry` validates 39 spell sprites (dist 552 files,
    56.0 MB). Visually reviewed `shots/vfx-*.png` for every base spell; impact
    bursts, rings, fields and soft decals read cleanly.

- **Friendly NPCs, animals, hostile enemies** (`9327c27`)

- **Rigged life in settlements and the wild** (`src/life.js`, `src/game.js`,
  `extract-npc.py`, `tests/life.test.cjs`):
  - **Engine-free plans** (`VaelwynLife`, loaded before `i18n`/`audio`/`game`):
    `ENEMY_TYPES` (11 archetypes with distinct hp/damage/speed/detect/cd/model/
    clip/attack style: `bandit`, `hostile_knight`, `rogue`, `dark_mage` (ranged
    bolt), `archer` (ranged arrow), `imp`, `puglin`, `wolf_grey`, `wolf_alpha`
    (elite), `wolf_white` (demon), `wolf_pup`), `NPC_ROLES` (chief, prefect,
    guard, merchant, blacksmith, farmer, villager, villager_m, adventurer,
    innkeeper, fairy), `enemyRoster(biome, demon, rng, n)`, `planSettlement`,
    `planWild`. Guards (`knight`, Shared World Props) exist **only** in cities
    (5 per city: 2 gate + 3 lane patrols). Abandoned sites and ruins have no
    residents.
  - **Settlements**: villagers (chief in warm gold, farmers, villager women,
    `villager_m`, merchant in teal, adventurer UAL ranger) and livestock (cow,
    sheep ×3, pig, goat, rooster ×2, dog, sometimes a horse); towns add the
    prefect (UAL `male_peasant`), soot-dark blacksmith, two merchants; cities
    add 5 guards, 2 blacksmiths, 3 merchants, 2 adventurers, 4 villagers and
    horses/dogs/rooster/goat. NPCs wander within the site, stop and face the
    player within 5.5 m, sit/talk/forge/farm/trade through their clip banks or
    UAL loop/one-shot gestures, stay out of walls (`buildColliderGrid` +
    `npcBlocked`), and cull their animation past 48 m (enemies) / 92 m (NPCs).
  - **Wildlife**: deer (stag), goats and woodland fairies in the wild, plus
    alpha-led wolf packs (`wolf_alpha` first, grey + pup in mortal lands; white
    wolves in the Demon Realm); graze/rest/look/walk/trot/flee states, a
    companion dog follows the traveller within 13 m, roosters crow, horses are
    rigged and ready for future riding.
  - **Hostiles**: per-chunk rosters by real biome × `difficultyAt.spawnDensity`
    (Demon Realm: imps, puglins, white wolves, dark mages, hostile knights;
    stats ×2.2 hp / ×1.8 damage / etc.), ruins spawn a guardian elite. AI:
    aggro/leash to home (34 m), alert at `detect`, chase with `npcBlocked`,
    ranged kiting + delayed arrow/bolt projectiles (`updateEnemyShots`), melee
    with delayed `pendingHit` (step back to evade), pack anchoring for wolves,
    hop/lunge for Imp/Puglin (T-pose relaxed procedurally in
    `relaxStaticRig`: arms down, elbows bent, spine hunched), hit/pain flash,
    `hit`/`Hit_Chest` recoil, death clips, elite/death toasts
    (`toast.kill`/`toast.killElite` EN+PT), points, damagePlayer through
    armour/ward with camera shake and defeat/respawn.
  - **Assets**: `extract-npc.py` extracts 24 rigged GLBs to `assets/npc/`
    (`knight`, `farmer`, `villager_woman`, `fairy`, `horse`, `stag`, `rooster`,
    `sw_cow/goat/pig/sheep`, `wolf_grey/alpha/white/pup`, `hp_cow/sheep/pig/
    horse/dog`, `imp`, `puglin`; downscaled textures) with `assets/npc/
    <name>.json` clip banks (local joint rotations + root deltas, simplified
    keys, loop closure). `extract-more.py anims` now merges UAL1 + UAL2 → 25
    clips in `assets/anim/anim.json`. `hp_goat`/`hp_rooster` are unrigged in
    their source, so `sw_goat` and `rooster` stand in.
  - **Publishing**: `tools/publish.cjs` now copies `assets/npc/`, asserts every
    required `<model>.glb` + `.json` bank and includes `assets/npc` in the
    image-reference validation; `tools/optimize-assets.py` externalises textures
    from `assets/npc` too.
  - **Fixed pre-existing bug** in `geography.roadAt`: query points were mapped
    into the link's own frame with `x + wrapDelta(x, ax)` instead of
    `ax + wrapDelta(ax, x)`, so almost the whole far world reported distance 0
    to a global road (`surface` -> `stone`), blocking every wild spawn outside
    the home valley. Now `roadAt` computes the local image from the link's
    first point; far-world `roadDist` is sane again.
  - **Tests**: new `tests/life.test.cjs` — determinism, guards only in cities,
    leaders/trades per kind, livestock species, no residents in ruins/abandoned,
    stage/goat/fairy/pack distribution, Demon Realm white wolves, enemy roster
    per biome, distinct stats, every model/bank on disk and clip data. All 10
    suites pass (`tests/anim, houses, i18n, life, magic, physics, progression,
    roads, settlements, world`).
  - **Browser checks** (headless Chrome, ANGLE Metal, `/tmp/probe-life*.cjs`,
    `probe-photos.cjs`, `probe-roles.cjs`, `probe-lifecombat.cjs`): Bramalhollow
    7 NPCs/11 animals in 60 fps, Stoneasstead 10/8 at 60 fps, Elderhold 18/6
    at ~43–47 fps, woodland stag herds + fairies, wolf packs with alpha +
    grey + pup, Demon Realm 18 enemies incl. imp/puglin/white wolf/alpha,
    animations advance (4–5 NPCs and 7–8 animals moved in 6 s), close-ups of
    every rig captured (`shots/rig-*`, `shots/role-*`), ranged archer reduced
    player health 92→68, Ember took a 38 hp bandit to 3 hp (hit flash + recoil)
    and Fireball killed it (+2 points, `toast.kill`), zero page errors or
    failed asset requests.

- **Settlements now have structure and identity** (`src/settlements.js`):
  - **Villages**: low `sw_fence` croft rings with open lane mouths, fenced
    plots with `sw_scarecrow`/`sw_hay`/`sw_trough`, a `sw_market` covered plus
    two `stall_small` weekly stalls, a fenced chief's croft, the largest house
    is the chief's residence (`chief: true`), trade dressing by identity
    (`pastoral`/`timber`/`quarry`/`weaver`/`orchard`/`ferry`: coop, cart,
    wheelbarrow, bench, trough). No stone walls, no watchtowers, no guards.
  - **Towns**: a ring of `kk_wall_cracked`/`kk_wall_broken` stone walls at
    `0.89 R` with four open lane gates, a `sw_watchtower` (0.62×) beside each
    gate, a larger market (two covered `sw_market` + two `stall`), the chief's
    house is the prefecture (`prefecture: true`), training dummy, cart, hay,
    benches around the forecourt.
  - **Cities**: outer wall at `0.94 R`, inner wall at `0.5 R` around the
    castle quarter, and dividing walls at `x = ±0.22 R` from the inner to the
    outer wall with a gate beside the x lane — three socioeconomic districts:
    `castle` (centre, tall pale 2–3 storey houses, 4 corner `sw_watchtower`
    castle towers, the 3-storey keep at the centre, `castleKeep: true`),
    `merchant` (east, 2–3 storey, tents on the green), `worker` (west, low
    1–2 storey cottages, carts/hay/trough/coop). Outer gate towers plus inner
    gate towers. Market of 8 stalls (4 covered).
  - **Inns**: one 2-storey building on the site centre (`centre: true`).
  - **Ruins**: a broken ring of `kk_wall_broken`/`kk_wall_cracked`/`kk_wall_half`
    masonry, `kk_pillar`/`kk_column` at the cardinal points, `kk_rubble_large`/
    `kk_rubble_half`, a ruined `sw_chapel`, `sw_shrine` altar, standing stones
    and a `kk_chest`; no intact plaster walls or wells.
  - **Abandoned sites**: damaged `house` shells plus `kk_*` rubble/columns,
    a ruined `sw_chapel`, `sw_shrine`, and (towns) a broken `0.86 R` old wall.
- **Physics**: `PROP_COLLIDERS` in `src/physics.js` gives solid bodies
  (boxes/cylinders measured from GLB bounds) for all new settlement/ruin props
  (`sw_fence`, `sw_bench`, `sw_trough`, `sw_hay`, `sw_cart`, `sw_dummy`,
  `sw_scarecrow`, `sw_market`, `sw_tent`, `sw_coop`, `sw_cottage`, `sw_barn`,
  `sw_windmill`, `sw_watchtower`, `sw_chapel`, `sw_shrine`, `sw_rowboat`,
  `sw_wheelbarrow`, `kk_wall_*`, `kk_pillar`, `kk_column`, `kk_rubble_*`,
  `kk_chest`).
- **Renderer**: `renderer.ASSETS` is now 72 GLBs (+ `sw_*` 19 and `kk_*` 8).
  `buildPropBatches` instances every prop/ruin asset per chunk (one draw per
  material) via `instancedEntity`; wells and lamps stay individual entities.
  New KayKit Dungeon Pack extraction (`kk_*`, 8 GLBs) added to
  `extract-assets.py`.
- **Coordinates for seed 14281** (verified in `geography.siteAt`; the
  representative sites used for browser checks):

  | Kind | Name | x | z | Radius |
  |---|---|---|---|---|
  | inn | The Windworn Wheel Inn | −19395 | −20474 | 17 |
  | village | Bramalhollow | −17334 | −20510 | 34 |
  | town | Stoneasstead | −9151 | −20644 | 52 |
  | city | Elderhold | 6412 | −19414 | 78 |
  | city | Stormspirewall | 14272 | −8396 | 78 |
  | ruin | The Weeping Vault | −6203 | −20642 | 16 |
  | abandoned_village | Evererhollow | −4355 | −20252 | 32 |
  | abandoned_town | Galenby | −1009 | −18232 | 48 |
  | village (Demon Realm) | Dunorby | 39050 | −26873 | 34 |

  Continents: Vaelwyn (home), Duskthys, Nyxdrakor (demon realm, sites flagged
  `demon`), Ornion, Nymlune.
- **New regression test** `tests/settlements.test.cjs`: builds real global
  sites for seed 14281 and asserts village fences/crops/market/chief house and
  no walls; town wall ring with open lane mouths, four gate towers, prefecture
  and single district; city three walled districts, keep in the inner ring,
  four castle towers, dividing walls with gates; ruin masonry/chapel/shrine/
  chest and no intact walls; abandoned town ruins; determinism. All 9 tests
  pass (`for t in tests/*.test.cjs; do node "$t"; done`).
- Browser check (headless Chrome, ANGLE Metal, 1280×800, `probe-settle.cjs`,
  `probe-settle2.cjs`): Bramalhollow, Stoneasstead, Elderhold, The Weeping
  Vault, Galenby, Evererhollow all render with no page errors; fps at a wide
  overview (camDist 34): village 60, town 60, city ~43 (64 buildings,
  2,919 draws at overview; ground level earlier measured 58–60 in Stoneasstead)
  and ruins/abandoned 60.

### Earlier verification (enterable furnished houses)

- **Houses are enterable and furnished.** `physics.houseLayout(o)` (exported)
  is the single layout for both colliders and rendering: wall panels per
  storey with the door on the middle front panel (`panelsX = W > 7.6 ? 5 : 3`,
  `doorX = 0`, opening `0.65 * panelW/2` per side measured from the door panel
  mesh), interior floor at `F = 0.085` (top `0.085 * 0.98` world), two stone
  entry steps, 8-step staircase along the right wall (`rise = storeyH/8`
  ≈ 0.438 m world, under `stepHeight` 0.55), inset upper storeys (0.16),
  upper floor slabs leaving the stairwell open, a hearth collider and a
  deterministic room planner placing bed, cauldron, table + bench + stool +
  candelabra, wardrobe, bookshelf, wall torches, chandelier and an upper-room
  bed/table/bookshelf/torch only where footprints are free. `collidersFor`
  emits every layout box (rotated/scaled by the object's yaw and scale);
  collapsed shells stay a single solid box.
- **Controller**: `standableAt` + `stepCeiling` (full-radius support probe)
  replace the old `feetY + stepHeight` test so climbing a flight works when a
  stride overlaps two treads; walking down stairs snaps to the next tread when
  grounded instead of launching. `tests/physics.test.cjs` gained a doorway
  walk-in test; new `tests/houses.test.cjs` walks 13 layouts (11 W×D×storeys
  combinations, a 90°-rotated house and a collapsed shell) in through the
  door, across the floor, up every flight, onto the upper floor, back down and
  out.
- **Renderer**: `buildHouse` places wall panels from the layout (ground-floor
  front panels beside the door are windows, upper storeys alternate),
  `Floor_WoodDark`/`Floor_Brick`/`Floor_WoodLight` tiles, `Door_4_Flat` swung
  open outward, all `L.furniture` templates, roof, chimney, plus
  `addHouseExtras` — grass/earth floor slab, plaster ceiling, threshold and
  entry steps, stair treads/risers/posts/rails, stone hearth with soot firebox,
  logs, embers and crossed-quad additive flame billboards (procedural canvas
  texture, per-entity `pc.Mesh`) on hearths, wall-torch bowls, candles and
  chandeliers. Everything is emitted before the single `mergeEntity` pass so
  it bakes into the house's merged meshes (`flameMat.__noShadow` keeps flames
  out of shadows); warm shadowless point lights are added after the merge by
  `addHouseLights` (hearth + one per upper storey). The old blocking plinth is
  gone. `MI_*` kit materials are deduplicated by name at template load in
  `game.js`, so walls/roof/floors batch into one mesh per material.
- **Ground**: `world.globalHeight` now shares `shelfBlend` with the road bed:
  terrain is fully level (`t = 1`) inside `max(9, 0.96 * radius)` of every
  settlement, fades over the ring to `radius + 28`, and detail noise is scaled
  by `1 - shelf.t`; road beds include the shelf so roads climb to it. All
  houses in a settlement sit on the same `siteFloor`.
- Verified in headless Chrome (ANGLE Metal, 1280×800): Bramalhollow village
  (16 houses; `y` range 0.00 m; wood/stone/grass floors) — walked a house
  door-to-floor-to-stairs-to-upper-room; Stoneasstead town (34 houses; 58–60
  fps; 1,319–2,058 draws across views, down from 2,771–3,474 before merging
  extras and `MI_*` dedupe); screenshots of exterior, doorway, interior,
  stairs, upper floor, torch/candelabra/hearth flames — no page errors or
  failed requests. `for t in tests/*.test.cjs; do node "$t"; done` passes
  (including new `houses`).
- Known limitation: TPS camera can still clip into a neighbouring house when
  standing with your back against one (camera collision covers terrain only);
  walking into houses is done at the doorway as before.

### Earlier verification (lighter published assets)

- `tools/optimize-assets.py`: run over the built `dist/` by `tools/publish.cjs`
  (skip with `--no-opt`). Every embedded GLB image is deduplicated by SHA-1,
  converted with `cwebp` (max 1024 px; normal maps lossless at 512 px; colour/
  ORM q88 with `-sharp_yuv`, alpha `-alpha_q 100`) and written to
  `assets/tex/tex-<sha12>.webp`; each GLB's JSON is repointed to the shared
  `uri`, its image bufferViews dropped and the binary chunk compacted
  (vertex/animation data untouched). Source `assets/` is never modified.
  `assets/cobblestone.png` becomes `cobblestone.webp` (1830 → 263 KB) with
  the copy of `src/game.js` updated. Requires `cwebp` (Homebrew `webp`).
- Result: 78 GLBs, 330 image slots → 112 unique textures (6.6 MB);
  embedded images 169.7 MB → 6.6 MB; total `dist/` 190.5 MB → 25.9 MB
  (281 files, 330 shared texture refs). `publish.cjs` now verifies every
  external texture URI resolves, every bufferView is 4-byte aligned and no
  GLB is malformed.
- Verified: `node tools/publish.cjs --dry` clean; served `dist/` on :8812,
  `probe-dist.cjs` booted in 2.8 s with no failed requests/errors and
  animation + preview + third-person walk OK; `tools/street.cjs 8812` ok
  (690 objects, 656 draws); side-by-side `/tmp/cmp-*.png` (square, spawn road,
  forest) showed no visible change in plaster, roof, cobble or leaf textures.
  `node tests/*.test.cjs` pass.
- Live site republished with the optimized bundle; cold-load check recorded
  below once Pages rebuilt.

### Earlier verification (published to GitHub Pages)

- Repo `SoloRMenezes/the-roads-of-vaelwyn` made **public** (user's choice) so
  GitHub Pages can serve it on the free plan; Pages source set to the
  `gh-pages` branch (site: <https://solormenezes.github.io/the-roads-of-vaelwyn/>).
- `vendor/playcanvas.js`: unmodified copy of
  `node_modules/playcanvas/build/playcanvas.js` (4.7 MB, 2.24.4) with a
  `vendor/README.md`; `index.html` now loads `vendor/playcanvas.js` instead of
  `node_modules/...`, so a static checkout runs without `npm ci`.
- `tools/publish.cjs`: assembles `dist/` (git-ignored) from `index.html`,
  `src/*.js`, `vendor/playcanvas.js`, top-level `assets/*.glb|png`,
  `assets/chars`, `assets/weapons`, `assets/audio`, `assets/anim`; verifies all
  34 renderer `ASSETS`, the four character GLBs, all 38 `WEAPON_FIT` weapons,
  `anim/anim.json` and ≥50 audio clips; then commits and force-pushes `dist/`
  to `gh-pages`. `--dry` builds and checks without pushing.
- `node tools/publish.cjs --dry` → 169 files, 190.5 MB (34 world models, 38
  weapons, 75 audio clips). Served `dist/` on port 8812 and ran
  `/tmp/probe-dist.cjs`: booted in 2.1 s with no failed requests or console
  errors, animation bank ready, wardrobe preview rendered, entered the game in
  third person, walked at 5.5 m/s on `Jog_Fwd_Loop` (~1005 draws, 60 fps),
  screenshot `shots/dist-live.png`. `dist/` was served separately on port 8812
  while the local preview stayed on `:8811`.
- `node tests/*.test.cjs` — all pass (no engine-free module logic changed; only
  the script tag, vendor file, publish tool and docs).
- Live-site check: Pages built (`status: built`, commit `3ee1829f0e`, HTTPS
  enforced); `curl` returned 200 with the right content types for
  `vendor/playcanvas.js` (gzip 990 KB), `src/game.js` (gzip 52 KB),
  `assets/anim/anim.json` (44 KB), `male_ranger.glb` (1.46 MB),
  `staff_crystal.glb`, `Wall_Plaster_Door_Flat.glb` (25 MB, served raw),
  `cobblestone.png` and `cast_fire.mp3`. `/tmp/probe-dist.cjs
  https://solormenezes.github.io/the-roads-of-vaelwyn/index.html` on a cold
  cache: booted in 39.2 s, animation bank ready, wardrobe preview rendered,
  entered the game in third person, walked at 5.7 m/s on `Jog_Fwd_Loop`
  (~1008 draws, 60 fps), zero console/page errors or failed requests
  (`shots/live-site.png`).
- Critical review / caveats: (1) the first visit downloads ~190 MB of GLBs
  (largest single file 24 MB) because main's `assets/` are git-ignored and the
  published bundle includes them; the browser caches them afterwards. (2) The
  published `gh-pages` branch contains the game's built assets, including
  derived models from the licensed packs (CraftPix/KayKit/Universal/approved
  new packs) — serving them as part of the game is the point of publishing,
  but the raw packs are never exposed and the audit's rule against
  redistributing packs as raw assets still stands. (3) `gh-pages` is a
  force-pushed single commit, so it has no history; the source history stays on
  `main`.

### Earlier verification (nine new staves and wands from approved packs)

- `extract-new.py` now also extracts held weapons (`WEAPON_ENTRIES`) verbatim
  into `assets/weapons/` and copies their licences into `assets/`:
  `staff_crystal` (1.60 m, grip pivot) and `wand_wooden` (0.35 m) from the
  StationSupply sample, and seven Fantasy Staffs (1.84–2.08 m, shaft-bottom
  pivots) — `staff_oak`, `staff_ember`, `staff_frost`, `staff_willow`,
  `staff_cleric`, `staff_wraith`, `staff_archmage`. Each new GLB is 0.4–1.3 MB
  with its own embedded texture; outputs are git-ignored like the KayKit set.
- `src/progression.js`: the `staves` category now lists 12 items (the 3 KayKit
  pieces plus the 9 new ones, placed between the big staves and the wands);
  `WEAPON_FIT` grew from 29 to 38 entries. The Fantasy Staffs are scaled down
  (0.856–0.929) to 1.66–1.82 m and gripped at 42–44 % of their height; the
  crystal staff keeps its authored size (1.60 → 1.65 m, ×1.03) and the wooden
  wand is enlarged from 0.35 to 0.46 m so it reads in the hand. All nine use
  the existing `default` mount (rot `[90, 0, 0]`, palm `[-0.024, 0.072, 0]`).
- `src/game.js` + `src/i18n.js`: `WEAPON_NAMED` / nine new `wn*` keys give each
  piece a real name in EN and PT (402 keys in parity) instead of falling back
  to "Staff".
- Visual check via `/tmp/probe-look.cjs` (preview idle with the animation bank):
  `shots/newstaff-crystal.png`, `newstaff-wand.png`, `newstaff-oak.png`,
  `newstaff-ember.png`, `newstaff-frost.png`, `newstaff-willow.png`,
  `newstaff-cleric.png`, `newstaff-wraith.png`, `newstaff-archmage.png` — all
  nine sit in the right hand at sensible lengths, heads above the shoulder,
  textures and flat-colour style read cleanly next to the KayKit pieces.
- `tests/progression.test.cjs`: catalogued weapon count now 38; staves target
  band 1.55–1.85 m, any `wand_*` 0.25–0.70 m; `REAL_SCALE` records the two
  real-world-scale sources and checks their lengths against the GLB bounds
  (scale ≤ 1.5 for the enlarged wand, ≤ 1.05 for the crystal staff, every
  other weapon still a strict 0.25–0.95 downscale).
- `node tests/*.test.cjs` — anim, i18n, magic, physics, progression, roads,
  world all pass.
- Critical review of this milestone: no blockers. Considered and left:
  Fantasy Swords (100 pieces) are not integrated yet — their 128 px pixel-art
  textures sit apart from the hand-painted weapons and the sword category
  would need a selection/paging UI for 100 variants; the rest of the approved
  props/animals/buildings are still open (see `docs/new-assets-audit.md` §6).

### Earlier verification (skeletal animation + third-person camera)

- Animation bank: `extract-more.py anims` reads `UAL1_Standard.glb` from the
  Universal Animation Library zip, matches its 65-joint skeleton to the
  traveller's rig by joint name, and writes `assets/anim/anim.json` with 8
  clips — `Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`, `Sprint_Loop`, `Jump_Loop`,
  `Jump_Land`, `Sword_Attack`, `Spell_Simple_Shoot`. Every joint stores
  quaternion keys (360°-sign-continuous, 3-decimal) or one constant quat; the
  pelvis stores translation as a delta from its rest pose. 249 KB total.
- Runtime (`src/game.js`): `loadAnimBank` fetches the bank after assets load;
  `animState` caches the 65 bones on the entity and the hip scale
  (`pelvis rest z / UAL hip rest z` ≈ 1.045); `updatePlayerAnim` picks
  Idle / Walk / Jog / Sprint by ground speed (<0.3, <3.6, <6.6, above), plays
  `Jump_Loop` in the air, `Jump_Land` on touchdown after ≥0.12 s airborne, and
  a cast one-shot — `Sword_Attack` for swords/axes/hammers/daggers/polearms,
  `Spell_Simple_Shoot` for staves, bows, shields, fists and an empty hand.
  Base changes crossfade over 0.16 s (smoothstep); one-shots blend in 0.07 s
  and out over 0.14 s. Previews and the third-person body both use it; if the
  bank fails to load or is absent the procedural `applyPose`/`idlePose` path
  runs unchanged.
- Probe `/tmp/probe-anim.cjs` (desktop 1280×800): preview idle posed by
  `Idle_Loop` (65 bones bound, hip scale 1.045, sword parented to `hand_r` at
  scale 0.59); in-game third person logged `Idle_Loop` → `Jog_Fwd_Loop`
  (speed 5.35, rate 1.16) → `Sprint_Loop` (8.2, rate 1.08); jump logged
  `Jump_Loop` (grounded false, y 1.83) then `Jump_Land` on touchdown; cast
  logged `Sword_Attack` one-shot. Screenshots: `shots/anim-prev-sword.png`,
  `anim-prev-staff.png`, `anim-prev-female.png`, `anim-idle.png`,
  `anim-walk.png`, `anim-sprint.png`, `anim-jump.png`, `anim-land.png`,
  `anim-cast.png`. Probe `/tmp/probe-anim2.cjs` re-checked after the crossfade
  and cast fixes: preview idle clock advances; stopping mid-jog leaves
  `cur: Walk_Loop, prev: Jog_Fwd_Loop, fade: 0.31` (blending out the old clip);
  with `staff_A` held a cast plays `Spell_Simple_Shoot` (`shots/anim-staff-cast.png`)
  and an empty hand plays `Spell_Simple_Shoot` too, not the sword swing.
  Weapons re-checked in the animated idle
  (`shots/animw-staffB.png`, `animw-bow.png`, `animw-shield.png`,
  `animw-spear.png`, `animw-dagger.png`, `animw-axe.png`) and in the UI
  screenshots `shots/ui-wardrobe.png`, `shots/ui-wardrobe-mobile.png`.
- Camera: third-person wheel zoom 2.0–7.5 m (`S.camDist`, default 4.2 — probe
  logged 4.2 → 4.7 on one notch); obstruction check marches 12 samples from
  just above the eyes to the camera and pulls in to the last clear sample
  against terrain and solid colliders (`camBlocked`), easing back out at
  1.4/s. Probe `/tmp/probe-cam.cjs` put the traveller 1.1 m beside a house
  with their back to it: camera distance 4.19 m → 0.58 m, screenshot
  `shots/anim-cam-block.png`; turning away eased it back to 4.16 m
  (`shots/anim-cam-clear.png`). First-person sanity: body hidden, camera at
  eye height 2.71 m.
- Tests: new `tests/anim.test.cjs` checks the runtime's requested clip names
  are the ones `extract-more.py` bakes, loop/one-shot flags agree with
  `ANIM_LOOPS`, both procedural fallbacks are still present, and (when the
  git-ignored bank exists) 65 joints, sane durations, rotation tracks for all
  65 joints with matching times/quats, a pelvis track, and loop flags.
  `node tests/*.test.cjs` — anim, i18n, magic, physics, progression, roads,
  world all pass.
- `tools/wardrobe.cjs 8811` — `RESULT fails=0`, `ERRORS none` (includes the
  camera-mode toggle, in-game cast and third-person restore checks).
- `tools/playtest.cjs` — PASS (rolls, dresses, streams 25 chunks, toggles
  camera, casts, weaves, takes a calling; 60 fps, ≈860 draws).
- `tools/ui.cjs` — desktop + phone screens: wardrobe preview posed by the
  animation bank, no overflow, no console errors.
- Critical review of this milestone: no blockers. Caught and fixed before
  commit: an unarmed cast fell through `weaponCategory('')` (which defaults to
  `swords`) and played the sword swing; now the cast clip is chosen only when
  a melee weapon is actually held. Known rough edges, deliberately left:
  the TPS camera can sit very close to the back of the head when pinned against
  a wall (`camBlock` min 0.14) and does not fade the body; `A_TPose`-free bank
  means there is no enter/exit cast phase; crossfade timing uses the new clip's
  rate for the outgoing clip's clock. Jump uses the `Jump_Loop` air pose for
  the whole ~0.6 s arc with no launch clip.

### Earlier verification (character look bakes + proportional weapons)

- Character pipeline (`extract-more.py chars`, git-ignored GLBs rebuilt):
  sleeve cut at the cuff with a tapered forearm skin (no jagged skin poking over
  the bracer), neckline skin rescue/tuck, reshaped ranger hood, hair styles
  refitted per gender, clean tintable skin texture, and per-tone bakes:
  `MI_Skin_0..5` (six `SKIN_TONES`, shading preserved, highlights rolled off
  instead of clipped on the two lightest tones) and `MI_Eyes_<e>_<s>` for 6 eye
  × 6 skin combinations (iris recoloured, sclera brightened, lids matched to
  the skin tone). Visual checks: `shots/v7-hand-*.png`, `shots/look-m-sword.png`,
  `shots/look-f-skin5.png`, `shots/look2-*.png` (skin 0/2/3/4/5, eyes
  brown/green/blue/grey/violet, brows tinted, hood + buns + short).
- Runtime (`src/game.js`, `src/progression.js`): `attachCharMaterials` keeps the
  GLB material sub-assets by name; `applySkinAndEyes` selects `MI_Skin_<i>`,
  enables `eyes_<eye>` and sets `MI_Eyes_<eye>_<skin>` on it; `brows` is tinted
  with `look.hairTint` (even when bald). Verified in the preview and in the
  real game in third person (`shots/probe-ingame.png`, `shots/probe-ingame-f.png`):
  male ranger skin 3 / eye 3 / sword_B, then redressed to female ranger skin 5 /
  eye 5 / staff_A — materials, enabled eye node, brow material and weapon
  parent/scale all switch correctly. Note: while the game is in first person
  `S.body` is hidden and the eye node reads `enabled: false`; switching to third
  person shows the selected eye enabled.
- Weapons: `WEAPON_FIT` (29 entries at the time, engine-free; 38 after the new staff pack) holds each GLB's source
  length, target length, grip point and category mount; `weaponFit(id)` returns
  scale/target/rot/palm and `mountWeapon` places the grip in the palm
  (`hand_r` local pos `[-0.024, 0.072, 0]` plus the rotated, scaled grip
  offset). Sizes checked in preview for sword, dagger, axe, hammer, polearm,
  bow, staff, wand, shield and fist weapons (`shots/look-m-*.png`):
  swords ≈ 1.05–1.5 m, daggers ≈ 0.42–0.46 m, axe/hammer ≈ 0.74–1.0 m, polearms
  ≈ 1.95–2.05 m, bows ≈ 1.5–1.55 m span, staves ≈ 1.65–1.72 m, wand ≈ 0.58 m,
  shields ≈ 0.78–0.92 m, fists ≈ 0.13–0.21 m. `tests/progression.test.cjs` now
  checks every catalogued weapon has fit data, is in its category, has a scale
  in 0.25–0.95 and a target in its category band, plus the baked material
  naming (`skinMaterialName`, `eyeMaterialName`).
- `node tests/*.test.cjs` — all pass (i18n, magic, physics, progression, roads,
  world).
- `tools/wardrobe.cjs 8811` — `RESULT fails=0`, `ERRORS none`.
- `tools/playtest.cjs` — PASS (rolls, dresses, streams 25 chunks, casts, weaves,
  takes a calling, no runtime errors).
- Critical review of this milestone: no blockers. Should-fix added — the test
  now parses `SKIN_TONES`/`EYE_TONES` out of `extract-more.py` and compares them
  with `src/progression.js`, so a tone list drifting on one side fails in node.
  Checked: `sanitiseLook` fills/clamps missing or bad `skin`/`eye` on old saves;
  `setNodeMaterial` leaves the GLB material in place if a baked material name is
  absent; no per-frame work is added (looks and mounts run only on dress/refresh).

### Earlier verification (movement audio + furniture top-of-band + cache busting)

- `node tests/*.test.cjs` — i18n, magic, physics, progression (now including
  wardrobe pieces/clashes/migration/stat sheet), world all pass.
- Probe `/tmp/probe-fix1.cjs`: all modules load with `?v=`; lamp height 3.475 m,
  well 2.998 m; walking logs `step_stone_*` on cobbles, `step_grass_*` on
  organic ground, `step_mud_*` on the river bank, `step_water` while wading,
  plus `jump` and `land_*`; screenshots `shots/probe-size-lamp.png` and
  `shots/probe-size-well.png` show the lamp/well clearly above the traveller.
  Audio clips re-analysed: jump is broadband (flat 0.33, centroid ~1.4 kHz)
  instead of a 595 Hz pure tone.
- Earlier: `tests/roads.test.cjs` — PASS (chunk seam vertices and V match within
  1e-6; plain cut without lead/trail leaves a visible step; long segment
  subdivided to ≤2 m; global road lines inside exact rect, monotonic arc
  length, lead/trail on every border crossing, 3 matched east-border seams).
- Road screenshots `shots/probe-road-ew128.png` (chunk border at x = 128,
  4 m ahead) — the vertical cobble seam that used to cut the paving is gone;
  `shots/probe-road-nsFar.png`, `shots/probe-groad.png` — continuous north
  road and continental village road. `tools/world-check.cjs` `fails=0`.
- Earlier: `tools/playtest.cjs` — PASS with 60,584 tufts, 952 draw calls, 30 fps in
  headless Chrome; full roll/wardrobe/stream/cast/weave/calling flow clean.
- `tools/world-check.cjs` — `RESULT fails=0`; doorway clearance check passes
  (`storey 3.588 m`, `doorTop 2.4725 m`, `doorWorld 2.423 m`, tallest 2.077 m,
  clear 0.346 m). Note: first run after a fresh load tripped a 700 ms label
  timing flake at the far village; rerun clean. `ERRORS` can list
  `Wall_Plaster_*` / `Roof_RoundTiles_4x4.glb net::ERR_ABORTED` from the test's
  end-of-run reload racing in-flight requests; the game boots with the assets.
- Visual probes (`shots/probe-grass2.png`, `shots/probe-grass3.png`):
  meadow and woodland/wetland show dense grass in the biome's green with
  darker and sunlit patches, and no grass inside the Hollowmere town disc.
- Earlier: world/physics tests: every placed lamp is 3.25 m (band 3–3.5 m) and every
  placed market/inn/hamlet well 2.65 m (band 2.5–3 m); town square screenshot
  `shots/probe-square.png` shows lamps and the market well clearly above the
  traveller's head while the 2.5 m waypoint stone stays lower.
- Earlier: `tools/wardrobe.cjs 8811` — `RESULT fails=0`, `ERRORS none`; teleports to
  (54.25, −38.5), faces yaw 33 / pitch −14 in third person, spends vitals and
  weaves Flamethrower, reloads and checks the save holds `player`/`vitals`/
  `spell`, then continues and checks the same spot, facing, third-person
  camera, vitals, woven spell and active slot come back. The saved-traveller
  reroll check now retries when a fair roll lands on the saved race.
- Earlier: north road yields to the river:

- `node tests/*.test.cjs` — world, magic, physics, progression all pass; world
  test now includes the ±2600 m clearance/dry checks on seeds 14281, 336, 1337,
  42 and the pinned Windworn Thicket spot.
- Headless sweep (150 seeds × ±3000 m): min river clearance 27.00 m, zero
  samples inside the 20 m valley carve, zero points below the water line; east
  road never wet outside the bridge (widest wet span 16.5 m < 24 m deck).
- `tools/playtest.cjs` — PASS (25 chunks, 780 draws, 60 fps headless, calling +
  persistence OK).
- `tools/wardrobe.cjs` — `fails=0`, `ERRORS none`.
- `tools/ui.cjs` — `ok` (desktop + phone, no overflow).
- `tools/street.cjs` — `ok` (25 chunks, 606 draws).
- Screenshots at seed 336, z ≈ −1132 (the screenshot's spot): the cobbled road
  now sweeps west around the gorge with the river visible below (`shots/detour-approach.png`,
  `shots/detour-bend.png`; `shots/` is git-ignored).

## Ocean basins, mountain sites and crossings

Open ocean now uses four stable basin names. Ocean entry does not award land
discovery points. The atlas labels explored basin centres. Coastal vegetation
requires dry ground across its footprint. Water is clipped to the terrain grid,
with one surface per near chunk and a quad for fully submerged chunks. Offshore
seabeds descend farther from the coast.

Mountain relief has sharper crests, and small settlements can use suitable
high ground. Rare summit villages may survive in the Demon Realm. Settlement
shelves cover the full footprint. Road crossing detection includes lakes and
coastal water as well as river channels. Demon lands also stream local hostile
packs outside the existing sparse encounters.

Render distance is a quarter-step slider. Chunk streaming still uses integer
radii, so fractional changes adjust fog and camera distance between chunk steps.

Run the JavaScript tests in `tests/`, including `ocean-world.test.cjs`,
`geography.test.cjs`, `house-ground.test.cjs` and `river-settlement.test.cjs`.
The lake and map browser checks cover streaming and navigation. Terrain changes
can change the generated landscape for an existing seed. Existing discovery
rewards are retained in saves.

## Held casting and guarding

Hold F to guard, tap within 0.22 seconds of impact to parry. Right click
still attacks. Hold a projectile hotkey or left mouse to aim and release.
Airborne charging suspends movement. Hold flight or the woven flamethrower
to channel; mana regeneration pauses during channels. Waystep moves at the
midpoint of its transition. Woven recipes are retained in the save.
Flower Growth creates temporary patches; Plant Manipulation moves nearby
grown patches toward the aim point.

The broader Frieren concept backlog in NEXT-WORLD-GAMEPLAY.md remains pending.
Node syntax, combat and magic checks passed. Browser playtesting remains pending.

## Grimoire and item controls

G opens the illustrated grimoire. Q/E turn spreads, and its index searches
spells or jumps to an element. Market stalls sell covers with a choice of
design and colour. H opens the four-page, five-slot quick-bind editor.
Z/X/C/V/B cast the current page; Tab changes pages. E opens inventory,
1–9 select items, Q drops them, left click uses them and right click
interacts. I/O adjust camera distance through first person. World editing
is available from Test Bench → Summon.

Right click mounts nearby horses, talks to villagers, trades at stalls and
toggles house doors. Dropped items, bindings, cover and closed doors are
saved. Doors remain open by default to preserve existing access.

The grimoire page and bind tests, combat, magic and VFX checks pass.
The preview browser check covered book, bind and inventory navigation.
The full suite still has pre-existing anim, dressing and settlements failures.
Door collision, trading and mount interactions need further manual playtesting.

## Dog facing and gait

The hp_dog model faces -Z in its bind pose. Rotate the model 180 degrees
under the movement root so its head points along travel. The existing walk
and trot clips remain in use. No extra rigs or per-frame work are needed.

Run `BASE=http://127.0.0.1:8933/ node tools/dog-gait-check.cjs` against
the worktree preview to check facing and changing leg rotations in motion.

## Locked third-person facing

While mouse lock is active, the traveller turns toward horizontal movement
in third person, including sideways and backward travel. Turns take the
shortest arc and hold the last heading at rest. Casting, guarding, attacking,
riding and first person remain aligned to the camera. Flight lean uses the
body heading. The camera and crosshair retain independent yaw.

Run `node tests/player-facing.test.cjs` and
`BASE=http://127.0.0.1:8933/ node tools/player-facing-check.cjs`.
The browser check exercises real pointer lock, WASD and guarding. The
heading calculation adds no per-frame allocations.

## Editable controls

Options → Controls now lists movement, panels, actions, spell and item keys.
Select a key and press its replacement. Existing assignments swap, Escape
cancels, and Reset keys restores defaults. Bindings persist in local settings
and help, grimoire and quick-bind labels follow them. Escape and mouse
interactions remain fixed. In-game options use a translucent, blurred overlay
over the rendered world. Input lookup runs on key events without extra
per-frame work.

The keybinding unit and browser checks and broad playtest passed. The full
suite passed 44 of 47 checks. Animation fallback, gatehouse and town wall height
checks also fail on the unchanged baseline.

## City interiors and camera

Cities now have lower, middle, higher and castle districts. Main roads reach
the gates, and city waypoints sit on the street away from the keep. Travel
restores the previous position if no safe landing is available. The keep has
stone corner towers and a crenellated roof. House walls use solid geometry
with openings, and upper floors have furniture and connected rooms. Stairs
have more treads in larger houses. Ordinary dogs roam their home area.

I zooms in, O zooms out, and the wheel crosses the first/third-person boundary.
Empty first-person arms stay hidden, including during flight. Held fireballs
wind back and remain charged until release. Food uses a hand animation.

Run `node tests/houses.test.cjs`, `node tests/house-plan.test.cjs`,
`node tests/castle.test.cjs` and `node tests/indoors.test.cjs` for geometry
and routing. Run `node tools/camera-item-check.cjs` and
`node tools/city-view-check.cjs` against the local preview on port 8811.
The full suite still has baseline animation fallback, dressing and town wall
height failures.
