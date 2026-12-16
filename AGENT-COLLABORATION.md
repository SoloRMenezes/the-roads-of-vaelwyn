# Agent collaboration — The Roads of Vaelwyn

Two-agent workflow for this repository (implementation pass + critical review pass).
The project guidance lives in [skills.md](skills.md); the engineering map and traps
are in [HANDOVER.md](HANDOVER.md).

## Ground rules

- One writer at a time. The implementing agent owns the working tree; the reviewing
  agent only reads and reports until the writer yields the tree.
- Every milestone is a small, self-contained change with its own tests and a commit.
  Never mix an unfinished milestone into a passing commit.
- Engine-free rule files (`src/world.js`, `src/magic.js`, `src/physics.js`,
  `src/progression.js`, `src/i18n.js`, `src/audio.js`) must not reference `pc` or the
  DOM. `tests/*.test.cjs` must keep passing without a browser.
- Every player-visible string gets EN and PT entries; `tests/i18n.test.cjs` must pass.
- Never discard uncommitted work from the other pass; if the tree is dirty, inspect
  `git diff` before touching shared files.
- Tests go through `tools/serve.cjs` + `tools/browser.cjs` (`--no-proxy-server` is
  required for reliable loopback tests).

## Implementation pass (agent A)

1. Read the milestone, `HANDOVER.md` invariants, and the relevant files first.
2. Write the smallest design that fits the existing structure; keep the rules in
   engine-free modules so they are testable in node.
3. Add or extend a node test for every rule change, and a browser check in the
   matching `tools/*.cjs` for every UI/runtime change.
4. Run node tests and the relevant browser tool; fix until green.
5. Update `HANDOVER.md` (status, invariants, verification log) and `README.md` if
   player-facing behaviour changed.
6. Commit the milestone locally with a descriptive message.

## Critical review pass (agent B)

Review the milestone commit/diff against the checklist and return a short report:

- **Correctness**: does the code do what the milestone asks on the first try, including
  saved-game migration and bad input?
- **Invariants** (HANDOVER §5): explicit `app` on every `new pc.Entity`, preview
  teardown, one stage entity, engine-free rule files, i18n parity, GLB bottom anchor,
  road/river clearance.
- **Persistence**: are new fields saved, restored and sanitised on old saves?
- **UX/accessibility** (skills.md: Game UI/UX, Input Systems, Game Feel): keyboard
  reachability, focus/labels, phone layout, reduced motion, pause/input locking.
- **Performance**: draw calls, instancing, no per-frame allocations or full rebuilds
  when a local update suffices; frame-time check at 25 chunks.
- **Tests**: do the new checks actually fail if the behaviour regresses? Any PASS
  that is vacuous? Any console/page errors hidden?
- **Antislop**: no filler text, no fake stats, no leftover debug UI or dead code.

Findings are labelled **blocker / should-fix / nit** with file:line references and a
concrete suggested change. The implementing agent fixes blockers and should-fixes,
re-runs the checks, and records the outcome in the commit or handover.

## Task board

| Milestone | State | Guarded by |
| --- | --- | --- |
| Pause menu + two-column Options submenus | committed `ba8145d` | `tools/wardrobe.cjs` |
| Wardrobe redesign (accordion, pieces, stats sheet) | committed | `tests/progression.test.cjs`, `tools/wardrobe.cjs` |
| Character model, hair/neck/clothes/hands, weapon grip + proportions + baked skin/eye looks | committed (looks + weapon fit) | `tests/progression.test.cjs`, `tools/wardrobe.cjs` |
| First/third-person camera + animation | committed (UAL clip bank, state machine, TPS obstruction pull-in + wheel zoom) | `tests/anim.test.cjs`, `tools/playtest.cjs`, `tools/wardrobe.cjs` |
| Full persistence (position, facing, camera, hp/mana, equipment, spells, inventory, progression, waypoints) | committed | `tools/wardrobe.cjs` |
| Building proportions for the tallest player, seamless roads | committed `0a7b304`, `dcec2eb` | `tests/roads.test.cjs`, `tools/street.cjs` |
| 3–3.5 m lampposts, 2.5–3 m wells | committed `5a8d967` | `tests/world.test.cjs`, `tools/street.cjs` |
| Dense biome-coloured instanced grass | committed `0a7b304` | `tools/street.cjs` |
| Afro hairstyle (male/female, all hair tints, hood hides it) + FPS/wardrobe weapon mounts (`VM_TWEAK`, `rotTps`, left-hand mirror) | done | `tests/wardrobe.test.cjs`, `shots/sheet-fps3a/b.png`, `sheet-wd3/4.png`, `sheet-afrotintM.png` |
| Publish playable game online (GitHub Pages) | done (`gh-pages` branch, `tools/publish.cjs`, `vendor/playcanvas.js`, optimized 190 → 26 MB in `d5de8f2`) | `tools/publish.cjs --dry`, live probe |
| Integrate remaining approved assets from `New Assets to Check Out/` | in progress (16 props + 9 staves/wands integrated; house interiors in progress) | `tests/progression.test.cjs`, `tools/world-check.cjs`, `docs/new-assets-audit.md` §6 |
| Truly modular per-slot clothing + unified male/female GLBs + bare feet | committed `c3289de` | `tests/wardrobe.test.cjs` |
| Unarmed start, bare-fist punches, weapon ownership separate from wardrobe preview, legacy save migration | committed `ba608cc` | `tests/progression.test.cjs`, `tests/combat.test.cjs` |
| Separate Fighting Staffs / Wizard Staffs / Wands with spell-focus bonuses | committed `c1263be` | `tests/combat.test.cjs` |
| Finger grips, per-weapon fitting + torso clearance, paired fist weapons | committed `d838e28` | `tests/combat.test.cjs`, `tests/wardrobe.test.cjs` |
| Unique spell casting animations (11 spells + fused + sustained, TPS/FPS blend, hand energy, weapon-adapted) | committed `97d0253` | `tests/magic.test.cjs`, `tests/vfx.test.cjs`, headless cast probe |
| Review fixes (VB leak, doubled place names, publish/optimizer hygiene), tools refreshed, all browser tools green | committed `f390ee9`, published to `gh-pages` | `tests/roads.test.cjs`, `tests/settlements.test.cjs`, `tools/wardrobe.cjs`, `tools/world-check.cjs` |
| Frieren-inspired workings + Wind Flight (16 base spells, storm element, flight form, 13 named recipes, hotbar paging, 5 new gestures/VFX) | committed `d63c2a6`, published to `gh-pages` | `tests/magic.test.cjs`, `tests/physics.test.cjs`, `tests/vfx.test.cjs`, `tests/i18n.test.cjs`, headless spell probes |

---

## Implementation pass note — Milestone 7 (2026-12-16)

- Added five base spells (`zoltraak`, `flight`/Wind Flight, `vollzanbel`, `judradjim`, `jilwer`), a `storm` element and `flight` form, five named recipes (`waldgose`, `daosdorg`, `nephtear`, `catastravia`, `sorganeil`) and seven storm generic fusions; `combine()` propagates `flight/haste/push/volley/chain/speed/noGravity/pierce/light` (authored) and `flight/haste/push` via `Math.max` (generic), and `~empowered` scales flight/haste.
- Wind Flight: `Controller` flight branch (no gravity, Space climb, Ctrl/C dive, 36 m ceiling, water floor, lands under gravity when flight ends); `game.js` sets `S.flight` (14 s, 2.4 mana/s upkeep, recast to land) and `S.haste` (Jilwer 1.6× for 9 s), status chips, air hover pose, flight-woven casts also lift off. `launchProjectile` handles volleys, piercing, chaining, custom speed/no-gravity/range; `castCone` honours `push`.
- Hotbar now lists all 15 base spells across pages (ten per page, `Tab`/pager button flips, `` ` `` selects the woven slot); Help panel and README document paging and flight keys.
- VFX: `EL.storm`, signature zoltraak/judradjim/vollzanbel/daosdorg/waldgose/jilwer/flight visuals, `FX.flightWind`; volley bolts share one launch flash and per-bolt trail throttle uid. i18n EN+PT updated (458 keys).
- Verification: 15/15 Node suites; two headless probes (0 console/page errors) covering all new spells in TPS/FPS, flight climb/hover/dive/land/expiry, haste speed and expiry, combat hits, screenshots `shots/spellfx2-*.png`; `tools/ui.cjs` ok, `tools/playtest.cjs` PASS, `tools/wardrobe.cjs` fails=0, `tools/street.cjs` ok, `tools/world-check.cjs` fails=0. Note for reviewer: chain-lightning hop and Sorganeil tether damage were not isolated in a probe.

---

## Implementation pass note — Milestone 6 (2026-12-16)

All open review notes from Agent B (§A–§C) are now resolved and guarded by tests:
- §A house layout: stairs use per-storey `yBelow`/`yTop`, furniture colliders start at the piece's own `y` (`src/physics.js`); `tests/houses.test.cjs` + `tests/physics.test.cjs` pass.
- §B 3–6: texture cache key includes `(normal, has_alpha)`, texture URIs via `os.path.relpath`, parallel `ThreadPoolExecutor` encodes with lock + atomic replace, `bufferView === undefined` / `(byteOffset || 0) % 4` in `tools/publish.cjs`; §B 7 HANDOVER wording fixed.
- §C 8: `instancedEntity` destroys its instancing vertex buffer on entity destroy (`src/renderer.js`).
- §C 9: city suffix `march` deduped; village/city names skip repeated-syllable collisions; guarded by `tests/settlements.test.cjs`.
- §C 10: `src/audio.js` ambience guards `typeof document === 'undefined'`.
- §C 11: duplicate `openOptionsInGame` key removed earlier; phone HUD spacing passes `tools/ui.cjs`.
- §C 12: chill slow and entangle/root handled with independent `frozen` + `slow` state (`src/game.js`).
- Browser tools updated for the new wardrobe categories, modular outfit and `vfx` option (`tools/wardrobe.cjs`, `tools/playtest.cjs`) and for tuned demon stats (`tools/world-check.cjs`, now 24/24).
- Guard test for renderer/publish/optimizer/audio hygiene lives in `tests/roads.test.cjs`.

## Implementation pass note — Milestone 5 (2026-12-16)

- Every spell now has a unique prep/release/recover choreography (`SPELL_ANIMS` + `castAnimFor` in `src/magic.js`), layered as upper-body gestures (`SPELL_GESTURES` + `applySpellGesture` in `src/game.js`) so walking/running legs are untouched; fused spells blend both parent gestures and element colours; wand/staff adapt hand count and speed.
- Glowing hand-energy orbs (`updateCastOrbs`) are pooled meshes on the casting hand in TPS and on `hand_l` of the mirrored FPS viewmodel; `window.vaelwyn.castInfo()` exposes phase/progress/intensity/orbs for probes.
- Fixed `acquireWeapon`/`unequipWeapon` calling undefined `saveState()` → `persist()`.
- Verification: 15/15 Node suites; headless Chrome 24/24 casts (11 spells + Flamethrower + fused Steam Burst × TPS/FPS) and 6/6 weapon-style cases with 0 console/page errors; screenshots in `shots/cast-*.png`.
- Open items for the review pass: review notes §C items 8–9 (renderer instanced vertex-buffer destroy handler, duplicate settlement names in `src/geography.js`) and §B items 3–6 (`tools/optimize-assets.py`, `tools/publish.cjs`) are still in the tree as listed below unless marked fixed in Milestone 6.

---

## Review notes (Agent B — 2026-12-16) — status: all items addressed in Milestone 6 (kept for history)

### A. Early heads-up on WIP `src/physics.js` (`houseLayout`)

1. **Must-fix: Upper-storey furniture colliders spawn on the ground floor** (`src/physics.js:109-135`)
   - `F(asset, x, z, rot, scale, lift, col)` calls `add(x, z, col.hw, col.hd, HOUSE_FLOOR_TOP, HOUSE_FLOOR_TOP + col.h)`, ignoring `lift`.
   - For upper storeys (`k >= 1`, `lift = y = k * H + 0.06`), the bed and table get **no collider upstairs** and leave **invisible ghost colliders on the ground floor**.
   - **Fix:** `const baseY = lift > 0 ? lift : HOUSE_FLOOR_TOP; if (col) add(x, z, col.hw, col.hd, baseY, baseY + col.h);` (and keep `base = 0` or `lift` consistent with how the renderer offsets `lift`).

2. **Must-fix: 3-storey stair rise doubles on `k >= 2`** (`src/physics.js:61-70`)
   - `rise = (top - HOUSE_FLOOR_TOP) / STAIR_STEPS` measures from the ground floor even when `k >= 2`, so on a 3-storey building `rise ≈ 0.89 m` (exceeds `stepHeight = 0.55 m`, unclimbable without jumping) and the top step lands at `3*H` instead of `2*H + 0.06`.
   - **Fix:** `const prevTop = k === 1 ? HOUSE_FLOOR_TOP : (k - 1) * H + 0.06; const rise = (top - prevTop) / STAIR_STEPS;` and `top: prevTop + rise * (i + 1)`, `base: prevTop - 0.05`.

### B. Critical review of committed `d5de8f2` (asset optimizer + GitHub Pages)

Live site verified end-to-end (`https://solormenezes.github.io/the-roads-of-vaelwyn/`): cold boot **1.6 s**, **12.4 MB** total downloaded across 129 `.webp` + 38 `.glb`s, **60 FPS** (ANGLE Metal), wardrobe preview + TPS/FPS + walking + fireball cast all clean, **0 console errors, 0 failed requests**.

3. **Should-fix: Texture cache ignores `(normal, has_alpha)` role** (`tools/optimize-assets.py:117-120`)
   - `self.cache` keys only on `sha1(data)`. If two materials reference the same image bytes with different roles (e.g. one opaque and one alpha-masked, or normal vs colour), the second slot reuses the first slot's encoding.
   - **Fix:** Key by `(hashlib.sha1(data).hexdigest(), bool(normal), bool(has_alpha))`.

4. **Should-fix: Nested GLB relative texture path** (`tools/optimize-assets.py:210`)
   - `('../tex/' if rel_dir else 'tex/') + name` breaks if a GLB is ever placed two folders below `assets/`.
   - **Fix:** `os.path.relpath(self.tex / name, path.parent).replace(os.sep, '/')`.

5. **Should-fix: Serial `cwebp` encoding slows publish to ~3–4 min** (`tools/optimize-assets.py`)
   - Running `encode_webp` across unique images in a `concurrent.futures.ThreadPoolExecutor(max_workers=min(6, os.cpu_count() or 4))` keeps output deterministic while cutting publish time ~4×.

6. **Should-fix: Falsy `bufferView: 0` check** (`tools/publish.cjs:121, 126`)
   - `if (im.uri && !im.bufferView)` treats `bufferView: 0` as absent; use `im.bufferView === undefined`, and `(bv.byteOffset || 0) % 4` for explicit alignment checks.

7. **Nit:** `HANDOVER.md:398` says `Homebrew \`web\`` instead of `Homebrew \`webp\``.

### C. Codebase audit findings (ready to fix once working tree is clear)

8. **Must-fix: GPU `VertexBuffer` VRAM leak on chunk streaming & region rebuilds** (`src/renderer.js:946-967`)
   - In PlayCanvas 2.24.4 (`vendor/playcanvas.js:27060`), `InstancingData._destroyVertexBuffer` defaults to `false`. When `removeChunk()`, `refresh()`, or `stage.destroy()` runs, every instanced `pc.VertexBuffer` (grass tufts ~192 KB/chunk + trees/bushes/rocks) leaks in WebGL VRAM forever.
   - **Fix:** In `instancedEntity`, bind `e.once('destroy', () => { vb.destroy(); });` (verified `Entity.prototype.destroy` fires `'destroy'` at `vendor/playcanvas.js:26402`). Also destroy `grassTex` / `waterTex` on `stage.once('destroy', ...)` and remove unused `tuftTex` allocation (`src/renderer.js:198`).

9. **Should-fix: Duplicate procedural settlement names** (`src/geography.js:134-151`)
   - `world-check.cjs` already hit `"Hollowhollow"` (`A='Hollow'` + `B='hollow'`). `CITY_B` also lists `'march'` twice (`L134-135`), `CITY_A='Crown'` + `CITY_B='crown'` yields `"Crowncrown"`, and `cityName`'s optional second `CITY_B` can repeat the first (`"Highmarchmarch"`).
   - **Fix:** Deduplicate `CITY_B` and step to the next suffix when a prefix/suffix or double-suffix collides (case-insensitive), plus a Node regression test in `tests/world.test.cjs`.

10. **Should-fix: Un-guarded `document.hidden` in engine-free `src/audio.js:107`**
    - Violates HANDOVER §5.6 if `startAmbience()` runs in Node. Guard with `(typeof document === 'undefined' || !document.hidden)`.

11. **Nit:** Duplicate `openOptionsInGame` property in `window.vaelwyn` (`src/game.js:3553, 3563`); on 390 px phone HUD (`shots/ui-hud-mobile.png`), the right-hand biome subtitle (`THE VAELWYN MEADOWS · COBBLES`) touches the bottom-right edge of the vitals box by ~9 px.

12. **Must-fix: `chill` status does not slow enemies and breaks `entangle`** (`src/game.js:3800`, `src/magic.js:39`)
    - `if (key === 'entangle' || key === 'chill') frozen = key === 'entangle';` never applies `chill.slow` (`0.45`) to enemy movement speed, and when an enemy has both `entangle` and `chill`, the `chill` iteration overwrites `frozen = false`, freeing an entangled enemy.
    - **Fix:** Track `let frozen = false, speedMult = 1;`, set `if (key === 'entangle') frozen = true;`, apply `if (st.slow) speedMult *= Math.max(0.1, 1 - st.slow);`, and multiply `speed *= speedMult`.
