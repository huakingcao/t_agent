import { genie } from './motion.js';
const $=selector=>document.querySelector(selector);
const escape=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state={page:'home',status:null,history:[],directory:null,authenticated:false,anchor:null,sheetVersion:0,toastTimer:null,desktopTimer:null,desktopBusy:false};
const titles={home:'工作台',sessions:'本机会话',history:'已有工作',files:'文件预览',tools:'本机工具',settings:'连接设置'};
async function api(url,options={}) {
  const response=await fetch(url,{...options,headers:{'Content-Type':'application/json',...options.headers}});
  const data=await response.json();if(!response.ok)throw new Error(data.error||'请求失败');return data;
}
function toast(text){const el=$('#toast');el.textContent=text;el.hidden=false;clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>el.hidden=true,5500);}
async function openSheet(title,html,anchor,kicker='HAPPY LOCAL') {
  clearTimeout(state.chatTimer);
  clearTimeout(state.desktopTimer);
  state.sheetVersion++;const version=state.sheetVersion;state.anchor=anchor||document.activeElement;
  $('#sheet-title').textContent=title;$('#sheet-kicker').textContent=kicker;$('#sheet-body').innerHTML=html;$('#overlay').hidden=false;
  $('.shell').inert=true;await genie($('#sheet'),state.anchor,true);if(version===state.sheetVersion)$('#close-sheet').focus();
}
async function closeSheet(){clearTimeout(state.desktopTimer);clearTimeout(state.chatTimer);const version=++state.sheetVersion;await genie($('#sheet'),state.anchor,false);if(version!==state.sheetVersion)return;$('#overlay').hidden=true;$('.shell').inert=false;state.anchor?.focus?.();}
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
  await openSheet('连接你的开发机',`<p>输入电脑端的工作台配对密钥。密钥保存在电脑上，不是大模型 API Key。</p><form id="pair-form"><div class="fields"><label>工作台配对密钥<input type="password" id="pair-token" autocomplete="off" required placeholder="输入配对密钥"></label></div><div class="actions"><button class="primary" type="submit">配对并进入</button></div></form>`,anchor,'DEVICE PAIRING');
  $('#pair-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/login',{method:'POST',body:JSON.stringify({token:$('#pair-token').value})});state.authenticated=true;await closeSheet();await refresh();}catch(error){toast(error.message);}};
}
$('#connection-button').onclick=e=>state.authenticated?navigate('settings'):connect(e.currentTarget);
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
  const content=$('#content');content.className='page-enter';$('#page-title').textContent=titles[state.page];
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('selected',b.dataset.page===state.page));
  if(state.page==='home')content.innerHTML=home();
  else if(!state.authenticated&&state.page!=='settings')content.innerHTML='<div class="card"><h2>先连接你的开发机</h2><p>配对后即可查看工作记录、预览文件和使用本机工具。</p><button class="primary" id="pair-now">连接开发机</button></div>';
  else if(state.page==='sessions') {
    const data=await api('/api/codex/threads'),sessions=[...(data.pinnedThreads||[]),...(data.threads||[])].filter(s=>s.kind==='codex'&&s.hostId==='local');
    content.innerHTML=`<div class="notice">手机与电脑共享同一桌面会话，可同时打开。执行中的追加消息由桌面 Codex 排队处理。</div><div class="actions wrap"><button id="new-task" class="primary">＋ 发起桌面 Codex 新任务</button><button id="refresh-sessions" class="soft-button">刷新</button><button id="legacy-sessions" class="soft-button">旧 Happy 记录</button></div><div class="list">${sessions.map(s=>row(s.title,(s.status==='active'?'正在执行 · ':s.status==='idle'?'待命 · ':'')+(s.cwd||''),`data-history="${escape(s.id)}"`,'打开同一会话')).join('')||'<div class="empty">暂无桌面会话</div>'}</div>`;
  }
  else if(state.page==='history')content.innerHTML=`<div class="notice">这里直接读取原始记录，不迁移或删除已有工作。历史查看不启动 Agent。</div><div class="fields"><label>搜索已有工作<input id="history-search" placeholder="按标题或目录搜索"></label></div><div id="history-list" class="list">${historyRows(state.history)}</div>`;
  else if(state.page==='files') {
    content.innerHTML=`<div class="fields"><label>工作目录<input id="file-directory" value="${escape(state.directory||state.status.roots[0])}"></label></div><div class="actions wrap"><button class="soft-button" id="load-directory">打开目录</button><button class="soft-button" id="parent-directory">上一级</button></div><div id="file-list" class="list"></div>`;await loadFiles();
  } else if(state.page==='tools') {
    content.innerHTML=`<div class="notice">浏览器与桌面操作在开发机执行。现有浏览器登录不会自动复制到独立浏览器。</div><div class="grid"><button class="card feature" id="browser-tabs"><span class="glyph">◎</span><h3>浏览器标签页</h3><p>查看受控浏览器与页面画面</p></button><button class="card feature" id="desktop-screen"><span class="glyph">▣</span><h3>开发机桌面</h3><p>${state.status.desktop.configured?'桌面已配置，等待现场验证':'图形会话尚未接通'}</p></button><button class="card feature" id="load-approvals"><span class="glyph">✓</span><h3>待确认操作</h3><p>批准或拒绝 Agent 请求</p></button></div><div class="section-head"><h3>能力与连接状态</h3></div><div class="card">${state.status.integrations.map(x=>`<div class="state-line"><span>${escape(x.name)}</span><span>${escape(x.state)}</span></div>`).join('')}</div><div id="approval-list" class="list"></div>`;
  } else if(state.page==='settings')content.innerHTML=`<div class="card"><h2>手机接入，电脑执行</h2><p>会话直接连接电脑的 Codex 桌面应用。两端可以同时打开，无需 Happy 登录。</p><div class="state-line"><span>工作台</span><span>${state.authenticated?'已配对':'未配对'}</span></div><div class="state-line"><span>桌面 Codex</span><span>${state.status?.codexApp?.connected?'已连接同一应用':'请打开电脑上的 Codex'}</span></div><div class="state-line"><span>模型与工具</span><span>使用开发机 Codex 配置</span></div><div class="state-line"><span>已有数据</span><span>原位保留</span></div><div class="actions wrap"><button class="primary" id="pair-now">${state.authenticated?'重新配对':'连接开发机'}</button>${state.authenticated?'<button class="soft-button" id="logout">断开此设备</button>':''}</div><div class="notice">手机在外网访问需保持 Tailscale 在线；电脑须开机并保持 Codex 桌面应用打开。</div></div>`;
  bind();
}
function historyRows(items){return items.map(x=>row(x.title||'未命名会话',(x.is_pinned?'已置顶 · ':'')+(x.archived?'已归档 · ':'')+x.cwd,`data-history="${escape(x.id)}"`)).join('')||'<div class="empty">没有匹配的工作记录</div>';}
async function navigate(page){state.page=page;history.replaceState(null,'',location.pathname+'#'+page);try{await render();}catch(e){toast(e.message);}}
function bind() {
  if($('#refresh-sessions'))$('#refresh-sessions').onclick=()=>navigate('sessions');
  if($('#legacy-sessions'))$('#legacy-sessions').onclick=async e=>{try{const sessions=await api('/api/sessions');await openSheet('旧 Happy 记录',sessions.map(s=>`<div class="card"><h3>${escape(s.model||s.agent)}</h3><p>${escape(s.directory)}</p><a class="soft-button" href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">查看 Happy 记录</a></div>`).join(''),e.currentTarget);}catch(e){toast(e.message);}};
  document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>navigate(b.dataset.page));
  document.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>showHistory(b.dataset.history,b));
  if($('#pair-now'))$('#pair-now').onclick=e=>connect(e.currentTarget);
  if($('#new-task'))$('#new-task').onclick=e=>newTask(e.currentTarget);
  if($('#logout'))$('#logout').onclick=async()=>{await api('/api/logout',{method:'POST'});state.authenticated=false;state.status=null;state.history=[];await refresh();};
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
async function showDesktopChat(id,anchor){
  const data=await api('/api/codex/thread/'+encodeURIComponent(id));
  await openSheet(data.thread.title,`<div class="notice">同一桌面会话 · 两端可同时打开</div><div class="actions wrap"><button id="chat-open-desktop" class="soft-button">在电脑打开</button><button id="chat-desktop" class="soft-button">桌面画面与审批</button><button id="chat-refresh" class="soft-button">刷新</button></div><div id="chat-status" class="row-meta"></div><button id="chat-older" class="soft-button">更早记录</button><div id="chat-messages"></div><form id="chat-form"><div class="fields"><label>追加到同一会话<textarea id="chat-text" required maxlength="50000" placeholder="发送给电脑上的 Codex"></textarea></label></div><button id="chat-send" class="primary" type="submit">发送</button><div id="chat-result" role="status"></div></form>`,anchor,'DESKTOP CODEX');
  const version=state.sheetVersion,turns=new Map();let cursor=data.page?.nextCursor,requestId=crypto.randomUUID(),sending=false;
  const paint=d=>{for(const t of d.turns||[])turns.set(t.id,t);$('#chat-messages').innerHTML=turnRows([...turns.values()].sort((a,b)=>(b.startedAt||0)-(a.startedAt||0)));$('#chat-status').textContent='桌面状态：'+(d.thread.status?.type||'未知')+' · '+id;};paint(data);$('#chat-older').hidden=!cursor;
  const refresh=async()=>{if(version!==state.sheetVersion||$('#overlay').hidden)return;try{if(!document.hidden){const d=await api('/api/codex/thread/'+encodeURIComponent(id));if(version!==state.sheetVersion)return;paint(d);}}catch(e){if(version===state.sheetVersion)$('#chat-status').textContent=e.message;}finally{if(version===state.sheetVersion)state.chatTimer=setTimeout(refresh,4000);}};
  $('#chat-refresh').onclick=()=>{clearTimeout(state.chatTimer);refresh();};
  $('#chat-older').onclick=async()=>{try{const d=await api('/api/codex/thread/'+encodeURIComponent(id)+'?cursor='+encodeURIComponent(cursor));if(version!==state.sheetVersion)return;paint(d);cursor=d.page?.nextCursor;$('#chat-older').hidden=!cursor;}catch(e){toast(e.message);}};
  $('#chat-open-desktop').onclick=async()=>{try{await api('/api/codex/open',{method:'POST',body:JSON.stringify({id})});toast('已在电脑打开同一会话');}catch(e){toast(e.message);}};
  $('#chat-desktop').onclick=e=>showDesktop(e.currentTarget);
  $('#chat-form').onsubmit=async e=>{e.preventDefault();if(sending)return;sending=true;$('#chat-send').disabled=true;try{await api('/api/codex/message',{method:'POST',body:JSON.stringify({id,text:$('#chat-text').value,requestId})});if(version!==state.sheetVersion)return;$('#chat-text').value='';$('#chat-result').textContent='桌面已接收；正在执行时会作为追加消息处理';requestId=crypto.randomUUID();clearTimeout(state.chatTimer);await refresh();}catch(e){if(version===state.sheetVersion)$('#chat-result').textContent=e.message;}finally{sending=false;if(version===state.sheetVersion)$('#chat-send').disabled=false;}};
  state.chatTimer=setTimeout(refresh,4000);
}
async function newTask(anchor){
  if(!state.authenticated)return connect(anchor);
  const requestId=crypto.randomUUID();
  await openSheet('开始 Codex 新任务',`<p>任务由开发机 Codex 执行，使用本机配置、技能和工具。</p><form id="task-form"><div class="fields"><label>工作目录<input id="task-directory" value="${escape(state.status.roots[0])}" required></label><label>模型<select id="task-model" required disabled><option>正在读取开发机模型…</option></select></label><label>思考强度<select id="task-effort" disabled></select></label><div id="task-model-source" class="row-meta"></div><label>你想完成什么？<textarea id="task-prompt" required placeholder="描述任务、目标和需要注意的约束"></textarea></label></div><div class="actions"><button class="primary" id="task-submit" type="submit" disabled>发起任务 →</button></div><div id="task-result"></div></form>`,anchor,'CODEX · LOCAL MODELS');
  const version=state.sheetVersion;let catalog,loading=0;
  const efforts=()=>{const model=catalog.models.find(m=>m.id===$('#task-model').value);$('#task-effort').innerHTML=model.efforts.map(value=>`<option value="${escape(value)}">${escape(value)}</option>`).join('');$('#task-effort').value=model.id===catalog.defaultModel?catalog.defaultEffort:model.defaultEffort;};
  const loadModels=async()=>{const index=++loading;$('#task-submit').disabled=true;$('#task-model').disabled=true;$('#task-effort').disabled=true;try{const next=await api('/api/models?directory='+encodeURIComponent($('#task-directory').value));if(version!==state.sheetVersion||index!==loading)return;catalog=next;$('#task-model').innerHTML=catalog.models.map(m=>`<option value="${escape(m.id)}">${escape(m.name)}</option>`).join('');$('#task-model').value=catalog.defaultModel;efforts();$('#task-model-source').textContent=`${catalog.source} · ${catalog.provider} · ${catalog.models.length} 个模型`;$('#task-model').disabled=false;$('#task-effort').disabled=false;$('#task-submit').disabled=false;}catch(e){if(version===state.sheetVersion)$('#task-result').textContent=e.message;}};
  $('#task-model').onchange=efforts;$('#task-directory').onchange=loadModels;
  $('#task-form').onsubmit=async e=>{e.preventDefault();if(!catalog||$('#task-model').disabled)return;const button=$('#task-submit');button.disabled=true;button.textContent='正在创建…';try{const data=await api('/api/tasks',{method:'POST',body:JSON.stringify({directory:$('#task-directory').value,prompt:$('#task-prompt').value,model:$('#task-model').value,effort:$('#task-effort').value,requestId})});$('#task-result').innerHTML=`<div class="notice">桌面 Codex · ${escape(data.model)} · ${escape(data.effort)}，任务消息已接收。</div>${data.threadId?`<button class="soft-button" id="task-open-chat" data-thread="${escape(data.threadId)}">打开同一桌面会话 ↗</button>`:'<p>桌面正在准备任务，请稍后刷新会话列表。</p>'}`;if($('#task-open-chat'))$('#task-open-chat').onclick=e=>showHistory(data.threadId,e.currentTarget);button.textContent='任务已提交';}catch(e){$('#task-result').textContent=e.message;button.disabled=false;button.textContent='检查并重试';}};
  await loadModels();
}
async function loadFiles(){const directory=$('#file-directory').value;const items=await api('/api/files?path='+encodeURIComponent(directory));state.directory=directory;$('#file-list').innerHTML=items.map(item=>row((item.directory?'▤  ':'')+item.name,item.directory?'目录':Math.ceil(item.size/1024)+' KB',`${item.directory?'data-directory':'data-file'}="${escape(item.path)}"`,item.directory?'打开':'预览')).join('')||'<div class="empty">这个目录是空的。</div>';document.querySelectorAll('[data-directory]').forEach(b=>b.onclick=()=>{$('#file-directory').value=b.dataset.directory;loadFiles().catch(e=>toast(e.message));});document.querySelectorAll('[data-file]').forEach(b=>b.onclick=()=>previewFile(b.dataset.file,b).catch(e=>toast(e.message)));}
async function previewFile(path,anchor){const url='/api/preview?path='+encodeURIComponent(path),response=await fetch(url);if(!response.ok){const data=await response.json();throw new Error(data.error);}const type=response.headers.get('Content-Type');let html;if(type.startsWith('image/'))html=`<img class="preview-image" src="${escape(url)}" alt="文件预览">`;else if(type.startsWith('application/pdf'))html=navigator.userAgent.includes('TarsAgentAndroid/')?`<p>使用安卓原生预览查看 PDF，文档仍由开发机提供。</p><a class="primary" href="${escape(url)}">打开 PDF 预览</a>`:`<iframe class="preview-pdf" title="PDF 预览" src="${escape(url)}"></iframe><p><a href="${escape(url)}" target="_blank" rel="noopener noreferrer">在浏览器中打开 PDF</a></p>`;else html=`<pre>${escape(await response.text())}</pre>`;await openSheet(path.split('/').at(-1),html,anchor,'FILE PREVIEW');}
async function browserTabs(anchor){const data=await api('/api/tools',{method:'POST',body:JSON.stringify({name:'browser_tabs',arguments:{}})});const tabs=JSON.parse(data.content[0].text);await openSheet('开发机浏览器',tabs.map(t=>row(t.title||'新标签页',t.url,`data-tab="${t.id}"`,'查看画面')).join('')||'<div class="empty">暂无标签页。请通过 Agent 打开页面。</div>',anchor,'BROWSER');document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>showTool('browser_screenshot',{tab:Number(b.dataset.tab)},anchor,'浏览器画面').catch(e=>toast(e.message)));}
async function showTool(name,args,anchor,title){const data=await api('/api/tools',{method:'POST',body:JSON.stringify({name,arguments:args})});const image=data.content.find(x=>x.type==='image');await openSheet(title,image?`<img class="preview-image" src="data:${escape(image.mimeType)};base64,${image.data}" alt="开发机画面">`:`<pre>${escape(data.content[0].text)}</pre>`,anchor,'LOCAL TOOL');}
async function showDesktop(anchor){
  await openSheet('开发机桌面',`<div class="desktop-toolbar"><label class="desktop-enable"><input id="desktop-enable" class="checkbox" type="checkbox">允许操作</label><select id="desktop-mode" aria-label="鼠标操作"><option value="click">单击</option><option value="double">双击</option><option value="right">右键</option><option value="drag">拖动</option></select><button id="desktop-refresh" class="soft-button" title="刷新画面">↻</button><span id="desktop-state" role="status">连接中…</span></div><div class="desktop-viewport"><img id="desktop-image" alt="开发机实时桌面" draggable="false"></div><label class="desktop-zoom">缩放<input id="desktop-zoom" type="range" min="100" max="350" value="100" step="25"></label><div class="desktop-toolbar"><button class="soft-button" data-desktop-key="Escape" title="Escape">Esc</button><button class="soft-button" data-desktop-key="Return" title="回车">↵</button><button class="soft-button" data-desktop-key="super_L" title="开始菜单">⊞</button><button class="soft-button" data-desktop-key="ctrl+c" title="复制">复制</button><button class="soft-button" data-desktop-key="ctrl+v" title="粘贴">粘贴</button><button class="soft-button" data-desktop-scroll="up" title="向上滚动">↑</button><button class="soft-button" data-desktop-scroll="down" title="向下滚动">↓</button></div><form id="desktop-type-form" class="desktop-input"><input id="desktop-text" aria-label="发送到电脑的文字" placeholder="发送到电脑的文字" maxlength="10000"><button class="primary" type="submit">输入</button></form>`,anchor,'REMOTE DESKTOP');
  const version=state.sheetVersion;let frame=null,start=null;
  const image=$('#desktop-image'),status=$('#desktop-state');
  const windowSelector=document.createElement('select');windowSelector.id='desktop-window';windowSelector.setAttribute('aria-label','切换桌面窗口');windowSelector.innerHTML='<option value="">切换窗口</option>';
  $('.desktop-toolbar').append(windowSelector);
  api('/api/desktop/windows').then(windows=>{if(version!==state.sheetVersion)return;for(const window of windows){const option=document.createElement('option');option.value=window.id;option.textContent=window.title||window.id;windowSelector.append(option);}}).catch(error=>toast(error.message));
  const refresh=async()=>{
    if(version!==state.sheetVersion||$('#overlay').hidden)return;
    try {
      if(!state.desktopBusy&&!document.hidden){const next=await api('/api/desktop/frame');if(version!==state.sheetVersion)return;await new Promise((resolve,reject)=>{const preload=new Image();preload.onload=resolve;preload.onerror=reject;preload.src=`data:${next.mime};base64,${next.data}`;});if(version!==state.sheetVersion)return;frame=next;image.src=`data:${next.mime};base64,${next.data}`;status.textContent=`${next.width} × ${next.height}`;}
    } catch(e){status.textContent=e.message;}
    if(version===state.sheetVersion)state.desktopTimer=setTimeout(refresh,1800);
  };
  const point=e=>{const rect=image.getBoundingClientRect();return {x:Math.min(frame.width-1,Math.max(0,Math.floor((e.clientX-rect.left)/rect.width*frame.width))),y:Math.min(frame.height-1,Math.max(0,Math.floor((e.clientY-rect.top)/rect.height*frame.height)))};};
  const input=async(action,args,frameId=frame?.id)=>{
    if(!$('#desktop-enable').checked)return toast('请先开启允许操作');
    if(!frameId||state.desktopBusy)return;
    state.desktopBusy=true;status.textContent='执行中…';
    try {await api('/api/desktop/input',{method:'POST',body:JSON.stringify({frameId,action,arguments:args})});}
    catch(e){toast(e.message);}
    finally {state.desktopBusy=false;clearTimeout(state.desktopTimer);if(version===state.sheetVersion)await refresh();}
  };
  windowSelector.onchange=()=>{if(windowSelector.value)input('focus',{window:windowSelector.value});};
  image.onpointerdown=e=>{if(!frame||!$('#desktop-enable').checked)return;start={...point(e),clientX:e.clientX,clientY:e.clientY,id:frame.id};if($('#desktop-mode').value==='drag'){image.setPointerCapture(e.pointerId);e.preventDefault();}};
  image.onpointercancel=()=>{start=null;};
  image.onpointerup=e=>{if(!start||!frame)return;const from=start;start=null;const mode=$('#desktop-mode').value,to=point(e);if(mode==='drag')input('drag',{x:from.x,y:from.y,toX:to.x,toY:to.y},from.id);else if(Math.hypot(e.clientX-from.clientX,e.clientY-from.clientY)<8)input('click',{...to,button:mode==='right'?3:1,count:mode==='double'?2:1},from.id);};
  const touchMode=()=>{image.style.touchAction=$('#desktop-enable').checked&&$('#desktop-mode').value==='drag'?'none':'pan-x pan-y';};
  $('#desktop-enable').onchange=touchMode;$('#desktop-mode').onchange=touchMode;
  $('#desktop-zoom').oninput=e=>{image.style.width=e.target.value+'%';};
  $('#desktop-refresh').onclick=()=>{clearTimeout(state.desktopTimer);refresh();};
  document.querySelectorAll('[data-desktop-key]').forEach(b=>b.onclick=()=>input('key',{key:b.dataset.desktopKey}));
  document.querySelectorAll('[data-desktop-scroll]').forEach(b=>b.onclick=()=>input('scroll',{direction:b.dataset.desktopScroll,amount:3}));
  $('#desktop-type-form').onsubmit=async e=>{e.preventDefault();if(!$('#desktop-enable').checked)return toast('请先开启允许操作');const text=$('#desktop-text').value;if(!text)return;await input('type',{text});};
  await refresh();
}
async function loadApprovals(){const items=await api('/api/approvals');$('#approval-list').innerHTML='<div class="section-head"><h3>待确认操作</h3></div>'+items.map(x=>`<div class="card"><h3>${escape(x.name)}</h3><pre class="tool-output">${escape(JSON.stringify(x.args,null,2))}</pre><div class="actions"><button class="soft-button" data-decision="false" data-id="${x.id}">拒绝</button><button class="primary" data-decision="true" data-id="${x.id}">批准执行</button></div></div>`).join('')+(items.length?'':'<div class="empty">当前没有待确认操作。</div>');document.querySelectorAll('[data-decision]').forEach(b=>b.onclick=async()=>{try{await api('/api/approvals',{method:'POST',body:JSON.stringify({id:b.dataset.id,allow:b.dataset.decision==='true'})});await loadApprovals();}catch(e){toast(e.message);}});}
async function refresh(){try{state.status=await api('/api/status');state.authenticated=true;state.history=await api('/api/history');}catch{state.authenticated=false;}$('#connection-label').textContent=state.authenticated?(state.status?.codexApp?.connected?'开发机在线':'工作台已连接'):'等待配对';$('.connection-pill .live-dot').classList.toggle('pending',!state.authenticated);await render();}
const fragment=new URLSearchParams(location.hash.slice(1));if(fragment.has('pair')){const token=fragment.get('pair');history.replaceState(null,'',location.pathname);try{await api('/api/login',{method:'POST',body:JSON.stringify({token})});}catch(e){toast(e.message);}}
await refresh();
async function followFragment(){const page=location.hash.slice(1);if(page==='new-task'){await navigate('sessions');await newTask($('#new-task'));}else if(titles[page]&&page!==state.page)await navigate(page);}
await followFragment();window.addEventListener('hashchange',()=>followFragment().catch(error=>toast(error.message)));
if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('/sw.js').catch(()=>{});
setInterval(()=>{if(state.authenticated&&state.page==='tools'&&$('#overlay').hidden)loadApprovals().catch(()=>{});},5000);
