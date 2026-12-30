package com.tars.agent.mobile

import androidx.compose.animation.core.*
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily

object Awr {
    val background = Color(0xFFEDF0F5)
    val surface = Color(0xFFF7F9FC)
    val ink = Color(0xFF354256)
    val accent = Color(0xFF527A82)
    val muted = Color(0xFF637287)
    val shape = RoundedCornerShape(22.dp)
    // The dimmed background gives animated sheets contrast without a moving GPU shadow.
    val sheetElevation = 0.dp
}
@Composable fun AgentTheme(content: @Composable () -> Unit) {
    val context=LocalContext.current
    val family=remember(context){
        val face=if(android.os.Build.VERSION.SDK_INT>=29){
            val weights=listOf("Light" to 300,"Regular" to 400,"Medium" to 500,"Bold" to 700)
            val fonts=weights.map{(name,weight)->android.graphics.fonts.Font.Builder(context.assets,"NotoSansCJK-$name.ttc").setTtcIndex(2).setWeight(weight).build()}
            val builder=android.graphics.fonts.FontFamily.Builder(fonts.first());fonts.drop(1).forEach{builder.addFont(it)}
            android.graphics.Typeface.CustomFallbackBuilder(builder.build()).setSystemFallback("sans-serif").build()
        }else android.graphics.Typeface.Builder(context.assets,"NotoSansCJK-Regular.ttc").setTtcIndex(2).setWeight(400).setFallback("sans-serif").build()
        checkNotNull(face){"Bundled product typography unavailable"};FontFamily(face)
    }
    val typography=remember(family){val base=Typography();base.copy(
        displayLarge=base.displayLarge.copy(fontFamily=family),displayMedium=base.displayMedium.copy(fontFamily=family),displaySmall=base.displaySmall.copy(fontFamily=family),
        headlineLarge=base.headlineLarge.copy(fontFamily=family),headlineMedium=base.headlineMedium.copy(fontFamily=family),headlineSmall=base.headlineSmall.copy(fontFamily=family),
        titleLarge=base.titleLarge.copy(fontFamily=family),titleMedium=base.titleMedium.copy(fontFamily=family),titleSmall=base.titleSmall.copy(fontFamily=family),
        bodyLarge=base.bodyLarge.copy(fontFamily=family),bodyMedium=base.bodyMedium.copy(fontFamily=family),bodySmall=base.bodySmall.copy(fontFamily=family),
        labelLarge=base.labelLarge.copy(fontFamily=family),labelMedium=base.labelMedium.copy(fontFamily=family),labelSmall=base.labelSmall.copy(fontFamily=family))}
    MaterialTheme(colorScheme = lightColorScheme(primary=Awr.accent, background=Awr.background,
        surface=Awr.surface, onSurface=Awr.ink, onBackground=Awr.ink, secondary=Awr.muted,
        secondaryContainer=Color(0xFFE1EBED),onSecondaryContainer=Awr.accent),typography=typography,content=content)
}
@Composable fun Action(label: String, modifier: Modifier = Modifier, enabled: Boolean = true, click: () -> Unit) {
    FilledTonalButton(onClick=click, enabled=enabled, modifier=modifier.heightIn(min=52.dp),
        shape=RoundedCornerShape(16.dp), colors=ButtonDefaults.filledTonalButtonColors(containerColor=Color(0xFFE3EAF0),contentColor=Awr.ink),
        contentPadding=PaddingValues(horizontal=14.dp,vertical=12.dp)) { Text(label) }
}
@Composable fun Panel(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Surface(modifier=modifier,shape=Awr.shape,color=Awr.surface,shadowElevation=2.dp) {
        Column(Modifier.padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp),content=content)
    }
}
@Composable fun Notice(error: String?, result: String? = null) {
    (error?.let(::readableError) ?: result)?.let { Text(it, color=if(error!=null) MaterialTheme.colorScheme.error else Awr.muted,
        style=MaterialTheme.typography.bodyMedium,modifier=Modifier.padding(vertical=8.dp)) }
}
internal fun readableError(message:String):String = when {
    message=="手机本地模型尚未配置" -> "首次配置请输入手机 API Key，保存后即可创建本地任务。"
    message.contains("unable to resolve host",true)||message.contains("no address associated",true)||message.contains("UnknownHostException",true) -> "无法解析服务地址。请检查网络连接；访问工作机时请先连接应用内 VPN。"
    message.contains("CertPathValidator",true)||message.contains("Trust anchor",true)||message.contains("SSLHandshakeException",true) -> "无法验证服务证书，请检查设备时间和服务地址后重试。"

    message.contains("Tool response exceeds the size limit",true) -> "任务记录较大，暂时无法完整读取。可重试，或使用电脑原始输入框查看；原任务仍保留。"
    message.contains("failed to connect",true)||message.contains("connection refused",true) -> "暂时连接不到工作机。请检查网络与电脑服务，然后重试。"
    message.contains("timeout",true)||message.contains("timed out",true) -> "请求超时，请检查网络后重试；已提交的任务请先查询回执。"
    else -> message
}

/** All product sheets stay in the Activity compositor; no platform Dialog window. */
@Composable fun AwrSheet(visible:Boolean,onDismiss:()->Unit,retainContent:Boolean=false,content:@Composable ()->Unit){
    if(retainContent){PersistentAwrSheet(visible,onDismiss,content);return}

    AnimatedVisibility(visible=visible,enter=EnterTransition.None,exit=ExitTransition.None,modifier=Modifier.fillMaxSize()){
        // Animate the solid scrim at draw time, not the alpha of the entire full-screen hierarchy.
        // Full-window fading would allocate an offscreen layer containing both video and all controls.
        val shade=transition.animateFloat(transitionSpec={tween(180)},label="sheet-scrim"){state->if(state==EnterExitState.Visible)0.32f else 0f}
        BoxWithConstraints(Modifier.fillMaxSize()){
            Box(Modifier.fillMaxSize().drawBehind{drawRect(Color.Black.copy(alpha=shade.value))}.semantics {contentDescription="关闭操作面板"}.clickable(onClick=onDismiss))
            Surface(modifier=Modifier.align(Alignment.BottomCenter).fillMaxWidth().heightIn(max=maxHeight*0.9f)
                .imePadding().navigationBarsPadding().animateEnterExit(enter=slideInVertically(spring(dampingRatio=0.9f,stiffness=500f)){it},exit=slideOutVertically(tween(180)){it}),
                color=Awr.surface,shape=RoundedCornerShape(topStart=28.dp,topEnd=28.dp),shadowElevation=Awr.sheetElevation){
                content()
            }
        }
    }
}

/** Desktop sheets reuse their measured text/control tree, avoiding allocation bursts over live video. */
@Composable private fun PersistentAwrSheet(visible:Boolean,onDismiss:()->Unit,content:@Composable ()->Unit){
    val motion=updateTransition(visible,label="retained-sheet")
    val offset=motion.animateFloat(transitionSpec={if(targetState)spring(dampingRatio=0.9f,stiffness=500f)else tween(180)},label="sheet-slide"){if(it)0f else 1f}
    val shade=motion.animateFloat(transitionSpec={tween(180)},label="sheet-scrim"){if(it)0.32f else 0f}
    var sheetHeight by remember{mutableIntStateOf(0)}
    BoxWithConstraints(Modifier.fillMaxSize().then(if(!visible)Modifier.clearAndSetSemantics{} else Modifier)){
        // The sheet and scrim have independent retained layers. Animate only
        // the black scrim's opacity instead of recording its full-window draw.
        if(motion.currentState||motion.targetState)Box(Modifier.fillMaxSize().graphicsLayer{
            alpha=shade.value
            compositingStrategy=androidx.compose.ui.graphics.CompositingStrategy.ModulateAlpha
        }.background(Color.Black)
            .semantics{contentDescription="关闭操作面板"}.clickable(enabled=visible,onClick=onDismiss))
        // Keep translation and the rounded clip in one retained render layer.
        // A nested Surface adds another clipping layer over the live video.
        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().heightIn(max=maxHeight*0.9f).imePadding().navigationBarsPadding()
            .onSizeChanged{sheetHeight=it.height}.graphicsLayer{
                translationY=offset.value*sheetHeight
                alpha=if(motion.currentState||motion.targetState)1f else 0f
                shape=RoundedCornerShape(topStart=28.dp,topEnd=28.dp)
                clip=true
            }.background(Awr.surface).semantics{isTraversalGroup=true}.pointerInput(Unit){}){
            CompositionLocalProvider(LocalContentColor provides Awr.ink){content()}
        }
    }
}

internal fun taskPhaseLabel(phase:String?):String=when(phase){
    null,""->"读取中"
    "idle"->"待开始"
    "queued"->"等待执行"
    "running","inProgress"->"执行中"
    "approval"->"等待审批"
    "completed"->"已完成"
    "interrupted"->"已中断"
    "stopped","cancelled","canceled"->"已停止"
    "failed","error"->"执行失败"
    else->phase
}
internal fun permissionLabel(permission:String?):String=when(permission){
    "read"->"只读"
    "ask"->"逐次审批"
    "full"->"完全访问手机工作目录"
    else->"读取中"
}
