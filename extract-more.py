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
import math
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


def build_mesh(b, src, raw, mesh_index, mat_for, joint_names=None, keep_joints=None, first_skin=None, edit=None):
    """Copy one glTF mesh into the builder, keeping only the attributes we render.
    Returns (mesh_index, dropped_triangles). If keep_joints is given, only triangles
    whose three vertices are dominated by those joints are kept (used to trim the
    base body down to head/neck/hands). `edit` may carry `drop(a, b, c)` (drop a
    triangle given its three bind-pose positions) and `xform(p)` (reshape the
    bind-pose vertices, e.g. to fit a shared hairstyle or hood to a body)."""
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

        if edit and edit.get('drop'):
            drop = edit['drop']
            pos0 = data['POSITION'][0]
            tris = [(idx[i], idx[i + 1], idx[i + 2]) for i in range(0, len(idx) - 2, 3)]
            keep_tris = [t for t in tris if not drop(pos0[t[0]], pos0[t[1]], pos0[t[2]])]
            dropped += len(tris) - len(keep_tris)
            if not keep_tris:
                continue
            used = sorted({v for t in keep_tris for v in t})
            remap = {old: new for new, old in enumerate(used)}
            idx = [remap[v] for t in keep_tris for v in t]
            for name in list(data.keys()):
                vals, ct, norm, mm = data[name]
                data[name] = ([vals[o] for o in used], ct, norm, mm)
            pos = data['POSITION'][0]
            if len(used) <= 65535:
                ict = 5123

        if keep_joints is not None and 'JOINTS_0' in attrs and joint_names:
            jv, jnorm = data['JOINTS_0'][0], data['JOINTS_0'][2]
            wv, wnorm = data['WEIGHTS_0'][0], data['WEIGHTS_0'][2]
            dom = []
            for i in range(len(pos)):
                js, ws = jv[i], wv[i]
                best = max(range(4), key=lambda k: ws[k] if not jnorm else ws[k])
                dom.append(joint_names[js[best]] if 0 <= js[best] < len(joint_names) else '')
            rescue = edit.get('rescue') if edit else None
            keep_tris = []
            tris = [(idx[i], idx[i + 1], idx[i + 2]) for i in range(0, len(idx) - 2, 3)]
            for a_, b_, c_ in tris:
                if ((dom[a_] in keep_joints and dom[b_] in keep_joints and dom[c_] in keep_joints)
                        or (rescue and rescue(pos[a_], pos[b_], pos[c_]))):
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
            pos = data['POSITION'][0]

        if edit and edit.get('xform'):
            xf = edit['xform']
            vals, ct, norm, mm = data['POSITION']
            data['POSITION'] = ([xf(v) for v in vals], ct, norm, mm)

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

# Wardrobe eye and skin tones; keep in step with EYE_TONES / SKIN_TONES in
# src/progression.js.
EYE_TONES = ['#5b3a22', '#7c5c2d', '#4d6c3e', '#40658c', '#6c7783', '#8a5da0']
SKIN_TONES = ['#f2cfae', '#e5b892', '#cf9e76', '#ad7a54', '#82573c', '#5c3d2c']
# Mean colour of the body skin texture (female / male), measured from the packs.
SKIN_AVG = {'female': (170, 121, 86), 'male': (166, 120, 87)}
FFMPEG = shutil.which('ffmpeg') or '/opt/homebrew/bin/ffmpeg'


def _decode_raw(img_bytes, w, h, pix_fmt='rgba'):
    """Decode an image to raw pixels with ffmpeg (no PIL on this machine)."""
    src = TMP / f'decode-{w}-{h}.src'
    src.write_bytes(img_bytes)
    r = subprocess.run([FFMPEG, '-v', 'error', '-i', str(src), '-f', 'rawvideo', '-pix_fmt', pix_fmt, '-'],
                       capture_output=True, check=True)
    return r.stdout


def _encode_jpeg(raw, w, h, name, size, pix_fmt, quality):
    """Raw pixels -> PNG (ffmpeg) -> downscaled JPEG (sips), cached in TMP."""
    rawf = TMP / f'{name}.raw'
    rawf.write_bytes(raw)
    out_png = TMP / f'{name}.png'
    subprocess.run([FFMPEG, '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', pix_fmt,
                    '-s', f'{w}x{h}', '-i', str(rawf), str(out_png)], check=True)
    rawf.unlink(missing_ok=True)
    return shrink(out_png.read_bytes(), name, size, 'jpeg', quality)


def skin_variants(skin_bytes, gender):
    """Six body-skin textures recoloured from the pack's light skin: every pixel
    keeps its shading as a per-channel ratio against the texture mean and is
    remapped onto each SKIN_TONE (highlights clipped to white)."""
    W = H = 512
    ns = len(SKIN_TONES)
    cache = [TMP / f'skin-v2-{gender}-{i}-512.jpg' for i in range(ns)]
    if all(p.exists() for p in cache):
        return [(p.read_bytes(), 'image/jpeg') for p in cache]
    src = _decode_raw(skin_bytes, W, H, 'rgb24')
    if len(src) != W * H * 3:
        raise RuntimeError(f'unexpected skin texture size {len(src)}')
    avg = SKIN_AVG[gender]
    out_list = []
    for si, hexcol in enumerate(SKIN_TONES):
        if cache[si].exists():
            out_list.append((cache[si].read_bytes(), 'image/jpeg'))
            continue
        tone = [int(hexcol[1:3], 16), int(hexcol[3:5], 16), int(hexcol[5:7], 16)]
        out = bytearray(len(src))
        for i in range(W * H):
            j = i * 3
            for c in range(3):
                r = src[j + c] / avg[c]
                # highlights roll off towards white instead of clipping, so the
                # lightest tones keep their brow and cheek shading
                v = tone[c] * r if r <= 1.0 else tone[c] + (255 - tone[c]) * (1.0 - math.exp(-(r - 1.0) * 1.8))
                out[j + c] = max(0, min(255, int(round(v))))
        out_list.append(_encode_jpeg(bytes(out), W, H, f'skin-v2-{gender}-{si}', 512, 'rgb24', 82))
    return out_list


def eye_variants(png_bytes, gender):
    """Six eye colours x six skin tones: the iris is recoloured to each EYE_TONE,
    the sclera brightened, and the lid surround remapped to each SKIN_TONE so
    the lashes and lids match whichever body tone is worn."""
    W = H = 256
    ne, ns = len(EYE_TONES), len(SKIN_TONES)
    cache = [[TMP / f'eye-v4-{gender}-{e}-{s}-128.jpg' for s in range(ns)] for e in range(ne)]
    if all(p.exists() for row in cache for p in row):
        return [[(p.read_bytes(), 'image/jpeg') for p in row] for row in cache]
    src = _decode_raw(png_bytes, W, H, 'rgba')
    if len(src) != W * H * 4:
        raise RuntimeError('unexpected eye texture size')

    def rgb(i):
        return src[i * 4], src[i * 4 + 1], src[i * 4 + 2]

    cx, cy = 128.0, 124.5
    cls = [None] * (W * H)
    skin_lums, iris_lums = [], []
    for y in range(H):
        for x in range(W):
            i = y * W + x
            rr, gg, bb = rgb(i)
            lum = 0.299 * rr + 0.587 * gg + 0.114 * bb
            sat = max(rr, gg, bb) - min(rr, gg, bb)
            d = math.hypot(x - cx, y - cy)
            if d <= 28.0:
                if lum > 190 and sat < 35:
                    cls[i] = 'hi'
                elif d <= 11.0 and lum < 46:
                    cls[i] = 'pupil'
                else:
                    cls[i] = 'iris'
                    if lum > 42:
                        iris_lums.append(lum)
            elif lum > 235 and sat < 20:
                cls[i] = 'hi'
            elif rr - gg > 36 and gg - bb < 30:
                cls[i] = 'skin'
                skin_lums.append(lum)
            else:
                cls[i] = 'sclera'
    mean_skin = sum(skin_lums) / max(1, len(skin_lums))
    mean_iris = sum(iris_lums) / max(1, len(iris_lums))
    # per-pixel shading ratios, precomputed once
    skin_k = [0.0] * (W * H)
    iris_k = [0.0] * (W * H)
    for i in range(W * H):
        if cls[i] == 'skin':
            rr, gg, bb = rgb(i)
            skin_k[i] = (0.299 * rr + 0.587 * gg + 0.114 * bb) / mean_skin
        elif cls[i] in ('iris', 'pupil'):
            rr, gg, bb = rgb(i)
            k = (0.299 * rr + 0.587 * gg + 0.114 * bb) / mean_iris
            iris_k[i] = k * (0.8 if cls[i] == 'pupil' else 1.0)
    tones = [[int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)] for h in SKIN_TONES]
    out_list = []
    for te, hexcol in enumerate(EYE_TONES):
        tr, tg, tb = int(hexcol[1:3], 16), int(hexcol[3:5], 16), int(hexcol[5:7], 16)
        row = []
        for si, (sr, sg, sb) in enumerate(tones):
            cpath = cache[te][si]
            if cpath.exists():
                row.append((cpath.read_bytes(), 'image/jpeg'))
                continue
            out = bytearray(src)
            for i in range(W * H):
                c = cls[i]
                if c == 'skin':
                    k = skin_k[i]
                    o = (sr * k, sg * k, sb * k)
                elif c == 'sclera':
                    rr, gg, bb = rgb(i)
                    lum = 0.299 * rr + 0.587 * gg + 0.114 * bb
                    k = max(0.0, min(1.0, (lum - 100) / 80.0))
                    v = 200 + 48 * k
                    o = (v, v, v * 0.98)
                elif c == 'iris' or c == 'pupil':
                    k = iris_k[i]
                    o = (tr * k, tg * k, tb * k)
                else:
                    o = (248, 248, 248)
                for j in range(3):
                    out[i * 4 + j] = max(0, min(255, int(round(o[j]))))
            data, mime = _encode_jpeg(bytes(out), W, H, f'eye-v4-{gender}-{te}-{si}', 128, 'rgba', 80)
            row.append((data, mime))
        out_list.append(row)
    return out_list


def node_world_x(nodes, target):
    """World X of a named joint in a rest-pose glTF (rotations included)."""
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i
    idx = next((i for i, n in enumerate(nodes) if n.get('name') == target), None)
    if idx is None:
        return 0.0

    def qmul(a, b):
        ax, ay, az, aw = a
        bx, by, bz, bw = b
        return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]

    def qrot(q, v):
        x, y, z, w = q
        ix, iy, iz = v
        tx = 2 * (y * iz - z * iy)
        ty = 2 * (z * ix - x * iz)
        tz = 2 * (x * iy - y * ix)
        return [ix + w * tx + (y * tz - z * ty), iy + w * ty + (z * tx - x * tz), iz + w * tz + (x * ty - y * tx)]

    def world(i):
        n = nodes[i]
        p = list(n.get('translation', [0, 0, 0]))
        rot = list(n.get('rotation', [0, 0, 0, 1]))
        sc = list(n.get('scale', [1, 1, 1]))
        if i in parent:
            pp, pr, ps = world(parent[i])
            lv = [p[0] * ps[0], p[1] * ps[1], p[2] * ps[2]]
            rv = qrot(pr, lv)
            p = [pp[k] + rv[k] for k in range(3)]
            rot = qmul(pr, rot)
        return p, rot, sc

    return world(idx)[0][0]


def hair_fit(node_name, gender, head_top):
    """Shared hairstyles are modelled on the female skull (top y 1.767); the male
    skull is 4.3 cm taller and wider, so without a per-gender fit the crown
    pokes through long hair and buns, while the parted quiff floats above the
    female head. Remap each shared style onto the wearer's skull."""
    ft = head_top
    if node_name == 'hair_Long':
        t = ft + 0.016
        b = 1.468 if gender == 'female' else 1.505
        return lambda p: (p[0] * 1.05, b + (p[1] - 1.501) * (t - b) / (1.777 - 1.501), p[2] * 1.03 - 0.004)
    if node_name == 'hair_Buns':
        t = ft + 0.014
        b = 1.530 if gender == 'female' else 1.545
        return lambda p: (p[0] * 1.04, b + (p[1] - 1.530) * (t - b) / (1.779 - 1.530), p[2] * 1.03 - 0.003)
    if node_name == 'hair_SimpleParted':
        t = ft + 0.028
        b = 1.630 if gender == 'female' else 1.640
        return lambda p: (p[0] * 1.10, b + (p[1] - 1.661) * (t - b) / (1.840 - 1.661), p[2] * 1.06 - 0.002)
    if node_name == 'hair_ShortF':
        return lambda p: (p[0] * 1.03, p[1] + 0.002, p[2] * 1.02)
    return None


def torso_front_z(master, master_raw, gcap, outfit):
    """Front-most Z of the torso cloth at any (x, y), or None where the neckline
    is open. Used to tuck rescued neckline skin just behind overlapping cloth."""
    tris = []
    target = f'{gcap}_{outfit.capitalize()}_Body'
    for n in master['nodes']:
        if n.get('name') != target or 'mesh' not in n:
            continue
        for p_ in master['meshes'][n['mesh']]['primitives']:
            vals, _, _ = read_accessor(master, master_raw, p_['attributes']['POSITION'])
            idxs, _, _ = read_accessor(master, master_raw, p_['indices'])
            I = [v[0] for v in idxs]
            tris += [(vals[I[i]], vals[I[i + 1]], vals[I[i + 2]]) for i in range(0, len(I) - 2, 3)]

    def front_z(x, y):
        best = None
        for a, b_, c in tris:
            if x < min(a[0], b_[0], c[0]) - 1e-6 or x > max(a[0], b_[0], c[0]) + 1e-6:
                continue
            if y < min(a[1], b_[1], c[1]) - 1e-6 or y > max(a[1], b_[1], c[1]) + 1e-6:
                continue
            d = (b_[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b_[1] - a[1])
            if abs(d) < 1e-12:
                continue
            u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d
            v = ((b_[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b_[1] - a[1])) / d
            if u < -1e-6 or v < -1e-6 or u + v > 1 + 1e-6:
                continue
            z = a[2] + u * (b_[2] - a[2]) + v * (c[2] - a[2])
            if best is None or z > best:
                best = z
        return best

    return front_z


def build_character(zb, zo, gender, outfit, trim_body=True):
    gcap = 'Male' if gender == 'male' else 'Female'
    base_file = f'Superhero_{gcap}_FullBody'
    outfit_file = f'{gcap}_{outfit.capitalize()}'
    master = json.loads(zo.read(OUTFITS_PREFIX + outfit_file + '.gltf'))
    master_raw = [zo.read(OUTFITS_PREFIX + buf['uri']) for buf in master['buffers']]
    base = json.loads(zb.read(BASE_PREFIX + base_file + '.gltf'))
    base_raw = [zb.read(BASE_PREFIX + buf['uri']) for buf in base['buffers']]

    # Skull top (for fitting shared hairstyles) and wrist position (for cutting
    # the gloves baked into outfit arm meshes so the skin hands show instead).
    head_top = 0.0
    for n in base['nodes']:
        if 'mesh' in n and 'superhero' in (n.get('name') or '').lower():
            for p_ in base['meshes'][n['mesh']]['primitives']:
                vals, _, _ = read_accessor(base, base_raw, p_['attributes']['POSITION'])
                head_top = max(head_top, max(v[1] for v in vals))
    wrist = abs(node_world_x(master['nodes'], 'hand_r'))
    arms_max = 0.0
    for n in master['nodes']:
        nm = n.get('name') or ''
        if 'mesh' in n and nm.endswith('_Arms'):
            for p_ in master['meshes'][n['mesh']]['primitives']:
                vals, _, _ = read_accessor(master, master_raw, p_['attributes']['POSITION'])
                arms_max = max(arms_max, max(abs(v[0]) for v in vals))
    sleeve_end = min(arms_max, wrist + 0.012)
    skin_keep_from = sleeve_end - 0.02

    # The base body chest bulges further forward than the cloth, so it is only
    # rescued as a small patch behind the open V-neck / scoop neckline, and
    # tucked a few millimetres behind any cloth that overlaps it.
    cloth_front = torso_front_z(master, master_raw, gcap, outfit)
    neck_top = 1.495 if gender == 'female' else 1.547
    chest_min_y = 1.435 if gender == 'female' else 1.452

    def in_chest(p):
        return abs(p[0]) <= 0.06 and chest_min_y <= p[1] <= 1.56 and p[2] >= -0.025

    def rescue_chest(a, b_, c):
        return in_chest(a) and in_chest(b_) and in_chest(c)

    def tuck_chest(p):
        x, y, z = p
        if z < -0.025 or abs(x) > 0.075 or not (chest_min_y <= y <= neck_top):
            return p
        zc = cloth_front(x, y)
        if zc is None:
            cands = [cloth_front(x + dx, y + dy) for dx in (-0.006, 0, 0.006) for dy in (-0.006, 0, 0.006)
                     if dx or dy]
            cands = [c for c in cands if c is not None]
            if not cands:
                return p
            zc = max(cands)
        lim = zc - 0.003
        return (x, y, lim) if z > lim else p

    arm_cut = min(arms_max, wrist + 0.012)

    # Fit the first few cm of forearm skin inside the sleeve opening: the base
    # body forearm is offset from and fatter than the outfit sleeve, so its
    # top edge would poke over the cuff. Measure the sleeve's cross-section at
    # the cut and squeeze the skin into it, blending back to full size further
    # along the forearm.
    arm_pts, skin_pts = [], []
    for n in master['nodes']:
        nm = n.get('name') or ''
        if 'mesh' in n and nm.endswith('_Arms'):
            for p_ in master['meshes'][n['mesh']]['primitives']:
                vals, _, _ = read_accessor(master, master_raw, p_['attributes']['POSITION'])
                arm_pts += [v for v in vals if arm_cut - 0.07 <= abs(v[0]) <= arm_cut]
    for n in base['nodes']:
        if 'mesh' in n and 'superhero' in (n.get('name') or '').lower():
            for p_ in base['meshes'][n['mesh']]['primitives']:
                vals, _, _ = read_accessor(base, base_raw, p_['attributes']['POSITION'])
                skin_pts += [v for v in vals if arm_cut <= abs(v[0]) <= arm_cut + 0.035]

    def extent(pts):
        ys = [v[1] for v in pts]
        zs = [v[2] for v in pts]
        return (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2, max(ys) - min(ys), max(zs) - min(zs)

    arm_cy, arm_cz, arm_hy, arm_hz = extent(arm_pts)
    sk_cy, sk_cz, sk_hy, sk_hz = extent(skin_pts)
    fit_y = max(0.66, min(0.94, 0.84 * arm_hy / max(1e-4, sk_hy)))
    fit_z = max(0.66, min(0.94, 0.84 * arm_hz / max(1e-4, sk_hz)))
    arm_min_x = arm_cut - 0.008

    def shape_skin(p):
        p = tuck_chest(p)
        x, y, z = p
        ax = abs(x)
        if 0.15 < ax < arm_cut + 0.09:
            # snap the skin boundary onto a clean plane just inside the cuff
            if ax < arm_min_x:
                ax = arm_min_x
                x = math.copysign(ax, x)
            t = max(0.0, min(1.0, (ax - arm_cut) / 0.09))
            ky = fit_y + (1.0 - fit_y) * t
            kz = fit_z + (1.0 - fit_z) * t
            if ky < 0.999 or kz < 0.999:
                y = arm_cy + (y - arm_cy) * ky
                z = arm_cz + (z - arm_cz) * kz
            return (x, y, z)
        return p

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
    tex_hair1 = b.texture(b.image('hair1', hair1_bytes, hair1_mime))
    tex_hair2 = b.texture(b.image('hair2', hair2_bytes, hair2_mime))
    skin_mats = []
    for si, (sbytes, smime) in enumerate(skin_variants(skin_bytes, gender)):
        ts = b.texture(b.image(f'skin_{si}', sbytes, smime))
        skin_mats.append(b.material(f'MI_Skin_{si}', ts, rough=0.72))
    eye_mats = []
    for ei, erow in enumerate(eye_variants(eye_bytes, gender)):
        mrow = []
        for si, (ebytes, emime) in enumerate(erow):
            te = b.texture(b.image(f'eye_{ei}_{si}', ebytes, emime))
            mrow.append(b.material(f'MI_Eyes_{ei}_{si}', te, rough=0.35))
        eye_mats.append(mrow)

    mats = {
        'outfit': b.material('MI_Outfit', tex_outfit, rough=0.86),
        'skin': skin_mats,
        'hair1': b.material('MI_Hair_1', tex_hair1, rough=0.7, double=True),
        'hair2': b.material('MI_Hair_2', tex_hair2, rough=0.7, double=True),
        'eye': eye_mats,
    }

    # 2. outfit mesh nodes (reuse the master node slots). Outfit arms include
    # built-in gloves past the wrist; cut those so the tinted skin hands show.
    for i, n in enumerate(master['nodes']):
        if 'mesh' not in n:
            continue
        nm = n.get('name') or ''
        edit = None
        if nm.endswith('_Arms'):
            edit = {'drop': lambda a, b_, c_, cut=arm_cut: abs((a[0] + b_[0] + c_[0]) / 3.0) > cut}
        elif nm.endswith('_Head_Hood'):
            # the pack hood sits too low and narrow: the crown and the outer eye
            # corner poke through. Open it up around the head so it covers both
            # while the face opening stays clear.
            if gender == 'female':
                sx, sy, sz, py, pz = 1.12, 1.18, 1.25, 1.56, -0.03
            else:
                sx, sy, sz, py, pz = 1.08, 1.10, 1.12, 1.58, -0.03
            edit = {'xform': lambda p, sx=sx, sy=sy, sz=sz, py=py, pz=pz: (
                p[0] * sx, py + (p[1] - py) * sy, pz + (p[2] - pz) * sz)}
        mi, _ = build_mesh(b, master, master_raw, n['mesh'], lambda _m: mats['outfit'], edit=edit)
        b.doc['nodes'][i]['mesh'] = mi
        b.doc['nodes'][i]['skin'] = master_skin

    # 3. base character parts (eyes, eyebrows, exposed skin) on the master skeleton
    base_joint_names = []
    base_skin = add_skin(b, base, base_raw, 0, master_index, 'skin_base', base_joint_names)
    base_mat_names = [m.get('name') for m in base['materials']]

    def base_mat(mi):
        if mi is None:
            return mats['skin'][0]
        name = base_mat_names[mi]
        if name == 'MI_Eyes':
            return mats['eye'][0][0]
        if name.startswith('MI_Hair'):
            return mats['hair2'] if '2' in name else mats['hair1']
        return mats['skin'][0]

    for n in base['nodes']:
        if 'mesh' not in n:
            continue
        mname = (n.get('name') or 'part').lower()
        node_name = 'skin_body' if 'superhero' in mname else ('brows' if 'brow' in mname else 'eyes')
        if node_name == 'eyes':
            # one eye mesh per wardrobe eye colour; the game enables the chosen one
            for ei in range(len(EYE_TONES)):
                mi, _ = build_mesh(b, base, base_raw, n['mesh'], lambda _m, k=ei: mats['eye'][k][0])
                b.doc['nodes'].append({'name': f'eyes_{ei}', 'mesh': mi, 'skin': base_skin})
                b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)
            continue
        keep = EXPOSED_JOINTS if (trim_body and node_name == 'skin_body') else None
        edit = None
        if trim_body and node_name == 'skin_body':
            # drop forearm skin that sits under the outfit sleeves (it would
            # poke through); keep the hands beyond the cuff. Rescue the small
            # neckline patch and tuck it behind overlapping cloth.
            edit = {
                'drop': lambda a, b_, c_, ks=skin_keep_from: (
                    0.09 < abs((a[0] + b_[0] + c_[0]) / 3.0) < ks),
                'rescue': rescue_chest,
                'xform': shape_skin,
            }
        mi, dropped = build_mesh(b, base, base_raw, n['mesh'], base_mat, joint_names=base_joint_names,
                                 keep_joints=keep, edit=edit)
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
        xf = hair_fit(node_name, gender, head_top)
        edit = {'xform': xf} if xf else None
        mi, _ = build_mesh(b, hair, hair_raw, mesh_node['mesh'], lambda _m, k=matkey: mats[k], edit=edit)
        b.doc['nodes'].append({'name': node_name, 'mesh': mi, 'skin': hskin})
        b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)

    # 5. scene root: the outfit armature
    for r in master['scenes'][master.get('scene', 0)]['nodes']:
        b.doc['scenes'][0]['nodes'].insert(0, r)

    data = b.glb()
    return data


def build_modular_character(zb, zo, gender, trim_body=True):
    """Build one modular character GLB per gender containing the shared 65-joint
    skeleton, every individual Peasant and Ranger clothing mesh as its own
    toggleable node, exposed skin (head/neck/hands) + bare feet (`skin_feet`),
    and all hairstyles."""
    gcap = 'Male' if gender == 'male' else 'Female'
    base_file = f'Superhero_{gcap}_FullBody'
    master = json.loads(zo.read(OUTFITS_PREFIX + f'{gcap}_Ranger.gltf'))
    master_raw = [zo.read(OUTFITS_PREFIX + buf['uri']) for buf in master['buffers']]
    peasant = json.loads(zo.read(OUTFITS_PREFIX + f'{gcap}_Peasant.gltf'))
    peasant_raw = [zo.read(OUTFITS_PREFIX + buf['uri']) for buf in peasant['buffers']]
    base = json.loads(zb.read(BASE_PREFIX + base_file + '.gltf'))
    base_raw = [zb.read(BASE_PREFIX + buf['uri']) for buf in base['buffers']]

    head_top = 0.0
    for n in base['nodes']:
        if 'mesh' in n and 'superhero' in (n.get('name') or '').lower():
            for p_ in base['meshes'][n['mesh']]['primitives']:
                vals, _, _ = read_accessor(base, base_raw, p_['attributes']['POSITION'])
                head_top = max(head_top, max(v[1] for v in vals))
    wrist = abs(node_world_x(master['nodes'], 'hand_r'))

    def measure_arm_cut(doc, raw):
        arms_max = 0.0
        for n in doc['nodes']:
            nm = n.get('name') or ''
            if 'mesh' in n and nm.endswith('_Arms'):
                for p_ in doc['meshes'][n['mesh']]['primitives']:
                    vals, _, _ = read_accessor(doc, raw, p_['attributes']['POSITION'])
                    arms_max = max(arms_max, max(abs(v[0]) for v in vals))
        return min(arms_max, wrist + 0.012)

    ranger_cut = measure_arm_cut(master, master_raw)
    peasant_cut = measure_arm_cut(peasant, peasant_raw)
    arm_cut = min(ranger_cut, peasant_cut)
    skin_keep_from = arm_cut - 0.02

    # Tuck rescued neckline skin behind whichever torso cloth sits tighter.
    ranger_front = torso_front_z(master, master_raw, gcap, 'ranger')
    peasant_front = torso_front_z(peasant, peasant_raw, gcap, 'peasant')
    neck_top = 1.495 if gender == 'female' else 1.547
    chest_min_y = 1.435 if gender == 'female' else 1.452

    def cloth_front(x, y):
        zr = ranger_front(x, y)
        zp = peasant_front(x, y)
        if zr is None:
            return zp
        if zp is None:
            return zr
        return min(zr, zp)

    def in_chest(p):
        return abs(p[0]) <= 0.06 and chest_min_y <= p[1] <= 1.56 and p[2] >= -0.025

    def rescue_chest(a, b_, c):
        return in_chest(a) and in_chest(b_) and in_chest(c)

    def tuck_chest(p):
        x, y, z = p
        if z < -0.025 or abs(x) > 0.075 or not (chest_min_y <= y <= neck_top):
            return p
        zc = cloth_front(x, y)
        if zc is None:
            cands = [cloth_front(x + dx, y + dy) for dx in (-0.006, 0, 0.006) for dy in (-0.006, 0, 0.006)
                     if dx or dy]
            cands = [c for c in cands if c is not None]
            if not cands:
                return p
            zc = max(cands)
        lim = zc - 0.003
        return (x, y, lim) if z > lim else p

    arm_pts, skin_pts = [], []
    for doc, raw, cut in ((master, master_raw, ranger_cut), (peasant, peasant_raw, peasant_cut)):
        for n in doc['nodes']:
            nm = n.get('name') or ''
            if 'mesh' in n and nm.endswith('_Arms'):
                for p_ in doc['meshes'][n['mesh']]['primitives']:
                    vals, _, _ = read_accessor(doc, raw, p_['attributes']['POSITION'])
                    arm_pts += [v for v in vals if cut - 0.07 <= abs(v[0]) <= cut]
    for n in base['nodes']:
        if 'mesh' in n and 'superhero' in (n.get('name') or '').lower():
            for p_ in base['meshes'][n['mesh']]['primitives']:
                vals, _, _ = read_accessor(base, base_raw, p_['attributes']['POSITION'])
                skin_pts += [v for v in vals if arm_cut <= abs(v[0]) <= arm_cut + 0.035]

    def extent(pts):
        ys = [v[1] for v in pts]
        zs = [v[2] for v in pts]
        return (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2, max(ys) - min(ys), max(zs) - min(zs)

    arm_cy, arm_cz, arm_hy, arm_hz = extent(arm_pts)
    sk_cy, sk_cz, sk_hy, sk_hz = extent(skin_pts)
    fit_y = max(0.66, min(0.94, 0.84 * arm_hy / max(1e-4, sk_hy)))
    fit_z = max(0.66, min(0.94, 0.84 * arm_hz / max(1e-4, sk_hz)))
    arm_min_x = arm_cut - 0.008

    def shape_skin(p):
        p = tuck_chest(p)
        x, y, z = p
        ax = abs(x)
        if 0.15 < ax < arm_cut + 0.09:
            if ax < arm_min_x:
                ax = arm_min_x
                x = math.copysign(ax, x)
            t = max(0.0, min(1.0, (ax - arm_cut) / 0.09))
            ky = fit_y + (1.0 - fit_y) * t
            kz = fit_z + (1.0 - fit_z) * t
            if ky < 0.999 or kz < 0.999:
                y = arm_cy + (y - arm_cy) * ky
                z = arm_cz + (z - arm_cz) * kz
            return (x, y, z)
        return p

    b = Builder()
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
    master_skin = add_skin(b, master, master_raw, 0, master_index, 'skin_ranger')
    peasant_skin = add_skin(b, peasant, peasant_raw, 0, master_index, 'skin_peasant')

    # Textures for both Ranger and Peasant modular sets + skin/hair/eyes
    ranger_png = zo.read(OUTFITS_PREFIX + 'T_Ranger_BaseColor.png')
    ranger_bytes, ranger_mime = shrink(ranger_png, 'outfit_ranger', 1024, 'jpeg', 80)
    peasant_png = zo.read(OUTFITS_PREFIX + 'T_Peasant_BaseColor.png')
    peasant_bytes, peasant_mime = shrink(peasant_png, 'outfit_peasant', 1024, 'jpeg', 80)
    skin_name = 'T_Superhero_Female_Light_BaseColor.png' if gender == 'female' else 'T_Superhero_Male_Ligh.png'
    skin_png = zb.read(CHARS_PREFIX + 'Base Characters/Textures/' + skin_name)
    skin_bytes, skin_mime = shrink(skin_png, f'skin_{gender}', 512, 'jpeg', 82)
    hair1_png = zb.read(CHARS_PREFIX + 'Base Characters/Textures/T_Hair_1_BaseColor.png')
    hair1_bytes, hair1_mime = shrink(hair1_png, 'hair1', 512, 'jpeg', 78)
    hair2_png = zb.read(CHARS_PREFIX + 'Base Characters/Textures/T_Hair_2_BaseColor.png')
    hair2_bytes, hair2_mime = shrink(hair2_png, 'hair2', 512, 'jpeg', 78)
    eye_bytes = zb.read(CHARS_PREFIX + 'Base Characters/Textures/T_Eye_Brown.png')

    tex_ranger = b.texture(b.image('outfit_ranger', ranger_bytes, ranger_mime))
    tex_peasant = b.texture(b.image('outfit_peasant', peasant_bytes, peasant_mime))
    tex_hair1 = b.texture(b.image('hair1', hair1_bytes, hair1_mime))
    tex_hair2 = b.texture(b.image('hair2', hair2_bytes, hair2_mime))
    skin_mats = []
    for si, (sbytes, smime) in enumerate(skin_variants(skin_bytes, gender)):
        ts = b.texture(b.image(f'skin_{si}', sbytes, smime))
        skin_mats.append(b.material(f'MI_Skin_{si}', ts, rough=0.72))
    eye_mats = []
    for ei, erow in enumerate(eye_variants(eye_bytes, gender)):
        mrow = []
        for si, (ebytes, emime) in enumerate(erow):
            te = b.texture(b.image(f'eye_{ei}_{si}', ebytes, emime))
            mrow.append(b.material(f'MI_Eyes_{ei}_{si}', te, rough=0.35))
        eye_mats.append(mrow)

    mats = {
        'ranger': b.material('MI_Outfit_Ranger', tex_ranger, rough=0.86),
        'peasant': b.material('MI_Outfit_Peasant', tex_peasant, rough=0.86),
        'skin': skin_mats,
        'hair1': b.material('MI_Hair_1', tex_hair1, rough=0.7, double=True),
        'hair2': b.material('MI_Hair_2', tex_hair2, rough=0.7, double=True),
        'eye': eye_mats,
    }

    # 2a. Ranger modular mesh nodes (in master node slots)
    for i, n in enumerate(master['nodes']):
        if 'mesh' not in n:
            continue
        nm = n.get('name') or ''
        edit = None
        if nm.endswith('_Arms'):
            edit = {'drop': lambda a, b_, c_, cut=ranger_cut: abs((a[0] + b_[0] + c_[0]) / 3.0) > cut}
        elif nm.endswith('_Head_Hood'):
            if gender == 'female':
                sx, sy, sz, py, pz = 1.12, 1.18, 1.25, 1.56, -0.03
            else:
                sx, sy, sz, py, pz = 1.08, 1.10, 1.12, 1.58, -0.03
            edit = {'xform': lambda p, sx=sx, sy=sy, sz=sz, py=py, pz=pz: (
                p[0] * sx, py + (p[1] - py) * sy, pz + (p[2] - pz) * sz)}
        mi, _ = build_mesh(b, master, master_raw, n['mesh'], lambda _m: mats['ranger'], edit=edit)
        b.doc['nodes'][i]['mesh'] = mi
        b.doc['nodes'][i]['skin'] = master_skin

    # 2b. Peasant modular mesh nodes attached to the exact same skeleton
    for n in peasant['nodes']:
        if 'mesh' not in n:
            continue
        nm = n.get('name') or ''
        edit = None
        if nm.endswith('_Arms'):
            edit = {'drop': lambda a, b_, c_, cut=peasant_cut: abs((a[0] + b_[0] + c_[0]) / 3.0) > cut}
        mi, _ = build_mesh(b, peasant, peasant_raw, n['mesh'], lambda _m: mats['peasant'], edit=edit)
        b.doc['nodes'].append({'name': nm, 'mesh': mi, 'skin': peasant_skin})
        b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)

    # 3. Base character parts (eyes, eyebrows, exposed skin, plus bare feet for boots='none')
    base_joint_names = []
    base_skin = add_skin(b, base, base_raw, 0, master_index, 'skin_base', base_joint_names)
    base_mat_names = [m.get('name') for m in base['materials']]

    def base_mat(mi):
        if mi is None:
            return mats['skin'][0]
        name = base_mat_names[mi]
        if name == 'MI_Eyes':
            return mats['eye'][0][0]
        if name.startswith('MI_Hair'):
            return mats['hair2'] if '2' in name else mats['hair1']
        return mats['skin'][0]

    FEET_JOINTS = {'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r'}
    for n in base['nodes']:
        if 'mesh' not in n:
            continue
        mname = (n.get('name') or 'part').lower()
        node_name = 'skin_body' if 'superhero' in mname else ('brows' if 'brow' in mname else 'eyes')
        if node_name == 'eyes':
            for ei in range(len(EYE_TONES)):
                mi, _ = build_mesh(b, base, base_raw, n['mesh'], lambda _m, k=ei: mats['eye'][k][0])
                b.doc['nodes'].append({'name': f'eyes_{ei}', 'mesh': mi, 'skin': base_skin})
                b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)
            continue
        keep = EXPOSED_JOINTS if (trim_body and node_name == 'skin_body') else None
        edit = None
        if trim_body and node_name == 'skin_body':
            edit = {
                'drop': lambda a, b_, c_, ks=skin_keep_from: (
                    0.09 < abs((a[0] + b_[0] + c_[0]) / 3.0) < ks),
                'rescue': rescue_chest,
                'xform': shape_skin,
            }
        mi, _ = build_mesh(b, base, base_raw, n['mesh'], base_mat, joint_names=base_joint_names,
                           keep_joints=keep, edit=edit)
        b.doc['nodes'].append({'name': node_name, 'mesh': mi, 'skin': base_skin})
        b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)
        if node_name == 'skin_body':
            # Separate bare-feet + lower-shin mesh shown only when boots === 'none'
            fmi, _ = build_mesh(b, base, base_raw, n['mesh'], base_mat, joint_names=base_joint_names,
                                keep_joints=FEET_JOINTS,
                                edit={'drop': lambda a, b_, c_: (a[1] + b_[1] + c_[1]) / 3.0 > 0.44})
            b.doc['nodes'].append({'name': 'skin_feet', 'mesh': fmi, 'skin': base_skin})
            b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)

    # 4. Hairstyles
    for node_name, src_file, matkey, genders in HAIR_VARIANTS:
        if gender[0] not in genders:
            continue
        hair = json.loads(zb.read(HAIR_PREFIX + src_file + '.gltf'))
        hair_raw = [zb.read(HAIR_PREFIX + buf['uri']) for buf in hair['buffers']]
        hnames = []
        hskin = add_skin(b, hair, hair_raw, 0, master_index, 'skin_' + node_name, hnames)
        mesh_node = next(x for x in hair['nodes'] if 'mesh' in x)
        xf = hair_fit(node_name, gender, head_top)
        edit = {'xform': xf} if xf else None
        mi, _ = build_mesh(b, hair, hair_raw, mesh_node['mesh'], lambda _m, k=matkey: mats[k], edit=edit)
        b.doc['nodes'].append({'name': node_name, 'mesh': mi, 'skin': hskin})
        b.doc['scenes'][0]['nodes'].append(len(b.doc['nodes']) - 1)

    # 5. Scene root: the master armature
    for r in master['scenes'][master.get('scene', 0)]['nodes']:
        b.doc['scenes'][0]['nodes'].insert(0, r)

    return b.glb()


def extract_chars(trim=True):
    out = ASSETS / 'chars'
    out.mkdir(parents=True, exist_ok=True)
    zb = zipfile.ZipFile(CHARS_ZIP)
    zo = zipfile.ZipFile(OUTFITS_ZIP)
    for gender in ('male', 'female'):
        data = build_modular_character(zb, zo, gender, trim_body=trim)
        p = out / f'{gender}.glb'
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


# --------------------------------------------------------------------------- animation
# The Universal Animation Library ships the same 65-joint skeleton as the
# Universal Base Characters (root -> pelvis -> spine_01 ...), so clips retarget
# by joint name: every joint takes the clip's local rotation, and only the
# pelvis carries translation (as a delta from its rest pose, scaled to the
# traveller's hip height at runtime). Output: assets/anim/anim.json.
ANIM_ZIP = ROOT / 'Universal Animation Library[Standard].zip'
ANIM_ENTRY = 'Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb'
ANIM_CLIPS = [
    'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop',
    'Jump_Loop', 'Jump_Land',
    'Sword_Attack',
    'Spell_Simple_Shoot',
    # extra clips (UAL1 + UAL2) for enemies, NPCs, weapons, swimming and spell casting
    'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C',
    'Sword_Idle', 'Sword_Block', 'Idle_Shield_Loop', 'Shield_OneShot', 'Idle_Lantern_Loop',
    'OverhandThrow', 'Punch_Jab', 'Punch_Cross', 'Melee_Hook',
    'Spell_Simple_Enter', 'Spell_Simple_Exit',
    'Swim_Idle_Loop', 'Swim_Fwd_Loop',
    'Hit_Chest', 'Hit_Knockback', 'Death01', 'Interact',
    'Farm_Harvest', 'Farm_PlantSeed', 'Farm_Watering', 'TreeChopping_Loop',
    'Idle_Talking_Loop', 'Sitting_Idle_Loop', 'Idle_FoldArms_Loop',
    'Idle_Torch_Loop', 'Spell_Simple_Idle_Loop', 'Walk_Formal_Loop'
]
ANIM_LOOPS = {
    'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Loop',
    'Sword_Idle', 'Idle_Shield_Loop', 'Idle_Lantern_Loop',
    'Swim_Idle_Loop', 'Swim_Fwd_Loop',
    'TreeChopping_Loop', 'Idle_Talking_Loop', 'Sitting_Idle_Loop',
    'Idle_FoldArms_Loop', 'Idle_Torch_Loop', 'Spell_Simple_Idle_Loop',
    'Walk_Formal_Loop'
}
ANIM_ZIP2 = ROOT / 'Universal Animation Library 2[Standard].zip'
ANIM_ENTRY2 = 'Universal Animation Library 2[Standard]/Unreal-Godot/UAL2_Standard.glb'


def _simplify(times, vals, tol):
    """Keep only the keys needed to reproduce a track within `tol` per component."""
    n = len(times)
    if n <= 2:
        return times, vals
    keep = [False] * n
    keep[0] = keep[-1] = True
    dim = len(vals[0])
    stack = [(0, n - 1)]
    while stack:
        lo, hi = stack.pop()
        if hi - lo < 2:
            continue
        tl, th = times[lo], times[hi]
        span = (th - tl) if th > tl else 1e-9
        m, mi = 0.0, -1
        for i in range(lo + 1, hi):
            f = (times[i] - tl) / span
            e = 0.0
            for c in range(dim):
                v = vals[lo][c] + (vals[hi][c] - vals[lo][c]) * f
                d = abs(vals[i][c] - v)
                if d > e:
                    e = d
            if e > m:
                m, mi = e, i
        if m > tol and mi > 0:
            keep[mi] = True
            stack.append((lo, mi))
            stack.append((mi, hi))
    return [times[i] for i in range(n) if keep[i]], [vals[i] for i in range(n) if keep[i]]


def _quat_keep_sign(q, prev):
    if prev is not None and sum(q[c] * prev[c] for c in range(4)) < 0:
        return [-c for c in q]
    return list(q)


def extract_anims():
    out = ASSETS / 'anim'
    out.mkdir(parents=True, exist_ok=True)
    z = zipfile.ZipFile(ANIM_ZIP)
    b = z.read(ANIM_ENTRY)
    jlen = struct.unpack('<I', b[12:16])[0]
    doc = json.loads(b[20:20 + jlen])
    raw = [b[20 + jlen + 8:]]
    nodes = doc['nodes']
    skin = doc['skins'][0]
    jnodes = skin['joints']
    joints = [nodes[j].get('name') for j in jnodes]
    jidx = {nm: i for i, nm in enumerate(joints)}
    hip_i = jidx['pelvis']
    hip_rest = list(nodes[jnodes[hip_i]].get('translation', [0, 0, 0]))
    docs = [(doc, raw)]
    if ANIM_ZIP2.exists():
        z2 = zipfile.ZipFile(ANIM_ZIP2)
        b2 = z2.read(ANIM_ENTRY2)
        j2 = struct.unpack('<I', b2[12:16])[0]
        docs.append((json.loads(b2[20:20 + j2]), [b2[20 + j2 + 8:]]))

    def track(anim, channel, d, r):
        smp = anim['samplers'][channel['sampler']]
        tv, _, _ = read_accessor(d, r, smp['input'])
        vv, _, _ = read_accessor(d, r, smp['output'])
        return [float(t[0]) for t in tv], vv

    clip_names, clip_data = [], {}
    for d, r in docs:
        dnodes = d['nodes']
        for anim in d['animations']:
            name = anim.get('name')
            if name not in ANIM_CLIPS or name in clip_data:
                continue
            rot, hip = {}, None
            dur = 0.0
            looped = name in ANIM_LOOPS
            for ch in anim['channels']:
                tgt = ch['target']
                nm = dnodes[tgt['node']].get('name')
                path = tgt['path']
                if path == 'rotation' and nm in jidx:
                    times, vals = track(anim, ch, d, r)
                    if not times or not vals:
                        continue
                    dur = max(dur, times[-1])
                    qlist = []
                    prev = None
                    for q in vals:
                        q4 = _quat_keep_sign(q, prev)
                        prev = q4
                        qlist.append(q4)
                    if looped and len(qlist) > 2:
                        qlist[-1] = list(qlist[0])
                    first = qlist[0]
                    moving = max(abs(qlist[k][c] - first[c]) for k in range(len(qlist)) for c in range(4)) > 0.004
                    j = jidx[nm]
                    if moving:
                        kt, kv = _simplify(times, qlist, 0.012)
                        outv = [round(c, 3) for q in kv for c in q]
                        rot[str(j)] = [[round(t, 3) for t in kt], outv]
                    else:
                        rot[str(j)] = [[], [round(c, 3) for c in first]]
                elif path == 'translation' and nm == 'pelvis':
                    times, vals = track(anim, ch, d, r)
                    if not times or not vals:
                        continue
                    dur = max(dur, times[-1])
                    hlist = [[t[c] - hip_rest[c] for c in range(3)] for t in vals]
                    if looped and len(hlist) > 2:
                        hlist[-1] = list(hlist[0])
                    moving = max(abs(v) for v in hlist[0]) > 0.001 or \
                        max(abs(hlist[k][c] - hlist[0][c]) for k in range(len(hlist)) for c in range(3)) > 0.001
                    if moving:
                        kt, kv = _simplify(times, hlist, 0.004)
                        flat = [round(c, 4) for v in kv for c in v]
                        hip = [[round(t, 3) for t in kt], flat]
                    else:
                        hip = [[], [round(c, 4) for c in hlist[0]]]
            clip_names.append(name)
            clip_data[name] = {'dur': round(dur, 3) or 0.01, 'rot': rot, 'hip': hip or [[], [0, 0, 0]]}

    bank = {
        'source': 'Universal Animation Library (Standard), UAL1 + UAL2_Standard.glb',
        'joints': joints,
        'hipRest': [round(v, 4) for v in hip_rest],
        'clips': clip_data,
        'order': clip_names,
        'loops': {n: (n in ANIM_LOOPS) for n in clip_names}
    }
    data = json.dumps(bank, separators=(',', ':'))
    (out / 'anim.json').write_text(data)
    per = {n: len(json.dumps(clip_data[n], separators=(',', ':'))) // 1024 for n in clip_names}
    print(f'anim: {len(clip_names)} clips, {len(data) // 1024} KB -> assets/anim/anim.json')
    print('  ' + ', '.join(f'{n} {per[n]}KB' for n in clip_names))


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
    if what in ('anims', 'all'):
        extract_anims()
    if what in ('audio', 'all'):
        extract_audio()
