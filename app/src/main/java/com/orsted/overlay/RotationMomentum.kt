package com.orsted.overlay

import kotlin.math.exp
import kotlin.math.hypot

/** Velocity in density-independent touch units per second; exact exponential drag. */
internal class RotationMomentum {
    var x = 0f; private set
    var y = 0f; private set
    val running: Boolean get() = hypot(x, y) > 1f
    fun stop() { x = 0f; y = 0f }
    fun release(vx: Float, vy: Float) {
        if (!vx.isFinite() || !vy.isFinite()) { stop(); return }
        x = vx; y = vy
        if (!running) stop()
    }
    fun step(seconds: Float): Pair<Float, Float> {
        if (!running || seconds <= 0f || !seconds.isFinite()) return 0f to 0f
        // Half-life ~0.46 seconds; independent of display refresh rate.
        val decay = exp(-1.5f * seconds)
        val distance = (1f - decay) / 1.5f
        val delta = x * distance to y * distance
        x *= decay; y *= decay
        if (!running) stop()
        return delta
    }
}
