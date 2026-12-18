const { chromium } = require('playwright-core');
const { launch } = require('./browser.cjs');
const assert = require('node:assert/strict');
(async () => {
 const browser = await launch(chromium);
 try {
  const page = await browser.newPage(); const errors=[];
  page.on('pageerror', e=>{ errors.push(e.message); console.error('PAGE ERROR',e.message); });
  await page.goto('http://127.0.0.1:8933/index.html');
  await page.waitForFunction(()=>window.vaelwynBooted || window.vaelwynError,{}, {timeout:120000});
  await page.click('#btnSingle');
  await page.waitForFunction(()=>window.vaelwyn.state.screen==='wardrobe' && !document.getElementById('wardrobeDone').disabled);
  await page.click('#wardrobeDone'); console.log('wardrobe done');
  try { await page.waitForFunction(()=>window.vaelwynReady || window.vaelwynError,{}, {timeout:45000}); } catch (e) { console.error(await page.evaluate(()=>({error:window.vaelwynError,screen:window.vaelwyn && window.vaelwyn.state && window.vaelwyn.state.screen}))); throw e; }
  console.log('ready',await page.evaluate(()=>window.vaelwynError));
  await page.keyboard.press('g'); assert.equal(await page.locator('#grimoire.open').count(),1);
  await page.keyboard.press('e'); assert.equal(await page.locator('#bookSearch').count(),1);
  await page.keyboard.press('Escape'); await page.keyboard.press('h');
  assert.equal(await page.locator('#binds.open select').count(),5);
  await page.keyboard.press('Tab'); await page.keyboard.press('Escape');
  await page.keyboard.press('e'); assert.equal(await page.locator('#inventory.open').count(),1);
  assert.deepEqual(errors,[]); console.log('PASS: book, binds, inventory browser check');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
