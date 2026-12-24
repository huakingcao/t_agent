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
import androidx.compose.ui.semantics.*

object Awr {
    val background = Color(0xFFEDF0F5)
    val surface = Color(0xFFF7F9FC)
    val ink = Color(0xFF354256)
    val accent = Color(0xFF527A82)
    val muted = Color(0xFF637287)
    val shape = RoundedCornerShape(22.dp)
}
@Composable fun AgentTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = lightColorScheme(primary=Awr.accent, background=Awr.background,
        surface=Awr.surface, onSurface=Awr.ink, onBackground=Awr.ink, secondary=Awr.muted), content=content)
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
    (error ?: result)?.let { Text(it, color=if(error!=null) MaterialTheme.colorScheme.error else Awr.muted,
        style=MaterialTheme.typography.bodyMedium,modifier=Modifier.padding(vertical=8.dp)) }
}

/** All product sheets stay in the Activity compositor; no platform Dialog window. */
@Composable fun AwrSheet(visible:Boolean,onDismiss:()->Unit,content:@Composable ()->Unit){
    AnimatedVisibility(visible=visible,enter=fadeIn(tween(180)),exit=fadeOut(tween(150)),modifier=Modifier.fillMaxSize()){
        BoxWithConstraints(Modifier.fillMaxSize()){
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=0.32f)).semantics {contentDescription="关闭操作面板"}.clickable(onClick=onDismiss))
            Surface(modifier=Modifier.align(Alignment.BottomCenter).fillMaxWidth().heightIn(max=maxHeight*0.9f)
                .imePadding().animateEnterExit(enter=slideInVertically(spring(dampingRatio=0.9f,stiffness=500f)){it},exit=slideOutVertically(tween(180)){it}),
                color=Awr.surface,shape=RoundedCornerShape(topStart=28.dp,topEnd=28.dp),shadowElevation=8.dp){
                content()
            }
        }
    }
}
