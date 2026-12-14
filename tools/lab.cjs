const {chromium}=require('playwright-core');
(async()=>{
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader']});
 const p=await b.newPage({viewport:{width:1000,height:640}});
 p.on('pageerror',e=>console.log('PAGEERR',e.message));
 p.on('console',m=>{if(m.type()==='error')console.log('C',m.text().slice(0,200))});
 await p.goto('http://127.0.0.1:8811/tools/house-lab.html');
 await p.waitForFunction(()=>window.labReady,{},{timeout:60000});
 if(await p.evaluate(()=>window.labErr)) { console.log('ERR',await p.evaluate(()=>window.labErr)); process.exit(1); }
 for(let i=0;i<4;i++){
   await p.evaluate(i=>window.shoot(i),i);
   await p.waitForTimeout(250);
   await p.screenshot({path:'shots/lab-'+i+'.png'});
 }
 console.log('ok');
 await b.close();
})();
