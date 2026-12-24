package com.tars.agent.mobile

import android.content.Context
import android.graphics.*
import android.os.Handler
import android.os.HandlerThread
import android.view.*
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

/** Independent Canvas producer. UI input and rendering share the same source transform. */
class DesktopViewport(context: Context) : android.widget.FrameLayout(context), SurfaceHolder.Callback {
    private val surface=SurfaceView(context)
    private val holder get()=surface.holder
    private var renderer:org.webrtc.SurfaceViewRenderer?=null
    private var native:NativeVideo?=null
    private val ui=Handler(android.os.Looper.getMainLooper())
    private val geometry = DesktopGeometry()
    private val geometryLock = Any()
    private val producer = HandlerThread("desktop-surface").apply { start() }
    private val handler = Handler(producer.looper)
    private val scheduled = AtomicBoolean(false)
    private val disposed = AtomicBoolean(false)
    @Volatile private var ready = false
    @Volatile private var stream: DesktopStream? = null
    var onInteraction: () -> Unit = {}
    var scrollMode = false
    private var pointerDown = false
    private var multiTouch = false
    private var moved = false
    private var down = DesktopPoint(0f,0f)
    private var last = down
    private var lastRemote = DesktopPoint(0f,0f)
    private var fingersReleased = false
    private var revision = 0L
    private var wheel = 0f
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val gestures = GestureDetector(context,object:GestureDetector.SimpleOnGestureListener(){
        override fun onDown(e:MotionEvent)=true
        override fun onSingleTapUp(e:MotionEvent):Boolean {if(!moved&&!multiTouch&&!scrollMode)click(e.x,e.y,1);return true}
        override fun onDoubleTap(e:MotionEvent):Boolean {if(!multiTouch&&!scrollMode)click(e.x,e.y,1);return true}
        override fun onLongPress(e:MotionEvent){if(!moved&&!multiTouch&&!scrollMode){click(e.x,e.y,4);moved=true}}
    })
    private val scale = ScaleGestureDetector(context,object:ScaleGestureDetector.SimpleOnScaleGestureListener(){
        override fun onScale(detector:ScaleGestureDetector):Boolean {
            synchronized(geometryLock){geometry.zoomAt(detector.scaleFactor,DesktopPoint(detector.focusX,detector.focusY))}
            requestFrame();return true
        }
    })
    init {setBackgroundColor(Color.rgb(20,27,38));addView(surface,LayoutParams(-1,-1));holder.addCallback(this);isFocusable=true;contentDescription="远程桌面画面，单击、双击、拖动；长按右键，双指缩放和平移"}
    fun bind(value:DesktopStream){
        if(stream===value)return
        stream?.onFrame=null;releasePointer();stream=value
        value.onFrame={requestFrame()};requestFrame()
    }
    fun fit(){synchronized(geometryLock){geometry.reset()};requestFrame()}
    fun sourceAt(x:Float,y:Float):DesktopPoint?=synchronized(geometryLock){geometry.sourceAt(DesktopPoint(x,y),revision)}
    private fun pointer(x:Float,y:Float,mask:Int){sourceAt(x,y)?.let{lastRemote=it;stream?.pointer(it.x.toInt(),it.y.toInt(),mask)}}
    private fun click(x:Float,y:Float,mask:Int){pointer(x,y,mask);pointer(x,y,0)}
    private fun releasePointer(){if(pointerDown){stream?.pointer(lastRemote.x.toInt(),lastRemote.y.toInt(),0);pointerDown=false}}
    override fun onTouchEvent(event:MotionEvent):Boolean {
        onInteraction()
        when(event.actionMasked){
            MotionEvent.ACTION_DOWN->{releasePointer();down=DesktopPoint(event.x,event.y);last=down;moved=false;multiTouch=false;fingersReleased=false;wheel=0f
                revision=synchronized(geometryLock){geometry.revision}}
            MotionEvent.ACTION_POINTER_DOWN->{releasePointer();multiTouch=true;last=centroid(event)}
            MotionEvent.ACTION_POINTER_UP->{fingersReleased=true}
            MotionEvent.ACTION_MOVE->{
                val point=if(multiTouch)centroid(event)else DesktopPoint(event.x,event.y)
                if(multiTouch&&!fingersReleased){
                    synchronized(geometryLock){if(geometry.revision==revision)geometry.pan(point.x-last.x,point.y-last.y)}
                    requestFrame()
                }else if(multiTouch){/* No one-finger remote input after a pinch until all fingers lift. */}
                else if(scrollMode){
                    wheel+=point.y-last.y
                    while(abs(wheel)>=40f){click(point.x,point.y,if(wheel<0)16 else 8);wheel+=if(wheel<0)40 else -40}
                    moved=true
                }else if(abs(point.x-down.x)>slop||abs(point.y-down.y)>slop||moved){
                    if(!pointerDown&&!moved&&sourceAt(down.x,down.y)!=null){pointer(down.x,down.y,1);pointerDown=true}
                    moved=true;if(pointerDown)pointer(point.x,point.y,1)
                }
                last=point
            }
            MotionEvent.ACTION_UP,MotionEvent.ACTION_CANCEL->{releasePointer();if(event.actionMasked==MotionEvent.ACTION_CANCEL)moved=true}
        }
        scale.onTouchEvent(event)
        if(!multiTouch)gestures.onTouchEvent(event)
        else if(event.actionMasked==MotionEvent.ACTION_POINTER_DOWN){
            val cancel=MotionEvent.obtain(event);cancel.action=MotionEvent.ACTION_CANCEL;gestures.onTouchEvent(cancel);cancel.recycle()
        }
        return true
    }
    private fun centroid(event:MotionEvent):DesktopPoint {var x=0f;var y=0f;for(i in 0 until event.pointerCount){x+=event.getX(i);y+=event.getY(i)};return DesktopPoint(x/event.pointerCount,y/event.pointerCount)}
    private fun updateVideo(){
        if(disposed.get())return
        val value=stream ?: return
        val next=value.video
        if(native!==next){
            renderer?.let {old->native?.removeSink(old);old.release();removeView(old)}
            renderer=null;native=next
            if(next!=null){renderer=org.webrtc.SurfaceViewRenderer(context).also {view->
                view.init(next.egl.eglBaseContext,null);view.setScalingType(org.webrtc.RendererCommon.ScalingType.SCALE_ASPECT_FIT)
                view.setEnableHardwareScaler(true);addView(view,LayoutParams(-1,-1));next.addSink(view)
            }}
        }
        val active=value.state.value.nativeVideo&&renderer!=null
        surface.visibility=if(active)View.INVISIBLE else View.VISIBLE
        renderer?.visibility=if(active)View.VISIBLE else View.INVISIBLE
        if(active&&width>0&&height>0&&value.state.value.width>0){
            synchronized(geometryLock){geometry.configure(value.state.value.width,value.state.value.height,width,height)}
            requestLayout()
        }
    }
    override fun onLayout(changed:Boolean,left:Int,top:Int,right:Int,bottom:Int){
        surface.layout(0,0,width,height)
        renderer?.let {view->val b=synchronized(geometryLock){geometry.bounds}
            if(b.width>0&&b.height>0){view.measure(MeasureSpec.makeMeasureSpec(b.width.toInt().coerceAtLeast(1),MeasureSpec.EXACTLY),MeasureSpec.makeMeasureSpec(b.height.toInt().coerceAtLeast(1),MeasureSpec.EXACTLY))
                view.layout(b.left.toInt(),b.top.toInt(),(b.left+b.width).toInt(),(b.top+b.height).toInt())}}
    }
    private val videoUpdate=Runnable {updateVideo()}
    private fun requestFrame(){
        ui.removeCallbacks(videoUpdate);ui.post(videoUpdate)
        if(disposed.get()||!ready||!scheduled.compareAndSet(false,true))return
        handler.post {
            scheduled.set(false)
            if(disposed.get()||!ready||stream?.state?.value?.nativeVideo==true)return@post
            var canvas:Canvas?=null
            try{
                canvas=holder.lockCanvas() ?: return@post
                canvas.drawColor(Color.rgb(20,27,38))
                val value=stream ?: return@post
                value.paint {bitmap->
                    val bounds=synchronized(geometryLock){geometry.configure(bitmap.width,bitmap.height,canvas.width,canvas.height);geometry.bounds}
                    canvas.drawBitmap(bitmap,null,RectF(bounds.left,bounds.top,bounds.left+bounds.width,bounds.top+bounds.height),paint)
                }
            }catch(_:IllegalArgumentException){/* Surface can disappear between callbacks. */}
            finally{canvas?.let{runCatching{holder.unlockCanvasAndPost(it)}}}
        }
    }
    override fun surfaceCreated(holder:SurfaceHolder){ready=true;requestFrame()}
    override fun surfaceChanged(holder:SurfaceHolder,format:Int,width:Int,height:Int){releasePointer();requestFrame()}
    override fun surfaceDestroyed(holder:SurfaceHolder){ready=false;releasePointer()}
    fun dispose(){if(!disposed.compareAndSet(false,true))return;releasePointer();stream?.onFrame=null;stream=null;ready=false;handler.removeCallbacksAndMessages(null);producer.quitSafely();ui.removeCallbacks(videoUpdate);renderer?.let{native?.removeSink(it);it.release()};renderer=null;native=null}
}
