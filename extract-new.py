"""Extract the approved props from 'New Assets to Check Out/' into assets/*.glb.

Source archives are only read, never modified. Only packs with a licence that
allows commercial use are listed here (see docs/new-assets-audit.md):

  50 Medieval Props      CC0 1.0                  Agent On Air
  Medieval Market Props  CC BY 4.0 (page only)    "3D Models by Danny - https://typetreestudio.com"
  Interior               approved (zappypixel)
  Shared World Props     approved (Bitwise Gaming)
  Staffs & Wands Sample  approved (StationSupply)
  Fantasy Staffs         approved

Mythforge Arsenal, Japanese Weapons (unverified) and Mega Vegetables Mobile
(non-commercial) are deliberately NOT used.

Each GLB is rewritten so its pivot sits at the bottom centre (x = z = 0, y = 0)
and, where the source is not in real-world metres, uniformly scaled to a
sensible in-world size. Run: python3 extract-new.py
"""
from pathlib import Path
import json
import math
import struct
import zipfile

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'New Assets to Check Out'
OUT = ROOT / 'assets'

P_50 = '50 Medieval Props/Medieval_50_GLB.zip'
P_MARKET = 'Medieval Market Props/GLB.zip'
P_INTERIOR = 'Interior/interior__free__zappypixel.zip'
P_SHARED = 'Shared World Props/SharedWorldProps.zip'
P_STAFFS = 'Staffs and Wands Sample/StationSupply_LowPoly_Staffs_and_Wands_FREE_SAMPLE.zip'
P_FSTAFFS = 'Fantasy Staffs/LowPoly_Fantasy_Staffs_GLB_v1.zip'
P_SIEGE = 'Siege Blocks/NinefoldForge_SiegeBlocks_v1.1.6.zip'
P_PIRATE = 'Stylized Pirate Props/StylizedPirateProps_Free_v1.0.zip'

# out name, zip, path inside zip, sizing: ('w', metres) = widest horizontal
# extent, ('h', metres) = height, or None to keep the authored scale.
ENTRIES = [
    # 50 Medieval Props: authored inside a centred ~1-unit box -> scale to metres
    ('stall',       P_50, 'Medieval_50/glb/Medieval_27_MarketStall.glb', ('w', 3.6)),
    ('basket',      P_50, 'Medieval_50/glb/Medieval_36_AppleBasket.glb', ('w', 0.85)),
    ('haybale',     P_50, 'Medieval_50/glb/Medieval_25_HayBale.glb',     ('w', 1.15)),
    ('sack',        P_50, 'Medieval_50/glb/Medieval_34_Sack.glb',        ('w', 0.8)),
    ('cauldron',    P_50, 'Medieval_50/glb/Medieval_32_Cauldron.glb',    ('w', 0.9)),
    ('firewood',    P_50, 'Medieval_50/glb/Medieval_33_Firewood.glb',    ('w', 1.1)),
    ('signpost',    P_50, 'Medieval_50/glb/Medieval_42_Signpost.glb',    ('h', 2.4)),
    # Medieval Market Props: already in metres and bottom-anchored
    ('stall_small', P_MARKET, 'GLB/props_marketstall_A.glb', None),
    ('crate',       P_MARKET, 'GLB/props_applecrate_A.glb',  None),
    ('mktable',     P_MARKET, 'GLB/props_marketTable.glb',   None),
    # Interior: tiny palette models (upright via a +90deg X node rotation)
    ('itable',      P_INTERIOR, 'GLB format free/table.01.glb', ('w', 2.0)),
    ('shelf',       P_INTERIOR, 'GLB format free/shelf.01.glb', ('w', 1.1)),
    ('pot',         P_INTERIOR, 'GLB format free/pot.03.glb',   ('h', 0.45)),
    # Shared World Props: real-world metres, bottom-centre pivots, light LODs
    ('barrel',      P_SHARED, 'SharedWorldProps/glb/barrel_lod1.glb',    None),
    ('noticeboard', P_SHARED, 'SharedWorldProps/glb/notice_board.glb',   None),
    ('waypoint',    P_SHARED, 'SharedWorldProps/glb/standing_stones.glb', None),
    # 50 Medieval Props: interior furniture (graded against the 2.08 m traveller)
    ('bed',         P_50, 'Medieval_50/glb/Medieval_17_Bed.glb',         ('w', 1.9)),
    ('wardrobe',    P_50, 'Medieval_50/glb/Medieval_18_Wardrobe.glb',    ('h', 2.1)),
    ('bookshelf',   P_50, 'Medieval_50/glb/Medieval_19_Bookshelf.glb',   ('h', 1.8)),
    ('table',       P_50, 'Medieval_50/glb/Medieval_13_Table.glb',       ('h', 0.78)),
    ('bench',       P_50, 'Medieval_50/glb/Medieval_14_Bench.glb',       ('w', 1.25)),
    ('stool',       P_50, 'Medieval_50/glb/Medieval_15_Stool.glb',       ('h', 0.5)),
    ('chair',       P_50, 'Medieval_50/glb/Medieval_16_Chair.glb',       ('h', 1.0)),
    ('walltorch',   P_50, 'Medieval_50/glb/Medieval_29_WallTorch.glb',   ('h', 0.62)),
    ('candelabra',  P_50, 'Medieval_50/glb/Medieval_30_Candelabra.glb',  ('h', 1.2)),
    ('chandelier',  P_50, 'Medieval_50/glb/Medieval_31_Chandelier.glb',  ('h', 0.8)),
    ('anvil',       P_50, 'Medieval_50/glb/Medieval_20_Anvil.glb',       ('h', 0.85)),
    ('grindstone',  P_50, 'Medieval_50/glb/Medieval_21_Grindstone.glb',  ('h', 1.0)),
    ('ladder',      P_50, 'Medieval_50/glb/Medieval_49_Ladder.glb',      ('h', 2.4)),
    ('bucket',      P_50, 'Medieval_50/glb/Medieval_35_Bucket.glb',      ('h', 0.42)),
    ('weaponrack',  P_50, 'Medieval_50/glb/Medieval_11_WeaponRack.glb',  ('h', 1.7)),
    ('banner',      P_50, 'Medieval_50/glb/Medieval_12_Banner.glb',      ('h', 1.5)),
    # Shared World Props (Bitwise Gaming): LOD1 buildings and village dressing
    ('sw_cottage',  P_SHARED, 'SharedWorldProps/glb/cottage_lod1.glb',        None),
    ('sw_barn',     P_SHARED, 'SharedWorldProps/glb/barn_lod1.glb',           None),
    ('sw_windmill', P_SHARED, 'SharedWorldProps/glb/windmill_lod1.glb',       None),
    ('sw_watchtower', P_SHARED, 'SharedWorldProps/glb/watchtower_lod1.glb',   None),
    ('sw_chapel',   P_SHARED, 'SharedWorldProps/glb/ruined_chapel_lod1.glb',  None),
    ('sw_shrine',   P_SHARED, 'SharedWorldProps/glb/shrine_altar_lod1.glb',   None),
    ('sw_market',   P_SHARED, 'SharedWorldProps/glb/market_stall_lod1.glb',   None),
    ('sw_tent',     P_SHARED, 'SharedWorldProps/glb/fair_tent_lod1.glb',      None),
    ('sw_fence',    P_SHARED, 'SharedWorldProps/glb/fence_kit_lod1.glb',      None),
    ('sw_bench',    P_SHARED, 'SharedWorldProps/glb/bench_lod1.glb',          None),
    ('sw_cart',     P_SHARED, 'SharedWorldProps/glb/horse_cart_lod1.glb',     None),
    ('sw_wheelbarrow', P_SHARED, 'SharedWorldProps/glb/wheelbarrow_lod1.glb', None),
    ('sw_hay',      P_SHARED, 'SharedWorldProps/glb/hay_bales_lod1.glb',      None),
    ('sw_scarecrow', P_SHARED, 'SharedWorldProps/glb/scarecrow_lod1.glb',     None),
    ('sw_trough',   P_SHARED, 'SharedWorldProps/glb/water_trough_lod1.glb',   None),
    ('sw_coop',     P_SHARED, 'SharedWorldProps/glb/chicken_coop_lod1.glb',   None),
    ('sw_dummy',    P_SHARED, 'SharedWorldProps/glb/training_dummy_lod1.glb', None),
    ('sw_rowboat',  P_SHARED, 'SharedWorldProps/glb/rowboat_lod1.glb',        None),
    ('sw_bridge',   P_SHARED, 'SharedWorldProps/glb/wooden_bridge_lod1.glb',  None),
    ('sw_hedge',    P_SHARED, 'SharedWorldProps/glb/hedge_lod1.glb',            ('w', 2.2)),
    # Siege Blocks (Ninefold Forge): town/city gate emplacement and shot/bricks
    ('siege_launcher', P_SIEGE, 'NinefoldForge_SiegeBlocks_v1.1.6/models/launcher_LOD1.glb', ('h', 1.65)),
    ('siege_ball',     P_SIEGE, 'NinefoldForge_SiegeBlocks_v1.1.6/models/ball.glb',        ('w', 0.52)),
    ('siege_brick',    P_SIEGE, 'NinefoldForge_SiegeBlocks_v1.1.6/models/brick_full.glb',  ('w', 0.52)),
    # Stylized Pirate Props (Nickben12): coastal quay/harbour dressing, inn table
    ('harbour_plank',  P_PIRATE, 'StylizedPirateProps_Free/GLB/Dock_Planks_2m_01.glb', None),
    ('harbour_post',   P_PIRATE, 'StylizedPirateProps_Free/GLB/Dock_Post_01.glb',      None),
    ('harbour_anchor', P_PIRATE, 'StylizedPirateProps_Free/GLB/Anchor_01.glb',        None),
    ('harbour_rope',   P_PIRATE, 'StylizedPirateProps_Free/GLB/Rope_Coil_01.glb',     None),
    ('harbour_cannon', P_PIRATE, 'StylizedPirateProps_Free/GLB/Cannon_01.glb',        None),
    ('harbour_flag',   P_PIRATE, 'StylizedPirateProps_Free/GLB/Pirate_Flag_01.glb',   None),
    ('harbour_chest',  P_PIRATE, 'StylizedPirateProps_Free/GLB/Treasure_Chest_01.glb', None),
    ('harbour_rum',    P_PIRATE, 'StylizedPirateProps_Free/GLB/Rum_Bottles_01.glb',   None),
]


# Held weapons from the approved new packs. They keep their authored pivots
# (grip or shaft bottom) and real-world scale; src/progression.js WEAPON_FIT
# holds each one's source length, target length and grip offset.
WEAPON_ENTRIES = [
    ('staff_crystal',  P_STAFFS,  'Staffs_and_Wands_FREE_SAMPLE/models/glb/staff_crystal.glb'),
    ('wand_wooden',    P_STAFFS,  'Staffs_and_Wands_FREE_SAMPLE/models/glb/wand_wooden.glb'),
    ('staff_oak',      P_FSTAFFS, 'LowPoly_Fantasy_Staffs/GLB/01_Apprentice_Oak_Staff.glb'),
    ('staff_archmage', P_FSTAFFS, 'LowPoly_Fantasy_Staffs/GLB/10_Archmage_Grand_Staff.glb'),
    ('staff_ember',    P_FSTAFFS, 'LowPoly_Fantasy_Staffs/GLB/11_Ember_Torch_Staff.glb'),
    ('staff_frost',    P_FSTAFFS, 'LowPoly_Fantasy_Staffs/GLB/15_Frostbite_Shard_Staff.glb'),
    ('staff_willow',   P_FSTAFFS, 'LowPoly_Fantasy_Staffs/GLB/22_Sprouting_Willow_Staff.glb'),
    ('staff_wraith',   P_FSTAFFS, 'LowPoly_Fantasy_Staffs/GLB/32_Wraith_Cowl_Staff.glb'),
    ('staff_cleric',   P_FSTAFFS, 'LowPoly_Fantasy_Staffs/GLB/41_Cleric_Cross_Staff.glb'),
]


def process_weapon(name, zp, inner):
    with zipfile.ZipFile(SRC / zp) as z:
        raw = z.read(inner)
    doc, _ = read_glb(raw)
    lo, hi, tris = world_bounds(doc)
    w, h, d = hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]
    if len(doc.get('skins', [])) or len(doc.get('animations', [])):
        raise ValueError(name + ': rigged weapon is not expected')
    out_dir = OUT / 'weapons'
    out_dir.mkdir(exist_ok=True)
    (out_dir / (name + '.glb')).write_bytes(raw)
    print('%-14s %5.2f x %5.2f x %5.2f m  %5d tris  %6.0f KB' %
          (name, w, h, d, tris, len(raw) / 1024))


def read_glb(raw):
    magic, version, total = struct.unpack('<4sII', raw[:12])
    if magic != b'glTF' or version != 2:
        raise ValueError('not a glTF 2 binary')
    doc = None
    binchunk = b''
    off = 12
    while off < total:
        clen, ctype = struct.unpack('<I4s', raw[off:off + 8])
        body = raw[off + 8:off + 8 + clen]
        if ctype == b'JSON':
            doc = json.loads(body)
        elif ctype == b'BIN\0':
            binchunk = body
        off += 8 + clen
    if doc is None:
        raise ValueError('missing JSON chunk')
    return doc, binchunk


def write_glb(doc, binchunk):
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    binchunk = bytes(binchunk) + b'\0' * (-len(binchunk) % 4)
    total = 12 + 8 + len(js) + (8 + len(binchunk) if binchunk else 0)
    out = struct.pack('<4sII', b'glTF', 2, total)
    out += struct.pack('<I4s', len(js), b'JSON') + js
    if binchunk:
        out += struct.pack('<I4s', len(binchunk), b'BIN\0') + binchunk
    return out


def mat_mul(a, b):
    return [sum(a[r * 4 + k] * b[k * 4 + c] for k in range(4)) for r in range(4) for c in range(4)]


def node_matrix(n):
    if 'matrix' in n:
        m = n['matrix']
        return [m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14], m[3], m[7], m[11], m[15]]
    t = n.get('translation', [0, 0, 0])
    q = n.get('rotation', [0, 0, 0, 1])
    s = n.get('scale', [1, 1, 1])
    x, y, z, w = q
    r = [
        1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
        2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
        2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
    ]
    return [
        r[0] * s[0], r[1] * s[1], r[2] * s[2], t[0],
        r[3] * s[0], r[4] * s[1], r[5] * s[2], t[1],
        r[6] * s[0], r[7] * s[1], r[8] * s[2], t[2],
        0, 0, 0, 1,
    ]


def apply(m, p):
    return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
            m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
            m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]]


def world_bounds(doc):
    lo = [1e9, 1e9, 1e9]
    hi = [-1e9, -1e9, -1e9]
    tris = 0
    ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    nodes = doc.get('nodes', [])

    def visit(idx, parent):
        nonlocal tris
        n = nodes[idx]
        m = mat_mul(parent, node_matrix(n))
        if 'mesh' in n:
            for p in doc['meshes'][n['mesh']].get('primitives', []):
                a = doc['accessors'][p['attributes']['POSITION']]
                if 'min' in a and 'max' in a:
                    for cx in (a['min'][0], a['max'][0]):
                        for cy in (a['min'][1], a['max'][1]):
                            for cz in (a['min'][2], a['max'][2]):
                                q = apply(m, [cx, cy, cz])
                                for k in range(3):
                                    lo[k] = min(lo[k], q[k])
                                    hi[k] = max(hi[k], q[k])
                if 'indices' in p:
                    tris += doc['accessors'][p['indices']]['count'] // 3
                else:
                    tris += a['count'] // 3
        for c in n.get('children', []):
            visit(c, m)

    scene = doc['scenes'][doc.get('scene', 0)]
    for r in scene['nodes']:
        visit(r, ident)
    return lo, hi, tris


def process(name, zp, inner, sizing):
    with zipfile.ZipFile(SRC / zp) as z:
        raw = z.read(inner)
    doc, binchunk = read_glb(raw)
    lo, hi, tris = world_bounds(doc)
    w, h, d = hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]
    if sizing is None:
        s = 1.0
    elif sizing[0] == 'w':
        s = sizing[1] / max(w, d)
    else:
        s = sizing[1] / max(h, 1e-6)
    cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
    wrap_index = len(doc['nodes'])
    doc['nodes'].append({
        'name': name,
        'translation': [-s * cx, -s * lo[1], -s * cz],
        'scale': [s, s, s],
        'children': list(doc['scenes'][doc.get('scene', 0)]['nodes']),
    })
    doc['scenes'][doc.get('scene', 0)]['nodes'] = [wrap_index]
    out_bytes = write_glb(doc, binchunk)

    # verify the rewritten file: bounds should now start at y = 0, centred in x/z
    chk, _ = read_glb(out_bytes)
    lo2, hi2, tris2 = world_bounds(chk)
    w2, h2, d2 = hi2[0] - lo2[0], hi2[1] - lo2[1], hi2[2] - lo2[2]
    assert abs(lo2[1]) < 0.01, (name, 'not bottom anchored', lo2)
    assert abs((lo2[0] + hi2[0]) / 2) < 0.01 and abs((lo2[2] + hi2[2]) / 2) < 0.01, (name, 'not centred', lo2, hi2)
    (OUT / (name + '.glb')).write_bytes(out_bytes)
    print('%-12s %6.2f x %5.2f x %5.2f m  %5d tris  scale %.3f  %6.0f KB' %
          (name, w2, h2, d2, tris2, s, len(out_bytes) / 1024))


def main():
    OUT.mkdir(exist_ok=True)
    # keep the licence records next to the extracted assets (assets/ is git-ignored)
    for zp, inner, dest in [
        (P_50, 'Medieval_50/LICENSE.txt', 'LICENSE-50-medieval-props.txt'),
        (P_50, 'Medieval_50/README.txt', 'README-50-medieval-props.txt'),
        (P_INTERIOR, 'license.txt', 'LICENSE-interior.txt'),
        (P_SHARED, 'SharedWorldProps/LICENSE.txt', 'LICENSE-shared-world-props.txt'),
        (P_STAFFS, 'Staffs_and_Wands_FREE_SAMPLE/LICENSE.txt', 'LICENSE-staffs-and-wands-sample.txt'),
        (P_FSTAFFS, 'LowPoly_Fantasy_Staffs/LICENSE.txt', 'LICENSE-fantasy-staffs.txt'),
        (P_SIEGE, 'NinefoldForge_SiegeBlocks_v1.1.6/LICENSE.md', 'LICENSE-siege-blocks.txt'),
        (P_PIRATE, 'StylizedPirateProps_Free/LICENSE.txt', 'LICENSE-stylized-pirate-props.txt'),
    ]:
        try:
            with zipfile.ZipFile(SRC / zp) as z:
                (OUT / dest).write_bytes(z.read(inner))
        except KeyError:
            pass
    (OUT / 'LICENSE-medieval-market-props.txt').write_text(
        'Medieval Market Props - https://typetree.itch.io/medieval-props-minipack-4-market-props\n'
        'Licence (from the itch.io page, 2026-12-15): CC BY 4.0 (Creative Commons Attribution 4.0 International).\n'
        'Credit: "3D Models by Danny - https://typetreestudio.com"\n'
        'The archive itself contains no licence file; this record is kept alongside the extracted assets.\n')
    for name, zp, inner, sizing in ENTRIES:
        process(name, zp, inner, sizing)
    for name, zp, inner in WEAPON_ENTRIES:
        process_weapon(name, zp, inner)


if __name__ == '__main__':
    main()
