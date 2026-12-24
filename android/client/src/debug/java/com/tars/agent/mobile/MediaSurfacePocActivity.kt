package com.tars.agent.mobile

import android.app.Activity
import android.os.Bundle
import android.widget.FrameLayout
import org.webrtc.SurfaceViewRenderer
import org.webrtc.RendererCommon

/** Debug-only, non-exported surface for isolated media feasibility tests. */
class MediaSurfacePocActivity : Activity() {
    lateinit var renderer: SurfaceViewRenderer
        private set
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        renderer = SurfaceViewRenderer(this).apply {
            setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FIT)
            setEnableHardwareScaler(true)
        }
        setContentView(FrameLayout(this).apply {
            setBackgroundColor(android.graphics.Color.BLACK)
            addView(renderer, FrameLayout.LayoutParams(-2,-2,android.view.Gravity.CENTER))
        })
    }
    override fun onDestroy() {
        renderer.release()
        super.onDestroy()
    }
}
