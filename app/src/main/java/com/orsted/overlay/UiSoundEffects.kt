package com.orsted.overlay

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.SoundPool
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import java.util.concurrent.ConcurrentHashMap

/** Quiet, preloaded interaction sounds. Respect system sound-effects and ringer settings. */
class UiSoundEffects(private val context:Context) {
    enum class Cue { TAP, SELECT, THEME }
    private val loaded=ConcurrentHashMap.newKeySet<Int>()
    private val pool=SoundPool.Builder().setMaxStreams(3).setAudioAttributes(
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).build()
    private val ids=mutableMapOf<Cue,Int>()
    private var released=false
    init {
        pool.setOnLoadCompleteListener { _,id,status -> if(status==0) loaded.add(id) }
        ids[Cue.TAP]=pool.load(context,R.raw.ui_tap,1)
        ids[Cue.SELECT]=pool.load(context,R.raw.ui_select,1)
        ids[Cue.THEME]=pool.load(context,R.raw.ui_theme,1)
    }
    fun play(cue:Cue) {
        if(released) return
        val audio=context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if(audio.ringerMode!=AudioManager.RINGER_MODE_NORMAL || audio.getStreamVolume(AudioManager.STREAM_SYSTEM)==0) return
        if(Settings.System.getInt(context.contentResolver,Settings.System.SOUND_EFFECTS_ENABLED,1)==0) return
        val id=ids[cue]?:return
        if(id in loaded) pool.play(id,.45f,.45f,1,0,1f)
    }
    fun release() {
        if(released) return
        released=true
        // Allow a platform-selection cue to finish while the activity navigates away.
        Handler(Looper.getMainLooper()).postDelayed({ pool.release() },200L)
    }
}
