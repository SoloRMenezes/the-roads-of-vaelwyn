const {chromium}=require('playwright-core');
(async()=>{
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader']});
 for (const w of [1280, 1024, 900]) {
   const p=await b.newPage({viewport:{width:w,height:800}});
   await p.goto('http://127.0.0.1:8811/index.html');
   await p.waitForFunction(()=>window.vaelwynBooted,{},{timeout:90000});
   await p.click('#enter');
   await p.waitForFunction(()=>window.vaelwynReady,{},{timeout:120000});
   await p.waitForTimeout(500);
   console.log(w, await p.evaluate(()=>{
     const r=(s)=>{const e=document.querySelector(s);if(!e)return null;const b=e.getBoundingClientRect();return [Math.round(b.left),Math.round(b.top),Math.round(b.right),Math.round(b.bottom)];};
     return JSON.stringify({vitals:r('#vitals'),bar:r('#vitals .bar'),hotbar:r('#hotbar'),where:r('#where')});
   }));
   await p.close();
 }
 await b.close();
})();
