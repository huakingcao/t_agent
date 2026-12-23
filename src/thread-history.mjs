import fs from 'node:fs/promises';
import path from 'node:path';
import {History} from './history.mjs';

const PREFIX='local-history:';
const RECORD_LIMIT=256*1024, TEXT_LIMIT=1800, ITEM_LIMIT=32;
const notice='这条记录较长，手机仅显示摘要；完整内容仍保留在电脑原会话中。';
export const isLocalHistoryCursor=cursor=>typeof cursor==='string'&&cursor.startsWith(PREFIX);

// Read-only fallback for a single turn which App Tools cannot serialize. The index
// stores newline offsets, never raw transcripts, and each page reads bounded records.
export class ThreadHistory {
  constructor(config){this.config=config;this.history=new History(config);this.indexes=new Map();this.builds=new Map();}
  async index(file){
    const stat=await fs.stat(file),old=this.indexes.get(file);
    if(old&&old.size===stat.size&&old.mtime===stat.mtimeMs)return old;
    if(this.builds.has(file))return this.builds.get(file);
    const build=(async()=>{
      const handle=await fs.open(file,'r');const ends=[],chunk=Buffer.alloc(256*1024);let position=0;
      try{
        while(position<stat.size){
          const {bytesRead}=await handle.read(chunk,0,Math.min(chunk.length,stat.size-position),position);
          if(!bytesRead)break;
          for(let n=chunk.indexOf(10,0);n>=0&&n<bytesRead;n=chunk.indexOf(10,n+1))ends.push(position+n+1);
          if(ends.length>1000000)throw new Error('历史索引超过手机读取范围，请使用原始输入框查看完整记录');
          position+=bytesRead;
        }
      }finally{await handle.close();}
      const value={size:stat.size,mtime:stat.mtimeMs,ends};this.indexes.delete(file);this.indexes.set(file,value);
      while(this.indexes.size>2)this.indexes.delete(this.indexes.keys().next().value);
      return value;
    })();
    this.builds.set(file,build);try{return await build;}finally{this.builds.delete(file);}
  }
  async read(id,cursor){
    const metadata=await this.history.read(id,true);
    if(!metadata)throw new Error('原会话不存在');
    const home=await fs.realpath(this.config.codexHome),file=await fs.realpath(metadata.rollout_path);
    const relative=path.relative(home,file);
    if(path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep))throw new Error('历史记录不在本机 Codex 目录中');
    const index=await this.index(file);let before=index.ends.length;
    if(cursor){
      let value;try{value=JSON.parse(isLocalHistoryCursor(cursor)?Buffer.from(cursor.slice(PREFIX.length),'base64url').toString():cursor);}catch{throw new Error('历史分页标记无效');}
      const owner=isLocalHistoryCursor(cursor)?value.threadId:value.requestedThreadId;
      const ordinal=isLocalHistoryCursor(cursor)?value.before:value.rolloutOrdinal;
      if(owner!==id||!Number.isSafeInteger(ordinal)||ordinal<0||ordinal>index.ends.length)throw new Error('历史分页标记不属于当前会话');
      before=ordinal;
    }
    const items=[],handle=await fs.open(file,'r');let scanned=0,bytes=0;
    try{
      while(before>0&&items.length<ITEM_LIMIT&&scanned<1200&&bytes<1024*1024){
        const ordinal=--before,start=ordinal?index.ends[ordinal-1]:0,length=index.ends[ordinal]-start;scanned++;
        if(length>RECORD_LIMIT){items.push({type:'historyNotice',text:notice,id:'local-'+ordinal});continue;}
        const raw=Buffer.alloc(length);const {bytesRead}=await handle.read(raw,0,length,start);bytes+=bytesRead;
        if(bytesRead!==length)throw new Error('历史记录正在变化，请刷新重试');
        let event;try{event=JSON.parse(raw.toString());}catch{continue;}
        const item=event.payload;
        if(event.type!=='response_item'||item?.type!=='message'||!['user','assistant'].includes(item.role)||item.channel==='analysis'||event.channel==='analysis')continue;
        const parts=(Array.isArray(item.content)?item.content:[]).filter(x=>x&&typeof x.text==='string').map(x=>x.text);
        const text=parts.join('\n');if(!text)continue;
        items.push({type:item.role==='user'?'userMessage':'agentMessage',id:'local-'+ordinal,text:text.slice(0,TEXT_LIMIT)+(text.length>TEXT_LIMIT?'\n'+notice:''),timestamp:event.timestamp});
      }
    }finally{await handle.close();}
    items.reverse();items.unshift({type:'historyNotice',text:'手机已切换为只读历史摘要分页；可继续翻页，原始输入框和电脑会话保持不变。'});
    const nextCursor=before>0?PREFIX+Buffer.from(JSON.stringify({threadId:id,before})).toString('base64url'):undefined;
    const {rollout_path,...thread}=metadata;
    return {schemaVersion:1,thread:{...thread,kind:'codex',hostId:'local'},turns:[{id:'local-page-'+before,status:'历史记录',items}],page:{order:'newest_first',hasMore:before>0,nextCursor},historySource:'local-read-only'};
  }
}

// Mobile history is for conversation content. Reasoning/internal tool arguments are
// not UI transcripts. Bound every displayed message before Android lays out text.
export function mobileHistory(value){
  if(value.turns != null && !Array.isArray(value.turns))throw new Error('会话记录结构无效，请重试');
  const turns=(value.turns||[]).filter(turn=>turn && typeof turn==='object').map(turn=>({id:turn.id,status:turn.status,error:turn.error?{message:String(turn.error.message||'执行失败').slice(0,600)}:null,items:(Array.isArray(turn.items)?turn.items:[]).filter(item=>item && ['userMessage','agentMessage','historyNotice','commandExecution','mcpToolCall','dynamicToolCall','toolCall'].includes(item.type)).map(item=>{
    const message=['userMessage','agentMessage','historyNotice'].includes(item.type);
    const source=message?(typeof item.text==='string'?item.text:(Array.isArray(item.content)?item.content:[]).filter(x=>x && typeof x.text==='string').map(x=>x.text).join('\n')):String(item.command||item.name||item.tool||item.status||'工具执行');
    return {id:item.id,type:item.type,text:source.slice(0,TEXT_LIMIT)+(source.length>TEXT_LIMIT?'\n'+notice:'')};
  })}));
  const original=value.thread||{},thread={id:original.id,kind:original.kind,hostId:original.hostId,title:typeof original.title==='string'?original.title.slice(0,240):undefined,cwd:original.cwd,status:original.status};
  const page=value.page?{...value.page}:undefined;if(page?.nextCursor===null)delete page.nextCursor;
  const result={schemaVersion:value.schemaVersion,thread,page,turns};
  if(Buffer.byteLength(JSON.stringify(result))>192*1024)return null;
  return result;
}
