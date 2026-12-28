const title=document.querySelector('#title'),content=document.querySelector('#content'),status=document.querySelector('#status');
let pageCleanup=()=>{};
const message=error=>status.textContent=String(error?.message||error);
const actionStates=new WeakMap();
function unavailable(button,value){const state=actionStates.get(button);state.unavailable=value;button.disabled=state.busy||value;}
const action=(label,call)=>{const button=document.createElement('button');const state={busy:false,unavailable:false};actionStates.set(button,state);button.textContent=label;button.onclick=async()=>{
 if(state.busy||state.unavailable)return;
 state.busy=true;button.disabled=true;
 try{const result=await call();status.textContent=JSON.stringify(result,null,2);}catch(error){message(error);}
 finally{state.busy=false;button.disabled=state.unavailable;}
};return button;};
function render(page){pageCleanup();pageCleanup=()=>{};content.replaceChildren();status.textContent='';
 if(page==='home'){title.textContent='一体化电脑应用';const cards=document.createElement('div');cards.className='cards';for(const [name,text] of [['内嵌私有组网','产品随包管理核心，首次账号登录与系统授权由向导完成。'],['开发机 Agent','保持原Codex任务、模型与skills，兼容适配器连接原始执行域。'],['远程桌面服务','捕获与媒体运行于用户图形会话，网络服务独立托管。']]){const card=document.createElement('section');card.className='card';const heading=document.createElement('h2');heading.textContent=name;const paragraph=document.createElement('p');paragraph.textContent=text;card.append(heading,paragraph);cards.append(card);}content.append(cards);return;}
 if(page==='updates'){
  title.textContent='应用更新';const card=document.createElement('section');card.className='card';
  const note=document.createElement('p');note.textContent='选择本产品的签名发布清单。准备阶段可取消；开始安装后由系统服务完成切换与故障恢复。请使用同一发布渠道提供的签名清单。';
  const details=document.createElement('pre');details.setAttribute('aria-live','polite');
  let alive=true,polling=false;
  const prepare=action('选择清单并准备',()=>window.tars.prepareUpdate()),cancel=action('取消准备',()=>window.tars.cancelUpdate()),install=action('安装已验证更新',()=>window.tars.installUpdate());
  details.textContent='正在检查已有更新缓存…';unavailable(cancel,true);unavailable(install,true);
  const phases={idle:'等待选择发布清单',verifying:'正在验证发布者',downloading:'正在下载并验证归档',prepared:'更新准备就绪',installing:'系统正在更新，请等待完成',completed:'系统更新已完成',failed:'更新未完成，可以重新准备',cancelled:'已取消准备'};
  async function poll(){if(polling||!alive)return;polling=true;try{
   const state=await window.tars.updateStatus();if(!alive)return;
   details.textContent=[phases[state.phase]||state.phase,state.version?'版本：'+state.version:'',state.sourceCommit?'源码：'+state.sourceCommit:'',
    state.total?'下载：'+Math.floor(state.bytes/state.total*100)+'%':'',state.error?'说明：'+state.error:'',state.message||'',state.system?'系统：'+JSON.stringify(state.system):''].filter(Boolean).join('\n');
   unavailable(prepare,['verifying','downloading','installing'].includes(state.phase));unavailable(cancel,!['verifying','downloading'].includes(state.phase));
   unavailable(install,state.phase!=='prepared'||!state.managed||!['linux','win32'].includes(state.platform));
  }catch(error){if(alive)message(error)}finally{polling=false}}
  const buttons=document.createElement('div');buttons.className='actions';buttons.append(prepare,cancel,install);card.append(note,details,buttons);content.append(card);
  const timer=setInterval(poll,300);pageCleanup=()=>{alive=false;clearInterval(timer)};poll();return;
 }
 if(page==='network'){title.textContent='应用内私有组网';const card=document.createElement('section');card.className='card';const paragraph=document.createElement('p');paragraph.textContent='使用应用内的私有网络连接你的设备。先启动核心并登录，再启用仅限私有网络访问的 HTTPS 入口。';const buttons=document.createElement('div');buttons.className='actions';buttons.append(action('启动包内核心',()=>window.tars.prepareNetwork()),action('读取核心状态',()=>window.tars.networkStatus()),action('登录私有网络',async()=>{const result=await window.tars.loginNetwork();if(result.alreadyConnected)return {message:'私有网络已连接，无需重复登录'};if(!result.loginUrl)throw new Error('登录未生成授权地址，请重试');await window.tars.openAuthentication(result.loginUrl);return {message:'已打开私有网络授权页面，请完成登录'};}),action('启用手机私有 HTTPS 入口',()=>{status.textContent='正在验证私有 HTTPS 和工作服务；首次申请证书可能需要约两分钟…';return window.tars.enablePrivateHttps()}),action('停止包内核心',()=>window.tars.stopNetwork()));card.append(paragraph,buttons);content.append(card);return;}
 title.textContent={tasks:'开发机任务',desktop:'桌面服务',settings:'服务与恢复'}[page];
 const card=document.createElement('section');card.className='card';const buttons=document.createElement('div');buttons.className='actions';
 const paragraph=document.createElement('p');paragraph.textContent='电脑应用管理独立工作服务；任务使用原 Codex 执行与历史。网络与工作服务独立托管，断线后可查看状态并恢复。';card.append(paragraph,buttons);content.append(card);
 buttons.append(action('启动电脑工作服务',()=>window.tars.startWorkstation()),action('读取工作服务状态',()=>window.tars.workstationStatus()));
 if(page==='settings'||page==='desktop'){
  const fields=document.createElement('div');fields.className='fields';
  const field=(label,type='text')=>{const wrapper=document.createElement('label');wrapper.textContent=label;const input=document.createElement('input');input.type=type;wrapper.append(input);fields.append(wrapper);return input;};
  const directory=field('电脑工作目录'),runtime=field('媒体 Python 运行时完整路径'),context=field('本机 Codex 工作上下文 ID');
  let alive=true;pageCleanup=()=>{alive=false};
  window.tars.workstationStatus().then(saved=>{if(!alive)return;directory.value=saved.directories?.[0]||'';context.value=saved.codexContext||'';status.textContent='已读取原配置；重启后无需重新配对。网络开机启动，桌面服务在工作用户登录后恢复。';}).catch(error=>{if(alive)message(error)});
  const mediaNote=document.createElement('p');mediaNote.textContent='完整安装包已包含媒体运行时。保留空白即可使用随包版本；只有需要诊断替代运行时才填写路径。';fields.append(mediaNote);card.append(fields);
  buttons.append(action('停止电脑工作服务',()=>window.tars.stopWorkstation()),action('重启电脑工作服务',()=>window.tars.restartWorkstation()),
   action('保存工作服务配置',()=>window.tars.configureWorkstation({...directory.value?{directory:directory.value}:{},...runtime.value?{mediaPython:runtime.value}:{},...context.value?{codexContext:context.value}:{}})),
   action('显示电脑配对密钥',async()=>{const key=await window.tars.workstationPairingKey();let output=card.querySelector('.pairing-key');if(!output){output=document.createElement('input');output.className='pairing-key';output.type='password';output.readOnly=true;output.setAttribute('aria-label','电脑配对密钥');card.append(output);}output.value=key;return {ready:true,note:'可点击显示/隐藏或复制密钥，切换页面后隐藏'};}));
  buttons.append(action('显示/隐藏配对密钥',()=>{const output=card.querySelector('.pairing-key');if(!output)throw new Error('请先点击显示电脑配对密钥');output.type=output.type==='password'?'text':'password';return {visible:output.type==='text'};}),action('复制电脑配对密钥',()=>window.tars.copyWorkstationPairingKey()));
  return;
 }
 const list=document.createElement('div');list.className='task-list';card.append(list);
 const request=(route,body)=>window.tars.workstationRequest({method:body?'POST':'GET',route,body});
 buttons.append(action('读取原 Codex 任务',async()=>{const data=await request('api/codex/threads');list.replaceChildren();for(const row of [...data.pinnedThreads||[],...data.threads||[]]){
  const item=document.createElement('section');item.className='card';const heading=document.createElement('h2');heading.textContent=row.title||'未命名任务';const location=document.createElement('p');location.textContent=row.cwd||'';
  item.append(heading,location,action('读取此任务历史',async()=>{const history=await request('api/codex/thread/'+encodeURIComponent(row.id));let details=item.querySelector('pre');if(!details){details=document.createElement('pre');item.append(details);}details.textContent=JSON.stringify(history,null,2);return {read:true};}));list.append(item);
 }return {count:list.childElementCount};}));
 const fields=document.createElement('div');fields.className='fields';card.append(fields);
 const field=(label,tag='input')=>{const wrapper=document.createElement('label');wrapper.textContent=label;const input=document.createElement(tag);wrapper.append(input);fields.append(wrapper);return input;};
 const directory=field('任务工作目录'),model=field('电脑原始模型','select'),effort=field('思考强度','select'),prompt=field('任务内容','textarea');
 let catalog=[];
 const updateEffort=()=>{effort.replaceChildren();const current=catalog.find(value=>value.id===model.value);for(const value of current?.efforts||[]){const option=document.createElement('option');option.value=value;option.textContent=value;effort.append(option);}effort.value=current?.defaultEffort||effort.value;};model.onchange=updateEffort;
 fields.append(action('读取工作目录模型',async()=>{const data=await request('api/models?directory='+encodeURIComponent(directory.value));catalog=data.models;model.replaceChildren();for(const row of catalog){const option=document.createElement('option');option.value=row.id;option.textContent=row.name||row.id;model.append(option);}model.value=data.defaultModel||model.value;updateEffort();return {count:catalog.length};}),
  action('创建原 Codex 任务',()=>window.tars.createWorkstationTask({directory:directory.value,prompt:prompt.value,model:model.value,effort:effort.value})),
  action('查询原任务回执',()=>window.tars.workstationTaskReceipt(false)),action('解除未执行的原请求',()=>window.tars.workstationTaskReceipt(true)));
}
document.querySelectorAll('[data-page]').forEach(button=>button.onclick=()=>render(button.dataset.page));render('home');
