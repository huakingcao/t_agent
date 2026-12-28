import fs from 'node:fs/promises';
import path from 'node:path';

/** Discover the live local Xorg identity, including the display manager's greeter. */
export async function findX11Session({proc='/proc',sockets='/tmp/.X11-unix',uid=null}={}){
 const ids=(await fs.readdir(proc)).filter(id=>/^\d+$/.test(id));
 const sessions=[];
 for(const id of ids){
  try{
   const owner=(await fs.stat(path.join(proc,id))).uid;
   if(uid!==null&&owner!==uid)continue;
   const args=(await fs.readFile(path.join(proc,id,'cmdline'),'utf8')).split('\0').filter(Boolean);
   if(!['Xorg','X','Xorg.bin'].includes(path.basename(args[0]||'')))continue;
   const display=args.find(arg=>/^:\d+$/.test(arg)),index=args.indexOf('-auth'),authority=args[index+1];
   if(!display||index<0||!path.isAbsolute(authority||''))continue;
   const stat=await fs.stat(authority);
   if(!stat.isFile()||stat.size>1024*1024||(stat.mode&0o022)||![0,owner].includes(stat.uid))continue;
   const socket=await fs.stat(path.join(sockets,'X'+display.slice(1)));if(!socket.isSocket())continue;
   sessions.push({display,xauthority:authority,uid:owner,pid:Number(id)});
  }catch(error){if(!['ENOENT','EACCES','EPERM','ENOTDIR'].includes(error.code))throw error}
 }
 sessions.sort((a,b)=>a.pid-b.pid);
 if(!sessions.length)throw new Error('本机登录画面尚未就绪，请稍后重连');
 return sessions[0];
}
