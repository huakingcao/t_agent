import test from 'node:test';
import assert from 'node:assert/strict';
import {privateServeConfig,enablePrivateServe} from '../src/private-serve.mjs';
test('private HTTPS and independent recovery stay on loopback; no public Funnel',async()=>{
 const dns='owned.tail1234.ts.net',calls=[];
 const core={status:async()=>({BackendState:'Running',Self:{DNSName:dns+'.'},CertDomains:[dns]}),request:async(...args)=>{calls.push(args);if(args[0]==='GET')return {config:null,etag:'"owned-revision"'};return {}}};
 const result=await enablePrivateServe(core);assert.equal(result.endpoint,'https://'+dns+'/');assert.equal(result.changed,true);
 assert.deepEqual(calls[1],['POST','serve-config',privateServeConfig(dns),'"owned-revision"']);
 assert.equal(calls[1][2].AllowFunnel,undefined);
 assert.equal(calls[1][2].Web[dns+':443'].Handlers['/control'].Proxy,'http://127.0.0.1:3190');
});
test('conflicting config, disabled HTTPS, bad DNS and missing revision never dispatch mutations',async()=>{
 const dns='owned.tail1234.ts.net';
 for(const value of [{dns:'evil.example.com',certs:['evil.example.com']},{dns,certs:[]},{dns,certs:[dns],config:{AllowFunnel:{[dns+':443']:true}},etag:'"1"'},{dns,certs:[dns],config:{},etag:''}]){
  let writes=0;const core={status:async()=>({BackendState:'Running',Self:{DNSName:value.dns},CertDomains:value.certs}),request:async(method)=>{if(method==='POST')writes++;return {config:value.config,etag:value.etag}}};
  await assert.rejects(enablePrivateServe(core));assert.equal(writes,0);
 }
});
test('unchanged product config does not churn certificates or replace forwarding',async()=>{
 const dns='owned.tail1234.ts.net';let reads=0;
 const core={status:async()=>({BackendState:'Running',Self:{DNSName:dns},CertDomains:[dns]}),request:async method=>{assert.equal(method,'GET');reads++;return {config:privateServeConfig(dns),etag:'"1"'}}};
 assert.equal((await enablePrivateServe(core)).changed,false);assert.equal(reads,1);
});
