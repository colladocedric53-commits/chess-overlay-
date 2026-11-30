package com.orsted.overlay

import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.animation.PathInterpolator
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.OneShotPreDrawListener
import com.google.android.material.card.MaterialCardView

/** One-shot, viewport-aware choreography. No layout animation or repeating timers. */
class HomeEntranceAnimator(private val root: ScrollView) {
    private val targets = mutableListOf<View>()
    private val pending = linkedSetOf<View>()
    private val visibleRect = Rect()
    private val easing = PathInterpolator(0.16f, 1f, 0.3f, 1f)
    private var firstDraw: OneShotPreDrawListener? = null
    private var observing = false
    private val onScroll = ViewTreeObserver.OnScrollChangedListener { revealVisible() }

    fun prepare() {
        finish()
        targets.clear()
        fun collect(view: View) {
            if (view.visibility != View.VISIBLE) return
            // Card shells arrive first, followed by their individual text and controls.
            if (view is TextView || view is MaterialCardView || view is ChessAtelierView) {
                targets += view
            }
            if (view is ViewGroup) {
                for (i in 0 until view.childCount) collect(view.getChildAt(i))
            }
        }
        collect(root)
        val density = root.resources.displayMetrics.density
        targets.forEachIndexed { index, view ->
            view.animate().cancel()
            view.alpha = 0f
            view.translationY = (if (view is ChessAtelierView) 30f else 18f) * density
            view.translationX = when {
                view is ChessAtelierView -> 0f
                view is MaterialCardView -> (if (index % 2 == 0) -16f else 16f) * density
                else -> (if (index % 2 == 0) 6f else -6f) * density
            }
            view.scaleX = if (view is ChessAtelierView) 0.88f else 0.975f
            view.scaleY = view.scaleX
            view.rotation = if (view is ChessAtelierView) -7f else 0f
            pending += view
        }
        observing = true
        root.viewTreeObserver.addOnScrollChangedListener(onScroll)
        // Prepare before the first rendered frame, so there is no visible-content flash.
        firstDraw = OneShotPreDrawListener.add(root) {
            firstDraw = null
            revealVisible()
        }
    }

    private fun revealVisible() {
        if (!observing) return
        val visible = pending.filter { it.getGlobalVisibleRect(visibleRect) }
        visible.forEachIndexed { index, view ->
            pending.remove(view)
            view.animate()
                .alpha(1f).translationX(0f).translationY(0f)
                .scaleX(1f).scaleY(1f).rotation(0f)
                .setStartDelay(minOf(index * 26L, 208L))
                .setDuration(360L)
                .setInterpolator(easing)
                .start()
        }
        if (pending.isEmpty()) stopObserving()
    }

    private fun stopObserving() {
        observing = false
        if (root.viewTreeObserver.isAlive) {
            root.viewTreeObserver.removeOnScrollChangedListener(onScroll)
        }
    }

    /** Never leave transparent controls or queued callbacks behind after navigation. */
    fun finish() {
        firstDraw?.removeListener()
        firstDraw = null
        stopObserving()
        targets.forEach { view ->
            view.animate().cancel()
            view.alpha = 1f
            view.translationX = 0f
            view.translationY = 0f
            view.scaleX = 1f
            view.scaleY = 1f
            view.rotation = 0f
        }
        pending.clear()
    }
}
