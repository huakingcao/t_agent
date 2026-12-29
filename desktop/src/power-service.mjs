import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

// Deliberately does not load installedRuntime, media, gateway or user configuration.
const [runtime,state]=process.argv.slice(2);
const expected=process.platform==='linux'?'/var/lib/tars-agent-desktop':path.join(process.env.ProgramData||'C:\\ProgramData','TarsAgent','desktop');
if(!['linux','win32'].includes(process.platform)||process.platform==='linux'&&process.getuid()!==0||!path.isAbsolute(runtime||'')||path.normalize(state||'')!==path.normalize(expected))throw new Error('Invalid privileged power service configuration');
const stat=await fs.lstat(state);if(!stat.isDirectory()||stat.isSymbolicLink()||process.platform==='linux'&&(stat.uid!==0||(stat.mode&0o077)))throw new Error('Power identity directory must be system protected');
const {MachinePower,createPowerServer,nativeBootId,nativePowerCommands}=await import(pathToFileURL(path.join(runtime,'adapter/src/machine-power.mjs')));
const token=(await fs.readFile(path.join(state,'access-token'),'utf8')).trim();
const commands=nativePowerCommands(),bootId=await nativeBootId(commands);
const power=new MachinePower(state,{bootId,execute:async requestId=>{
 const [program,args]=commands.restart(requestId);
 await promisify(execFile)(program,args,{timeout:15000,windowsHide:true,maxBuffer:16384});
}});await power.init();
const server=createPowerServer({token,state,power});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(3192,'127.0.0.1',resolve)});
const stop=()=>{server.closeAllConnections();server.close(()=>process.exit(0))};process.once('SIGTERM',stop);process.once('SIGINT',stop);
console.log('Independent authenticated machine power control ready on loopback.');
