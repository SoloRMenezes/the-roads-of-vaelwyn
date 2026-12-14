const assert=require('node:assert/strict'), W=require('./world.js');
for(const seed of [1,42,14281,99999]){
 const a=W.generate({seed}), b=W.generate({seed});
 assert.deepEqual(a.objects,b.objects);assert.equal(new Set(a.objects.map(o=>o.id)).size,a.objects.length);
 assert.equal(a.buildings.length,14);
 assert(a.objects.filter(o=>o.kind==='tree').length===200);
 for(const o of a.objects.filter(o=>['tree','rock','bush'].includes(o.kind))){
 assert(a.riverDist(o.x,o.z)>=10);
 assert(Math.abs(o.x)>=5&&Math.abs(o.z)>=5);
 assert(Number.isFinite(o.y));
 }
 for(let z=-128;z<=128;z+=4)assert(a.height(a.river(z),z)<-1);
 assert.equal(a.surface(a.river(0),0),'water');assert.equal(a.surface(0,0),'stone');
 const moved=W.generate({seed,overrides:{'house-01':{x:14,z:14},'house-02':{disabled:true}}});
 assert.equal(moved.buildings.length,13);assert.equal(moved.buildings.find(o=>o.id==='house-01').x,14);
}
assert.notDeepEqual(W.generate({seed:1}).objects,W.generate({seed:2}).objects);
console.log('PASS: determinism, seed variation, river channel, road/river clearance, unique IDs, overrides, spawn layout');
