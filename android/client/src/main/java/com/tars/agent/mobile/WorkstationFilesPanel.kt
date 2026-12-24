package com.tars.agent.mobile

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import org.json.*
import java.io.File

/** Read and export only explicitly selected workstation files, without navigating its desktop. */
@Composable fun WorkstationFilesPanel(host:HostGateway,initialDirectory:String=""){
 key(host){WorkstationFilesContent(host,initialDirectory)}
}
@Composable private fun WorkstationFilesContent(host:HostGateway,initialDirectory:String){
 val context=LocalContext.current;val scope=rememberCoroutineScope()
 var directory by rememberSaveable(host.endpoint){mutableStateOf(initialDirectory)}
 var records by remember{mutableStateOf(emptyList<JSONObject>())};var page by remember{mutableIntStateOf(0)}
 var selected by remember{mutableStateOf<JSONObject?>(null)};var bytes by remember{mutableStateOf<ByteArray?>(null)}
 var image by remember{mutableStateOf<Bitmap?>(null)};var text by remember{mutableStateOf<String?>(null)}
 var pdfPage by remember{mutableIntStateOf(0)};var pdfPages by remember{mutableIntStateOf(0)}
 var error by remember{mutableStateOf<String?>(null)};var result by remember{mutableStateOf<String?>(null)};var busy by remember{mutableStateOf(false)}
 var exporting by remember{mutableStateOf<ByteArray?>(null)}
 fun work(action:suspend ()->Unit){if(busy)return;busy=true;scope.launch{try{action();error=null}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message}finally{busy=false}}}
 fun clearPreview(){selected=null;bytes=null;image=null;text=null;pdfPages=0;pdfPage=0}
 suspend fun load(){records=emptyList();page=0;records=(host.json("api/files"+(if(directory.isNotBlank())"?path=${q(directory)}" else "")) as JSONArray).objects()}
 suspend fun pdf(data:ByteArray,index:Int){
  val rendered=withContext(Dispatchers.IO){
   val temp=File.createTempFile("remote-preview-",".pdf",context.cacheDir)
   try{temp.writeBytes(data);ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_READ_ONLY).use{descriptor->PdfRenderer(descriptor).use{renderer->
    require(index in 0 until renderer.pageCount){"PDF页码已失效"}
    renderer.openPage(index).use{page->require(page.width>0&&page.height>0)
     val scale=minOf(2f,1400f/page.width,1800f/page.height)
     val bitmap=Bitmap.createBitmap((page.width*scale).toInt().coerceAtLeast(1),(page.height*scale).toInt().coerceAtLeast(1),Bitmap.Config.ARGB_8888)
     bitmap.eraseColor(android.graphics.Color.WHITE);page.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
     bitmap to renderer.pageCount
    }
   }}}finally{temp.delete()}
  };image=rendered.first;pdfPages=rendered.second;pdfPage=index
 }
 val export=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")){uri->
  val captured=exporting;exporting=null
  if(uri==null)result="已取消保存，工作机文件保留"
  if(uri!=null&&captured!=null)work{withContext(Dispatchers.IO){context.contentResolver.openOutputStream(uri,"wt")?.use{it.write(captured)} ?: throw java.io.IOException("无法写入导出位置")};result="所选工作机文件已保存到手机"}
 }
 LaunchedEffect(host){work{load()}}
 Text("工作机文件",style=MaterialTheme.typography.titleLarge)
 Text("文件仍在当前电脑；预览与下载只读取所选文件。",style=MaterialTheme.typography.bodySmall)
 OutlinedTextField(directory,{directory=it},Modifier.fillMaxWidth(),label={Text("工作机绝对目录")},enabled=!busy)
 Action("读取工作机目录",Modifier.fillMaxWidth(),!busy){clearPreview();work{load()}}
 if(directory.isNotBlank())Action("工作机上级目录",Modifier.fillMaxWidth(),!busy){
  directory=directory.trimEnd('/','\\').substringBeforeLast(if(directory.contains('\\'))'\\' else '/',"").ifEmpty{if(directory.startsWith('/'))"/" else directory}
  clearPreview();work{load()}
 }
 records.drop(page*40).take(40).forEach{record->Action(record.optString("name")+(if(record.optBoolean("directory"))" /" else ""),Modifier.fillMaxWidth(),!busy){
  clearPreview()
  if(record.optBoolean("directory")){directory=record.getString("path");work{load()}}
  else work{
   val data=host.bytes("api/preview?path=${q(record.getString("path"))}")
   val ext=record.optString("name").substringAfterLast('.').lowercase()
   val isPdf=data.size>=5&&data.copyOfRange(0,5).toString(Charsets.US_ASCII)=="%PDF-"
   if(isPdf)pdf(data,0)
   else if(ext in listOf("png","jpg","jpeg","webp","gif")){
    image=withContext(Dispatchers.IO){val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(data,0,data.size,bounds)
     require(bounds.outWidth>0&&bounds.outHeight>0){"图片无法解码"}
     val sample=generateSequence(1){it*2}.first{bounds.outWidth/it<=1600&&bounds.outHeight/it<=2400}
     BitmapFactory.decodeByteArray(data,0,data.size,BitmapFactory.Options().apply{inSampleSize=sample}) ?: throw java.io.IOException("图片无法解码")}
   }else{require(data.size<=1024*1024&&!data.contains(0)){"此文件不支持文本预览"};text=data.toString(Charsets.UTF_8).let{if(it.length>80000)it.take(80000)+"\n预览显示前80,000字符；保存文件可查看完整内容。" else it}}
   bytes=data;selected=record
  }
 }}
 if(records.size>40)Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
  Action("上一页",Modifier.weight(1f).fillMaxHeight(),page>0&&!busy){page--}
  Action("下一页",Modifier.weight(1f).fillMaxHeight(),(page+1)*40<records.size&&!busy){page++}
 }
 if(records.isEmpty()&&!busy)Text("此目录没有可预览的文件。")
 selected?.let{record->Text("已选：${record.optString("name")}")
  Action("保存所选文件到手机",Modifier.fillMaxWidth(),!busy&&bytes!=null&&exporting==null){exporting=bytes;export.launch(record.optString("name")+(if(pdfPages>0&&!record.optString("name").endsWith(".pdf",true))".pdf" else ""))}}
 if(pdfPages>0){Text("PDF 第 ${pdfPage+1} / $pdfPages 页")
  Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
   Action("上一页PDF",Modifier.weight(1f).fillMaxHeight(),pdfPage>0&&!busy){work{pdf(bytes!!,pdfPage-1)}}
   Action("下一页PDF",Modifier.weight(1f).fillMaxHeight(),pdfPage+1<pdfPages&&!busy){work{pdf(bytes!!,pdfPage+1)}}
  }}
 image?.let{Image(it.asImageBitmap(),"所选工作机文件预览",Modifier.fillMaxWidth().heightIn(max=600.dp))}
 text?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
 Notice(error,result)
}
