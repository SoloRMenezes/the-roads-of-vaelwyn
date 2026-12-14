(function(root){
'use strict';
const names=['Wall_Plaster_Straight','Wall_Plaster_Door_Flat','Wall_Plaster_Window_Wide_Flat','Roof_RoundTiles_4x4','Floor_WoodDark','Roof_Front_Brick4','CommonTree_1','CommonTree_2','CommonTree_3','Pine_1','Pine_2','Rock_Medium_1','Rock_Medium_2','Rock_Medium_3','Bush_Common','Bush_Common_Flowers','well','lamp'];
function material(pc,r,g,b){const m=new pc.StandardMaterial();m.diffuse.set(r,g,b);m.roughness=0.92;m.update();return m;}
function build(pc,app,parent,world,templates={},cobbleTexture=null){
 const group=new pc.Entity('Vaelwyn generated region');parent.addChild(group);
 const roots={};for(const n of ['Terrain','Roads','Buildings','Forest','Rocks and shrubs','River','Props']){roots[n]=new pc.Entity(n);group.addChild(roots[n]);}
 const mats={grass:material(pc,.42,.55,.27),dirt:material(pc,.51,.40,.26),stone:material(pc,.54,.51,.46),water:material(pc,.19,.42,.49),wood:material(pc,.37,.24,.14)};
 mats.grass.diffuseVertexColor=true;mats.grass.update();
 if(cobbleTexture){mats.stone.diffuseMap=cobbleTexture;mats.stone.update();}
 function mesh(name,root,positions,indices,uvs,mat,colors){
  const m=new pc.Mesh(app.graphicsDevice);m.setPositions(positions);m.setNormals(pc.calculateNormals(positions,indices));m.setIndices(indices);
  if(uvs)m.setUvs(0,uvs);if(colors)m.setColors32(colors);m.update();
  const e=new pc.Entity(name);e.addComponent('render',{meshInstances:[new pc.MeshInstance(m,mat,e)],castShadows:false,receiveShadows:true});root.addChild(e);return e;
 }
 function model(name,asset,parent,x,y,z,yaw=0,scale=1){
  const t=templates[asset];if(!t)return null;
  let e=typeof t==='function'?t():t.clone();e.name=name;e.enabled=true;parent.addChild(e);e.setLocalPosition(x,y,z);e.setLocalEulerAngles(0,yaw,0);e.setLocalScale(scale,scale,scale);
  for(const r of e.findComponents('render')){r.castShadows=false;r.receiveShadows=true;}return e;
 }
 const {size,step}=world.config,half=size/2,n=size/step+1;
 const pos=[],uv=[],idx=[],colors=[];
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const x=i*step-half,z=j*step-half,y=world.height(x,z);
  pos.push(x,y,z);uv.push(x/4,z/4);
  const a=Math.max(0,Math.min(1,(y+1.6)/4));const shade=.7+.3*a;
  colors.push(Math.round(180*shade),Math.round(217*shade),Math.round(137*shade),255);
 }
 for(let j=0;j<n-1;j++)for(let i=0;i<n-1;i++){const a=j*n+i;idx.push(a,a+n,a+1,a+1,a+n,a+n+1);}
 mesh('Heightfield',roots.Terrain,pos,idx,uv,mats.grass,colors);
 const plazaPos=[],plazaUV=[],plazaIdx=[],plazaN=13;
 for(let j=0;j<plazaN;j++)for(let i=0;i<plazaN;i++){const x=(i-6)*2*size/256,z=(j-6)*2*size/256;plazaPos.push(x,world.height(x,z)+.045,z);plazaUV.push(x/2,z/2);}
 for(let j=0;j<plazaN-1;j++)for(let i=0;i<plazaN-1;i++){const a=j*plazaN+i;plazaIdx.push(a,a+plazaN,a+1,a+1,a+plazaN,a+plazaN+1);}
 mesh('Cobblestone town square',roots.Roads,plazaPos,plazaIdx,plazaUV,mats.stone);
 function strip(name,root,points,width,heightFn,mat){
  const p=[],t=[],ind=[];let d=0;
  for(let i=0;i<points.length;i++){const [x,z]=points[i],a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz)||1;
   if(i)d+=Math.hypot(x-points[i-1][0],z-points[i-1][1]);
   for(const side of [-1,1]){const xx=x+side*(-dz/l)*width/2,zz=z+side*(dx/l)*width/2;p.push(xx,heightFn(xx,zz),zz);t.push(side===-1?0:width/2,d/2);}
   if(i){const k=i*2;ind.push(k-2,k-1,k,k,k-1,k+1);}
  }
  if(ind.length)mesh(name,root,p,ind,t,mat);
 }
 for(const r of world.roads){
  const [a,b]=r.points,len=Math.hypot(b[0]-a[0],b[1]-a[1]),count=Math.ceil(len/step);
  let run=[],kind=null,part=0;
  function flush(){if(run.length>1)strip(r.id+'-'+part++,roots.Roads,run,r.width,(x,z)=>world.height(x,z)+.07,kind==='stone'?mats.stone:mats.dirt);}
  for(let i=0;i<=count;i++){const f=i/count,x=a[0]+(b[0]-a[0])*f,z=a[1]+(b[1]-a[1])*f;
   const nearBridge=r.id==='east-west'&&Math.abs(x-world.bridge.x)<world.bridge.length/2;
   const k=nearBridge?'gap':Math.hypot(x,z)<43*size/256?'stone':'dirt';
   if(k!==kind){const last=run[run.length-1];flush();run=k==='gap'?[]:(kind!=='gap'&&last?[last]:[]);kind=k;}
   if(k!=='gap')run.push([x,z]);
  }flush();
 }
 strip('River water',roots.River,world.riverPoints,7*size/256,()=>-.65,mats.water);
 function box(name,root,x,y,z,sx,sy,sz,mat){
  const e=new pc.Entity(name);e.addComponent('render',{type:'box',material:mat,castShadows:false});root.addChild(e);e.setLocalPosition(x,y,z);e.setLocalScale(sx,sy,sz);return e;
 }
 const br=world.bridge;box('Bridge deck',roots.Roads,br.x,br.y-.13,br.z,br.length,.26,br.width,mats.wood);
 for(const sign of [-1,1])box('Bridge rail',roots.Roads,br.x,br.y+.55,br.z+sign*(br.width/2-.12),br.length,.18,.16,mats.wood);
 for(const b of world.buildings){
  const e=new pc.Entity(b.id);roots.Buildings.addChild(e);e.setLocalPosition(b.x,b.y,b.z);e.setLocalEulerAngles(0,b.rotation,0);e.setLocalScale(b.scale,b.scale,b.scale);
  for(const x of [-1,1])for(const z of [-1,1])model('Floor tile','Floor_WoodDark',e,x,.03,z);
  for(const x of [-1,1]){model(x===-1?'Entrance':'Front window',x===-1?'Wall_Plaster_Door_Flat':'Wall_Plaster_Window_Wide_Flat',e,x,0,2);model('Rear wall','Wall_Plaster_Straight',e,x,0,-2,180);}
  for(const z of [-1,1]){model('West wall','Wall_Plaster_Straight',e,-2,0,z,-90);model('East wall','Wall_Plaster_Window_Wide_Flat',e,2,0,z,90);}
  model('Front gable','Roof_Front_Brick4',e,0,3,2,0);model('Back gable','Roof_Front_Brick4',e,0,3,-2,180);model('Roof','Roof_RoundTiles_4x4',e,0,3,0);
 }
 const missing=new Set();
 for(const o of world.objects){
  if(o.kind==='building')continue;
  const root=o.kind==='tree'?roots.Forest:o.kind==='prop'?roots.Props:roots['Rocks and shrubs'];
  if(!model(o.id,o.asset,root,o.x,o.y,o.z,o.rotation,o.scale))missing.add(o.asset);
 }
 return {group,roots,missing:[...missing]};
}
function load(pc,app,url,type){return new Promise((ok,bad)=>app.assets.loadFromUrl(url,type,(err,asset)=>err?bad(Error(String(err))):ok(asset)));}
async function localTemplates(pc,app,base='assets/'){
 const pairs=await Promise.all(names.map(async n=>{const a=await load(pc,app,base+n+'.glb','container');return[n,()=>a.resource.instantiateRenderEntity()];}));
 const tex=await load(pc,app,base+'cobblestone.png','texture');
 return {templates:Object.fromEntries(pairs),cobble:tex.resource};
}
root.VaelwynRenderer={names,build,localTemplates};
})(globalThis);
