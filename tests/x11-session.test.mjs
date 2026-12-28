import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {findX11Session,authorityDisplays,x11SessionUid} from '../src/x11-session.mjs';
test('setuid Xorg uses only the kernel real UID matching its root effective owner',()=>{
 assert.equal(x11SessionUid(0,'Name:\tXorg\nUid:\t115\t0\t0\t0\n'),115);
 assert.equal(x11SessionUid(1000,'Uid:\t115\t0\t0\t0\n'),1000);
 assert.equal(x11SessionUid(0,'Uid:\t115\t1000\t0\t0\n'),0);
 assert.equal(x11SessionUid(0,'Uid:\t115\n'),0);
 assert.equal(x11SessionUid(0,null),0);
});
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

test('GDM empty authority display is resolved from its own listening socket, never another server',{skip:process.platform!=='linux'},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hkaagent-displayfd-')),proc=path.join(root,'proc'),sockets=path.join(root,'sockets'),unixSockets=path.join(root,'unix');const server=net.createServer();
 try{
  await fs.mkdir(path.join(proc,'7','fd'),{recursive:true});await fs.mkdir(sockets);
  const fields=['hostname','','MIT-MAGIC-COOKIE-1',Buffer.alloc(16)],parts=[Buffer.from([0,0])];for(const field of fields){const data=Buffer.from(field),size=Buffer.alloc(2);size.writeUInt16BE(data.length);parts.push(size,data)}
  const authority=path.join(root,'gdm-auth');await fs.writeFile(authority,Buffer.concat(parts),{mode:0o600});
  await fs.writeFile(path.join(proc,'7','cmdline'),['/usr/lib/xorg/Xorg','vt1','-displayfd','3','-auth',authority].join('\0')+'\0');await fs.symlink('socket:[42]',path.join(proc,'7','fd','3'));
  await new Promise(resolve=>server.listen(path.join(sockets,'X0'),resolve));
  await fs.writeFile(unixSockets,`Num Ref Protocol Flags Type St Inode Path\n1: 2 0 00010000 0001 01 42 @${sockets}/X0\n2: 2 0 00010000 0001 01 99 ${sockets}/X1\n`);
  const session=await findX11Session({proc,sockets,unixSockets,uid:process.getuid()});assert.equal(session.display,':0');assert.equal(session.pid,7);assert.equal(session.xauthority,authority);
  await fs.writeFile(unixSockets,`1: 2 0 00000000 0001 03 42 ${sockets}/X0\n2: 2 0 00010000 0001 01 99 ${sockets}/X0\n`);
  await assert.rejects(findX11Session({proc,sockets,unixSockets}),/尚未就绪/);
 }finally{await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true})}
});
