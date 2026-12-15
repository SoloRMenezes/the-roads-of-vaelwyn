# Vaelwyn — Development Skills

Read this document at the start of every development session and consult it before beginning each new milestone or changing a different subsystem. These instructions apply to Freecode running DeepSeek, not just Codex.

## Project rules

- Work in this existing repository. The Roads of Vaelwyn is independent of Rod Space.
- Keep the existing PlayCanvas engine and browser architecture. Do not introduce Three.js, Godot or another engine merely because a skill includes examples for it.
- Read HANDOVER.md, README.md, recent commits and the actual source before editing. The user's latest requirements take precedence over older handover priorities.
- Preserve a working baseline and verify the current preview at http://127.0.0.1:8811/ before changing anything. Keep the latest playable build accessible. Update any existing standalone app build as well, if one exists; do not claim that a build or remote deployment exists without verifying it.
- Quality, correctness and performance take priority over saving output tokens. Use the context window efficiently, but never skip necessary investigation or tests just to shorten a response.
- Work in complete, testable milestones. Commit completed work locally, update the handover and report any publishing blocker. Do not overwrite another agent's uncommitted changes.

## How to load skills

The paths below refer to installed Markdown skill files on this Mac. Expand the home directory (~) and use ordinary file-reading tools to open SKILL.md and its relevant referenced files. Do not assume Codex-specific slash commands, hooks or subagents work in Freecode.

Read the applicable skill instructions before editing and follow them through implementation and verification. Multiple skills may be used for one task. If a skill is missing or a tool is unavailable, state the limitation and use its applicable principles manually. Do not pretend to have invoked a skill.

## Core skills

| Skill | File | When to use |
| --- | --- | --- |
| Ponytail (Lite principles) | `~/.codex/skills/ponytail/SKILL.md` | All coding tasks. Choose the simplest complete implementation, preserve working systems, and avoid needless dependencies or abstractions. |
| Ponytail Review | `~/.codex/skills/ponytail-review/SKILL.md` | Review each completed milestone: correctness, safety, realistic load, tests, performance and maintainability. |
| Game UI/UX | `~/.agents/skills/game-ui-ux/SKILL.md` | Main menu, wardrobe, pause, settings, HUD, inventory, stats, map, waypoints, guilds and screen navigation. |
| Input Systems | `~/.agents/skills/input-systems/SKILL.md` | Movement, camera, pointer lock, keyboard actions, remapping, controls and interaction. Adapt the engine-neutral principles to JavaScript and PlayCanvas. |
| Game Feel | `~/.agents/skills/game-feel/SKILL.md` | Combat feedback, spell effects, impacts, movement, animation feedback and interactions once the underlying mechanics work. |
| Site Check | `~/.agents/skills/site-check/SKILL.md` | Browser and visual testing, responsive layouts, WebGL failures, performance and final verification. |
| Game Docs | `~/.agents/skills/game-docs/SKILL.md` | Design documentation when requested or when an existing game design document needs updating. Keep design status consistent with actual implementation. |

## Antislop design skills

Read the core Antislop skill alongside the relevant focused skills. All paths in this table are relative to:
`~/.codex/plugins/cache/created-by-me-remote/antislop/4.1.0/skills/`

| Skill | Relative file | When to use |
| --- | --- | --- |
| Antislop | `antislop/SKILL.md` | Every UI, visual design or user-facing copy task. |
| Antislop UI | `antislop-ui/SKILL.md` | Layout, typography, colour, visual hierarchy, interaction styling and animation. |
| Antislop Human | `antislop-human/SKILL.md` | Accessibility, contrast, keyboard focus, readable text and meaningful interaction states. |
| Antislop Pixel | `antislop-pixel/SKILL.md` | When recreating an attached screenshot or measuring a visual reference. Preserve Vaelwyn's aesthetic where the reference is only for layout. |
| Antislop Layoutmobile | `antislop-layoutmobile/SKILL.md` | Responsive layouts and smaller displays; keep keyboard/mouse gameplay usable on the target Mac. |

Use the reference images when supplied. Apply Antislop to the relevant UI work, not backend-only world simulation or tests. Do not mistake a visually attractive screenshot for a working feature.

## Apply the right skills to each subsystem

- Menus, wardrobe, stats, maps: Game UI/UX + Antislop Core, UI and Human; Pixel if a reference is supplied; Input Systems for controls and focus.
- Movement, first/third person, camera, controls: Input Systems + Ponytail; Game Feel for responsive visual feedback; test both perspectives.
- Combat and spells: Game Feel + Input Systems + Ponytail Review. Verify simulation and damage rules before polishing effects.
- Terrain, roads, grass, settlements, interiors and equipment: Ponytail + Ponytail Review + Site Check. Use the existing PlayCanvas APIs and inspect actual assets, their dimensions, origins, rigs, materials and licences. Profile chunk generation and rendering.
- Persistence, accounts, multiplayer and guilds: Ponytail + Ponytail Review. Test saved state, migrations, failure recovery, server authority and the effect of changes on existing characters. Never load a remote player's terrain on another client's laptop merely to synchronise their location.
- Release and regression checks: Site Check + Ponytail Review, existing project tests and real interactive playtests. Use Game Docs when applicable to keep design documentation accurate.

## Project-specific quality gates

Before declaring any milestone finished:

1. Run the existing relevant Node tests and browser tools. Add focused regression tests for changed behaviour. Use the current project's actual test commands; don't assume old handover commands are still valid.
2. Open the latest game and exercise the feature end to end. Capture and inspect screenshots when changing visuals. Test the previous working gameplay for regressions.
3. Confirm no new console errors, missing assets or broken controls. Check English and Portuguese strings where UI changes.
4. Test body types, height extremes, equipment alignment and collisions where relevant. Check first- and third-person views independently.
5. For world changes, check deterministic generation, wrapping, chunk seams, transitions and bounded memory. Profile actual frame time, draw calls and loaded chunks on the M1 MacBook Air where possible. Do not present headless software-renderer FPS as real-device FPS.
6. For save changes, test quit/rejoin and reload, including exact position and facing direction. Ensure surrounding chunks and colliders exist before spawning.
7. For menu changes, verify that Escape/Resume/Options/Quit work, player input is correctly disabled while menus are open, and the world and damage continue running.
8. Review the diff, fix discovered defects, and keep source, assets and documentation consistent. Commit tested milestones and keep the preview running. If a hosted or app build is not available, say so.
9. Record unfinished work and verification limits in HANDOVER.md. Never claim a visual or gameplay test passed if it was not performed.

## Skills not to use by default

- Advisor and Duel: depend on Codex-specific workflows or separate model sessions. Do not assume Freecode has Astra access.
- Three.js-specific skills: not applicable to Vaelwyn's PlayCanvas engine. Use only transferable concepts if necessary, never their engine-specific code.
- Caveman: token-output compression is not a priority for this project.
- FreeRide: unrelated to this development workflow.

Do not load all skill content indiscriminately. Load every skill relevant to the active milestone, then re-consult this index when switching tasks. This is about applying the instructions, not merely mentioning skill names.
