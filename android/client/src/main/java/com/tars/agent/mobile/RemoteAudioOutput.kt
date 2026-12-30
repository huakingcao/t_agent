package com.tars.agent.mobile

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import org.webrtc.AudioTrack

/** Media playout only. Never takes microphone permission or changes call routing. */
internal class RemoteAudioOutput(context:Context,level:Float,enabled:Boolean):AutoCloseable {
    private val manager=context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var track:AudioTrack?=null
    private var closed=false
    private var focused=false
    private var muted=!enabled
    private var volume=level.coerceIn(0f,1f)
    private val request=AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
        .setOnAudioFocusChangeListener {change->synchronized(this){
            focused=change==AudioManager.AUDIOFOCUS_GAIN
            track?.setEnabled(!closed&&!muted&&focused)
        }}.build()
    @Synchronized fun attach(value:AudioTrack){
        if(closed){value.setEnabled(false);return}
        track?.setEnabled(false);track=value
        if(!muted)focused=manager.requestAudioFocus(request)==AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        value.setVolume(volume.toDouble());value.setEnabled(!muted&&focused)
    }
    @Synchronized fun volume(value:Float){volume=value.coerceIn(0f,1f);track?.setVolume(volume.toDouble())}
    @Synchronized fun enabled(value:Boolean){
        if(closed)return
        muted=!value
        if(value){focused=manager.requestAudioFocus(request)==AudioManager.AUDIOFOCUS_REQUEST_GRANTED}
        else {track?.setEnabled(false);focused=false;manager.abandonAudioFocusRequest(request)}
        track?.setEnabled(!muted&&focused)
    }
    @Synchronized fun silence(){enabled(false)}
    @Synchronized override fun close(){
        if(closed)return
        closed=true;track?.setEnabled(false);track=null
        manager.abandonAudioFocusRequest(request)
    }
}
