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
