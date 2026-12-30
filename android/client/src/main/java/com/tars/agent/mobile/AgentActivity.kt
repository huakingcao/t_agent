package com.tars.agent.mobile

import android.app.Application
import android.os.Bundle
import android.content.Intent
import android.net.VpnService
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import com.tars.agent.mobile.network.EmbeddedNetwork
import com.tars.agent.mobile.network.EmbeddedVpnService
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.collect

/** New client entry point. No reference to legacy Activity, views, sheets or stores. */
class AgentActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { AgentTheme { AgentRoot() } }
    }
}
class AgentViewModel(application: Application) : AndroidViewModel(application) {
    private val defaultHost = HostGateway(application)
    private val defaultRemote = RemoteTasks(defaultHost, viewModelScope)
    private val defaultDesktop = DesktopStream(defaultHost, viewModelScope,application)
    val registry=WorkstationRegistry(application,viewModelScope)
    val selected=kotlinx.coroutines.flow.MutableStateFlow<WorkstationSession?>(null)
    val host get()=selected.value?.host ?: defaultHost
    val remote get()=selected.value?.tasks ?: defaultRemote
    val desktop get()=selected.value?.desktop ?: defaultDesktop
    val phone = PhoneTasks(application, viewModelScope)
    fun select(id:String){val next=registry.session(id);registry.default(id);if(selected.value!==next){desktop.close();selected.value=next};remote.connect()}
    fun connectAddress(address:String){
        val normalized=validateHost(address)
        val record=registry.devices.value.firstOrNull{it.endpoint==normalized}
            ?: registry.add("工作电脑 ${registry.devices.value.size+1}",normalized)
        select(record.id)
    }
    fun remove(id:String){if(selected.value?.record?.id==id){desktop.close();selected.value=null};registry.remove(id)}
    init{
        // The saved computer catalogue is the source of truth on every cold start.
        // A missing last-selection entry must not route back to the built-in workstation.
        (registry.default() ?: registry.devices.value.firstOrNull()?.id)?.let{id->selected.value=registry.session(id)}
    }
    suspend fun checkpoint(){withContext(Dispatchers.IO){host.checkpoint()}}
    override fun onCleared() { desktop.close(); registry.close(); super.onCleared() }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun AgentRoot(vm: AgentViewModel = viewModel()) {
    var screen by rememberSaveable { mutableStateOf("home") }
    var chat by rememberSaveable { mutableStateOf("") }
    var sheet by rememberSaveable { mutableStateOf<String?>(null) }
    var desktopFullscreen by rememberSaveable {mutableStateOf(false)}
    val selectedHost by vm.selected.collectAsStateWithLifecycle()
    val devices by vm.registry.devices.collectAsStateWithLifecycle()
    val registryError by vm.registry.error.collectAsStateWithLifecycle()
    val phone by vm.phone.state.collectAsStateWithLifecycle()
    val remote by vm.remote.state.collectAsStateWithLifecycle()
    val taskLifecycle=androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    val currentRemote=vm.remote
    DisposableEffect(taskLifecycle){
        val observer=androidx.lifecycle.LifecycleEventObserver{_,event->if(event==androidx.lifecycle.Lifecycle.Event.ON_STOP){vm.viewModelScope.launch(NonCancellable){vm.checkpoint()}}}
        taskLifecycle.addObserver(observer);onDispose{taskLifecycle.removeObserver(observer)}
    }
    LaunchedEffect(currentRemote,screen,chat){
        if(screen=="history"&&chat.isNotBlank())taskLifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED){
            while(isActive){delay(2000);currentRemote.refreshLatest(chat)}
        }
    }
    val workstationIdentity=selectedHost?.record?.id ?: "default:${vm.host.endpoint}"
    var previousWorkstation by rememberSaveable {mutableStateOf(workstationIdentity)}
    LaunchedEffect(workstationIdentity){
        if(previousWorkstation!=workstationIdentity){
            previousWorkstation=workstationIdentity
            // A history route belongs to its original computer. Switching an
            // address or removing a device must never reuse that thread ID.
            if(screen=="history"){chat="";screen="remote"}
            if(sheet in listOf("pair","new-task","workstation-files","workstation-tools","power"))sheet=null
        }
    }
    BackHandler(sheet != null || screen != "home") { if(sheet != null)sheet=null else screen="home" }
    Box(Modifier.fillMaxSize()) {
    Scaffold(modifier=if(sheet!=null)Modifier.clearAndSetSemantics{} else Modifier,containerColor=Awr.background, topBar={
        if(screen!="desktop"||!desktopFullscreen){
        TopAppBar(title={ Text(when(screen){"phone"->"手机 Agent";"phone-chat"->"手机本地任务";"remote"->"开发机 Agent";"history"->"开发机历史";"desktop"->"远程桌面";else->"HkAagent"}) },
            actions={ IconButton(onClick={sheet="devices"}) { Icon(Icons.Outlined.Computer,"选择工作电脑") };IconButton(onClick={sheet="settings"}) { Icon(Icons.Outlined.Settings,"连接与设置") } },
            colors=TopAppBarDefaults.topAppBarColors(containerColor=Awr.background))
        }
    },bottomBar={
        if(screen!="desktop"||!desktopFullscreen){
        Row(Modifier.fillMaxWidth().navigationBarsPadding().height(IntrinsicSize.Min)) {
            listOf(Triple("home","工作台",Icons.Outlined.Home),Triple("remote","开发机",Icons.Outlined.Computer),
                Triple("desktop","桌面",Icons.Outlined.DesktopWindows),Triple("phone","手机",Icons.Outlined.Smartphone)).forEach { (route,label,icon)->
                val selected=screen.startsWith(route)||(route=="remote"&&screen=="history")
                Column(Modifier.weight(1f).fillMaxHeight().heightIn(min=72.dp).semantics(mergeDescendants=true){}
                    .selectable(selected=selected,role=Role.Tab,onClick={screen=route;if(route=="phone")vm.phone.list();if(route=="remote")vm.remote.connect()})
                    .padding(horizontal=4.dp,vertical=10.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Surface(color=if(selected)MaterialTheme.colorScheme.secondaryContainer else Awr.background,shape=Awr.shape){Icon(icon,null,Modifier.padding(horizontal=14.dp,vertical=4.dp),tint=if(selected)Awr.accent else Awr.muted)}
                    Text(label,style=MaterialTheme.typography.labelSmall,maxLines=1,softWrap=false,color=if(selected)Awr.accent else Awr.muted)
                }
            }
        }
        }
    }) { padding ->
        when(screen) {
            "home" -> LazyColumn(Modifier.fillMaxSize().padding(padding).padding(horizontal=20.dp),verticalArrangement=Arrangement.spacedBy(16.dp),contentPadding=PaddingValues(bottom=24.dp)) {
                item { Panel(Modifier.fillMaxWidth()) {
                    Text("我的电脑 · ${devices.size} 台",style=MaterialTheme.typography.titleLarge)
                    Text("当前：${selectedHost?.record?.name ?: vm.host.endpoint}",style=MaterialTheme.typography.bodyMedium)
                    devices.forEach{device->
                        Action((if(selectedHost?.record?.id==device.id)"当前 · " else "连接 · ")+device.name,Modifier.fillMaxWidth()){
                            vm.select(device.id)
                        }
                    }
                    Action("选择或添加电脑",Modifier.fillMaxWidth()){sheet="devices"}
                } }
                item { Text("三个独立工作空间",style=MaterialTheme.typography.headlineMedium,modifier=Modifier.padding(vertical=16.dp)) }
                item { Panel(Modifier.fillMaxWidth()) { Text("开发机 Agent",style=MaterialTheme.typography.titleLarge);Text("保留电脑上的任务、模型与skills。手机发起和操作，电脑执行。");Action("进入开发机任务",Modifier.fillMaxWidth()){screen="remote";vm.remote.connect()} } }
                item { Panel(Modifier.fillMaxWidth()) { Text("远程桌面",style=MaterialTheme.typography.titleLarge);Text("实时画面、直接操作、键盘、画质与显示设置。");Action("进入远程桌面",Modifier.fillMaxWidth()){screen="desktop"};Action("电脑电源与重启",Modifier.fillMaxWidth()){sheet="power"} } }
                item { Panel(Modifier.fillMaxWidth()) { Text("手机本地 Agent",style=MaterialTheme.typography.titleLarge);Text("手机独立DeepSeek / GLM Key。会话与工具在手机执行，不依赖开发机。");Action("进入手机 Agent",Modifier.fillMaxWidth()){screen="phone";vm.phone.list()} } }
            }
            "phone" -> LazyColumn(Modifier.fillMaxSize().padding(padding).padding(horizontal=20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                if(phone.error!=null||phone.result!=null)item{Notice(phone.error,phone.result)}
                item{Action("手机模型与 Key",Modifier.fillMaxWidth()){sheet="providers"}}
                item{Action("手机工作文件与附件",Modifier.fillMaxWidth()){sheet="phone-files"}}
                items(phone.profiles,key={it.optString("id")}) { profile -> Action("新建 · ${profile.optString("kind")} / ${profile.optString("model")}",Modifier.fillMaxWidth(),!phone.busy) {vm.phone.create(profile.optString("id")){id->chat=id;screen="phone-chat";vm.phone.select(id)}} }
                if(phone.sessions.isEmpty())item {Text("还没有本地任务。配置手机模型后即可开始。",modifier=Modifier.padding(12.dp))}
                items(phone.sessions,key={it.optString("id")}) { session -> Panel(Modifier.fillMaxWidth()) {Text(session.optString("title"));Text(taskPhaseLabel(session.optString("phase")),color=Awr.muted);Action("打开本地会话",Modifier.fillMaxWidth()){chat=session.optString("id");screen="phone-chat";vm.phone.select(chat)}} }
            }
            "phone-chat" -> {
                var draft by rememberSaveable(chat) { mutableStateOf(vm.phone.draft(chat)) }
                val messages=phone.selected?.optJSONArray("messages").objects()
                val conversation=rememberLazyListState()
                var following by rememberSaveable(chat){mutableStateOf(true)}
                val scope=rememberCoroutineScope()
                LaunchedEffect(chat){conversation.interactionSource.interactions.collect{event->
                    when(event){is DragInteraction.Start->following=false;is DragInteraction.Stop,is DragInteraction.Cancel->{
                        snapshotFlow{conversation.isScrollInProgress}.first{!it};following=!conversation.canScrollForward
                    }}
                }}
                LaunchedEffect(chat,phone.selected?.optLong("version")){
                    if(following&&messages.isNotEmpty())conversation.scrollToItem(messages.lastIndex)
                }
                Column(Modifier.fillMaxSize().padding(padding).imePadding().padding(horizontal=16.dp)) {
                    Notice(phone.error,phone.selected?.optString("error"))
                    Text("手机本地 · ${taskPhaseLabel(phone.selected?.optString("phase"))}",color=Awr.muted)
                    Action("手机模型、权限与文件",Modifier.fillMaxWidth()){sheet="phone-session"}
                    LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=conversation,verticalArrangement=Arrangement.spacedBy(10.dp),contentPadding=PaddingValues(vertical=12.dp)) {
                        items(messages) { message -> PhoneMessage(message) }
                    }
                    if(!following&&messages.isNotEmpty())Action("回到最新消息",Modifier.fillMaxWidth()){following=true;scope.launch{conversation.animateScrollToItem(messages.lastIndex)}}
                    phone.approval?.let { approval -> Panel(Modifier.fillMaxWidth()) {Text("手机工具审批");PhoneApprovalArguments(approval){sheet="phone-approval"};Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(12.dp)){Action("拒绝",Modifier.weight(1f).fillMaxHeight()){vm.phone.approve(chat,false)};Action("批准",Modifier.weight(1f).fillMaxHeight()){vm.phone.approve(chat,true)}}} }
                    OutlinedTextField(draft,{draft=it;vm.phone.draft(chat,it)},Modifier.fillMaxWidth().heightIn(min=88.dp,max=180.dp),label={Text("手机本地任务输入")},maxLines=5)
                    val running=phone.selected?.optString("phase") in listOf("queued","running","approval")
                    Action(if(running)"停止手机任务" else "发送手机任务",Modifier.fillMaxWidth(),!phone.busy) {
                        if(running)vm.phone.stop(chat)else{val submitted=draft;vm.phone.submit(chat,submitted).invokeOnCompletion{if(vm.phone.draft(chat).isEmpty())draft=""}}
                    }
                }
            }
            "remote" -> {
                var query by rememberSaveable {mutableStateOf("")}
                val shown=remember(remote.threads,query){remote.threads.filter{query.isBlank()||it.optString("title").contains(query,true)||it.optString("cwd").contains(query,true)}}
                LazyColumn(Modifier.fillMaxSize().padding(padding).padding(horizontal=20.dp),verticalArrangement=Arrangement.spacedBy(12.dp),contentPadding=PaddingValues(bottom=24.dp)) {
                    item{Text("当前电脑：${selectedHost?.record?.name ?: "默认工作机"}",color=Awr.muted)}
                    if(remote.error!=null||remote.result!=null)item{Notice(remote.error,remote.result)}
                    item{Action("配对开发机",Modifier.fillMaxWidth()){sheet="pair"}}
                    item{Action("新建开发机任务",Modifier.fillMaxWidth()){sheet="new-task"}}
                    item{Action("工作机文件与预览",Modifier.fillMaxWidth()){sheet="workstation-files"}}
                    item{Action("工作机浏览器与审批",Modifier.fillMaxWidth()){sheet="workstation-tools"}}
                    item{OutlinedTextField(query,{query=it},Modifier.fillMaxWidth(),label={Text("搜索当前电脑的任务")})}
                    item{Action("刷新开发机任务",Modifier.fillMaxWidth(),!remote.busy){vm.remote.list()}}
                    if(shown.isEmpty()&&!remote.busy)item{Text(if(query.isBlank())"当前没有可显示的开发机任务。" else "没有匹配此搜索的任务。")}
                    items(shown,key={it.optString("id")}) { row -> Panel(Modifier.fillMaxWidth()) {Text(row.optString("title"),style=MaterialTheme.typography.titleMedium);Text(row.optString("cwd"),color=Awr.muted)
                        Action("查看开发机任务",Modifier.fillMaxWidth()){chat=row.optString("id");screen="history";vm.remote.history(chat)}} }
                }
            }
            "history" -> LazyColumn(Modifier.fillMaxSize().padding(padding).padding(horizontal=20.dp),verticalArrangement=Arrangement.spacedBy(12.dp),contentPadding=PaddingValues(bottom=24.dp)) {
                if(remote.error!=null)item{Notice(remote.error)}
                remote.history?.optJSONObject("thread")?.optString("title")?.takeIf{it.isNotBlank()}?.let{title->item{Text(title,style=MaterialTheme.typography.titleLarge)}}
                item{Action("打开电脑桌面",Modifier.fillMaxWidth()){vm.desktop.open("desktop");screen="desktop"}}
                item{Action("重新读取此任务",Modifier.fillMaxWidth(),!remote.busy){vm.remote.history(chat)}}
                if(remote.historyOlder)item{Action("返回最新记录",Modifier.fillMaxWidth(),!remote.busy){vm.remote.history(chat)}}
                if(remote.history==null&&remote.error==null)item{Text(if(remote.busy)"读取原始任务…" else "尚未读取任务，可点击重新读取。")}
                remote.history?.optJSONArray("turns").objects().forEach{turn->
                    item{Column(verticalArrangement=Arrangement.spacedBy(8.dp)){Text(taskPhaseLabel(turn.optString("status")),color=Awr.muted);Notice(turn.optJSONObject("error")?.optString("message"))}}
                    items(turn.optJSONArray("items").objects()){message->Panel(Modifier.fillMaxWidth()){
                        Text(when(message.optString("type")){"userMessage"->"你";"agentMessage"->"Agent";"historyNotice"->"历史提示";else->"工具 · ${message.optString("type")}"},color=Awr.accent)
                        Text(message.optString("text"))
                    }}
                }
                remote.history?.optJSONObject("page")?.optString("nextCursor")?.takeIf{it.isNotBlank()}?.let{cursor->item{Action("读取更早的记录",Modifier.fillMaxWidth(),!remote.busy){vm.remote.history(chat,cursor)}}}
            }
            "desktop" -> Box(Modifier.fillMaxSize().padding(padding)){DesktopScreen(vm.desktop,desktopFullscreen,{desktopFullscreen=it})}
        }
    }
    var retainedSheet by remember {mutableStateOf<String?>(null)}
    SideEffect {if(sheet!=null)retainedSheet=sheet}
    AwrSheet(visible=sheet!=null,onDismiss={sheet=null}) {
        val active=sheet ?: retainedSheet ?: return@AwrSheet
        Column(Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()).padding(24.dp),verticalArrangement=Arrangement.spacedBy(14.dp)) {
            when(active) {
                "providers" -> ProviderPanel(vm.phone)
                "phone-approval" -> {
                    Text("完整手机工具审批参数",style=MaterialTheme.typography.titleLarge)
                    val arguments=phone.approval?.optJSONObject("args")?.toString(2) ?: "此审批已结束"
                    val pieces=remember(arguments){arguments.chunked(4000)}
                    LazyColumn(Modifier.fillMaxWidth().height(320.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        items(pieces){piece->androidx.compose.foundation.text.selection.SelectionContainer{Text(piece,fontFamily=androidx.compose.ui.text.font.FontFamily.Monospace)}}
                    }
                }
                "phone-files" -> PhoneFilesPanel(vm.phone)
                "workstation-tools" -> WorkstationToolsPanel(vm.host)
                "workstation-files" -> WorkstationFilesPanel(vm.host,remote.history?.optJSONObject("thread")?.optString("cwd") ?: "")
                "phone-session" -> {
                    Text("手机会话设置",style=MaterialTheme.typography.titleLarge)
                    Text("当前模型：${phone.selected?.optString("profileId") ?: "读取中"} · 权限：${permissionLabel(phone.selected?.optString("permission"))}")
                    val running=phone.selected?.optString("phase") in listOf("queued","running","approval")
                    Text("修改模型与权限前需先停止当前任务。")
                    phone.profiles.forEach{profile->Action("使用 ${profile.optString("kind")} / ${profile.optString("model")}",Modifier.fillMaxWidth(),!running&&!phone.busy){
                        vm.phone.configure(chat,profile.getString("id"),phone.selected?.optString("permission") ?: "ask")}}
                    listOf("read" to "只读","ask" to "逐次审批","full" to "完全访问手机工作目录").forEach{(permission,label)->Action(label,Modifier.fillMaxWidth(),!running&&!phone.busy){
                        phone.selected?.optString("profileId")?.let{vm.phone.configure(chat,it,permission)}}}
                    Action("手机工作文件与附件",Modifier.fillMaxWidth()){sheet="phone-files"}
                    Notice(phone.error,phone.result)
                }
                "devices" -> {
                    var name by remember{mutableStateOf("")};var address by remember{mutableStateOf("")};var error by remember{mutableStateOf<String?>(null)}
                    Text("我的工作电脑",style=MaterialTheme.typography.titleLarge)
                    Text("每台电脑独立配对、历史与任务。切换时释放原桌面控制。")
                    var removal by remember{mutableStateOf<Workstation?>(null)}
                    var renameId by remember{mutableStateOf<String?>(null)}
                    var renameText by remember{mutableStateOf("")}
                    Notice(registryError)
                    if(registryError!=null)Action("备份原记录并修复电脑列表",Modifier.fillMaxWidth()){runCatching{vm.registry.repair()}.onFailure{error=it.message}}
                    devices.forEach{device->Panel(Modifier.fillMaxWidth()){
                        Text((if(selectedHost?.record?.id==device.id)"当前 · " else "")+device.name,style=MaterialTheme.typography.titleMedium)
                        Text(device.endpoint,style=MaterialTheme.typography.bodySmall)
                        Action("连接 · ${device.name}",Modifier.fillMaxWidth()){runCatching{vm.select(device.id)}.onSuccess{sheet=null;screen=if(screen=="desktop")"desktop" else "home"}.onFailure{error=it.message}}
                        Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                            Action("重命名",Modifier.weight(1f).fillMaxHeight()){renameId=device.id;renameText=device.name}
                            Action("移除电脑",Modifier.weight(1f).fillMaxHeight()){removal=device}
                        }
                    }}
                    if(renameId!=null){OutlinedTextField(renameText,{renameText=it},Modifier.fillMaxWidth(),label={Text("新的电脑名称")})
                        Action("保存电脑名称",Modifier.fillMaxWidth()){runCatching{vm.registry.rename(renameId!!,renameText)}.onSuccess{renameId=null}.onFailure{error=it.message}}}
                    removal?.let{device->Panel(Modifier.fillMaxWidth()){
                        Text("移除 ${device.name}？只移除手机保存的连接记录，电脑上的任务保留。")
                        Action("确认移除电脑",Modifier.fillMaxWidth()){runCatching{vm.remove(device.id)}.onSuccess{removal=null}.onFailure{error=it.message}}
                        Action("取消移除",Modifier.fillMaxWidth()){removal=null}
                    }}
                    OutlinedTextField(name,{name=it},Modifier.fillMaxWidth(),label={Text("电脑名称")})
                    OutlinedTextField(address,{address=it},Modifier.fillMaxWidth(),label={Text("电脑Tailscale HTTPS地址")})
                    Action("添加工作电脑",Modifier.fillMaxWidth()){runCatching{vm.registry.add(name,address)}.onSuccess{device->vm.select(device.id);name="";address="";error=null}.onFailure{error=it.message}}
                    Notice(error)
                }
                "pair" -> { var token by remember { mutableStateOf("") };Text("开发机配对");OutlinedTextField(token,{token=it},Modifier.fillMaxWidth(),label={Text("工作台配对密钥")},visualTransformation=PasswordVisualTransformation());Action("配对",Modifier.fillMaxWidth(),!remote.busy){vm.remote.pair(token)};Notice(remote.error,remote.result) }
                "power" -> MachinePowerPanel(vm.host,selectedHost?.record?.name ?: vm.host.endpoint)
                "settings" -> {var endpoint by remember {mutableStateOf(vm.host.endpoint)};Text("工作机与组网");Text("通过私有网络连接工作电脑。手机本地任务无需配对电脑。");OutlinedTextField(endpoint,{endpoint=it},Modifier.fillMaxWidth(),label={Text("开发机HTTPS地址")});var error by remember{mutableStateOf<String?>(null)};Action("保存工作机地址",Modifier.fillMaxWidth()){runCatching{vm.connectAddress(endpoint)}.onSuccess{error=null;sheet=null}.onFailure{error=it.message}};Notice(error);NetworkPanel();Action("电脑电源与重启",Modifier.fillMaxWidth()){sheet="power"};WorkstationRecoveryPanel(vm.host)}
                "new-task" -> key(vm.host.endpoint){NewTaskPanel(vm.remote){id->sheet=null;chat=id;screen="history";vm.remote.history(id)}}
            }
            Action("关闭",Modifier.fillMaxWidth()){sheet=null}
        }
    } }
}
@Composable private fun ProviderPanel(phone: PhoneTasks) {
    val state by phone.state.collectAsStateWithLifecycle()
    var kind by remember { mutableStateOf("deepseek") };var model by remember { mutableStateOf("deepseek-flash") };var key by remember { mutableStateOf("") }
    var thinking by remember{mutableStateOf("default")};var effort by remember{mutableStateOf("default")}
    LaunchedEffect(kind,state.profiles){state.profiles.firstOrNull{it.optString("id")==kind}?.let{
        model=it.optString("model",model);thinking=it.optString("thinking","default");effort=it.optString("effort","default")
    }}
    Text("手机独立模型与 Key",style=MaterialTheme.typography.titleLarge)
    Text("密钥在手机独立加密保存，不发送到开发机。")
    if(LocalDensity.current.fontScale>1.3f){
        Column(verticalArrangement=Arrangement.spacedBy(12.dp)){
            Action("DeepSeek",Modifier.fillMaxWidth()){kind="deepseek";model="deepseek-flash";key="";thinking="default";effort="default"}
            Action("GLM",Modifier.fillMaxWidth()){kind="glm";model="glm-5.4";key="";thinking="default";effort="default"}
        }
    }else Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(12.dp)){
        Action("DeepSeek",Modifier.weight(1f).fillMaxHeight()){kind="deepseek";model="deepseek-flash";key="";thinking="default";effort="default"}
        Action("GLM",Modifier.weight(1f).fillMaxHeight()){kind="glm";model="glm-5.4";key="";thinking="default";effort="default"}
    }
    OutlinedTextField(model,{model=it},Modifier.fillMaxWidth(),label={Text("手机模型名称")})
    OutlinedTextField(key,{key=it},Modifier.fillMaxWidth(),label={Text("手机 API Key")},visualTransformation=PasswordVisualTransformation())
    Text(if(kind=="deepseek")"直连 api.deepseek.com" else "直连智谱通用 API；Coding Plan 套餐不适用于此独立客户端",style=MaterialTheme.typography.bodySmall)
    Text("思考模式",style=MaterialTheme.typography.titleSmall)
    ProviderOptions(listOf("default" to "模型默认","enabled" to "开启思考","disabled" to "关闭思考"),thinking){thinking=it;if(it=="disabled")effort="default"}
    Text("推理强度",style=MaterialTheme.typography.titleSmall)
    ProviderOptions(listOf("default" to "模型默认","low" to "轻量","high" to "增强","max" to "深入"),effort){effort=it}
    Action("保存手机 Key",Modifier.fillMaxWidth(),!state.busy){phone.save(kind,model,key,thinking,effort)}
    Action("验证手机直连",Modifier.fillMaxWidth(),!state.busy){phone.verify(kind,model,key,thinking,effort)}
    if(state.profiles.any{it.optString("id")==kind})Action("移除当前手机模型 Key",Modifier.fillMaxWidth(),!state.busy){phone.remove(kind)}
    Notice(state.error,state.result)
}
@Composable private fun ProviderOptions(options:List<Pair<String,String>>,selected:String,onSelect:(String)->Unit){
    if(LocalDensity.current.fontScale>1.3f)Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
        options.forEach{(value,label)->Action((if(selected==value)"已选 · " else "")+label,Modifier.fillMaxWidth()){onSelect(value)}}
    }else options.chunked(2).forEach{row->Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        row.forEach{(value,label)->Action((if(selected==value)"已选 · " else "")+label,Modifier.weight(1f).fillMaxHeight()){onSelect(value)}}
        if(row.size==1)Spacer(Modifier.weight(1f))
    }}
}
@Composable private fun NewTaskPanel(remote: RemoteTasks,onOpen:(String)->Unit) {
    val focus=LocalFocusManager.current
    val keyboard=LocalSoftwareKeyboardController.current
    val state by remote.state.collectAsStateWithLifecycle()
    val acceptedView=remember {BringIntoViewRequester()}
    var directory by rememberSaveable {mutableStateOf(remote.host.draft("directory"))};var prompt by rememberSaveable{mutableStateOf(remote.host.draft("new"))};var model by rememberSaveable{mutableStateOf("")}
    var effort by rememberSaveable {mutableStateOf("")}
    LaunchedEffect(state.createdRequest?.optString("requestId")){
        val accepted=state.createdRequest ?: return@LaunchedEffect
        if(prompt==accepted.optString("prompt"))prompt=""
    }
    Text("创建开发机任务",style=MaterialTheme.typography.titleLarge)
    OutlinedTextField(directory,{directory=it;model="";remote.invalidateModels();remote.host.draft("directory",it)},Modifier.fillMaxWidth(),label={Text("开发机工作目录")},singleLine=true,
        keyboardOptions=KeyboardOptions(imeAction=ImeAction.Done),keyboardActions=KeyboardActions(onDone={focus.clearFocus();keyboard?.hide()}))
    Action("读取当前目录模型",Modifier.fillMaxWidth(),!state.busy){remote.models(directory)}
    state.models.forEach { item -> Action((if(model==item.optString("id"))"已选 · " else "")+item.optString("id"),Modifier.fillMaxWidth()){model=item.optString("id");effort=item.optString("defaultEffort")} }
    state.models.firstOrNull{it.optString("id")==model}?.optJSONArray("efforts")?.let{values->
        for(i in 0 until values.length()){val value=values.optString(i);Action((if(effort==value)"已选 · " else "")+"思考强度：$value",Modifier.fillMaxWidth()){effort=value}}
    }
    OutlinedTextField(prompt,{prompt=it;remote.host.draft("new",it)},Modifier.fillMaxWidth(),label={Text("开发机任务内容")},maxLines=5)
    Action("创建开发机任务",Modifier.fillMaxWidth(),!state.busy && model.isNotEmpty()){remote.create(directory,prompt,model,effort)}
    Action("创建工作目录",Modifier.fillMaxWidth(),!state.busy){remote.createDirectory(directory)}
    Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(12.dp)){Action("查询原回执",Modifier.weight(1f).fillMaxHeight(),!state.busy){remote.receipt(false)};Action("解除失败请求",Modifier.weight(1f).fillMaxHeight(),!state.busy){remote.receipt(true)}}
    Notice(state.error,state.result.takeIf{state.createdThreadId==null})
    state.createdThreadId?.let{id->
        Column(Modifier.fillMaxWidth().bringIntoViewRequester(acceptedView),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Notice(null,state.result)
            Action("打开已创建任务",Modifier.fillMaxWidth()){onOpen(id)}
        }
        LaunchedEffect(id){acceptedView.bringIntoView()}
    }
}

@Composable private fun NetworkPanel() {
 val context=LocalContext.current
 val network=remember {EmbeddedNetwork.get(context)}
 val state by network.state.collectAsStateWithLifecycle()
 val scope=rememberCoroutineScope()
 val consent=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {result->
  if(result.resultCode==android.app.Activity.RESULT_OK)context.startForegroundService(Intent(context,EmbeddedVpnService::class.java))
  else network.failure("VPN授权未完成；手机本地Agent仍可使用")
 }
 Text("应用内私有组网",style=MaterialTheme.typography.titleMedium)
 Text("无需另装Tailscale。首次账号与系统VPN授权仍由你完成。",color=Awr.muted)
 Notice(state.error,state.phase)
 Action("启动内嵌网络核心",Modifier.fillMaxWidth()){scope.launch{runCatching{network.initialize().await()}.onFailure{network.failure(it.message ?: "启动失败")}}}
 Action(if(state.loginInProgress)"取消账号登录" else "登录私有网络账号",Modifier.fillMaxWidth()){
  val intent=Intent(context,com.tars.agent.mobile.network.NetworkLoginService::class.java)
  if(state.loginInProgress)context.startService(intent.setAction("cancel"))else context.startForegroundService(intent)
 }
 state.loginUrl?.let {url->
  val parsed=android.net.Uri.parse(url)
  val official=parsed.scheme=="https"&&(parsed.host=="login.tailscale.com"||parsed.host=="console.tailscale.com")
  Action("打开账号授权页面",Modifier.fillMaxWidth()){
   if(!official)network.failure("登录URL不符合官方认证域名")
   else runCatching{context.startActivity(Intent(Intent.ACTION_VIEW,parsed))}.onFailure{network.failure("未找到可用浏览器，请复制授权链接到浏览器打开")}
  }
  Action("复制账号授权链接",Modifier.fillMaxWidth()){
   if(!official)network.failure("登录URL不符合官方认证域名")
   else (context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager)
    .setPrimaryClip(android.content.ClipData.newPlainText("HkAagent 网络授权",url))
  }
 }
 Action(if(state.vpnActive)"断开应用内VPN" else "连接应用内VPN",Modifier.fillMaxWidth()) {
  if(state.vpnActive)context.startService(Intent(context,EmbeddedVpnService::class.java).setAction("stop"))
  else {val intent=VpnService.prepare(context);if(intent==null)context.startForegroundService(Intent(context,EmbeddedVpnService::class.java))else consent.launch(intent)}
 }
}
