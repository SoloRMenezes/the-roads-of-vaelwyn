#!/usr/bin/env python3
"""Extract every archive under New Assets to Check Out/ into git-ignored
test-assets/raw/<packId>/ once. Originals are never modified or deleted.
Uses unar for .rar (7z cannot read RAR5) and zipfile for .zip."""
import os, re, sys, json, zipfile, subprocess, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'New Assets to Check Out')
OUT = os.path.join(ROOT, 'test-assets', 'raw')
os.makedirs(OUT, exist_ok=True)

SKIP_IDS = {'tunic','women-basic','cape','spear','wooden-staff','humanoid'}

def pack_id(dirname):
    m = re.search(r'-\s*([A-Za-z0-9]{5})\s*$', dirname)
    if m: return m.group(1)
    slug = re.sub(r'[^a-z0-9]+', '-', dirname.lower()).strip('-')
    return slug[:28]

def already(dest):
    return os.path.exists(os.path.join(dest, '.extracted'))

def extract(path, dest):
    os.makedirs(dest, exist_ok=True)
    if path.lower().endswith('.zip'):
        with zipfile.ZipFile(path) as z:
            z.extractall(dest)
    elif path.lower().endswith('.rar'):
        r = subprocess.run(['unar', '-q', '-o', dest, path], capture_output=True, text=True)
        if r.returncode != 0:
            print('  ! unar failed', os.path.basename(path), r.stderr.strip()[:120])
    elif path.lower().endswith('.fbx') or path.lower().endswith('.obj') or path.lower().endswith('.blend'):
        import shutil
        os.makedirs(dest, exist_ok=True)
        shutil.copy2(path, dest)
    with open(os.path.join(dest, '.extracted'), 'w') as f:
        f.write(os.path.basename(path) + '\n')

count = 0
for dirpath, dirnames, filenames in os.walk(SRC):
    archives = [f for f in filenames if f.lower().endswith(('.rar', '.zip'))]
    loose = [f for f in filenames if f.lower().endswith(('.fbx', '.obj', '.blend')) and len([g for g in filenames if g.lower().endswith('.fbx')]) == 1]
    if not archives and not loose:
        continue
    rel = os.path.relpath(dirpath, SRC)
    pid = pack_id(os.path.basename(dirpath))
    if pid in SKIP_IDS:
        continue
    dest = os.path.join(OUT, pid)
    if already(dest):
        continue
    print('PACK', pid, rel)
    for f in sorted(archives):
        print('  +', f)
        extract(os.path.join(dirpath, f), dest)
        count += 1
    if not archives and loose:
        extract(os.path.join(dirpath, loose[0]), dest)
        count += 1
print('archives extracted:', count)
