import { promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {parseRandr} from './display-settings.mjs';
const run=promisify(execFile);
export class DesktopTools {
  constructor(config) { this.config=config; this.frames=new Map(); this.queue=Promise.resolve(); }
  options() {
    if (!this.config.desktopDisplay) throw new Error('桌面尚未连接：需要配置当前图形会话 DISPLAY 并核对权限');
    return {env:{...process.env,DISPLAY:this.config.desktopDisplay,XAUTHORITY:this.config.desktopXauthority||process.env.XAUTHORITY},timeout:10000,maxBuffer:20*1024*1024,encoding:'buffer'};
  }
  async displayModes() {
    const {stdout}=await run('xrandr',['--query'],this.options());return parseRandr(stdout.toString());
  }
  async setDisplayMode(output,mode) {
    const data=await this.displayModes();
    if(!data.outputs.some(o=>o.id===output&&o.modes.some(m=>m.id===mode)))throw new Error('显示模式已不可用');
    await run('xrandr',['--output',output,'--mode',mode],this.options());return this.geometry();
  }
  async geometry() {
    const {stdout}=await run(this.config.xdotool||'xdotool',['getdisplaygeometry'],this.options());
    const [width,height]=stdout.toString().trim().split(/\s+/).map(Number);
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw new Error('桌面尺寸不可读取');
    return {width,height};
  }
  async status() {
    try { return {configured:!!this.config.desktopDisplay,available:true,...await this.geometry()}; }
    catch(e) { return {configured:!!this.config.desktopDisplay,available:false,error:e.message}; }
  }
  async frame() {
    const dimensions=await this.geometry();
    const result=await this.call('screenshot');
    const frame={id:randomUUID(),...dimensions,createdAt:Date.now()};
    this.frames.set(frame.id,frame);
    for(const [id,f] of this.frames)if(Date.now()-f.createdAt>30000)this.frames.delete(id);
    while(this.frames.size>20)this.frames.delete(this.frames.keys().next().value);
    return {...frame,mime:result.mime,data:result.image.toString('base64')};
  }
  async input(frameId,action,args) {
    const frame=this.frames.get(frameId);
    if(!frame||Date.now()-frame.createdAt>30000)throw new Error('画面已过期，请刷新后操作');
    const current=await this.geometry();
    if(frame.width!==current.width||frame.height!==current.height||(frame.originX||0)!==(current.originX||0)||(frame.originY||0)!==(current.originY||0))throw new Error('桌面尺寸已变化，请刷新画面');
    if(!['click','type','key','scroll','drag','focus'].includes(action))throw new Error('不支持此桌面操作');
    return this.call(action,args);
  }
  async call(action,args={}) {
    if(['screenshot','windows'].includes(action))return this.execute(action,args);
    const operation=this.queue.then(()=>this.execute(action,args));
    this.queue=operation.catch(()=>{});return operation;
  }
  async pasteUnicode(text,options) {
    // Preserve the current clipboard payload (including images) while using a reliable Unicode paste.
    let previous=Buffer.alloc(0),target='UTF8_STRING';
    try {
      const targets=(await run('xclip',['-selection','clipboard','-out','-target','TARGETS'],{...options,timeout:1000})).stdout.toString().split(/\s+/);
      target=['image/png','text/uri-list','UTF8_STRING','STRING'].find(value=>targets.includes(value))||'UTF8_STRING';
      previous=(await run('xclip',['-selection','clipboard','-out','-target',target],{...options,timeout:1000})).stdout;
    }catch{}
    const select=(value,type='UTF8_STRING')=>new Promise((resolve,reject)=>{
      const child=spawn('xclip',['-selection','clipboard','-in','-target',type],{env:options.env,stdio:['pipe','ignore','ignore']});
      child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(new Error('桌面文本通道不可用')));child.stdin.on('error',reject);child.stdin.end(value);
    });
    try {
      await select(text);
      await run(this.config.xdotool||'xdotool',['key','--clearmodifiers','ctrl+v'],options);
      await new Promise(resolve=>setTimeout(resolve,250));
    } finally {await select(previous,target);}
    return {ok:true};
  }
  async execute(action,args={}) {
    const options=this.options();
    if(action==='paste'){if(typeof args.text!=='string'||args.text.length>10000)throw new Error('输入文本无效');return this.pasteUnicode(args.text,options);}
    if(action==='screenshot') {
      const code="import sys,os\ntry:\n import mss,mss.tools\nexcept ImportError:\n from PIL import ImageGrab\n import io\n image=ImageGrab.grab(xdisplay=os.environ['DISPLAY']); output=io.BytesIO(); image.save(output,format='PNG'); sys.stdout.buffer.write(output.getvalue())\nelse:\n with mss.mss() as screen:\n  shot=screen.grab(screen.monitors[0]); sys.stdout.buffer.write(mss.tools.to_png(shot.rgb,shot.size))";
      const {stdout}=await run(this.config.pythonExecutable||'python3',['-c',code],options);return {image:stdout,mime:'image/png'};
    }
    const binary=this.config.xdotool || 'xdotool';
    let command;
    if(action==='windows') {
      const {stdout}=await run('wmctrl',['-lG'],options);
      return stdout.toString().trim().split('\n').filter(Boolean).map(line=>{
        const match=line.match(/^(0x[0-9a-f]+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+\S+\s*(.*)$/i);
        return match?{id:match[1],x:Number(match[3]),y:Number(match[4]),width:Number(match[5]),height:Number(match[6]),title:match[7]}:null;
      }).filter(Boolean);
    }
    const dimensions=await this.geometry();
    const point=(x,y)=>{
      if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=dimensions.width||y>=dimensions.height)throw new Error('坐标超出当前桌面');
    };
    if(action==='click') {
      point(args.x,args.y);
      const count=args.count??1;if(![1,2].includes(count))throw new Error('点击次数无效');
      command=['mousemove',String(args.x),String(args.y),'click','--repeat',String(count),'--delay','100',String(args.button||1)];
      if(![1,2,3].includes(args.button||1))throw new Error('鼠标按键无效');
    } else if(action==='type') {
      if(typeof args.text!=='string'||args.text.length>10000)throw new Error('输入文本无效');
      if(/[^\x00-\x7f]/.test(args.text))return this.pasteUnicode(args.text,options);
      command=['type','--clearmodifiers','--delay','12','--',args.text];
    } else if(action==='key') {
      if(typeof args.key!=='string'||!/^[a-zA-Z0-9_+]{1,80}$/.test(args.key))throw new Error('按键组合无效');
      command=['key','--clearmodifiers',args.key];
    } else if(action==='scroll') {
      const amount=args.amount??3;
      if(!Number.isInteger(amount)||amount<1||amount>20||!['up','down','left','right'].includes(args.direction))throw new Error('滚动参数无效');
      command=['click','--repeat',String(amount),'--delay','30',String({up:4,down:5,left:6,right:7}[args.direction])];
      if(args.x!==undefined||args.y!==undefined){point(args.x,args.y);command=['mousemove',String(args.x),String(args.y),...command];}
    } else if(action==='drag') {
      point(args.x,args.y);point(args.toX,args.toY);
      try { await run(binary,['mousemove',String(args.x),String(args.y),'mousedown','1','mousemove',String(args.toX),String(args.toY)],options); }
      finally { await run(binary,['mouseup','1'],options); }
      return {ok:true};
    } else if(action==='focus') {
      if(typeof args.window!=='string'||!/^0x[0-9a-f]{1,16}$/i.test(args.window))throw new Error('窗口 ID 无效');
      const windows=await this.call('windows');if(!windows.some(w=>w.id===args.window))throw new Error('窗口不存在，请重新列出窗口');
      await run('wmctrl',['-ia',args.window],options);return {ok:true};
    } else throw new Error('未知桌面操作');
    await run(binary,command,options);return {ok:true};
  }
}
