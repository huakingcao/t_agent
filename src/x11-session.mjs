import fs from 'node:fs/promises';
import path from 'node:path';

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
export async function findX11Session({proc='/proc',sockets='/tmp/.X11-unix',uid=null,activeTty='/sys/class/tty/tty0/active'}={}){
 const ids=(await fs.readdir(proc)).filter(id=>/^\d+$/.test(id));
 const sessions=[];
 for(const id of ids){
  try{
   const owner=(await fs.stat(path.join(proc,id))).uid;
   if(uid!==null&&owner!==uid)continue;
   const args=(await fs.readFile(path.join(proc,id,'cmdline'),'utf8')).split('\0').filter(Boolean);
   if(!['Xorg','X','Xorg.bin'].includes(path.basename(args[0]||'')))continue;
   const explicit=args.find(arg=>/^:\d+$/.test(arg)),index=args.indexOf('-auth'),authority=args[index+1];
   if(index<0||!path.isAbsolute(authority||''))continue;
   const stat=await fs.stat(authority);
   if(!stat.isFile()||stat.size>1024*1024||(stat.mode&0o022)||![0,owner].includes(stat.uid))continue;
   const displays=explicit?[explicit]:args.includes('-displayfd')?authorityDisplays(await fs.readFile(authority)):[];
   for(const display of displays){try{const socket=await fs.stat(path.join(sockets,'X'+display.slice(1)));if(socket.isSocket())sessions.push({display,xauthority:authority,uid:owner,pid:Number(id),vt:args.find(arg=>/^vt\d+$/.test(arg))?.slice(2)})}catch(error){if(error.code!=='ENOENT')throw error}}
  }catch(error){if(!['ENOENT','EACCES','EPERM','ENOTDIR'].includes(error.code))throw error}
 }
 const foreground=await fs.readFile(activeTty,'utf8').then(value=>value.trim().match(/^tty(\d+)$/)?.[1],()=>null);
 sessions.sort((a,b)=>Number(b.vt===foreground)-Number(a.vt===foreground)||a.pid-b.pid);
 if(!sessions.length)throw new Error('本机登录画面尚未就绪，请稍后重连');
 return sessions[0];
}
