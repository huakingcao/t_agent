import {workflowStore} from './workflow-state.js';
import { genie } from './motion.js';
let rfbModule;const loadRfb=()=>rfbModule||(rfbModule=import('./remote-viewport.js').catch(error=>{rfbModule=null;throw new Error('桌面组件加载失败，请检查连接后重试');}));
const $=selector=>document.querySelector(selector);
const workflow=workflowStore({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)});
const escape=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state={page:'home',status:null,history:[],directory:null,authenticated:false,connectionError:null,connectionState:'loading',recoveryFailures:0,recoveryTimer:null,autoRecoveryId:null,anchor:null,sheetVersion:0,renderVersion:0,fileRequest:0,chatIntent:0,activeChat:null,toastTimer:null,desktopTimer:null,desktopBusy:false};
document.documentElement.classList.toggle('native-app',navigator.userAgent.includes('TarsAgentAndroid/'));
const titles={home:'工作台',sessions:'本机会话',history:'已有工作',files:'文件预览',tools:'本机工具',settings:'连接设置'};
class ApiError extends Error{constructor(message,status,taskNotStarted=false){super(message);this.status=status;this.taskNotStarted=taskNotStarted;}}
async function api(url,options={}) {
  let response;try{response=await fetch(url,{...options,signal:options.signal||AbortSignal.timeout(options.method==='POST'?120000:url==='/api/status'?5000:20000),headers:{'Content-Type':'application/json',...options.headers}});}catch(error){throw new ApiError(error.name==='TimeoutError'?'开发机响应超时，请重试':'无法连接开发机，请检查 Tailscale VPN',0);}
  let data;try{data=await response.json();}catch{throw new ApiError('开发机返回异常，请刷新重试',response.status);}
  if(!response.ok)throw new ApiError(response.status===401?'配对已过期或尚未配对，请重新连接开发机':data.error||'请求失败',response.status,data.taskNotStarted===true);return data;
}
function toast(text){const el=$('#toast');el.textContent=text;el.hidden=false;clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>el.hidden=true,5500);}
async function openSheet(title,html,anchor,kicker='HAPPY LOCAL',chatIntent=null) {
  if(chatIntent!==null&&chatIntent!==state.chatIntent)return null;
  if(chatIntent===null)state.chatIntent++;
  state.activeChat=null;
  state.remoteCleanup?.();state.remoteCleanup=null;
  clearTimeout(state.chatTimer);
  clearTimeout(state.desktopTimer);
  state.sheetVersion++;const version=state.sheetVersion;state.anchor=anchor||document.activeElement;
  $('#sheet-title').textContent=title;$('#sheet-kicker').textContent=kicker;$('#sheet-body').innerHTML=html;$('#overlay').hidden=false;
  $('.shell').inert=true;await genie($('#sheet'),state.anchor,true);if(version===state.sheetVersion)$('#close-sheet').focus();return version;
}
async function closeSheet(){state.remoteCleanup?.();state.remoteCleanup=null;state.chatIntent++;state.activeChat=null;clearTimeout(state.desktopTimer);clearTimeout(state.chatTimer);const version=++state.sheetVersion;await genie($('#sheet'),state.anchor,false);if(version!==state.sheetVersion)return;$('#overlay').hidden=true;$('.shell').inert=false;state.anchor?.focus?.();}
$('#close-sheet').onclick=closeSheet;
$('#overlay').addEventListener('click',e=>{if(e.target===$('#overlay'))closeSheet();});
document.addEventListener('keydown',e=>{
  if($('#overlay').hidden)return;
  if(e.key==='Escape')closeSheet();
  if(e.key==='Tab') {
    const focus=[...$('#sheet').querySelectorAll('button,a[href],input,textarea,select,[tabindex="0"]')].filter(el=>!el.disabled&&el.getClientRects().length);
    if(!focus.length)return;const first=focus[0],last=focus.at(-1);
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  }
});
async function connect(anchor) {
  const version=await openSheet('连接你的开发机',`<p>输入电脑端的工作台配对密钥。密钥保存在电脑上，不是大模型 API Key。</p><form id="pair-form"><div class="fields"><label>工作台配对密钥<input type="password" id="pair-token" autocomplete="off" required placeholder="输入配对密钥"></label></div><div class="actions"><button class="primary" type="submit">配对并进入</button></div></form>`,anchor,'DEVICE PAIRING');
  if(version!==state.sheetVersion)return;const view=$('#sheet-body'),form=view.querySelector('#pair-form'),input=view.querySelector('#pair-token');
  form.onsubmit=async e=>{e.preventDefault();try{try{await api('/api/login',{method:'POST',body:JSON.stringify({token:input.value})});}catch(error){if(![0,502,503,504].includes(error.status))throw error;const headers={Authorization:'Bearer '+input.value};const service=await api('/control/api/status',{headers});if(!service.ok)await api('/control/api/restart',{method:'POST',headers,body:JSON.stringify({requestId:crypto.randomUUID(),reason:'manual'})});await new Promise(r=>setTimeout(r,1500));await api('/api/login',{method:'POST',body:JSON.stringify({token:input.value})});}state.authenticated=true;if(version!==state.sheetVersion)return;await closeSheet();await refresh();}catch(error){toast(error.message);}};
}
$('#connection-button').onclick=e=>state.connectionState==='offline'?refresh():state.authenticated?navigate('settings'):connect(e.currentTarget);
function row(title,meta,action,label='查看'){return `<div class="card row"><div><div class="row-title">${escape(title)}</div><div class="row-meta">${escape(meta)}</div></div><button class="soft-button" ${action}>${label}<span>↗</span></button></div>`;}
function home() {
  const online=state.status?.codexApp?.connected;
  return `<div class="intro"><div><span class="eyebrow">YOUR AGENT, YOUR COMPUTER</span><h2>让工作，继续向前。</h2><p>随时发起任务，回到同一台开发机。</p></div></div>
    <section class="card hero"><div><span class="badge">${online?'桌面 Codex 已连接':'等待连接桌面 Codex'}</span><h2>从这里，开始下一项工作</h2><p>代码、工具与执行环境都在电脑上。手机负责发起、查看与确认。</p><button id="new-task" class="primary"><span>＋</span>发起新任务</button></div><div class="hero-visual" aria-hidden="true"><div class="orbit"><div class="core-cube">⌘</div><i class="orbit-dot"></i></div><small>LOCAL EXECUTION</small></div></section>
    <div class="section-head"><h3>你的工作空间</h3><span>随时接入</span></div><div class="grid">
    <button class="card feature" data-page="history"><span class="glyph">◷</span><h3>已有工作</h3><p>${state.authenticated?state.history.length+' 个本机会话，保留原始记录':'配对后查看原始聊天记录'}</p></button>
    <button class="card feature" data-page="files"><span class="glyph">▤</span><h3>文件预览</h3><p>代码、图片、PDF 与办公文档</p></button>
    <button class="card feature" data-page="tools"><span class="glyph">◈</span><h3>电脑与浏览器</h3><p>查看本机画面，确认 Agent 操作</p></button></div>
    <div class="section-head"><h3>最近的工作</h3><button class="soft-button" data-page="history">全部记录</button></div><div class="list">${state.history.slice(0,4).map(item=>row(item.title||'未命名会话',item.cwd,`data-history="${escape(item.id)}"`)).join('')||'<div class="empty">'+(state.authenticated?'暂无可读取的会话记录':'连接开发机后，已有工作会显示在这里。')+'</div>'}</div>`;
}
async function render() {
  const renderVersion=++state.renderVersion;
  const content=$('#content');content.className='page-enter';$('#page-title').textContent=titles[state.page];
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('selected',b.dataset.page===state.page));
  if(state.page==='home')content.innerHTML=home();
  else if(!state.authenticated&&state.page!=='settings')content.innerHTML=`<div class="card"><h2>${state.connectionState==='offline'?'开发机连接失败':'先连接你的开发机'}</h2><p>${escape(state.connectionError||'首次安装或旧版配对过期后，需要输入工作台配对密钥。')} 配对后即可查看工作记录、预览文件和使用本机工具。</p><button class="primary" id="pair-now">连接开发机</button></div>`;
  else if(state.page==='sessions') {
    const data=await api('/api/codex/threads'),sessions=[...(data.pinnedThreads||[]),...(data.threads||[])].filter(s=>s.kind==='codex'&&s.hostId==='local');
    if(renderVersion!==state.renderVersion)return;content.innerHTML=`<div class="notice">手机与电脑共享同一桌面会话，可同时打开。执行中的追加消息由桌面 Codex 排队处理。</div><div class="actions wrap"><button id="new-task" class="primary">＋ 发起桌面 Codex 新任务</button><button id="refresh-sessions" class="soft-button">刷新</button><button id="legacy-sessions" class="soft-button">旧 Happy 记录</button></div><div class="list">${sessions.map(s=>row(s.title,(s.status==='active'?'正在执行 · ':s.status==='idle'?'待命 · ':'')+(s.cwd||''),`data-history="${escape(s.id)}"`,'打开同一会话')).join('')||'<div class="empty">暂无桌面会话</div>'}</div>`;
  }
  else if(state.page==='history')content.innerHTML=`<div class="notice">这里直接读取原始记录，不迁移或删除已有工作。历史查看不启动 Agent。</div><div class="fields"><label>搜索已有工作<input id="history-search" placeholder="按标题或目录搜索"></label></div><div id="history-list" class="list">${historyRows(state.history)}</div>`;
  else if(state.page==='files') {
    content.innerHTML=`<div class="fields"><label>工作目录<input id="file-directory" value="${escape(state.directory||state.status.roots[0])}"></label></div><div class="actions wrap"><button class="soft-button" id="load-directory">打开目录</button><button class="soft-button" id="parent-directory">上一级</button></div><div id="file-list" class="list"></div>`;await loadFiles();
  } else if(state.page==='tools') {
    content.innerHTML=`<div class="notice">浏览器与桌面操作在开发机执行。现有浏览器登录不会自动复制到独立浏览器。</div><div class="grid"><button class="card feature" id="browser-tabs"><span class="glyph">◎</span><h3>浏览器标签页</h3><p>查看受控浏览器与页面画面</p></button><button class="card feature" id="desktop-screen"><span class="glyph">▣</span><h3>开发机桌面</h3><p>${state.status.desktop.configured?'桌面已配置，等待现场验证':'图形会话尚未接通'}</p></button><button class="card feature" id="load-approvals"><span class="glyph">✓</span><h3>待确认操作</h3><p>批准或拒绝 Agent 请求</p></button></div><div class="section-head"><h3>能力与连接状态</h3></div><div class="card">${state.status.integrations.map(x=>`<div class="state-line"><span>${escape(x.name)}</span><span>${escape(x.state)}</span></div>`).join('')}</div><div id="approval-list" class="list"></div>`;
  } else if(state.page==='settings')content.innerHTML=`<div class="card"><h2>手机接入，电脑执行</h2><p>会话直接连接电脑的 Codex 桌面应用。两端可以同时打开，无需 Happy 登录。</p><div class="state-line"><span>工作台</span><span>${state.connectionState==='offline'?'连接失败':state.authenticated?'已配对':'未配对'}</span></div><div class="state-line"><span>桌面 Codex</span><span>${state.status?.codexApp?.connected?'已连接同一应用':'请打开电脑上的 Codex'}</span></div><div class="state-line"><span>模型与工具</span><span>使用开发机 Codex 配置</span></div><div class="state-line"><span>已有数据</span><span>原位保留</span></div><div class="actions wrap"><button class="primary" id="pair-now">${state.authenticated?'重新配对':'连接开发机'}</button>${state.authenticated?'<button class="soft-button" id="logout">断开此设备</button>':''}</div><div class="notice">手机在外网访问需保持 Tailscale 在线；电脑须开机并保持 Codex 桌面应用打开。</div><div class="actions wrap"><button id="service-status" class="soft-button">工作服务状态</button><button id="service-restart" class="soft-button">重启工作服务</button></div><p id="service-result" role="status"></p></div>`;
  if(renderVersion===state.renderVersion)bind();
}
function historyRows(items){return items.map(x=>row(x.title||'未命名会话',(x.is_pinned?'已置顶 · ':'')+(x.archived?'已归档 · ':'')+x.cwd,`data-history="${escape(x.id)}"`)).join('')||'<div class="empty">没有匹配的工作记录</div>';}
async function navigate(page){state.chatIntent++;state.page=page;history.replaceState(null,'',location.pathname+'#'+page);try{await render();}catch(e){toast(e.message);}}
function bind() {
  if($('#service-status'))$('#service-status').onclick=async()=>{try{const data=await api('/control/api/status');$('#service-result').textContent=data.ok?'工作服务正常 · 独立恢复服务在线':'工作服务不可用 · 恢复服务在线';}catch(error){$('#service-result').textContent=error.message;}};
  if($('#service-restart'))$('#service-restart').onclick=e=>confirmServiceRestart(e.currentTarget).catch(error=>toast(error.message));
  if($('#refresh-sessions'))$('#refresh-sessions').onclick=()=>navigate('sessions');
  if($('#legacy-sessions'))$('#legacy-sessions').onclick=async e=>{try{const sessions=await api('/api/sessions');await openSheet('旧 Happy 记录',sessions.map(s=>`<div class="card"><h3>${escape(s.model||s.agent)}</h3><p>${escape(s.directory)}</p><a class="soft-button" href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">查看 Happy 记录</a></div>`).join(''),e.currentTarget);}catch(e){toast(e.message);}};
  document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>navigate(b.dataset.page));
  document.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>showHistory(b.dataset.history,b));
  if($('#pair-now'))$('#pair-now').onclick=e=>connect(e.currentTarget);
  if($('#new-task'))$('#new-task').onclick=e=>newTask(e.currentTarget);
  if($('#logout'))$('#logout').onclick=async()=>{await api('/api/logout',{method:'POST'});workflow.clear();state.authenticated=false;state.status=null;state.history=[];await refresh();};
  if($('#history-search'))$('#history-search').oninput=e=>{$('#history-list').innerHTML=historyRows(state.history.filter(x=>(x.title+' '+x.cwd).toLowerCase().includes(e.target.value.toLowerCase())));document.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>showHistory(b.dataset.history,b));};
  if($('#load-directory'))$('#load-directory').onclick=()=>loadFiles().catch(e=>toast(e.message));
  if($('#parent-directory'))$('#parent-directory').onclick=()=>{const p=$('#file-directory').value;$('#file-directory').value=p.slice(0,p.lastIndexOf('/'))||'/';loadFiles().catch(e=>toast(e.message));};
  if($('#browser-tabs'))$('#browser-tabs').onclick=e=>browserTabs(e.currentTarget).catch(x=>toast(x.message));
  if($('#desktop-screen'))$('#desktop-screen').onclick=e=>showDesktop(e.currentTarget).catch(x=>toast(x.message));
  if($('#desktop-screen p'))$('#desktop-screen p').textContent=state.status.desktop.available?'实时画面、窗口切换与远程操作':'图形会话当前不可用';
  if($('#load-approvals'))$('#load-approvals').onclick=()=>loadApprovals().catch(e=>toast(e.message));
}
async function showHistory(id,anchor){
  try{await showDesktopChat(id,anchor);}catch(e){toast(e.message);}
}
function turnRows(turns){return [...turns].reverse().map(t=>`<div class="row-meta">${escape(t.status)}${t.error?' · '+escape(JSON.stringify(t.error)):''}</div>`+(t.items||[]).map(i=>{
  if(i.type==='userMessage')return `<div class="message user"><small>你</small>${escape((i.content||[]).map(c=>c.text||c.path||'').join('\n'))}</div>`;
  if(i.type==='agentMessage')return `<div class="message"><small>Codex${i.phase==='commentary'?' · 进度':''}</small>${escape(i.text)}</div>`;
  if(i.type==='reasoning')return '';
  return `<details class="message"><summary>${escape(i.type)} · ${escape(i.status||'')}</summary><pre>${escape(JSON.stringify(i,null,2))}</pre></details>`;
}).join('')).join('');}
async function showDesktopHistory(id,anchor){
  const intent=++state.chatIntent;const data=await api('/api/codex/thread/'+encodeURIComponent(id));
  if(intent!==state.chatIntent)return;if(data.thread?.id!==id)throw new Error('会话记录不一致');
  const version=await openSheet(data.thread.title,`<div class="notice">原始会话记录 · 操作请使用桌面原始输入框</div><button id="history-native" class="primary">操作原始会话</button><div id="chat-messages">${turnRows(data.turns||[])}</div><button id="chat-older" class="soft-button">更早记录</button>`,anchor,'READ ONLY',intent);
  if(version!==state.sheetVersion||intent!==state.chatIntent)return;const view=$('#sheet-body'),older=view.querySelector('#chat-older');let cursor=data.page?.nextCursor;older.hidden=!cursor;
  view.querySelector('#history-native').onclick=e=>showDesktopChat(id,e.currentTarget).catch(x=>toast(x.message));
  older.onclick=async()=>{try{const next=await api('/api/codex/thread/'+encodeURIComponent(id)+'?cursor='+encodeURIComponent(cursor));if(version!==state.sheetVersion||intent!==state.chatIntent)return;if(next.thread?.id!==id)throw new Error('会话记录不一致');view.querySelector('#chat-messages').insertAdjacentHTML('beforeend',turnRows(next.turns||[]));cursor=next.page?.nextCursor;older.hidden=!cursor;}catch(e){toast(e.message);}};
}
async function newTask(anchor){
  if(!state.authenticated)return connect(anchor);
  const savedWorkflow=workflow.read(),draft=savedWorkflow.draft||{};let pending=savedWorkflow.pending;
  let requestId=pending?.requestId||crypto.randomUUID();
  const version=await openSheet('开始 Codex 新任务',`<p>任务由开发机 Codex 执行，使用本机配置、技能和工具。</p><form id="task-form"><div class="fields"><label>工作目录<input id="task-directory" value="${escape(draft.directory||state.status.roots[0])}" required></label><label>模型<select id="task-model" required disabled><option>正在读取开发机模型…</option></select></label><label>思考强度<select id="task-effort" disabled></select></label><div id="task-model-source" class="row-meta"></div><label>你想完成什么？<textarea id="task-prompt" required placeholder="描述任务、目标和需要注意的约束">${escape(draft.prompt||'')}</textarea></label></div><div class="actions"><button class="primary" id="task-submit" type="submit" disabled>发起任务 →</button></div><div id="task-recovery"></div><div id="task-result"></div></form>`,anchor,'CODEX · LOCAL MODELS');
  if(version!==state.sheetVersion)return;const view=$('#sheet-body'),$v=selector=>view.querySelector(selector),current=()=>version===state.sheetVersion&&!$('#overlay').hidden;let catalog,loading=0,sending=false;
  const efforts=()=>{const model=catalog.models.find(m=>m.id===$v('#task-model').value);$v('#task-effort').innerHTML=model.efforts.map(value=>`<option value="${escape(value)}">${escape(value)}</option>`).join('');$v('#task-effort').value=model.id===catalog.defaultModel?catalog.defaultEffort:model.defaultEffort;};
  const loadModels=async()=>{const directory=$v('#task-directory').value;const index=++loading;catalog=null;$v('#task-submit').disabled=true;$v('#task-model').disabled=true;$v('#task-effort').disabled=true;try{const next=await api('/api/models?directory='+encodeURIComponent($v('#task-directory').value));if(version!==state.sheetVersion||index!==loading||directory!==$v('#task-directory').value)return;catalog=next;$v('#task-model').innerHTML=catalog.models.map(m=>`<option value="${escape(m.id)}">${escape(m.name)}</option>`).join('');$v('#task-model').value=catalog.models.some(m=>m.id===draft.model)?draft.model:catalog.defaultModel;efforts();if(catalog.models.find(m=>m.id===$v('#task-model').value)?.efforts.includes(draft.effort))$v('#task-effort').value=draft.effort;$v('#task-model-source').textContent=`${catalog.source} · ${catalog.provider} · ${catalog.models.length} 个模型`;$v('#task-model').disabled=false;$v('#task-effort').disabled=false;$v('#task-submit').disabled=!!pending;}catch(e){if(version===state.sheetVersion)$v('#task-result').textContent=e.message;}};
  $v('#task-model').onchange=efforts;$v('#task-directory').onchange=loadModels;let directoryTimer;$v('#task-directory').oninput=()=>{catalog=null;$v('#task-submit').disabled=true;clearTimeout(directoryTimer);directoryTimer=setTimeout(()=>{if(current())loadModels();},250);};
  const saveDraft=()=>workflow.draft({directory:$v('#task-directory').value,prompt:$v('#task-prompt').value,model:$v('#task-model').value,effort:$v('#task-effort').value});
  $v('#task-form').addEventListener('input',()=>{if(!saveDraft())toast('草稿保存失败，请保留当前界面');});$v('#task-form').addEventListener('change',saveDraft);
  const recoverRequest=original=>{pending=original;$v('#task-submit').disabled=true;$v('#task-recovery').innerHTML='<div class="notice">上一次提交的结果尚未确认。先核查原请求，避免重复创建任务。</div><button id="task-check-request" class="soft-button" type="button">核查原请求</button>';$v('#task-check-request').onclick=async()=>{try{const receipt=await api('/api/tasks/receipt?requestId='+encodeURIComponent(original.requestId));if(!current())return;if(receipt.result){workflow.complete(original.requestId);$v('#task-result').innerHTML='<div class="notice">原任务已被开发机接收。</div><button class="soft-button" id="task-open-chat" data-thread="'+escape(receipt.result.threadId)+'">打开同一桌面会话 ↗</button>';$v('#task-open-chat').onclick=e=>showHistory(receipt.result.threadId,e.currentTarget);$v('#task-recovery').textContent='原请求已确认。要发起其他任务，请重新打开新任务。';}else if(receipt.taskNotStarted){workflow.release(original.requestId);pending=null;requestId=crypto.randomUUID();$v('#task-recovery').textContent='原请求未创建任务，草稿保留，可修改后创建。';$v('#task-submit').disabled=!catalog;$v('#task-submit').textContent='发起任务 →';}else if(!receipt.found){pending=original;$v('#task-recovery').textContent='开发机未记录此请求，可使用同一请求标识重试。';$v('#task-submit').disabled=false;$v('#task-submit').textContent='重试原请求';}else{$v('#task-recovery').firstElementChild.textContent='开发机已记录原请求，结果仍待确认。请查看本机会话，暂不重复创建。';}}catch(error){if(current())toast(error.message);}};};
  const release=document.createElement('button');release.type='button';release.className='soft-button';release.textContent='解除失败请求并保留草稿';$v('#task-form').append(release);release.onclick=async()=>{const original=workflow.read().pending;if(!original)return;try{await api('/api/tasks/release',{method:'POST',body:JSON.stringify({requestId:original.requestId})});workflow.release(original.requestId);if(!current())return;pending=null;requestId=crypto.randomUUID();$v('#task-recovery').textContent='旧请求已解除，可提交当前草稿';$v('#task-submit').disabled=!catalog;$v('#task-submit').textContent='发起任务 →';}catch(error){if(current())toast(error.message);}};
  if(pending)recoverRequest(pending);
  $v('#task-form').onsubmit=async e=>{e.preventDefault();if(!current()||sending||!catalog||$v('#task-model').disabled)return;sending=true;const button=$v('#task-submit');button.disabled=true;button.textContent='正在创建…';const original=workflow.read().pending;if(original&&(original.directory!==$v('#task-directory').value||original.prompt!==$v('#task-prompt').value||original.model!==$v('#task-model').value||original.effort!==$v('#task-effort').value)){sending=false;button.disabled=false;$v('#task-result').textContent='当前草稿与原请求不同，先核查或解除失败请求再提交';return;}const submitted=original||{directory:$v('#task-directory').value,prompt:$v('#task-prompt').value,model:$v('#task-model').value,effort:$v('#task-effort').value,requestId};if(!workflow.pending(submitted)){sending=false;button.disabled=false;toast('无法保存请求标识，请保留界面后重试');return;}try{const data=await api('/api/tasks',{method:'POST',body:JSON.stringify(submitted)});workflow.complete(requestId);if(!current())return;$v('#task-result').innerHTML=`<div class="notice">桌面 Codex · ${escape(data.model)} · ${escape(data.effort)}，任务消息已接收。</div>${data.threadId?`<button class="soft-button" id="task-open-chat" data-thread="${escape(data.threadId)}">打开同一桌面会话 ↗</button>`:'<p>桌面正在准备任务，请稍后刷新会话列表。</p>'}`;if($v('#task-open-chat'))$v('#task-open-chat').onclick=e=>showHistory(data.threadId,e.currentTarget);button.textContent='任务已提交';}catch(e){if(current()){$v('#task-result').textContent=e.message;if(e.taskNotStarted){workflow.release(requestId);pending=null;requestId=crypto.randomUUID();button.disabled=false;button.textContent='发起任务 →';$v('#task-result').textContent=e.message+'；任务未创建，修改后可重新提交';}else{button.disabled=true;button.textContent='等待核查';recoverRequest(submitted);}}}finally{sending=false;}};
  await loadModels();
}
async function loadFiles(){const input=$('#file-directory'),list=$('#file-list');if(!input||!list)return;const request=++state.fileRequest,directory=input.value;const items=await api('/api/files?path='+encodeURIComponent(directory));if(!list.isConnected||request!==state.fileRequest)return;state.directory=directory;list.innerHTML=items.map(item=>row((item.directory?'▤  ':'')+item.name,item.directory?'目录':Math.ceil(item.size/1024)+' KB',`${item.directory?'data-directory':'data-file'}="${escape(item.path)}"`,item.directory?'打开':'预览')).join('')||'<div class="empty">这个目录是空的。</div>';list.querySelectorAll('[data-directory]').forEach(b=>b.onclick=()=>{input.value=b.dataset.directory;loadFiles().catch(e=>toast(e.message));});list.querySelectorAll('[data-file]').forEach(b=>b.onclick=()=>previewFile(b.dataset.file,b).catch(e=>toast(e.message)));}
async function previewFile(path,anchor){const intent=++state.chatIntent;const url='/api/preview?path='+encodeURIComponent(path),response=await fetch(url);if(!response.ok){const data=await response.json();throw new Error(data.error);}if(intent!==state.chatIntent)return;const type=response.headers.get('Content-Type');let html;if(type.startsWith('image/'))html=`<img class="preview-image" src="${escape(url)}" alt="文件预览">`;else if(type.startsWith('application/pdf'))html=navigator.userAgent.includes('TarsAgentAndroid/')?`<p>使用安卓原生预览查看 PDF，文档仍由开发机提供。</p><a class="primary" href="${escape(url)}">打开 PDF 预览</a>`:`<iframe class="preview-pdf" title="PDF 预览" src="${escape(url)}"></iframe><p><a href="${escape(url)}" target="_blank" rel="noopener noreferrer">在浏览器中打开 PDF</a></p>`;else html=`<pre>${escape(await response.text())}</pre>`;await openSheet(path.split('/').at(-1),html,anchor,'FILE PREVIEW',intent);}
async function browserTabs(anchor){const intent=++state.chatIntent;const data=await api('/api/tools',{method:'POST',body:JSON.stringify({name:'browser_tabs',arguments:{}})});if(intent!==state.chatIntent)return;const tabs=JSON.parse(data.content[0].text);const version=await openSheet('开发机浏览器',tabs.map(t=>row(t.title||'新标签页',t.url,`data-tab="${t.id}"`,'查看画面')).join('')||'<div class="empty">暂无标签页。请通过 Agent 打开页面。</div>',anchor,'BROWSER',intent);if(version!==state.sheetVersion)return;$('#sheet-body').querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>showTool('browser_screenshot',{tab:Number(b.dataset.tab)},anchor,'浏览器画面').catch(e=>toast(e.message)));}
async function showTool(name,args,anchor,title){const intent=++state.chatIntent;const data=await api('/api/tools',{method:'POST',body:JSON.stringify({name,arguments:args})});if(intent!==state.chatIntent)return;const image=data.content.find(x=>x.type==='image');await openSheet(title,image?`<img class="preview-image" src="data:${escape(image.mimeType)};base64,${image.data}" alt="开发机画面">`:`<pre>${escape(data.content[0].text)}</pre>`,anchor,'LOCAL TOOL',intent);}
const remoteController=crypto.randomUUID();let remoteSequence=0;
async function showDesktopChat(id,anchor){return showDesktop(anchor,{threadId:id});}
async function showDesktop(anchor,{threadId}={}){
  threadId=threadId||'desktop';
  const seq=++remoteSequence;
  const version=await openSheet(threadId==='desktop'?'开发机实时桌面':'桌面原始会话',`<div class="notice">直接操作电脑上的 Codex。附件、模型、权限和发送按钮均来自桌面。</div><div class="desktop-toolbar"><button id="remote-fit" class="soft-button">实际大小</button><button id="remote-pan" class="soft-button">拖动画面</button><button id="remote-history" class="soft-button" ${threadId==='desktop'?'hidden':''}>只读记录</button><button id="remote-retry" class="soft-button" hidden>重新连接</button><span id="remote-status" role="status">连接中…</span></div><label class="remote-zoom">画面大小<input id="remote-zoom" type="range" min="100" max="1200" step="25" value="100" aria-label="远程画面缩放"></label><div id="remote-screen" class="remote-screen" aria-label="开发机 Codex 实时画面"><div id="remote-surface" class="remote-surface"></div></div><p class="row-meta">放大后点击原始输入框。手机文字只填入已聚焦的电脑输入框，发送请点桌面原始 ↑。</p><form id="remote-text-form" class="desktop-input"><textarea id="remote-text" maxlength="10000" aria-label="填入原始输入框" placeholder="在手机输入文字"></textarea><button id="remote-fill" class="primary" type="submit" disabled>填入</button></form>`,anchor,'NATIVE CODEX');
  if(version!==state.sheetVersion)return;
  const view=$('#sheet-body'),screen=view.querySelector('#remote-screen'),surface=view.querySelector('#remote-surface'),zoomControl=view.querySelector('#remote-zoom'),status=view.querySelector('#remote-status'),fill=view.querySelector('#remote-fill');let rfb=null,lease=null,closed=false,retryTimer=null,retryCount=0,resizeObserver=null,reconnect=null;
  const remoteText=view.querySelector('#remote-text');remoteText.value=workflow.read().remote?.[threadId]||'';remoteText.oninput=()=>{if(!workflow.remote(threadId,remoteText.value))toast('输入草稿保存失败，请保留当前界面');};
  const current=()=>!closed&&version===state.sheetVersion&&!$('#overlay').hidden;
  const offline=()=>{if(!current())return;clearTimeout(retryTimer);rfb?.disconnect();fill.disabled=true;status.textContent='网络已断开，恢复后自动重连';};const online=()=>{if(current()&&reconnect){clearTimeout(retryTimer);retryCount=0;reconnect();}};const visible=()=>{if(!document.hidden&&current()&&fill.disabled)online();};window.addEventListener('offline',offline);window.addEventListener('online',online);document.addEventListener('visibilitychange',visible);
  const cleanup=()=>{if(closed)return;closed=true;clearTimeout(retryTimer);resizeObserver?.disconnect();screen.onscroll=null;window.removeEventListener('offline',offline);window.removeEventListener('online',online);document.removeEventListener('visibilitychange',visible);rfb?.disconnect();api('/api/remote/close',{method:'POST',body:JSON.stringify({controllerId:remoteController,seq,lease})}).catch(()=>{});};state.remoteCleanup=cleanup;
  view.querySelector('#remote-history').onclick=e=>{if(current())showDesktopHistory(threadId,e.currentTarget).catch(x=>toast(x.message));};
  try{
    const connection=await api('/api/remote/open',{method:'POST',body:JSON.stringify({id:threadId,controllerId:remoteController,seq})});lease=connection.lease;
    if(!current()){cleanup();return;}
    if(connection.threadId!==threadId)throw new Error('桌面连接的会话不一致');
    const url=new URL('/api/remote/socket',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';url.searchParams.set('lease',lease);
    const {default:RFB}=await loadRfb();if(!current())return;
    let pan=false,desktopWidth=state.status?.desktop?.width||3440,desktopHeight=state.status?.desktop?.height||1440,zoom=100,initialized=false,viewportFrame=null;
    const updateViewport=()=>{if(!current()||!rfb)return;const scale=surface.clientWidth/desktopWidth;rfb.setViewport({x:screen.scrollLeft/scale,y:screen.scrollTop/scale,width:screen.clientWidth/scale,height:screen.clientHeight/scale,scale});};
    const scrollViewport=()=>{if(viewportFrame!==null)return;viewportFrame=requestAnimationFrame(()=>{viewportFrame=null;updateViewport();});};screen.onscroll=scrollViewport;
    const setZoom=percentage=>{zoom=Math.min(1200,Math.max(100,percentage));const width=Math.max(1,screen.clientWidth*zoom/100);surface.style.width=width+'px';surface.style.height=(width*desktopHeight/desktopWidth)+'px';zoomControl.value=String(zoom);view.querySelector('#remote-fit').textContent=zoom<=100?'实际大小':'适应屏幕';updateViewport();};setZoom(100);
    resizeObserver=new ResizeObserver(()=>{if(current())setZoom(zoom);});resizeObserver.observe(screen);
    const retry=view.querySelector('#remote-retry');retry.onclick=()=>{if(current())showDesktop(anchor,{threadId}).catch(error=>toast(error.message));};
    reconnect=()=>{
      if(!current()||!navigator.onLine)return;clearTimeout(retryTimer);const previous=rfb;rfb=null;previous?.disconnect();surface.replaceChildren();fill.disabled=true;
      const next=new RFB(surface,url.href,{credentials:{password:connection.password}});rfb=next;let firstPaint=false;next.scaleViewport=false;next.resizeSession=false;next.background='#edf0f5';next.qualityLevel=6;next.compressionLevel=2;
      next.addEventListener('connect',()=>{if(current()&&rfb===next){retryCount=0;retry.hidden=true;status.textContent='画面加载中…';fill.disabled=true;desktopWidth=next.desktopSize.width||desktopWidth;desktopHeight=next.desktopSize.height||desktopHeight;if(!initialized&&innerWidth<700){setZoom(desktopWidth/screen.clientWidth*100);screen.scrollLeft=Math.max(0,(surface.clientWidth-screen.clientWidth)/2);screen.scrollTop=Math.max(0,surface.clientHeight-screen.clientHeight);}else setZoom(zoom);updateViewport();initialized=true;}});
      next.addEventListener('framepresented',()=>{if(current()&&rfb===next&&!firstPaint){firstPaint=true;status.textContent='实时连接 · '+threadId.slice(0,8);fill.disabled=false;}});
      next.addEventListener('disconnect',()=>{if(!current()||rfb!==next)return;fill.disabled=true;retry.hidden=false;if(!navigator.onLine){status.textContent='网络已断开，恢复后自动重连';return;}if(++retryCount>5){status.textContent='连接未恢复，请重新连接当前会话';return;}status.textContent='连接中断，正在重连（'+retryCount+'/5）';retryTimer=setTimeout(reconnect,Math.min(15000,1000*2**(retryCount-1)));});
    };reconnect();
    zoomControl.oninput=e=>{if(current())setZoom(Number(e.target.value));};
    view.querySelector('#remote-fit').onclick=()=>{if(current())setZoom(zoom>100?100:desktopWidth/screen.clientWidth*100);};
    view.querySelector('#remote-pan').onclick=e=>{if(!current())return;pan=!pan;surface.style.pointerEvents=pan?'none':'auto';e.currentTarget.classList.toggle('primary',pan);e.currentTarget.textContent=pan?'切回操作':'拖动画面';};
    view.querySelector('#remote-text-form').onsubmit=async e=>{e.preventDefault();if(!current()||fill.disabled)return;const input=view.querySelector('#remote-text'),text=input.value;if(!text)return;fill.disabled=true;try{const receipt=await api('/api/remote/text',{method:'POST',body:JSON.stringify({lease,text})});if(receipt.threadId!==threadId)throw new Error('输入目标不一致');if(current()){input.value='';workflow.remote(threadId,'');status.textContent='文字已填入；点击桌面原始发送按钮';}}catch(error){if(current())toast(error.message);}finally{if(current())fill.disabled=false;}};
  }catch(e){if(current()){status.textContent=e.message;fill.disabled=true;}cleanup();throw e;}
}
async function loadApprovals(){const items=await api('/api/approvals');$('#approval-list').innerHTML='<div class="section-head"><h3>待确认操作</h3></div>'+items.map(x=>`<div class="card"><h3>${escape(x.name)}</h3><pre class="tool-output">${escape(JSON.stringify(x.args,null,2))}</pre><div class="actions"><button class="soft-button" data-decision="false" data-id="${x.id}">拒绝</button><button class="primary" data-decision="true" data-id="${x.id}">批准执行</button></div></div>`).join('')+(items.length?'':'<div class="empty">当前没有待确认操作。</div>');document.querySelectorAll('[data-decision]').forEach(b=>b.onclick=async()=>{try{await api('/api/approvals',{method:'POST',body:JSON.stringify({id:b.dataset.id,allow:b.dataset.decision==='true'})});await loadApprovals();}catch(e){toast(e.message);}});}
let refreshing=null;
function connectionLabel(){const labels={loading:'连接中…',unpaired:'需要配对',offline:'连接失败 · 重试',connected:state.status?.codexApp?.connected?'开发机在线':'已配对 · Codex 未连接'};$('#connection-label').textContent=labels[state.connectionState];$('.connection-pill .live-dot').classList.toggle('pending',state.connectionState!=='connected');$('#connection-button').title=state.connectionError||'开发机连接';}
async function refresh(){
  if(refreshing)return refreshing;
  refreshing=(async()=>{state.connectionState='loading';connectionLabel();if(!state.status)await render();
    try{state.status=await api('/api/status');state.authenticated=true;state.connectionState='connected';state.connectionError=null;state.recoveryFailures=0;state.autoRecoveryId=null;clearTimeout(state.recoveryTimer);}
    catch(error){state.connectionError=error.message;state.connectionState=error.status===401?'unpaired':'offline';if(error.status===401){state.authenticated=false;state.status=null;state.history=[];}}
    if(state.connectionState==='connected'){try{state.history=await api('/api/history');}catch(error){toast('已有记录暂时不可用：'+error.message);}}
    await render();connectionLabel();
    if(state.connectionState==='offline'){toast(state.connectionError);scheduleRecovery();}
  })().finally(()=>refreshing=null);return refreshing;
}
const fragment=new URLSearchParams(location.hash.slice(1));if(fragment.has('pair')){const token=fragment.get('pair');history.replaceState(null,'',location.pathname);try{await api('/api/login',{method:'POST',body:JSON.stringify({token})});}catch(e){toast(e.message);}}
await refresh();
if(state.connectionState==='unpaired')await connect($('#connection-button'));
async function followFragment(){const page=location.hash.slice(1);if(page==='new-task'){await navigate('sessions');await newTask($('#new-task'));}else if(titles[page]&&page!==state.page)await navigate(page);}
await followFragment();window.addEventListener('hashchange',()=>followFragment().catch(error=>toast(error.message)));
if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('/sw.js').catch(()=>{});
setInterval(()=>{if(state.authenticated&&state.page==='tools'&&$('#overlay').hidden)loadApprovals().catch(()=>{});},5000);

// All application-owned choices use the same surface, including Android WebView selects.
let choiceClose=null;
function choose(select){
  if(select.disabled)return;choiceClose?.();
  const overlay=document.createElement('div');overlay.className='choice-overlay';
  const card=document.createElement('div');card.className='choice-card';card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-label',select.getAttribute('aria-label')||select.closest('label')?.childNodes[0]?.textContent||'选择');
  const previous=document.activeElement;let closing=false;const dismiss=()=>{if(closing)return;closing=true;choiceClose=null;const done=()=>{overlay.remove();previous?.focus();};if(matchMedia('(prefers-reduced-motion:reduce)').matches)done();else card.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'translateY(20px) scale(.94)'}],{duration:160,fill:'forwards'}).finished.catch(()=>{}).then(done);};choiceClose=dismiss;
  for(const option of select.options){if(option.hidden)continue;const button=document.createElement('button');button.type='button';button.className=option.selected?'primary':'soft-button';button.textContent=option.textContent;button.disabled=option.disabled;button.onclick=()=>{if(!select.isConnected)return dismiss();select.value=option.value;select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));dismiss();};card.append(button);}
  const cancel=document.createElement('button');cancel.className='soft-button';cancel.textContent='取消';cancel.onclick=dismiss;card.append(cancel);overlay.append(card);overlay.onclick=e=>{if(e.target===overlay)dismiss();};overlay.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss();}if(e.key==='Tab'){const buttons=[...card.querySelectorAll('button:not(:disabled)')],index=buttons.indexOf(document.activeElement);e.preventDefault();buttons[(index+(e.shiftKey?-1:1)+buttons.length)%buttons.length]?.focus();}};
  document.body.append(overlay);card.querySelector('button:not(:disabled)')?.focus();
}
document.addEventListener('pointerdown',e=>{if(e.target instanceof HTMLSelectElement){e.preventDefault();choose(e.target);}},true);
document.addEventListener('keydown',e=>{if(e.target instanceof HTMLSelectElement&&['Enter',' '].includes(e.key)){e.preventDefault();choose(e.target);}},true);

document.documentElement.classList.toggle('native-app',navigator.userAgent.includes('TarsAgentAndroid/'));
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&$('#overlay').hidden)refresh();});

function scheduleRecovery(){
  if(document.hidden||!navigator.onLine)return;
  clearTimeout(state.recoveryTimer);state.recoveryFailures++;
  if(state.recoveryFailures<3){const retry=()=>{if($('#overlay').hidden)refresh();else state.recoveryTimer=setTimeout(retry,2000);};state.recoveryTimer=setTimeout(retry,state.recoveryFailures*2000);return;}
  state.autoRecoveryId=state.autoRecoveryId||crypto.randomUUID();
  (async()=>{try{const service=await api('/control/api/status');if(service.ok){state.recoveryTimer=setTimeout(refresh,15000);return;}if(service.recovering||service.cooldownMs>0){toast('工作服务正在恢复，稍后自动重连');}else{await api('/control/api/restart',{method:'POST',body:JSON.stringify({requestId:state.autoRecoveryId,reason:'auto'})});toast('已启动工作服务恢复');}state.recoveryTimer=setTimeout(refresh,3000);}catch(error){toast('独立恢复服务：'+error.message);state.recoveryTimer=setTimeout(refresh,15000);}})();
}
async function confirmServiceRestart(anchor){
  const version=await openSheet('重启工作服务',`<p>远程画面会暂时断开。电脑上的 Codex 会话继续保留，恢复后重新连接。此操作只重启工作台服务。</p><div class="actions"><button id="restart-cancel" class="soft-button">取消</button><button id="restart-confirm" class="primary">重启服务</button></div><p id="restart-result" role="status"></p>`,anchor,'SERVICE RECOVERY');if(version!==state.sheetVersion)return;const view=$('#sheet-body'),button=view.querySelector('#restart-confirm'),result=view.querySelector('#restart-result'),requestId=crypto.randomUUID();view.querySelector('#restart-cancel').onclick=closeSheet;
  button.onclick=async()=>{if(version!==state.sheetVersion||button.disabled)return;button.disabled=true;result.textContent='正在重启工作服务…';try{await api('/control/api/restart',{method:'POST',body:JSON.stringify({requestId,reason:'manual'})});if(version!==state.sheetVersion)return;result.textContent='工作服务已重启，正在重新连接…';await new Promise(r=>setTimeout(r,1500));if(version!==state.sheetVersion)return;await closeSheet();await refresh();}catch(error){if(version===state.sheetVersion){result.textContent=error.message;button.disabled=false;}}};
}
