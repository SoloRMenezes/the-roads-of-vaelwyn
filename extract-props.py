from pathlib import Path
import zipfile,json,struct,math,os
root=Path(os.environ.get('VAELWYN_ASSET_DIR', str(Path.home()/'Desktop/The Roads of Vaelwyn')))
Path('assets').mkdir(exist_ok=True)
z=zipfile.ZipFile(root/'modular_village_collection.zip')
mtl=z.read(next(x for x in z.namelist() if x.endswith('.mtl'))).decode()
palette={}; name=''
for line in mtl.splitlines():
 a=line.split()
 if not a:continue
 if a[0]=='newmtl':name=a[1]
 if a[0]=='Kd':palette[name]=[float(v) for v in a[1:4]]
def make(source,target):
 vertices=[]; groups={}; m='default'
 for line in z.read(next(x for x in z.namelist() if x.endswith('/'+source+'.obj'))).decode().splitlines():
  a=line.split()
  if not a:continue
  if a[0]=='v':vertices.append(tuple(float(v) for v in a[1:4]))
  if a[0]=='usemtl':m=a[1]
  if a[0]=='f':
   ids=[int(v.split('/')[0]) for v in a[1:]]; ids=[i-1 if i>0 else len(vertices)+i for i in ids]
   for i in range(1,len(ids)-1):groups.setdefault(m,[]).append([ids[0],ids[i],ids[i+1]])
 lo=min(v[1] for v in vertices); cx=(min(v[0] for v in vertices)+max(v[0] for v in vertices))/2; cz=(min(v[2] for v in vertices)+max(v[2] for v in vertices))/2
 vertices=[(x-cx,y-lo,z-cz) for x,y,z in vertices]
 d={'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0}],'meshes':[{'primitives':[]}],'buffers':[],'bufferViews':[],'accessors':[],'materials':[]}
 data=bytearray()
 def accessor(values,bounds=False):
  flat=[v for p in values for v in p];raw=struct.pack('<%sf'%len(flat),*flat); vi=len(d['bufferViews']);d['bufferViews'].append({'buffer':0,'byteOffset':len(data),'byteLength':len(raw),'target':34962});data.extend(raw)
  a={'bufferView':vi,'componentType':5126,'count':len(values),'type':'VEC3'}
  if bounds:a.update(min=[min(v[i] for v in values) for i in range(3)],max=[max(v[i] for v in values) for i in range(3)])
  i=len(d['accessors']);d['accessors'].append(a);return i
 for m,triangles in groups.items():
  pos=[];norm=[]
  for t in triangles:
   a,b,c=[vertices[i] for i in t];u=[b[i]-a[i] for i in range(3)];v=[c[i]-a[i] for i in range(3)];n=(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);l=math.sqrt(sum(i*i for i in n)) or 1;n=tuple(i/l for i in n);pos.extend([a,b,c]);norm.extend([n]*3)
  mat=len(d['materials']);d['materials'].append({'name':m,'pbrMetallicRoughness':{'baseColorFactor':palette.get(m,[.5,.5,.5])+[1],'metallicFactor':0,'roughnessFactor':.9}})
  d['meshes'][0]['primitives'].append({'attributes':{'POSITION':accessor(pos,True),'NORMAL':accessor(norm)},'material':mat})
 d['buffers']=[{'byteLength':len(data)}];j=json.dumps(d,separators=(',',':')).encode();j+=b' '*(-len(j)%4)
 Path('assets',target+'.glb').write_bytes(struct.pack('<4sII',b'glTF',2,12+8+len(j)+8+len(data))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(data),b'BIN\0')+data)
 print(target,len(vertices),'vertices')
make('Prop_Well_1','well');make('Prop_Lamp_Street','lamp')
