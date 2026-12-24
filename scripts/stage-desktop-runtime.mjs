import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {desktopCorePin} from '../desktop/src/core-namespace.mjs';
import {installedRuntime} from '../desktop/src/runtime.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),run=promisify(execFile),target=process.platform+'-'+process.arch;
if(!['linux-x64','win32-x64'].includes(target))throw new Error('Unsupported desktop bundle target');
const output=path.join(root,'.state/desktop-bundle',target),stage=output+'.building';
const core=path.join(root,'.state/desktop-core-build'),build=JSON.parse(await fs.readFile(path.join(core,'build.json')));
if(build.upstream!==desktopCorePin)throw new Error('Bundled core pin mismatch');
await fs.rm(stage,{recursive:true,force:true});await fs.mkdir(path.join(stage,'adapter'),{recursive:true});
// Explicit allowlist: never copy checkout runtime state, user config, chats or secrets.
for(const directory of ['src','public','media'])await fs.cp(path.join(root,directory),path.join(stage,'adapter',directory),{recursive:true,filter:file=>!file.endsWith('.pyc')&&!file.split(path.sep).includes('__pycache__')});
for(const file of ['package.json','package-lock.json'])await fs.copyFile(path.join(root,file),path.join(stage,'adapter',file));
await fs.mkdir(path.join(stage,'adapter/scripts'),{recursive:true});
await fs.copyFile(path.join(root,'scripts/windows-desktop.ps1'),path.join(stage,'adapter/scripts/windows-desktop.ps1'));
await run(process.platform==='win32'?'npm.cmd':'npm',['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],{cwd:path.join(stage,'adapter'),timeout:180000,maxBuffer:4*1024*1024,shell:process.platform==='win32'});
const media=path.join(root,'.state/desktop-media',target,'runtime');await fs.cp(path.join(media,'python'),path.join(stage,'python'),{recursive:true,verbatimSymlinks:true});
const browser=path.join(root,'.state/desktop-browser',target),browserBuild=JSON.parse(await fs.readFile(path.join(browser,'build.json')));
if(browserBuild.target!==target||browserBuild.playwright!==JSON.parse(await fs.readFile(path.join(root,'node_modules/playwright/package.json'))).version)throw new Error('Browser runtime pin mismatch');
await fs.cp(browser,path.join(stage,'browser'),{recursive:true,verbatimSymlinks:true,filter:file=>!file.split(path.sep).some(part=>['.links','__dirlock'].includes(part))});
await fs.mkdir(path.join(stage,'network'),{recursive:true});
await fs.copyFile(path.join(root,'.state/upstream/tailscale-core/LICENSE'),path.join(stage,'network/LICENSE'));
await fs.writeFile(path.join(stage,'network/MODIFICATIONS.txt'),'Tars Agent namespaces the pinned upstream core to isolate its service, pipe and registry identity. See desktop/src/core-namespace.mjs and corePin in manifest.json.\n');
for(const entry of build.results.filter(value=>value.platform===(process.platform==='win32'?'windows':'linux'))){
 const bytes=await fs.readFile(path.join(core,entry.file));if(createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw new Error('Built network checksum mismatch');
 await fs.copyFile(path.join(core,entry.file),path.join(stage,'network',entry.file));
}
const names={server:'adapter/src/server.mjs',configuration:'adapter/src/config.mjs',media:'adapter/media/host.py',python:process.platform==='win32'?'python/python.exe':'python/bin/python3',network:'network/tars-agent-network'+(process.platform==='win32'?'.exe':'')};
if(process.platform==='win32')names.networkBridge='network/tars-agent-core-bridge.exe';
if(process.platform==='win32')names.networkDriver='network/wintun.dll';
if(process.platform==='win32'){
 const capture=path.join(root,'.state/windows-capture-runtime');
 const captureBuild=JSON.parse((await fs.readFile(path.join(capture,'build.json'),'utf8')).replace(/^\uFEFF/,''));
 const pin=JSON.parse(await fs.readFile(path.join(root,'config/windows-capture.json'),'utf8'));
 if(captureBuild.commit!==pin.commit||captureBuild.source!==pin.repository)throw new Error('Windows capture source pin mismatch');
 for(const entry of captureBuild.files){
  if(typeof entry.name!=='string'||entry.name.includes('\\')||entry.name.includes(':')||entry.name.split('/').some(part=>!part||part==='.'||part==='..'))throw new Error('Invalid capture manifest path');
  const bytes=await fs.readFile(path.join(capture,entry.name));
  if(bytes.length!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw new Error('Capture runtime checksum mismatch');
 }
 await fs.cp(capture,path.join(stage,'capture'),{recursive:true});
 names.windowsCapture='capture/winvnc.exe';names.windowsCapturePassword='capture/setpasswd.exe';
 names.windowsCaptureManifest='capture/build.json';
}
names.windowsDesktop='adapter/scripts/windows-desktop.ps1';
names.browser='browser/'+browserBuild.executable;
const components={};for(const [name,file] of Object.entries(names)){components[name]={path:file,sha256:createHash('sha256').update(await fs.readFile(path.join(stage,file))).digest('hex')}}
await fs.writeFile(path.join(stage,'manifest.json'),JSON.stringify({schema:1,stage:'acceptance-pending',platform:process.platform,architecture:process.arch,corePin:desktopCorePin,components},null,2));
await installedRuntime(stage);
const previous=output+'.previous';await fs.rm(previous,{recursive:true,force:true});try{await fs.rename(output,previous)}catch(error){if(error.code!=='ENOENT')throw error}
try{await fs.rename(stage,output)}catch(error){await fs.rename(previous,output).catch(()=>{});throw error}
await fs.rm(previous,{recursive:true,force:true});
console.log('Staged verified desktop adapter, Node dependencies, standalone media Python and namespaced network core:',target,'; not a release.');
