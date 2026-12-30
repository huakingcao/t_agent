package com.tars.agent.mobile

import android.app.Activity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.animation.*
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.updateTransition
import androidx.compose.animation.core.animateFloat
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.distinctUntilChanged
import org.json.JSONObject

/** Desktop UI owns only visibility and gestures. Connection stays bound to its workstation lease. */
@Composable fun DesktopScreen(stream:DesktopStream,fullscreen:Boolean,onFullscreen:(Boolean)->Unit){
    key(stream){DesktopScreenContent(stream,fullscreen,onFullscreen)}
}
@Composable private fun DesktopScreenContent(stream:DesktopStream,fullscreen:Boolean,onFullscreen:(Boolean)->Unit){
    // Frame counters belong to the media producer; controls only need first-frame readiness.
    val presentation=remember(stream){stream.state.map{it.copy(frames=if(it.frames>0)1 else 0)}.distinctUntilChanged()}
    val initialPresentation=remember(stream){stream.state.value.let{it.copy(frames=if(it.frames>0)1 else 0)}}
    val state by presentation.collectAsStateWithLifecycle(initialValue=initialPresentation)
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var viewport by remember{mutableStateOf<DesktopViewport?>(null)}
    var panel by rememberSaveable{mutableStateOf<String?>(null)}
    var retainedPanel by remember{mutableStateOf<String?>(null)}
    var keyboardText by rememberSaveable{mutableStateOf("")}
    var keyboardMode by rememberSaveable{mutableStateOf("keys")}
    fun openPanel(value:String){retainedPanel=value;panel=value}
    var controls by rememberSaveable{mutableStateOf(true)}
    var interaction by remember{mutableLongStateOf(0)}
    var scroll by rememberSaveable{mutableStateOf(false)}
    var error by remember{mutableStateOf<String?>(null)}
    var modes by remember{mutableStateOf<JSONObject?>(null)}
    var pending by remember{mutableStateOf<JSONObject?>(null)}
    var remaining by remember{mutableIntStateOf(0)}
    var busy by remember{mutableStateOf(false)}
    var viewportSize by remember{mutableStateOf(IntSize.Zero)}
    var handleShift by remember{mutableStateOf(androidx.compose.ui.geometry.Offset.Zero)}
    fun work(action:suspend ()->Unit){if(busy)return;busy=true;scope.launch{try{action();error=null}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message}finally{busy=false}}}
    LaunchedEffect(stream){stream.startIfIdle()}
    // A new computer owns new controls, pending display transaction and Surface lifetime.
    val lifecycle=androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    DisposableEffect(stream,lifecycle){
        val observer=androidx.lifecycle.LifecycleEventObserver{_,event->when(event){
            androidx.lifecycle.Lifecycle.Event.ON_STOP->stream.suspendTransport()
            androidx.lifecycle.Lifecycle.Event.ON_START->stream.resumeTransport()
            else->Unit
        }}
        lifecycle.addObserver(observer)
        onDispose{lifecycle.removeObserver(observer);stream.close()}
    }
    DisposableEffect(fullscreen){
        val activity=context as? Activity
        val controller=activity?.let{WindowCompat.getInsetsController(it.window,it.window.decorView)}
        if(fullscreen){controller?.systemBarsBehavior=WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE;controller?.hide(WindowInsetsCompat.Type.systemBars())}
        onDispose{controller?.show(WindowInsetsCompat.Type.systemBars())}
    }
    val bars=remember(context){(context as? Activity)?.let{WindowCompat.getInsetsController(it.window,it.window.decorView)}}
    DisposableEffect(bars){
        val status=bars?.isAppearanceLightStatusBars
        val navigation=bars?.isAppearanceLightNavigationBars
        onDispose{
            status?.let{bars?.isAppearanceLightStatusBars=it}
            navigation?.let{bars?.isAppearanceLightNavigationBars=it}
        }
    }
    LaunchedEffect(bars,panel!=null){
        // The desktop has a dark canvas; sheets have the light product surface.
        bars?.isAppearanceLightStatusBars=false
        bars?.isAppearanceLightNavigationBars=panel!=null
    }
    LaunchedEffect(fullscreen,controls,interaction,panel){if(fullscreen&&controls&&panel==null){delay(5000);controls=false}}
    LaunchedEffect(pending){val deadline=pending?.optLong("expiresAt") ?: return@LaunchedEffect
        while(true){remaining=((deadline-System.currentTimeMillis())/1000).toInt().coerceAtLeast(0);if(remaining==0){pending=null;break};delay(250)}}
    val focusManager=LocalFocusManager.current
    val keyboardController=LocalSoftwareKeyboardController.current
    val landscape=LocalConfiguration.current.orientation==android.content.res.Configuration.ORIENTATION_LANDSCAPE
    var keyboardFocused by remember{mutableStateOf(false)}
    BackHandler(panel!=null||fullscreen){
        val imeVisible=(context as? Activity)?.window?.decorView?.let{androidx.core.view.ViewCompat.getRootWindowInsets(it)?.isVisible(WindowInsetsCompat.Type.ime())}==true
        if(panel=="keyboard"&&(imeVisible||keyboardFocused)){keyboardController?.hide();focusManager.clearFocus()}
        else if(panel!=null){panel=null;controls=false}else onFullscreen(false)
    }
    Box(Modifier.fillMaxSize().background(Color(0xFF141B26)).onSizeChanged{viewportSize=it;handleShift=androidx.compose.ui.geometry.Offset.Zero}){
        AndroidView(factory={DesktopViewport(it).also{view->viewport=view;view.bind(stream)
            view.onInteraction={if(controls){controls=false;interaction++}}}},
            modifier=Modifier.fillMaxSize().then(if(panel!=null)Modifier.clearAndSetSemantics{} else Modifier),update={it.bind(stream);it.scrollMode=scroll},onRelease={it.dispose()})
        if(state.frames==0L){Column(Modifier.align(Alignment.Center).padding(24.dp),horizontalAlignment=Alignment.CenterHorizontally){
            Text(state.error ?: state.phase,color=Color.White)
            if(state.error!=null)Action("重新连接当前桌面"){stream.retry()}
        }}
        // A single reachable handle remains; controls never permanently cover the desktop.
        if(panel==null)FilledIconButton(onClick={controls=!controls;interaction++},modifier=Modifier.align(Alignment.BottomEnd).navigationBarsPadding().padding(bottom=if(fullscreen)48.dp else 0.dp).padding(8.dp)
            .offset{IntOffset(handleShift.x.toInt(),handleShift.y.toInt())}
            .pointerInput(viewportSize){detectDragGestures{change,delta->change.consume()
                handleShift=androidx.compose.ui.geometry.Offset((handleShift.x+delta.x).coerceIn(-(viewportSize.width-64.dp.toPx()).coerceAtLeast(0f),0f),
                    (handleShift.y+delta.y).coerceIn(-(viewportSize.height-112.dp.toPx()).coerceAtLeast(0f),0f))}}
            .size(48.dp)){
            Icon(if(controls)Icons.Outlined.Close else Icons.Outlined.Tune,if(controls)"收起桌面工具" else "展开桌面工具")}
        DesktopToolbar(controls&&panel==null,fullscreen,stream.inputReady,scroll,
            onFullscreen={onFullscreen(!fullscreen);interaction++},onFit={viewport?.fit();interaction++},
            onHide={controls=false;interaction++},onAudio={openPanel("audio")},onKeyboard={openPanel("keyboard")},onScroll={scroll=!scroll;interaction++},onQuality={openPanel("quality")},onResolution={openPanel("resolution")})
        AwrSheet(panel!=null,{panel=null;controls=false},retainContent=true){
            val activePanel=panel ?: retainedPanel
            key(activePanel){
            val keyboardEditor=remember{movableContentOf<Modifier,Int>{modifier,lines->
                OutlinedTextField(keyboardText,{keyboardText=it},modifier.onFocusChanged{keyboardFocused=it.isFocused},label={Text("输入电脑文字")},maxLines=lines)
            }}
            val panelScroll=rememberScrollState()
            LaunchedEffect(panel){if(panel!=null)panelScroll.scrollTo(0)}
            BoxWithConstraints(Modifier.fillMaxWidth().imePadding()){
            val availablePanelHeight=maxHeight
            // Landscape IMEs can leave less than 100 dp. Keep editing, sending
            // and dismissal in one row instead of squeezing the footer glyphs.
            if(activePanel=="keyboard"&&landscape){
                Column(Modifier.fillMaxWidth().padding(horizontal=24.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically){
                    keyboardEditor(Modifier.weight(1f),1)
                    Action("填入电脑当前焦点",Modifier.width(220.dp),keyboardText.isNotBlank()&&stream.inputReady){stream.paste(keyboardText)}
                    Action("收起面板",Modifier.width(140.dp)){panel=null;controls=false}
                }
                if(availablePanelHeight>=180.dp)Column(Modifier.fillMaxWidth().weight(1f,fill=false).verticalScroll(panelScroll),verticalArrangement=Arrangement.spacedBy(12.dp)){
                    Text("电脑原始输入",style=MaterialTheme.typography.titleLarge)
                    Text("先在远程画面点击目标输入位置，文字和按键将发送到电脑当前焦点。")
                    RemoteKeyboard(stream.inputReady){code,modifiers->stream.chord(modifiers,code)}
                    Notice(state.error)
                }
                }
            }else{
            Column(Modifier.fillMaxWidth().padding(24.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Column(Modifier.fillMaxWidth().weight(1f,fill=false).verticalScroll(panelScroll),verticalArrangement=Arrangement.spacedBy(12.dp)){
                if(activePanel=="keyboard"){
                    Text("电脑原始输入",style=MaterialTheme.typography.titleLarge)
                    Text("先在远程画面点击目标输入位置，文字和按键将发送到电脑当前焦点。")
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Action("控制按键",Modifier.weight(1f)){keyboardMode="keys"}
                        Action("文字输入",Modifier.weight(1f)){keyboardMode="text"}
                    }
                    if(keyboardMode=="text"){
                    keyboardEditor(Modifier.fillMaxWidth(),5)
                    Action("填入电脑当前焦点",Modifier.fillMaxWidth(),keyboardText.isNotBlank()&&stream.inputReady){stream.paste(keyboardText)}
                    }else RemoteKeyboard(stream.inputReady){code,modifiers->stream.chord(modifiers,code)}
                    Notice(state.error)
                }else if(activePanel=="audio"){
                    Text("电脑声音",style=MaterialTheme.typography.titleLarge)
                    Text("接收电脑应用播放的系统声音，不使用电脑或手机麦克风。设置按电脑保存；手机媒体音量也会影响播放。")
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                        Text("播放电脑声音",Modifier.weight(1f))
                        Switch(state.audioEnabled,{stream.audio(it)},Modifier.semantics{contentDescription="播放电脑声音"})
                    }
                    Text(if(!state.audioEnabled)"电脑声音已关闭" else if(state.systemDesktop)"登录电脑后可接收用户会话的声音" else if(!state.nativeVideo)"声音需要原生媒体连接；可在清晰度中启用原生视频" else state.audioStatus.ifBlank{"电脑声音连接中"})
                    Text("播放音量：${(state.audioVolume*100).toInt()}%")
                    var volume by remember(state.audioVolume){mutableFloatStateOf(state.audioVolume)}
                    Slider(volume,{volume=it},onValueChangeFinished={stream.audio(state.audioEnabled,volume)},enabled=state.audioEnabled,modifier=Modifier.fillMaxWidth().padding(horizontal=12.dp).semantics{contentDescription="电脑声音播放音量"})
                    Text("声音开关只影响手机播放，不会暂停、开始或停止电脑上的视频。电脑需要可用的系统音频输出，支持虚拟输出。")
                }else if(activePanel=="quality"||activePanel=="resolution"){
                    Text(if(activePanel=="resolution")"桌面分辨率" else "清晰度与传输",style=MaterialTheme.typography.titleLarge)
                    Text("${if(state.nativeVideo)"原生视频" else "兼容画面"}：${state.width} × ${state.height}")
                    if(state.systemDesktop)Text("当前连接系统登录桌面。完成登录后可重新连接，使用工作用户视频与显示设置。")
                    if(state.nativeVideo)Text("视频编码：${state.videoWidth} × ${state.videoHeight}")
                    if(state.mediaFallback)Text("原生视频暂不可用，兼容画面仍可操作。${state.mediaError ?: ""}")
                    if(activePanel=="quality"){
                    Text("自动随网络调整；清晰优先细节，均衡兼顾响应，省流降低带宽。设置按电脑保存。")
                    Action("使用原生视频",Modifier.fillMaxWidth()){stream.nativeMode(true)}
                    Action("使用兼容画面",Modifier.fillMaxWidth()){stream.nativeMode(false)}
                    listOf("自动","清晰","均衡","省流").forEachIndexed{index,label->Action((if(state.quality==index)"已选 · " else "")+label,Modifier.fillMaxWidth()){stream.quality(index)}}
                    Action("桌面分辨率设置",Modifier.fillMaxWidth()){openPanel("resolution")}
                    }
                    if(activePanel=="resolution"){
                    Text("这是电脑实际显示分辨率，区别于手机缩放或视频编码尺寸。修改后需确认，否则自动恢复。")
                    LaunchedEffect(activePanel){busy=true;try{modes=stream.resolutions();error=null}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message}finally{busy=false}}
                    Action("刷新可用分辨率",Modifier.fillMaxWidth(),!busy){work{modes=stream.resolutions()}}
                    modes?.let{catalog->
                        if(!catalog.optBoolean("supported"))Text("工作机驱动未提供可切换的显示模式。")
                        catalog.optJSONArray("outputs").objects().forEach{output->
                            Text("显示器：${output.optString("id")}")
                            output.optJSONArray("modes").objects().forEach{mode->Action(mode.optString("id"),Modifier.fillMaxWidth(),!busy&&output.optString("current")!=mode.optString("id")){
                                work{pending=stream.resolution(JSONObject().put("output",output.getString("id")).put("mode",mode.getString("id")))}
                            }}
                        }
                    }
                    pending?.let{change->Action("保留此分辨率（${remaining}秒）",Modifier.fillMaxWidth(),!busy){work{stream.confirmResolution(change.getString("id"));pending=null}}}
                    Notice(error)
                    }
                }
            }
                Action("收起面板",Modifier.fillMaxWidth()){panel=null;controls=false}
            }
            }
            }
            }
        }
    }
}

/** Animation readiness belongs to the toolbar, so it cannot recompose the live desktop tree. */
@Composable private fun DesktopToolbar(visible:Boolean,fullscreen:Boolean,inputReady:Boolean,scroll:Boolean,
    onFullscreen:()->Unit,onFit:()->Unit,onHide:()->Unit,onAudio:()->Unit,onKeyboard:()->Unit,onScroll:()->Unit,onQuality:()->Unit,onResolution:()->Unit){
    var toolbarHeight by remember{mutableIntStateOf(0)}
    val motion=updateTransition(visible,label="desktop-toolbar")
    val ready=visible&&motion.currentState&&!motion.isRunning
    // Visibility gates actions and accessibility, rather than repeatedly
    // rebuilding eight Material buttons and changing their colors mid-slide.
    val currentReady=rememberUpdatedState(ready)
    val actions=remember(onKeyboard,onAudio,onQuality,onResolution,onFullscreen,onFit,onScroll,onHide){
        listOf(onKeyboard,onAudio,onQuality,onResolution,onFullscreen,onFit,onScroll,onHide).map{action->
            {if(currentReady.value)action()}
        }
    }
    val progress=motion.animateFloat(transitionSpec={tween(if(targetState)180 else 150)},label="toolbar-slide"){if(it)1f else 0f}
    Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.TopCenter){
        Box(Modifier.onSizeChanged{toolbarHeight=it.height}.graphicsLayer{translationY=-toolbarHeight*(1f-progress.value);alpha=progress.value;compositingStrategy=androidx.compose.ui.graphics.CompositingStrategy.ModulateAlpha}
            .then(if(!ready)Modifier.clearAndSetSemantics{} else Modifier).statusBarsPadding().padding(8.dp).fillMaxWidth()){
            CompositionLocalProvider(LocalContentColor provides Awr.ink){
            Column(Modifier.fillMaxWidth().background(Awr.surface,Awr.shape).padding(4.dp)){
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.SpaceEvenly){
                    DesktopTool("键盘", "桌面键盘",Icons.Outlined.Keyboard,inputReady,actions[0],Modifier.weight(1f))
                    DesktopTool("声音","电脑声音设置",Icons.Outlined.VolumeUp,true,actions[1],Modifier.weight(1f))
                    DesktopTool("清晰度", "画质与分辨率",Icons.Outlined.HighQuality,true,actions[2],Modifier.weight(1f))
                    DesktopTool("分辨率", "桌面分辨率设置",Icons.Outlined.SettingsOverscan,true,actions[3],Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.SpaceEvenly){
                    DesktopTool(if(fullscreen)"退出全屏" else "全屏",if(fullscreen)"退出全屏" else "全屏操作",if(fullscreen)Icons.Outlined.FullscreenExit else Icons.Outlined.Fullscreen,true,actions[4],Modifier.weight(1f))
                    DesktopTool("适应屏幕","适应屏幕",Icons.Outlined.FitScreen,true,actions[5],Modifier.weight(1f))
                    DesktopTool(if(scroll)"直接操作" else "滚动",if(scroll)"切换直接操作" else "切换滚动模式",Icons.Outlined.SwapVert,true,actions[6],Modifier.weight(1f))
                    DesktopTool("收起工具","收起工具栏",Icons.Outlined.KeyboardArrowUp,true,actions[7],Modifier.weight(1f))
                }
            }
            }
        }
    }
}

@Composable private fun DesktopTool(label:String,description:String,icon:androidx.compose.ui.graphics.vector.ImageVector,enabled:Boolean,onClick:()->Unit,modifier:Modifier){
    TextButton(enabled=enabled,onClick=onClick,modifier=modifier.fillMaxHeight().heightIn(min=56.dp),contentPadding=PaddingValues(4.dp)){
        Column(horizontalAlignment=Alignment.CenterHorizontally){
            Icon(icon,description,Modifier.size(22.dp))
            val labelHeight=with(androidx.compose.ui.platform.LocalDensity.current){MaterialTheme.typography.labelMedium.lineHeight.toDp()*2}
            Box(Modifier.heightIn(min=labelHeight),contentAlignment=Alignment.Center){
                Text(label,modifier=Modifier.fillMaxWidth(),style=MaterialTheme.typography.labelMedium,textAlign=androidx.compose.ui.text.style.TextAlign.Center)
            }
        }
    }
}
