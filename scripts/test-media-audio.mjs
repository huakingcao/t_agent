import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const runtime=path.join(root,'.state/desktop-media',process.platform+'-'+process.arch,'runtime','python');
const python=process.platform==='win32'?path.join(runtime,'python.exe'):path.join(runtime,'bin/python3');
for(const name of ['test_negotiation','test_system_audio']){
 const result=spawnSync(python,['-m','unittest','-v',name],{cwd:path.join(root,'media'),stdio:'inherit',env:{...process.env,PYTHONNOUSERSITE:'1'}});
 if(result.status!==0)throw new Error(name+' failed: '+(result.error?.message||result.status));
}
