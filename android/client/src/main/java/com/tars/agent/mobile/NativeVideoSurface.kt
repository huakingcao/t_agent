package com.tars.agent.mobile

import android.content.Context
import android.view.SurfaceHolder
import android.view.SurfaceView
import org.webrtc.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/** Vsync-paced native video Surface with a bounded latest-frame presentation queue. */
open class NativeVideoSurface(context:Context,sharedContext:EglBase.Context,onFailure:()->Unit):SurfaceView(context),VideoSink,SurfaceHolder.Callback {
    private val closed=AtomicBoolean(false)
    private val renderer=EglRenderer("desktop-video")
    private val rendered=AtomicLong()
    val renderedFrames get()=rendered.get()
    init{
        // All capture presets are <=30fps. Align their swaps to Choreographer
        // instead of letting asynchronous video swaps compete with UI frames.
        val thread=EglThread.create(null,sharedContext,EglBase.CONFIG_PLAIN,RenderSynchronizer(30f))
        renderer.init(thread,GlRectDrawer(),false,true)
        renderer.setErrorCallback{if(!closed.get())onFailure()}
        renderer.addRenderListener{rendered.incrementAndGet()}
        holder.addCallback(this)
    }
    override fun onFrame(frame:VideoFrame){if(!closed.get())renderer.onFrame(frame)}
    override fun onSizeChanged(w:Int,h:Int,oldw:Int,oldh:Int){
        super.onSizeChanged(w,h,oldw,oldh)
        if(w>0&&h>0&&!closed.get())renderer.setLayoutAspectRatio(w.toFloat()/h)
    }
    override fun surfaceCreated(holder:SurfaceHolder){if(!closed.get())renderer.createEglSurface(holder.surface)}
    override fun surfaceChanged(holder:SurfaceHolder,format:Int,width:Int,height:Int){}
    override fun surfaceDestroyed(holder:SurfaceHolder){
        if(closed.get())return
        // The producer must release its window before Android destroys it.
        val released=CountDownLatch(1)
        renderer.releaseEglSurface{released.countDown()}
        ThreadUtils.awaitUninterruptibly(released)
    }
    fun release(){
        if(!closed.compareAndSet(false,true))return
        holder.removeCallback(this)
        renderer.release()
    }
}
