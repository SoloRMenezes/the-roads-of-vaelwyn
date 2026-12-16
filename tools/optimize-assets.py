#!/usr/bin/env python3
"""Slim a built site directory for faster loading.

    python3 tools/optimize-assets.py dist/

The source assets/ folder holds the GLBs exactly as the extraction scripts built
them: every model embeds its own full-size PNG/JPEG textures.  The 34 world
models carry ~160 MB of embedded images, even though only 112 distinct images
exist (wall pieces, roofs, trees and rocks all repeat the same plaster, wood
trim, bark and leaf maps at 2048x2048).

This script rewrites a *copy* of the site (never the source assets/):

  * every embedded image is extracted once, keyed by its bytes, converted to
    WebP and written to assets/tex/ (max dimension 1024; normal maps are kept
    lossless, colour/ORM maps use quality 88 with lossless alpha for cutouts);
    if the original is already smaller than the WebP it is kept as-is, but it
    is still shared between models;
  * each GLB's JSON is repointed to the shared `uri` files (relative to the
    GLB's folder), its image bufferViews are dropped and the binary buffer is
    compacted so geometry and animation data are untouched;
  * assets/cobblestone.png is converted to WebP and the reference in the copy
    of src/game.js is updated.

Requires `cwebp` (from the WebP tools; Homebrew: `brew install webp`).
"""
import hashlib
import json
import os
import shutil
import struct
import time
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CWEBP = shutil.which('cwebp') or '/opt/homebrew/bin/cwebp'
MAX_DIM = 1024
NORMAL_LOSSLESS_DIM = 512  # normal maps downscale gracefully; keep them lossless
QUALITY = 88
NORMAL_QUALITY = 92
LOSSLESS_NORMAL_MIN = 300 * 1024  # PNG normal maps above this stay lossless

GLB_MAGIC = 0x46546C67
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942


def read_retry(path):
    """Read a file, retrying when the filesystem reports a transient timeout.

    On a nearly full or cloud-synced volume a fresh 8+ MB copy can exceed the
    kernel's read timeout the first time it is touched; the second read is
    served from cache and succeeds. Retrying (with a short backoff) keeps the
    publish from failing on that first cold read.
    """
    last = None
    for attempt in range(6):
        try:
            return path.read_bytes()
        except (TimeoutError, OSError) as e:
            last = e
            time.sleep(0.4 * (attempt + 1))
    raise last


def fail(msg):
    print('optimize-assets: ' + msg, file=sys.stderr)
    sys.exit(1)


def image_info(data):
    """Return (ext, width, height) for PNG/JPEG bytes, else (None, 0, 0)."""
    if data[:8] == b'\x89PNG\r\n\x1a\n' and len(data) >= 24:
        w, h = struct.unpack('>II', data[16:24])
        return 'png', w, h
    if data[:2] == b'\xff\xd8':
        i = 2
        n = len(data)
        while i < n - 9:
            if data[i] != 0xFF:
                i += 1
                continue
            m = data[i + 1]
            if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                h, w = struct.unpack('>HH', data[i + 5:i + 9])
                return 'jpg', w, h
            if m in (0xD8, 0xD9) or 0xD0 <= m <= 0xD7 or m == 0x01:
                i += 2
                continue
            i += 2 + struct.unpack('>H', data[i + 2:i + 4])[0]
        return 'jpg', 0, 0
    return None, 0, 0


def encode_webp(src_bytes, ext, w, h, normal, has_alpha):
    """Encode bytes to WebP with cwebp; returns (bytes, mode)."""
    with tempfile.TemporaryDirectory() as td:
        src = Path(td) / ('in.' + ext)
        out = Path(td) / 'out.webp'
        src.write_bytes(src_bytes)
        args = [CWEBP, '-quiet', '-metadata', 'none', '-m', '6']
        lossless = normal and ext == 'png' and len(src_bytes) >= LOSSLESS_NORMAL_MIN
        cap = NORMAL_LOSSLESS_DIM if lossless else MAX_DIM
        m = max(w, h)
        if m > cap and w > 0 and h > 0:
            s = cap / m
            args += ['-resize', str(max(1, round(w * s))), str(max(1, round(h * s)))]
        if lossless:
            args += ['-lossless', '-z', '6']
            mode = 'normal-lossless'
        else:
            args += ['-q', str(NORMAL_QUALITY if normal else QUALITY), '-sharp_yuv']
            if has_alpha or ext == 'png':
                args += ['-alpha_q', '100']
            mode = 'normal-q%d' % NORMAL_QUALITY if normal else 'q%d' % QUALITY
        args += [str(src), '-o', str(out)]
        r = subprocess.run(args, capture_output=True, text=True)
        if r.returncode != 0 or not out.exists():
            fail('cwebp failed for %s.%s: %s' % (hashlib.sha1(src_bytes).hexdigest()[:8], ext, r.stderr.strip()[:200]))
        return out.read_bytes(), mode


class Optimizer:
    def __init__(self, site):
        self.site = Path(site)
        self.tex = self.site / 'assets' / 'tex'
        self.tex.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.cache = {}       # (sha1(source bytes), normal, has_alpha) -> (filename, ext, mode, nbytes)
        self.stats = {'images': 0, 'unique': 0, 'img_before': 0, 'img_after': 0,
                      'glb_before': 0, 'glb_after': 0, 'glbs': 0}

    def texturize(self, data, ext, w, h, normal, has_alpha):
        # Role matters: the same bytes can be a colour map in one material and
        # a normal or alpha-cutout map in another, and each needs its own encode.
        key = (hashlib.sha1(data).hexdigest(), bool(normal), bool(has_alpha))
        with self.lock:
            hit = self.cache.get(key)
        if hit:
            return hit
        webp, mode = encode_webp(data, ext, w, h, normal, has_alpha)
        if len(webp) < len(data):
            content, out_ext, out_mode = webp, 'webp', mode
        else:
            content, out_ext, out_mode = data, ext, 'original'
        name = 'tex-' + hashlib.sha1(content).hexdigest()[:12] + '.' + out_ext
        dst = self.tex / name
        with self.lock:
            # another worker may have encoded the same image while we worked
            hit = self.cache.get(key)
            if hit:
                return hit
            if not dst.exists():
                tmp = dst.with_name(dst.name + '.tmp' + str(threading.get_ident()))
                tmp.write_bytes(content)
                os.replace(tmp, dst)
            res = (name, out_ext, out_mode, len(content))
            self.cache[key] = res
            self.stats['unique'] += 1
            return res

    def process_glb(self, path):
        raw = read_retry(path)
        before = len(raw)
        if raw[:4] != b'glTF':
            fail('%s is not a GLB' % path)
        version, total = struct.unpack('<II', raw[4:12])
        if version != 2:
            fail('%s: unexpected glTF version %d' % (path, version))
        chunks = []
        off = 12
        while off + 8 <= len(raw):
            clen, ctype = struct.unpack('<II', raw[off:off + 8])
            cdata = raw[off + 8:off + 8 + clen]
            chunks.append((ctype, cdata))
            off += 8 + clen
        jchunks = [c for t, c in chunks if t == JSON_CHUNK]
        bchunks = [c for t, c in chunks if t == BIN_CHUNK]
        if len(jchunks) != 1:
            fail('%s: expected one JSON chunk' % path)
        doc = json.loads(jchunks[0].decode('utf-8'))
        bindata = bchunks[0] if bchunks else b''
        images = doc.get('images') or []
        if not images:
            # nothing to slim; still count
            self.stats['glbs'] += 1
            self.stats['glb_before'] += before
            self.stats['glb_after'] += before
            return

        # which images are normal maps / need alpha (scan all materials)
        texs = doc.get('textures') or []
        normal_src, alpha_src = set(), set()
        def src_of(ti):
            if not isinstance(ti, int) or ti < 0 or ti >= len(texs):
                return None
            return texs[ti].get('source')
        for m in doc.get('materials') or []:
            pbr = m.get('pbrMetallicRoughness') or {}
            ns = src_of((m.get('normalTexture') or {}).get('index'))
            if ns is not None:
                normal_src.add(ns)
            if m.get('alphaMode') in ('MASK', 'BLEND'):
                bs = src_of((pbr.get('baseColorTexture') or {}).get('index'))
                if bs is not None:
                    alpha_src.add(bs)
            for ext_key, ext_val in (m.get('extensions') or {}).items():
                if isinstance(ext_val, dict):
                    for k, v in ext_val.items():
                        if k.lower().endswith('texture') and isinstance(v, dict):
                            s = src_of(v.get('index'))
                            if s is not None and 'normal' in k.lower():
                                normal_src.add(s)

        bvs = doc.get('bufferViews') or []
        img_bvs = set()
        for i, im in enumerate(images):
            if 'uri' in im:
                continue
            if 'bufferView' not in im:
                fail('%s: image %d has neither bufferView nor uri' % (path, i))
            bi = im['bufferView']
            bv = bvs[bi]
            start = bv.get('byteOffset', 0)
            data = bindata[start:start + bv['byteLength']]
            ext, w, h = image_info(data)
            if ext is None:
                # unknown format: keep embedded
                continue
            self.stats['images'] += 1
            self.stats['img_before'] += len(data)
            name, out_ext, mode, nbytes = self.texturize(
                data, ext, w, h, normal=i in normal_src, has_alpha=i in alpha_src)
            self.stats['img_after'] += nbytes
            im.pop('bufferView', None)
            im.pop('mimeType', None)
            im['uri'] = os.path.relpath(self.tex / name, path.parent).replace(os.sep, '/')
            img_bvs.add(bi)

        # don't drop a bufferView that something other than an image references
        keep_refs = set()
        for a in doc.get('accessors') or []:
            if 'bufferView' in a:
                keep_refs.add(a['bufferView'])
        drop = {bi for bi in img_bvs if bi not in keep_refs}

        # compact the binary buffer and remap bufferView indices
        new_views = []
        new_bin = bytearray()
        remap = {}
        for oi, bv in enumerate(bvs):
            if oi in drop:
                continue
            start = bv.get('byteOffset', 0)
            blen = bv['byteLength']
            pad = (-len(new_bin)) % 4
            new_bin.extend(b'\0' * pad)
            nb = dict(bv)
            nb['byteOffset'] = len(new_bin)
            new_bin.extend(bindata[start:start + blen])
            remap[oi] = len(new_views)
            new_views.append(nb)
        for a in doc.get('accessors') or []:
            if 'bufferView' in a:
                a['bufferView'] = remap[a['bufferView']]
        for im in images:
            if 'bufferView' in im:
                im['bufferView'] = remap[im['bufferView']]
        doc['bufferViews'] = new_views
        bufs = doc.get('buffers') or []
        if bufs:
            if len(bufs) != 1:
                fail('%s: expected one buffer' % path)
            bufs[0]['byteLength'] = len(new_bin)

        # rebuild the GLB
        jstr = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
        jstr += b' ' * ((-len(jstr)) % 4)
        out = bytearray()
        out += b'glTF' + struct.pack('<II', 2, 0)
        out += struct.pack('<II', len(jstr), JSON_CHUNK) + jstr
        if len(new_bin):
            binpad = (-len(new_bin)) % 4
            bchunk = bytes(new_bin) + b'\0' * binpad
            out += struct.pack('<II', len(bchunk), BIN_CHUNK) + bchunk
        struct.pack_into('<I', out, 8, len(out))
        path.write_bytes(bytes(out))
        self.stats['glbs'] += 1
        self.stats['glb_before'] += before
        self.stats['glb_after'] += len(out)

    def process_cobble(self):
        src = self.site / 'assets' / 'cobblestone.png'
        if not src.exists():
            return
        data = read_retry(src)
        ext, w, h = image_info(data)
        webp, _ = encode_webp(data, ext or 'png', w, h, False, False)
        if len(webp) < len(data):
            dst = self.site / 'assets' / 'cobblestone.webp'
            dst.write_bytes(webp)
            src.unlink()
            js = self.site / 'src' / 'game.js'
            if js.exists():
                s = js.read_text()
                if 'assets/cobblestone.png' in s:
                    js.write_text(s.replace('assets/cobblestone.png', 'assets/cobblestone.webp'))
            print('optimize-assets: cobblestone %d KB -> %d KB webp' % (len(data) // 1024, len(webp) // 1024))


def main():
    if len(sys.argv) < 2:
        fail('usage: python3 tools/optimize-assets.py <site-dir>')
    if not Path(CWEBP).exists():
        fail('cwebp not found (brew install webp)')
    site = Path(sys.argv[1]).resolve()
    if not (site / 'assets').is_dir():
        fail('%s has no assets/ folder' % site)
    opt = Optimizer(site)
    folders = [site / 'assets', site / 'assets' / 'chars', site / 'assets' / 'weapons', site / 'assets' / 'npc']
    glbs = []
    for f in folders:
        if f.is_dir():
            glbs += sorted(f.glob('*.glb'))
    if not glbs:
        fail('no GLB files found under %s/assets' % site)
    # GLBs are independent; shared textures are deduplicated under opt.lock,
    # so cwebp encodes run in parallel while the output stays deterministic.
    with ThreadPoolExecutor(max_workers=min(6, os.cpu_count() or 4)) as pool:
        list(pool.map(opt.process_glb, glbs))
    opt.process_cobble()
    s = opt.stats
    tex_files = list(opt.tex.glob('*'))
    tex_bytes = sum(p.stat().st_size for p in tex_files)
    print('optimize-assets: %d GLBs, %d image slots (%d unique) -> %d files (%.1f MB) in assets/tex' % (
        s['glbs'], s['images'], s['unique'], len(tex_files), tex_bytes / 1048576))
    print('optimize-assets: embedded images %.1f MB -> %.1f MB in unique textures; GLBs %.1f MB -> %.1f MB' % (
        s['img_before'] / 1048576, tex_bytes / 1048576,
        s['glb_before'] / 1048576, s['glb_after'] / 1048576))


if __name__ == '__main__':
    main()
