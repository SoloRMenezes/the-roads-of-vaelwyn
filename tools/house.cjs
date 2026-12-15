const {chromium}=require('playwright-core');
(async()=>{
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:require('./browser.cjs').launchArgs()});
 const p=await b.newPage({viewport:{width:1100,height:700}});
 p.on('pageerror',e=>console.log('PAGEERR',e.message));
 await p.goto('http://127.0.0.1:8811/index.html');
 await p.waitForFunction(()=>window.vaelwynBooted,{},{timeout:60000});
 await p.click('#btnSingle');
 await p.waitForFunction(()=>window.vaelwyn.state.screen==='wardrobe'||window.vaelwynReady,{},{timeout:30000});
 await p.waitForFunction(()=>!window.vaelwyn.state.raceRolling&&!document.getElementById('wardrobeDone').disabled,{},{timeout:30000});
 await p.click('#wardrobeDone');
 await p.waitForFunction(()=>window.vaelwynReady||window.vaelwynError,{},{timeout:120000});
 await p.waitForTimeout(800);
 const info = await p.evaluate(()=>{
   const s=window.vaelwyn.state;
   s.ready=false;
   const h=s.world.objects.find(o=>o.kind==='building'&&o.rotation===180)||s.world.objects.find(o=>o.kind==='building');
   const cam=s.camera;
   // stand 9m in front of the house, looking at its middle
   const rad=h.rotation*Math.PI/180;
   const fx=Math.sin(rad), fz=Math.cos(rad);
   const cx=h.x+fx*9, cz=h.z+fz*9;
   cam.setPosition(cx, h.y+2.4, cz);
   cam.lookAt(h.x, h.y+1.8, h.z);
   return {id:h.id, x:+h.x.toFixed(1), z:+h.z.toFixed(1), y:+h.y.toFixed(2), rot:h.rotation, w:h.width};
 });
 console.log(JSON.stringify(info));
 await p.waitForTimeout(600);
 await p.screenshot({path:'shots/house.png'});
 await b.close();
})();
