import {_electron as electron} from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import {ROOT} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned isolated desktop required');
const target=JSON.parse(await fs.readFile(path.join(ROOT,'.state/isolated-desktop-target.json')));if(target.display!==':98')throw new Error('Refusing user desktop');process.kill(target.pid,0);
const state=await fs.mkdtemp(path.join(ROOT,'.state/companion-ui-'));
const packaged=process.env.TARS_DESKTOP_TEST_PACKAGED==='true';
const application=await electron.launch({executablePath:path.join(ROOT,packaged?'desktop/dist/linux-unpacked/tars-agent-desktop':'desktop/node_modules/electron/dist/electron'),args:packaged?[]:[path.join(ROOT,'desktop'),'--architecture-prototype'],
 env:{...process.env,DISPLAY:':98',TARS_DESKTOP_TEST_STATE:state,TARS_DESKTOP_TEST_PORT:'3189'}});
try{
 const page=await application.firstWindow();
 const fonts=await page.evaluate(async()=>{
  await document.fonts.load('16px HkAagentCJK','工作台私有组网');
  await document.fonts.load('700 16px HkAagentCJK','电脑服务');
  return [...document.fonts].filter(f=>f.family==='HkAagentCJK').map(f=>f.status);
 });
 if(fonts.length!==2||fonts.some(status=>status!=='loaded'))throw new Error('Bundled desktop Chinese typography unavailable');
 await page.getByRole('button',{name:'服务与恢复',exact:true}).click();
 await page.getByRole('button',{name:'读取工作服务状态',exact:true}).click();await page.getByRole('status').filter({hasText:'not-prepared'}).waitFor();
 await page.getByLabel('电脑工作目录',{exact:true}).fill(state);
 await page.getByRole('button',{name:'保存工作服务配置',exact:true}).click();await page.getByRole('status').filter({hasText:'directories'}).waitFor();
 await page.getByRole('button',{name:'启动电脑工作服务',exact:true}).click();await page.getByRole('status').filter({hasText:'running'}).waitFor({timeout:20000});
 await page.getByRole('button',{name:'显示电脑配对密钥',exact:true}).click();
 const key=page.getByLabel('电脑配对密钥',{exact:true});if(await key.getAttribute('type')!=='password'||!(await key.inputValue()).match(/^[a-f0-9]{64}$/))throw new Error('Pairing field invalid');
 if((await page.getByRole('status').textContent()).match(/[a-f0-9]{64}/))throw new Error('Identity leaked into generic status');
 await page.getByRole('button',{name:'重启电脑工作服务',exact:true}).click();await page.getByRole('status').filter({hasText:'running'}).waitFor({timeout:20000});
 await page.getByRole('button',{name:'停止电脑工作服务',exact:true}).click();await page.getByRole('status').filter({hasText:'stopped'}).waitFor();
 await page.getByRole('button',{name:'开发机任务',exact:true}).click();await page.getByLabel('任务内容',{exact:true}).fill('UI validation draft only; do not dispatch');
 const overflow=await page.getByRole('button').evaluateAll(buttons=>buttons.filter(button=>button.scrollWidth>button.clientWidth+1||button.scrollHeight>button.clientHeight+1).map(button=>button.textContent));if(overflow.length)throw new Error('Button text clipping: '+overflow.join(','));
 await page.screenshot({path:path.join(state,'tasks.png')});
 await page.getByRole('button',{name:'应用更新',exact:true}).click();
 await page.getByText('等待选择发布清单',{exact:true}).waitFor();
 if(!await page.getByRole('button',{name:'安装已验证更新',exact:true}).isDisabled()||!await page.getByRole('button',{name:'取消准备',exact:true}).isDisabled())throw new Error('Update controls enabled without a verified artifact');
 await application.evaluate(({dialog})=>{globalThis.ownedPendingDialog=null;globalThis.ownedDialogCalls=0;dialog.showOpenDialog=()=>{globalThis.ownedDialogCalls++;return new Promise(resolve=>{globalThis.ownedPendingDialog=resolve})}});
 const prepareButton=page.getByRole('button',{name:'选择清单并准备',exact:true});
 await prepareButton.click();
 await page.waitForTimeout(1000); // Allow multiple actual update-status polls while the native picker stays open.
 if(!await prepareButton.isDisabled())throw new Error('Polling re-enabled a pending native file picker');
 if(await application.evaluate(()=>globalThis.ownedDialogCalls)!==1)throw new Error('Duplicate native file picker opened');
 await application.evaluate(()=>{globalThis.ownedPendingDialog({canceled:true,filePaths:[]});globalThis.ownedPendingDialog=null});
 await page.getByRole('status').filter({hasText:'cancelled'}).waitFor();
 await prepareButton.waitFor({state:'visible'});
 await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(button=>button.textContent==='选择清单并准备').disabled);
 if(!await page.getByRole('button',{name:'安装已验证更新',exact:true}).isDisabled())throw new Error('Picker cancellation enabled an unavailable installation');
 await application.evaluate(({dialog})=>{dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]})});
 await page.getByRole('button',{name:'选择清单并准备',exact:true}).click();
 await page.getByRole('status').filter({hasText:'cancelled'}).waitFor();
 await page.getByText('等待选择发布清单',{exact:true}).waitFor();
 for(const width of [1180,800,620]){
  await page.setViewportSize({width,height:820});
  const sizes=await page.locator('.actions button').evaluateAll(buttons=>buttons.map(button=>({width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height,clipped:button.scrollWidth>button.clientWidth+1||button.scrollHeight>button.clientHeight+1})));
  if(sizes.some(value=>value.clipped)||new Set(sizes.map(value=>Math.round(value.width))).size!==1||new Set(sizes.map(value=>Math.round(value.height))).size!==1)throw new Error('Update controls differ in size or clip at '+width);
  await page.screenshot({path:path.join(state,'updates-'+width+'.png')});
 }
 await page.setViewportSize({width:1180,height:820});

 if(packaged){
  await page.getByRole('button',{name:'私有组网',exact:true}).click();
  await page.getByRole('button',{name:'启动包内核心',exact:true}).click();await page.getByRole('status').filter({hasText:'running'}).waitFor({timeout:20000});
  await page.getByRole('button',{name:'读取核心状态',exact:true}).click();await page.getByRole('status').filter({hasText:'NeedsLogin'}).waitFor({timeout:20000});
  await page.getByRole('button',{name:'停止包内核心',exact:true}).click();await page.getByRole('status').filter({hasText:'stopped'}).waitFor();
 }
 console.log('Companion native host IPC start/configure/identity/restart/stop and actual desktop UI passed. Packaged:',packaged,'. No task created, no network node joined; installer/platform capture acceptance remains pending.');
}catch(error){const page=await application.firstWindow().catch(()=>null);if(page)await fs.writeFile(path.join(state,'failure.txt'),await page.getByRole('status').textContent().catch(()=>''),{mode:0o600});throw error}finally{await application.close();}
