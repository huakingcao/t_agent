import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),run=promisify(execFile);
const platform=process.platform+'-'+process.arch;
const pin=JSON.parse(await fs.readFile(path.join(root,'config/desktop-python.json'))),asset=pin.assets[platform];
if(!asset)throw new Error('Unsupported native desktop media target');
const base=path.join(root,'.state/desktop-media',platform),archive=path.join(base,asset.file),stage=path.join(base,'build');
await fs.mkdir(base,{recursive:true});
async function valid(){try{const data=await fs.readFile(archive);return data.length===asset.bytes&&createHash('sha256').update(data).digest('hex')===asset.sha256}catch{return false}}
if(!await valid()){
 const response=await fetch(`${pin.upstream}/releases/download/${pin.release}/${encodeURIComponent(asset.file)}`,{signal:AbortSignal.timeout(120000)});
 if(!response.ok)throw new Error('Official Python runtime download failed: '+response.status);
 const partial=archive+'.partial',handle=await fs.open(partial,'w');let size=0;const hash=createHash('sha256');
 try{for await(const chunk of response.body){size+=chunk.length;if(size>asset.bytes)throw new Error('Runtime download exceeded pinned size');hash.update(chunk);await handle.write(chunk)}}finally{await handle.close()}
 if(size!==asset.bytes||hash.digest('hex')!==asset.sha256){await fs.rm(partial,{force:true});throw new Error('Official runtime checksum mismatch')}
 await fs.rename(partial,archive);
}
// Rebuild in a disposable directory; the last complete runtime survives download/install failure.
await fs.rm(stage,{recursive:true,force:true});await fs.mkdir(stage,{recursive:true});
await run('tar',['-xzf',archive,'-C',stage],{timeout:120000});
const python=path.join(stage,'python',process.platform==='win32'?'python.exe':'bin/python3');
const environment={...process.env,PYTHONNOUSERSITE:'1',PYTHONPATH:'',PYTHONHOME:''};
await run(python,['-I','-m','pip','install','--disable-pip-version-check','--only-binary=:all:','--no-compile','-r',path.join(root,'media/requirements-lock.txt')],{env:environment,timeout:300000,maxBuffer:4*1024*1024});
const result=await run(python,['-I','-c','import aiortc,aiohttp,mss,av,sys,json; print(json.dumps({"version":sys.version.split()[0],"aiortc":aiortc.__version__,"av":av.__version__}))'],{env:environment,timeout:30000});
await fs.writeFile(path.join(stage,'build.json'),JSON.stringify({platform,python:pin.version,upstream:pin.upstream,release:pin.release,archiveSha256:asset.sha256,verifiedImports:JSON.parse(result.stdout)},null,2));
const output=path.join(base,'runtime'),old=output+'.previous';await fs.rm(old,{recursive:true,force:true});
try{await fs.rename(output,old)}catch(error){if(error.code!=='ENOENT')throw error}
try{await fs.rename(stage,output)}catch(error){await fs.rename(old,output).catch(()=>{});throw error}
await fs.rm(old,{recursive:true,force:true});
console.log('Verified standalone media runtime:',platform,'Python',pin.version,'; no system Python dependency. Installer acceptance remains required.');
