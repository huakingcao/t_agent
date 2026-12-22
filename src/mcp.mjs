import fs from 'node:fs/promises';
import readline from 'node:readline';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { toolSpecs } from './tools.mjs';
const config=await loadConfig();
const address=JSON.parse(await fs.readFile(path.join(config.state,'server.json'),'utf8')).localUrl;
const url=new URL(address);if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw new Error('工具接口必须为本机地址');
const input=readline.createInterface({input:process.stdin});
input.on('line',async line=>{
  let request;
  try {
    request=JSON.parse(line);if(request.id===undefined)return;
    let result;
    if(request.method==='initialize')result={protocolVersion:request.params?.protocolVersion||'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'happy-local-core',version:'0.1.0'}};
    else if(request.method==='ping')result={};
    else if(request.method==='tools/list')result={tools:toolSpecs};
    else if(request.method==='tools/call') {
      const response=await fetch(address+'/api/mcp/call',{method:'POST',headers:{Authorization:`Bearer ${config.token}`,'Content-Type':'application/json'},body:JSON.stringify(request.params),signal:AbortSignal.timeout(320000)});
      result=await response.json();if(!response.ok)throw new Error(result.error||'本机工具调用失败');
    } else { process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32601,message:'Method not found'}})+'\n');return; }
    process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result})+'\n');
  } catch(e) {
    if(request?.id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result:{isError:true,content:[{type:'text',text:e.message}]}})+'\n');
  }
});
