package com.orsted.overlay

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.SoundPool
import android.provider.Settings
import kotlin.math.exp
import kotlin.math.sqrt

/** Original seamless hammer-whirl Foley. Speed controls gain, never rotation physics. */
internal class KnightSpinSound(private val context: Context) {
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val pool = SoundPool.Builder().setMaxStreams(1).setAudioAttributes(
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).build()
    @Volatile private var ready = false
    private val sample: Int
    private var stream = 0
    private var gain = 0f
    init {
        pool.setOnLoadCompleteListener { _, _, status -> ready = status == 0 }
        sample = pool.load(context, R.raw.knight_whirl, 1)
    }
    fun update(speed: Float, seconds: Float) {
        val allowed = audio.ringerMode == AudioManager.RINGER_MODE_NORMAL &&
            audio.getStreamVolume(AudioManager.STREAM_SYSTEM) > 0 &&
            Settings.System.getInt(context.contentResolver, Settings.System.SOUND_EFFECTS_ENABLED, 1) != 0
        if (!allowed) { stop(); return }
        // Quiet idle; continuously increasing gain, softly bounded for very hard flicks.
        val target = if (speed > 12f) (.55f * (1f-exp(-(speed-12f)/950f))) else 0f
        val blend = 1f-exp(-seconds.coerceAtLeast(0f)*12f)
        gain += (target-gain)*blend
        if (gain < .002f && target == 0f) { stop(); return }
        if (stream == 0 && ready && gain >= .002f) stream = pool.play(sample,gain,gain,1,-1,1f)
        if (stream != 0) {
            pool.setVolume(stream,gain,gain)
            pool.setRate(stream,(.65f+sqrt(speed.coerceAtLeast(0f)/1200f)*.65f).coerceIn(.5f,2f))
        }
    }
    fun stop() {
        if (stream != 0) pool.stop(stream)
        stream = 0; gain = 0f
    }
    fun release() { stop(); pool.release() }
}
