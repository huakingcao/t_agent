import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

// Updates must carry the same runtime and uninstaller as the accepted Setup.
// Replacing Program Files with a bare win-unpacked archive loses its uninstaller.
const run=promisify(execFile);
const [setupInput,zipOutput]=process.argv.slice(2);
if(!setupInput||!zipOutput||process.argv.length!==4)throw new Error('Usage: node scripts/package-windows-update.mjs Setup.exe update.zip');
const setup=path.resolve(setupInput),output=path.resolve(zipOutput);
const item=await fs.lstat(setup);
if(!item.isFile()||item.isSymbolicLink()||item.size<1||item.size>1024*1024*1024||!setup.endsWith('-Setup.exe')||!output.endsWith('.zip'))throw new Error('Invalid Windows update package paths');
await fs.mkdir(path.dirname(output),{recursive:true});
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'hkaagent-update-package-'));
const seven=process.env.TARS_7ZIP||(process.platform==='win32'?String.raw`C:\Program Files\7-Zip\7z.exe`:'7z');
const command=async(args,cwd=temporary)=>run(seven,args,{cwd,timeout:600000,maxBuffer:1024*1024});
try{
 const unpack=path.join(temporary,'setup'),runtime=path.join(temporary,'runtime');
 await command(['x','-y',setup,'$PLUGINSDIR/app-64.7z','$R0/Uninstall tars-agent-desktop.exe','-o'+unpack]);
 await command(['x','-y',path.join(unpack,'$PLUGINSDIR','app-64.7z'),'-o'+runtime]);
 const uninstaller='Uninstall tars-agent-desktop.exe';
 await fs.copyFile(path.join(unpack,'$R0',uninstaller),path.join(runtime,uninstaller));
 for(const name of ['tars-agent-desktop.exe',uninstaller,'resources/tars-install/windows-setup.ps1','resources/tars-service/update-trust.json']){
  if(!(await fs.lstat(path.join(runtime,name))).isFile())throw new Error('Incomplete update payload: '+name);
 }
 // Always write a fresh archive; appending to a previous candidate is unsafe.
 const staged=path.join(temporary,'update.zip');
 await command(['a','-tzip','-mx=6','-mmt=2',staged,'.'],runtime);
 await command(['t',staged]);
 await fs.copyFile(staged,output);
 console.log('Packaged exact Setup runtime and uninstaller:',output);
}finally{await fs.rm(temporary,{recursive:true,force:true});}
