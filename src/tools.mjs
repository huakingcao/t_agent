import { randomUUID } from 'node:crypto';
export const toolSpecs = [
  ['local_capabilities','查看开发机能力、未接通的依赖与工作目录',{}],
  ['local_files','列出指定工作目录的文件',{path:{type:'string'}}],
  ['local_preview','预览本机文件；图片直接返回，Office 转为 PDF',{path:{type:'string'}}],
  ['browser_tabs','列出开发机受控浏览器标签页',{}],
  ['browser_open','在开发机受控浏览器打开 HTTP/HTTPS 页面',{url:{type:'string'}}],
  ['browser_read','读取指定标签页的可见文本',{tab:{type:'integer'}}],
  ['browser_screenshot','截取指定浏览器标签页',{tab:{type:'integer'}}],
  ['browser_click','点击唯一的页面控件；需手机审批',{tab:{type:'integer'},role:{type:'string'},name:{type:'string'},label:{type:'string'}}],
  ['browser_fill','填写唯一的页面控件；需手机审批',{tab:{type:'integer'},label:{type:'string'},value:{type:'string'}}],
  ['desktop_screenshot','截取开发机桌面；未连接时明确报错',{}],
  ['desktop_click','点击开发机桌面坐标；需手机审批',{x:{type:'integer'},y:{type:'integer'},button:{type:'integer'},count:{type:'integer'}}],
  ['desktop_type','在开发机桌面输入文字；需手机审批',{text:{type:'string'}}],
  ['desktop_key','在开发机桌面发送按键组合；需手机审批',{key:{type:'string'}}],
  ['desktop_windows','列出本机桌面窗口及位置',{}],
  ['desktop_focus','切换到指定桌面窗口；需手机审批',{window:{type:'string'}}],
  ['desktop_scroll','在本机桌面滚动；需手机审批',{direction:{type:'string',enum:['up','down','left','right']},amount:{type:'integer'},x:{type:'integer'},y:{type:'integer'}}],
  ['desktop_drag','拖动本机桌面坐标；需手机审批',{x:{type:'integer'},y:{type:'integer'},toX:{type:'integer'},toY:{type:'integer'}}],
].map(([name,description,properties])=>({name,description,inputSchema:{type:'object',properties,additionalProperties:false}}));
const writes = new Set(['browser_click','browser_fill','desktop_click','desktop_type','desktop_key','desktop_focus','desktop_scroll','desktop_drag']);
export class CoreTools {
  constructor(config,files,browser,desktop,capabilities) { Object.assign(this,{config,files,browser,desktop,capabilities});this.pending=new Map(); }
  approvals() { return [...this.pending.values()].map(({id,name,args,createdAt})=>({id,name,args,createdAt})); }
  decide(id,allow) {
    const task=this.pending.get(id);if(!task)throw new Error('审批已结束或不存在');
    this.pending.delete(id);clearTimeout(task.timer);
    allow?task.resolve():task.reject(new Error('用户拒绝此操作'));
  }
  async call(name,args={},manual=false) {
    if(!toolSpecs.some(t=>t.name===name))throw new Error('未知工具');
    if(writes.has(name)&&!manual) {
      await new Promise((resolve,reject)=>{
        const id=randomUUID();
        const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('审批超时，操作未执行'));},300000);
        this.pending.set(id,{id,name,args,resolve,reject,timer,createdAt:Date.now()});
      });
    }
    if(name==='local_capabilities')return this.capabilities();
    if(name==='local_files')return this.files.list(args.path);
    if(name==='local_preview') {
      const result=await this.files.preview(args.path);
      if(result.kind==='image')return {image:result.data,mime:result.mime};
      if(result.kind==='text')return {name:result.name,text:result.data.toString('utf8')};
      return {kind:result.kind,name:result.name,previewPath:args.path,note:'PDF 可在 Happy 本机工作台的文件预览中打开'};
    }
    if(name.startsWith('browser_'))return this.browser.call(name.slice(8),args);
    return this.desktop.call(name.slice(8),args);
  }
  close() { for(const t of this.pending.values()){clearTimeout(t.timer);t.reject(new Error('服务已停止'));}this.pending.clear(); }
}
export function mcpContent(result) {
  if(result?.image)return {content:[{type:'image',mimeType:result.mime,data:Buffer.from(result.image).toString('base64')} ]};
  return {content:[{type:'text',text:JSON.stringify(result)}]};
}
