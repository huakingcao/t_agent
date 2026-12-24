import fs from 'node:fs/promises';
import path from 'node:path';

/** Run as the selected user; accept systemctl's absolute or our relative link. */
export async function enableUserUnit(base,name){
 if(!path.isAbsolute(base)||path.normalize(base)!==base||!/^[-A-Za-z0-9]+\.service$/.test(name))throw new Error('Invalid user activation identity');
 const directory=path.join(base,'graphical-session.target.wants');
 await fs.mkdir(directory,{recursive:true});
 if(await fs.realpath(directory)!==directory)throw new Error('Symlink activation directory refused');
 const file=path.join(directory,name),target='../'+name;
 try{await fs.symlink(target,file)}catch(error){
  if(error.code!=='EEXIST')throw error;
  const existing=await fs.readlink(file);
  if(path.resolve(directory,existing)!==path.join(base,name))throw new Error('Existing user activation belongs to another service');
 }
 const handle=await fs.open(directory,'r');try{await handle.sync()}finally{await handle.close()}
}
