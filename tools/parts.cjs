const {chromium}=require('playwright-core');
(async()=>{
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader']});
 const p=await b.newPage();
 p.on('pageerror',e=>console.log('ERR',e.message));
 await p.goto('http://127.0.0.1:8811/tools/house-lab.html');
 await p.waitForFunction(()=>window.labReady,{},{timeout:60000});
 const parts = await p.evaluate(()=>window.parts());
 for(const x of parts) console.log(JSON.stringify(x));
 await b.close();
})();
