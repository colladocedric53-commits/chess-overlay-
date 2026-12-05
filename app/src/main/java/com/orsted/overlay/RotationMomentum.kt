package com.orsted.overlay

import kotlin.math.exp
import kotlin.math.hypot

/** Velocity in density-independent touch units per second; exact exponential drag. */
internal class RotationMomentum {
    var x = 0f; private set
    var y = 0f; private set
    val running: Boolean get() = hypot(x, y) > 1f
    private var braking = false
    val speed: Float get() = hypot(x,y)
    fun brake() { braking = true }
    fun stop() { x = 0f; y = 0f; braking = false }
    fun release(vx: Float, vy: Float) {
        if (!vx.isFinite() || !vy.isFinite()) { stop(); return }
        braking = false
        x = vx; y = vy
        if (!running) stop()
    }
    fun step(seconds: Float): Pair<Float, Float> {
        if (!running || seconds <= 0f || !seconds.isFinite()) return 0f to 0f
        // Half-life ~0.46 seconds; independent of display refresh rate.
        val friction = if (braking) 6f else 1.5f
        val decay = exp(-friction * seconds)
        val distance = (1f - decay) / friction
        val delta = x * distance to y * distance
        x *= decay; y *= decay
        if (!running) stop()
        return delta
    }
}
