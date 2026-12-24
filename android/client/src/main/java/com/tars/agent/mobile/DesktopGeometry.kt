package com.tars.agent.mobile

import kotlin.math.*

data class DesktopPoint(val x:Float,val y:Float)
data class DesktopBounds(val left:Float,val top:Float,val width:Float,val height:Float)

/** One transform for rendered pixels and input. A resolution change invalidates the prior gesture. */
class DesktopGeometry {
    var sourceWidth=0;private set
    var sourceHeight=0;private set
    var viewportWidth=0;private set
    var viewportHeight=0;private set
    var revision=0L;private set
    var zoom=1f;private set
    private var panX=0f
    private var panY=0f
    private val fit get()=if(sourceWidth>0&&sourceHeight>0)min(viewportWidth.toFloat()/sourceWidth,viewportHeight.toFloat()/sourceHeight)else 0f
    val bounds:DesktopBounds get(){val scale=fit*zoom;val w=sourceWidth*scale;val h=sourceHeight*scale
        return DesktopBounds((viewportWidth-w)/2+panX,(viewportHeight-h)/2+panY,w,h)}
    fun configure(sourceWidth:Int,sourceHeight:Int,viewportWidth:Int,viewportHeight:Int){
        require(sourceWidth in 1..8192&&sourceHeight in 1..8192&&viewportWidth>0&&viewportHeight>0)
        if(this.sourceWidth==sourceWidth&&this.sourceHeight==sourceHeight&&this.viewportWidth==viewportWidth&&this.viewportHeight==viewportHeight)return
        this.sourceWidth=sourceWidth;this.sourceHeight=sourceHeight;this.viewportWidth=viewportWidth;this.viewportHeight=viewportHeight
        revision++;reset()
    }
    fun reset(){zoom=1f;panX=0f;panY=0f}
    fun sourceAt(point:DesktopPoint,gestureRevision:Long=revision):DesktopPoint? {
        if(gestureRevision!=revision||fit<=0||!point.x.isFinite()||!point.y.isFinite())return null
        val b=bounds
        if(point.x<b.left||point.y<b.top||point.x>=b.left+b.width||point.y>=b.top+b.height)return null
        return DesktopPoint(((point.x-b.left)/(fit*zoom)).coerceIn(0f,(sourceWidth-1).toFloat()),
            ((point.y-b.top)/(fit*zoom)).coerceIn(0f,(sourceHeight-1).toFloat()))
    }
    fun screenAt(point:DesktopPoint):DesktopPoint {val b=bounds;return DesktopPoint(b.left+point.x*fit*zoom,b.top+point.y*fit*zoom)}
    fun pan(dx:Float,dy:Float){require(dx.isFinite()&&dy.isFinite());panX+=dx;panY+=dy;clampPan()}
    fun zoomAt(factor:Float,pivot:DesktopPoint){
        require(factor.isFinite()&&factor>0&&pivot.x.isFinite()&&pivot.y.isFinite())
        if(fit<=0)return
        val b=bounds;val sourceX=(pivot.x-b.left)/(fit*zoom);val sourceY=(pivot.y-b.top)/(fit*zoom)
        zoom=(zoom*factor).coerceIn(1f,8f)
        panX=pivot.x-(viewportWidth-sourceWidth*fit*zoom)/2-sourceX*fit*zoom
        panY=pivot.y-(viewportHeight-sourceHeight*fit*zoom)/2-sourceY*fit*zoom
        clampPan()
    }
    private fun clampPan(){val b=bounds;val limitX=max(0f,(b.width-viewportWidth)/2);val limitY=max(0f,(b.height-viewportHeight)/2)
        panX=panX.coerceIn(-limitX,limitX);panY=panY.coerceIn(-limitY,limitY)}
}
