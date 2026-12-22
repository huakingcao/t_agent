import {spawn} from 'node:child_process';
import path from 'node:path';
import {loadConfig,ROOT} from './config.mjs';
import {Files} from './files.mjs';

export function readCodexCatalog(config,directory) {
  return new Promise((resolve,reject)=>{
    const child=spawn(config.codexExecutable||(process.platform==='win32'?'codex.exe':path.join(path.dirname(process.execPath),'codex')),['app-server','--stdio'],{cwd:directory,env:{...process.env,PATH:path.dirname(process.execPath)+path.delimiter+(process.env.PATH||''),CODEX_HOME:config.codexHome},stdio:['pipe','pipe','ignore']});
    let buffer='',effective,list,finished=false;
    const finish=(error,result)=>{if(finished)return;finished=true;clearTimeout(timer);child.kill();error?reject(error):resolve(result);};
    const timer=setTimeout(()=>finish(new Error('读取本机 Codex 模型超时，请检查开发机配置')),25000);
    const send=(id,method,params)=>child.stdin.write(JSON.stringify({id,method,params})+'\n');
    child.once('error',error=>finish(error));child.stdin.on('error',()=>{});child.once('exit',()=>{if(!finished)finish(new Error('本机 Codex 模型查询进程已退出'));});
    child.stdout.on('data',chunk=>{
      buffer+=chunk;const lines=buffer.split('\n');buffer=lines.pop();
      for(const line of lines){let message;try{message=JSON.parse(line);}catch{continue;}
        if(![1,2,3].includes(message.id))continue;
        if(message.error){finish(new Error(message.error.message||'Codex 配置查询失败'));return;}
        if(message.id===1){child.stdin.write(JSON.stringify({method:'initialized'})+'\n');send(2,'config/read',{includeLayers:false});send(3,'model/list',{limit:100,includeHidden:false});}
        if(message.id===2)effective=message.result?.config;
        if(message.id===3)list=message.result?.data;
        if(effective&&list){
          const models=list.filter(m=>!m.hidden).map(m=>({id:m.model||m.id,name:m.displayName||m.model||m.id,description:m.description||'',efforts:(m.supportedReasoningEfforts||[]).map(e=>e.reasoningEffort),defaultEffort:m.defaultReasoningEffort,isDefault:!!m.isDefault}));
          const defaultModel=effective.model||models.find(m=>m.isDefault)?.id;
          if(!models.some(m=>m.id===defaultModel)){finish(new Error('本机默认模型不在 Codex 可选列表中，请在开发机核对配置'));return;}
          finish(null,{source:'本机 Codex app-server',provider:effective.model_provider,defaultModel,defaultEffort:effective.model_reasoning_effort||models.find(m=>m.id===defaultModel)?.defaultEffort,models});
        }
      }
    });
    send(1,'initialize',{clientInfo:{name:'tars_remote_models',version:'0.1.1'}});
  });
}

export class Models {
  constructor(config,query=readCodexCatalog){this.config=config;this.query=query;this.cache=new Map();}
  async catalog(directory){const old=this.cache.get(directory);if(old&&Date.now()-old.time<180000)return old.promise;const promise=this.query(this.config,directory);this.cache.set(directory,{time:Date.now(),promise});try{return await promise;}catch(e){this.cache.delete(directory);throw e;}}
  async select(directory,model,effort){const catalog=await this.catalog(directory);return selectModel(catalog,model,effort);}
}
export function selectModel(catalog,model,effort){
  const selected=model&&model!=='default'?model:catalog.defaultModel;
  const entry=catalog.models.find(m=>m.id===selected);if(!entry)throw new Error('此模型不在开发机 Codex 可选列表中，请重新选择');
  const reasoning=effort||((selected===catalog.defaultModel)?catalog.defaultEffort:entry.defaultEffort);
  if(reasoning&&!entry.efforts.includes(reasoning))throw new Error('此模型不支持所选思考强度');
  return {model:selected,effort:reasoning};
}
let localModels;
export async function guardLocalSpawn(options){
  if(options.agent!=='codex')throw new Error('本开发机使用 Codex。请在 Tars Agent 工作台发起任务；Happy 官方 Claude/Gemini 新建入口不适用于这台机器。');
  const config=await loadConfig();await new Files(config).resolve(options.directory,true);
  localModels||=new Models(config);const selected=await localModels.select(options.directory,options.modelMode,options.effortLevel);
  return {...options,token:undefined,modelMode:selected.model,effortLevel:selected.effort,environmentVariables:{...options.environmentVariables,HAPPY_LOCAL_CORE_ROOT:ROOT,CODEX_HOME:config.codexHome}};
}
