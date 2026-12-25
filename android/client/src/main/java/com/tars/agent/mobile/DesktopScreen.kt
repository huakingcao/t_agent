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
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.clearAndSetSemantics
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
    LaunchedEffect(controls,interaction,panel){if(controls&&panel==null){delay(3000);controls=false}}
    LaunchedEffect(pending){val deadline=pending?.optLong("expiresAt") ?: return@LaunchedEffect
        while(true){remaining=((deadline-System.currentTimeMillis())/1000).toInt().coerceAtLeast(0);if(remaining==0){pending=null;break};delay(250)}}
    BackHandler(panel!=null||fullscreen){if(panel!=null)panel=null else onFullscreen(false)}
    Box(Modifier.fillMaxSize().background(Color(0xFF141B26)).onSizeChanged{viewportSize=it;handleShift=androidx.compose.ui.geometry.Offset.Zero}){
        AndroidView(factory={DesktopViewport(it).also{view->viewport=view;view.bind(stream)
            view.onInteraction={if(controls){controls=false;interaction++}}}},
            modifier=Modifier.fillMaxSize().then(if(panel!=null)Modifier.clearAndSetSemantics{} else Modifier),update={it.bind(stream);it.scrollMode=scroll},onRelease={it.dispose()})
        if(state.frames==0L){Column(Modifier.align(Alignment.Center).padding(24.dp),horizontalAlignment=Alignment.CenterHorizontally){
            Text(state.error ?: state.phase,color=Color.White)
            if(state.error!=null)Action("重新连接当前桌面"){stream.retry()}
        }}
        // A single reachable handle remains; controls never permanently cover the desktop.
        if(panel==null)FilledIconButton(onClick={controls=!controls;interaction++},modifier=Modifier.align(Alignment.BottomEnd).navigationBarsPadding().padding(8.dp)
            .offset{IntOffset(handleShift.x.toInt(),handleShift.y.toInt())}
            .pointerInput(viewportSize){detectDragGestures{change,delta->change.consume()
                handleShift=androidx.compose.ui.geometry.Offset((handleShift.x+delta.x).coerceIn(-(viewportSize.width-64.dp.toPx()).coerceAtLeast(0f),0f),
                    (handleShift.y+delta.y).coerceIn(-(viewportSize.height-112.dp.toPx()).coerceAtLeast(0f),0f))}}
            .size(48.dp)){
            Icon(if(controls)Icons.Outlined.Close else Icons.Outlined.Tune,if(controls)"收起桌面工具" else "展开桌面工具")}
        DesktopToolbar(controls&&panel==null,fullscreen,stream.inputReady,scroll,
            onFullscreen={onFullscreen(!fullscreen);interaction++},onFit={viewport?.fit();interaction++},
            onKeyboard={openPanel("keyboard")},onScroll={scroll=!scroll;interaction++},onQuality={openPanel("quality")})
        AwrSheet(panel!=null,{panel=null},retainContent=true){
            val activePanel=panel ?: retainedPanel
            key(activePanel){
            Column(Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()).padding(24.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                if(activePanel=="keyboard"){
                    Text("电脑原始输入",style=MaterialTheme.typography.titleLarge)
                    Text("文字发送到当前桌面的焦点。任务输入请先确认电脑原始输入框。")
                    OutlinedTextField(keyboardText,{keyboardText=it},Modifier.fillMaxWidth(),label={Text("输入电脑文字")},maxLines=5)
                    Action("填入电脑当前焦点",Modifier.fillMaxWidth(),keyboardText.isNotBlank()&&stream.inputReady){stream.paste(keyboardText)}
                    listOf(listOf("Esc" to 0xff1b,"Tab" to 0xff09,"回车" to 0xff0d),listOf("←" to 0xff51,"↑" to 0xff52,"↓" to 0xff54,"→" to 0xff53)).forEach {keys->
                        Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){keys.forEach{(label,code)->Action(label,Modifier.weight(1f).fillMaxHeight()){stream.press(code)}}}
                    }
                    Action("Ctrl + C",Modifier.fillMaxWidth()){stream.chord(0xffe3,99)}
                    Action("Ctrl + V",Modifier.fillMaxWidth()){stream.chord(0xffe3,118)}
                    Action("Alt + Tab",Modifier.fillMaxWidth()){stream.chord(0xffe9,0xff09)}
                    Notice(state.error)
                }else if(activePanel=="quality"){
                    Text("画质与显示",style=MaterialTheme.typography.titleLarge)
                    Text("${if(state.nativeVideo)"原生视频" else "兼容画面"}：${state.width} × ${state.height}")
                    if(state.nativeVideo)Text("视频编码：${state.videoWidth} × ${state.videoHeight}")
                    if(state.mediaFallback)Text("原生视频暂不可用，兼容画面仍可操作。${state.mediaError ?: ""}")
                    Action("使用原生视频",Modifier.fillMaxWidth()){stream.nativeMode(true)}
                    Action("使用兼容画面",Modifier.fillMaxWidth()){stream.nativeMode(false)}
                    listOf("自动","清晰","均衡","省流").forEachIndexed{index,label->Action((if(state.quality==index)"已选 · " else "")+label,Modifier.fillMaxWidth()){stream.quality(index)}}
                    Action("读取工作机显示模式",Modifier.fillMaxWidth(),!busy){work{modes=stream.resolutions()}}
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
                Action("返回桌面",Modifier.fillMaxWidth()){panel=null;controls=false}
            }
            }
        }
    }
}

/** Animation readiness belongs to the toolbar, so it cannot recompose the live desktop tree. */
@Composable private fun DesktopToolbar(visible:Boolean,fullscreen:Boolean,inputReady:Boolean,scroll:Boolean,
    onFullscreen:()->Unit,onFit:()->Unit,onKeyboard:()->Unit,onScroll:()->Unit,onQuality:()->Unit){
    var toolbarHeight by remember{mutableIntStateOf(0)}
    val motion=updateTransition(visible,label="desktop-toolbar")
    val ready=visible&&!motion.isRunning
    val progress=motion.animateFloat(transitionSpec={tween(if(targetState)180 else 150)},label="toolbar-slide"){if(it)1f else 0f}
    Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.TopCenter){
        Box(Modifier.onSizeChanged{toolbarHeight=it.height}.graphicsLayer{translationY=-toolbarHeight*(1f-progress.value);alpha=progress.value;compositingStrategy=androidx.compose.ui.graphics.CompositingStrategy.ModulateAlpha}
            .then(if(!ready)Modifier.clearAndSetSemantics{} else Modifier).statusBarsPadding().padding(8.dp).fillMaxWidth()){
            CompositionLocalProvider(LocalContentColor provides Awr.ink){
            Row(Modifier.fillMaxWidth().background(Awr.surface,Awr.shape).padding(4.dp),horizontalArrangement=Arrangement.SpaceEvenly){
                IconButton(enabled=ready,onClick=onFullscreen){Icon(if(fullscreen)Icons.Outlined.FullscreenExit else Icons.Outlined.Fullscreen,if(fullscreen)"退出全屏" else "全屏操作")}
                IconButton(enabled=ready,onClick=onFit){Icon(Icons.Outlined.FitScreen,"适应屏幕")}
                IconButton(enabled=ready&&inputReady,onClick=onKeyboard){Icon(Icons.Outlined.Keyboard,"桌面键盘")}
                IconButton(enabled=ready,onClick=onScroll){Icon(Icons.Outlined.SwapVert,if(scroll)"切换直接操作" else "切换滚动模式",tint=if(scroll)Awr.accent else Awr.ink)}
                IconButton(enabled=ready,onClick=onQuality){Icon(Icons.Outlined.HighQuality,"画质与分辨率")}
            }
            }
        }
    }
}
