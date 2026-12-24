import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {installedRuntime} from '../desktop/src/runtime.mjs';
import {WorkstationHost} from '../desktop/src/workstation.mjs';
import {MediaHost} from '../src/media-host.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned runtime test required');
const root=process.cwd(),headless=process.env.TARS_TEST_HEADLESS_RUNTIME==='true';
if(headless){if(process.env.GITHUB_ACTIONS!=='true')throw new Error('Headless runtime checks require owned CI runner')}
else{
 if(process.platform!=='linux')throw new Error('Interactive runtime test requires owned Linux display');
 const target=JSON.parse(await fs.readFile(path.join(root,'.state/isolated-desktop-target.json')));
 if(target.display!==':98')throw new Error('Refusing user desktop');process.kill(target.pid,0);
}
const runtime=await installedRuntime(path.join(root,'.state/desktop-bundle',process.platform+'-'+process.arch));
const {BrowserTools}=await import(pathToFileURL(path.join(runtime.root,'src/browser.mjs')));
const {DesktopTools}=await import(pathToFileURL(path.join(runtime.root,'src/desktop.mjs')));
const state=await fs.mkdtemp(path.join(root,'.state/installed-runtime-test-')),run=promisify(execFile);
const listener=net.createServer();await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const host=new WorkstationHost({root:runtime.root,stateDirectory:state,port,runtimeDefaults:{mediaPython:runtime.python,mediaDirectory:runtime.mediaDirectory,browserExecutable:runtime.browser,windowsCaptureDirectory:runtime.windowsCaptureDirectory}});
const fixture=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Owned packaged browser</title><h1>PACKAGED_BROWSER_RUNTIME_OK</h1>')});
let media,browser;
try{
 await host.prepare();await host.configure({directory:state,display:process.platform==='win32'?'windows':':98'});await host.start();
 if((await host.request('GET','api/health')).ok!==true)throw new Error('Staged adapter not ready');
 const receipt=await host.request('GET','api/tasks/receipt?requestId=installed-runtime-readonly');if(receipt.found)throw new Error('Fresh runtime leaked task state');
 await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
 browser=new BrowserTools({...host.config,state,desktopDisplay:null,browserCdpUrl:null});
 const tab=await browser.call('open',{url:`http://127.0.0.1:${fixture.address().port}/`}),snapshot=await browser.call('read',{tab:tab.tab});
 if(!snapshot.snapshot.includes('PACKAGED_BROWSER_RUNTIME_OK'))throw new Error('Bundled Chromium did not render actual owned page');
 const browserShot=await browser.call('screenshot',{tab:tab.tab});if(browserShot.image.subarray(1,4).toString()!=='PNG')throw new Error('Bundled Chromium screenshot invalid');
 media=new MediaHost({...host.config,mediaTestIsolated:!headless});await media.start();const health=await media.request('/health',undefined,2000);if(health.ok!==true)throw new Error('Bundled media worker not ready');
 await run(runtime.python,['-I','-c',"import runpy,sys; root=sys.argv[1]; sys.path.insert(0,root); sys.argv=[root+'/test_negotiation.py']; runpy.run_path(sys.argv[0],run_name='__main__')",runtime.mediaDirectory],{env:{...process.env,PYTHONNOUSERSITE:'1',PYTHONPATH:'',PYTHONHOME:''},timeout:30000});
 let pixels=null;
 if(!headless){
  const capture=await run(runtime.python,['-I','-c','import mss,json; s=mss.mss(); p=s.grab(s.monitors[1]); print(json.dumps({"width":p.width,"height":p.height,"bytes":len(p.bgra)}))'],{env:{...process.env,DISPLAY:':98',PYTHONNOUSERSITE:'1',PYTHONPATH:'',PYTHONHOME:''},timeout:15000});
  pixels=JSON.parse(capture.stdout);if(pixels.width<100||pixels.height<100||pixels.bytes!==pixels.width*pixels.height*4)throw new Error('Standalone capture invalid');
  const screenshot=await new DesktopTools(host.config).call('screenshot');
  if(screenshot.mime!=='image/png'||screenshot.image.subarray(1,4).toString()!=='PNG')throw new Error('Bundled desktop tool screenshot failed');
 }
 await fs.writeFile(path.join(root,'.state/staged-runtime-result.json'),JSON.stringify({platform:process.platform,headless,adapter:true,privateFreshState:true,systemPythonUsed:false,systemBrowserUsed:false,bundledBrowserSnapshot:true,bundledMediaHealth:true,ownedCapture:pixels,stage:'acceptance-pending'},null,2));
 console.log('Staged adapter and bundled standalone media worker passed; headless:',headless,'. Actual capture:',pixels!==null,'. No system Python, model task or private network login used. Interactive platform acceptance remains separate.');
}finally{await browser?.close();fixture.closeAllConnections();await new Promise(resolve=>fixture.close(resolve));await media?.close();await host.stop();await fs.rm(state,{recursive:true,force:true})}
