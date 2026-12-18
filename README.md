# The Roads of Vaelwyn

A browser-based open-world fantasy RPG built on the PlayCanvas engine. A whole
continent grows from a single seed and streams in around you, chunk by chunk, as
you travel. Fate rolls your people, you dress your traveller in the Wardrobe,
follow the great roads out of Hollowmere across the river and into the wilds,
**weave spells together**, and spend hard-won points on seven overlapping paths
that grow into a class of your own — taking up a calling mid-journey when you
are ready. The whole game speaks English and Portuguese.

This repository is the game. It runs locally, in a browser, straight from this
folder, and is also published on GitHub Pages. The hosted PlayCanvas editor
scene (2705480) is untouched and still empty; integration into it is a later,
separate step.

## Play it

**Online:** <https://solormenezes.github.io/the-roads-of-vaelwyn/>

The first load pulls the world models (about 190 MB of GLBs), so give it a
moment on the title screen before pressing Singleplayer; afterwards the browser
caches them. The page is served from the `gh-pages` branch, which holds only the
built game (no source history). The PlayCanvas engine is vendored in
`vendor/playcanvas.js` (same 2.24.4 build as `node_modules`), so a plain static
checkout runs without `npm install`.

**Locally:**

```sh
npm ci                    # once: test browser driver (and the same PlayCanvas build)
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
`python3 extract-props.py` for the world models, then `python3 extract-more.py all`
for the wardrobe characters (`assets/chars/`), all 39 weapons (`assets/weapons/`),
the 8 animation clips (`assets/anim/anim.json` from the Universal Animation Library)
and the curated sound clips (`assets/audio/`). These scripts read the original
packs in this folder and write GLBs/MP3s into `assets/`; the archives themselves
are never modified and are excluded from git. Respect the licences of the packs
you own.

## The main menu

The game opens on a title menu: **Singleplayer**, **Multiplayer** (greyed out —
coming soon), **Wardrobe**, **Achievements** and **Options**. The language toggle
in the footer switches the whole interface between **English** and **Português**.
World models load behind the title; Singleplayer unlocks when they are ready.

**Singleplayer → Wardrobe.** The first time you try to play, the Wardrobe opens
and **fate rolls your race** — a short dice animation picks one of the five
peoples below, and **Roll again** rerolls it as often as you like. Race is never
picked from a list; the one rolled when you step onto the road is saved with your
traveller (the note under the card says so on later visits). There is **no class
choice at creation**: your calling is taken up mid-game from the Paths panel.

Dress your traveller with the real character and weapon assets in a live 3D
preview (drag it to turn): body (male/female), outfit (peasant/ranger), six skin
tones, six eye colours, hair (long, buns, parted, short, afro, bald), beard,
hair colour (eight shades, which also colours the brows) and a held weapon from nine categories
(swords, axes, hammers, polearms, bows, staves & wands, daggers, shields, fists —
30 weapon styles in all, including strung bows and stacked knuckles). Skin and
eye tones are baked per combination into the character GLBs, so the chosen look
appears on the preview and the traveller on the road alike; every weapon is
rescaled to a human-sized length and gripped at its handle. Name the traveller,
type a world seed, and the build summary updates
live (race, calling, health, mana, spell power, armour, move speed, path points).
**Step onto the road** enters the world; on later visits the Wardrobe offers
**Continue the journey** for your saved traveller or **Begin a new traveller**,
which rerolls the race and replaces the save when you next enter.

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

The calling is chosen **while playing**: open Paths (`P`), pick one of the six
callings (or stay unbound — `Wanderer`) and its first art is learned at once.
Your race, calling and every point spent shape your stats. Spend into other
branches and your calling **grows into a class**: a Juggernaut who learns
rune-work becomes a Battlemage, a Scout who turns to herbcraft and lore becomes a
Druid, a Battlemage who pours everything into Arcane becomes an Archmage. The
class shown on the HUD, paths panel and save is always computed from the build,
so it changes as you do.

## Controls

| Action | Key |
| --- | --- |
| Walk / sprint / jump | `WASD`, `Shift`, `Space` |
| Look | mouse (click the canvas to capture it) |
| Cast the selected spell | left click |
| Strike with the held weapon | right click or `F` (melee swing, bow shot; bare hands punch) |
| Select a spell | `1`–`0`, `Tab` for the next page, `` ` `` for the woven one |
| Climb / dive while flying | `Space` / `Ctrl` or `C` (hold `Shift` to soar) |
| Ride a horse / switch to a carriage | `G` / `Shift`+`G` (repeat the same shortcut to dismount) |
| Weave two spells | `R` |
| First / third person | `V` (mouse wheel zooms the third-person camera) |
| Paths and points | `P` |
| Move or edit a nearby object | `E`, then `WASD`, `Q`/`E` turn, `Z`/`X` height, `Enter` save (overwrites that object's saved edit), `Del` remove |
| Save world edits | `Ctrl`/`Cmd` + `S` |
| Options (in game) | `O`, or `Esc` when no panel is open and the mouse is free |
| Close panels | `Esc` |
| This help | `H` |
| Test Bench (test mode only) | `T` |

For the Test Bench, add `?test=1` to the game URL, enter the world, and press `T`. The **Summon** tab can place any catalogued world prop, assembled house, enemy, NPC or animal in front of you; **Clear spawned** removes test summons. Summons are temporary and capped at 50. The Assets preview tab remains local-only.

Mounts are summoned for travel. The horse uses its existing walk, trot and gallop animations and can jump; the carriage moves more slowly and cannot jump. Switching mounts replaces the current ride, and the same shortcut dismounts.

### Options

Minecraft-style settings, changed live and saved in `localStorage`
(`vaelwyn.settings.v1`):

- **Quality** presets — Low, Medium, High — set resolution, render distance,
  shadows and foliage together.
- **Resolution** (50–100 %), **render distance** (Near / Normal / Far — a 3×3,
  5×5 or 7×7 chunk ring, rebuilt in place when changed), **shadows**
  (off / normal / high), **foliage** density (0–100 %), **spell effects**
  (Low / Medium / High particle budget), **field of view** (50–100°),
  **camera shake strength** (0–100 %).
- **Mouse sensitivity**, **master / effects / ambience volume**.
- **Language** — English or Português — applied instantly to every screen,
  panel, toast and HUD label without losing your place.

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
  and on without end; *The North Way* heads north and south into the wilds. Both
  are cobbled and their curves are sampled across every chunk.
- **The river** — runs north to south through the world, bridged east of town
  where the banks are graded to a crossing height so the deck sits true. Far from
  town the river swings west across the line of *The North Way*; instead of
  fording the channel, the road **bends around the river**, keeping 27 m from the
  river's centre line (a rounded blend, no kink), so the bridge stays the only
  place where a road meets the water. The bend is part of `roadNS` in
  `src/world.js`, so terrain grading, the cobble ribbon, the minimap and the
  road's surface (`stone`) all follow it automatically.
- **Hamlets** — small settlements (houses, a well, lanterns) placed on seeded
  240 m cells away from the roads and river; **ruins** on seeded 300 m cells plus
  *The Fallen Ring* and *The Frosted Barrow* near town.
- **Six biomes** — town, meadow, woodland, pinewood, wetland and highland (labels
  translate in Portuguese). Each
  has its own ground colour, tree mix, rock and bush density and grass tufts, and
  they change with distance from town and local height.
- **Shades** stream with the world too: each chunk seeds a few (sometimes an
  elite), and they are cleaned up when their chunk unloads.

**Weaving.** Fifteen base spells across eight elements, including the Frieren-inspired workings — Zoltraak's piercing lance, Wind Flight (lift off with `Space`, dive with `Ctrl`/`C`, cast again to land; it lasts 14 s and drinks mana in the air), Vollzanbel's hellfire cone, Judradjim's chained lightning volley and Jilwer's quickening stride — plus a table of named recipes (Fireball + Wind Gust → Flamethrower, Flight + Gust → Waldgose, Flight + Vollzanbel → Daosdorg, Flight + Frost Shard → Nephtear, Gleam + Fireball → Catastravia, …), a generic fusion rule so *any* two spells combine into something, and element × surface reactions: fire on grass scorches, water on stone steams, growth on soil blooms. Nothing is hardcoded per interaction; the tables drive it.

**Combat feel.** Right click or `F` strikes with whatever is in your hand: swords, daggers and axes sweep a facing arc, polearms thrust with the longest reach, hammers arc overhead and stagger, bows fire a real arrow line, staves slam, shields bash and empty hands punch. Each weapon category has its own damage, reach, arc, cooldown and swing motion, scaled by the Strength path (`power`, `knockback`, and `Spellblade`'s charged strike after a cast). Strikes draw a reach ring and a swept slash trail, burst sparks or slash flashes on creatures, and pick surface-aware hits on soil, stone, wood or water when they meet the world. Hostiles stagger and recoil; landed blows add a short hit-stop and a trauma-based camera shake (summed sines, amplitude squared, strength adjustable 0–100 % in Options → Accessibility). Enemy arrows and bolts are particle streaks rather than shapes, and first person shows the traveller's own rigged arms and weapon in a live viewmodel that mirrors the swing/cast one-shots of third person.

**Settlement dressing.** Villages and towns carry their trade on the skyline: a barn on the edge of every inhabited site, a windmill where the wind is wanted, hedge rows beside the green, fair tents in towns, and — wherever the land meets water — a timber harbour with a plank jetty, mooring posts, a moored rowboat (sometimes a second beached one), anchor, rope coil, flag, cannon and cargo. Towns and cities place a siege launcher and masonry stores beside every gate. Harbours are built only where the terrain really reaches the water line. Abandoned settlements keep toppled furniture and a forgotten chest among the broken walls. Every piece has a collider where it stands in the way.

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
active spell pill, status chips while flying or hasted, a hotbar of ten spells
per page (`Tab` flips pages, the woven spell sits on the last page and on `` ` ``),
and a pointer toward the nearest ruin or hamlet. It adapts down to phone widths:
slim top-left vitals, smaller minimap, compact hotbar rows.

**Sound.** 71 curated clips from the sound packs (footsteps per surface, jump and
landing, casting per element, impacts, hits, defeat, discoveries, UI clicks,
calling, achievement, generation ticks) play through a small pooled player
(`src/audio.js`); the wind/ambience bed stops when the tab is hidden and when you
return to the title. Volumes follow Options.

**Achievements.** Twelve achievements (first steps, first weave, taking a
calling, first shade, elites, regions, path points, the editor, …) unlock with a
toast and are listed with dates on the **Achievements** screen.

**Runs on modest laptops.** HUD bars refresh at 10 Hz, labels at 5 Hz, the
minimap a few times a second, achievements once a second; the world is not drawn
at all behind menus and its chunks only rebuild when streaming options change.
If the frame rate stays under 24 fps for a few seconds after starting, the Low
preset is applied once (with a toast, and it can be raised again in Options).
Skin (`MI_Skin_0..5`) and eye (`MI_Eyes_<eye>_<skin>`) textures are baked by
`extract-more.py` into the character GLBs; the runtime only picks materials and
toggles the `eyes_<i>` node, so nothing is tinted or cloned for those. Weapon
length, grip point and hand mount live engine-free in `src/progression.js`
(`WEAPON_FIT`, `WEAPON_MOUNT`, `weaponFit`). Nine extra staves and wands come
from the approved new packs (`extract-new.py`: the StationSupply crystal staff
and wooden wand, plus seven hand-painted Fantasy Staffs — oak, ember, frost,
willow, cleric, wraith and archmage), each with its own fit entry and name.

**Animation.** `python3 extract-more.py anims` retargets eight clips from the
Universal Animation Library (idle, walk, jog, sprint, jump loop, jump land,
sword attack, spell shot) by joint name onto the traveller's 65-joint rig and
writes them to `assets/anim/anim.json` (≈250 KB). The runtime crossfades
between locomotion clips by ground speed, plays a landing crouch on touchdown,
swings the weapon (or throws the palm forward for a staff, bow or empty hand)
when a spell is cast or a weapon strike lands, and drives the wardrobe
preview's idle with the same clips. If the bank is missing the old procedural poses still drive the rig. The
third-person camera pulls in along the eye-to-camera line when a building, tree,
rock, prop or the ground is in the way and eases back out; the first-person
camera keeps head bob and hides the body. The first-person viewmodel is the
traveller's own rigged arms mirrored so the raised hand holds the weapon on the
right of the screen; each weapon category has its own pose tweak (long-hafted
weapons bend back to keep their heads in frame, shields tuck lower-left scaled
down), and the body/wardrobe mount pitches weapons upright (bows show their
full arc).

The wardrobe's preview is a second PlayCanvas application that is torn down the
moment you leave the Wardrobe, and every entity is created with an explicit
application so the two never mix.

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
| `src/physics.js` | Kinematic capsule controller: collision, sliding, step-up, wading. Pure JS. |
| `src/textures.js` | Procedural grass/water/bark/tuft textures and the road cobbles, drawn on a canvas at load. |
| `src/progression.js` | Races, callings, path graph, allocation rules, derived modifiers, grown classes, mid-game `takeCalling`. Pure JS. |
| `src/i18n.js` | English and Portuguese dictionaries, `t/L/apply`, DOM translation via `data-i18n`. Pure JS. |
| `src/audio.js` | Pooled sound player, ambience scheduler, volumes, surfaces, play log. Pure JS (no engine). |
| `src/renderer.js` | Streams chunks: terrain, road ribbons, water, merged houses, ruined walls, instanced vegetation and tufts, sky, sun — all under one stage entity per build. |
| `src/game.js` | Runtime: main menu, wardrobe + 3D preview, options, achievements, input, cameras, casting, enemies, streaming driver, HUD/minimap, panels, editor, saves. |
| `index.html` | The whole interface shell (menu, wardrobe, options, achievements, HUD, panels, responsive CSS). Script order matters. |

Street lamps stand 3.48 m tall, wells 3.0 m and house storeys 3.59 m with 2.42 m doorways, scaled above the tallest traveller (about 2.08 m with hair and the height slider). Ground cover is dense instanced grass tinted per biome, with a sunlit variant mixed in; the grass-density option adds up to about 60,000 tufts across the loaded chunks. Roads and lanes are built as continuous miter-joined strips clipped exactly to each chunk, subdivided every two metres to follow the terrain, with texture coordinates carried along the curve so the paving runs unbroken across chunk borders. Notes on the streamed renderer: every chunk owns its own merged terrain and road
mesh, its water tile and its instanced scatter sets (tree/rock/bush and grass tufts), so unloading a chunk frees
everything it owned. Buildings are merged per house into a handful of material
groups but remain individual entities for editing. The bundled GLBs are authored
bottom-anchored (base at y = 0), so placement uses their base heights directly.
The 25-chunk ring draws in roughly 800–1100 calls at 60 fps on a laptop GPU
(measured headless via SwiftShader; real GPUs will be faster).

## Tests

```sh
node tools/serve.cjs 8811 &                     # static server for the browser tools
for t in tests/*.test.cjs; do node "$t"; done   # rules, no browser
node tools/playtest.cjs 8811                    # boots the real game in Chrome
node tools/wardrobe.cjs 8811                    # menu, wardrobe, options, languages, saves
node tests/roads.test.cjs                       # road ribbon seams, joins, clipping
```

`tools/playtest.cjs` clears the save, starts Singleplayer, waits for the fate
roll in the Wardrobe, rerolls, picks a look, names the traveller Elowen and
enters the world. It checks the streamed chunk stats, teleports to (600, −400)
and back to confirm chunks swap, enemies are cleaned up and markers change,
weaves Fireball + Wind Gust into Flamethrower, fires it at a shade, opens the
paths panel, takes the Druid calling mid-game, allocates a node, then checks the
traveller and rolled race persisted — all while failing on any console or page
error. Screenshots land in `shots/` (git-ignored).

`tools/wardrobe.cjs` exercises the whole new front end: title menu state, the
random race roll and reroll, look edits and live preview, options presets and
sliders, EN↔PT switching on the title, options and in-game, the achievements
list, entering the world with the wardrobe look, walking/jumping audio, third
person, casting, taking a calling and allocating a node from Paths, weaving,
in-game options with a render-distance rebuild (and checking draw calls return to
normal afterwards), reloading to the saved traveller, continuing at the same
position, facing, camera mode, vitals and woven spell, and starting a fresh
traveller. The save is autosaved every 15 seconds while playing and on exit.

Other tools (all take an optional port, default 8811, and need a static server
serving the repo):

- `tools/ui.cjs` — desktop title fit, options and achievements screens, wardrobe
  and look edits, HUD, paths with calling cards, weave and help panels, plus a
  390×844 phone pass measuring title/wardrobe overflow, HUD boxes, hotbar rows
  and toast overlap.
- `tools/street.cjs` — ground-level views across the world: town streets, square,
  spawn road, riverside, bridge on-road and from the bank, the Fallen Ring and a
  located pinewood chunk.
- `tools/aerial.cjs`, `tools/lab.cjs`, `tools/house-lab.html` — aerial views and
  isolated house lab for tuning proportions.

`tests/world.test.cjs` also guards the river crossings: the east road runs dry
either side of the bridge, and over ±2600 m the north road never comes closer
than 27 m to the river and always stays above the water line (checked on several
seeds, including seed 336's *Windworn Thicket*, where the old road dropped into
the gorge).

## PlayCanvas editor integration

Not done yet, on purpose: the hosted scene is empty and a half-built scene is
worse than none. When the world is worth editing in the cloud, the plan is to
upload the GLBs and `src/world.js`, keep one disabled template entity per model
named after its GLB basename, and let the generator produce the runtime
hierarchy under a single `Region` entity. The runtime entities are not editor
entities; baking them into the scene for drag-and-drop editing is a separate
tool. The existing scene is never overwritten.

## Publishing

`node tools/publish.cjs` rebuilds `dist/` from the runtime files on disk —
`index.html`, `src/`, `vendor/playcanvas.js` and the built `assets/` — checks
that every world model, character, weapon, animation clip and audio file is
present, and force-pushes `dist/` as the single commit of the `gh-pages` branch.
`node tools/publish.cjs --dry` only builds and checks `dist/`, which you can
serve with `node tools/serve.cjs 8812 dist`. The publish also runs
`tools/optimize-assets.py` over `dist/` (needs `cwebp` from `brew install web`):
it deduplicates the embedded textures across GLBs into shared WebP files and
repacks the models, shrinking the bundle from ~190 MB to ~26 MB. The build
relies on the git-ignored asset folders, so run the extraction scripts first
on a fresh checkout. GitHub Pages serves the site at
<https://solormenezes.github.io/the-roads-of-vaelwyn/>.

## Licence note and credits

The model packs (Medieval Village, Stylized Nature, Fantasy Props, KayKit, …)
are the author's own purchases and are not redistributed here. Only code is
tracked. Keep the archives private.

Props extracted from the packs in `New Assets to Check Out/` by `extract-new.py`
(see `docs/new-assets-audit.md` for the full licence verdict of all 15 packs):

- **50 Medieval Props** — Agent On Air, CC0 1.0. Market stall, apple basket, hay bale, sack, cauldron, firewood, signpost.
- **Medieval Market Props** — **3D Models by Danny – https://typetreestudio.com**, CC BY 4.0. Small market stall, apple crate, market table.
- **Interior** — zappypixel, free for commercial use. Inn table, shelf, pot.
- **Shared World Props** — Bitwise Gaming, free for commercial use. Barrel, notice board and the standing stones used as settlement waypoints.

Not used: Mythforge Arsenal and Japanese Weapons (no licence statement found)
and Mega Vegetables Mobile (non-commercial licence).


### Current controls

G opens the grimoire. Q/E turn its spreads. H opens four pages of five quick binds; Z/X/C/V/B cast and Tab changes pages. E opens inventory. 1–9 select items. Left click attacks or uses food; right click interacts. Q drops the selected item. I/O move the camera toward third/first person. F guards. World editing is in T → Summon → Edit targeted object.
