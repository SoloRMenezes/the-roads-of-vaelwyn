# The Roads of Vaelwyn

A browser-based open-world fantasy RPG built on the PlayCanvas engine. A whole
continent grows from a single seed and streams in around you, chunk by chunk, as
you travel. Choose a people and a calling, follow the great roads out of
Hollowmere across the river and into the wilds, **weave spells together**, and
spend hard-won points on seven overlapping paths that grow into a class of your
own.

This repository is the game. It runs locally, in a browser, straight from this
folder. The hosted PlayCanvas editor scene (2705480) is untouched and still empty;
integration into it is a later, separate step.

## Play it

```sh
npm ci                    # once: PlayCanvas engine + the test browser driver
./Play\ Vaelwyn.command   # macOS: starts the local server and opens the game
```

or

```sh
python3 dev-server.py --open
```

The server is loopback-only (`http://127.0.0.1:8765/`) and reloads the page when
source files change.

Any static server works too, for example
`python3 -m http.server 8811 --bind 127.0.0.1` and opening
`http://127.0.0.1:8811/`.

If `assets/` is missing, run `python3 extract-assets.py` and
`python3 extract-props.py`. These read the original packs in this folder and
write GLB models into `assets/`; the archives themselves are never modified and
are excluded from git. Respect the licences of the packs you own.

## The title screen

The first thing you see is character creation. Pick one of **five races** and
**seven callings**, name your traveller and type a world seed; the build summary
updates live (health, mana, spell power, armour, speed, path points), then
**Step onto the road** builds that world from the seed.

| Race | Character | Gifts |
| --- | --- | --- |
| Vaelwynian | river-town human | balanced: +health, +mana, a little speed and regen |
| Sylvani | grove-born | swift, +15 mana, high regen, −12 health |
| Stoneborn | hold-dweller | +22 health, armour, slower, −10 mana |
| Ironblood | highland clansman | +10% spell power, +14 health, −12 mana |
| Feykin | hedge-folk | +14 mana, 5% cheaper spells, +regen and speed, −8 health |

| Calling | Role | Begins at |
| --- | --- | --- |
| Archmage | pure caster | First Rune (Arcane) |
| Battlemage | spellblade | Packed Blows (Strength) |
| Warden | shield of the road | Set Shoulders (Defence) |
| Druid | grove-speaker | Wayfarer (Utility) |
| Scout | skirmisher | Light Step (Agility) |
| Juggernaut | vanguard | Road Legs (Health) |
| Wanderer | unbound | no fixed root — any path |

Race, calling and every point spent shape your stats. Spend into other branches
and your calling **grows into a class**: a Juggernaut who learns rune-work becomes
a Battlemage, a Scout who turns to herbcraft and lore becomes a Druid, a Battlemage
who pours everything into Arcane becomes an Archmage. The class shown on the HUD,
paths panel and save is always computed from the build, so it changes as you do.

## Controls

| Action | Key |
| --- | --- |
| Walk / sprint / jump | `WASD`, `Shift`, `Space` |
| Look | mouse (click the canvas to capture it) |
| Cast the selected spell | left click |
| Select a spell | `1`–`0`, `` ` `` for the woven one |
| Weave two spells | `R` |
| First / third person | `V` |
| Paths and points | `P` |
| Move or edit a nearby object | `E`, then `WASD`, `Q`/`E` turn, `Z`/`X` height, `Enter` save, `Del` remove |
| Save world edits | `Ctrl`/`Cmd` + `S` |
| Close panels | `Esc` |
| This help | `H` |

## What exists now

**The streamed open world.** The land is unbounded and deterministic from the
seed. The ground is cut into 64 m chunks; a ring of 25 chunks around you is
loaded (terrain, graded roads, river water, merged buildings, instanced trees,
rocks, bushes and grass tufts, enemies), and chunks outside the ring are thrown
away and regenerated when you return. Walk, and the world arrives ahead of you.
The starting seed is 14281.

- **Hollowmere** — the market town at the origin: cobbled square with a well and
  lanterns, houses with real footprints and storeys, tavern, market street.
- **The great roads** — *The King's Reach* runs east across the **river bridge**
  and on without end; *The North Way* heads north into the wilds. Both are cobbled
  and their curves are sampled across every chunk.
- **The river** — runs north to south through the world, bridged east of town
  where the banks are graded to a crossing height so the deck sits true.
- **Hamlets** — small settlements (houses, a well, lanterns) placed on seeded
  240 m cells away from the roads and river; **ruins** on seeded 300 m cells plus
  *The Fallen Ring* and *The Frosted Barrow* near town.
- **Six biomes** — town, meadow, woodland, pinewood, wetland and highland. Each
  has its own ground colour, tree mix, rock and bush density and grass tufts, and
  they change with distance from town and local height.
- **Shades** stream with the world too: each chunk seeds a few (sometimes an
  elite), and they are cleaned up when their chunk unloads.

**Weaving.** Ten base spells across seven elements, a table of named recipes
(Fireball + Wind Gust → Flamethrower, Flower Growth + Plant Manipulation →
Thorned Vines, Water Jet + Frost → Sleet, …), a generic fusion rule so *any* two
spells combine into something, and element × surface reactions: fire on grass
scorches, water on stone steams, growth on soil blooms. Nothing is hardcoded per
interaction; the tables drive it.

**Paths.** 35 nodes across seven branches (Strength, Health, Mana, Agility,
Arcane, Defence, Utility). Six nodes cross two branches (Battlemage, Warden,
Druid, Scout, Juggernaut, Elementalist) and are listed in both columns, so a
build can lean on two branches at once. Points come from slaying shades (+2, or
+5 for elites), weaving a spell (+1) and discovering new lands, hamlets and ruins
(+2). You begin with 6 path points (7 as a Vaelwynian); 80 points complete a
build. The paths panel shows your race and calling, affinity badges per branch,
and the class your path currently spells out.

**The HUD.** A character badge (race sigil, name, race and grown class), a live
minimap, place and biome readout, health/mana bars with a path-point bar, the
active spell pill, a hotbar of ten spells plus woven slots, and a pointer toward
the nearest ruin or hamlet. It adapts down to phone widths: slim top-left vitals,
smaller minimap, compact two-row hotbar.

**The editor.** Look at a house, tree, rock or ruin and press `E` to move, turn,
raise or delete it. Edits are stored as per-object overrides (with the same
stable ids) in `localStorage` and re-applied whenever the chunk regenerates, so
your changes survive a reload and streaming. `window.vaelwyn.exportOverrides()`
prints them as JSON.

## Architecture

Gameplay rules are engine-free so they can be tested in node; the renderer and
the runtime are the only PlayCanvas-aware parts.

| File | Role |
| --- | --- |
| `src/world.js` | Chunked procedural world: height, biomes, river, roads, bridge, town, hamlets, ruins, scatter, overrides, streaming. Pure JS. |
| `src/magic.js` | Spell data, recipes, fusion, reactions, damage and cost maths. Pure JS. |
| `src/progression.js` | Races, callings, path graph, allocation rules, derived modifiers, grown classes. Pure JS. |
| `src/physics.js` | Kinematic capsule controller: collision, sliding, step-up, wading. Pure JS. |
| `src/textures.js` | Procedural grass/water/bark/tuft textures and the road cobbles, drawn on a canvas at load. |
| `src/renderer.js` | Streams chunks: terrain, road ribbons, water, merged houses, ruined walls, instanced vegetation and tufts, sky, sun. |
| `src/game.js` | Runtime: creation screen, input, cameras, casting, enemies, streaming driver, HUD/minimap, panels, editor, saves. |
| `index.html` | The whole interface shell (title/creation, HUD, panels, responsive CSS). Script order matters. |

Notes on the streamed renderer: every chunk owns its own merged terrain and road
mesh, its water tile and its instanced scatter sets, so unloading a chunk frees
everything it owned. Buildings are merged per house into a handful of material
groups but remain individual entities for editing. The bundled GLBs are authored
bottom-anchored (base at y = 0), so placement uses their base heights directly.
The 25-chunk ring draws in roughly 800–1100 calls at 60 fps on a laptop GPU
(measured headless via SwiftShader; real GPUs will be faster).

## Tests

```sh
for t in tests/*.test.cjs; do node "$t"; done   # rules, no browser
node tools/playtest.cjs 8811                    # boots the real game in Chrome
```

`tools/playtest.cjs` clears the save, creates a Sylvani Druid named Elowen on the
title screen, enters the world, checks the streamed chunk stats, teleports to
(600, −400) and back to confirm chunks swap, enemies are cleaned up and markers
change, weaves Fireball + Wind Gust into Flamethrower, fires it at a shade, opens
the paths panel and allocates a node, then checks the character persisted — all
while failing on any console or page error. Screenshots land in `shots/`
(git-ignored).

Other tools (all take an optional port, default 8811, and need a static server
serving the repo):

- `tools/ui.cjs` — desktop title fit, character creation, HUD, paths, weave and
  help panels, plus a 390×844 phone pass measuring title scroll, HUD boxes, hotbar
  rows and toast overlap.
- `tools/street.cjs` — ground-level views across the world: town streets, square,
  spawn road, riverside, bridge on-road and from the bank, the Fallen Ring and a
  located pinewood chunk.
- `tools/aerial.cjs`, `tools/lab.cjs`, `tools/house-lab.html` — aerial views and
  isolated house lab for tuning proportions.

## PlayCanvas editor integration

Not done yet, on purpose: the hosted scene is empty and a half-built scene is
worse than none. When the world is worth editing in the cloud, the plan is to
upload the GLBs and `src/world.js`, keep one disabled template entity per model
named after its GLB basename, and let the generator produce the runtime
hierarchy under a single `Region` entity. The runtime entities are not editor
entities; baking them into the scene for drag-and-drop editing is a separate
tool. The existing scene is never overwritten.

## Licence note

The model packs (Medieval Village, Stylized Nature, Fantasy Props, KayKit, …)
are the author's own purchases and are not redistributed here. Only code is
tracked. Keep the archives private.
