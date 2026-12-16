#!/usr/bin/env python3
"""
Extract the curated CC0 particle sprites from brackeys_vfx_bundle.zip into
assets/vfx/ (git-ignored, rebuilt by tools/publish.cjs via copyDir('assets')).

Only the alpha particle textures are used: the 512 px sprites are downscaled to
256 px (plenty for billboard particles at 1-10 m) to keep the web bundle small.
Usage: python3 tools/extract-vfx.py
"""
import os
import shutil
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIP = os.path.join(ROOT, 'brackeys_vfx_bundle.zip')
OUT = os.path.join(ROOT, 'assets', 'vfx')
PREFIX = 'brackeys_vfx_bundle/particles/alpha/'
SIZE = 256

# key -> source filename in the zip (all CC0, Brackeys / Picster / Kenney)
SPRITES = [
    'flame_01_a.png', 'flame_02_a.png', 'flame_04_a.png', 'flame_05_a.png', 'flame_06_a.png',
    'fire_01_a.png', 'fire_02_a.png',
    'smoke_01_a.png', 'smoke_05_a.png', 'smoke_07_strong_a.png',
    'spark_01_a.png', 'spark_02_a.png', 'spark_05_a.png',
    'star_01_a.png', 'star_03_a.png', 'star_08_a.png',
    'slash_01_a.png', 'slash_03_a.png',
    'magic_01_a.png', 'magic_02_a.png', 'magic_03_a.png', 'magic_04_a.png',
    'symbol_02_a.png',
    'circle_01_a.png', 'circle_02_a.png', 'circle_04_a.png',
    'twirl_01_a.png', 'twirl_02_a.png', 'twirl_03_a.png',
    'trace_01_a.png', 'trace_04_a.png', 'trace_06_a.png',
    'light_01_a.png', 'light_02_a.png',
    'flare_01_a.png',
    'dirt_01_a.png',
    'effect_02_a.png', 'effect_03_a.png',
    'scorch_01_a.png',
]


def main():
    if not os.path.exists(ZIP):
        print('missing', ZIP)
        sys.exit(1)
    os.makedirs(OUT, exist_ok=True)
    sips = shutil.which('sips')
    written = 0
    total = 0
    with zipfile.ZipFile(ZIP) as z:
        names = set(z.namelist())
        for src in SPRITES:
            member = PREFIX + src
            if member not in names:
                print('missing member', member)
                sys.exit(1)
            key = src.replace('_a.png', '')
            dst = os.path.join(OUT, key + '.png')
            with z.open(member) as fin, open(dst, 'wb') as fout:
                shutil.copyfileobj(fin, fout)
            if sips:
                subprocess.run([sips, '-z', str(SIZE), str(SIZE), dst, '--out', dst],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
            written += 1
            total += os.path.getsize(dst)
    print('extract-vfx: %d sprites -> assets/vfx (%.0f KB)' % (written, total / 1024.0))


if __name__ == '__main__':
    main()
