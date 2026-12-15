const {chromium}=require('playwright-core');
(async()=>{
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:require('./browser.cjs').launchArgs()});
 const p=await b.newPage({viewport:{width:1280,height:800}});
 p.on('pageerror',e=>console.log('PAGEERR',e.message));
 await p.goto('http://127.0.0.1:8811/index.html');
 await p.waitForFunction(()=>window.vaelwynBooted,{},{timeout:60000});
 await p.click('#btnSingle');
 await p.waitForFunction(()=>window.vaelwyn.state.screen==='wardrobe'||window.vaelwynReady,{},{timeout:30000});
 await p.waitForFunction(()=>!window.vaelwyn.state.raceRolling&&!document.getElementById('wardrobeDone').disabled,{},{timeout:30000});
 await p.click('#wardrobeDone');
 await p.waitForFunction(()=>window.vaelwynReady||window.vaelwynError,{},{timeout:120000});
 await p.waitForTimeout(1200);
 console.log(await p.evaluate(()=>{
   const s=window.vaelwyn.state;
   const c={};
   for(const o of s.world.objects) c[o.kind]=(c[o.kind]||0)+1;
   return JSON.stringify({counts:c, drawCalls:s.app.stats.drawCalls, tris:s.app.stats.triangles});
 }));
 // aerial: detach camera from player, put it above
 await p.evaluate(()=>{
   const s=window.vaelwyn.state;
   s.ready=false;
   const cam=s.camera;
   cam.setPosition(-30,120,140); cam.lookAt(0,0,0);
   s.render.update(0);
 });
 await p.waitForTimeout(600);
 await p.screenshot({path:'shots/aerial.png'});
 // close-up of town
 await p.evaluate(()=>{
   const s=window.vaelwyn.state;
   s.camera.setPosition(40,26,46); s.camera.lookAt(0,3,0);
 });
 await p.waitForTimeout(600);
 await p.screenshot({path:'shots/aerial-town.png'});
 await b.close();
})();
