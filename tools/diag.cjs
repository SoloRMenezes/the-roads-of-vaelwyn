const {chromium}=require('playwright-core');
(async()=>{
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:require('./browser.cjs').launchArgs()});
 const p=await b.newPage({viewport:{width:1000,height:700}});
 p.on('pageerror',e=>console.log('PAGEERR',e.message));
 p.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log('C',m.text().slice(0,200))});
 await p.goto('http://127.0.0.1:8811/index.html');
 await p.waitForFunction(()=>window.vaelwynBooted,{},{timeout:60000});
 await p.click('#btnSingle');
 await p.waitForFunction(()=>window.vaelwyn.state.screen==='wardrobe'||window.vaelwynReady,{},{timeout:30000});
 await p.waitForFunction(()=>!window.vaelwyn.state.raceRolling&&!document.getElementById('wardrobeDone').disabled,{},{timeout:30000});
 await p.click('#wardrobeDone');
 await p.waitForFunction(()=>window.vaelwynReady||window.vaelwynError,{},{timeout:120000});
 await p.waitForTimeout(800);
 console.log(await p.evaluate(()=>{
   const s=window.vaelwyn.state, r=s.render;
   const veg=r.veg.group;
   const kids=veg.children.map(c=>{
     const mi=c.render&&c.render.meshInstances[0];
     return {n:c.name, verts: mi&&mi.mesh.vertexBuffer? mi.mesh.vertexBuffer.numVertices:0, enabled:c.enabled, visible: mi? mi.visible:null};
   });
   return JSON.stringify({
     batches: r.veg.stats||{batches:r.veg.meshes,instances:r.veg.instances},
     vegChildren: kids.length,
     sample: kids.slice(0,4),
     totalVerts: kids.reduce((a,k)=>a+k.verts,0),
     buildings: r.buildings.children.length,
     props: r.props.group.children.length
   },null,1);
 }));
 await b.close();
})();
