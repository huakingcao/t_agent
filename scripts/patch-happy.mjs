import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../src/config.mjs';
const dir=path.join(ROOT,'runtime/happy/dist');
const names=await fs.readdir(dir);
let patched=0;
for(const name of names.filter(n=>/^types-.*\.mjs$/.test(n))) {
  const file=path.join(dir,name);let source=await fs.readFile(file,'utf8');
  const from='return mcpServers ? { mcp_servers: mcpServers } : null;';
  const to=`// happy-local-core: dotted overrides preserve configured MCP servers.
    const merged = { ...(mcpServers || {}) };
    const root = process.env.HAPPY_LOCAL_CORE_ROOT;
    if (root) merged.happy_local_core = { command: process.execPath, args: [root + '/src/mcp.mjs'], startup_timeout_sec: 30 };
    return Object.keys(merged).length ? Object.fromEntries(Object.entries(merged).map(([name, value]) => ['mcp_servers.' + name, value])) : null;`;
  if(source.includes(from)) {
    await fs.writeFile(file+'.upstream',source,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
    source=source.replace(from,to);
    source+='\n// Local companion uses the same Happy encryption implementation.\nexport { encrypt as encryptLocalCore };\n';
    await fs.writeFile(file,source);patched++;
  } else if(source.includes('happy-local-core:'))patched++;
}
if(patched!==1)throw new Error('Happy 构建布局不匹配，请重新审查补丁');
console.log('Happy 1.2.9 本地扩展已接入；原始文件保留为 .upstream');

const indexName=names.find(n=>/^index-.*\.mjs$/.test(n)&&n==='index-D-sJTrCj.mjs');
if(!indexName)throw new Error('Happy daemon 构建布局不匹配');
const indexFile=path.join(dir,indexName);let index=await fs.readFile(indexFile,'utf8');
const patches=[
  ['    const spawnSession = async (options) => {',`    const spawnSession = async (options) => {
      // happy-local-core: validate both daemon HTTP and Happy mobile RPC creation paths.
      if (process.env.HAPPY_LOCAL_CORE_ROOT) {
        try { const { guardLocalSpawn } = await import(process.env.HAPPY_LOCAL_CORE_ROOT + '/src/models.mjs'); options = await guardLocalSpawn(options); }
        catch (error) { return { type: 'error', errorMessage: error.message }; }
      }`],
  ['  const initialPermissionMode = opts.permissionMode ?? DEFAULT_CODEX_PERMISSION_MODE;',`  // happy-local-core: use the actual local model and effort instead of upstream defaults.
  let localModelCatalog;
  if (process.env.HAPPY_LOCAL_CORE_ROOT) {
    const { loadConfig } = await import(process.env.HAPPY_LOCAL_CORE_ROOT + '/src/config.mjs');
    const { Models, selectModel } = await import(process.env.HAPPY_LOCAL_CORE_ROOT + '/src/models.mjs');
    localModelCatalog = await new Models(await loadConfig()).catalog(process.cwd());
    const selected = selectModel(localModelCatalog, opts.model, opts.effort);
    opts = { ...opts, model: selected.model, effort: selected.effort };
  }
  const initialPermissionMode = opts.permissionMode ?? DEFAULT_CODEX_PERMISSION_MODE;`],
  ['  const skillCommands = await discoverCodexSkillCommands();',`  if (localModelCatalog) { metadata.currentModelCode = opts.model; metadata.tarsModelCatalog = localModelCatalog; }
  const skillCommands = await discoverCodexSkillCommands();`],
  ['    const modeResolution = remoteModeState.resolve(message.meta);',`    // happy-local-core: stale upstream model controls must not crash or change to an unavailable model.
    if (localModelCatalog && message.meta && (Object.hasOwn(message.meta, 'model') || Object.hasOwn(message.meta, 'effort'))) {
      try {
        const { selectModel } = await import(process.env.HAPPY_LOCAL_CORE_ROOT + '/src/models.mjs');
        const current = remoteModeState.resolve(undefined);
        const selected = selectModel(localModelCatalog, Object.hasOwn(message.meta, 'model') ? message.meta.model : current.model, Object.hasOwn(message.meta, 'effort') ? message.meta.effort : current.effort);
        message = { ...message, meta: { ...message.meta, model: selected.model, effort: selected.effort } };
        session.updateMetadata(meta => ({ ...meta, currentModelCode: selected.model }));
      } catch (error) {
        session.sendSessionEvent({ type: 'message', message: error.message + '。请从 Tars 工作台选择本机模型；会话进程保持在线。' });
        return;
      }
    }
    const modeResolution = remoteModeState.resolve(message.meta);`],
];
if(!index.includes('happy-local-core: validate both')){
  await fs.writeFile(indexFile+'.upstream',index,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
  for(const[from,to]of patches){if(index.split(from).length!==2)throw new Error('Happy 补丁定位不唯一：'+from);index=index.replace(from,to);}
  await fs.writeFile(indexFile,index);
}
console.log('Happy 创建入口、默认模型与远程模型校验已接通');
