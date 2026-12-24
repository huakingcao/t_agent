package com.tars.agent.mobile

import org.junit.Assert.*
import org.junit.Test

class DesktopGeometryTest {
    @Test fun letterboxEdgesAndEverySourcePointUseOneTransform(){
        for((w,h) in listOf(360 to 800,800 to 360,480 to 960)){
            val geometry=DesktopGeometry();geometry.configure(1920,1080,w,h)
            assertNull(geometry.sourceAt(DesktopPoint(-1f,-1f)))
            for(y in 0..1079 step 17)for(x in 0..1919 step 17){val source=DesktopPoint(x.toFloat(),y.toFloat());val screen=geometry.screenAt(source);val mapped=geometry.sourceAt(screen)!!
                assertEquals(source.x,mapped.x,0.001f);assertEquals(source.y,mapped.y,0.001f)}
            if(h>w)assertNull(geometry.sourceAt(DesktopPoint(w/2f,0f)))
        }
    }
    @Test fun pinchKeepsPointerAnchorAndPanCannotLoseDesktop(){
        val geometry=DesktopGeometry();geometry.configure(1920,1080,800,600)
        val pivot=DesktopPoint(420f,310f);val before=geometry.sourceAt(pivot)!!
        geometry.zoomAt(2f,pivot);val after=geometry.sourceAt(pivot)!!
        assertEquals(before.x,after.x,0.001f);assertEquals(before.y,after.y,0.001f)
        geometry.pan(100000f,-100000f);val b=geometry.bounds
        assertTrue(b.left<=0&&b.left+b.width>=800);assertTrue(b.top<=0&&b.top+b.height>=600)
        geometry.zoomAt(100f,pivot);assertEquals(8f,geometry.zoom,0f)
        geometry.zoomAt(0.001f,pivot);assertEquals(1f,geometry.zoom,0f)
    }
    @Test fun resolutionChangeRejectsOldGestureAndInvalidNumbers(){
        val geometry=DesktopGeometry();geometry.configure(1280,720,360,800);val old=geometry.revision
        geometry.configure(1920,1080,360,800);assertNull(geometry.sourceAt(DesktopPoint(180f,400f),old))
        assertNull(geometry.sourceAt(DesktopPoint(Float.NaN,1f)))
        try{geometry.zoomAt(Float.POSITIVE_INFINITY,DesktopPoint(1f,1f));fail()}catch(_:IllegalArgumentException){}
    }
 @org.junit.Test fun disconnectedViewportDoesNotConsumeSystemBackOrVolume(){
  val instrumentation=androidx.test.platform.app.InstrumentationRegistry.getInstrumentation()
  val context=instrumentation.targetContext
  val scope=kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob()+kotlinx.coroutines.Dispatchers.Main)
  instrumentation.runOnMainSync{
   val view=DesktopViewport(context)
   view.bind(DesktopStream(HostGateway(context,"http://127.0.0.1:3132/"),scope))
   try{
    for(code in listOf(android.view.KeyEvent.KEYCODE_BACK,android.view.KeyEvent.KEYCODE_VOLUME_UP,android.view.KeyEvent.KEYCODE_VOLUME_DOWN)){
     org.junit.Assert.assertFalse("System key must remain available while disconnected",view.onKeyDown(code,android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN,code)))
    }
    org.junit.Assert.assertTrue(view.onKeyDown(android.view.KeyEvent.KEYCODE_A,android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN,android.view.KeyEvent.KEYCODE_A)))
   }finally{view.dispose()}
  }
  scope.coroutineContext[kotlinx.coroutines.Job]?.cancel()
 }

}
