package com.tars.agent.mobile

import android.content.Context
import android.view.SurfaceHolder
import android.view.SurfaceView
import org.webrtc.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/** Vsync-paced native video Surface with a bounded latest-frame presentation queue. */
open class NativeVideoSurface(context:Context,sharedContext:EglBase.Context,onFailure:()->Unit):SurfaceView(context),VideoSink,SurfaceHolder.Callback {
    private val closed=AtomicBoolean(false)
    private val renderer=EglRenderer("desktop-video")
    private val eglThread=EglThread.create(null,sharedContext,EglBase.CONFIG_PLAIN,RenderSynchronizer(30f))
    private val rendered=AtomicLong()
    private val pending=AtomicReference<VideoFrame?>()
    private val scheduled=AtomicBoolean(false)
    private val uiFrames=AtomicInteger()
    private var waitingSince=0L
    private val metricsThread=android.os.HandlerThread("desktop-ui-completion").apply{start()}
    private var observedWindow:android.view.Window?=null
    private var observedTree:android.view.ViewTreeObserver?=null
    private val drawing=android.view.ViewTreeObserver.OnDrawListener {uiFrames.incrementAndGet()}
    private val completed=android.view.Window.OnFrameMetricsAvailableListener {_,_,dropped->
        uiFrames.updateAndGet{(it-dropped-1).coerceAtLeast(0)}
    }
    private val drain=object:Runnable {
        override fun run(){
            if(closed.get()){scheduled.set(false);return}
            val now=System.nanoTime()
            if(waitingSince==0L)waitingSince=now
            // Let actual UI GPU completion open the drawing window, with a
            // bounded wait that cannot freeze or suppress the video producer.
            if(uiFrames.get()>0&&now-waitingSince<8_000_000L){eglThread.handler.postDelayed(this,1);return}
            waitingSince=0L
            val frame=pending.getAndSet(null)
            try{if(frame!=null&&!closed.get())renderer.onFrame(frame)}finally{frame?.release()}
            scheduled.set(false)
            if(pending.get()!=null&&scheduled.compareAndSet(false,true))eglThread.handler.post(this)
        }
    }
    val renderedFrames get()=rendered.get()
    init{
        // All capture presets are <=30fps. Align their swaps to Choreographer
        // instead of letting asynchronous video swaps compete with UI frames.
        renderer.init(eglThread,GlRectDrawer(),false,true)
        renderer.setErrorCallback{if(!closed.get())onFailure()}
        renderer.addRenderListener{rendered.incrementAndGet()}
        holder.addCallback(this)
    }
    override fun onFrame(frame:VideoFrame){
        if(closed.get())return
        frame.retain();pending.getAndSet(frame)?.release()
        if(closed.get()){pending.getAndSet(null)?.release();return}
        if(scheduled.compareAndSet(false,true))eglThread.handler.post(drain)
    }
    override fun onAttachedToWindow(){
        super.onAttachedToWindow()
        if(closed.get())return
        var app:Context=context
        while(app is android.content.ContextWrapper&&app !is android.app.Activity)app=app.baseContext
        val window=(app as? android.app.Activity)?.window ?: return
        observedWindow=window;observedTree=window.decorView.viewTreeObserver
        observedTree?.addOnDrawListener(drawing)
        window.addOnFrameMetricsAvailableListener(completed,android.os.Handler(metricsThread.looper))
    }
    private fun stopObserving(){
        observedWindow?.removeOnFrameMetricsAvailableListener(completed);observedWindow=null
        observedTree?.takeIf{it.isAlive}?.removeOnDrawListener(drawing);observedTree=null;uiFrames.set(0)
    }
    override fun onDetachedFromWindow(){stopObserving();super.onDetachedFromWindow()}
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
        stopObserving();pending.getAndSet(null)?.release();eglThread.handler.removeCallbacks(drain)
        holder.removeCallback(this)
        renderer.release()
        metricsThread.quitSafely()
    }
}
