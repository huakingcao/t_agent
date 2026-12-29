import https from 'node:https';
import http from 'node:http';
import tls from 'node:tls';
import {isIP} from 'node:net';
import {isDeepStrictEqual} from 'node:util';

export function privateServeConfig(dnsName,{workstationPort=3188,recoveryPort=3190,powerPort}={}){
 const dns=String(dnsName||'').replace(/\.$/,'').toLowerCase();
 if(!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.[a-z0-9-]+\.ts\.net$/.test(dns))throw new Error('工作机尚未取得有效的私有网络域名');
 for(const port of [workstationPort,recoveryPort,...powerPort===undefined?[]:[powerPort]])if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid private service port');
 return {TCP:{443:{HTTPS:true}},Web:{[dns+':443']:{Handlers:{'/':{Proxy:'http://127.0.0.1:'+workstationPort},'/control':{Proxy:'http://127.0.0.1:'+recoveryPort},...powerPort===undefined?{}:{'/power':{Proxy:'http://127.0.0.1:'+powerPort}}}}}};
}

/** Boot-time upgrade changes only our exact old routes; it never creates a new share. */
export async function migrateUnattendedServe(core){
 const status=await core.status();if(status.BackendState!=='Running')return {ready:false,changed:false};
 const dns=String(status.Self?.DNSName||'').replace(/\.$/,'').toLowerCase();
 if(!dns)return {ready:true,changed:false};
 const previous=privateServeConfig(dns),oldSystem=privateServeConfig(dns,{workstationPort:3191,recoveryPort:3191}),desired=privateServeConfig(dns,{workstationPort:3191,recoveryPort:3191,powerPort:3192});
 const {config,etag}=await core.request('GET','serve-config');
 if(!isDeepStrictEqual(config,previous)&&!isDeepStrictEqual(config,oldSystem))return {ready:true,changed:false};
 if(typeof etag!=='string'||!etag||/[\r\n]/.test(etag))throw new Error('Invalid private route configuration version');
 await core.request('POST','serve-config',desired,etag);return {ready:true,changed:true};
}

/** Configure this namespaced product core only; never enable public Funnel or overwrite other services. */
export async function enablePrivateServe(core,ports,{probe=probePrivateHttps,timeoutMs=120000}={}){
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)throw new Error('Invalid private HTTPS readiness timeout');
 const started=performance.now();let status=await core.status();
 while(status.BackendState==='Starting'&&performance.now()-started<Math.min(timeoutMs,15000)){
  await new Promise(resolve=>setTimeout(resolve,Math.min(250,Math.max(1,timeoutMs-(performance.now()-started)))));status=await core.status();
 }
 if(status.BackendState==='Starting')throw new Error('内嵌网络正在恢复，请稍后重试；已有登录身份保留');
 if(status.BackendState!=='Running')throw new Error('请先完成本电脑的私有网络登录');
 const dns=String(status.Self?.DNSName||'').replace(/\.$/,'').toLowerCase();
 const desired=privateServeConfig(dns,ports);
 if(!status.CertDomains?.map(value=>value.toLowerCase()).includes(dns))throw new Error('私有网络尚未启用 HTTPS 证书，请先在网络控制台启用 HTTPS');
 const {config,etag}=await core.request('GET','serve-config');
 const empty=config==null||Object.keys(config).length===0;
 const legacySystemMigration=ports?.workstationPort===3191&&ports?.recoveryPort===3191&&[privateServeConfig(dns),privateServeConfig(dns,{workstationPort:3191,recoveryPort:3191})].some(previous=>isDeepStrictEqual(config,previous));
 if(!empty&&!legacySystemMigration&&!isDeepStrictEqual(config,desired))throw new Error('当前内嵌核心已有其他转发配置，原配置保留；请先检查服务设置');
 if(typeof etag!=='string'||!etag||/[\r\n]/.test(etag))throw new Error('未取得网络配置版本，无法安全更新转发');
 if(empty||legacySystemMigration)await core.request('POST','serve-config',desired,etag);
 const endpoint='https://'+dns+'/';
 const address=(status.Self?.TailscaleIPs||status.TailscaleIPs||[]).find(value=>isIP(value)===4);
 if(!address)throw new Error('内嵌网络没有可验证的工作机地址；转发配置已保留，请重试');
 await probe({endpoint,address,timeoutMs,...core.platform==='linux'&&core.systemService?{coreSocket:core.socket}:{}});
 return {endpoint,privateNetworkOnly:true,changed:empty||legacySystemMigration,httpsReady:true};
}

/** Verify the certificate hostname and the actual product health, using the trusted core's IP. */
export async function probePrivateHttps({endpoint,address,timeoutMs=120000,coreSocket}){
 const url=new URL(endpoint);
 if(coreSocket!==undefined&&coreSocket!=='/run/tars-agent-network/core.sock')throw new Error('Invalid private HTTPS core socket');
 if(url.protocol!=='https:'||url.pathname!=='/'||url.search||url.hash||url.username||url.password||url.port||
  !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(url.hostname)||isIP(address)!==4||
  !Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)throw new Error('Invalid private HTTPS readiness target');
 const deadline=performance.now()+timeoutMs;
 const agent=coreSocket?new https.Agent({keepAlive:false}):null;
 if(agent)agent.createConnection=(options,callback)=>{
  const remaining=Math.max(1,Math.min(10000,Math.ceil(deadline-performance.now())));
  const request=http.request({socketPath:coreSocket,path:'/localapi/v0/dial',method:'POST',signal:AbortSignal.timeout(remaining),
   headers:{Host:'local-tailscaled.sock',Connection:'upgrade',Upgrade:'ts-dial','Dial-Host':address,'Dial-Port':'443','Tars-Self-HTTPS':'true'}});
  let done=false;const finish=(error,socket)=>{if(done){socket?.destroy();return;}done=true;callback(error,socket)};
  request.on('upgrade',(response,socket,head)=>{if(response.statusCode!==101){socket.destroy();finish(new Error('Private core dial rejected'));return}
   if(head.length)socket.unshift(head);const secure=tls.connect({socket,servername:url.hostname});
   const timer=setTimeout(()=>secure.destroy(new Error('Private TLS handshake timed out')),remaining);
   secure.once('secureConnect',()=>{clearTimeout(timer);finish(null,secure)});secure.once('error',error=>{clearTimeout(timer);finish(error)});});
  request.on('response',response=>{response.resume();finish(new Error('Private core dial rejected'))});request.once('error',finish);request.end();
 };
 try{
  while(performance.now()<deadline){
   try{
    await new Promise((resolve,reject)=>{
    const request=https.get(new URL('api/health',url),{
     // Pin routing to the installed core without changing SNI or trust validation.
     ...(agent?{agent}:{}),
     lookup:(_host,options,callback)=>callback(null,options?.all?[{address,family:4}]:address,...options?.all?[]:[4]),
     signal:AbortSignal.timeout(Math.max(1,Math.min(10000,Math.ceil(deadline-performance.now())))),
     timeout:Math.max(1,Math.min(10000,Math.ceil(deadline-performance.now())))
    },response=>{
     let bytes=0;const chunks=[];
     response.on('data',chunk=>{bytes+=chunk.length;if(bytes>16384)request.destroy(new Error('Private health response exceeds limit'));else chunks.push(chunk)});
     response.on('error',reject);
     response.on('end',()=>{try{const health=JSON.parse(Buffer.concat(chunks).toString());
      if(response.statusCode!==200||health.ok!==true||typeof health.version!=='string')throw new Error('Product HTTPS health is not ready');resolve();
     }catch(error){reject(error)}});
    });
    request.on('timeout',()=>request.destroy(new Error('Private HTTPS probe timed out')));request.on('error',reject);
   });return;
  }catch{}
  const left=deadline-performance.now();if(left>0)await new Promise(resolve=>setTimeout(resolve,Math.min(1000,left)));
 }
 throw new Error('私有 HTTPS 证书或工作服务尚未就绪；转发配置已保留，请稍后重试');
 }finally{agent?.destroy()}
}
