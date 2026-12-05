package com.orsted.overlay

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.graphics.Rect
import android.text.StaticLayout
import android.text.Layout
import android.view.accessibility.AccessibilityManager
import android.content.Context
import android.view.animation.PathInterpolator

/** Seven-second cadence, real accessible text, no glyph scrambling or announcements. */
internal class HeadlineRotator(private val view: KineticTypeView, private val motionAllowed: () -> Boolean) {
    private val lines = view.resources.getStringArray(R.array.command_headlines)
    private var index = 0
    private var active = false
    private var reveal: ValueAnimator? = null
    private val bounds = Rect()
    private val tick = object : Runnable {
        override fun run() {
            if (!active) return
            val exploring = (view.context.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager)
                .isTouchExplorationEnabled
            if (view.getLocalVisibleRect(bounds) && !exploring) change()
            view.postDelayed(this, 7000L)
        }
    }
    private val resize = android.view.View.OnLayoutChangeListener { _, left, _, right, _, oldLeft, _, oldRight, _ ->
        if (right-left != oldRight-oldLeft) reserveHeight()
    }
    init { view.addOnLayoutChangeListener(resize) }
    @Suppress("DEPRECATION")
    private fun reserveHeight() {
        val width = view.width-view.compoundPaddingLeft-view.compoundPaddingRight
        if (width <= 0) return
        // Reserve the tallest complete phrase at the actual width/font scale: no scroll jumps.
        val height = lines.maxOf { text ->
            StaticLayout(text,view.paint,width,Layout.Alignment.ALIGN_NORMAL,
                view.lineSpacingMultiplier,view.lineSpacingExtra,view.includeFontPadding).height
        }
        view.minHeight = height+view.compoundPaddingTop+view.compoundPaddingBottom
    }
    fun start() {
        if (active) return
        active = true
        reserveHeight()
        view.postDelayed(tick,7000L)
    }
    private fun change() {
        reveal?.end()
        view.animate().cancel()
        index = (index+1)%lines.size
        if (!motionAllowed()) { view.text=lines[index];view.reveal=1f;return }
        view.animate().alpha(0f).translationY(-8f*view.resources.displayMetrics.density)
            .setDuration(320L).setInterpolator(PathInterpolator(.4f,0f,.2f,1f))
            .setListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    view.animate().setListener(null)
                    if (!active) return
                    view.text=lines[index];view.translationY=0f;view.alpha=1f;view.reveal=0f
                    reveal=ValueAnimator.ofFloat(0f,1f).apply {
                        duration=1700L
                        addUpdateListener { view.reveal=it.animatedValue as Float }
                        start()
                    }
                }
            }).start()
    }
    fun stop() {
        active=false
        view.removeCallbacks(tick)
        view.animate().setListener(null).cancel()
        reveal?.cancel();reveal=null
        view.text=lines[index];view.alpha=1f;view.translationY=0f;view.reveal=1f
    }
    fun destroy() { stop();view.removeOnLayoutChangeListener(resize) }
}
