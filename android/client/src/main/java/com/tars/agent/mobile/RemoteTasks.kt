package com.tars.agent.mobile

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.*
import java.util.UUID

data class RemoteState(val online: Boolean = false, val busy: Boolean = false, val error: String? = null,
    val threads: List<JSONObject> = emptyList(), val history: JSONObject? = null,
    val models: List<JSONObject> = emptyList(), val result: String? = null,val createdRequest:JSONObject?=null,
    val createdThreadId:String?=null,val historyOlder:Boolean=false)

/** This scope owns only workstation tasks; phone work never shares its state or cancellation. */
class RemoteTasks(val host: HostGateway, private val scope: CoroutineScope) {
    private val mutable = MutableStateFlow(RemoteState())
    val state = mutable.asStateFlow()
    private val recovery=WorkstationRecovery(host,scope)
    private var connectionFailures=0
    private var readGeneration = 0
    private data class HistorySelection(val id:String,val cursor:String?,val generation:Int)
    @Volatile private var historySelection:HistorySelection?=null
    private var modelGeneration = 0
    private var catalogDirectory = ""
    private val activeActions = java.util.concurrent.atomic.AtomicInteger()
    private val taskMutation = java.util.concurrent.atomic.AtomicBoolean(false)
    private fun acceptedThread(value:JSONObject):String{
        val id=value.opt("threadId")
        require(id is String&&id.matches(Regex("[\\w-]{1,100}"))){"任务回执不完整，请查询原请求；不会重复创建"}
        return id
    }
    private fun action(job: suspend () -> Unit) = scope.launch {
        activeActions.incrementAndGet()
        mutable.update { it.copy(busy = true, error = null) }
        try { job() } catch (e: CancellationException) { throw e }
        catch (e: Exception) { mutable.update { it.copy(error = e.message ?: "工作机请求失败") } }
        finally { val remaining=activeActions.decrementAndGet();mutable.update { it.copy(busy = remaining>0) } }
    }
    private fun taskAction(work: suspend () -> Unit): Job {
        if(!taskMutation.compareAndSet(false,true))return Job().apply {complete()}
        return action {work()}.also {it.invokeOnCompletion {taskMutation.set(false)}}
    }
    fun connect() = action {
        try {
            val status = host.json("api/status") as JSONObject
            mutable.update { it.copy(online = true, result = if (status.optJSONObject("codexApp")?.optBoolean("connected") == true) "开发机在线" else "工作台在线，Codex未连接") }
            if(status.optJSONObject("codexApp")?.optBoolean("connected")==true)listNow()
            else mutable.update {it.copy(threads=emptyList(),history=null)}
            connectionFailures=0
        }catch(error:CancellationException){throw error}
        catch(error:Exception){
            mutable.update{it.copy(online=false,result=null)}
            if(error is java.io.IOException && !(error is HostFailure && error.status in 400..499)){
                connectionFailures++
                if(connectionFailures>=3){connectionFailures=0;recovery.recoverIfUnhealthy().join()}
            }
            throw error
        }
    }
    fun pair(token: String) = action {
        host.pair(token)
        val status=host.json("api/status") as JSONObject
        if(status.optJSONObject("codexApp")?.optBoolean("connected")==true)listNow()
        else mutable.update {it.copy(threads=emptyList(),history=null)}
        mutable.update { it.copy(online = true, result = "开发机已配对") }
    }
    private suspend fun listNow() {
        val result = host.json("api/codex/threads") as JSONObject
        val rows = listOf("pinnedThreads", "threads").flatMap { result.optJSONArray(it).objects() }
            .filter { it.optString("kind") == "codex" && it.optString("hostId") == "local" }.distinctBy { it.optString("id") }
        mutable.update { it.copy(threads = rows) }
    }
    fun list() = action { listNow() }
    fun history(id: String, cursor: String? = null): Job {
        val generation = ++readGeneration
        historySelection=HistorySelection(id,cursor,generation)
        mutable.update {it.copy(history=null,error=null,historyOlder=cursor!=null)}
        return action {
            try {
                val result = host.json("api/codex/thread/${q(id)}" + (cursor?.let { "?cursor=${q(it)}" } ?: "")) as JSONObject
                require(result.optJSONObject("thread")?.optString("id") == id) { "会话返回目标不一致" }
                if (generation == readGeneration) mutable.update { it.copy(history = result) }
            }catch(error:CancellationException){throw error}
            catch(error:Exception){if(generation==readGeneration)throw error}
        }
    }
    /** Read-only foreground refresh. Older pages and newer selections remain untouched. */
    suspend fun refreshLatest(id:String){
        val selected=historySelection?.takeIf{it.id==id&&it.cursor==null} ?: return
        if(activeActions.get()>0)return
        try{
            val result=host.json("api/codex/thread/${q(id)}") as JSONObject
            require(result.optJSONObject("thread")?.optString("id")==id){"会话返回目标不一致"}
            mutable.update{state->
                if(historySelection!=selected)state
                else if(state.history?.toString()==result.toString()&&state.error==null)state
                else state.copy(history=result,error=null)
            }
        }catch(error:CancellationException){throw error}
        catch(error:Exception){mutable.update{if(historySelection==selected)it.copy(error=error.message ?: "工作机请求失败")else it}}
    }
    fun invalidateModels() {
        ++modelGeneration
        catalogDirectory = ""
        mutable.update { it.copy(models = emptyList()) }
    }
    fun models(directory: String): Job {
        invalidateModels()
        val generation=modelGeneration
        return action {
            try {
                val result = host.json("api/models?directory=${q(directory)}") as JSONObject
                if(generation==modelGeneration){catalogDirectory = directory;mutable.update { it.copy(models = result.optJSONArray("models").objects()) }}
            }catch(error:CancellationException){throw error}
            catch(error:Exception){if(generation==modelGeneration)throw error}
        }
    }
    fun create(directory: String, prompt: String, model: String, effort: String) = taskAction {
        require(directory == catalogDirectory && state.value.models.any { it.optString("id") == model }) { "请先读取当前目录的开发机模型" }
        require(prompt.isNotBlank()) { "请输入任务内容" }
        val pending = host.pending()
        if (pending != null) { mutable.update { it.copy(result = "存在未确认请求，请先查回执或解除明确失败的请求") }; return@taskAction }
        val request = JSONObject().put("requestId", UUID.randomUUID()).put("directory", directory).put("prompt", prompt).put("model", model).put("effort", effort)
        mutable.update{it.copy(createdThreadId=null,createdRequest=null,result=null)}
        withContext(Dispatchers.IO) { host.pending(request) }
        try {
            val result = host.json("api/tasks", request) as JSONObject
            val accepted=acceptedThread(result)
            require(!result.has("accepted")||result.optBoolean("accepted")){"任务回执不完整，请查询原请求；不会重复创建"}
            withContext(Dispatchers.IO) { host.pending(null);if(host.draft("new")==prompt)host.draft("new","") }
            mutable.update { it.copy(result = "开发机已接收任务：$accepted",createdRequest=request,createdThreadId=accepted) }
            listNow()
        } catch (e: HostFailure) {
            if (e.notStarted) { host.json("api/tasks/release", JSONObject().put("requestId", request.getString("requestId"))); withContext(Dispatchers.IO) { host.pending(null) } }
            throw e
        }
    }
    fun receipt(release: Boolean) = taskAction {
        val pending = host.pending() ?: return@taskAction
        if (release) {
            host.json("api/tasks/release", JSONObject().put("requestId", pending.getString("requestId")))
            withContext(Dispatchers.IO) { host.pending(null) }
            mutable.update { it.copy(result = "失败请求已解除，当前草稿保留") }
        } else {
            val result = host.json("api/tasks/receipt?requestId=${q(pending.getString("requestId"))}") as JSONObject
            val phase = result.optString("phase", result.optString("status"))
            if (phase == "accepted" || result.optJSONObject("result") != null){
                val thread=acceptedThread(result.optJSONObject("result") ?: result)
                withContext(Dispatchers.IO){host.pending(null);if(host.draft("new")==pending.optString("prompt"))host.draft("new","")}
                mutable.update{it.copy(result="开发机已接收任务：$thread",createdRequest=pending,createdThreadId=thread)}
                listNow()
            }else mutable.update { it.copy(result = "原请求回执：$phase") }
        }
    }
    fun createDirectory(path: String) = action { host.json("api/directories", JSONObject().put("path", path)); mutable.update { it.copy(result = "工作目录已创建，可重新读取模型") } }
}
fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
