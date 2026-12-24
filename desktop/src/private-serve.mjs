import {isDeepStrictEqual} from 'node:util';

export function privateServeConfig(dnsName,{workstationPort=3188,recoveryPort=3190}={}){
 const dns=String(dnsName||'').replace(/\.$/,'').toLowerCase();
 if(!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.[a-z0-9-]+\.ts\.net$/.test(dns))throw new Error('工作机尚未取得有效的私有网络域名');
 for(const port of [workstationPort,recoveryPort])if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid private service port');
 return {TCP:{443:{HTTPS:true}},Web:{[dns+':443']:{Handlers:{'/':{Proxy:'http://127.0.0.1:'+workstationPort},'/control':{Proxy:'http://127.0.0.1:'+recoveryPort}}}}};
}

/** Configure this namespaced product core only; never enable public Funnel or overwrite other services. */
export async function enablePrivateServe(core,ports){
 const status=await core.status();if(status.BackendState!=='Running')throw new Error('请先完成本电脑的私有网络登录');
 const dns=String(status.Self?.DNSName||'').replace(/\.$/,'').toLowerCase();
 const desired=privateServeConfig(dns,ports);
 if(!status.CertDomains?.map(value=>value.toLowerCase()).includes(dns))throw new Error('私有网络尚未启用 HTTPS 证书，请先在网络控制台启用 HTTPS');
 const {config,etag}=await core.request('GET','serve-config');
 const empty=config==null||Object.keys(config).length===0;
 if(!empty&&!isDeepStrictEqual(config,desired))throw new Error('当前内嵌核心已有其他转发配置，原配置保留；请先检查服务设置');
 if(typeof etag!=='string'||!etag||/[\r\n]/.test(etag))throw new Error('未取得网络配置版本，无法安全更新转发');
 if(empty)await core.request('POST','serve-config',desired,etag);
 return {endpoint:'https://'+dns+'/',privateNetworkOnly:true,changed:empty};
}
