import test from 'node:test';
import assert from 'node:assert/strict';
import {privateServeConfig,enablePrivateServe,probePrivateHttps} from '../src/private-serve.mjs';
import https from 'node:https';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
test('private HTTPS and independent recovery stay on loopback; no public Funnel',async()=>{
 const dns='owned.tail1234.ts.net',calls=[];
 const core={status:async()=>({BackendState:'Running',Self:{TailscaleIPs:['100.125.182.65'],DNSName:dns+'.'},CertDomains:[dns]}),request:async(...args)=>{calls.push(args);if(args[0]==='GET')return {config:null,etag:'"owned-revision"'};return {}}};
 const result=await enablePrivateServe(core,undefined,{probe:async()=>{}});assert.equal(result.endpoint,'https://'+dns+'/');assert.equal(result.changed,true);
 assert.deepEqual(calls[1],['POST','serve-config',privateServeConfig(dns),'"owned-revision"']);
 assert.equal(calls[1][2].AllowFunnel,undefined);
 assert.equal(calls[1][2].Web[dns+':443'].Handlers['/control'].Proxy,'http://127.0.0.1:3190');
});
test('conflicting config, disabled HTTPS, bad DNS and missing revision never dispatch mutations',async()=>{
 const dns='owned.tail1234.ts.net';
 for(const value of [{dns:'evil.example.com',certs:['evil.example.com']},{dns,certs:[]},{dns,certs:[dns],config:{AllowFunnel:{[dns+':443']:true}},etag:'"1"'},{dns,certs:[dns],config:{},etag:''}]){
  let writes=0;const core={status:async()=>({BackendState:'Running',Self:{DNSName:value.dns},CertDomains:value.certs}),request:async(method)=>{if(method==='POST')writes++;return {config:value.config,etag:value.etag}}};
  await assert.rejects(enablePrivateServe(core,undefined,{probe:async()=>{}}));assert.equal(writes,0);
 }
});
test('unchanged product config does not churn certificates or replace forwarding',async()=>{
 const dns='owned.tail1234.ts.net';let reads=0;
 const core={status:async()=>({BackendState:'Running',Self:{TailscaleIPs:['100.125.182.65'],DNSName:dns},CertDomains:[dns]}),request:async method=>{assert.equal(method,'GET');reads++;return {config:privateServeConfig(dns),etag:'"1"'}}};
 assert.equal((await enablePrivateServe(core,undefined,{probe:async()=>{}})).changed,false);assert.equal(reads,1);
});

test('HTTPS readiness failure keeps installed forwarding and cannot report successful activation',async()=>{
 const dns='owned.tail1234.ts.net';let config=null,writes=0,probes=0;
 const core={status:async()=>({BackendState:'Running',Self:{DNSName:dns,TailscaleIPs:['100.125.182.65']},CertDomains:[dns]}),
  request:async(method,_endpoint,value)=>{if(method==='GET')return {config,etag:'"1"'};writes++;config=value;return {}}};
 await assert.rejects(enablePrivateServe(core,undefined,{probe:async target=>{assert.equal(target.address,'100.125.182.65');assert.equal(target.endpoint,'https://'+dns+'/');probes++;throw new Error('certificate pending')}}),/certificate pending/);
 assert.equal(writes,1);assert.deepEqual(config,privateServeConfig(dns));
 const result=await enablePrivateServe(core,undefined,{probe:async()=>{probes++}});
 assert.equal(writes,1);assert.equal(probes,2);assert.equal(result.httpsReady,true);assert.equal(result.changed,false);
});

test('readiness rejects invalid destinations before making any request',async t=>{
 let requests=0;t.mock.method(https,'get',()=>{requests++;throw new Error('unexpected network access')});
 const valid={endpoint:'https://owned.tail1234.ts.net/',address:'100.125.182.65',timeoutMs:100};
 for(const change of [{endpoint:'http://owned.tail1234.ts.net/'},{endpoint:'https://owned.example.com/'},
  {endpoint:'https://owned.tail1234.ts.net:444/'},{endpoint:'https://user@owned.tail1234.ts.net/'},
  {endpoint:'https://owned.tail1234.ts.net/?token=private'},{address:'localhost'},{timeoutMs:120001}]){
  await assert.rejects(probePrivateHttps({...valid,...change}),/Invalid private HTTPS/);
 }
 assert.equal(requests,0);
});

test('real TLS readiness enforces trust, hostname, health, size and total deadline',async t=>{
 const directory=await mkdtemp(path.join(tmpdir(),'tars-ready-'));
 const keyFile=path.join(directory,'key.pem'),certFile=path.join(directory,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=owned.tail1234.ts.net',
  '-addext','subjectAltName=DNS:owned.tail1234.ts.net','-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
 const key=await readFile(keyFile),cert=await readFile(certFile);
 let mode='healthy',trusted=false;
 const sockets=new Set();
 const server=https.createServer({key,cert},(_request,response)=>{
  if(mode==='stall')return;
  response.writeHead(mode==='unready'?503:200,{'content-type':'application/json'});
  response.end(mode==='oversized'?'x'.repeat(16385):JSON.stringify({ok:true,version:'acceptance'}));
 });
 server.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket))});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const get=https.get;
 // Only redirect the socket to this owned test server. Keep TLS hostname checks enabled.
 t.mock.method(https,'get',(url,options,callback)=>get(url,{...options,port:server.address().port,
  lookup:(_host,lookupOptions,done)=>lookupOptions?.all?done(null,[{address:'127.0.0.1',family:4}]):done(null,'127.0.0.1',4),
  ...(trusted?{ca:cert}:{})},callback));
 const target={endpoint:'https://owned.tail1234.ts.net/',address:'100.125.182.65',timeoutMs:150};
 try{
  await assert.rejects(probePrivateHttps(target),/尚未就绪/);
  trusted=true;await probePrivateHttps(target);
  await assert.rejects(probePrivateHttps({...target,endpoint:'https://other.tail1234.ts.net/'}),/尚未就绪/);
  for(mode of ['unready','oversized','stall']){
   const start=performance.now();await assert.rejects(probePrivateHttps(target),/尚未就绪/);
   assert.ok(performance.now()-start<1000,'Unready or stalled TLS must remain bounded');
  }
 }finally{for(const socket of sockets)socket.destroy();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true})}
});
