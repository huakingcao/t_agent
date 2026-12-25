import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

// Publish complete, flushed contents. In particular, rename alone can leave an
// NTFS file with the correct length but all-zero contents after an abrupt reset.
export async function writeDurable(file,data,{exclusive=false,mode=0o600}={}){
  if(!path.isAbsolute(file))throw new Error('Absolute persistent state path required');
  const directory=path.dirname(file);
  const temporary=path.join(directory,'.'+path.basename(file)+'-'+randomUUID()+'.tmp');
  let handle;
  try{
    handle=await fs.open(temporary,'wx',mode);
    // A service's restrictive umask must not turn public installation metadata
    // into a root-only file. Set the caller's explicit mode before publication;
    // private state keeps the default 0600.
    if(process.platform!=='win32')await handle.chmod(mode);
    await handle.writeFile(data);
    await handle.sync();
    await handle.close();handle=null;
    // A link publishes an exclusive record atomically, without exposing a
    // half-written reservation or replacing a concurrently reserved request ID.
    if(exclusive){await fs.link(temporary,file);await fs.unlink(temporary);}
    else await fs.rename(temporary,file);
    if(process.platform==='win32'){
      // Flush the published file's metadata as well as its pre-rename contents.
      const published=await fs.open(file,'r+');
      try{await published.sync()}finally{await published.close()}
    }else{
      const parent=await fs.open(directory,'r');
      try{await parent.sync()}finally{await parent.close()}
    }
  }finally{
    await handle?.close().catch(()=>{});
    await fs.unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error});
  }
}
