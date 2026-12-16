"""Extract rigged NPCs, farm animals and dungeon monsters into assets/npc/.

Sources (all approved for commercial use, see docs/new-assets-audit.md):
  Shared World Props          knight, farmer, villager_woman, fairy and the ten
                              animals (horizon horse/stag/cow/sheep/pig/goat/
                              rooster and the wolf pack)
  Farm Animals (handpainted)  rigged goat, pig, cow, horse, dog, sheep
  Bestiary Dungeon Monsters   Imp, Puglin

Each model becomes assets/npc/<name>.glb (animations stripped, textures
downscaled: base colour 512, normal/ORM 256/128) plus assets/npc/<name>.json,
a compact clip bank: joint rotations keyed by joint index and the root joint's
translation delta, simplified with a per-track keyframe error tolerance.
Run: python3 extract-npc.py
"""
from pathlib import Path
import json
import struct
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'New Assets to Check Out'
OUT = ROOT / 'assets' / 'npc'
TMP = ROOT / '.tmp-npc'

SHARED_ZIP = ROOT / 'Shared World Props' / 'SharedWorldProps.zip'
SHARED = 'New Assets to Check Out/Shared World Props/SharedWorldProps.zip'
FARM = 'New Assets to Check Out/Farm Animals/handpainted_farm_animals.zip'
BESTIARY = 'Bestiary - Dungeon Monsters Kit[Standard].zip'

# name -> (zip path, entry, base texture size)
MODELS = {
    # friendly humans
    'knight':         (SHARED, 'SharedWorldProps/glb/knight.glb', 512),
    'farmer':         (SHARED, 'SharedWorldProps/glb/farmer.glb', 512),
    'villager_woman': (SHARED, 'SharedWorldProps/glb/villager_woman.glb', 512),
    'fairy':          (SHARED, 'SharedWorldProps/glb/fairy.glb', 256),
    # shared world props animals
    'horse':          (SHARED, 'SharedWorldProps/glb/horse.glb', 512),
    'stag':           (SHARED, 'SharedWorldProps/glb/stag.glb', 512),
    'sw_cow':         (SHARED, 'SharedWorldProps/glb/cow.glb', 512),
    'sw_sheep':       (SHARED, 'SharedWorldProps/glb/sheep.glb', 512),
    'sw_pig':         (SHARED, 'SharedWorldProps/glb/pig.glb', 512),
    'sw_goat':        (SHARED, 'SharedWorldProps/glb/goat.glb', 512),
    'rooster':        (SHARED, 'SharedWorldProps/glb/rooster.glb', 256),
    'wolf_grey':      (SHARED, 'SharedWorldProps/glb/wolf_grey.glb', 512),
    'wolf_alpha':     (SHARED, 'SharedWorldProps/glb/wolf_alpha.glb', 512),
    'wolf_white':     (SHARED, 'SharedWorldProps/glb/wolf_white.glb', 512),
    'wolf_pup':       (SHARED, 'SharedWorldProps/glb/wolf_pup.glb', 512),
    # handpainted farm animals (rigged)
    'hp_pig':         (FARM, 'handpainted_farm_animals/chunky-pig/rigged.glb', 512),
    'hp_cow':         (FARM, 'handpainted_farm_animals/dairy-cow/rigged.glb', 512),
    'hp_horse':       (FARM, 'handpainted_farm_animals/draft-horse/rigged.glb', 512),
    'hp_dog':         (FARM, 'handpainted_farm_animals/farm-dog/rigged.glb', 512),
    'hp_sheep':       (FARM, 'handpainted_farm_animals/woolly-sheep/rigged.glb', 512),
    # bestiary
    'imp':            (BESTIARY, 'Bestiary - Dungeon Monsters Kit[Standard]/Exports/GLB (Godot-Unreal)/Imp.glb', 512),
    'puglin':         (BESTIARY, 'Bestiary - Dungeon Monsters Kit[Standard]/Exports/GLB (Godot-Unreal)/Puglin.glb', 512),
}

# clips that play once; everything else loops
ONE_SHOT = ('hit', 'death', 'attack', 'head_attack', 'headbutt', 'kick', 'rear',
            'throw', 'point_cast', 'salute', 'jump_over', 'run_stop', 'sprinkle',
            'fishing_cast', 'toss_head')
NON_LOOP_EXTRA = {'hit', 'death', 'death_sword'}

COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}


def shrink(data, key, size, quality=80, fmt='jpeg'):
    TMP.mkdir(exist_ok=True)
    ext = '.jpg' if fmt == 'jpeg' else '.png'
    out = TMP / f'{key}-{size}.{ext}'
    if not out.exists():
        src = TMP / f'{key}.src'
        src.write_bytes(data)
        cmd = ['sips', '-s', 'format', fmt]
        if fmt == 'jpeg':
            cmd += ['-s', 'formatOptions', str(quality)]
        cmd += ['-Z', str(size), str(src), '--out', str(out)]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        src.unlink()
    return out.read_bytes(), ('image/jpeg' if fmt == 'jpeg' else 'image/png')


def read_accessor(doc, raw, idx):
    a = doc['accessors'][idx]
    bv = doc['bufferViews'][a['bufferView']]
    fmt, size = COMP[a['componentType']]
    nc = NCOMP[a['type']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride') or size * nc
    return [struct.unpack_from('<' + fmt * nc, raw, start + i * stride) for i in range(a['count'])]


def quat_keep_sign(q, prev):
    if prev is not None and sum(q[c] * prev[c] for c in range(4)) < 0:
        return [-c for c in q]
    return list(q)


def simplify(times, vals, tol):
    """Keep only the keys needed to reproduce the track within `tol` per component."""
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
        span = th - tl if th > tl else 1e-9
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
    kt = [round(times[i], 3) for i in range(n) if keep[i]]
    kv = [vals[i] for i in range(n) if keep[i]]
    return kt, kv


def is_loop(name):
    low = name.lower()
    if low in NON_LOOP_EXTRA:
        return False
    return not any(low.startswith(k) or k in low for k in ONE_SHOT)


def make_bank(doc, raw, name):
    nodes = doc['nodes']
    if not doc.get('skins'):
        return None
    joints = doc['skins'][0]['joints']
    jset = set(joints)
    jidx = {jid: k for k, jid in enumerate(joints)}
    names = [nodes[i].get('name', '') for i in joints]
    root_i = joints[0]
    root_name = nodes[root_i].get('name')
    root_rest = list(nodes[root_i].get('translation', [0.0, 0.0, 0.0]))
    clips, order, loops = {}, [], {}
    for anim in doc.get('animations', []):
        cname = anim.get('name') or ('clip' + str(len(order)))
        rot, root_track, dur = {}, None, 0.0
        for ch in anim['channels']:
            tgt = ch['target']
            path, ni = tgt['path'], tgt['node']
            if ni not in jset:
                continue
            smp = anim['samplers'][ch['sampler']]
            times = [float(v[0]) for v in read_accessor(doc, raw, smp['input'])]
            outv = read_accessor(doc, raw, smp['output'])
            if not times or not outv:
                continue
            dur = max(dur, times[-1])
            if path == 'rotation':
                prev, vals = None, []
                for q in outv:
                    q4 = quat_keep_sign(q, prev)
                    prev = q4
                    vals.append(q4)
                if max(abs(vals[k][c] - vals[0][c]) for k in range(len(vals)) for c in range(4)) > 0.004:
                    if is_loop(cname):
                        # close the loop cleanly so the wrap does not pop
                        vals[-1] = list(vals[0])
                    kt, kv = simplify(times, vals, 0.012)
                    rot[str(jidx[ni])] = [kt, [round(c, 3) for v in kv for c in v]]
                else:
                    rot[str(jidx[ni])] = [[], [round(c, 3) for c in vals[0]]]
            elif path == 'translation' and ni == root_i:
                vals = [[float(v[c]) - root_rest[c] for c in range(3)] for v in outv]
                if max(abs(v) for v in vals[0]) < 1e-4 and max(abs(vals[k][c] - vals[0][c]) for k in range(len(vals)) for c in range(3)) < 0.001:
                    root_track = [[], [0.0, 0.0, 0.0]]
                else:
                    if is_loop(cname):
                        vals[-1] = list(vals[0])
                    kt, kv = simplify(times, vals, 0.008)
                    root_track = [kt, [round(c, 4) for v in kv for c in v]]
        order.append(cname)
        loops[cname] = is_loop(cname)
        clips[cname] = {
            'dur': round(dur, 3) or 0.01,
            'rot': rot,
            'root': root_track if root_track else [[], [0.0, 0.0, 0.0]],
        }
    return {
        'name': name, 'root': root_name, 'rootRest': [round(v, 4) for v in root_rest],
        'joints': names, 'order': order, 'loops': loops, 'clips': clips,
    }


def rewrite_glb(doc, raw, image_bytes):
    old_bvs = doc['bufferViews']
    bin_out = bytearray()
    new_bvs = []

    def add_bv(data, target=None):
        while len(bin_out) % 4:
            bin_out.append(0)
        off = len(bin_out)
        bin_out.extend(data)
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            bv['target'] = target
        new_bvs.append(bv)
        return len(new_bvs) - 1

    def old_bytes(i):
        bv = old_bvs[i]
        off = bv.get('byteOffset', 0)
        return raw[off:off + bv['byteLength']]

    acc_map, new_acc = {}, []

    def map_acc(i):
        if i in acc_map:
            return acc_map[i]
        a = dict(doc['accessors'][i])
        old_bv = a['bufferView']
        a['bufferView'] = add_bv(old_bytes(old_bv), old_bvs[old_bv].get('target'))
        acc_map[i] = len(new_acc)
        new_acc.append(a)
        return acc_map[i]

    for m in doc.get('meshes', []):
        for p in m['primitives']:
            p['attributes'] = {k: map_acc(v) for k, v in p['attributes'].items()}
            if 'indices' in p:
                p['indices'] = map_acc(p['indices'])
            for t in p.get('targets', []):
                for k in t:
                    t[k] = map_acc(t[k])
    for s in doc.get('skins', []):
        if 'inverseBindMatrices' in s:
            s['inverseBindMatrices'] = map_acc(s['inverseBindMatrices'])
    for i, img in enumerate(doc.get('images', [])):
        data, mime = image_bytes[i]
        img['mimeType'] = mime
        img.pop('uri', None)
        img['bufferView'] = add_bv(data)
    doc['accessors'] = new_acc
    doc['bufferViews'] = new_bvs
    doc.pop('animations', None)
    doc['buffers'] = [{'byteLength': len(bin_out)}]
    js = json.dumps(doc, separators=(',', ':')).encode('utf-8')
    while len(js) % 4:
        js += b' '
    while len(bin_out) % 4:
        bin_out.append(0)
    out = bytearray()
    out += struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(bin_out))
    out += struct.pack('<I4s', len(js), b'JSON') + js
    out += struct.pack('<I4s', len(bin_out), b'BIN\0') + bin_out
    return bytes(out)


def extract(name):
    zpath, entry, base_size = MODELS[name]
    z = zipfile.ZipFile(ROOT / zpath)
    data = z.read(entry)
    jlen = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + jlen])
    raw = data[20 + jlen + 8:]
    bank = make_bank(doc, raw, name)
    # texture roles
    roles = {}
    for m in doc.get('materials', []):
        pbr = m.get('pbrMetallicRoughness', {})
        if 'baseColorTexture' in pbr:
            roles.setdefault(pbr['baseColorTexture']['index'], 'base')
        if 'normalTexture' in m:
            roles.setdefault(m['normalTexture']['index'], 'normal')
        for key in ('metallicRoughnessTexture', 'occlusionTexture', 'emissiveTexture'):
            if key in pbr and key == 'metallicRoughnessTexture':
                roles.setdefault(pbr[key]['index'], 'orm')
            if key in m and key in ('occlusionTexture', 'emissiveTexture'):
                roles.setdefault(m[key]['index'], 'orm')
    tex_source = {i: t.get('source') for i, t in enumerate(doc.get('textures', []))}
    image_bytes = []
    for i, img in enumerate(doc.get('images', [])):
        bv = doc['bufferViews'][img['bufferView']]
        raw_img = raw[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        role = 'base'
        for ti, r in roles.items():
            if tex_source.get(ti) == i:
                role = r
                break
        if role == 'base':
            jpg, mime = shrink(raw_img, name + '-img' + str(i), base_size, 80)
        elif role == 'normal':
            jpg, mime = shrink(raw_img, name + '-img' + str(i), 256, 72)
        else:
            jpg, mime = shrink(raw_img, name + '-img' + str(i), 128, 70)
        image_bytes.append((jpg, mime))
    glb = rewrite_glb(doc, raw, image_bytes)
    (OUT / (name + '.glb')).write_bytes(glb)
    if bank:
        (OUT / (name + '.json')).write_text(json.dumps(bank, separators=(',', ':')))
    return len(glb), bank


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    only = sys.argv[1:] or list(MODELS.keys())
    for name in only:
        try:
            size, bank = extract(name)
            clips = ('%d clips %s' % (len(bank['order']), ','.join(bank['order']))) if bank else 'static mesh'
            bank_size = (OUT / (name + '.json')).stat().st_size // 1024 if bank else 0
            print(f'{name:16} {size // 1024:5} KB  bank {bank_size:4} KB  {clips}')
        except Exception as e:
            print(f'{name:16} FAILED: {e}')


if __name__ == '__main__':
    main()
