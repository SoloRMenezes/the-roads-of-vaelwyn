# New Assets Audit — `New Assets to Check Out/`

**Audit date:** 2026-12-15
**Scope:** all 15 packs listed in `New Assets to Check Out/sources.json`.
**Method:** archives inspected in place with Python `zipfile` (listings, byte sizes, GLB JSON chunk stats, embedded image headers). Only small licence/readme text files and the bundled PDF manual were copied to a temp directory to be read; **no models were extracted and no game code was modified.**

**Licence status key**

| Status | Meaning |
|---|---|
| **approved** | Licence inside the archive allows commercial use and does not require attribution; reselling/redistributing raw assets is prohibited. |
| **needs attribution** | Commercial use allowed, but a credit is required/expected (e.g. CC BY 4.0). Include the credit. |
| **unverified** | No licence terms inside the archive and none on the itch.io page checked; do not ship until the author confirms. |
| **incompatible** | Terms forbid commercial use or are otherwise unusable for this project. |

> All results below are from the downloaded zips, not from any newer version on itch.io.

---

## 1. Summary table

| # | Pack | Models (3D) | GLB? | Uncompressed | Licence status | Recommended |
|---|---|---|---|---|---|---|
| 1 | Interior | 14 | 14 GLB (+14 FBX) | 3.6 MB | approved | Yes |
| 2 | Mythforge Arsenal | 7 | 7 GLB | 95.9 MB | unverified | No |
| 3 | Farm Animals | 7 | 12 GLB (7 static + 5 rigged) | 101.9 MB | approved | Yes (downscale textures) |
| 4 | Shared World Props | 53 | 91 GLB (53 + 38 LOD1) | 152.4 MB | approved | Yes |
| 5 | Barrels Chests Crates | 14 | 27 GLB (13 + raw duplicates) | 310.5 MB | approved (CC0) | No as-is (heavy) |
| 6 | 50 Medieval Props | 50 | 50 GLB | 34.1 MB | approved (CC0) | Yes |
| 7 | Staffs and Wands Sample | 2 | 2 GLB (+2 FBX) | 2.3 MB | approved | Yes |
| 8 | Fantasy Swords | 100 | 101 GLB (100 + combined) | 10.6 MB | approved | Yes |
| 9 | Japanese Weapons | 11 | 11 GLB | 46.1 MB | unverified | No |
| 10 | Fantasy Staffs | 50 | 51 GLB (50 + combined) | 72.8 MB | approved | Yes |
| 11 | Siege Blocks | 7 unique (8 GLB) | 8 GLB | 3.0 MB | approved | Yes |
| 12 | Stylized Dungeon Modular Kit | 30 | 13 GLB + 17 GLTF | 250.8 MB | approved | Yes (extract selectively) |
| 13 | Stylized Pirate Props | 14 | 14 GLB (+14 FBX) | 52.7 MB | approved | Yes |
| 14 | Medieval Market Props | 17 | 17 GLB | 4.0 MB | needs attribution (CC BY 4.0, page only) | Yes |
| 15 | Mega Vegetables Mobile | 87 objects | 1 GLB | 191.0 MB | incompatible | No |

---

## 2. Pack-by-pack

### 1. Interior

| | |
|---|---|
| **File** | `New Assets to Check Out/Interior/interior__free__zappypixel.zip` |
| **Source** | https://zappypixel.itch.io/low-poly-interior-asset-pack |
| **Archive** | 3.1 MB zip · 3.6 MB uncompressed · 32 files |
| **Formats** | `.glb` ×14, `.fbx` ×14, `.png` ×3 (512×512 palette), `.txt` ×1 (licence) |
| **3D models** | 14 GLB (same 14 also as FBX) |
| **Representative models** | `bottle.02`, `bottle.06`, `bowl.04`, `bowl.05`, `box.04_animation` (has one object animation, `Cylinder.011Action`), `box.05`, `candlestick.01`, `crystal`, `ladle.02`, `paper.01`, `pot.03`, `shelf.01`, `stool.01`, `table.01` — inside `GLB format free/` |
| **Geometry** | 168–1,084 tris per model, 4,896 tris total; 96–142 KB per GLB; one shared embedded 512×512 palette |
| **Licence status** | **approved** — licence file inside archive |
| **Licence source** | `license.txt` (root of zip, "Created by zappypixel") |
| **Quotes** | "You can only use this asset pack for non-commercial and commercial projects" · "You can modify the assets" · "You can not redistribute or resale, even if modified" |
| **Attribution / commercial** | Not required / allowed |
| **Best use** | Tavern, kitchen, alchemist and cottage interiors — bottles, bowls, pots, ladle, shelf, table, stool, candlestick, paper, crystal, plus an animated box. |
| **Size warning** | None. Ideal web/PlayCanvas size; use the `GLB format free/` folder and skip the heavier FBX duplicates. |

### 2. Mythforge Arsenal

| | |
|---|---|
| **File** | `New Assets to Check Out/Mythforge Arsenal/Free Pack.zip` |
| **Source** | https://zenostudio.itch.io/mythforge-arsenal-fantasy-3d-weapons |
| **Archive** | 91.1 MB zip · 95.9 MB uncompressed · 14 files |
| **Formats** | `.glb` ×7, `.png` ×7 (preview/reference renders) |
| **3D models** | 7 GLB: `01_Silverwolf_Runic_Axe`, `02_Bloodfang_Double_Battle_Axe`, `03_Infernal_Bonecrest_Warhammer`, `04_Verdant_Sentinel_Longsword`, `05_Blackthorn_Ruby_Dagger`, `06_Gilded_Ironclad_Revolver`, `07_Dragonmaw_Gothic_Revolver` (in `Free Pack/Free Models/`) |
| **Geometry** | **~50,000 tris per weapon** (49,998–50,000); 3 embedded **2048×2048 PNG** maps per GLB; 7.7–16.0 MB per GLB (83.8 MB total, 68.0 MB of it embedded textures); `asset.generator = "ComfyUI"` |
| **Licence status** | **unverified** — no licence file inside archive, and the itch.io page shows no licence/terms section |
| **Licence source** | None in archive (`Free Pack.zip` contains only 7 GLB + 7 PNG). itch.io page (fetched 2026-12-15) has description, price, tags, "Content: No generative AI was used", but **no licence statement**. |
| **Attribution / commercial** | Unknown |
| **Best use** | None for a low-poly PlayCanvas RPG as shipped. Axes/hammer/longsword/dagger could be decimated and texture-baked, but two of the seven are revolvers (off-theme). |
| **Size warning** | **Heavy.** 95.9 MB uncompressed, individual GLBs up to 16 MB, 2048² PNG ×3 each, 50k tris per weapon. Needs heavy decimation + texture resize/bake before web use. |

### 3. Farm Animals

| | |
|---|---|
| **File** | `New Assets to Check Out/Farm Animals/handpainted_farm_animals.zip` |
| **Source** | https://themodelguy.itch.io/stylized-farm-animals-3d-pack-7-models-5-rigged-idle-walk-glb |
| **Archive** | 100.0 MB zip · 101.9 MB uncompressed · 48 files |
| **Formats** | `.glb` ×12, `.png` ×28 (21 at 2048×2048, 7 at 1024×1024), `.json` ×7 (rig reports), `.txt` ×1 (licence) |
| **3D models** | 7 animals: `barn-goat`, `chunky-pig`, `dairy-cow`, `draft-horse`, `farm-dog`, `rooster-chicken`, `woolly-sheep`. Each has `<animal>/model.glb` (static); `rigged.glb` exists for pig, cow, horse, dog and sheep (1 skin, 27 joints, 4 clips: `idle`, `walk`, `trot`, `eat`). Goat and rooster are static only. |
| **Geometry** | 9,000 tris per animal; 2.6–6.4 MB per GLB (64.2 MB total, 59.5 MB embedded); 3 embedded 2048² PNG per GLB (basecolor, normal, roughness) |
| **Licence status** | **approved** — licence file inside archive |
| **Licence source** | `handpainted_farm_animals/LICENSE.txt` ("Forge Studios asset licence") |
| **Quotes** | "You may use these models in personal and commercial projects and modify them. Credit is appreciated, not required." · "You may not resell or redistribute the models themselves (modified or not) as an asset pack, and you may not use them to train AI models." · "These models were created with AI tools, then cleaned, rigged and optimised by us." |
| **Attribution / commercial** | Not required / allowed |
| **Best use** | Farm/pasture animals: cow, pig, sheep, horse, goat, rooster, dog. Static models drop straight in; the 5 rigged GLBs give idle/walk/trot/eat for PlayCanvas animation. |
| **Size warning** | **Heavy textures.** 100 MB zip; every animal embeds three 2048² PNGs (2.6–6.4 MB per GLB). Downscale to 512–1024 px (or use KTX2) before shipping to web. |

### 4. Shared World Props

| | |
|---|---|
| **File** | `New Assets to Check Out/Shared World Props/SharedWorldProps.zip` |
| **Source** | https://bitwisegaming.itch.io/shared-world-props |
| **Archive** | 116.2 MB zip · 152.4 MB uncompressed · 359 files |
| **Formats** | `.glb` ×91, `.fbx` ×91, `.jpg` ×121 (loose textures), `.png` ×53 (previews + emissive), `.txt` ×2 (licence, readme), `.json` ×1 (manifest) |
| **3D models** | **53 models** = 15 rigged/animated (characters `knight`, `farmer`, `villager_woman`, `fairy`; animals `horse`, `stag`, `cow`, `sheep`, `pig`, `goat`, `rooster`, `wolf_grey`, `wolf_alpha`, `wolf_white`, `wolf_pup`) + 38 static props, each static model with a `_lod1` variant → **91 GLB** (53 main + 38 LOD1). |
| **Representative models** | Buildings: `cottage`, `barn`, `windmill`, `chicken_coop`, `ruined_chapel`, `watchtower`, `market_stall`, `fair_tent`, `shrine_altar`. Trees/plants: `oak_tree`, `birch_tree`, `fir_tree`, `willow_tree`, `apple_tree`, `bush`, `tree_stump`, `hedge`, `mushroom_cluster`, `crystal_cluster`. Village props: `iron_cauldron`, `stone_well`, `fence_kit`, `barrel`, `horse_cart`, `wheelbarrow`, `hay_bales`, `scarecrow`, `water_trough`, `lamp_post`, `hanging_lantern`, `bench`, `notice_board`, `sled`, `rowboat`, `airship`, `wooden_bridge`, `training_dummy`. Rocks: `standing_stones`. |
| **Geometry** | 91 GLB total 74.4 MB (47.4 MB embedded); props use LOD1 at 40 % tris (e.g. `barrel.glb` 800 tris / `barrel_lod1.glb`; `market_stall` 8,000 → 3,200). Characters/animals are 9.4k–19.1k tris with 4–12 clips; 6 articulated props animate (windmill, watchtower, horse_cart, wheelbarrow, rowboat, airship). |
| **Licence status** | **approved** — licence file inside archive |
| **Licence source** | `SharedWorldProps/LICENSE.txt` ("Copyright (c) 2026 Bitwise Gaming") |
| **Quotes** | "use these models, textures and animations in any number of commercial and non-commercial projects (games, apps, videos, renders, print, prototypes), with no revenue cap and no royalty" · "Attribution is not required but always appreciated: \"Models by Bitwise Gaming\"." · "You may not: resell, sublicense or redistribute the models as models, on their own or in another asset pack, template or library, modified or not" · "use any part of this pack to train, fine-tune or improve an AI or machine-learning model" |
| **Attribution / commercial** | Not required / allowed |
| **Best use** | The strongest world-building pack: village buildings with LOD1 (cottage, barn, windmill, market stall, watchtower, ruined chapel), trees, farm animals, villagers, and market/farm props. GLBs are self-contained and include real LODs. |
| **Size warning** | Moderately heavy. 116 MB zip; 2048² textures on characters, animals, buildings and the five full-size trees (downscale for mobile). FBX duplicates are not needed for PlayCanvas. Rigged GLBs are standard skinned glTF; no LODs for rigged models. |

### 5. Barrels Chests Crates

| | |
|---|---|
| **File** | `New Assets to Check Out/Barrels Chests Crates/free-barrels-chests-crates-3d-glb.zip` |
| **Source** | https://stuffin3dcom.itch.io/free-barrels-chests-crates-3d |
| **Archive** | **300.1 MB zip** · **310.5 MB uncompressed** · 29 files |
| **Formats** | `.glb` ×27, `.txt` ×2 (licence, readme) |
| **3D models** | **14 models** in 27 GLB (13 have a `-raw.glb` duplicate): `aged-wooden-barrel`, `aged-wooden-barrel-worn`, `golden-bound-barrel`, `iron-banded-barrel`, `old-wooden-barrel`, `rustic-hemp-barrel`, `medieval-wooden-crate`, `provence-wooden-box`, `old-world-oak-chest`, `medieval-ironbound-chest`, `ironbound-treasure-chest`, `wooden-chest`, `wooden-chest-lowpoly`, `treasure-chest` |
| **Geometry** | **~29,000–30,000 tris per GLB** (805,117 tris across 27 files); 8.9–14.2 MB per GLB (310.5 MB total, 277.7 MB of it embedded); 3 embedded **2048×2048 PNG** maps per GLB; `asset.generator = "ComfyUI"` for the `-raw` files |
| **Licence status** | **approved** — CC0 1.0 public domain dedication in archive |
| **Licence source** | `LICENSE-CC0.txt` + `README.txt` |
| **Quotes** | "Stuffin3D free 3D models - CC0 1.0 Universal (public domain dedication)" · "To the extent possible under law, the author has waived all copyright and related or neighboring rights to these 3D models. You can copy, modify, distribute and use them, including for commercial purposes, without asking permission and without attribution (credit is welcome, never required)." · "AI disclosure: these models were generated with AI tools (image-to-3D) and processed in Blender." |
| **Attribution / commercial** | Not required / allowed (CC0) |
| **Best use** | Thematically a perfect fit (barrels, chests, crates, treasure chests for market, tavern, farm storage, loot), and the licence is the most permissive here. **Technically not low-poly:** each barrel/chest is ~30k tris and ~10–14 MB. Only usable after decimation + texture reduction (permitted by CC0); `wooden-chest-lowpoly.glb` and `treasure-chest.glb` are the lightest entry points. |
| **Size warning** | **Very large.** 300 MB zip, 310.5 MB uncompressed, ~12 MB average per GLB, 2048² PNG ×3 each. Lighter barrels/chests already exist in 50 Medieval Props, Stylized Pirate Props, Stylized Dungeon Kit and Shared World Props. |

### 6. 50 Medieval Props

| | |
|---|---|
| **File** | `New Assets to Check Out/50 Medieval Props/Medieval_50_GLB.zip` |
| **Source** | https://agentonair.itch.io/50-medieval-props-free-3d-pack |
| **Archive** | 32.7 MB zip · 34.1 MB uncompressed · 52 files |
| **Formats** | `.glb` ×50, `.txt` ×2 (`README.txt`, `LICENSE.txt`). Note: README lists `fbx/` and `previews/` folders, but **this zip contains only `Medieval_50/glb/` + docs**. |
| **3D models** | **50 GLB**, one per model: `Medieval_01_ShieldRound`, `02_ShieldHeater`, `03_Longsword`, `04_BattleAxe`, `05_Mace`, `06_Spear`, `07_WarHammer`, `08_Longbow`, `09_Crossbow`, `10_Helmet`, `11_WeaponRack`, `12_Banner`, `13_Table`, `14_Bench`, `15_Stool`, `16_Chair`, `17_Bed`, `18_Wardrobe`, `19_Bookshelf`, `20_Anvil`, `21_Grindstone`, `22_Well`, `23_Cart`, `24_Wheelbarrow`, `25_HayBale`, `26_WaterTrough`, `27_MarketStall`, `28_Lantern`, `29_WallTorch`, `30_Candelabra`, `31_Chandelier`, `32_Cauldron`, `33_Firewood`, `34_Sack`, `35_Bucket`, `36_AppleBasket`, `37_Tankard`, `38_Goblet`, `39_BreadBoard`, `40_Potions`, `41_Lectern`, `42_Signpost`, `43_Fence`, `44_Gate`, `45_TrainingDummy`, `46_ArcheryTarget`, `47_Tombstone`, `48_Pillory`, `49_Ladder`, `50_BarrelTap` |
| **Geometry** | 5,000 tris each (249,993 total); 0.47–1.04 MB per GLB (34.0 MB total, 23.0 MB embedded); 3 embedded **1024×1024 JPEG** maps per GLB |
| **Licence status** | **approved** — CC0 1.0 in archive |
| **Licence source** | `Medieval_50/LICENSE.txt` (full CC0 1.0 legal code) + `Medieval_50/README.txt` |
| **Quotes** | README: "License: CC0 1.0 (public domain). Use in free and commercial projects, no credit required. Credit is appreciated: \"Agent On Air\"." · "About 5,000 triangles per model, 1024x1024 textures, ~0.6 MB per GLB." · "Models are not scaled to real-world size: each fits roughly a 1-unit box. Scale them in your engine." · "Honest note: made by an AI agent (built on Claude) with AI tools, run locally" |
| **Attribution / commercial** | Not required / allowed (CC0) |
| **Best use** | Best breadth-for-size pack: market stall, apple basket, bread board, sack, barrel tap, cart, hay bale, well, fence, gate, signpost; tavern furniture and tableware; weapons/shields/helmet; town dressing. GLBs are self-contained with 1024² JPEG textures. |
| **Size warning** | Modest (32.7 MB zip). 5,000 tris per prop is slightly above true low-poly for small items; scale each model from its ~1-unit box at spawn time. |

### 7. Staffs and Wands Sample

| | |
|---|---|
| **File** | `New Assets to Check Out/Staffs and Wands Sample/StationSupply_LowPoly_Staffs_and_Wands_FREE_SAMPLE.zip` |
| **Source** | https://stationsupply.itch.io/low-poly-staffs-and-wands-free-sample |
| **Archive** | 2.2 MB zip · 2.3 MB uncompressed · 8 files |
| **Formats** | `.glb` ×2, `.fbx` ×2, `.png` ×2 (512×512 base colour), `.txt` ×1 (licence), `.md` ×1 (readme) |
| **3D models** | 2 GLB: `staff_crystal.glb` (1,644 tris, 1.6 m), `wand_wooden.glb` (1,028 tris, 0.35 m) — in `Staffs_and_Wands_FREE_SAMPLE/models/glb/` |
| **Geometry** | 456 KB and 406 KB GLBs; single embedded 512×512 base-colour texture; flat-colour style, no PBR maps; pivots at the grip |
| **Licence status** | **approved** — licence file inside archive |
| **Licence source** | `Staffs_and_Wands_FREE_SAMPLE/LICENSE.txt` |
| **Quotes** | "Use these 3D models and textures, as-is or modified ... in games, apps, films, renders, websites and other products you make, including commercial ones, in any number of projects, and ship them inside those products." · "Credit is appreciated but not required." · "You may not: Resell, sublicense, share, upload or otherwise redistribute the models or textures themselves, in original or modified form, as a standalone asset pack, model library, template, or in any product whose main value is the assets (including open-source repositories that contain the raw files)." · "Use the assets to train machine-learning models." (listed under "You may not") · "the models were generated with an AI 3D tool and cleaned up in Blender by StationSupply." |
| **Attribution / commercial** | Not required / allowed |
| **Best use** | Starting mage staff and wand for the player or an NPC spellcaster; grip-centred pivots make hand attachment easy. |
| **Size warning** | None (2.2 MB zip). Free sample of 2 from a 10-model paid pack — do not redistribute the raw files. |

### 8. Fantasy Swords

| | |
|---|---|
| **File** | `New Assets to Check Out/Fantasy Swords/LowPoly_Fantasy_Swords_GLB_v1.zip` |
| **Source** | https://gravyassets.itch.io/low-poly-fantasy-swords |
| **Archive** | 7.1 MB zip · 10.6 MB uncompressed · 303 files |
| **Formats** | `.glb` ×101 (100 individual + `Fantasy_Swords_All.glb`), `.png` ×200 (100 at 128×128 + 100 at 64×64 retro), `.txt` ×1 (licence), `.md` ×1 (readme). README mentions FBX/OBJ/blend but this zip has `Exports/GLB/`, `Textures/` and docs only. |
| **3D models** | **100 swords** in 10 themed wings (Legendary, Elemental Arcane, Dark Gothic, Royal Mythic, Eastern Exotic, …) — e.g. `Fantasy_Ashen_Knight_Longsword`, `Fantasy_Excalibur_Sovereign`, `Fantasy_Crystal_Aether`, `Fantasy_Flamberge_Inferno`, `Fantasy_Bone_Reaper`, `Fantasy_Elven_Leafblade`, `Fantasy_Sakura_Blossom` — all in `LowPoly_Fantasy_Swords/Exports/GLB/` |
| **Geometry** | 102–464 tris per sword (23,890 total); avg ~60 KB per GLB (8.3 MB total); one embedded **128×128 PNG** per GLB; combined file 4.1 MB; pivot at grip, blade along +Z |
| **Licence status** | **approved** — licence file inside archive |
| **Licence source** | `LowPoly_Fantasy_Swords/LICENSE.txt` ("Gravy Assets") |
| **Quotes** | "You may use these models and textures in any number of your own projects, commercial or not: games, films, renders, prototypes and so on. You can modify them however you like. No credit is required (credit to Gravy Assets is appreciated)." · "You may not resell or redistribute the models or textures on their own, as they are or modified, for example in another asset pack or on an asset store." |
| **Attribution / commercial** | Not required / allowed |
| **Best use** | Weapon loot/armoury variety — 100 distinct low-poly swords at near-zero size cost. **Style note:** textures are crisp **pixel-art** (128 px, Bayer-dithered, use nearest filtering) and blades sit along +Z, so they may need reorientation and will read more retro than hand-painted assets. |
| **Size warning** | None — the lightest pack here (7.1 MB zip). Avoid loading `Fantasy_Swords_All.glb` in-game; use individual files. |

### 9. Japanese Weapons

| | |
|---|---|
| **File** | `New Assets to Check Out/Japanese Weapons/JapaneseWeaponsPack_GLB_itch.zip` |
| **Source** | https://gravyassets.itch.io/japanese-weapons |
| **Archive** | 44.7 MB zip · 46.1 MB uncompressed · 12 files |
| **Formats** | `.glb` ×11, `.md` ×1 (readme only) |
| **3D models** | 11 GLB: `SM_Katana`, `SM_Katana_Saya`, `SM_Wakizashi`, `SM_Wakizashi_Saya`, `SM_Tanto`, `SM_Tanto_Saya`, `SM_Nodachi`, `SM_Nodachi_Saya`, `SM_Yari`, `SM_Naginata`, `SM_Kanabo` |
| **Geometry** | 3,524–14,380 tris each (85,044 total); 1.9–7.5 MB per GLB (46.1 MB total, 43.8 MB embedded); 3 embedded **2048×2048 PNG** maps per GLB; single mesh/material; real-world metres, +Y up |
| **Licence status** | **unverified** — **no licence file inside archive** (only `README.md`, which documents files/specs but states no licence terms). itch.io page fetched 2026-12-15 also shows **no licence section** (only specs/tags and "AI Disclosure: AI Assisted"). |
| **Licence source** | None in archive; none on the itch.io page. (The author's separate Fantasy Swords / Fantasy Staffs packs ship a permissive licence, but that file is not in this zip and cannot be assumed to cover it.) |
| **Attribution / commercial** | Unknown |
| **Best use** | Feudal Japanese weapons (katana, wakizashi, tanto, nodachi, yari, naginata, kanabo + scabbards). Off-theme for a Western-medieval setting unless an eastern region/faction exists. |
| **Size warning** | 2048² PNG ×3 per weapon, 1.9–7.5 MB each; would need texture downscaling even if the licence is confirmed. |

### 10. Fantasy Staffs

| | |
|---|---|
| **File** | `New Assets to Check Out/Fantasy Staffs/LowPoly_Fantasy_Staffs_GLB_v1.zip` |
| **Source** | https://gravyassets.itch.io/low-poly-fantasy-staffs |
| **Archive** | 64.8 MB zip · 72.8 MB uncompressed · 57 files |
| **Formats** | `.glb` ×51 (50 individual + `Fantasy_Staffs_Pack_50_All.glb`), `.png` ×4 (1024×640 albedo, metallic, roughness, emission), `.txt` ×2 (readme, licence). No FBX/OBJ/blend in this zip despite the README listing them. |
| **3D models** | **50 staffs**: Arcane & Astral (01–10, e.g. `01_Apprentice_Oak_Staff`, `02_Aether_Orb_Staff`), Elemental (11–20, e.g. `11_Ember_Torch_Staff`, `16_Glacier_Snowflake_Staff`), Nature & Druid (21–30, e.g. `21_Gnarled_Branch_Staff`, `23_Stag_Antler_Staff`), Dark/Necro (31–40, e.g. `33_Lich_Crown_Staff`, `36_Soul_Lantern_Staff`), Holy/Royal (41–50, e.g. `46_Temple_Bell_Staff`, `48_Solstice_Dial_Staff`) — in `LowPoly_Fantasy_Staffs/GLB/` |
| **Geometry** | 242–1,596 tris per staff (104,288 total, avg ~1,043); 1.8–2.12 m tall, pivot at shaft bottom, +Y up; one shared **1024×640** atlas; ~1.1–1.36 MB per individual GLB (71.5 MB total), 3 embedded PNG per GLB; combined `All.glb` is 5.9 MB. The emission map is **not embedded** — it is `Textures/staffs_handpainted_emission.png` and would be wired manually for glow. |
| **Licence status** | **approved** — licence file inside archive |
| **Licence source** | `LowPoly_Fantasy_Staffs/LICENSE.txt` ("Gravy Assets") |
| **Quotes** | "You may use these models and textures in any number of your own projects, commercial or not: games, films, renders, prototypes and so on. You can modify them however you like. No credit is required (credit to Gravy Assets is appreciated)." · "You may not resell or redistribute the models or textures on their own, as they are or modified, for example in another asset pack or on an asset store." |
| **Attribution / commercial** | Not required / allowed |
| **Best use** | 50 themed magic staffs for mage NPCs, player progression or loot — five clear schools (arcane, elemental, druid, necro, holy) that map cleanly onto RPG tiers. |
| **Size warning** | Moderate (64.8 MB zip). Each staff embeds copies of the same 1024×640 atlas (3 PNGs, ~1.2 MB), so extracting 50 staffs duplicates the atlas 50 times; extract only the staffs you use, or share one material. Avoid the 5.9 MB combined file. |

### 11. Siege Blocks

| | |
|---|---|
| **File** | `New Assets to Check Out/Siege Blocks/NinefoldForge_SiegeBlocks_v1.1.6.zip` |
| **Source** | https://ninefold-forge.itch.io/siege-blocks-godot |
| **Archive** | 2.7 MB zip · 3.0 MB uncompressed · 45 files |
| **Formats** | `.glb` ×8, `.tscn` ×14, `.gd` ×10, `.md` ×5, `.py` ×4, `.png` ×1 (512² demo ground), `.sh` ×1, `.txt` ×1, `CHECKSUMS` ×1 |
| **3D models** | **7 unique pieces** (8 GLB): `brick_full` (44 tris), `brick_half` (44), `brick_tower` (44), `floor_slab` (44), `roof_pyramid` (14), `ball` (360), `launcher` (800; `launcher_LOD1` 164) — in `NinefoldForge_SiegeBlocks_v1.1.6/models/` |
| **Geometry** | 1,514 tris total; 0.29–0.37 MB per GLB (2.5 MB total); 3 embedded maps per GLB; real-world metres (brick 0.495 × 0.25 × 0.25 m, slab 0.8 × 0.8 m, roof 0.75 × 0.75 m) |
| **Licence status** | **approved** — custom Ninefold Forge licence for models/textures/scenes, MIT for scripts |
| **Licence source** | `NinefoldForge_SiegeBlocks_v1.1.6/LICENSE.md` (full terms), `LICENSE_MIT.txt` (code only), `README.md` summary |
| **Quotes** | "Use the models, textures, scenes and demo files in your own games, apps and other finished projects, **commercial or non-commercial**, with no time limit." · "**Redistribute or resell the raw assets on their own.** You may not sell, share, re-upload or give away the pack, or its source assets (the models, textures and scenes, or the .glb files), on their own or as part of another asset pack…" · "Attribution: Not required. A credit such as \"Siege Blocks by Ninefold Forge\" is appreciated." · "The pack was made with AI assistance" · "Code exception: MIT licence for the following files … This exception covers those code files only. It does not cover the models, textures or scenes" |
| **Attribution / commercial** | Not required / appreciated / allowed |
| **Best use** | Small-scale siege/castle-building or physics-destruction pieces: stone bricks, tower bricks, wooden floor slab, pyramid roof, stone ball, launcher (static prop). Good for a fort/castle construction mini-game or a siege landmark. |
| **Size warning** | None (2.7 MB). The Godot `.tscn`/`.gd` demo and physics scripts are engine-specific and **not usable in PlayCanvas**; only the 8 GLBs transfer, so any masonry physics would have to be rebuilt. |

### 12. Stylized Dungeon Modular Kit

| | |
|---|---|
| **File** | `New Assets to Check Out/Stylized Dungeon Modular Kit/StylizedDungeonKit_Free_v1.0.zip` |
| **Source** | https://nickben12.itch.io/stylized-dungeon-modular-kit |
| **Archive** | **248.7 MB zip** · **250.8 MB uncompressed** · 244 files |
| **Formats** | `.png` ×165, `.fbx` ×30, `.gltf` ×17 + `.bin` ×17, `.glb` ×13, `.txt` ×2 (licence, readme) |
| **3D models** | **30 models**: 17 modular pieces as `.gltf`+`.bin` in `StylizedDungeonKit_Free/GLTF/` — `Wall_2m_01`, `Wall_1m_01`, `Wall_Doorway_2m_01`, `Wall_Window_2m_01`, `Wall_Broken_2m_Cracked_01`, `Wall_2m_Mossy_01`, `Floor_2m_01`, `Floor_1m_01`, `Ceiling_2m_01`, `Pillar_Corner_01`, `Pillar_Round_01`, `Arch_2m_01`, `Corridor_Straight_01`, `Corridor_Corner_01`, `Stairs_01`, `Trap_Spikes_01`, `Trap_Pressure_Plate_01` — plus 13 GLB props in `StylizedDungeonKit_Free/GLB/`: `Barrel_01`, `Bench_01`, `Bones_Pile_01`, `Candles_01`, `Chest_01`, `Coins_01`, `Crate_01`, `Door_Wood_Arched_01`, `Pot_01`, `Rubble_Small_01`, `Skull_01`, `Table_01`, `Torch_Wall_01` |
| **Geometry** | Very low poly: GLB props 3,658 tris total (40–1,944 each), GLTF modular pieces 1,518 tris total (10–380 each). GLB props 20.4 MB total with embedded PNGs; GLTF pieces are tiny `.gltf`+`.bin` but **reference shared PNGs by URI** (`DungeonWall_BaseColor.png`, `DungeonWall_Normal.png`, `DungeonWall_Metallic-DungeonWall_Roughness.png`, etc.) that must sit in the same folder. Textures: 70 at 2048², 40 at 1024², 55 at 512² (hundreds of MB of PNG across `GLTF/`, `Textures/` and `Textures/Modular/`, including Dark and Catacomb tint variants). Snaps on a 2 m grid; walls 3 m high. |
| **Licence status** | **approved** — licence inside archive (Nickben12 custom) |
| **Licence source** | `StylizedDungeonKit_Free/LICENSE.txt` ("Copyright (c) 2026 Nickben12") |
| **Quotes** | "Use these assets in unlimited personal and commercial projects (games, apps, videos, renders, prototypes...), royalty free." · "Modify, recolour and combine the assets for use in your projects." · "You may NOT: Resell, redistribute, share or sublicense the assets themselves, original or modified, as stand-alone files or as part of another asset pack, template or library. Claim the assets as your own creation. Use the assets as training data for AI / machine-learning models." · "Credit is appreciated but not required: \"Stylized Dungeon Modular Kit by Nickben12\"." |
| **Attribution / commercial** | Not required / allowed |
| **Best use** | Dungeon/crypt/ruin interiors and modular level building: walls, doorway, window, floors, ceiling, pillars, arch, corridors, stairs, spike trap, pressure plate, plus door, torches, candles, chest, barrel, crate, pot, bones, skull, table, bench. |
| **Size warning** | **Very large zip (249 MB)** dominated by 2048² PNG textures, with three duplicate texture sets (`GLTF/`, `Textures/`, `Textures/Modular/`) and an FBX copy of everything. Modular pieces are `.gltf` + `.bin` + shared PNGs — extract the whole `GLTF/` texture dependency set (or convert to GLB) and downscale textures; do not bulk-copy the FBX or duplicate texture folders. |

### 13. Stylized Pirate Props

| | |
|---|---|
| **File** | `New Assets to Check Out/Stylized Pirate Props/StylizedPirateProps_Free_v1.0.zip` |
| **Source** | https://nickben12.itch.io/stylized-pirate-props-free |
| **Archive** | 51.9 MB zip · 52.7 MB uncompressed · 114 files |
| **Formats** | `.png` ×84 (loose textures + previews), `.fbx` ×14, `.glb` ×14, `.txt` ×2 (licence, readme) |
| **3D models** | 14 GLB (and the same 14 as FBX): `Cannon_01` (806 tris), `Cannonballs_01` (712), `Anchor_01` (424), `Rope_Coil_01` (456), `Dock_Planks_2m_01` (32), `Dock_Post_01` (272), `Treasure_Chest_01` (126), `Coins_01` (248), `Barrel_01` (1,296), `Rum_Bottles_01` (792), `Crate_01` (164), `Cutlass_01` (272), `Pirate_Flag_01` (190), `Skull_01` (64) |
| **Geometry** | 5,854 tris total; GLB total 21.1 MB (~1.2–2.5 MB each, 20.8 MB embedded); one embedded 1024² (or 512²) PBR set per GLB; real-world metres, bottom-centre pivot |
| **Licence status** | **approved** — licence inside archive (Nickben12 custom) |
| **Licence source** | `StylizedPirateProps_Free/LICENSE.txt` ("Copyright (c) 2026 Nickben12") |
| **Quotes** | "Use these assets in unlimited personal and commercial projects (games, apps, videos, renders, prototypes...), royalty free." · "Modify, recolour and combine the assets for use in your projects." · "You may NOT: Resell, redistribute, share or sublicense the assets themselves, original or modified, as stand-alone files or as part of another asset pack, template or library. Claim the assets as your own creation. Use the assets as training data for AI / machine-learning models." · "Credit is appreciated but not required: \"Stylized Pirate Props by Nickben12\"." |
| **Attribution / commercial** | Not required / allowed |
| **Best use** | Harbour/wharf/dock dressing (dock planks and posts, anchor, rope coil, cannon, pirate flag, cutlass) and generic tavern/treasure props (rum bottles, skull, coins, treasure chest, barrel, crate). Fits a river port or coastal town; the dock and crate/barrel/chest props are setting-neutral. |
| **Size warning** | Moderate (51.9 MB zip, mostly loose PNG textures and FBX duplicates). Each GLB embeds a 1024² PBR set (~1.5–2.5 MB); skip the FBX/Textures folders for PlayCanvas. |

### 14. Medieval Market Props

| | |
|---|---|
| **File** | `New Assets to Check Out/Medieval Market Props/GLB.zip` |
| **Source** | https://typetree.itch.io/medieval-props-minipack-4-market-props |
| **Archive** | 2.8 MB zip · 4.0 MB uncompressed · 17 files |
| **Formats** | `.glb` ×17 only — **no licence or readme file inside the archive** |
| **3D models** | 17 GLB in `GLB/`: `props_applecrate_A`, `props_applecrate_B`, `props_bucket`, `props_campfire_01`, `props_cart_01`, `props_cart_02`, `props_emptycrate_A`, `props_emptycrate_B`, `props_fence_01`, `props_ironcrate`, `props_lamppost_01`, `props_marketTable`, `props_marketstall_A`, `props_marketstall_B`, `props_torch_01`, `props_waterbucket_01`, `props_woodpile_01` |
| **Geometry** | 15,610 tris total; 14 of 17 GLBs are 52–1,364 tris; the two carts are 5,460 tris each (20 nodes, 2 materials, 563 KB) — the page's "100–200 tris each" does not match the GLBs. Each GLB embeds the same **512×512 atlas PNG** (0.16 MB); 4.0 MB total |
| **Licence status** | **needs attribution** — **not stated in archive**; terms are on the itch.io page only |
| **Licence source** | https://typetree.itch.io/medieval-props-minipack-4-market-props — "LICENCE" section (fetched 2026-12-15) |
| **Quotes** | "License: CC BY 4.0 (Creative Commons Attribution 4.0 International)" · "You are free to: - Use, modify, and include these models in your personal or commercial projects. - Redistribute as part of your own games, renders, or interactive media." · "You may not: - Redistribute or resell this asset pack as-is or in a slightly modified form. - Claim the models as your own original work." · "Attribution: Credit is appreciated but not required. If you wish to give credit, you can use: \"3D Models by Danny – https://typetreestudio.com\"" |
| **Attribution / commercial** | **CC BY 4.0 requires attribution by law** even though the author's plain-English note says it is "appreciated but not required" — include "3D Models by Danny – https://typetreestudio.com" in credits to be safe. Commercial: allowed. |
| **Best use** | Excellent cheap market/farm set: two market stalls, market table, apple crates, empty crates, iron crate, buckets, water bucket, cart ×2, fence, lamppost, torch, campfire, woodpile. Complements 50 Medieval Props. |
| **Size warning** | None (2.8 MB). Watch only the two carts (5,460 tris / 563 KB each). Save a copy of the page's licence text alongside the assets since the zip has none. |

### 15. Mega Vegetables Mobile

| | |
|---|---|
| **File** | `New Assets to Check Out/Mega Vegetables Mobile/mega-vegetables.zip` |
| **Source** | https://darkcomdev.itch.io/mega-vegetables-mobile |
| **Archive** | **182.0 MB zip** · **191.0 MB uncompressed** · 16 files |
| **Formats** | `.glb` ×1, `.blend` ×1, `.png` ×4, `.dae`, `.fbx`, `.obj`, `.mtl`, `.ply`, `.stl`, `.x3d` ×1 each, `.glsl` ×1, `.py` ×1, `.pdf` ×1 |
| **3D models** | 1 GLB containing **87 fruit/vegetable/mushroom objects** (one material, 23,764 tris, 85 nodes); plus the same set as blend/dae/fbx/obj/ply/stl/x3d |
| **Geometry** | `mega-vegetables-preview.glb` is 53.7 MB with 3 embedded **4096×4096 PNG** textures (52.9 MB); separate 4096² PNGs: `mega-albedo.png` 24.0 MB, `mega-normal.png` 21.7 MB, `mega-r-rough-g-displace-b-ao.png` 13.8 MB, `mega-preview.png` 7.3 MB; `.blend` 60.2 MB; `.dae` 3.2 MB; `.obj` 2.2 MB |
| **Licence status** | **incompatible** — no licence text file, but the bundled PDF manual states a **non-commercial** licence; the itch.io page shows no licence section |
| **Licence source** | `mega-vegetables/h_3d-models-general-english-manual.pdf`, page 12, section "License and Restrictions" ("Standard Fab.com License", © Braulio Madrid, manual v1.0 20/01/2024). itch.io page (fetched 2026-12-15) has description/specs but no licence. |
| **Quotes** | "License and Restrictions — Standard Fab.com License" · "Personal Use: Products may be used for personal, non-commercial purposes. This includes use at home or in private projects." · "Prohibition of Commercial Resale: Products may not be resold for commercial purposes without prior authorization." · "No Modification or Reproduction: Modifying, copying, or reproducing the product's design or digital content for distribution or commercial use is not permitted." · "Non-Transferable License: The rights associated with the license cannot be transferred to another person." |
| **Attribution / commercial** | Not allowed commercially as stated / not specified |
| **Best use** | Would have been the crops/produce-display set (fruits, vegetables, mushrooms), but the only licence statement in the archive is non-commercial. **Do not ship in a commercial game** unless DarkcomDev clarifies the itch.io release terms in writing. |
| **Size warning** | **Very heavy:** 182 MB zip, 191 MB uncompressed, 4096² textures (53 MB inside the single GLB, 60 MB blend), all 87 items merged into one mesh/scene. Would need atlas downscaling and mesh splitting even if licensed. |

---

## 3. Licence caveats worth remembering

- **Not in archive, page-only:** Medieval Market Props (CC BY 4.0 on the page; nothing in the zip). Save the page text with your records and give credit.
- **Unverified:** Mythforge Arsenal and Japanese Weapons — no licence file in the zip and no licence section on their itch.io pages as fetched. Contact the authors before shipping.
- **Non-commercial:** Mega Vegetables Mobile — the bundled manual's "Standard Fab.com License" restricts to personal, non-commercial use and forbids modification for commercial distribution (the manual is a generic 2024 template, but it is the only licence text shipped).
- **No-AI-training clauses:** Farm Animals, Shared World Props, StationSupply Staffs & Wands, and both Nickben12 packs forbid using the assets to train AI models. Not a problem for shipping in a game.
- **AI-generated/AI-assisted:** Farm Animals, Barrels/Chests/Crates, 50 Medieval Props, Staffs & Wands sample, Siege Blocks and Japanese Weapons disclose AI generation/assistance; the rest do not mention it. None of the licences grant exclusivity.

---

## 4. Ranked short list — safe AND compatible (GLB, PlayCanvas-friendly, modest size, on-theme)

| Rank | Pack | Licence | Why it ranks here |
|---|---|---|---|
| 1 | **50 Medieval Props** | approved (CC0) | 50 self-contained GLBs, ~0.7 MB each, 5,000 tris, 1024² JPEG, covers market, farm, tavern/interior, weapons and town dressing. Only caveat: scale each ~1-unit model in engine. |
| 2 | **Medieval Market Props** | needs attribution (CC BY 4.0, page only) | 17 tiny GLBs (4.0 MB total) with a shared 512² atlas; market stalls, crates, carts, buckets, campfire, lamp, fence. Add the Danny/Typetree credit. |
| 3 | **Interior** | approved | 14 tiny GLBs (~100 KB each, 168–1,084 tris) with 512² palette; instant tavern/alchemist interiors. |
| 4 | **Stylized Pirate Props** | approved | 14 GLBs, 32–1,296 tris each, 1024² PBR; harbour/harbour-town and tavern dressing, plus cutlass, chest, barrel, crate. |
| 5 | **Fantasy Staffs** | approved | 50 staffs, 242–1,596 tris, ~1.3 MB each, 1024×640 atlas; five RPG schools of magic. Extract only the ones used. |
| 6 | **Fantasy Swords** | approved | 100 swords, ≤464 tris, ~60 KB each, 128 px pixel-art textures; unbeatable size, retro texture style caveat. |
| 7 | **Staffs and Wands Sample** | approved | 2 GLBs (456 KB + 406 KB), grip pivots, 512² flat-colour; ready-to-use starter staff/wand. |
| 8 | **Siege Blocks** | approved | 7 unique pieces, 14–800 tris, 0.3 MB each; use GLBs only (Godot scenes/scripts are not portable). |
| 9 | **Stylized Dungeon Modular Kit** | approved | 30 very-low-poly models, GLB props + GLTF modular pieces; safe and PlayCanvas-friendly per asset, but the 249 MB zip and 2048² textures mean selective extraction/conversion. |
| 10 | **Shared World Props** | approved | 53 models / 91 GLBs with built-in LOD1s, buildings, trees, villagers, farm/wild animals, props; licence clean. Ranked lower only because the 116 MB zip and 2048² textures/rigged characters need downscaling and animation setup. High value for world expansion. |
| 11 | **Farm Animals** | approved | 7 animals (5 rigged with idle/walk/trot/eat); clean licence, but 100 MB zip and 2048² textures need downscaling first. |

**Safe licence but not recommended as shipped:** Barrels Chests Crates (CC0, but ~30k tris and 10–14 MB per barrel/chest — heavy optimisation required; lighter barrels/chests already exist in packs 1, 4, 6 and 12).

**Not recommended:** Mythforge Arsenal (unverified + 50k tris, 7.7–16 MB per weapon), Japanese Weapons (unverified licence + 2048² textures, off-theme), Mega Vegetables Mobile (non-commercial manual, 4096² textures, 182 MB zip).

> **Crops/vegetables gap:** the only true crop/produce pack (Mega Vegetables) is licence-incompatible. Safe substitutes for farm/market produce displays are `Medieval_36_AppleBasket.glb` (50 Medieval Props), the apple crates/market stalls in Medieval Market Props, `apple_tree.glb` / `hay_bales.glb` / `scarecrow.glb` / `chicken_coop.glb` (Shared World Props), and the Farm Animals pack.

---

## 5. Fifteen highest-value GLB files to extract (exact paths inside their zips)

All paths verified against the archive listings. Sizes are uncompressed GLB sizes.

| # | Pack | Exact path inside zip | Size | Why |
|---|---|---|---|---|
| 1 | 50 Medieval Props | `Medieval_50/glb/Medieval_27_MarketStall.glb` | 615 KB | Village market centrepiece (5k tris, 1024²) |
| 2 | 50 Medieval Props | `Medieval_50/glb/Medieval_36_AppleBasket.glb` | 798 KB | Produce/farm-to-market display |
| 3 | 50 Medieval Props | `Medieval_50/glb/Medieval_25_HayBale.glb` | 893 KB | Farm/pasture dressing |
| 4 | 50 Medieval Props | `Medieval_50/glb/Medieval_34_Sack.glb` | 706 KB | Market goods / storage |
| 5 | 50 Medieval Props | `Medieval_50/glb/Medieval_32_Cauldron.glb` | 473 KB | Tavern/kitchen/village-square hearth |
| 6 | Medieval Market Props | `GLB/props_marketstall_A.glb` | 179 KB | Second, much lighter (244 tri) market stall with 512² atlas |
| 7 | Medieval Market Props | `GLB/props_applecrate_A.glb` | 192 KB | Cheap apple crate for market/farm (328 tris) |
| 8 | Interior | `GLB format free/table.01.glb` | 106 KB | Inn/tavern table (244 tris) |
| 9 | Interior | `GLB format free/shelf.01.glb` | 97 KB | Shop/kitchen/alchemist shelf (196 tris) |
| 10 | Interior | `GLB format free/pot.03.glb` | 114 KB | Cooking/herbalist pot (550 tris) |
| 11 | Fantasy Staffs | `LowPoly_Fantasy_Staffs/GLB/01_Apprentice_Oak_Staff.glb` | 1.29 MB | Tier-1 mage staff (1,200 tris, +Y up, pivot at shaft bottom) |
| 12 | Staffs and Wands Sample | `Staffs_and_Wands_FREE_SAMPLE/models/glb/staff_crystal.glb` | 456 KB | Grip-pivoted crystal staff (1,644 tris, 512²) |
| 13 | Fantasy Swords | `LowPoly_Fantasy_Swords/Exports/GLB/Fantasy_Ashen_Knight_Longsword.glb` | 29 KB | Low-cost sword loot (verify +Z blade orientation and pixel-art texture) |
| 14 | Shared World Props | `SharedWorldProps/glb/barrel_lod1.glb` | 259 KB | 800-tri barrel LOD with embedded textures (the main `barrel.glb` is 2,000 tris) |
| 15 | Stylized Pirate Props | `StylizedPirateProps_Free/GLB/Treasure_Chest_01.glb` | 2.31 MB | 126-tri chest with 1024² PBR set — generic treasure chest for any setting |

Optional swap if interiors matter more than market: replace #15 with `GLB format free/box.04_animation.glb` (Interior, 142 KB, 1,084 tris, one animated lid/box clip) or `StylizedDungeonKit_Free/GLB/Chest_01.glb` (126 tris, 1.5 MB, Dungeon Kit).

---

## 6. Integration log

What has actually been extracted into `assets/` (git-ignored, rebuilt by `extract-new.py`)
and wired into the game so far:

| Pack | Extracted / used | Where it lives |
|---|---|---|
| 50 Medieval Props | 24 GLBs: `stall`, `basket`, `haybale`, `sack`, `cauldron`, `firewood`, `signpost` + 16 house furniture pieces (`bed`, `wardrobe`, `bookshelf`, `table`, `bench`, `stool`, `chair`, `walltorch`, `candelabra`, `chandelier`, `anvil`, `grindstone`, `ladder`, `bucket`, `weaponrack`, `banner`) | market greens, inn yard, signposts; house furniture placed by `physics.houseLayout` room planner and rendered in `renderer.buildHouse` |
| Medieval Market Props | 3 GLBs: `stall_small`, `crate`, `mktable` (+ `shelf` from Interior on tables) | village markets, market rings |
| Interior | 3 GLBs: `itable`, `shelf`, `pot` | inn yards, market tables, goods ring |
| Shared World Props | 23 GLBs (adds `sw_hedge`): `barrel` (LOD1), `noticeboard`, `waypoint` (`standing_stones`) + 19 extracted LOD1 building/prop models (`sw_cottage`, `sw_barn`, `sw_windmill`, `sw_watchtower`, `sw_chapel`, `sw_shrine`, `sw_market`, `sw_tent`, `sw_fence`, `sw_bench`, `sw_cart`, `sw_wheelbarrow`, `sw_hay`, `sw_scarecrow`, `sw_trough`, `sw_coop`, `sw_dummy`, `sw_rowboat`, `sw_bridge`) + 13 rigged characters/animals (`knight`, `farmer`, `villager_woman`, `fairy`, `horse`, `stag`, `rooster`, `sw_cow`, `sw_goat`, `sw_pig`, `sw_sheep`, `wolf_grey`, `wolf_alpha`, `wolf_white`, `wolf_pup` in `assets/npc/` via `extract-npc.py`, each with a clip bank JSON) | goods ring, town notices, waypoint; `sw_fence`, `sw_market`, `sw_tent`, `sw_bench`, `sw_cart`, `sw_wheelbarrow`, `sw_hay`, `sw_scarecrow`, `sw_trough`, `sw_coop`, `sw_dummy`, `sw_watchtower`, `sw_chapel`, `sw_shrine` placed by `src/settlements.js` (village crofts, town/city walls & gates, ruin chapels, district dressing); rigged Knight as city guards, Farmer/Villager as townsfolk, Fairy in woods, Horse/Cow/Sheep/Pig/Goat/Rooster/Dog/Stag/Wolves as livestock & wildlife (`src/life.js`, `src/game.js`); `sw_barn`, `sw_windmill`, `sw_hedge`, `sw_bridge` (harbour pier), `sw_rowboat` (moored boats) now placed by `src/settlements.js`; `sw_cottage` and `sw_tent` dressing remain |
| Bestiary — Dungeon Monsters Kit | 2 rigged GLBs: `imp`, `puglin` in `assets/npc/` (static T-pose sources; relaxed procedurally in `relaxStaticRig`, procedural hop/lunge in `game.js`) | Demon Realm hostiles and stronger demon-roster enemies; `bank: 'static'`, no clips in the source |
| KayKit Dungeon Pack 1.1 | 8 GLBs: `kk_wall_broken`, `kk_wall_cracked`, `kk_wall_half`, `kk_pillar`, `kk_column`, `kk_rubble_large`, `kk_rubble_half`, `kk_chest` | ruin rings, town/city walls, abandoned-site debris (`src/settlements.js`); solid bodies in `physics.PROP_COLLIDERS` |
| Medieval Village MegaKit | 9 GLBs: `Wall_Plaster_Straight`, `Wall_Plaster_Door_Flat`, `Wall_Plaster_Window_Wide_Flat`, `Roof_RoundTiles_4x4`, `Roof_Front_Brick4`, `Floor_WoodDark`, `Floor_Brick`, `Floor_WoodLight`, `Door_4_Flat` | enterable houses (`src/renderer.js buildHouse`) |
| 50 Medieval Props (house interiors) | 9 GLBs wired into `renderer.ASSETS`: `bed`, `wardrobe`, `table`, `bench`, `stool`, `candelabra`, `bookshelf`, `chandelier`, `walltorch` (+ `cauldron`, `firewood` already present) | house interiors, all placed from `src/physics.js houseLayout` |
| Staffs and Wands Sample | 2 GLBs: `staff_crystal`, `wand_wooden` | staves & wands in the wardrobe (`WEAPON_FIT`) |
| Fantasy Staffs | 7 of 50 GLBs: `staff_oak`, `staff_ember`, `staff_frost`, `staff_willow`, `staff_cleric`, `staff_wraith`, `staff_archmage` | staves & wands in the wardrobe (`WEAPON_FIT`) |
| Fantasy Swords | none yet (pixel-art style caveat; 100 variants need a selection UI) | — |
| Stylized Pirate Props | 8 GLBs wired: `harbour_plank`, `harbour_post`, `harbour_anchor`, `harbour_rope`, `harbour_cannon`, `harbour_flag`, `harbour_chest`, `harbour_rum` (credit: Stylized Pirate Props by Nickben12) | coastal/riverside quay in `src/settlements.js` (jetty planks and mooring posts, rowboats, anchor, rope coil, flag, cannon, cargo crates/chests), colliders in `physics.PROP_COLLIDERS` |
| Siege Blocks | 3 GLBs wired (LOD1): `siege_launcher`, `siege_ball`, `siege_brick` (credit: Siege Blocks by Ninefold Forge) | launcher + masonry stores beside every town and city gate (`src/settlements.js`), collider for the launcher |
| Stylized Dungeon Modular Kit | none yet | — |
| Farm Animals | 5 rigged GLBs with downscaled textures: `hp_cow`, `hp_sheep`, `hp_pig`, `hp_horse`, `hp_dog` in `assets/npc/` (clips: `idle`, `walk`, `trot`, `eat`); `hp_goat`/`hp_rooster` are unrigged in the source, so `sw_goat` and `rooster` are used instead | farm animals in settlements (`src/life.js`), pet dog follows the traveller |
| Universal Base Characters + Modular Character Outfits (UAL/UAL2) | used directly from `assets/chars/` (`male_peasant`, `male_ranger`, `female_peasant`, `female_ranger`) + 25 retargeted clips (`assets/anim/anim.json`, UAL1 + UAL2 merged) | player look, adventurer, prefect, bandit, hostile knight, rogue adventurer, dark mage, archer (`src/life.js`) |
| Shared World Props (trees, remaining props) | none yet | — |
| 50 Medieval Props / Market Props (remaining items) | none yet | — |
| Brackeys VFX bundle (`brackeys_vfx_bundle.zip`, root) | 39 sprites (256 px) via `tools/extract-vfx.py`: flame/fire/smoke/spark/star/slash/magic/symbol/circle/twirl/trace/light/flare/dirt/effect/scorch | `assets/vfx/` (git-ignored), pooled in `src/vfx.js` (`TEX_KEYS`), driven per spell by `src/spellfx.js`; CC0 (credits Picster, Kenney, Thomas Iché, CodeManu) |
| Stylized Dungeon Modular Kit / Siege Blocks / Stylized Pirate Props / Medieval Market Props | Siege Blocks, Stylized Pirate Props and Medieval Market Props extracted and placed; ruin masonry from KayKit and Stylized Dungeon Modular Kit; Stylized Dungeon Modular Kit pieces not yet placed | see `extract-new.py` |

All extracted licences sit next to the assets in `assets/LICENSE-*.txt`.

---

## 7. Second batch (2026-12-16) — ArtStation samples: tunic, basic clothes, cape, staff, spears/shields, humanoid bases

**Scope:** the files actually downloaded into `New Assets to Check Out/` after the first audit (extracted copies in git-ignored `test-assets/raw/`, originals untouched).
**Method:** inspected with Homebrew `assimp` 6.0.6 (`assimp info`/`export`), `unar` for the RAR archives (7-Zip could not read RAR5), then converted to GLB in `test-assets/lab/` and rendered in `tools/asset-lab.html` (standalone) and the in-game Test Bench (`?test=1` on localhost).

| Item | Actual file reviewed | Tris | Source size → real size | Rig / UV / textures | Licence status | Verdict |
|---|---|---|---|---|---|---|
| Medieval Farmer Tunic | `Fbx_thin_weld.fbx` (`Fbx_thin_unweld.fbx`, `Fbx_thick.fbx`, `Obj.obj` also present) | 68,535 (thin); 170,274 (thick) | 100.7 × 81.7 × 35.9 cm, already life-size (unit 0.01); body 66.4 → 148.1 cm | No skeleton, no weights; UV set; 4096² BaseColor / Normal / Roughness / Metallic / Height (`.mtl` does not point at them) | **unverified** — no licence file in the download; `sources.json` still says `pending_account_login`; ArtStation Standard License only | **Best find.** Renders convincingly on both the Asset Lab and the Test Bench (linear normal map + sRGB base colour). High-poly and unrigged: needs skinning to the game skeleton or a fitted attach strategy before it can be worn. Heavy variant not for runtime as-is. |
| Basic Clothes (women) | `38.obj`, `43.obj`, `81.obj` | 72,384 / 102,161 / 13,194 | ZBrush unit — 996 × 617 × 340 cm etc. (unit 0.001 → 1.0 × 0.62 × 0.34 m) | Unrigged single-frame T-pose; UV + one PNG each | **unverified** — no licence file in the download | 38 = open-front long coat (72k tris), 43 = quilted jacket (102k tris), both plausible once rescaled; 81 renders black (texture/UV mismatch) and looks like accessory parts. All need rigging/scaling before use. |
| Cape | `23.obj` | 49,928 | 377 × 1235 × 408 cm (unit 0.001 → 0.38 × 1.23 × 0.41 m) | 2 meshes, unrigged, UV + `23.png` | **unverified** — no licence file in the download | Plausible asymmetric draped cloak with shoulder drape. Same rigging gap. |
| Wooden Staff | `WoodenStaff.fbx` (+ `.blend`) | 152 | 164.7 cm tall, 19.4 cm wide, bent head; pivot at foot | 3 embedded 1024² PNGs inside the FBX (`StaffColor`, `StaffNormal`, `StaffRoughness`; the FBX's external `Staff.fbm\*` refs are absent). The GLB conversion drops them, so they were carved out of the binary into `test-assets/lab/wooden-staff-textures/` and wired in the manifest — renders as textured wood beside the traveller (0.19 × 1.65 × 0.09 m) | **unverified** — no licence file in the download | Good low-poly silhouette, real proportions and texture for a wizard staff; needs a 1H/2H grip test once licensed. |
| Spear — whole wood spear | `4 Free Models/…Pack (3)/*.fbx` | 1,724 | 201 cm, lies along X in source (rotated upright in lab) | UV + base colour/normal JPEG/PNG | **unverified** — pack has no licence file | **Runtime-ready shape.** Real proportions, modest poly count. |
| Spear — double-ended | `4 Free Models/…Pack (4)/4.FBX` | 4,112 | 174 cm, 2 meshes, pivot at centre | UV + `colore.jpeg` | **unverified** | Usable once a grip offset and pivot are authored. |
| Round shield (wood, red marks) | `4 Free Models/5/5.fbx` | 44,704 | 208.6 × 44.3 cm (unit 0.004 → 0.83 m diameter) | UV + BaseColor/Normal PNGs | **unverified** | Looks good beside the traveller at 0.83 m. 44.7k tris is heavy for an off-hand prop; needs a lighter LOD or an approval to decimate. |
| Round shield (steel/red) | `4 Free Models/9/9.fbx` | 45,152 | 222.7 × 48.4 cm (unit 0.004 → 0.89 m) | UV + BaseColor/Normal PNGs | **unverified** | Same as above. |
| Humanoid base meshes (UE5) | `SKM_Male_Base_Mesh.fbx`, `SKM_Female_Base_Mesh.fbx`, `UE5 Manny.FBX`, `UE5 Quin.FBX` | 24,518 / 24,798 | Life-size | 442 / 340 bones, UE5/MetaHuman-style skeleton + UE5 Mannequin; no textures with these files | **unverified** — `info.txt` only lists author (Blue Spirit) and compatibility | **Reference only.** Not compatible with the game's UAL rig (`assets/chars/male.glb` / `female.glb`: 8 skins, 65 joints, 38 clips) — replacing the rig would break every animation. Keep the working characters. |

**What stayed local and why:** every item above is `unverified` for redistribution (no licence file in the download; `sources.json` still records `pending_account_login` or omits licence fields for the weapon/food packs). Raw files stay in `New Assets to Check Out/`; extracted copies and lab GLBs stay in git-ignored `test-assets/`; **nothing was added to `assets/`, `dist/` or `gh-pages`**. Delete nothing; once the author's licence terms are confirmed, the spear-3, spear-4, shields, staff and tunic are the first candidates for runtime GLBs.

**Test Mode (local only):**

- Standalone Asset Lab: `tools/asset-lab.html` (served from the project root, e.g. `http://127.0.0.1:8811/tools/asset-lab.html`) — orbit/turntable viewer reading `test-assets/lab/manifest.json` (`unit` = metres per source unit, optional `rot`, `albedo`, `normal`).
- In-game Test Bench: open `http://127.0.0.1:8811/index.html?test=1` and press `T` in game (`src/testbench.js`; the switch is ignored on any host other than localhost/127.0.0.1, so the published site never exposes it).
  - **Spells** tab: one button per base spell, `Cycle all` plays every base spell back to back, `Slow ×0.35` scales simulation time for inspecting gestures/phases; the readout shows id, clip, style, hands, gesture(s), phase `prep / release / recover`, progress, durations, orb count and intensity. (15 base spells; the 16th `SPELL_ANIMS` row is the `flight` form fallback reached through Wind Flight and flight-woven recipes.)
  - **Assets** tab: lists `test-assets/lab/manifest.json`, previews a candidate in front of the camera or `Beside traveller` at true scale, with size/tris/mesh readout. Candidates/textures load only from local files; nothing is written to game data or saves.

**Verification notes:** Test Bench probe — 15 spell buttons, Fireball readout (`Spell_Simple_Enter · bare · 2H · gather_hurl · prep 7% · dur 1.20 s = 0.48/0.24/0.28`), cycle advanced through fireball → gust → frostshard → stoneskin in 9 s, `Slow` reset to 1; asset previews measured tunic 1.01 × 0.82 × 0.36 m / 68,535 tris, wooden staff 0.19 × 1.65 × 0.09 m / 152 tris (textured), spear-3 0.08 × 2.01 × 0.05 m / 1,724 tris, spear-4 0.08 × 1.74 × 0.02 m / 4,112 tris, shield-5 0.83 × 0.83 × 0.18 m / 44,704 tris, shield-9 0.89 × 0.89 × 0.19 m / 45,152 tris, cape 0.38 × 1.23 × 0.41 m / 49,928 tris; 0 console/page errors.
