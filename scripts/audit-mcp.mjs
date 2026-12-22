import {spawn} from 'node:child_process';
import readline from 'node:readline';
import fs from 'node:fs/promises';
import path from 'node:path';
import {ROOT} from '../src/config.mjs';
const node=JSON.stringify(process.execPath),script=JSON.stringify(path.join(ROOT,'src/mcp.mjs'));
const child=spawn('codex',['app-server','--listen','stdio://','-c',`mcp_servers.happy_local_core={command=${node},args=[${script}]}`],{stdio:['pipe','pipe','ignore']});
let seq=0;const pending=new Map();
const lines=readline.createInterface({input:child.stdout});lines.on('line',line=>{try{const d=JSON.parse(line);if(pending.has(d.id)){const p=pending.get(d.id);pending.delete(d.id);d.error?p.reject(new Error(d.error.message)):p.resolve(d.result);}}catch{}});
function request(method,params){const id=++seq;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');});}
const timer=setTimeout(()=>{child.kill();console.error('MCP audit timed out');process.exitCode=1;},55000);
try{
await request('initialize',{clientInfo:{name:'happy_local_audit',version:'0.1.0'},capabilities:{experimentalApi:true}});
child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'initialized',params:{}})+'\n');
const result=await request('mcpServerStatus/list',{limit:100,detail:'toolsAndAuthOnly'});
const servers=(result.data||[]).map(s=>({name:s.name,authStatus:s.authStatus,tools:Object.keys(s.tools||{})}));
const core=servers.find(s=>s.name==='happy_local_core');if(!core?.tools.length)throw new Error('Local tools not registered');
await fs.writeFile(path.join(ROOT,'docs','mcp-audit.json'),JSON.stringify(servers,null,2));
console.log(JSON.stringify(servers.map(s=>({name:s.name,toolCount:s.tools.length,authStatus:s.authStatus})),null,2));
}finally{clearTimeout(timer);child.kill();lines.close();}
