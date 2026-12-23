// Operates only the isolated :98 desktop fixture; never touches the user's desktop.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base='http://127.0.0.1:3098';
const browser=await chromium.launch({headless:true,executablePath:config.browserExecutable});
try {
 const context=await browser.newContext({viewport:{width:430,height:900},isMobile:true,hasTouch:true});
 await context.request.post('http://127.0.0.1:3097/api/login',{data:{token:config.token}});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'||m.type()==='warn')console.log(m.text().replace(/https?:\/\/[^ ]+/g,'[endpoint]'));});
 await page.goto(base+'/#tools');await page.locator('#desktop-screen').click();
 await page.waitForFunction(()=>document.querySelector('#remote-status')?.textContent.startsWith('实时连接'));
 await page.locator('#remote-screen').evaluate(e=>{e.scrollLeft=130;e.scrollTop=200;});
 await page.waitForFunction(()=>document.querySelector('#remote-screen canvas')?.dataset.viewportX==='130');
 const canvas=page.locator('#remote-screen canvas'),metrics=await canvas.evaluate(c=>({width:c.width,height:c.height,cssWidth:c.getBoundingClientRect().width,desktopWidth:c.dataset.desktopWidth}));
 assert.equal(metrics.desktopWidth,'3440');assert.ok(metrics.width<500);assert.ok(metrics.height<600);assert.equal(metrics.cssWidth,metrics.width);
 const pixel=()=>canvas.evaluate(c=>Array.from(c.getContext('2d').getImageData(300-Number(c.dataset.viewportX),300-Number(c.dataset.viewportY),1,1).data));
 const before=await pixel(),box=await canvas.boundingBox();await page.mouse.click(box.x+170,box.y+100);
 await page.waitForFunction(before=>{const c=document.querySelector('#remote-screen canvas'),p=c?.getContext('2d').getImageData(300-Number(c.dataset.viewportX),300-Number(c.dataset.viewportY),1,1).data;return p?.some((v,i)=>v!==before[i]);},before);
 await page.locator('#remote-fit').click();await page.waitForFunction(()=>document.querySelector('#remote-screen canvas')?.width===3440);
 await page.locator('#remote-fit').click();await page.waitForFunction(()=>document.querySelector('#remote-screen canvas')?.width<500);
 await page.setViewportSize({width:900,height:430});await page.waitForTimeout(400);assert.ok(await canvas.evaluate(c=>c.width<1200));
 await context.setOffline(true);await page.waitForFunction(()=>document.querySelector('#remote-fill')?.disabled);await context.setOffline(false);await page.waitForFunction(()=>document.querySelector('#remote-status')?.textContent.startsWith('实时连接'));
 assert.equal(errors.length,0,errors.join('\n'));await page.locator('#close-sheet').click();
 console.log('Viewport crop, actual-pixel text, desktop click mapping, zoom, rotation and reconnect passed:',metrics);
} finally {await browser.close();}
