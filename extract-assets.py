from pathlib import Path
import zipfile,json,struct,os
root=Path(os.environ.get('VAELWYN_ASSET_DIR', str(Path.home()/'Desktop/The Roads of Vaelwyn')))
out=Path('assets');out.mkdir(exist_ok=True)
packs={
'Medieval Village MegaKit[Standard].zip':['Wall_Plaster_Straight','Wall_Plaster_Door_Flat','Wall_Plaster_Window_Wide_Flat','Roof_RoundTiles_4x4','Floor_WoodDark','Floor_Brick','Floor_WoodLight','Door_4_Flat','Roof_Front_Brick4'],
'Stylized Nature MegaKit[Standard].zip':['CommonTree_1','CommonTree_2','CommonTree_3','Pine_1','Pine_2','Rock_Medium_1','Rock_Medium_2','Rock_Medium_3','Bush_Common','Bush_Common_Flowers'],
# KayKit Dungeon Pack (CC0): ruined walls, pillars, rubble and chests for ruins/abandoned sites
'KayKit_Dungeon_Pack_1.1_FREE.zip':['kk_wall_broken','kk_wall_cracked','kk_wall_half','kk_pillar','kk_column','kk_rubble_large','kk_rubble_half','kk_chest'],
}
def glb(z,path,name):
    d=json.loads(z.read(path));base=path.rsplit('/',1)[0]+'/'
    data=bytearray(); offsets=[]
    for b in d['buffers']:
        offsets.append(len(data));data.extend(z.read(base+b['uri']));data.extend(b'\0'*(-len(data)%4))
    for v in d.get('bufferViews',[]):v['byteOffset']=v.get('byteOffset',0)+offsets[v['buffer']];v['buffer']=0
    views=d.setdefault('bufferViews',[])
    for im in d.get('images',[]):
        if 'uri' not in im:continue
        raw=z.read(base+im.pop('uri'));im['bufferView']=len(views);views.append({'buffer':0,'byteOffset':len(data),'byteLength':len(raw)});data.extend(raw);data.extend(b'\0'*(-len(data)%4))
    d['buffers']=[{'byteLength':len(data)}]
    j=json.dumps(d,separators=(',',':')).encode();j+=b' '*(-len(j)%4)
    buf=struct.pack('<4sII',b'glTF',2,12+8+len(j)+8+len(data))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(data),b'BIN\0')+data
    (out/(name+'.glb')).write_bytes(buf)
for pack,names in packs.items():
    with zipfile.ZipFile(root/pack) as z:
        for name in names:
            src=name[3:] if name.startswith('kk_') else name
            path=next(p for p in z.namelist() if p.endswith('/'+src+'.gltf'));glb(z,path,name)
            print(name)
import shutil
shutil.copy2(root/'cobblestone_floor_04_diffuse.png',out/'cobblestone.png')
