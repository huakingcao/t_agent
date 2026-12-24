import {_electron as electron} from 'playwright';
import fs from 'node:fs/promises';import path from 'node:path';
import {ROOT} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Require an owned isolated desktop');
const target=JSON.parse(await fs.readFile(path.join(ROOT,'.state/isolated-desktop-target.json')));
if(target.display!==':98')throw new Error('Require isolated :98');
const state=await fs.mkdtemp(path.join(ROOT,'.state/desktop-app-poc-'));
const app=await electron.launch({executablePath:path.join(ROOT,'desktop/node_modules/electron/dist/electron'),
 args:[path.join(ROOT,'desktop'),'--architecture-prototype'],
 env:{...process.env,DISPLAY:':98',TARS_DESKTOP_TEST_STATE:state,TARS_NETWORK_CORE_BINARY:path.join(ROOT,'.state/prototype-tailscaled-linux')}});
try{
 const page=await app.firstWindow();await page.getByText('一体化电脑应用',{exact:true}).waitFor();
 await page.getByRole('button',{name:'私有组网',exact:true}).click();
 await page.getByRole('button',{name:'启动包内核心',exact:true}).click();
 await page.waitForTimeout(2000);await page.getByRole('button',{name:'读取核心状态',exact:true}).click();
 await page.getByRole('status').filter({hasText:'NeedsLogin'}).waitFor();
 await page.screenshot({path:path.join(state,'private-network.png')});
 await page.getByRole('button',{name:'停止包内核心',exact:true}).click();
 await page.getByRole('status').filter({hasText:'stopped'}).waitFor();
 console.log('Desktop prototype launched and stopped its own bundled userspace core; LocalAPI NeedsLogin returned. No node joined, no system Tailscale used.');
}catch(error){
 const page=await app.firstWindow();await page.screenshot({path:path.join(state,'failure.png')}).catch(()=>{});
 console.log('Prototype UI status:',await page.getByRole('status').textContent());throw error;
}finally{await app.close();}
