// Real private-network HTTP tests. Desktop rendering/input tests use isolated Xvfb instead.
import assert from 'node:assert/strict';import {chromium} from 'playwright';import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base='https://tars-system-product-name.tail83106a.ts.net';
const browser=await chromium.launch({headless:true,executablePath:config.browserExecutable,proxy:{server:'http://127.0.0.1:3099'}});
try {
  const context=await browser.newContext({viewport:{width:430,height:900},isMobile:true,hasTouch:true});
  assert.equal((await context.request.post(base+'/api/login',{headers:{Connection:'keep-alive'},data:{token:config.token}})).status(),200);
  const page=await context.newPage();await page.goto(base);await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');
  console.log('Tailnet HTTPS paired via cellular proxy');await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'}).catch(()=>{});
  await context.setOffline(false);await page.goto(base);await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');
  assert.equal(await page.locator('#pair-form').count(),0);console.log('Offline/reconnect preserved pairing');
  await page.evaluate(()=>document.querySelector('[data-page=sessions]').click());await page.locator('#refresh-sessions').waitFor();
  await page.evaluate(()=>document.querySelector('[data-page=files]').click());await page.locator('#file-directory').waitFor();
  console.log('Session catalog and file UI remain usable after network recovery');
}finally{await browser.close();}
