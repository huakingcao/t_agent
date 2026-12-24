package com.tars.agent.mobile

import android.content.Context
import com.tars.agent.mobile.local.PhoneAgent
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.*
import java.util.UUID

data class PhoneState(val busy: Boolean = false, val error: String? = null, val result: String? = null,
    val profiles: List<JSONObject> = emptyList(), val sessions: List<JSONObject> = emptyList(),
    val selected: JSONObject? = null, val approval: JSONObject? = null)

class PhoneTasks(context: Context, private val scope: CoroutineScope) {
    val agent = PhoneAgent(context)
    private val drafts = context.getSharedPreferences("phone-drafts-v3", 0)
    private val mutable = MutableStateFlow(PhoneState())
    val state = mutable.asStateFlow()
    private var poll: Job? = null
    private var selectedId: String? = null
    private val acting=java.util.concurrent.atomic.AtomicBoolean(false)
    private fun action(work: suspend () -> Unit):Job {
        if(!acting.compareAndSet(false,true))return Job().apply {complete()}
        mutable.update { it.copy(busy = true, error = null) }
        return scope.launch {
            try { work() } catch (e: CancellationException) { throw e }
            catch (e: Exception) { mutable.update { it.copy(error = e.message ?: "手机任务操作失败") } }
        }.also {it.invokeOnCompletion {acting.set(false);mutable.update {state->state.copy(busy=false)}}}
    }
    fun draft(id: String) = drafts.getString(id, "")!!
    fun draft(id: String, value: String) { drafts.edit().putString(id, value).apply() }
    fun list() = action {
        poll?.cancel(); selectedId = null
        val data = withContext(Dispatchers.IO) { agent.profiles().objects() to agent.sessions().objects() }
        mutable.update { it.copy(profiles = data.first, sessions = data.second, selected = null, approval = null) }
    }
    fun profiles() = action { val profiles = withContext(Dispatchers.IO) { agent.profiles().objects() }; mutable.update { it.copy(profiles = profiles) } }
    fun save(kind: String, model: String, key: String,thinking:String="default",effort:String="default") = action {
        withContext(Dispatchers.IO) { agent.saveProfile(kind, model, key,thinking,effort) }
        val profiles = withContext(Dispatchers.IO) { agent.profiles().objects() }
        mutable.update { it.copy(profiles = profiles, result = "手机模型Key已独立加密保存") }
    }
    fun verify(kind: String, model: String, key: String,thinking:String="default",effort:String="default") = action {
        val answer = withContext(Dispatchers.IO) { agent.verify(kind, model, key,thinking,effort) }
        mutable.update { it.copy(result = "手机直连成功：${answer.optString("content")}") }
    }
    fun remove(kind: String) = action {
        withContext(Dispatchers.IO) { agent.removeProfile(kind) }
        val profiles = withContext(Dispatchers.IO) { agent.profiles().objects() }; mutable.update { it.copy(profiles = profiles, result = "手机模型配置已移除") }
    }
    fun create(profile: String, onCreated: (String) -> Unit) = action {
        val session = withContext(Dispatchers.IO) { agent.create(profile, "ask") }
        onCreated(session.getString("id"))
    }
    fun select(id: String) {
        poll?.cancel(); selectedId = id
        mutable.update { it.copy(selected = null, error = null, approval = null) }
        poll = scope.launch {
            while (isActive && selectedId == id) {
                try {
                    val snapshot = withContext(Dispatchers.IO) { agent.session(id) to agent.approval(id) }
                    if (selectedId == id) mutable.update {
                        if(it.selected?.optLong("version")==snapshot.first.optLong("version")&&it.approval?.toString()==snapshot.second?.toString()&&it.error==null)it
                        else it.copy(selected = snapshot.first, approval = snapshot.second, error = null)
                    }
                } catch (e: CancellationException) { throw e }
                catch (e: Exception) { if(selectedId==id)mutable.update { it.copy(error = e.message) } }
                delay(300)
            }
        }
    }
    fun submit(id: String, text: String) = action {
        require(text.isNotBlank()) { "请输入手机任务内容" }
        withContext(Dispatchers.IO) {
            agent.submit(id, text, UUID.randomUUID().toString())
            if (draft(id) == text) check(drafts.edit().remove(id).commit())
        }
    }
    fun stop(id: String) = action { withContext(Dispatchers.IO) { agent.stop(id) } }
    fun approve(id: String, allow: Boolean) = action { withContext(Dispatchers.IO) { agent.decide(id, allow) } }
    fun configure(id: String, profile: String, permission: String) = action { withContext(Dispatchers.IO) { agent.configureSession(id, profile, permission) } }
}
