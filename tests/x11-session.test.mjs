import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {findX11Session,authorityDisplays} from '../src/x11-session.mjs';
test('GDM displayfd uses the display number in its bounded Xauthority record',()=>{
 const fields=['hostname','0','MIT-MAGIC-COOKIE-1',Buffer.alloc(16)];const parts=[Buffer.from([0,0])];for(const field of fields){const data=Buffer.from(field),size=Buffer.alloc(2);size.writeUInt16BE(data.length);parts.push(size,data)}
 const data=Buffer.concat(parts);assert.deepEqual(authorityDisplays(data),[':0']);assert.deepEqual(authorityDisplays(data.subarray(0,5)),[]);
});

test('live Xorg discovery ignores stale sockets and other processes and uses actual greeter authority',{skip:process.platform!=='linux'},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hkaagent-xorg-')),proc=path.join(root,'proc'),sockets=path.join(root,'sockets');
 const server=net.createServer();
 try{
  await fs.mkdir(proc);await fs.mkdir(sockets);const authority=path.join(root,'greeter-auth');await fs.writeFile(authority,'owned-test',{mode:0o600});
  for(const [id,args] of [['1',['other',':0','-auth',authority]],['2',['/usr/lib/xorg/Xorg',':99','-auth',authority]],['3',['/usr/lib/xorg/Xorg',':0','-auth',authority]]]){
   await fs.mkdir(path.join(proc,id));await fs.writeFile(path.join(proc,id,'cmdline'),args.join('\0')+'\0');
  }
  await new Promise(resolve=>server.listen(path.join(sockets,'X0'),resolve));
  const session=await findX11Session({proc,sockets,uid:process.getuid()});assert.equal(session.display,':0');assert.equal(session.xauthority,authority);assert.equal(session.pid,3);
  await fs.chmod(authority,0o666);await assert.rejects(findX11Session({proc,sockets}),/尚未就绪/);
 }finally{await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true})}
});
