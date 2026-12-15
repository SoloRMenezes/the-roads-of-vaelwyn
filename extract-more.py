"""Build the playable character, weapon and sound assets from the source packs.

Source archives are only ever read, never modified. Outputs go to assets/:
  assets/chars/<gender>_<outfit>.glb   full character (body skin + outfit + every
                                       hairstyle as a toggleable node) with
                                       downscaled, embedded textures
  assets/weapons/<name>.glb            KayKit weapon with embedded texture
  assets/audio/<key>.mp3               curated mono/stereo clips (small bitrates)

Run:  python3 extract-more.py [chars|weapons|audio|all]
"""
from pathlib import Path
import json
import os
import shutil
import struct
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / 'assets'
TMP = Path('/tmp/vaelwyn-extract')
TMP.mkdir(exist_ok=True)

CHARS_ZIP = ROOT / 'Universal Base Characters[Standard].zip'
OUTFITS_ZIP = ROOT / 'Modular Character Outfits - Fantasy[Standard].zip'
WEAPONS_ZIP = ROOT / 'KayKit_FantasyWeaponsBits_1.0_FREE.zip'
SOUNDS_ZIP = ROOT / '400 Sounds Pack.zip'
EXTRA_ZIP = ROOT / '96 Extra SFX.zip'

CHARS_PREFIX = 'Universal Base Characters[Standard]/'
OUTFITS_PREFIX = 'Modular Character Outfits - Fantasy[Standard]/Exports/glTF (Godot-Unreal)/Outfits/'
HAIR_PREFIX = 'Universal Base Characters[Standard]/Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)/'
BASE_PREFIX = 'Universal Base Characters[Standard]/Base Characters/Godot - UE/'
WEAPONS_PREFIX = 'KayKit_FantasyWeaponsBits_1.0_FREE/Assets/gltf/'

COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}
ATTR = 34962
ELEM = 34963


# --------------------------------------------------------------------------- images
def shrink(data, name, size, fmt='jpeg', quality=78):
    """Downscale an image with sips (no PIL on this machine). Cached in TMP."""
    ext = '.jpg' if fmt == 'jpeg' else '.png'
    out = TMP / f'{name}-{size}.{ext}'
    if not out.exists():
        src = TMP / f'{name}.src'
        src.write_bytes(data)
        cmd = ['sips', '-s', 'format', 'jpeg' if fmt == 'jpeg' else 'png']
        if fmt == 'jpeg':
            cmd += ['-s', 'formatOptions', str(quality)]
        cmd += ['-Z', str(size), str(src), '--out', str(out)]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        src.unlink()
    return out.read_bytes(), ('image/jpeg' if fmt == 'jpeg' else 'image/png')


# --------------------------------------------------------------------------- glTF builder
class Builder:
    def __init__(self):
        self.doc = {
            'asset': {'version': '2.0', 'generator': 'Vaelwyn asset pipeline'},
            'scene': 0,
            'scenes': [{'nodes': []}],
            'nodes': [], 'meshes': [], 'materials': [], 'textures': [], 'images': [],
            'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
            'accessors': [], 'bufferViews': [],
            'buffers': [{'byteLength': 0}],
            'skins': [],
        }
        self.bin = bytearray()

    def view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        off = len(self.bin)
        self.bin.extend(data)
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            bv['target'] = target
        self.doc['bufferViews'].append(bv)
        return len(self.doc['bufferViews']) - 1

    def image(self, name, data, mime):
        bv = self.view(data)
        self.doc['images'].append({'name': name, 'mimeType': mime, 'bufferView': bv})
        return len(self.doc['images']) - 1

    def texture(self, image_index):
        self.doc['textures'].append({'sampler': 0, 'source': image_index})
        return len(self.doc['textures']) - 1

    def material(self, name, tex_index, rough=0.85, double=False, metallic=0.0, emissive=None):
        pbr = {'baseColorTexture': {'index': tex_index}, 'metallicFactor': metallic, 'roughnessFactor': rough}
        m = {'name': name, 'pbrMetallicRoughness': pbr}
        if double:
            m['doubleSided'] = True
        if emissive:
            m['emissiveFactor'] = emissive
        self.doc['materials'].append(m)
        return len(self.doc['materials']) - 1

    def accessor(self, values, ctype, atype, target=None, minmax=False, normalized=False):
        fmt, _ = COMP[ctype]
        data = bytearray()
        for v in values:
            data += struct.pack('<' + fmt * len(v), *v)
        bv = self.view(bytes(data), target)
        acc = {'bufferView': bv, 'componentType': ctype, 'count': len(values), 'type': atype}
        if normalized:
            acc['normalized'] = True
        if minmax:
            n = len(values[0])
            acc['min'] = [min(v[k] for v in values) for k in range(n)]
            acc['max'] = [max(v[k] for v in values) for k in range(n)]
        self.doc['accessors'].append(acc)
        return len(self.doc['accessors']) - 1

    def glb(self):
        self.doc['buffers'][0]['byteLength'] = len(self.bin)
        js = json.dumps(self.doc, separators=(',', ':')).encode('utf-8')
        while len(js) % 4:
            js += b' '
        out = bytearray()
        out += struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(self.bin))
        out += struct.pack('<I4s', len(js), b'JSON') + js
        out += struct.pack('<I4s', len(self.bin), b'BIN\0') + self.bin
        return bytes(out)


def read_raw(doc, z, base, uri):
    if uri.startswith('data:'):
        import base64
        return base64.b64decode(uri.split(',', 1)[1])
    return z.read(base + uri)


def read_accessor(doc, raw, idx):
    a = doc['accessors'][idx]
    bv = doc['bufferViews'][a['bufferView']]
    fmt, size = COMP[a['componentType']]
    nc = NCOMP[a['type']]
    buf = raw[bv['buffer']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride') or size * nc
    count = a['count']
    vals = [struct.unpack_from('<' + fmt * nc, buf, start + i * stride) for i in range(count)]
    if a.get('normalized') and a['componentType'] != 5126:
        div = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}[a['componentType']]
        vals = [tuple(c / div for c in v) for v in vals]
        return vals, a, True
    return vals, a, False


def remap_joints(values, mapping):
    return [tuple(mapping[c] for c in v) for v in values]


def build_mesh(b, src, raw, mesh_index, mat_for, joint_names=None, keep_joints=None, first_skin=None):
    """Copy one glTF mesh into the builder, keeping only the attributes we render.
    Returns (mesh_index, dropped_triangles). If keep_joints is given, only triangles
    whose three vertices are dominated by those joints are kept (used to trim the
    base body down to head/neck/hands)."""
    mesh = src['meshes'][mesh_index]
    out_prims = []
    dropped = 0
    for p in mesh['primitives']:
        attrs = p['attributes']
        pos, pa, _ = read_accessor(src, raw, attrs['POSITION'])
        if 'indices' not in p:
            idx = [(i,) for i in range(len(pos))]
            ict, inorm = 5123, False
        else:
            idx, ia, inorm = read_accessor(src, raw, p['indices'])
            ict = ia['componentType']
        idx = [v[0] for v in idx]
        data = {'POSITION': (pos, pa['componentType'], pa.get('normalized', False), True)}
        for name in ('NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'):
            if name in attrs:
                vals, a, norm = read_accessor(src, raw, attrs[name])
                data[name] = (vals, a['componentType'], norm, False)

        if keep_joints is not None and 'JOINTS_0' in attrs and joint_names:
            jv, jnorm = data['JOINTS_0'][0], data['JOINTS_0'][2]
            wv, wnorm = data['WEIGHTS_0'][0], data['WEIGHTS_0'][2]
            dom = []
            for i in range(len(pos)):
                js, ws = jv[i], wv[i]
                best = max(range(4), key=lambda k: ws[k] if not jnorm else ws[k])
                dom.append(joint_names[js[best]] if 0 <= js[best] < len(joint_names) else '')
            keep_tris = []
            tris = [(idx[i], idx[i + 1], idx[i + 2]) for i in range(0, len(idx) - 2, 3)]
            for a_, b_, c_ in tris:
                if dom[a_] in keep_joints and dom[b_] in keep_joints and dom[c_] in keep_joints:
                    keep_tris.append((a_, b_, c_))
                else:
                    dropped += 1
            used = sorted({v for t in keep_tris for v in t})
            remap = {old: new for new, old in enumerate(used)}
            idx = [remap[v] for t in keep_tris for v in t]
            for name in list(data.keys()):
                vals, ct, norm, mm = data[name]
                data[name] = ([vals[o] for o in used], ct, norm, mm)
            if not keep_tris:
                continue
            if len(used) <= 65535:
                ict = 5123

        out_attrs = {}
        for name in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'):
            if name not in data:
                continue
            vals, ct, norm, mm = data[name]
            out_attrs[name] = b.accessor(vals, ct, {'POSITION': 'VEC3', 'NORMAL': 'VEC3', 'TEXCOORD_0': 'VEC2',
                                                     'JOINTS_0': 'VEC4', 'WEIGHTS_0': 'VEC4'}[name],
                                         ATTR, minmax=mm, normalized=norm)
        if ict == 5125 and len(idx) <= 65535 * 3 and max(idx) <= 65535:
            ict = 5123
        idx_acc = b.accessor([(v,) for v in idx], ict, 'SCALAR', ELEM)
        prim = {'attributes': out_attrs, 'indices': idx_acc}
        mat = mat_for(p.get('material'))
        if mat is not None:
            prim['material'] = mat
        out_prims.append(prim)
    b.doc['meshes'].append({'name': mesh.get('name', 'mesh'), 'primitives': out_prims})
    return len(b.doc['meshes']) - 1, dropped


def add_skin(b, src, raw, src_skin_index, master_idx_by_name, name, joint_names_out=None):
    skin = src['skins'][src_skin_index]
    names = [src['nodes'][j].get('name') for j in skin['joints']]
    joints = []
    for n in names:
        if n not in master_idx_by_name:
            raise KeyError('joint missing in master: ' + str(n))
        joints.append(master_idx_by_name[n])
    ibm, ia, _ = read_accessor(src, raw, skin['inverseBindMatrices'])
    ibm_acc = b.accessor(ibm, ia['componentType'], 'MAT4', None, normalized=ia.get('normalized', False))
    b.doc['skins'].append({'name': name, 'joints': joints, 'inverseBindMatrices': ibm_acc})
    if joint_names_out is not None:
        joint_names_out.extend(names)
    return len(b.doc['skins']) - 1


# --------------------------------------------------------------------------- characters
HAIR_VARIANTS = [
    # (node name, source gltf in Rigged to Head Bone, hairstyle material key, genders)
    ('hair_Long', 'Hair_Long', 'hair2', 'mf'),
    ('hair_Buns', 'Hair_Buns', 'hair2', 'mf'),
    ('hair_SimpleParted', 'Hair_SimpleParted', 'hair1', 'mf'),
    ('hair_Short', 'Hair_Buzzed', 'hair1', 'm'),
    ('hair_ShortF', 'Hair_BuzzedFemale', 'hair1', 'f'),
    ('hair_Beard', 'Hair_Beard', 'hair1', 'm'),
]

EXPOSED_JOINTS = {'Head', 'neck_01', 'hand_l', 'hand_r', 'lowerarm_l', 'lowerarm_r'}
for side in ('l', 'r'):
    for finger in ('index', 'middle', 'pinky', 'ring', 'thumb'):
        for n in range(1, 5):
            EXPOSED_JOINTS.add(f'{finger}_0{n}_{side}')
            EXPOSED_JOINTS.add(f'{finger}_0{n}_leaf_{side}')


def build_character(zb, zo, gender, outfit, trim_body=True):
    gcap = 'Male' if gender == 'male' else 'Female'
    base_file = f'Superhero_{gcap}_FullBody'
    outfit_file = f'{gcap}_{outfit.capitalize()}'
    master = json.loads(zo.read(OUTFITS_PREFIX + outfit_file + '.gltf'))
    master_raw = [zo.read(OUTFITS_PREFIX + buf['uri']) for buf in master['buffers']]
    base = json.loads(zb.read(BASE_PREFIX + base_file + '.gltf'))
    base_raw = [zb.read(BASE_PREFIX + buf['uri']) for buf in base['buffers']]

    b = Builder()
    # 1. master nodes / skeleton (clothing rig + meshes), strip mesh references for now
    nodes = json.loads(json.dumps(master['nodes']))
    for n in nodes:
        n.pop('mesh', None)
        n.pop('skin', None)
    b.doc['nodes'] = nodes
    master_index = {}
    for i, n in enumerate(nodes):
        name = n.get('name')
        if name and name not in master_index:
            master_index[name] = i
    master_skin = add_skin(b, master, master_raw, 0, master_index, 'skin_outfit')
    outfit_mat = None

    # textures
    outfit_png = zo.read(OUTFITS_PREFIX + f'T_{outfit.capitalize()}_BaseColor.png')
    outfit_bytes, outfit_mime = shrink(outfit_png, f'outfit_{outfit}', 1024, 'jpeg', 80)
    skin_name = 'T_Superhero_Female_Light_BaseColor.png' if gender == 'female' else 'T_Superhero_Male_Ligh.png'
    skin_png = zb.read(CHARS_PREFIX + 'Base Characters/Textures/' + skin_name)
    skin_bytes, skin_mime = shrink(skin_png, f'skin_{gender}', 512, 'jpeg', 82)
    hair1_png = zb.read(CHARS_PREFIX + 'Base Characters/Textures/T_Hair_1_BaseColor.png')
    hair1_bytes, hair1_mime = shrink(hair1_png, 'hair1', 512, 'jpeg', 78)
    hair2_png = zb.read(CHARS_PREFIX + 'Base Characters/Textures/T_Hair_2_BaseColor.png')
    hair2_bytes, hair2_mime = shrink(hair2_png, 'hair2', 512, 'jpeg', 78)
    eye_bytes = zb.read(CHARS_PREFIX + 'Base Characters/Textures/T_Eye_Brown.png')

    tex_outfit = b.texture(b.image('outfit', outfit_bytes, outfit_mime))
    tex_skin = b.texture(b.image('skin', skin_bytes, skin_mime))
    tex_hair1 = b.texture(b.image('hair1', hair1_bytes, hair1_mime))
    tex_hair2 = b.texture(b.image('hair2', hair2_bytes, hair2_mime))
    tex_eye = b.texture(b.image('eye', eye_bytes, 'image/png'))

    mats = {
        'outfit': b.material('MI_Outfit', tex_outfit, rough=0.86),
        'skin': b.material('MI_Skin', tex_skin, rough=0.72),
        'hair1': b.material('MI_Hair_1', tex_hair1, rough=0.7, double=True),
        'hair2': b.material('MI_Hair_2', tex_hair2, rough=0.7, double=True),
        'eye': b.material('MI_Eyes', tex_eye, rough=0.35),
    }

    # 2. outfit mesh nodes (reuse the master node slots)
    for i, n in enumerate(master['nodes']):
        if 'mesh' not in n:
            continue
        mi, _ = build_mesh(b, master, master_raw, n['mesh'], lambda _m: mats['outfit'])
        b.doc['nodes'][i]['mesh'] = mi
        b.doc['nodes'][i]['skin'] = master_skin

    # 3. base character parts (eyes, eyebrows, exposed skin) on the master skeleton
    base_joint_names = []
    base_skin = add_skin(b, base, base_raw, 0, master_index, 'skin_base', base_joint_names)
    base_mat_names = [m.get('name') for m in base['materials']]

    def base_mat(mi):
        if mi is None:
            return mats['skin']
        name = base_mat_names[mi]
        if name == 'MI_Eyes':
            return mats['eye']
        if name.startswith('MI_Hair'):
            return mats['hair2'] if '2' in name else mats['hair1']
        return mats['skin']

    tris_before = sum(src_acc['count'] for m_ in base['meshes'] for p_ in m_['primitives'] for src_acc in [base['accessors'][p_['indices']]]) // 3
    for n in base['nodes']:
        if 'mesh' not in n:
            continue
        mname = (n.get('name') or 'part').lower()
        node_name = 'skin_body' if 'superhero' in mname else ('brows' if 'brow' in mname else 'eyes')
        keep = EXPOSED_JOINTS if (trim_body and node_name == 'skin_body') else None
        mi, dropped = build_mesh(b, base, base_raw, n['mesh'], base_mat, joint_names=base_joint_names, keep_joints=keep)
        b.doc['nodes'].append({'name': node_name, 'mesh': mi, 'skin': base_skin})
        b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)

    # 4. hairstyles (skinned to master joints; hidden at runtime until picked)
    for node_name, src_file, matkey, genders in HAIR_VARIANTS:
        if gender[0] not in genders:
            continue
        hair = json.loads(zb.read(HAIR_PREFIX + src_file + '.gltf'))
        hair_raw = [zb.read(HAIR_PREFIX + buf['uri']) for buf in hair['buffers']]
        hnames = []
        hskin = add_skin(b, hair, hair_raw, 0, master_index, 'skin_' + node_name, hnames)
        mesh_node = next(x for x in hair['nodes'] if 'mesh' in x)
        mi, _ = build_mesh(b, hair, hair_raw, mesh_node['mesh'], lambda _m, k=matkey: mats[k])
        b.doc['nodes'].append({'name': node_name, 'mesh': mi, 'skin': hskin})
        b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)

    # 5. scene root: the outfit armature
    for r in master['scenes'][master.get('scene', 0)]['nodes']:
        b.doc['scenes'][0]['nodes'].insert(0, r)

    data = b.glb()
    return data


def extract_chars(trim=True):
    out = ASSETS / 'chars'
    out.mkdir(parents=True, exist_ok=True)
    zb = zipfile.ZipFile(CHARS_ZIP)
    zo = zipfile.ZipFile(OUTFITS_ZIP)
    for gender in ('male', 'female'):
        for outfit in ('peasant', 'ranger'):
            data = build_character(zb, zo, gender, outfit, trim_body=trim)
            p = out / f'{gender}_{outfit}.glb'
            p.write_bytes(data)
            print(f'chars {p.name}: {len(data) // 1024} KB')


# --------------------------------------------------------------------------- weapons
def extract_weapons():
    out = ASSETS / 'weapons'
    out.mkdir(parents=True, exist_ok=True)
    z = zipfile.ZipFile(WEAPONS_ZIP)
    tex = z.read(WEAPONS_PREFIX + 'weapons_bits_texture.png')
    names = sorted(n.split('/')[-1][:-5] for n in z.namelist()
                   if n.startswith(WEAPONS_PREFIX) and n.endswith('.gltf'))
    for name in names:
        src = json.loads(z.read(WEAPONS_PREFIX + name + '.gltf'))
        raw = [read_raw(src, z, WEAPONS_PREFIX, buf['uri']) for buf in src['buffers']]
        b = Builder()
        ti = b.texture(b.image('weapons_bits_texture', tex, 'image/png'))
        mat = b.material('weapons', ti, rough=0.6, double=False)
        mi, _ = build_mesh(b, src, raw, 0, lambda _m: mat)
        b.doc['nodes'].append({'name': name, 'mesh': mi})
        b.doc['scenes'][0]['nodes'].append(0)
        p = out / f'{name}.glb'
        data = b.glb()
        p.write_bytes(data)
        print(f'weapon {p.name}: {len(data) // 1024} KB')


# --------------------------------------------------------------------------- audio
# key: (archive, entry basename, max seconds, channels)
AUDIO = {
    # interface
    'ui_click': ('400', 'controller_button_press.wav', 0.5, 1),
    'ui_select': ('400', 'select_1.wav', 0.6, 1),
    'ui_confirm': ('400', 'click_double_on.wav', 0.6, 1),
    'ui_cancel': ('400', 'cancel.wav', 0.6, 1),
    'ui_toggle': ('400', 'toggle_on.wav', 0.5, 1),
    'ui_map': ('400', 'map_open.wav', 0.8, 1),
    'ui_page': ('400', 'page_turn.wav', 0.7, 1),
    'roll_tick': ('400', 'dice_roll_1.wav', 0.6, 1),
    'roll_done': ('400', 'brass_chime_quick.wav', 2.5, 1),
    # footsteps: soft, natural foley (the digital_* clips read as digging/clicking)
    # grass, stone, gravel, mud, jump and landings are layered in MIXES below.
    **{f'step_wood_{i}': ('400', f'digital_footstep_wood_{i}.wav', 0.5, 1) for i in range(1, 5)},
    **{f'step_snow_{i}': ('400', f'digital_footstep_snow_{i}.wav', 0.5, 1) for i in range(1, 5)},
    'step_water': ('96', 'splash_quick.wav', 0.7, 1),
    # weapons
    'swing_1': ('400', 'whoosh_1.wav', 0.6, 1),
    'swing_2': ('400', 'whoosh_2.wav', 0.6, 1),
    'sword_slice': ('400', 'sword_slice.wav', 0.7, 1),
    'sword_clash': ('400', 'sword_clash.wav', 0.8, 1),
    'unsheathe': ('400', 'sword_unsheath.wav', 0.9, 1),
    'equip': ('400', 'weapon_equip_short.wav', 0.6, 1),
    # magic
    'cast_fire': ('400', 'whoosh_1.wav', 0.6, 1),
    'cast_wind': ('400', 'air_burst.wav', 0.8, 1),
    'cast_water': ('400', 'water_splashing.wav', 1.0, 1),
    'cast_earth': ('400', 'stone_push_short.wav', 0.8, 1),
    'cast_plant': ('400', 'grow_big.wav', 0.9, 1),
    'cast_light': ('400', 'glass_ping_small.wav', 0.9, 1),
    'cast_arcane': ('400', 'ghost.wav', 1.0, 1),
    'impact_fire_1': ('400', 'explosion_quick.wav', 1.2, 1),
    'impact_fire_2': ('400', 'explosion_small.wav', 1.4, 1),
    'impact_wind': ('400', 'air_burst.wav', 0.8, 1),
    'impact_water': ('400', 'ice_in_water.wav', 1.0, 1),
    'impact_earth': ('400', 'harsh_thud.wav', 0.8, 1),
    'impact_plant': ('96', 'leaves_rustle.wav', 0.9, 1),
    'impact_light': ('400', 'glass_ping_big.wav', 1.0, 1),
    'impact_arcane': ('400', 'glass_ping_big.wav', 1.0, 1),
    'impact_big': ('400', 'explosion_medium.wav', 2.0, 1),
    'magic_fail': ('400', 'synth_error.wav', 0.9, 1),
    'magic_weave': ('400', 'power_up.wav', 1.6, 1),
    'ward': ('400', 'power_up_2.wav', 1.2, 1),
    # world + progression
    'hurt': ('400', 'hurt.wav', 0.6, 1),
    'pickup': ('400', 'coin_collect.wav', 0.8, 1),
    'gem': ('400', 'gem_collect.wav', 1.0, 1),
    'heart': ('400', 'heart_collect.wav', 0.9, 1),
    'chest': ('96', 'chest_open.wav', 1.4, 1),
    'discover': ('400', 'brass_chime_positive.wav', 3.0, 1),
    'calling': ('400', 'brass_level_complete.wav', 4.0, 1),
    'defeat': ('400', 'brass_defeated.wav', 3.0, 1),
    'achievement': ('400', 'harpsichord_level_complete.wav', 4.5, 1),
    # ambience loops and one-shots
    'amb_wind': ('400', 'ambient_wind.wav', 14.0, 1),
    'amb_water': ('400', 'water_babbling_loop.wav', 10.0, 1),
    'amb_bird': ('96', 'bird_tweet.wav', 2.5, 1),
    'amb_crow': ('96', 'crow_1.wav', 2.5, 1),
}


# Layered clips built with ffmpeg from the source one-shots.
# key: (duration seconds, [(pack, entry basename, trim start, trim end, volume, extra filter)])
# jump.wav in the 400 pack is a pure-tone synth blip (reads as a water drop), and
# digital_footstep_* is all clicks; these mixes use the foley/land/cloth sources
# so a jump is a cloth swish with a push-off thump and footsteps have a soft heel
# plus the surface's own texture.
MIXES = {
    'jump': (0.34, [
        ('400', 'whoosh_1.wav', 0.02, 0.27, 0.80, 'highpass=f=160'),
        ('400', 'clothing_thud.wav', 0.10, 0.34, 0.70, 'lowpass=f=400'),
        ('400', 'clothing_1.wav', 0.00, 0.22, 0.28, 'highpass=f=300'),
    ]),
    'land_grass': (0.46, [
        ('96', 'land_in_grass.wav', 0.0, 0.46, 1.0, 'lowpass=f=6000'),
        ('400', 'clothing_thud.wav', 0.12, 0.40, 0.85, 'lowpass=f=340'),
        ('400', 'foley_footstep_carpet_1.wav', 0.0, 0.32, 0.55, 'lowpass=f=420'),
    ]),
    'land_dirt': (0.48, [
        ('96', 'land_in_dirt.wav', 0.0, 0.48, 1.0, 'lowpass=f=6000'),
        ('400', 'clothing_thud.wav', 0.12, 0.42, 0.9, 'lowpass=f=320'),
        ('400', 'squelching_1.wav', 0.02, 0.34, 0.45, 'lowpass=f=3000'),
    ]),
}
for _i in range(1, 5):
    MIXES[f'step_grass_{_i}'] = (0.36, [
        ('400', f'foley_footstep_carpet_{_i}.wav', 0.0, 0.38, 0.85, 'highpass=f=70'),
        ('96', 'land_in_grass.wav', 0.05, 0.33, 0.45, 'lowpass=f=5200'),
    ])
    MIXES[f'step_stone_{_i}'] = (0.28, [
        ('400', f'foley_footstep_concrete_{_i}.wav', 0.0, 0.28, 0.95, 'highpass=f=90'),
        ('400', 'subtle_knock.wav', 0.0, 0.16, 0.16, 'lowpass=f=240,afade=t=out:st=0.03:d=0.12'),
    ])
    MIXES[f'step_gravel_{_i}'] = (0.35, [
        ('400', f'foley_footstep_gravel_{_i}.wav', 0.0, 0.38, 1.7, 'highpass=f=140,lowpass=f=6800'),
        ('400', f'foley_footstep_carpet_{_i}.wav', 0.0, 0.32, 0.5, 'lowpass=f=480'),
    ])
    MIXES[f'step_mud_{_i}'] = (0.34, [
        ('96', 'land_in_dirt.wav', 0.0, 0.32, 0.85, 'lowpass=f=5600'),
        ('400', f'squelching_{_i}.wav', 0.04, 0.32, 0.55, 'lowpass=f=3200'),
        ('400', f'foley_footstep_carpet_{_i}.wav', 0.0, 0.3, 0.5, 'lowpass=f=500'),
    ])


# final gain per mix so layered clips sit near the loudness of the footstep set
MIX_GAIN = {
    'jump': 0.45, 'land_grass': 0.45, 'land_dirt': 0.45,
    **{f'step_mud_{i}': 0.8 for i in range(1, 5)},
}


def audio_sources():
    z4 = zipfile.ZipFile(SOUNDS_ZIP)
    z9 = zipfile.ZipFile(EXTRA_ZIP)
    m4 = {n.split('/')[-1]: n for n in z4.namelist() if n.lower().endswith('.wav')}
    m9 = {n.split('/')[-1]: n for n in z9.namelist() if n.lower().endswith('.wav')}
    return z4, z9, m4, m9


def extract_audio(only=None):
    out = ASSETS / 'audio'
    out.mkdir(parents=True, exist_ok=True)
    z4, z9, m4, m9 = audio_sources()
    for key, (pack, fname, max_s, ch) in AUDIO.items():
        if only and key not in only:
            continue
        dest = out / (key + '.mp3')
        src = (m4 if pack == '400' else m9).get(fname)
        if not src:
            print('  missing sound source', fname)
            continue
        wav = TMP / (key + '.wav')
        wav.write_bytes((z4 if pack == '400' else z9).read(src))
        bitrate = '112k' if key.startswith('amb_') else '80k'
        cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', str(wav), '-t', str(max_s),
               '-ac', str(ch), '-codec:a', 'libmp3lame', '-b:a', bitrate, str(dest)]
        subprocess.run(cmd, check=True)
        wav.unlink()
    for key, (max_s, layers) in MIXES.items():
        if only and key not in only:
            continue
        inputs, filt, tmpfiles = [], [], []
        for i, (pack, fname, t0, t1, vol, extra) in enumerate(layers):
            src = (m4 if pack == '400' else m9).get(fname)
            if not src:
                print('  missing mix source', fname)
                continue
            wav = TMP / (f'mix_{key}_{i}.wav')
            wav.write_bytes((z4 if pack == '400' else z9).read(src))
            tmpfiles.append(wav)
            inputs += ['-i', str(wav)]
            idx = len(inputs) // 2 - 1
            chain = f'[{idx}:a]atrim={t0}:{t1},asetpts=PTS-STARTPTS,volume={vol}'
            if extra:
                chain += ',' + extra
            chain += f'[a{i}]'
            filt.append(chain)
        if not filt:
            continue
        fade = max(0.0, max_s - 0.09)
        mix_in = ''.join(f'[a{i}]' for i in range(len(filt)))
        gain = MIX_GAIN.get(key, 1.0)
        graph = (';'.join(filt) +
                 f';{mix_in}amix=inputs={len(filt)}:normalize=0,volume={gain},alimiter=limit=0.92,' +
                 f'afade=t=out:st={fade:.3f}:d=0.09,atrim=0:{max_s}[out]')
        dest = out / (key + '.mp3')
        cmd = (['ffmpeg', '-y', '-loglevel', 'error'] + inputs +
               ['-filter_complex', graph, '-map', '[out]', '-ac', '1', '-ar', '44100',
                '-codec:a', 'libmp3lame', '-b:a', '80k', str(dest)])
        subprocess.run(cmd, check=True)
        for wav in tmpfiles:
            wav.unlink()
    total = sum(p.stat().st_size for p in out.glob('*.mp3'))
    print(f'audio: {len(list(out.glob("*.mp3")))} clips, {total // 1024} KB')


if __name__ == '__main__':
    what = sys.argv[1] if len(sys.argv) > 1 else 'all'
    if what in ('chars', 'all'):
        extract_chars(trim=True)
    if what in ('weapons', 'all'):
        extract_weapons()
    if what in ('audio', 'all'):
        extract_audio()
