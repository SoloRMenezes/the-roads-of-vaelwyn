(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VaelwynWorld=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t,smooth=t=>t*t*(3-2*t);
function hash(seed,x,z){let n=(seed^Math.imul(x,374761393)^Math.imul(z,668265263))>>>0;n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;}
function noise(s,x,z){const i=Math.floor(x),j=Math.floor(z),u=smooth(x-i),v=smooth(z-j);return mix(mix(hash(s,i,j),hash(s,i+1,j),u),mix(hash(s,i,j+1),hash(s,i+1,j+1),u),v);}
function rng(seed){let n=seed>>>0;return()=>{n=(n+0x6D2B79F5)|0;let t=Math.imul(n^(n>>>15),1|n);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296;};}
const defaults={seed:14281,size:256,step:2,treeCount:200,rockCount:45,houseCount:14,overrides:{}};
function generate(options={}){
 const c={...defaults,...options}; if(!Number.isInteger(c.seed)||c.size<128||c.step<=0||c.size%c.step)throw Error('Use an integer seed, size >=128 and a step dividing size.');
 const s=c.seed,half=c.size/2,rand=rng(s),scale=c.size/256;
 const river=z=>(65+12*Math.sin(z/31)+6*Math.sin(z/13+hash(s,12,2)*5))*scale;
 const roadDist=(x,z)=>Math.min(Math.abs(z),Math.abs(x),Math.abs(z-27*scale));
 const townRadius=42*scale;
 const riverDist=(x,z)=>Math.abs(x-river(z));
 function height(x,z){
  const n=7*(noise(s,x/55,z/55)-.35)+2.4*(noise(s+9,x/18,z/18)-.5)+.65*(noise(s+20,x/6,z/6)-.5);
  const town=smooth(clamp((Math.hypot(x,z)-townRadius)/25,0,1));
  const banks=smooth(clamp((riverDist(x,z)-3*scale)/(6*scale),0,1));
  const road=smooth(clamp((roadDist(x,z)-2.4*scale)/(5*scale),0,1));
  const roadInfluence=(Math.abs(z)<3*scale || Math.abs(x)<3*scale || (Math.abs(x)<townRadius && Math.abs(z-27*scale)<3*scale))?0.35:1;
  return mix(-1.6,mix(0.35,n,town)*mix(roadInfluence,1,road),banks);
 }
 const roads=[
  {id:'east-west',width:5*scale,points:[[-half,0],[half,0]],surface:'cobblestone',townOnly:false},
  {id:'north-south',width:4*scale,points:[[0,-half],[0,half]],surface:'cobblestone',townOnly:false},
  {id:'market-lane',width:3*scale,points:[[-37*scale,27*scale],[37*scale,27*scale]],surface:'cobblestone',townOnly:true}
 ];
 const objects=[], buildings=[], excluded=[];
 function add(id,kind,asset,x,z,rotation=0,sc=1){const original={id,kind,asset,x,z,y:height(x,z),rotation,scale:sc};const o=c.overrides[id];if(o?.disabled)return;const p={...original,...o};if(o&&(o.x!==undefined||o.z!==undefined)&&o.y===undefined)p.y=height(p.x,p.z);objects.push(p);return p;}
 const plots=[];for(const z of [-29,-15,15,37])for(const x of [-32,-19,19,32])plots.push([x*scale,z*scale]);
 for(let i=plots.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[plots[i],plots[j]]=[plots[j],plots[i]];}
 for(let i=0;i<Math.min(c.houseCount,plots.length);i++){
  const [x,z]=plots[i],id='house-'+String(i+1).padStart(2,'0');const p=add(id,'building','house',x,z,z>0?180:0,1);
  if(p){buildings.push({...p,width:4,depth:4,entrance:{x:p.x,z:p.z+(p.rotation===180?-2:2)}});excluded.push([p.x,p.z,5.5]);}
 }
 add('market-well','prop','well',9*scale,8*scale,0,1);
 for(let i=0;i<10;i++){let x=(i-4.5)*7*scale;add('lamp-'+i,'prop','lamp',x,4*scale,0,1);}
 const bridge={id:'river-bridge',x:river(0),z:0,y:.6,width:5*scale,length:18*scale};
 function nearRoad(x,z){return Math.abs(z)<5*scale||Math.abs(x)<5*scale||(Math.abs(x)<42*scale&&Math.abs(z-27*scale)<5*scale);}
 const used=[];
 function scatter(kind,count,assets,minDistance){for(let i=0,tries=0;i<count&&tries<count*100;tries++){
  const x=mix(-half+4,half-4,rand()),z=mix(-half+4,half-4,rand());
  if(Math.hypot(x,z)<townRadius+5||riverDist(x,z)<10*scale||nearRoad(x,z)||excluded.some(p=>Math.hypot(x-p[0],z-p[1])<p[2])||used.some(p=>Math.hypot(x-p[0],z-p[1])<minDistance))continue;
  if(kind==='tree'&&noise(s+7,x/35,z/35)<.37)continue;
  const asset=assets[Math.floor(rand()*assets.length)],p=add(kind+'-'+String(i).padStart(3,'0'),kind,asset,x,z,rand()*360,mix(.8,1.3,rand()));if(p)used.push([p.x,p.z]);i++;
 }}
 scatter('tree',c.treeCount,['CommonTree_1','CommonTree_2','CommonTree_3','Pine_1','Pine_2'],3.8);
 scatter('rock',c.rockCount,['Rock_Medium_1','Rock_Medium_2','Rock_Medium_3'],2.4);
 scatter('bush',80,['Bush_Common','Bush_Common_Flowers'],2.2);
 const riverPoints=[];for(let z=-half;z<=half;z+=c.step)riverPoints.push([river(z),z]);
 const spawn={x:-9*scale,z:-7*scale,y:height(-9*scale,-7*scale)+1.7};
 function surface(x,z){if(riverDist(x,z)<4*scale)return 'water';if(nearRoad(x,z)||Math.hypot(x,z)<12*scale)return 'stone';return 'organic';}
 return {config:c,height,river,riverDist,roadDist,surface,roads,objects,buildings,bridge,riverPoints,spawn};
}
return {generate,defaults};
});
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
var VaelwynRegion = pc.createScript('vaelwynRegion');
VaelwynRegion.attributes.add('seed',{type:'number',default:14281,precision:0});
VaelwynRegion.attributes.add('size',{type:'number',default:256,precision:0});
VaelwynRegion.attributes.add('configuration',{type:'asset',assetType:'json',description:'Optional world-config.json; overrides placements by stable ID.'});
VaelwynRegion.attributes.add('cobblestone',{type:'asset',assetType:'texture'});
VaelwynRegion.attributes.add('templateRoot',{type:'entity',description:'Disabled parent containing named model templates. Children should have exact asset names.'});
VaelwynRegion.prototype.initialize=function(){
 if(!globalThis.VaelwynWorld||!globalThis.VaelwynRenderer)throw Error('Load world.js and renderer.js before the adapter.');
 const cfg=this.configuration?.resource||{},templates={};
 if(this.templateRoot)for(const e of this.templateRoot.children)templates[e.name]=e;
 const w=VaelwynWorld.generate({...cfg,seed:this.seed,size:this.size});
 this.region=VaelwynRenderer.build(pc,this.app,this.entity,w,templates,this.cobblestone?.resource);
 if(this.region.missing.length)console.warn('Vaelwyn missing templates:',this.region.missing);
 this.on('destroy',()=>this.region?.group.destroy());
};
