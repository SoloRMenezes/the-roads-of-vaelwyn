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
| Publish playable game online (GitHub Pages) | done (`gh-pages` branch, `tools/publish.cjs`, `vendor/playcanvas.js`) | `tools/publish.cjs --dry`, live probe |
| Integrate remaining approved assets from `New Assets to Check Out/` | in progress (16 props + 9 staves/wands integrated; more props, swords, animals/buildings open) | `tests/progression.test.cjs`, `tools/world-check.cjs`, `docs/new-assets-audit.md` §6 |
