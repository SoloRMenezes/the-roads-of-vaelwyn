#!/usr/bin/env python3
"""Tiny GLB surgery helpers used by tools/import-library.py.

  read_glb(path)            -> (doc, bin)
  write_glb(path, doc, bin)
  strip_textures(doc, bin)  -> removes embedded images + texture refs and
                               compacts the binary buffer (keeps geometry,
                               UVs, normals, materials' PBR factors)
  measure(doc)              -> world-space bounds + triangle count
  add_texture(doc, bin, kind, mime, bytes, uv_set=0)
                            -> embeds one image as a glTF texture and wires it
                               to every material (baseColor or normal)

No external dependencies (no PIL, no numpy).
"""
import json
import math
import struct
import copy

GLB_MAGIC = 0x46546C67
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942


def read_glb(path):
    b = open(path, 'rb').read()
    magic, ver, total = struct.unpack('<III', b[:12])
    if magic != GLB_MAGIC:
        raise ValueError(path + ' is not a GLB')
    off = 12
    doc = None
    binbuf = b''
    while off < total:
        clen, ctype = struct.unpack('<II', b[off:off + 8])
        chunk = b[off + 8:off + 8 + clen]
        if ctype == JSON_CHUNK:
            doc = json.loads(chunk.decode('utf8'))
        elif ctype == BIN_CHUNK:
            binbuf = chunk
        off += 8 + clen
    if doc is None:
        raise ValueError(path + ' has no JSON chunk')
    return doc, bytearray(binbuf)


def write_glb(path, doc, binbuf):
    js = json.dumps(doc, separators=(',', ':')).encode('utf8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    binbuf = bytes(binbuf) + b'\x00' * ((4 - len(binbuf) % 4) % 4)
    doc['buffers'] = [{'byteLength': len(binbuf)}]
    js = json.dumps(doc, separators=(',', ':')).encode('utf8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(binbuf)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', GLB_MAGIC, 2, total))
        f.write(struct.pack('<II', len(js), JSON_CHUNK))
        f.write(js)
        f.write(struct.pack('<II', len(binbuf), BIN_CHUNK))
        f.write(binbuf)


def strip_textures(doc, binbuf):
    """Drop every image/texture/sampler and texture reference, keep PBR factors."""
    for m in doc.get('materials', []):
        pbr = m.get('pbrMetallicRoughness', {})
        for k in ('baseColorTexture', 'metallicRoughnessTexture'):
            pbr.pop(k, None)
        for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            m.pop(k, None)
        m.pop('extensions', None)
        pbr.setdefault('baseColorFactor', [1, 1, 1, 1])
        m['pbrMetallicRoughness'] = pbr
    doc.pop('images', None)
    doc.pop('textures', None)
    doc.pop('samplers', None)
    doc.pop('extensionsUsed', None)
    doc.pop('extensionsRequired', None)
    _compact_bin(doc, binbuf)


def _compact_bin(doc, binbuf):
    """Keep only bufferViews referenced by accessors and rebuild the buffer."""
    used = set()
    for a in doc.get('accessors', []):
        if 'bufferView' in a:
            used.add(a['bufferView'])
    views = doc.get('bufferViews', [])
    keep = [i for i in range(len(views)) if i in used]
    keep.sort(key=lambda i: views[i].get('byteOffset', 0))
    remap = {}
    out = bytearray()
    new_views = []
    for new_i, old_i in enumerate(keep):
        v = dict(views[old_i])
        off = v.get('byteOffset', 0)
        ln = v['byteLength']
        out += b'\x00' * ((4 - len(out) % 4) % 4)
        v['byteOffset'] = len(out)
        out += binbuf[off:off + ln]
        remap[old_i] = new_i
        new_views.append(v)
    if new_views:
        doc['bufferViews'] = new_views
    else:
        doc.pop('bufferViews', None)
    for a in doc.get('accessors', []):
        if 'bufferView' in a:
            a['bufferView'] = remap[a['bufferView']]
    binbuf[:] = out


def _mat_from_node(n):
    if 'matrix' in n:
        m = n['matrix']
        # glTF matrices are column-major
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    t = n.get('translation', [0, 0, 0])
    r = n.get('rotation', [0, 0, 0, 1])
    s = n.get('scale', [1, 1, 1])
    x, y, z, w = r
    rm = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
    ]
    return [
        [rm[0][0] * s[0], rm[0][1] * s[1], rm[0][2] * s[2], t[0]],
        [rm[1][0] * s[0], rm[1][1] * s[1], rm[1][2] * s[2], t[1]],
        [rm[2][0] * s[0], rm[2][1] * s[1], rm[2][2] * s[2], t[2]],
        [0, 0, 0, 1]
    ]


def _mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def measure(doc):
    """World-space bounding box and triangle count of a GLB document."""
    mn = [1e30, 1e30, 1e30]
    mx = [-1e30, -1e30, -1e30]
    tris = 0
    accs = doc.get('accessors', [])
    meshes = doc.get('meshes', [])
    nodes = doc.get('nodes', [])

    def visit(ni, parent):
        nonlocal tris
        n = nodes[ni]
        m = _mul(parent, _mat_from_node(n))
        if 'mesh' in n:
            for p in meshes[n['mesh']].get('primitives', []):
                pa = accs[p['attributes']['POSITION']]
                if 'indices' in p:
                    tris += accs[p['indices']]['count'] // 3
                else:
                    tris += pa['count'] // 3
                a, b = pa.get('min'), pa.get('max')
                if not a or not b:
                    continue
                for cx in (a[0], b[0]):
                    for cy in (a[1], b[1]):
                        for cz in (a[2], b[2]):
                            w = [m[r][0] * cx + m[r][1] * cy + m[r][2] * cz + m[r][3] for r in range(3)]
                            for i in range(3):
                                if w[i] < mn[i]:
                                    mn[i] = w[i]
                                if w[i] > mx[i]:
                                    mx[i] = w[i]
        for c in n.get('children', []):
            visit(c, m)

    ident = [[1 if i == j else 0 for j in range(4)] for i in range(4)]
    scene = doc.get('scenes', [{}])[doc.get('scene', 0)]
    for ni in scene.get('nodes', []):
        visit(ni, ident)
    if mn[0] > mx[0]:
        return None
    size = [mx[i] - mn[i] for i in range(3)]
    return {
        'min': [round(v, 4) for v in mn], 'max': [round(v, 4) for v in mx],
        'size': [round(v, 4) for v in size], 'tris': tris,
        'center': [round((mn[i] + mx[i]) / 2, 4) for i in range(3)]
    }


def _append_view(doc, binbuf, data, target=None):
    while len(binbuf) % 4:
        binbuf.append(0)
    off = len(binbuf)
    binbuf += data
    v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
    if target:
        v['target'] = target
    doc.setdefault('bufferViews', []).append(v)
    return len(doc['bufferViews']) - 1


def add_texture(doc, binbuf, kind, mime, data):
    """Embed `data` as an image and wire it as baseColor or normal on all materials."""
    bv = _append_view(doc, binbuf, data)
    doc.setdefault('images', []).append({'bufferView': bv, 'mimeType': mime})
    doc.setdefault('textures', []).append({'source': len(doc['images']) - 1, 'sampler': 0})
    if not doc.get('samplers'):
        doc['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]
    ti = len(doc['textures']) - 1
    for m in doc.get('materials', []):
        pbr = m.setdefault('pbrMetallicRoughness', {})
        if kind == 'albedo':
            pbr['baseColorTexture'] = {'index': ti}
        elif kind == 'normal':
            m['normalTexture'] = {'index': ti}
    return ti


def downsample_texture(src, dst, max_dim=1024, as_jpeg=False):
    """Copy/scale a texture with macOS sips; returns True on success."""
    import os
    import subprocess
    args = ['sips', '-Z', str(max_dim), src, '--out', dst]
    if as_jpeg:
        args = ['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '84', '-Z', str(max_dim), src, '--out', dst]
    r = subprocess.run(args, capture_output=True, text=True)
    return r.returncode == 0 and os.path.isfile(dst)


def carve_pngs(blob, out_dir, names, max_count=4):
    """Extract PNG streams embedded in FBX/binary files (used for the staff and bread)."""
    import os
    sig = b'\x89PNG\r\n\x1a\n'
    out = []
    i = 0
    while len(out) < max_count:
        s = blob.find(sig, i)
        if s < 0:
            break
        e = blob.find(b'IEND', s)
        if e < 0:
            break
        e += 8
        if e - s < 200:
            i = s + 8
            continue
        name = names[len(out)] if len(out) < len(names) else 'tex%d.png' % len(out)
        os.makedirs(out_dir, exist_ok=True)
        p = os.path.join(out_dir, name)
        open(p, 'wb').write(blob[s:e])
        i = e
        out.append(p)
    return out
