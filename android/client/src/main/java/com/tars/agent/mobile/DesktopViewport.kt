package com.tars.agent.mobile

import android.content.Context
import android.graphics.*
import android.os.Handler
import android.os.HandlerThread
import android.view.*
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

/** Independent Canvas producer. UI input and rendering share the same source transform. */
class DesktopViewport(context: Context,
    private val rendererFactory:(Context,org.webrtc.EglBase.Context,()->Unit)->NativeVideoSurface={app,egl,failure->NativeVideoSurface(app,egl,failure)}
) : android.widget.FrameLayout(context), SurfaceHolder.Callback {
    private val surface=SurfaceView(context)
    private val holder get()=surface.holder
    @Volatile private var renderer:NativeVideoSurface?=null
    val renderedVideoFrames get()=renderer?.renderedFrames ?: 0L
    private var native:NativeVideo?=null
    private var videoBounds:DesktopBounds?=null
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
    private val heldKeys=mutableMapOf<Pair<Int,Int>,Int>()
    private fun releaseKeys(){for(code in heldKeys.values)stream?.key(code,false);heldKeys.clear()}
    private var pointerDown = false
    private var multiTouch = false
    private var moved = false
    private var down = DesktopPoint(0f,0f)
    private var last = down
    private var lastRemote = DesktopPoint(0f,0f)
    private var fingersReleased = false
    private var revision = 0L
    private var mouseWheelX=0f
    private var mouseWheelY=0f
    private var wheel = 0f
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private var watchedRenderer:NativeVideoSurface?=null
    private var lastPresentedFrame=0L
    private var lastPresentationAt=0L
    private var presentationFailed=false
    // Decoding can continue after a Surface stops presenting. Observe actual
    // swaps independently so a dead renderer cannot leave a permanently frozen desktop.
    private val presentationWatchdog=object:Runnable {
        override fun run(){
            if(disposed.get())return
            val current=renderer
            if(current==null||!isShown||stream?.state?.value?.nativeVideo!=true){
                watchedRenderer=null;lastPresentationAt=0L;presentationFailed=false
            }else{
                val now=android.os.SystemClock.elapsedRealtime()
                val frames=current.renderedFrames
                if(current!==watchedRenderer||frames!=lastPresentedFrame){
                    watchedRenderer=current;lastPresentedFrame=frames;lastPresentationAt=now;presentationFailed=false
                }else if(!presentationFailed&&now-lastPresentationAt>=5000){
                    presentationFailed=true;native?.renderingFailed()
                }
            }
            ui.postDelayed(this,1000)
        }
    }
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
    init {setBackgroundColor(Color.rgb(20,27,38));addView(surface,LayoutParams(-1,-1));holder.addCallback(this);isFocusable=true;isFocusableInTouchMode=true;contentDescription="远程桌面画面，单击、双击、拖动；长按右键，双指缩放和平移";ui.postDelayed(presentationWatchdog,1000)}
    fun bind(value:DesktopStream){
        if(stream===value)return
        stream?.onFrame=null;releasePointer();releaseKeys();stream=value
        value.onFrame={requestFrame()};requestFrame()
    }
    fun fit(){synchronized(geometryLock){geometry.reset()};requestFrame()}
    fun sourceAt(x:Float,y:Float):DesktopPoint?=synchronized(geometryLock){geometry.sourceAt(DesktopPoint(x,y),revision)}
    private fun pointer(x:Float,y:Float,mask:Int){sourceAt(x,y)?.let{lastRemote=it;stream?.pointer(it.x.toInt(),it.y.toInt(),mask)}}
    private fun click(x:Float,y:Float,mask:Int){pointer(x,y,mask);pointer(x,y,0)}
    private fun releasePointer(){if(pointerDown){stream?.pointer(lastRemote.x.toInt(),lastRemote.y.toInt(),0);pointerDown=false}}
    override fun onTouchEvent(event:MotionEvent):Boolean {
        onInteraction();requestFocus()
        if(stream?.inputReady!=true){releasePointer();return true}
        if(event.isFromSource(InputDevice.SOURCE_MOUSE)){
            return mouse(event)
        }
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
    private fun mouse(event:MotionEvent):Boolean {
        if(event.actionMasked==MotionEvent.ACTION_UP||event.actionMasked==MotionEvent.ACTION_CANCEL||event.actionMasked==MotionEvent.ACTION_BUTTON_RELEASE&&event.buttonState==0){releasePointer();return true}
        val source=synchronized(geometryLock){geometry.sourceAt(DesktopPoint(event.x,event.y))} ?: return true
        lastRemote=source
        val mask=(if(event.buttonState and MotionEvent.BUTTON_PRIMARY!=0)1 else 0) or
            (if(event.buttonState and MotionEvent.BUTTON_TERTIARY!=0)2 else 0) or
            (if(event.buttonState and MotionEvent.BUTTON_SECONDARY!=0)4 else 0)
        when(event.actionMasked){
            MotionEvent.ACTION_SCROLL->{
                fun wheel(amount:Float,pending:Float,positive:Int,negative:Int):Float{
                    if(!amount.isFinite())return pending
                    val total=(pending+amount).coerceIn(-8f,8f)
                    repeat(kotlin.math.abs(total).toInt()){
                        stream?.pointer(source.x.toInt(),source.y.toInt(),if(total>0)positive else negative);stream?.pointer(source.x.toInt(),source.y.toInt(),0)
                    }
                    return total-total.toInt()
                }
                mouseWheelY=wheel(event.getAxisValue(MotionEvent.AXIS_VSCROLL),mouseWheelY,8,16)
                mouseWheelX=wheel(event.getAxisValue(MotionEvent.AXIS_HSCROLL),mouseWheelX,64,32)
            }
            MotionEvent.ACTION_CANCEL,MotionEvent.ACTION_UP->{stream?.pointer(source.x.toInt(),source.y.toInt(),0);pointerDown=false}
            else->{stream?.pointer(source.x.toInt(),source.y.toInt(),mask);pointerDown=mask!=0}
        }
        return true
    }
    override fun onGenericMotionEvent(event:MotionEvent):Boolean {
        if(event.isFromSource(InputDevice.SOURCE_MOUSE)){onInteraction();if(stream?.inputReady!=true){releasePointer();return true};return mouse(event)}
        return super.onGenericMotionEvent(event)
    }
    private fun remoteKey(event:KeyEvent):Int?=when(event.keyCode){
        KeyEvent.KEYCODE_ENTER,KeyEvent.KEYCODE_NUMPAD_ENTER->0xff0d
        KeyEvent.KEYCODE_TAB->0xff09
        KeyEvent.KEYCODE_DEL->0xff08
        KeyEvent.KEYCODE_FORWARD_DEL->0xffff
        KeyEvent.KEYCODE_ESCAPE->0xff1b
        KeyEvent.KEYCODE_DPAD_LEFT->0xff51
        KeyEvent.KEYCODE_DPAD_UP->0xff52
        KeyEvent.KEYCODE_DPAD_RIGHT->0xff53
        KeyEvent.KEYCODE_DPAD_DOWN->0xff54
        KeyEvent.KEYCODE_MOVE_HOME->0xff50
        KeyEvent.KEYCODE_MOVE_END->0xff57
        KeyEvent.KEYCODE_PAGE_UP->0xff55
        KeyEvent.KEYCODE_PAGE_DOWN->0xff56
        KeyEvent.KEYCODE_SHIFT_LEFT->0xffe1
        KeyEvent.KEYCODE_SHIFT_RIGHT->0xffe2
        KeyEvent.KEYCODE_CTRL_LEFT->0xffe3
        KeyEvent.KEYCODE_CTRL_RIGHT->0xffe4
        KeyEvent.KEYCODE_ALT_LEFT->0xffe9
        KeyEvent.KEYCODE_ALT_RIGHT->0xffea
        KeyEvent.KEYCODE_META_LEFT->0xffeb
        KeyEvent.KEYCODE_META_RIGHT->0xffec
        KeyEvent.KEYCODE_INSERT->0xff63
        KeyEvent.KEYCODE_SYSRQ->0xff61
        KeyEvent.KEYCODE_BREAK->0xff13
        KeyEvent.KEYCODE_CAPS_LOCK->0xffe5
        KeyEvent.KEYCODE_NUM_LOCK->0xff7f
        KeyEvent.KEYCODE_SCROLL_LOCK->0xff14
        in KeyEvent.KEYCODE_F1..KeyEvent.KEYCODE_F12->0xffbe+event.keyCode-KeyEvent.KEYCODE_F1
        in KeyEvent.KEYCODE_A..KeyEvent.KEYCODE_Z->'a'.code+event.keyCode-KeyEvent.KEYCODE_A
        KeyEvent.KEYCODE_BACK,KeyEvent.KEYCODE_VOLUME_UP,KeyEvent.KEYCODE_VOLUME_DOWN->null
        else->event.getUnicodeChar(event.metaState and KeyEvent.META_CTRL_MASK.inv() and KeyEvent.META_ALT_MASK.inv())
            .takeIf{it>=32&&it<=0x10ffff}?.let{if(it<=255)it else 0x01000000 or it}
    }
    override fun onKeyDown(code:Int,event:KeyEvent):Boolean {
        val identity=event.deviceId to code
        val value=heldKeys[identity] ?: remoteKey(event) ?: return super.onKeyDown(code,event)
        if(stream?.inputReady!=true)return true
        if(!heldKeys.containsKey(identity)){heldKeys[identity]=value;onInteraction();stream?.key(value,true)}
        return true
    }
    override fun onKeyUp(code:Int,event:KeyEvent):Boolean {
        val value=heldKeys.remove(event.deviceId to code) ?: remoteKey(event) ?: return super.onKeyUp(code,event)
        stream?.key(value,false);return true
    }
    override fun onFocusChanged(gainFocus:Boolean,direction:Int,previouslyFocusedRect:Rect?){
        super.onFocusChanged(gainFocus,direction,previouslyFocusedRect);if(!gainFocus){releasePointer();releaseKeys()}
    }
    private fun centroid(event:MotionEvent):DesktopPoint {var x=0f;var y=0f;for(i in 0 until event.pointerCount){x+=event.getX(i);y+=event.getY(i)};return DesktopPoint(x/event.pointerCount,y/event.pointerCount)}
    private fun updateVideo(){
        if(disposed.get())return
        val value=stream ?: return
        val next=value.video
        if(native!==next){
            renderer?.let {old->native?.removeSink(old);old.release();removeView(old)}
            renderer=null;native=next;videoBounds=null
            if(next!=null){
                var created:NativeVideoSurface?=null
                renderer=try{rendererFactory(context,next.egl.eglBaseContext,next::renderingFailed).also {view->
                created=view
                // Render at the actual viewport size. A source-sized fixed surface needlessly
                // shades offscreen pixels on phones; zoom still resizes this view with geometry.
                addView(view,LayoutParams(-1,-1));next.addSink(view)
                }}catch(_:RuntimeException){
                    created?.let{view->next.removeSink(view);runCatching{view.release()};if(view.parent===this)removeView(view)}
                    next.renderingFailed();null
                }
            }
        }
        val active=value.state.value.nativeVideo&&renderer!=null
        surface.visibility=if(active)View.INVISIBLE else View.VISIBLE
        renderer?.visibility=if(active)View.VISIBLE else View.INVISIBLE
        if(active&&width>0&&height>0&&value.state.value.width>0){
            synchronized(geometryLock){geometry.configure(value.state.value.width,value.state.value.height,width,height)}
            val bounds=synchronized(geometryLock){geometry.bounds}
            if(videoBounds!=bounds){videoBounds=bounds;requestLayout()}
        }
    }
    override fun onSizeChanged(w:Int,h:Int,oldw:Int,oldh:Int){
        super.onSizeChanged(w,h,oldw,oldh);releasePointer();videoBounds=null
        val state=stream?.state?.value
        if(w>0&&h>0&&state!=null&&state.width>0&&state.height>0)synchronized(geometryLock){geometry.configure(state.width,state.height,w,h)}
        requestFrame()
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
    fun dispose(){if(!disposed.compareAndSet(false,true))return;releasePointer();releaseKeys();stream?.onFrame=null;stream=null;ready=false;handler.removeCallbacksAndMessages(null);producer.quitSafely();ui.removeCallbacks(videoUpdate);ui.removeCallbacks(presentationWatchdog);renderer?.let{native?.removeSink(it);it.release()};renderer=null;native=null}
}
