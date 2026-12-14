# Vaelwyn procedural region — first prototype

This is a local PlayCanvas-engine prototype, not a change to the hosted editor scene 2705480. Existing project and downloads are untouched.

## Local setup after cloning

This repository tracks prototype source only. The original model packs, generated GLB files, and screenshots are excluded; keep the original archives private and respect their licences.

1. Run `npm ci`.
2. If the local `assets/` directory is missing, place the original archives and cobblestone texture in `~/Desktop/The Roads of Vaelwyn` (or set `VAELWYN_ASSET_DIR` to their location).
3. From the repository directory, run `python3 extract-assets.py` and `python3 extract-props.py`. These read the archives without modifying them.
4. Run `node test-world.cjs` to test generation.

## Preview
Double-click `Play Vaelwyn.command` on macOS, or run `python3 dev-server.py` from this folder and open http://127.0.0.1:8765/. The browser automatically reloads when game source or generated assets change. Keep the server running during development. The server is local-only; refreshing resets the current play session. Change the seed or switch to first-person Walk; click the scene to capture the mouse; WASD, Shift, Escape.

## Integrate with hosted PlayCanvas
1. Upload `vaelwyn-region.js`, `world-config.json`, the desired GLB models in `assets/`, and cobblestone.png. Keep imported source textures/models private according to their licences.
2. Make a disabled TemplateRoot entity containing one entity per named model. Name each entity exactly as its GLB basename. Use the render assets from the imported containers.
3. Create a separate Region entity and attach the vaelwynRegion script. Assign TemplateRoot, configuration, and cobblestone. Launch. The generated hierarchy is runtime-only; the existing editor scene is not overwritten.
4. Adjust seeds/counts and placement overrides. For example, `"overrides":{"house-01":{"x":18,"z":-12,"rotation":90},"tree-010":{"disabled":true}}`. The manual override list persists as project JSON; generated runtime entities are not directly persisted as editor entities. A future editor baking tool can materialize them for drag-and-drop editing.
5. The preview uses a height-sampled walkthrough with basic building/tree/river collision, not Ammo physics. Integrate with the project's existing character controller using actual terrain/structure collision before production. Well and street lamps use converted OBJ models. Indoor scenes/dungeons, combat, and chunk streaming are not implemented yet.

The environment uses configuration-driven layouts inspired by the OpenStudios indoor-scene tutorial, adapted to PlayCanvas. Source assets come from your downloaded model packs. Run `node test-world.cjs` to validate deterministic generation.
