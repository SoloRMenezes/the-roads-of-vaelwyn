#!/usr/bin/env python3
"""Convert the newly downloaded ArtStation samples into local preview GLBs.

For every entry in ITEMS:
  * export the source FBX/OBJ with `assimp export` (geometry untouched, original
    triangle count kept),
  * strip embedded textures and rebuild the buffer (tools/glbtool.py),
  * optionally downsample the pack's own diffuse/normal map into
    test-assets/lab/tex/<id>_{alb.jpg,nrm.png} (1024 / 512 px),
  * record real-world scale, material fallback and provenance in
    test-assets/lab/manifest.json.

Originals stay in test-assets/raw/<packId>/ and are never modified. Output is
local-only (test-assets/ is git-ignored and never published).
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'test-assets/raw')
LAB = os.path.join(ROOT, 'test-assets/lab')
TEX = os.path.join(LAB, 'tex')
TMP = os.path.join(tempfile.gettempdir(), 'vaelwyn-lab-build')
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import glbtool as G  # noqa: E402

ASSIMP = shutil.which('assimp') or '/opt/homebrew/bin/assimp'

# id, packId, name, category, slots, tier, sources[], albedo, normal, texDir,
# unit / fit, color, roughness, metalness, doubleSided, note
#   unit: fixed display scale; fit: ['h'|'w'|'max', metres] derives the unit
#         from the exported bounding box so the item stands at player scale.
ITEMS = [
    # ---- headwear -------------------------------------------------------
    dict(id='00lM3-hat-medieval', pack='00lM3', name='Medieval Hat 1 (thin, 2018)', category='headwear',
         slots=['hood'], tier='merchant',
         src=['HAT1/medievalhat1_fbx_2018/medievalhat1_fbx_thin_2018.fbx'],
         albedo='HAT1/medievalhat1_fbx_2018/medievalhat1_fbx_thin_2018_diffuse_1011.png',
         normal='HAT1/medievalhat1_fbx_2018/medievalhat1_fbx_thin_2018_normal_1011.png',
         unit=0.001, roughness=0.9,
         note='Free sample is one hat (HAT1). 11.4k tris, diffuse+normal, no rig. 19x24 cm.'),
    dict(id='2Neol-headband-a', pack='2Neol', name='Headband Armor 13-19 (base mesh)', category='headwear',
         slots=['hood'], tier='ranger',
         src=['free/25 headband armor Base Mesh -vol 13-19.fbx'],
         fit=['w', 0.17], color=[0.62, 0.6, 0.55], roughness=0.42, metalness=0.65,
         note='Untextured base mesh (740 tris), grey steel fallback. Pair of 13-19 variants.'),
    dict(id='2Neol-headband-b', pack='2Neol', name='Headband Armor 13-20 (base mesh)', category='headwear',
         slots=['hood'], tier='ranger',
         src=['free/25 headband armor Base Mesh -vol 13-20.fbx'],
         fit=['w', 0.19], color=[0.62, 0.6, 0.55], roughness=0.42, metalness=0.65,
         note='Untextured base mesh (1004 tris), grey steel fallback.'),
    dict(id='xkxdO-headband', pack='xkxdO', name='Female Headband (thin)', category='headwear',
         slots=['hood'], tier='peasant',
         src=['free/headband/fbx/thin.fbx'],
         albedo='free/headband/fbx/thin_diffuse_1001.png',
         normal='free/headband/fbx/thin_normal_1001.png',
         unit=0.01, doubleSided=True, roughness=0.86,
         note='Textured FBX, 24.7k tris, unrigged. One of four free samples in the pack.'),
    dict(id='AYnM2-scarf-06', pack='AYnM2', name='Scarf / Turban ST06 (thin)', category='headwear',
         slots=['hood'], tier='peasant',
         src=['ST06-Thin-UNWELD.obj'],
         unit=0.01, color=[0.8, 0.76, 0.66], roughness=0.92, doubleSided=True,
         note='Untextured OBJ (13.6k tris), linen fallback colour. Loose headwrap.'),
    dict(id='AYnM2-scarf-11', pack='AYnM2', name='Scarf / Turban ST11 (thin)', category='headwear',
         slots=['hood'], tier='peasant',
         src=['ST11-Thin-UNWELD.obj'],
         unit=0.01, color=[0.74, 0.68, 0.6], roughness=0.92, doubleSided=True,
         note='Untextured OBJ (35.1k tris), linen fallback colour. Draped headwrap.'),

    # ---- cloaks and capes ----------------------------------------------
    dict(id='w2gdk-cloak11', pack='w2gdk', name='Hooded Cloak 11 (12-in-1 pack)', category='cloak',
         slots=['cloak', 'hood'], tier='ranger',
         src=['cloak11-art/11-fbx.fbx'],
         unit=0.01, color=[0.55, 0.5, 0.36], roughness=0.92, doubleSided=True,
         note='One hooded shoulder-cloak (32.1k tris) from the 12-in-1 pack; ships preview PNGs and a CLO zprj, no texture maps - olive wool fallback.'),
    dict(id='wyaMB-cape-01', pack='wyaMB', name='Medieval Cape 01 (thin weld)', category='cloak',
         slots=['cloak'], tier='merchant',
         src=['z-h_Medieval Cape-FREE/z-h_Medieval Cape 01/z-h_Medieval Cape 01-THIN WELD.fbx'],
         normal='z-h_Medieval Cape-FREE/z-h_Medieval Cape 01/z-h_Medieval Cape 01-normal.png',
         fit=['w', 0.62], color=[0.86, 0.84, 0.78], roughness=0.88, doubleSided=True,
         note='Short shoulder mantle (87.8k tris). Normal map only in the sample; pale linen fallback albedo. 4096 normal reduced to 512.'),

    # ---- tops / trousers / outfits --------------------------------------
    dict(id='drxqk-tunic-medieval', pack='drxqk', name='Medieval Clothes 1 (thin weld)', category='top',
         slots=['top'], tier='peasant',
         src=['Medieval_clothes1/Fbx_thin_weld.fbx'],
         albedo='Medieval_clothes1/Clothes1_Textures/BaseColor.png',
         normal='Medieval_clothes1/Clothes1_Textures/Normal.png',
         unit=0.01, roughness=0.88, doubleSided=True,
         note='Textured tunic (81.8k tris) from the free sample; BaseColor + Normal from the 4K set, downsampled.'),
    dict(id='VRW9B-pants-medieval', pack='VRW9B', name='Medieval Pants 2 (thin weld)', category='trousers',
         slots=['trousers'], tier='peasant',
         src=['MedievalPants2/Fbx-_thin_weld.fbx'],
         albedo='MedievalPants2/Pants2_Textures/Pants2_BaseColor.png',
         normal='MedievalPants2/Pants2_Textures/Pants2_Normal.png',
         unit=0.01, roughness=0.9, doubleSided=True,
         note='Textured medieval pants (36.5k tris); sample ships pants only (no shoes in the archive).'),
    dict(id='9V0nx-outfit-8', pack='9V0nx', name="Women's Clothes 8 (thin unweld)", category='top',
         slots=['top'], tier='peasant',
         src=['8/FBX/thin-unweld.fbx'],
         albedo='8/FBX/thin-unweld_diffuse_1001.png',
         normal='8/FBX/thin-unweld_normal_1001.png',
         unit=1.0, roughness=0.86, doubleSided=True,
         note='Authored in metres (unit 1). One of 60 listed; free sample has one outfit, 103.2k tris.'),
    dict(id='xkxdO-bra', pack='xkxdO', name='Female Bra (thin)', category='top',
         slots=['top'], tier='peasant',
         src=['free/bra/fbx/thin.fbx'],
         albedo='free/bra/fbx/thin_diffuse_1001.png',
         normal='free/bra/fbx/thin_normal_1001.png',
         unit=0.01, roughness=0.88, doubleSided=True,
         note='Underlayer top from the free accessory sample (12.1k tris).'),
    dict(id='xkxdO-sock', pack='xkxdO', name='Socks pair (thin)', category='legwear',
         slots=['boots'], tier='peasant',
         src=['free/sock/fbx/thin.fbx'],
         albedo='free/sock/obj/thin_diffuse_1001.png',
         normal='free/sock/obj/thin_normal_1001.png',
         unit=0.01, roughness=0.9, doubleSided=True,
         note='Pair of socks from the free accessory sample (21.9k tris).'),
    dict(id='xkxdO-legwarmer', pack='xkxdO', name='Leg Warmers pair (thin)', category='legwear',
         slots=['trousers', 'boots'], tier='peasant',
         src=['free/leg warmer/fbx/thin.fbx'],
         albedo='free/leg warmer/fbx/thin_diffuse_1001.png',
         normal='free/leg warmer/fbx/thin_normal_1001.png',
         unit=0.01, roughness=0.9, doubleSided=True,
         note='Pair of leg warmers from the free accessory sample (75.9k tris).'),

    # ---- shoes / gloves / bracers / armour -------------------------------
    dict(id='agerN-shoes', pack='agerN', name='Shoes Collection sample (thick)', category='shoes',
         slots=['boots'], tier='peasant',
         src=['FREE/FBX/Thick.fbx'],
         albedo='FREE/FBX/Thick_diffuse_1001.png',
         normal='FREE/FBX/Thick_normal_1001.png',
         unit=0.01, roughness=0.82, doubleSided=True,
         note='One shoe sample (thick, 113.5k tris) from the 7-shoes pack; diffuse + normal + opacity maps present.'),
    dict(id='Xk927-bracers', pack='Xk927', name='Medieval Bracers 01 (thin weld)', category='bracers',
         slots=['gloves'], tier='ranger',
         src=['01/THIN_WELD.obj'],
         normal='01/THICK_UNWELD_normal_1001.png',
         unit=0.01, color=[0.42, 0.31, 0.22], roughness=0.7, metalness=0.12, doubleSided=True,
         note='Bracers pair (18.4k tris). Only a normal map ships in the free archive; leather fallback albedo. OBJ references preview 01.png but has no diffuse map.'),
    dict(id='wj95g-armor-dw02', pack='wj95g', name='Armor DW-Armor-02', category='armour',
         slots=['armour'], tier='guard',
         src=['DW_Armor_02/DW_Armor_02 - FBX.fbx'],
         albedo='DW_Armor_02/DW_Armor_02/DW_Armor_02_DefaultMaterial_BaseColor.png',
         normal='DW_Armor_02/DW_Armor_02/DW_Armor_02_DefaultMaterial_Normal.png',
         unit=0.01, roughness=0.5, metalness=0.55,
         note='One armour piece (16.5k tris) from the 30-armor pack; textured BaseColor + Normal.'),
    dict(id='W8eJg-belt-buckle', pack='W8eJg', name='Buckle Belt (thin)', category='belt',
         slots=['belt'], tier='merchant',
         src=['2/fbx/thin.fbx'],
         albedo='2/fbx/thin_diffuse_1001.png',
         normal='2/fbx/thin_normal_1001.png',
         unit=0.01, roughness=0.78, metalness=0.1, doubleSided=True,
         note='High-poly belt (304.5k tris, kept intact). Free sample is one belt.'),
    dict(id='kVmYz-belt-lp', pack='kVmYz', name='Leather Belt LP-Vol22-04 (low poly)', category='belt',
         slots=['belt'], tier='ranger',
         src=['free/LP-Vol22-04.fbx'],
         albedo='free/HP-Vol22-04_Vol22-04_BaseColor.png',
         normal='free/HP-Vol22-04_Vol22-04_Normal.png',
         unit=0.01, roughness=0.62, metalness=0.05,
         note='Low-poly belt (2.6k tris); the archive ships BaseColor/Normal only at HP resolution, so the HP maps are used at preview size.'),

    # ---- jewellery -------------------------------------------------------
    dict(id='502xW-necklace-03b', pack='502xW', name='Necklace 03-B (amulet base mesh)', category='jewellery',
         slots=['neck'], tier='merchant',
         src=['MR-KH_25 Necklace Base Mesh_Free/FBX/Necklace03_B.fbx'],
         fit=['max', 0.13], color=[0.8, 0.68, 0.38], roughness=0.35, metalness=0.85,
         note='Untextured base mesh necklace (1.4k tris), brass fallback material.'),
    dict(id='502xW-necklace-04', pack='502xW', name='Necklace 04 pendant (base mesh)', category='jewellery',
         slots=['neck'], tier='merchant',
         src=['MR-KH_25 Necklace Base Mesh_Free/FBX/Necklace04.fbx'],
         fit=['max', 0.16], color=[0.8, 0.68, 0.38], roughness=0.35, metalness=0.85,
         note='Untextured pendant base mesh (1.2k tris), brass fallback material.'),
    dict(id='502xW-necklace-09', pack='502xW', name='Necklace 09 pendant (base mesh)', category='jewellery',
         slots=['neck'], tier='noble',
         src=['MR-KH_25 Necklace Base Mesh_Free/FBX/Necklace09.fbx'],
         fit=['max', 0.15], color=[0.8, 0.68, 0.38], roughness=0.35, metalness=0.85,
         note='Untextured pendant base mesh (2.2k tris), brass fallback material.'),
    dict(id='502xW-necklace-23', pack='502xW', name='Necklace 23 (base mesh)', category='jewellery',
         slots=['neck'], tier='noble',
         src=['MR-KH_25 Necklace Base Mesh_Free/FBX/Necklace23.fbx'],
         fit=['max', 0.15], color=[0.8, 0.68, 0.38], roughness=0.35, metalness=0.85,
         note='Untextured necklace base mesh (1.6k tris), brass fallback material.'),
    dict(id='MJ813-rings', pack='MJ813', name='Rings sample (3 rings, base mesh)', category='jewellery',
         slots=['trinket'], tier='merchant',
         src=['Jeff Studio free 3 samples Rings.fbx'],
         fit=['max', 0.12], color=[0.83, 0.7, 0.42], roughness=0.3, metalness=0.9,
         note='Three untextured ring samples (79.4k tris) laid out in a row, gold fallback material.'),

    # ---- bags -------------------------------------------------------------
    dict(id='Gngg-bags', pack='Gngg', name='Bags and Pouches (8 models, OBJ)', category='bag',
         slots=['bag'], tier='merchant',
         src=['free.obj'],
         fit=['max', 0.9], color=[0.5, 0.36, 0.24], roughness=0.82,
         note='Eight untextured pouches/bags in one OBJ (188.0k tris), leather fallback colour; shown as the full row.'),

    # ---- bread / food -----------------------------------------------------
    dict(id='JmPWg-bread-06', pack='JmPWg', name='Bread vol01-06', category='food',
         slots=[], tier='prop',
         src=['Free/fbx/30-bread-vol01-06.fbx'],
         albedo='Free/map/06/DefaultMaterial_Base_color.png',
         normal='Free/map/06/DefaultMaterial_Normal.png',
         fit=['max', 0.17], roughness=0.82,
         note='Bread loaf (78.1k tris) from the 30-bread series; free sample ships 3 loaves (06, 07, 22).'),
    dict(id='JmPWg-bread-07', pack='JmPWg', name='Bread vol01-07', category='food',
         slots=[], tier='prop',
         src=['Free/fbx/30-bread-vol01-07.fbx'],
         albedo='Free/map/07/DefaultMaterial_Base_color.png',
         normal='Free/map/07/DefaultMaterial_Normal.png',
         fit=['max', 0.17], roughness=0.82,
         note='Bread loaf (52.5k tris) from the 30-bread series free sample.'),
    dict(id='JmPWg-bread-22', pack='JmPWg', name='Bread vol01-22', category='food',
         slots=[], tier='prop',
         src=['Free/fbx/30-bread-vol01-22.fbx'],
         albedo='Free/map/22/DefaultMaterial_Base_color.png',
         normal='Free/map/22/DefaultMaterial_Normal.png',
         fit=['max', 0.17], roughness=0.82,
         note='Bread loaf (65.5k tris) from the 30-bread series free sample.'),
    dict(id='pROLG-bread-free', pack='pROLG', name='3 Free Breads (FBX with textures)', category='food',
         slots=[], tier='prop',
         src=['3 Free Fbx With Tex.fbx'],
         fit=['max', 0.32], color=[0.66, 0.46, 0.26], roughness=0.84, doubleSided=False,
         note='Three breads in one FBX (54.8k tris, 3 materials with embedded textures); the embedded maps do not survive GLB re-export cleanly, so previewed with a crust fallback colour.'),
]

# Single-bone try-on anchors for the local Test Bench ("Try on" button):
# bone + offset in character metres (dx = toward the character's left, dy up,
# dz forward). Rigid attach only: a standing fit/length check, no skin weights.
# Anything not listed needs weighted skinning or a per-part split before it can
# be worn, and is recorded as pending.
FIT = {
    '00lM3-hat-medieval': {'bone': 'Head', 'dy': 0.108, 'dz': -0.02},
    '2Neol-headband-a': {'bone': 'Head', 'dy': 0.068, 'dz': -0.015},
    '2Neol-headband-b': {'bone': 'Head', 'dy': 0.064, 'dz': -0.015},
    'xkxdO-headband': {'bone': 'Head', 'dy': 0.082, 'dz': -0.015},
    'w2gdk-cloak11': {'bone': 'spine_03', 'dy': -0.06, 'dz': -0.045},
    'wyaMB-cape-01': {'bone': 'spine_03', 'dy': -0.02, 'dz': -0.06},
    'cape-23': {'bone': 'spine_03', 'dy': -0.41, 'dz': -0.09},
    '502xW-necklace-03b': {'bone': 'neck_01', 'dy': -0.045, 'dz': 0.075},
    '502xW-necklace-04': {'bone': 'neck_01', 'dy': -0.05, 'dz': 0.075},
    '502xW-necklace-09': {'bone': 'neck_01', 'dy': -0.055, 'dz': 0.075},
    '502xW-necklace-23': {'bone': 'neck_01', 'dy': -0.055, 'dz': 0.075},
    'VRW9B-pants-medieval': {'bone': 'pelvis', 'dy': -0.375, 'dz': -0.01},
    'agerN-shoes': {'bone': 'Feet', 'dy': 0.0, 'dz': -0.04},
}
FIT_PENDING = {
    'W8eJg-belt-buckle': 'pending-fit',
    'kVmYz-belt-lp': 'pending-fit',
    'AYnM2-scarf-06': 'pending-fit',
    'AYnM2-scarf-11': 'pending-fit',
    'MJ813-rings': 'pending-fit',
    'Gngg-bags': 'pending-fit',
    'Xk927-bracers': 'pending-fit',
    'xkxdO-sock': 'pending-fit',
    'xkxdO-legwarmer': 'pending-fit',
    'drxqk-tunic-medieval': 'pending-skinning',
    '9V0nx-outfit-8': 'pending-skinning',
    'xkxdO-bra': 'pending-skinning',
    'wj95g-armor-dw02': 'pending-skinning',
    'tunic-thin': 'pending-skinning',
    'tunic-thick': 'pending-skinning',
    'women-38': 'pending-skinning',
    'women-43': 'pending-skinning',
    'women-81': 'pending-fit',
}


def fit_for(item_id):
    if item_id in FIT_PENDING:
        return None, FIT_PENDING[item_id]
    f = FIT.get(item_id)
    if f:
        return f, 'rigid-attach'
    return None, 'prop'


PRIOR_META = {
    'tunic-thin': dict(pack='tunic', category='top', slots=['top'], tier='peasant'),
    'tunic-thick': dict(pack='tunic', category='top', slots=['top'], tier='peasant'),
    'tunic-preview': dict(pack='tunic', category='reference', slots=[], tier='prop'),
    'women-38': dict(pack='basic-clothes', category='top', slots=['top'], tier='peasant'),
    'women-43': dict(pack='basic-clothes', category='top', slots=['top'], tier='peasant'),
    'women-81': dict(pack='basic-clothes', category='accessory', slots=['bag'], tier='peasant'),
    'cape-23': dict(pack='cape', category='cloak', slots=['cloak'], tier='merchant'),
    'spear-3': dict(pack='spear', category='weapon', slots=[], tier='ranger'),
    'spear-4': dict(pack='spear', category='weapon', slots=[], tier='ranger'),
    'spear-5': dict(pack='spear', category='shield', slots=[], tier='ranger'),
    'spear-9': dict(pack='spear', category='shield', slots=[], tier='ranger'),
    'wooden-staff': dict(pack='wooden-staff', category='weapon', slots=[], tier='mage'),
    'humanoid-male': dict(pack='humanoid', category='rig', slots=[], tier='ref'),
    'humanoid-female': dict(pack='humanoid', category='rig', slots=[], tier='ref'),
}


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise RuntimeError('%s failed: %s' % (' '.join(cmd[:3]), (r.stderr or r.stdout)[-400:]))
    return r


def build_item(it):
    pack_dir = os.path.join(RAW, it['pack'])
    src_path = None
    for rel in it['src']:
        p = os.path.join(pack_dir, rel)
        if os.path.isfile(p):
            src_path = p
            break
    if not src_path:
        raise RuntimeError('source missing for %s: %s' % (it['id'], it['src']))
    os.makedirs(TMP, exist_ok=True)
    os.makedirs(TEX, exist_ok=True)
    glb_path = os.path.join(LAB, it['id'] + '.glb')
    raw_out = os.path.join(TMP, it['id'] + '.raw.glb')
    # assimp resolves external .mtl/.png next to the mesh; export from its dir
    run([ASSIMP, 'export', src_path, raw_out], cwd=os.path.dirname(src_path))
    doc, binb = G.read_glb(raw_out)
    G.strip_textures(doc, binb)
    m = G.measure(doc)
    if not m:
        raise RuntimeError('empty mesh for ' + it['id'])
    unit = it.get('unit')
    if unit is None:
        dim, target = it['fit']
        raw_dim = m['size'][1] if dim == 'h' else (m['size'][0] if dim == 'w' else max(m['size']))
        unit = round(target / raw_dim, 5)
    entry = {
        'id': it['id'],
        'packId': it['pack'],
        'name': it['name'],
        'glb': it['id'] + '.glb',
        'category': it['category'],
        'slots': it.get('slots') or [],
        'tier': it.get('tier') or 'prop',
        'status': 'preview',
        'unit': unit,
        'rawSize': m['size'],
        'tris': m['tris'],
        'roughness': it.get('roughness', 0.82),
        'metalness': it.get('metalness', 0),
        'note': it.get('note', ''),
    }
    if it.get('color'):
        entry['color'] = it['color']
    fit, fit_state = fit_for(it['id'])
    if fit:
        entry['fit'] = fit
    entry['fitState'] = fit_state
    if it.get('doubleSided'):
        entry['doubleSided'] = True
    if it.get('rot'):
        entry['rot'] = it['rot']
    # textures (downsampled copies next to the GLB, originals untouched)
    for kind, key, ext, linear, maxdim in (('albedo', 'albedo', 'jpg', False, 1024), ('normal', 'normal', 'png', True, 512)):
        rel = it.get(key)
        if not rel:
            continue
        src_tex = os.path.join(pack_dir, rel)
        if not os.path.isfile(src_tex):
            print('   ! missing texture for %s: %s' % (it['id'], rel))
            continue
        dst = os.path.join(TEX, '%s_%s.%s' % (it['id'], 'alb' if kind == 'albedo' else 'nrm', ext))
        if kind == 'albedo':
            G.downsample_texture(src_tex, dst, maxdim, as_jpeg=True)
        else:
            G.downsample_texture(src_tex, dst, maxdim, as_jpeg=False)
        if os.path.isfile(dst):
            entry[key] = 'tex/' + os.path.basename(dst)
        else:
            print('   ! sips failed for %s %s' % (it['id'], rel))
    G.write_glb(glb_path, doc, binb)
    entry['glbKB'] = round(os.path.getsize(glb_path) / 1024)
    return entry


def main():
    manifest_path = os.path.join(LAB, 'manifest.json')
    manifest = json.load(open(manifest_path)) if os.path.isfile(manifest_path) else {'yaw': 0, 'note': '', 'items': []}
    items = manifest['items']
    by_id = {x['id']: x for x in items}
    only = set(sys.argv[1:])
    added = 0
    for it in ITEMS:
        if only and it['id'] not in only:
            continue
        try:
            e = build_item(it)
        except Exception as ex:  # keep going, report at end
            print('FAIL %-24s %s' % (it['id'], ex))
            continue
        by_id[e['id']] = e
        added += 1
        print('ok   %-24s %7d tris  unit %-8s size %s  glb %dKB  %s' % (
            e['id'], e['tris'], e['unit'], e['rawSize'], e['glbKB'],
            (e.get('albedo') or 'fallback colour') + (' +n' if e.get('normal') else '')))
    # provenance for the earlier six packs' candidates
    for pid, meta in PRIOR_META.items():
        if pid in by_id:
            e = by_id[pid]
            e.setdefault('packId', meta['pack'])
            e.setdefault('category', meta['category'])
            e.setdefault('slots', meta['slots'])
            e.setdefault('tier', meta['tier'])
            e.setdefault('status', 'preview')
            by_id[pid] = e
    manifest['items'] = list(by_id.values())
    manifest['note'] = ('Local-only review candidates for the Test Bench (?test=1 on localhost). '
                        'Originals stay in test-assets/raw/; nothing here is published or licensed for redistribution.')
    json.dump(manifest, open(manifest_path, 'w'), indent=1)
    print('manifest items:', len(manifest['items']), '(+%d this run)' % added)
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == '__main__':
    main()
