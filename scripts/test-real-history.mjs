// Exercise existing workstation chats read-only; no new tasks, desktop navigation or writes.
import https from 'node:https';import http from 'node:http';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),endpoint=process.env.TARS_TEST_ENDPOINT;
if(!endpoint)throw new Error('Require workstation endpoint');
const get=route=>new Promise((resolve,reject)=>{
 const url=new URL(route,endpoint),client=url.protocol==='https:'?https:http;
 const options={headers:{Authorization:'Bearer '+config.token},timeout:25000};
 if(process.env.TARS_TEST_TAILNET_IP)options.lookup=(_host,_opts,done)=>_opts.all?done(null,[{address:process.env.TARS_TEST_TAILNET_IP,family:4}]):done(null,process.env.TARS_TEST_TAILNET_IP,4);
 const request=client.get(url,options,response=>{let bytes=0;const chunks=[];response.on('data',chunk=>{bytes+=chunk.length;if(bytes>256*1024){response.destroy();reject(new Error('History response exceeds mobile bound'));}else chunks.push(chunk);});response.on('end',()=>{try{assert.equal(response.statusCode,200);resolve({data:JSON.parse(Buffer.concat(chunks)),bytes});}catch(error){reject(error);}});response.on('error',reject);});request.on('timeout',()=>request.destroy(new Error('History timeout')));request.on('error',reject);
});
const listing=await get('api/codex/threads'),existing=listing.data.threads||[],current=process.env.TARS_TEST_REAL_THREAD||config.codexAppContextThreadId;
const ids=[...new Set([current,...existing.slice(0,12).map(t=>t.id)])];const results=[];
for(const id of ids){let cursor;const seen=new Set();let pages=0,maxBytes=0,maxMs=0;
 do{const start=Date.now(),{data,bytes}=await get('api/codex/thread/'+encodeURIComponent(id)+(cursor?'?cursor='+encodeURIComponent(cursor):''));assert.equal(data.thread.id,id);assert.ok(Array.isArray(data.turns));maxBytes=Math.max(maxBytes,bytes);maxMs=Math.max(maxMs,Date.now()-start);pages++;cursor=data.page?.nextCursor;if(cursor){assert.ok(!seen.has(cursor),'Pagination did not advance');seen.add(cursor);}assert.ok(pages<300,'History paging exceeded acceptance bound');}while(cursor&&(id===current||pages<3));
 results.push({id,pages,maxBytes,maxMs});
}
await fs.mkdir(config.state+'/candidate-results',{recursive:true});await fs.writeFile(config.state+'/candidate-results/real-history.json',JSON.stringify(results,null,2));console.log('Existing chat history read-only acceptance:',results.map(({pages,maxBytes,maxMs})=>({pages,maxBytes,maxMs})));
