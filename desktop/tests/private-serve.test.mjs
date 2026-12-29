import test from 'node:test';
import assert from 'node:assert/strict';
import {privateServeConfig,enablePrivateServe,probePrivateHttps,migrateUnattendedServe} from '../src/private-serve.mjs';
import https from 'node:https';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
test('boot upgrades only exact legacy product routes and preserves unconfigured and foreign shares',async()=>{
 const dns='owned.tail1234.ts.net';
 for(const config of [null,{},privateServeConfig(dns),{...privateServeConfig(dns),AllowFunnel:{[dns+':443']:true}},privateServeConfig(dns,{workstationPort:3191,recoveryPort:3191}),privateServeConfig(dns,{workstationPort:3191,recoveryPort:3191,powerPort:3192})]){
  const writes=[];const core={status:async()=>({BackendState:'Running',Self:{DNSName:dns}}),request:async(method,...args)=>{if(method==='GET')return {config,etag:'"original"'};writes.push(args)}};
  const expected=[privateServeConfig(dns),privateServeConfig(dns,{workstationPort:3191,recoveryPort:3191})].some(previous=>JSON.stringify(config)===JSON.stringify(previous));const result=await migrateUnattendedServe(core);
  assert.equal(result.changed,expected);assert.equal(writes.length,expected?1:0);
  if(expected)assert.deepEqual(writes[0],['serve-config',privateServeConfig(dns,{workstationPort:3191,recoveryPort:3191,powerPort:3192}),'"original"']);
 }
 assert.deepEqual(await migrateUnattendedServe({status:async()=>({BackendState:'Starting'})}),{ready:false,changed:false});
});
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

test('installed Linux readiness uses only the protected product core socket',async()=>{
 const dns='owned.tail1234.ts.net';let target;
 const core={platform:'linux',systemService:true,socket:'/run/tars-agent-network/core.sock',status:async()=>({BackendState:'Running',Self:{DNSName:dns,TailscaleIPs:['100.125.182.65']},CertDomains:[dns]}),request:async()=>({config:privateServeConfig(dns),etag:'"1"'})};
 await enablePrivateServe(core,undefined,{probe:async value=>{target=value}});
 assert.equal(target.coreSocket,'/run/tars-agent-network/core.sock');
 await assert.rejects(probePrivateHttps({...target,coreSocket:'/tmp/foreign.sock'}),/Invalid private HTTPS core socket/);
});

test('protected self HTTPS dial rejects non-upgrade and bounds an unresponsive core',async t=>{
 const http=await import('node:http'),{EventEmitter}=await import('node:events');
 for(const mode of ['rejected','stalled']){
  let observed;const mock=t.mock.method(http.default,'request',options=>{
   observed=options;const request=new EventEmitter();request.end=()=>{
    if(mode==='rejected')queueMicrotask(()=>request.emit('response',{resume(){}}));
    else options.signal.addEventListener('abort',()=>request.emit('error',new Error('aborted')),{once:true});
   };return request;
  });
  try{
   const start=performance.now();await assert.rejects(probePrivateHttps({endpoint:'https://owned.tail1234.ts.net/',address:'100.125.182.65',coreSocket:'/run/tars-agent-network/core.sock',timeoutMs:50}),/尚未就绪/);
   assert.ok(performance.now()-start<1000);assert.equal(observed.socketPath,'/run/tars-agent-network/core.sock');assert.equal(observed.headers['Tars-Self-HTTPS'],'true');assert.equal(observed.headers['Dial-Port'],'443');
  }finally{mock.mock.restore()}
 }
});

test('actual core-upgrade TLS still verifies certificate, hostname and product health',async t=>{
 const http=await import('node:http'),net=await import('node:net');
 const directory=await mkdtemp(path.join(tmpdir(),'tars-core-tls-'));
 const keyFile=path.join(directory,'key.pem'),certFile=path.join(directory,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=owned.tail1234.ts.net','-addext','subjectAltName=DNS:owned.tail1234.ts.net','-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
 const cert=await readFile(certFile),sockets=new Set();let healthy=true,trusted=false;
 const tlsServer=https.createServer({key:await readFile(keyFile),cert},(_request,response)=>{response.writeHead(healthy?200:503);response.end(JSON.stringify({ok:healthy,version:'owned'}))});
 const proxy=http.default.createServer();
 for(const server of [tlsServer,proxy])server.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket))});
 await new Promise(resolve=>tlsServer.listen(0,'127.0.0.1',resolve));
 proxy.on('upgrade',(request,socket,head)=>{
  assert.equal(request.headers['tars-self-https'],'true');assert.equal(request.headers['dial-port'],'443');
  const target=net.default.connect(tlsServer.address().port,'127.0.0.1');sockets.add(target);target.on('close',()=>sockets.delete(target));
  target.on('connect',()=>{socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: upgrade\r\nUpgrade: ts-dial\r\n\r\n');if(head.length)target.write(head);socket.pipe(target);target.pipe(socket)});
  target.on('error',()=>socket.destroy());socket.on('error',()=>target.destroy());socket.on('close',()=>target.destroy());
 });
 const unix=process.platform==='win32'?'\\\\.\\pipe\\'+path.basename(directory)+'-core':path.join(directory,'core.sock');
 await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(unix,resolve)});
 const request=http.default.request;t.mock.method(http.default,'request',options=>request({...options,socketPath:unix}));
 const tls=await import('node:tls'),connect=tls.default.connect;
 t.mock.method(tls.default,'connect',options=>connect({...options,...trusted?{ca:cert}:{}}));
 const target={endpoint:'https://owned.tail1234.ts.net/',address:'100.125.182.65',coreSocket:'/run/tars-agent-network/core.sock',timeoutMs:300};
 try{
  await assert.rejects(probePrivateHttps(target),/尚未就绪/);trusted=true;await probePrivateHttps(target);
  await assert.rejects(probePrivateHttps({...target,endpoint:'https://foreign.tail1234.ts.net/'}),/尚未就绪/);
  healthy=false;await assert.rejects(probePrivateHttps(target),/尚未就绪/);
 }finally{for(const socket of sockets)socket.destroy();await Promise.all([new Promise(resolve=>proxy.close(resolve)),new Promise(resolve=>tlsServer.close(resolve))]);await rm(directory,{recursive:true,force:true})}
});

test('a restarting authenticated core is awaited without asking for another login',async()=>{
 const dns='owned.tail1234.ts.net';let attempts=0;
 const core={status:async()=>++attempts===1?{BackendState:'Starting'}:{BackendState:'Running',Self:{DNSName:dns,TailscaleIPs:['100.125.182.65']},CertDomains:[dns]},request:async()=>({config:privateServeConfig(dns),etag:'"1"'})};
 assert.equal((await enablePrivateServe(core,undefined,{probe:async()=>{},timeoutMs:1000})).httpsReady,true);
 const stalled={status:async()=>({BackendState:'Starting'}),request:async()=>assert.fail('must not mutate a starting core')};
 await assert.rejects(enablePrivateServe(stalled,undefined,{timeoutMs:20}),/正在恢复/);
});

test('upgrade migrates only the exact previous product HTTPS routes to the system gateway',async()=>{
 const dns='owned.tail1234.ts.net';let writes=0;
 const core={status:async()=>({BackendState:'Running',Self:{DNSName:dns,TailscaleIPs:['100.125.182.65']},CertDomains:[dns]}),request:async(method,_route,value)=>{if(method==='GET')return {config:privateServeConfig(dns),etag:'"previous"'};writes++;assert.deepEqual(value,privateServeConfig(dns,{workstationPort:3191,recoveryPort:3191}));return {}}};
 const result=await enablePrivateServe(core,{workstationPort:3191,recoveryPort:3191},{probe:async()=>{}});assert.equal(writes,1);assert.equal(result.changed,true);
});
