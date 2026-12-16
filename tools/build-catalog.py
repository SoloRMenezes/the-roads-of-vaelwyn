#!/usr/bin/env python3
"""Build the local asset catalogue for the ArtStation download batch.

Inputs (read-only):
  New Assets to Check Out/<category>/<pack dir>/...   originals + source.json
  New Assets to Check Out/ASSET-DOWNLOAD-STATUS.log    what was actually fetched
  New Assets to Check Out/WhatsApp asset links.txt     offered titles + URLs
  test-assets/raw/<packId>/                            extracted packs (.extracted marker)
  test-assets/lab/manifest.json                        converted preview candidates
  tools/import-library.py                              conversion table (provenance)

Outputs:
  test-assets/catalog.json    full local catalogue: every pack, every file, every
                              entry with mesh/texture/rig paths, licence, state (git-ignored)
  src/asset-catalog.js        compact engine-free registry (tracked, safe to ship):
                              packs, entry ids, categories, tiers, states, NPC outfit
                              pools; no local paths and no restricted files
"""
import datetime
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIG = os.path.join(ROOT, 'New Assets to Check Out')
RAW = os.path.join(ROOT, 'test-assets/raw')
LAB = os.path.join(ROOT, 'test-assets/lab')
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location('import_library', os.path.join(ROOT, 'tools/import-library.py'))
IMP = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(IMP)

# --------------------------------------------------------------------------- mapping
# Original download folder -> packId (raw extraction folder). 42 packs; the
# "Basic Clothes" folder holds the same free zip as "93 Basic Clothes" and nJzW
# is a link-only text file with no model files.
DIR_PACK = [
    ('10 Bodysuit Set - 5N3vv', '5N3vv'), ('buckle-belt', 'W8eJg'), ('vintage-skirt', 'vJN9K'),
    ('12 in 1 Cloak Pack', 'w2gdk'), ('12-male-basic-tops', 'JmRnB'), ('20-Sleeves', 'ojWXD'),
    ('23 Scarf', 'AYnM2'), ('25 Headband Armor', '2Neol'), ('25-necklace', '502xW'),
    ('27 KNOTS', 'BBbwD'), ('27-basic-women', 'KXVzg'), ('3 worrier Blouse', 'jjq6r'),
    ('3-men-s-vintage-outfit', 'ov1np'), ('30 Armor 3D Models', 'wj95g'), ('30 Medieval Fabric', 'BBbGD'),
    ('33 Cape Models', 'cape'), ('3D Medieval clothes', 'drxqk'), ('40 Tileable Fabric', 'pYj2n'),
    ('40-leather-smart-material', 'Dxxjk'), ('5-leather-belt-models', 'kVmYz'), ('5-leather-gloves', 'Jwz1W'),
    ('5-medieval-hats', '00lM3'), ("60 women's clothes", '9V0nx'), ('7-medieval-capes', 'wyaMB'),
    ('7-shoes-collection', 'agerN'), ('7-women-s-victorian', 'RenA3'), ('75-rings', 'MJ813'),
    ('8 bags and pouches', 'Gngg'), ('8-base-medieval-bracers', 'Xk927'), ('93 Basic Clothes', 'basic-clothes'),
    ('96-female-accessory', 'xkxdO'), ('Basic Clothes', 'women-basic'), ('Medieval Farmer Tunic', 'tunic'),
    ('Medieval Pants Shoes', 'VRW9B'), ('Mystic Wanderer Cloak', '8gxRy'), ('PAPA - MAMA NOEL', 'k1Al9'),
    ('Rigged Humanoid Base Meshes', 'humanoid'), ('Tie-Around shirt', 'LmOBn'), ('female-assassin-costume', 'p8x03'),
    ('30-bread-food-series', 'JmPWg'), ('35-bread-low-poly', 'pROLG'), ('free-56-food-items', 'nJzW'),
    ('Spear and Shield', 'spear'), ('Wooden Staff', 'wooden-staff'),
]

# pack-level editorial data (category, sample reality, licence string seen on the listing)
PACKS = {
    '00lM3': dict(cat='headwear', sample='1 hat (HAT1) of 5 advertised hats/hoods: FBX/OBJ + zprj + 2K diffuse/normal'),
    '2Neol': dict(cat='headwear', sample='2 headband armor base meshes (13-19, 13-20), FBX+OBJ, untextured'),
    '502xW': dict(cat='jewellery', sample='4 necklace/amulet base meshes of 25, FBX+OBJ, untextured'),
    '5N3vv': dict(cat='top', sample='zprj bodysuit project + preview PNG only'),
    '8gxRy': dict(cat='cloak', sample='1 hooded cloak OBJ (409.6k faces, untextured) of the 12-in-1 style cloak'),
    '9V0nx': dict(cat='top', sample='1 outfit (no. 8) of 60, FBX/OBJ thin+thick + zprj + 4K PBR maps'),
    'agerN': dict(cat='shoes', sample='1 shoe model of 7, FBX/OBJ + 4K diffuse/normal/roughness/metalness/opacity + zprj'),
    'AYnM2': dict(cat='headwear', sample='4 of 23 scarves/turbans (ST01, ST05, ST06, ST11), OBJ only, untextured'),
    'basic-clothes': dict(cat='top', sample='3 basic clothes/accessory OBJs (38, 43, 81) + zprj + preview PNGs'),
    'BBbGD': dict(cat='material', sample='fabric material swatches + 1 .sbsar (Substance authoring file)'),
    'BBbwD': dict(cat='accessory', sample='1 OBJ (9.obj, 7.1k faces) + zprj + preview PNG; CLO texture paths are not in the archive'),
    'cape': dict(cat='cloak', sample='1 cape OBJ (23) of 33 + preview PNG'),
    'drxqk': dict(cat='top', sample='1 medieval clothing set, FBX/OBJ + zprj + 4K BaseColor/Height/Metallic/Normal/Roughness'),
    'Dxxjk': dict(cat='material', sample='3 .spsm Substance Painter smart materials only'),
    'Gngg': dict(cat='bag', sample='8 bags/pouches in one OBJ (free.obj, 188k faces), untextured'),
    'humanoid': dict(cat='rig', sample='male+female rigged UE base meshes (+ UE5 Manny/Quin refs)'),
    'jjq6r': dict(cat='top', sample='zprj blouse project + preview PNG only'),
    'JmPWg': dict(cat='food', sample='3 of 30 breads (06, 07, 22), FBX/OBJ + 4K PBR maps'),
    'Jwz1W': dict(cat='gloves', sample='zprj glove project + preview PNG only'),
    'k1Al9': dict(cat='top', sample='1 Christmas outfit OBJ + zprj + preview PNG, untextured'),
    'kVmYz': dict(cat='belt', sample='1 of 5 belts in LP+HP FBX/OBJ + HP 4K PBR maps + poster images'),
    'KXVzg': dict(cat='accessory', sample='1 FBX/OBJ (25, 348k faces) + zprj + 2 preview PNGs'),
    'LmOBn': dict(cat='top', sample='1 tie-around shirt OBJ (363.9k faces), no texture maps'),
    'MJ813': dict(cat='jewellery', sample='3 ring samples of 75+, FBX/OBJ/BLEND, untextured'),
    'ojWXD': dict(cat='material', sample='sleeves material .sbsar + PNG swatches (no mesh)'),
    'ov1np': dict(cat='top', sample='zprj mens vintage outfit project only'),
    'p8x03': dict(cat='armour', sample='1 female assassin costume OBJ (375.3k faces, 19 materials) + ~20 fabric maps'),
    'pROLG': dict(cat='food', sample='3 breads in one FBX (54.8k faces) with textures'),
    'pYj2n': dict(cat='material', sample='tileable fabric pattern PNGs + text note (no mesh)'),
    'RenA3': dict(cat='top', sample="1 women's Victorian outfit (VOL5), FBX/OBJ in 3 thickness variants + 4K maps + zprj"),
    'spear': dict(cat='weapon', sample='4 spear/shield models (3, 4, 5, 9) FBX/OBJ + textures'),
    'tunic': dict(cat='top', sample='1 medieval farmer tunic, FBX/OBJ thin/thick + 4K PBR maps'),
    'vJN9K': dict(cat='top', sample='1 blouse FBX/OBJ (150.4k faces) + zpac project; no maps in archive'),
    'VRW9B': dict(cat='trousers', sample='1 medieval pants model, FBX/OBJ + 4K PBR maps + zprj'),
    'w2gdk': dict(cat='cloak', sample='1 cloak (no. 11) of 12, FBX/OBJ + zprj + 2 preview PNGs (no maps)'),
    'W8eJg': dict(cat='belt', sample='1 buckle belt, FBX/OBJ thin/thick + 2K diffuse/normal + zprj'),
    'wj95g': dict(cat='armour', sample='1 armor piece (DW-Armor-02) of 30, FBX/OBJ + 4K BaseColor/Normal/Metallic/Roughness/Height'),
    'women-basic': dict(cat='top', sample='duplicate of the 93 Basic Clothes free zip (38, 43, 81)', duplicate_of='basic-clothes'),
    'wooden-staff': dict(cat='weapon', sample='wooden staff FBX + blend source'),
    'wyaMB': dict(cat='cloak', sample='1 medieval cape (no. 01) of 7, FBX/OBJ in 3 thicknesses + 4K normal + preview PNG'),
    'Xk927': dict(cat='bracers', sample='bracers OBJ pair set (THIN_WELD 18.4k, TRIMS 67.8k) + 1 normal map + zprj'),
    'xkxdO': dict(cat='accessory', sample='4 free accessory samples of 96 (headband, bra, sock, leg warmer), FBX/OBJ + 2K diffuse/normal + zprj'),
}

# pending / unavailable entries (preview entries are derived from the lab manifest)
# (packId, suffix, name, category, slot, tier, state, mesh, textures, rig, tris, note)
PENDING = [
    ('5N3vv', 'bodysuit-zprj', 'Bodysuit Set (zprj)', 'top', 'top', 'peasant', 'unavailable-tool', None, [], 'unrigged', 0,
     'Free archive ships only the CLO zprj project + preview PNG; needs a CLO/Marvelous Designer authoring tool to export a mesh.'),
    ('8gxRy', 'cloak-hooded', 'Mystic Wanderer hooded cloak', 'cloak', 'cloak', 'ranger', 'pending-poly', 'hooded cloak/hooded cloak.obj', [], 'unrigged', 409635,
     '409.6k faces, no texture maps, unrigged T-pose. Needs decimation approval + rigging + material before preview.'),
    ('AYnM2', 'scarf-01', 'Scarf / Turban ST01 (thin)', 'headwear', 'hood', 'peasant', 'pending-poly', 'ST01-Thin-UNWeld.obj', [], 'unrigged', 143784,
     '143.8k faces, untextured OBJ; previewed variants are ST06 and ST11.'),
    ('AYnM2', 'scarf-05', 'Scarf / Turban ST05 (thin)', 'headwear', 'hood', 'peasant', 'pending-poly', 'ST05-Thin-UNWELD.obj', [], 'unrigged', 165182,
     '165.2k faces, untextured OBJ; previewed variants are ST06 and ST11.'),
    ('BBbGD', 'fabric-sbsar', 'Medieval fabric material (.sbsar)', 'material', '', 'prop', 'pending-materials', None, ['BBbGD swatches'], 'none', 0,
     'Substance Designer .sbsar + swatch PNG/JPG; needs Substance authoring tools to bake for the game.'),
    ('BBbwD', 'knots-9', 'Knots, nodes and snags 9.obj', 'accessory', 'trinket', 'peasant', 'pending-materials', '9.obj', [], 'unrigged', 7116,
     '7.1k-face OBJ; the MTL points at CLO cache textures that are not in the archive, so it previews flat until a material is authored.'),
    ('Dxxjk', 'leather-spsm', 'Leather smart material (.spsm)', 'material', '', 'prop', 'pending-materials', None, [], 'none', 0,
     '3 Substance Painter smart material files only; no mesh or baked maps.'),
    ('jjq6r', 'blouse-zprj', 'Warrior Blouse (zprj)', 'top', 'top', 'peasant', 'unavailable-tool', None, [], 'unrigged', 0,
     'Free archive ships belt.zip containing a zprj project + preview PNG only.'),
    ('Jwz1W', 'gloves-zprj', 'Leather Gloves sample (zprj)', 'gloves', 'gloves', 'ranger', 'unavailable-tool', None, [], 'unrigged', 0,
     'Free sample is a zprj project + preview PNG; needs CLO/MD to export.'),
    ('k1Al9', 'xmas-outfit', 'Papa/Mama Noel outfit (free file)', 'top', 'top', 'peasant', 'pending-textures', 'Obj File.obj', [], 'unrigged', 35464,
     'Seasonal Christmas outfit, 35.5k faces, untextured, unrigged; low medieval priority.'),
    ('kVmYz', 'belt-hp', 'Leather belt HP Vol22-04', 'belt', 'belt', 'ranger', 'pending-poly', 'free/HP-vol22-04.fbx', ['free/HP-Vol22-04_Vol22-04_BaseColor.png'], 'unrigged', 0,
     'High-poly belt counterpart of the previewed LP mesh; not converted (preview uses the LP mesh).'),
    ('KXVzg', 'women-accessories-25', "Women's accessories 25 (pack sample)", 'accessory', 'bag', 'peasant', 'pending-poly', 'Free Pack/25.fbx', [], 'unrigged', 348100,
     '348.1k faces, no diffuse maps (only 900px preview PNGs), unrigged.'),
    ('LmOBn', 'tie-around-shirt', 'Tie-Around shirt', 'top', 'top', 'peasant', 'pending-poly', 'free/cloth-01-thick unweld.obj', [], 'unrigged', 363852,
     '363.9k faces, no texture maps, unrigged.'),
    ('MJ813', 'rings-blend', 'Rings sample .blend source', 'jewellery', 'trinket', 'merchant', 'pending-materials', None, [], 'none', 0,
     'Blend source of the previewed rings; Blender is not installed, FBX/OBJ preview covers the geometry.'),
    ('ojWXD', 'sleeves-sbsar', 'Sleeves material (.sbsar + swatches)', 'material', '', 'prop', 'pending-materials', None, [], 'none', 0,
     'Material-only download (207 MB rar): .sbsar + PNG swatches, no sleeve mesh.'),
    ('ov1np', 'mens-vintage-zprj', "Men's vintage outfit (zprj)", 'top', 'top', 'noble', 'unavailable-tool', None, [], 'unrigged', 0,
     'Free archive is a single zprj project; needs CLO/MD to export.'),
    ('p8x03', 'assassin-costume', 'Female assassin costume', 'armour', 'top', 'ranger', 'pending-poly', 'MD64_OBJ.obj', [], 'unrigged', 375341,
     '375.3k faces across 19 materials with ~20 fabric tile maps; needs split, rigging and material pass.'),
    ('pYj2n', 'fabric-patterns', 'Tileable fabric patterns (10 PNG)', 'material', '', 'prop', 'pending-materials', None, [], 'none', 0,
     'Material-only download: tileable pattern PNGs + note; usable as cloth swatch atlas once matched to a garment.'),
    ('RenA3', 'victorian-outfit', "Women's Victorian outfit VOL5", 'top', 'top', 'noble', 'pending-poly', "FBX/Women's Victorian Vintage Outfit_VOL5_Thin_Weld.fbx", [], 'unrigged', 492703,
     '492.7k faces across 6 parts (button, lace, straps, trims) with 4K diffuse/normal maps; too heavy to preview unrigged without decimation approval.'),
    ('vJN9K', 'blouse', 'Victorian blouse (thin weld)', 'top', 'top', 'noble', 'pending-textures', 'FBX/0-Thin Weld.fbx', [], 'unrigged', 150415,
     '150.4k faces, no texture maps in the archive (only a .zpac project), unrigged.'),
    ('w2gdk', 'cloak11-zprj', 'Cloak 11 zprj project', 'cloak', 'cloak', 'ranger', 'unavailable-tool', None, [], 'unrigged', 0,
     'CLO project for the previewed cloak-11 FBX; needs CLO for texture authoring.'),
    ('Xk927', 'bracers-trims', 'Bracers trim meshes (TRIMS.obj)', 'bracers', 'gloves', 'ranger', 'pending-rig', '01/TRIMS.obj', [], 'unrigged', 67776,
     'Separate 67.8k-face trim geometry meant to layer over the bracers; needs pairing/rigging.'),
    ('jq6r', 'unused', '', '', '', '', '', None, [], '', 0, ''),
]
PENDING = [p for p in PENDING if p[0] != 'jq6r']

# provenance for preview candidates made before this batch
PRIOR_SRC = {
    'tunic-thin': ('Medieval_Tunic4/Fbx_thin_weld.fbx', ['Medieval_Tunic4/Tunic4_Textures/Tunic4_BaseColor.png', 'Medieval_Tunic4/Tunic4_Textures/Tunic4_Normal.png'], 68535, 0.01),
    'tunic-thick': ('Medieval_Tunic4/Fbx_thick.fbx', ['Medieval_Tunic4/Tunic4_Textures/Tunic4_BaseColor.png'], 170274, 0.01),
    'women-38': ('38.obj', ['38.png'], 72384, 0.001),
    'women-43': ('43.obj', ['43.png'], 102161, 0.001),
    'women-81': ('81.obj', ['81.png'], 13194, 0.001),
    'cape-23': ('23.obj', ['23.png'], 49928, 0.001),
    'spear-3': ('4 Free Models/Spear and Spearhead Pack (3)/3.fbx', [], 1724, 0.01),
    'spear-4': ('4 Free Models/Spear and Spearhead Pack (4)/4.FBX', [], 4112, 0.01),
    'spear-5': ('4 Free Models/5/5.fbx', [], 44704, 0.004),
    'spear-9': ('4 Free Models/9/9.fbx', [], 45152, 0.004),
    'wooden-staff': ('WoodenStaff.fbx', [], 152, 0.01),
    'humanoid-male': ('SKM_Male_Base_Mesh.fbx', [], 24518, 0.01),
    'humanoid-female': ('SKM_Female_Base_Mesh.fbx', [], 24798, 0.01),
}

TIER_POOLS = {
    'peasant': ['peasant', 'farmer', 'villager'],
    'ranger': ['ranger', 'adventurer', 'hunter'],
    'merchant': ['merchant', 'innkeeper', 'blacksmith', 'artisan'],
    'guard': ['guard', 'knight'],
    'mage': ['mage', 'scholar'],
    'noble': ['noble', 'chief', 'prefect'],
    'royal': ['royal'],
}

OUT_MISSING = [('nJzW', 'Free 56 Food items | 4K Cinematic LOD | PBR', 'ArtStation Food and Cooking')]

# the six earlier packs were extracted under short ids but are listed in the link sheet under their product id
LINK_ALIAS = {'tunic': 'w2kYz', 'basic-clothes': 'DxABk', 'women-basic': 'DxABk', 'cape': 'w2Kkg',
              'wooden-staff': 'qplJv', 'humanoid': 'BBLXD', 'spear': '0yaJB'}
TITLE_OVERRIDE = {'women-basic': '93 Basic Clothes (duplicate folder of the same free zip)'}

LINK_RE = re.compile(r'https://www\.artstation\.com/marketplace/p/([A-Za-z0-9]+)/')


def load_links():
    links, title, cur = {}, None, None
    p = os.path.join(ORIG, 'WhatsApp asset links.txt')
    for line in open(p, encoding='utf8'):
        s = line.strip()
        if not s or s.startswith('*') or s.startswith('Vaelwyn'):
            continue
        m = LINK_RE.search(s)
        if m:
            if title:
                links[m.group(1)] = {'title': title, 'url': s}
            title = None
        elif s.startswith('http'):
            cur = s
            m2 = LINK_RE.search(s)
            if m2:
                links[m2.group(1)] = {'title': title or '', 'url': s}
            title = None
        else:
            title = s
    return links


def walk_files(d):
    out = []
    for dp, dn, fs in os.walk(d):
        dn[:] = [x for x in dn if x != '__MACOSX']
        for f in fs:
            if f == '.extracted' or f.startswith('._'):
                continue
            out.append(os.path.relpath(os.path.join(dp, f), d))
    return sorted(out)


def main():
    links = load_links()
    manifest = json.load(open(os.path.join(LAB, 'manifest.json')))
    lab_by_pack = {}
    for e in manifest['items']:
        lab_by_pack.setdefault(e.get('packId'), []).append(e)

    # map original folders -> raw pids
    dirs = []
    for cat in sorted(os.listdir(ORIG)):
        cp = os.path.join(ORIG, cat)
        if not os.path.isdir(cp):
            continue
        for d in sorted(os.listdir(cp)):
            if os.path.isdir(os.path.join(cp, d)):
                dirs.append((cat, d))
    mapped, unmapped = {}, []
    for cat, d in dirs:
        pid = None
        for key, val in DIR_PACK:
            if key.lower() in d.lower():
                pid = val
                break
        if pid is None:
            unmapped.append((cat, d))
        else:
            mapped.setdefault(pid, []).append({'category': cat, 'dir': d})
    if unmapped:
        raise SystemExit('unmapped original folders: %r' % (unmapped,))

    status_log = {}
    for line in open(os.path.join(ORIG, 'ASSET-DOWNLOAD-STATUS.log'), encoding='utf8', errors='replace'):
        m = re.match(r'^(\d\d:\d\d:\d\d) (\w+) (\w{5}) ?(.*)$', line.strip())
        if m and (m.group(3) not in status_log or m.group(2) in ('STOP', 'COMPLETE')):
            status_log[m.group(3)] = (m.group(2), m.group(4))

    raw_pids = sorted(x for x in os.listdir(RAW) if os.path.isdir(os.path.join(RAW, x)))
    itab = {it['id']: it for it in IMP.ITEMS}
    entries = []
    for pid in raw_pids:
        meta = PACKS[pid]
        lk = links.get(LINK_ALIAS.get(pid, pid), {})
        # title: prefer the listing title captured in the WhatsApp link sheet
        title = TITLE_OVERRIDE.get(pid) or lk.get('title') or pid
        src_dirs = mapped.get(pid, [])
        files = walk_files(os.path.join(RAW, pid))
        archives = []
        ext = os.path.join(RAW, pid, '.extracted')
        if os.path.isfile(ext):
            archives.append(open(ext).read().strip())
        for sd in src_dirs:
            for f in os.listdir(os.path.join(ORIG, sd['category'], sd['dir'])):
                if f.lower().endswith(('.zip', '.rar', '.7z')):
                    archives.append(f)
        pack = {
            'id': pid,
            'title': title,
            'category': meta['cat'],
            'source': lk.get('url') or '',
            'licence': 'unverified',
            'licenceNote': 'Free ArtStation library offer; no redistribution grant recorded or verified - local preview only',
            'rawDir': 'test-assets/raw/' + pid,
            'sourceDirs': ['New Assets to Check Out/' + sd['category'] + '/' + sd['dir'] for sd in src_dirs],
            'archives': sorted(set(archives)),
            'downloadState': status_log.get(pid, ('', ''))[0] or ('LINK-ONLY' if not files else ''),
            'sample': meta['sample'],
            'duplicateOf': meta.get('duplicate_of'),
            'fileCount': len(files),
            'files': files,
            'entries': [],
        }
        for e in sorted(lab_by_pack.get(pid, []), key=lambda x: x['id']):
            if e.get('kind') == 'texture':
                continue
            it = itab.get(e['id'])
            if it:
                mesh = it['src'][0]
                texs = [x for x in (it.get('albedo'), it.get('normal')) if x]
                rig = 'unrigged'
            else:
                mesh, texs, _, _ = PRIOR_SRC.get(e['id'], (None, [], 0, e.get('unit')))
                rig = 'rigged (ref only)' if pid == 'humanoid' else 'unrigged'
            if pid == 'humanoid':
                rig = 'rigged (UE5 skeleton, reference only)'
            ent = {
                'id': pid + '/' + e['id'].split('-', 1)[1] if e['id'].startswith(pid + '-') else pid + '/' + e['id'],
                'labId': e['id'],
                'name': e['name'],
                'category': e['category'],
                'slots': e.get('slots') or [],
                'tier': e.get('tier') or 'prop',
                'state': 'preview',
                'mesh': mesh,
                'textures': texs,
                'rig': rig,
                'tris': e.get('tris') or (PRIOR_SRC.get(e['id'], (None, None, 0))[2] or None),
                'unit': e.get('unit'),
                'fit': e.get('fit'),
                'fitState': e.get('fitState') or 'prop',
                'note': e.get('note', ''),
            }
            pack['entries'].append(ent)
        for (pp, suffix, name, cat, slot, tier, state, mesh, texs, rig, tris, note) in PENDING:
            if pp != pid:
                continue
            pack['entries'].append({
                'id': pid + '/' + suffix, 'labId': None, 'name': name, 'category': cat,
                'slots': [slot] if slot else [], 'tier': tier, 'state': state, 'mesh': mesh,
                'textures': texs, 'rig': rig, 'tris': tris or None, 'unit': None,
                'fit': None, 'fitState': None, 'note': note,
            })
        if meta.get('duplicate_of'):
            for ent in pack['entries']:
                ent['state'] = 'duplicate'
            pack['entries'].append({
                'id': pid + '/same-as-basic-clothes', 'labId': None, 'name': 'Same free zip as ' + meta['duplicate_of'],
                'category': 'top', 'slots': [], 'tier': 'peasant', 'state': 'duplicate', 'mesh': None,
                'textures': [], 'rig': 'unrigged', 'tris': None, 'unit': None, 'fit': None, 'fitState': None,
                'note': 'Duplicate download of the 93 Basic Clothes free zip; the catalogue keys it under basic-clothes.',
            })
        entries.append(pack)

    # link-only pack with no model files
    missing = []
    for pid, title, cat in OUT_MISSING:
        lk = links.get(pid, {})
        missing.append({
            'id': pid, 'title': lk.get('title') or title, 'category': 'food', 'source': lk.get('url') or '',
            'licence': 'unverified', 'state': 'unavailable-source',
            'sourceDirs': ['New Assets to Check Out/' + cat + '/free-56-food-items-4k-cinematic-lod-pbr - nJzW'],
            'files': ['Food-pack-google-drive-link.txt'],
            'entries': [{'id': pid + '/food-56', 'labId': None, 'name': title, 'category': 'food', 'slots': [],
                         'tier': 'prop', 'state': 'unavailable-source', 'mesh': None, 'textures': [], 'rig': 'none',
                         'tris': None, 'unit': None, 'fit': None, 'fitState': None,
                         'note': 'Download folder holds only a Google Drive link text file; not followed per instructions.'}],
        })

    # offered but never downloaded (from the category sources.json lists)
    not_downloaded = []
    for cat, fn in (('clothing', 'ArtStation Clothing and Accessories'), ('food', 'ArtStation Food and Cooking'),
                    ('furniture', 'ArtStation Furniture and Props'), ('weapons', 'ArtStation Weapons and Props')):
        p = os.path.join(ORIG, fn, 'sources.json')
        if not os.path.isfile(p):
            continue
        for row in json.load(open(p)):
            m = LINK_RE.search(row.get('url') or '')
            if not m:
                continue
            pid = m.group(1)
            if pid in raw_pids or pid == 'nJzW' or pid in LINK_ALIAS.values():
                continue
            t = re.sub(r'\s+', ' ', (row.get('title') or '')).strip()
            not_downloaded.append({'id': pid, 'title': t[:120], 'category': cat,
                                   'source': row.get('url'), 'state': 'not-downloaded'})

    catalog = {
        'generated': datetime.date.today().isoformat(),
        'note': 'Local-only index of every file in the 42 ArtStation packs staged in test-assets/raw. No pack has a verified redistribution grant; nothing here is published.',
        'states': {
            'preview': 'converted to a local GLB (test-assets/lab/manifest.json) for the Test Bench',
            'pending-rig': 'mesh exists; needs rigging/fitting to the male/female UAL rigs',
            'pending-poly': 'mesh exists but is very heavy or untextured; needs decimation approval and/or rigging',
            'pending-textures': 'mesh exists; no usable diffuse/normal maps in the archive',
            'pending-materials': 'material/authoring-file only (.sbsar/.spsm/Png swatches), no game mesh',
            'unavailable-tool': 'needs CLO/Marvelous Designer/Blender to export (.zprj/.zpac/.blend only)',
            'unavailable-source': 'no model files on disk (link-only)',
            'duplicate': 'same archive as another catalogue pack',
        },
        'fitStates': {
            'rigid-attach': 'single-bone try-on in the local Test Bench (standing fit/length check, no skin weights)',
            'pending-skinning': 'T-pose garment needs weighted skinning to the traveller rigs before try-on',
            'pending-fit': 'group/pair mesh, coiled or oversized piece needs splitting, re-posing or fitting first',
            'prop': 'world prop, weapon or reference model; not worn',
        },
        'packs': entries,
        'missing': missing,
        'notDownloaded': not_downloaded,
    }
    os.makedirs(os.path.join(ROOT, 'test-assets'), exist_ok=True)
    json.dump(catalog, open(os.path.join(ROOT, 'test-assets/catalog.json'), 'w'), indent=1)

    # ---------------- compact tracked registry (no local paths) ----------------
    packs_js = []
    for p in entries:
        packs_js.append({
            'id': p['id'], 'title': p['title'], 'category': p['category'], 'source': p['source'],
            'licence': p['licence'], 'sample': p['sample'], 'duplicateOf': p['duplicateOf'],
            'files': p['fileCount'],
            'entries': [{k: e[k] for k in ('id', 'name', 'category', 'slots', 'tier', 'state', 'rig', 'tris', 'fit', 'fitState', 'labId')} for e in p['entries']],
        })
    for p in missing:
        packs_js.append({
            'id': p['id'], 'title': p['title'], 'category': p['category'], 'source': p['source'],
            'licence': p['licence'], 'sample': 'Google Drive link only', 'duplicateOf': None, 'files': 1,
            'entries': [{k: e[k] for k in ('id', 'name', 'category', 'slots', 'tier', 'state', 'rig', 'tris', 'fit', 'fitState', 'labId')} for e in p['entries']],
        })
    js = build_js(packs_js, not_downloaded)
    open(os.path.join(ROOT, 'src/asset-catalog.js'), 'w').write(js)

    # ---------------- summary ----------------
    n_ent = sum(len(p['entries']) for p in entries)
    by_state = {}
    for p in entries + missing:
        for e in p['entries']:
            by_state[e['state']] = by_state.get(e['state'], 0) + 1
    print('packs %d (+%d link-only, %d offered-not-downloaded)  files %d  entries %d' % (
        len(entries), len(missing), len(not_downloaded), sum(len(p['files']) for p in entries), n_ent))
    print('states:', ', '.join('%s=%d' % kv for kv in sorted(by_state.items())))
    previews = [e['labId'] for p in entries for e in p['entries'] if e['state'] == 'preview']
    print('preview entries:', len(previews))


def build_js(packs, not_downloaded):
    def js(v):
        return json.dumps(v, ensure_ascii=False)
    out = []
    out.append('/*')
    out.append(' * Vaelwyn asset catalogue - registry of the 42 ArtStation packs downloaded on')
    out.append(' * 2026-12-16 download batch and every candidate entry derived from them.')
    out.append(' *')
    out.append(' * Engine-free, pure data + helpers (node and browser). No file paths, no raw')
    out.append(' * models: originals and converted preview models stay local to the workspace.')
    out.append(' * Every pack carries licence "unverified" (free library claim, no redistribution')
    out.append(' * grant on record) so nothing here is wired into the published game; entries')
    out.append(' * carry a state so pending/unavailable items never load a broken model.')
    out.append(' */')
    out.append('(function (root, factory) {')
    out.append('  const api = factory();')
    out.append("  if (typeof module === 'object' && module.exports) module.exports = api;")
    out.append('  else root.VaelwynAssetCatalog = api;')
    out.append("})(typeof globalThis === 'object' ? globalThis : this, function () {")
    out.append("  'use strict';")
    out.append('')
    out.append('  // entry states, most-ready first')
    out.append('  const STATES = {')
    out.append("    preview: 'Local preview ready (Test Bench GLB, unpublished)',")
    out.append("    'pending-rig': 'Needs rigging / fitting to the traveller rigs',")
    out.append("    'pending-poly': 'Too heavy or untextured for preview; needs decimation approval + rigging',")
    out.append("    'pending-textures': 'Mesh present, no diffuse/normal maps in the archive',")
    out.append("    'pending-materials': 'Material or authoring file only (sbsar/spsm/swatches)',")
    out.append("    'unavailable-tool': 'Needs CLO / Marvelous Designer / Blender to export',")
    out.append("    'unavailable-source': 'No model files on disk (link only)',")
    out.append("    duplicate: 'Same archive as another pack'")
    out.append('  };')
    out.append('')
    out.append('  // fitting: rigid-attach = single-bone try-on in the local Test Bench (standing')
    out.append('  // check only); everything else is queued for skinning / splitting / re-posing.')
    out.append('  const FIT_STATES = {')
    out.append("    'rigid-attach': 'Rigid single-bone try-on (standing fit check, no skin weights)',")
    out.append("    'pending-skinning': 'Needs weighted skinning to the traveller rigs',")
    out.append("    'pending-fit': 'Needs splitting, re-posing or fitting',")
    out.append("    prop: 'World prop / weapon / reference, not worn'")
    out.append('  };')
    out.append('')
    out.append('  // wardrobe / shop tiers: only the starter peasant + ranger sets are unlocked at')
    out.append('  // creation (see progression.js DEFAULT_UNLOCKED); the rest stay registered here')
    out.append('  // as future shop / NPC / royal options until licensed and rigged.')
    out.append('  const TIERS = [')
    out.append("    { id: 'peasant', label: 'Peasant', starter: true, shops: ['village tailor'], npc: ['farmer', 'villager', 'villager_m'] },")
    out.append("    { id: 'ranger', label: 'Ranger', starter: true, shops: ['village tailor'], npc: ['adventurer'] },")
    out.append("    { id: 'merchant', label: 'Merchant / artisan', starter: false, shops: ['market stalls', 'tailor'], npc: ['merchant', 'innkeeper', 'blacksmith'] },")
    out.append("    { id: 'guard', label: 'Guard', starter: false, shops: ['guard armourer'], npc: ['guard'] },")
    out.append("    { id: 'mage', label: 'Scholar / mage', starter: false, shops: ['apothecary'], npc: ['prefect'] },")
    out.append("    { id: 'noble', label: 'Noble', starter: false, shops: ['tailor (upper quarter)'], npc: ['chief', 'prefect'] },")
    out.append("    { id: 'royal', label: 'Royal', starter: false, shops: ['royal outfitter'], npc: ['chief'] },")
    out.append("    { id: 'prop', label: 'World prop / food', starter: false, shops: ['bakers', 'market stalls'], npc: [] },")
    out.append("    { id: 'ref', label: 'Reference only', starter: false, shops: [], npc: [] }")
    out.append('  ];')
    out.append('')
    out.append('  // Registered NPC outfit pools: role -> candidate entry ids (all still pending')
    out.append('  // licence + rigging, so the live NPC banks keep using their current rigs).')
    out.append('  const NPC_OUTFIT_POOLS = {')
    out.append("    farmer: ['drxqk/tunic-medieval', 'VRW9B/pants-medieval', 'agerN/shoes', 'AYnM2/scarf-06', 'xkxdO/headband', 'w2gdk/cloak11'],")
    out.append("    villager: ['xkxdO/bra', 'xkxdO/sock', 'xkxdO/legwarmer', '9V0nx/outfit-8', 'w2gdk/cloak11'],")
    out.append("    adventurer: ['w2gdk/cloak11', 'wyaMB/cape-01', 'Xk927/bracers', 'W8eJg/belt-buckle', 'kVmYz/belt-lp', '2Neol/headband-a', '2Neol/headband-b', 'Gngg/bags'],")
    out.append("    merchant: ['wyaMB/cape-01', '00lM3/hat-medieval', 'W8eJg/belt-buckle', 'kVmYz/belt-lp', 'Gngg/bags', '502xW/necklace-03b'],")
    out.append("    guard: ['wj95g/armor-dw02', 'Xk927/bracers', '2Neol/headband-b'],")
    out.append("    prefect: ['RenA3/victorian-outfit', 'vJN9K/blouse', '502xW/necklace-09', '502xW/necklace-23', 'MJ813/rings'],")
    out.append("    chief: ['RenA3/victorian-outfit', 'p8x03/assassin-costume', 'MJ813/rings', '502xW/necklace-09'],")
    out.append('  };')
    out.append('')
    out.append('  // Offered packs that were never downloaded (no files requested here).')
    out.append('  const NOT_DOWNLOADED = ' + js(not_downloaded) + ';')
    out.append('')
    out.append('  // 42 staged packs (plus the link-only food pack nJzW) with their entries.')
    out.append('  const PACKS = [')
    for p in packs:
        out.append('    ' + js(p) + ',')
    out.append('  ];')
    out.append('')
    helpers = r'''
  const PACK_BY_ID = {}, ENTRY_BY_ID = {};
  for (const p of PACKS) {
    PACK_BY_ID[p.id] = p;
    for (const e of p.entries) ENTRY_BY_ID[e.id] = Object.assign({ packId: p.id, licence: p.licence }, e);
  }
  function packs() { return PACKS.slice(); }
  function pack(id) { return PACK_BY_ID[id] || null; }
  function entry(id) { return ENTRY_BY_ID[id] || null; }
  function entries() { return Object.keys(ENTRY_BY_ID).map(function (k) { return ENTRY_BY_ID[k]; }); }
  function byState(state) { return entries().filter(function (e) { return e.state === state; }); }
  function previewEntries() { return byState('preview'); }
  function pendingEntries() { return entries().filter(function (e) { return e.state !== 'preview' && e.state !== 'duplicate'; }); }
  function byTier(tier) { return entries().filter(function (e) { return e.tier === tier; }); }
  function byCategory(category) { return entries().filter(function (e) { return e.category === category; }); }
  function categories() {
    const seen = [];
    for (const e of entries()) if (seen.indexOf(e.category) < 0 && e.category) seen.push(e.category);
    return seen;
  }
  function summary() {
    const by = {}, byCat = {};
    for (const e of entries()) { by[e.state] = (by[e.state] || 0) + 1; byCat[e.category] = (byCat[e.category] || 0) + 1; }
    return { packs: PACKS.length, files: PACKS.reduce(function (n, p) { return n + p.files; }, 0), entries: entries().length, byState: by, byCategory: byCat, notDownloaded: NOT_DOWNLOADED.length };
  }
  return {
    STATES, FIT_STATES, TIERS, NPC_OUTFIT_POOLS, NOT_DOWNLOADED, PACKS,
    packs, pack, entry, entries, byState, previewEntries, pendingEntries, byTier, byCategory, categories, summary
  };
});
'''
    out.append(helpers)
    return '\n'.join(out)


if __name__ == '__main__':
    main()
