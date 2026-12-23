import {DesktopTools} from './desktop.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile),worker=fileURLToPath(new URL('../scripts/windows-desktop.ps1',import.meta.url));

export function validateWindowsInput(action,args,dimensions){
  const point=(x,y)=>{if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=dimensions.width||y>=dimensions.height)throw new Error('坐标超出当前桌面');};
  if(action==='click'){point(args.x,args.y);if(![1,2].includes(args.count??1)||![1,2,3].includes(args.button??1))throw new Error('点击参数无效');}
  else if(action==='drag'){point(args.x,args.y);point(args.toX,args.toY);}
  else if(action==='type'){if(typeof args.text!=='string'||args.text.length>10000)throw new Error('输入文本无效');}
  else if(action==='key'){if(typeof args.key!=='string'||!/^(?:ctrl|alt|shift|super_L|super_l|[a-zA-Z0-9]|Escape|Return|Tab|BackSpace|Delete|Left|Right|Up|Down|Home|End|Page_Up|Page_Down|F(?:[1-9]|1[0-2]))(?:\+(?:ctrl|alt|shift|super_L|super_l|[a-zA-Z0-9]|Escape|Return|Tab|BackSpace|Delete|Left|Right|Up|Down|Home|End|Page_Up|Page_Down|F(?:[1-9]|1[0-2])))*$/.test(args.key))throw new Error('按键组合无效');}
  else if(action==='scroll'){if(!['up','down','left','right'].includes(args.direction)||!Number.isInteger(args.amount??3)||(args.amount??3)<1||(args.amount??3)>20)throw new Error('滚动参数无效');if(args.x!==undefined||args.y!==undefined)point(args.x,args.y);}
  else if(action==='focus'){if(typeof args.window!=='string'||!/^0x[0-9a-f]{1,16}$/i.test(args.window))throw new Error('窗口 ID 无效');}
  else if(!['geometry','screenshot','windows'].includes(action))throw new Error('未知桌面操作');
}
export class WindowsDesktopTools extends DesktopTools {
  async worker(action,args={}){
    const request=Buffer.from(JSON.stringify({action,args})).toString('base64');
    const {stdout}=await run(this.config.powershellExecutable||'powershell.exe',['-NoProfile','-NonInteractive','-STA','-File',worker,'-RequestBase64',request],{timeout:20000,maxBuffer:32*1024*1024,windowsHide:true,encoding:'utf8'});
    return JSON.parse(stdout.trim());
  }
  async displayModes(){return this.worker('displayModes');}
  async setDisplayMode(output,mode){const data=await this.displayModes();if(!data.outputs.some(o=>o.id===output&&o.modes.some(m=>m.id===mode)))throw new Error('显示模式已不可用');return this.worker('setDisplayMode',{output,mode});}
  async geometry(){return this.worker('geometry');}
  async status(){try{return {configured:true,available:true,...await this.geometry()};}catch(e){return {configured:true,available:false,error:'Windows 交互桌面不可用：'+e.message};}}
  async execute(action,args={}){
    const dimensions=await this.geometry();validateWindowsInput(action,args,dimensions);
    if(action==='focus'){const windows=await this.worker('windows');if(!windows.some(w=>w.id===args.window))throw new Error('窗口不存在，请重新列出窗口');}
    const data=await this.worker(action,args);
    return action==='screenshot'?{image:Buffer.from(data.data,'base64'),mime:'image/png'}:data;
  }
}
