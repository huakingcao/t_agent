import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {MediaHost} from '../src/media-host.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Explicit isolated mode required');
const root=process.cwd();const fixture=JSON.parse(await fs.readFile(path.join(root,'.state/isolated-desktop-target.json'),'utf8'));
if(fixture.display!==':98')throw new Error('Owned display required');process.kill(fixture.pid,0);
const media=new MediaHost({mediaPython:path.join(root,'.state/media-python/bin/python'),mediaTestIsolated:true,desktopDisplay:':98',root});
try{
 await media.start();assert.equal((await media.request('/health')).peers,0);
 const denied=await fetch(`http://127.0.0.1:${media.port}/health`);assert.equal(denied.status,401);
 for(const body of [{},{type:'offer',sdp:'broken',candidates:[]},{type:'offer',sdp:'x',candidates:Array(33).fill({candidate:'x'})}]){
  const response=await fetch(`http://127.0.0.1:${media.port}/offer`,{method:'POST',headers:{authorization:'Bearer '+media.secret,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal(response.status,400);assert.equal((await media.request('/health')).peers,0);
 }
 console.log('Owned media worker authentication, malformed negotiation and cleanup passed; no full product media claim.');
}finally{await media.close()}
