# The Roads of Vaelwyn

A browser-based open-world fantasy RPG built on the PlayCanvas engine. You are a
traveller on the roads of Vaelwyn: a river valley with a market town, forests,
hills and a buried ruin. You can walk it in first or third person, fight, and —
the point of the whole thing — **weave spells together** and spend hard-won
points on a branching path that turns you into a particular kind of mage.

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
source files change. Drag the seed box to generate a different valley.

If `assets/` is missing, run `python3 extract-assets.py` and
`python3 extract-props.py`. These read the original packs in this folder and
write GLB models into `assets/`; the archives themselves are never modified and
are excluded from git. Respect the licences of the packs you own.

### Controls

| Action | Key |
| --- | --- |
| Walk / sprint / jump | `WASD`, `Shift`, `Space` |
| Look | mouse (click the canvas to capture it) |
| Cast the selected spell | left click |
| Select a spell | `1`–`0`, `` ` `` for the woven one |
| Weave two spells | `R` |
| First / third person | `V` |
| Paths and points | `P` |
| Move a nearby object | `E`, then `WASD`, `Q`/`E` turn, `Z`/`X` height, `Enter` save, `Del` remove |
| Save world edits | `Ctrl`/`Cmd` + `S` |
| Close panels | `Esc` |
| This help | `H` |

## What exists now

**The valley.** A generated 256 m region: a town plateau with cobbled streets,
a market square and a well, a river valley with a stone bridge, forests, a
mountain rim, and "The Fallen Ring" — a ruined circle on a plateau to the west.
Everything is deterministic from the seed, and every building, prop and tree has
a stable id.

**Weaving.** Ten base spells across seven elements, a table of named recipes
(Fireball + Wind Gust → Flamethrower, Flower Growth + Plant Manipulation →
Thorned Vines, Water Jet + Frost → Sleet, …), a generic fusion rule so *any* two
spells combine into something, and element × surface reactions: fire on grass
scorches, water on stone steams, growth on soil blooms. Nothing is hardcoded per
interaction; the tables drive it.

**Paths.** 35 nodes across seven branches (Strength, Health, Mana, Agility,
Arcane, Defence, Utility) that overlap in six crossover builds — Battlemage,
Warden, Druid, Scout, Elementalist, Juggernaut. Points come from kills and
discoveries; 80 points to complete a build.

**The editor.** Press `E` while looking at a house, tree or rock to move, turn,
raise or delete it. Overrides are written to `localStorage` and re-applied when
the region regenerates, so your changes survive a reload. `window.vaelwyn.exportOverrides()`
prints them as JSON.

## Architecture

Gameplay rules are engine-free so they can be tested in node; the renderer and
the runtime are the only PlayCanvas-aware parts.

| File | Role |
| --- | --- |
| `src/world.js` | Terrain heightfield, river, roads, plots, scatter, overrides. Pure JS. |
| `src/magic.js` | Spell data, recipes, fusion, reactions, damage and cost maths. Pure JS. |
| `src/progression.js` | Path graph, allocation rules, derived modifiers, build detection. Pure JS. |
| `src/physics.js` | Kinematic capsule controller: collision, sliding, step-up, wading. Pure JS. |
| `src/textures.js` | Procedural grass/water/bark/tuft textures drawn on a canvas at load. |
| `src/renderer.js` | Builds terrain, roads, water, houses, instanced vegetation, lighting, sky. |
| `src/game.js` | Input, cameras, spell casting, enemies, HUD, panels, in-game editor, saves. |
| `index.html` | The whole interface shell. Script order matters. |

Performance notes: buildings and props are merged per house (one draw call per
material) but stay individual entities so they can be edited; vegetation and
ground cover use hardware instancing. The valley draws in roughly 600–750 calls
at 60 fps on a laptop GPU.

## Tests

```sh
for t in tests/*.test.cjs; do node "$t"; done   # rules, no browser
node tools/playtest.cjs                          # boots the real game in Chrome
```

`tools/playtest.cjs` starts the game, walks to town, casts, weaves Fireball +
Wind Gust, checks the result is Flamethrower, opens the paths panel, allocates a
node and exports overrides — failing on any console or page error. Screenshots
land in `shots/` (git-ignored).

Other tools: `tools/aerial.cjs` (aerial + town shots and draw-call stats),
`tools/street.cjs` (ground-level views), `tools/ui.cjs` (panel shots),
`tools/house-lab.html` + `tools/lab.cjs` (one house in isolation, for tuning
proportions without loading the valley).

## PlayCanvas editor integration

Not done yet, on purpose: the hosted scene is empty and a half-built scene is
worse than none. When the region is worth editing in the cloud, the plan is to
upload the GLBs and `src/world.js`, keep one disabled template entity per model
named after its GLB basename, and let the generator produce the runtime
hierarchy under a single `Region` entity. The runtime entities are not editor
entities; baking them into the scene for drag-and-drop editing is a separate
tool. The existing scene is never overwritten.

## Licence note

The model packs (Medieval Village, Stylized Nature, Fantasy Props, KayKit, …)
are the author's own purchases and are not redistributed here. Only code is
tracked. Keep the archives private.
