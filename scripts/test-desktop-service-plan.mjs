import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {linuxServicePlan} from '../desktop/src/linux-service-plan.mjs';
if(process.platform!=='linux')throw new Error('Linux service grammar test required');
const root=process.cwd(),run=promisify(execFile),state=await fs.mkdtemp(path.join(root,'.state/unit-verify-'));
try{
 const installed=path.join(state,'Tars Agent'),units=path.join(state,'units');await fs.mkdir(installed);await fs.mkdir(units);
 await fs.symlink(process.execPath,path.join(installed,'tars-agent-desktop'));
 const plan=linuxServicePlan({installDirectory:installed,userStateDirectory:path.join(state,'user'),userId:process.getuid(),display:':98',xauthority:path.join(state,'.Xauthority')});
 for(const entry of [plan.network,plan.workstation,plan.gateway])await fs.writeFile(path.join(units,entry.name),entry.content);
 // Isolate the parser from unrelated installed host units and their dependencies.
 for(const name of ['basic','sysinit','shutdown','network-online','graphical-session','multi-user','sockets','paths','timers'])await fs.writeFile(path.join(units,name+'.target'),'[Unit]\nDescription=Owned grammar fixture\nDefaultDependencies=no\n');
 await fs.writeFile(path.join(units,'-.slice'),'[Unit]\nDescription=Owned root slice fixture\nDefaultDependencies=no\n');
 await fs.writeFile(path.join(units,'system.slice'),'[Unit]\nDescription=Owned slice fixture\nDefaultDependencies=no\n[Slice]\n');
 const result=await run('systemd-analyze',['verify',path.join(units,plan.network.name),path.join(units,plan.workstation.name),path.join(units,plan.gateway.name)],{env:{...process.env,SYSTEMD_UNIT_PATH:units},timeout:15000,maxBuffer:1024*1024});
 await fs.writeFile(path.join(root,'.state/service-unit-parser.log'),result.stdout+result.stderr);
 console.log('Generated system network and user workstation units accepted by actual systemd parser in an isolated unit search path; no service installed or started.');
}finally{await fs.rm(state,{recursive:true,force:true})}
