package com.tars.agent.mobile

import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import org.json.JSONObject

/** SAF grants are used only for the selected import/export. Phone workspace is a separate domain. */
@Composable fun PhoneFilesPanel(phone:PhoneTasks){
    val context=LocalContext.current;val scope=rememberCoroutineScope()
    var directory by rememberSaveable{mutableStateOf("")}
    var files by remember{mutableStateOf(emptyList<JSONObject>())}
    var chosen by rememberSaveable{mutableStateOf<String?>(null)}
    var exportPath by rememberSaveable{mutableStateOf<String?>(null)}
    var preview by remember{mutableStateOf<String?>(null)}
    var error by remember{mutableStateOf<String?>(null)}
    var result by remember{mutableStateOf<String?>(null)}
    var busy by remember{mutableStateOf(false)}
    var page by remember{mutableIntStateOf(0)}
    fun execute(action:suspend ()->Unit){if(busy)return;busy=true;scope.launch{try{action();error=null}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message}finally{busy=false}}}
    suspend fun reload(){files=withContext(Dispatchers.IO){phone.agent.files(directory).objects()}}
    val importer=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->if(uri==null){result="已取消导入，工作文件保留"}else execute{
        val path=withContext(Dispatchers.IO){
            var name="attachment.txt"
            context.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use{cursor->if(cursor.moveToFirst())name=cursor.getString(0)}
            context.contentResolver.openInputStream(uri)?.use{phone.agent.importFile(name,it)} ?: throw java.io.IOException("无法读取所选附件")
        };reload();result="附件已导入手机工作目录：${java.io.File(path).name}"
    }}
    val exporter=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")){uri->
        val path=exportPath;exportPath=null
        if(uri==null){result="已取消导出，工作文件保留"}
        else if(path!=null)execute{withContext(Dispatchers.IO){
            val file=phone.agent.file(path)
            require(file.isFile&&file.length()<=24*1024*1024){"文件不可导出或超过24MB限制"}
            context.contentResolver.openOutputStream(uri,"wt")?.use{output->file.inputStream().use{it.copyTo(output)}} ?: throw java.io.IOException("无法写入导出位置")
        };result="手机文件已导出"}
    }
    LaunchedEffect(directory){page=0;busy=true;try{reload();error=null}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message}finally{busy=false}}
    Text("手机工作文件",style=MaterialTheme.typography.titleLarge)
    Text("手机 Agent 的独立目录；导入文件后可在任务中引用文件名。")
    Text(if(directory.isEmpty())"根目录" else directory)
    Action("导入手机附件",Modifier.fillMaxWidth(),!busy){importer.launch(arrayOf("*/*"))}
    if(directory.isNotEmpty())Action("返回上级目录",Modifier.fillMaxWidth(),!busy){directory=directory.substringBeforeLast('/',"");chosen=null;preview=null}
    files.drop(page*40).take(40).forEach{file->
        val name=file.optString("name");val path=if(directory.isEmpty())name else "$directory/$name"
        Action(name+(if(file.optBoolean("directory"))" /" else ""),Modifier.fillMaxWidth(),!busy){
            if(file.optBoolean("directory")){directory=path;chosen=null;preview=null}
            else{chosen=path;preview=null;execute{preview=withContext(Dispatchers.IO){phone.agent.read(path)}}}
        }
    }
    if(files.size>40){Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        Action("上一页",Modifier.weight(1f).fillMaxHeight(),page>0&&!busy){page--}
        Action("下一页",Modifier.weight(1f).fillMaxHeight(),(page+1)*40<files.size&&!busy){page++}
    };Text("第 ${page+1} 页 · ${files.size} 个条目")}
    if(files.isEmpty()&&!busy)Text("此目录还没有文件。")
    chosen?.let{path->Text("已选：$path");Action("导出所选文件",Modifier.fillMaxWidth(),!busy){exportPath=path;exporter.launch(java.io.File(path).name)}}
    preview?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
    Notice(error,result)
}
