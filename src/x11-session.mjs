import fs from 'node:fs/promises';
import path from 'node:path';

/** A setuid Xorg retains the real greeter/user identity in kernel process metadata. */
export function x11SessionUid(owner,status){
 const fields=typeof status==='string'?status.match(/^Uid:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/m):null;
 if(owner!==0||!fields||Number(fields[2])!==owner)return owner;
 const real=Number(fields[1]);
 return Number.isSafeInteger(real)&&real>=0?real:owner;
}

export function authorityDisplays(data){
 const displays=new Set();let offset=0;
 while(offset<data.length){
  if(offset+2>data.length)break;offset+=2;const fields=[];
  for(let index=0;index<4;index++){if(offset+2>data.length)return [...displays];const length=data.readUInt16BE(offset);offset+=2;if(offset+length>data.length)return [...displays];fields.push(data.subarray(offset,offset+length));offset+=length}
  const number=fields[1].toString();if(/^\d+$/.test(number)&&fields[2].toString()==='MIT-MAGIC-COOKIE-1'&&fields[3].length===16)displays.add(':'+number);
 }
 return [...displays];
}

/** Discover the live local Xorg identity, including the display manager's greeter. */
export async function findX11Session({proc='/proc',sockets='/tmp/.X11-unix',uid=null,unixSockets=path.join(proc,'net/unix'),activeTty='/sys/class/tty/tty0/active'}={}){
 const ids=(await fs.readdir(proc)).filter(id=>/^\d+$/.test(id));
 const sessions=[];let unixEntries=null;
 async function ownedListeningDisplays(directory){
  const inodes=new Set();
  for(const fd of await fs.readdir(path.join(directory,'fd'))){
   try{const match=(await fs.readlink(path.join(directory,'fd',fd))).match(/^socket:\[(\d+)\]$/);if(match)inodes.add(match[1])}catch(error){if(!['ENOENT','EACCES','EPERM'].includes(error.code))throw error}
  }
  if(unixEntries===null)unixEntries=(await fs.readFile(unixSockets,'utf8')).split('\n');
  const displays=new Set();
  for(const line of unixEntries){
   const fields=line.trim().split(/\s+/);if(fields.length<8||!(Number.parseInt(fields[3],16)&0x10000)||!inodes.has(fields[6]))continue;
   const address=fields[7].replace(/^@/,'');const prefix=sockets+'/X';
   if(address.startsWith(prefix)&&/^\d+$/.test(address.slice(prefix.length)))displays.add(':'+address.slice(prefix.length));
  }
  return [...displays];
 }
 for(const id of ids){
  try{
   const owner=(await fs.stat(path.join(proc,id))).uid;
   const args=(await fs.readFile(path.join(proc,id,'cmdline'),'utf8')).split('\0').filter(Boolean);
   if(!['Xorg','X','Xorg.bin'].includes(path.basename(args[0]||'')))continue;
   const status=owner===0?await fs.readFile(path.join(proc,id,'status'),'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error}):null;
   const sessionUid=x11SessionUid(owner,status);
   if(uid!==null&&sessionUid!==uid)continue;
   const explicit=args.find(arg=>/^:\d+$/.test(arg)),index=args.indexOf('-auth'),authority=args[index+1];
   if(index<0||!path.isAbsolute(authority||''))continue;
   const stat=await fs.stat(authority);
   if(!stat.isFile()||stat.size>1024*1024||(stat.mode&0o022)||![0,sessionUid].includes(stat.uid))continue;
   let displays=explicit?[explicit]:args.includes('-displayfd')?authorityDisplays(await fs.readFile(authority)):[];
   // GDM creates valid cookies with an empty display field before -displayfd
   // selects the number. Resolve only listening sockets owned by this Xorg.
   if(!explicit&&args.includes('-displayfd')&&!displays.length)displays=await ownedListeningDisplays(path.join(proc,id));
   for(const display of displays){try{const socket=await fs.stat(path.join(sockets,'X'+display.slice(1)));if(socket.isSocket())sessions.push({display,xauthority:authority,uid:sessionUid,pid:Number(id),vt:args.find(arg=>/^vt\d+$/.test(arg))?.slice(2)})}catch(error){if(error.code!=='ENOENT')throw error}}
  }catch(error){if(!['ENOENT','EACCES','EPERM','ENOTDIR'].includes(error.code))throw error}
 }
 const foreground=await fs.readFile(activeTty,'utf8').then(value=>value.trim().match(/^tty(\d+)$/)?.[1],()=>null);
 sessions.sort((a,b)=>Number(b.vt===foreground)-Number(a.vt===foreground)||a.pid-b.pid);
 if(!sessions.length)throw new Error('本机登录画面尚未就绪，请稍后重连');
 return sessions[0];
}
