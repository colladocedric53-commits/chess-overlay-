package com.orsted.overlay

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.graphics.Rect
import android.graphics.PointF
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.animation.PathInterpolator
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.OneShotPreDrawListener
import com.google.android.material.card.MaterialCardView

/** One-shot assembly: native surfaces, individual graphemes and a decorative guide cursor. */
class HomeEntranceAnimator(private val root: ScrollView) {
    private val targets = mutableListOf<View>()
    private val pending = linkedSetOf<View>()
    private val visibleRect = Rect()
    private val easing = PathInterpolator(0.16f, 1f, 0.3f, 1f)
    private var firstDraw: OneShotPreDrawListener? = null
    private var observing = false
    private val batches = mutableSetOf<ValueAnimator>()
    private val letterLayers = mutableSetOf<LetterAssemblyDrawable>()
    private var cursor: AssemblyCursorDrawable? = null
    private var cursorHost: ViewGroup? = null
    private var cursorGeneration = 0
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
        cursorHost = root.rootView as? ViewGroup
        cursor = AssemblyCursorDrawable(root.resources.displayMetrics.density).also {
            cursorHost?.overlay?.add(it)
        }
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
        val layers = mutableListOf<Pair<LetterAssemblyDrawable, Long>>()
        visible.forEachIndexed { index, view ->
            pending.remove(view)
            val delay = minOf(index * 26L, 208L)
            if (view is TextView) {
                LetterAssemblyDrawable.attach(view)?.let {
                    letterLayers += it
                    layers += it to delay
                }
            }
            view.animate()
                .alpha(1f).translationX(0f).translationY(0f)
                .scaleX(1f).scaleY(1f).rotation(0f)
                .setStartDelay(delay)
                .setDuration(360L)
                .setInterpolator(easing)
                .start()
        }
        if (visible.isNotEmpty()) animateLettersAndCursor(visible, layers)
        if (pending.isEmpty()) stopObserving()
    }

    private fun animateLettersAndCursor(
        views: List<View>, layers: List<Pair<LetterAssemblyDrawable, Long>>
    ) {
        val owner = ++cursorGeneration
        val host = cursorHost
        val guide = cursor
        val location = IntArray(2)
        val targetLocation = IntArray(2)
        val rect = Rect()
        val route = views.filter { it is TextView || it is ChessAtelierView }
        val duration = minOf((views.size - 1) * 26L, 208L) + 720L
        val timeline = ValueAnimator.ofFloat(0f, duration.toFloat()).apply {
            this.duration = duration
            interpolator = android.view.animation.LinearInterpolator()
        }
        timeline.addUpdateListener { animation ->
            val elapsed = animation.animatedValue as Float
            layers.forEach { (layer, delay) -> layer.seek(elapsed - delay) }
            if (owner == cursorGeneration && guide != null && host != null && route.isNotEmpty()) {
                host.getLocationOnScreen(location)
                guide.setBounds(0, 0, host.width, host.height)
                // Follow the assembly's reading order, with a curved glide between anchors.
                val travel = ((elapsed - 25f) / (duration - 200f)).coerceIn(0f, 1f)
                val segment = travel * (route.size - 1)
                val index = segment.toInt().coerceIn(0, route.lastIndex)
                fun anchor(view: View): PointF? {
                    if (!view.getGlobalVisibleRect(rect)) return null
                    view.getLocationOnScreen(targetLocation)
                    return PointF(targetLocation[0] - location[0] + minOf(rect.width() * .7f, 160f),
                        targetLocation[1] - location[1] + rect.height() * .65f)
                }
                val from = anchor(route[index])
                val to = anchor(route[minOf(index + 1, route.lastIndex)]) ?: from
                if (from != null && to != null) {
                    val local = easing.getInterpolation((segment - index).coerceIn(0f, 1f))
                    guide.x = from.x + (to.x - from.x) * local +
                        kotlin.math.sin(local * Math.PI).toFloat() * 12f
                    guide.y = from.y + (to.y - from.y) * local
                    guide.angle = -8f + 12f * kotlin.math.sin(local * Math.PI).toFloat()
                    guide.pulse = (segment - index).coerceIn(0f, 1f)
                    guide.visibility = minOf((elapsed / 70f).coerceIn(0f, 1f),
                        ((duration - elapsed) / 110f).coerceIn(0f, 1f))
                } else guide.visibility = 0f
                guide.invalidateSelf()
            }
        }
        timeline.addListener(object : AnimatorListenerAdapter() {
            override fun onAnimationEnd(animation: Animator) {
                layers.forEach { (layer, _) -> layer.release(); letterLayers.remove(layer) }
                batches.remove(timeline)
                if (owner == cursorGeneration) {
                    guide?.visibility = 0f
                    guide?.invalidateSelf()
                }
                if (batches.isEmpty() && pending.isEmpty()) {
                    cursor?.let { cursorHost?.overlay?.remove(it) }
                    cursor = null
                    cursorHost = null
                }
            }
        })
        batches += timeline
        timeline.start()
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
        cursorGeneration++
        batches.toList().forEach { it.cancel() }
        batches.clear()
        letterLayers.toList().forEach { it.release() }
        letterLayers.clear()
        cursor?.let { cursorHost?.overlay?.remove(it) }
        cursor = null
        cursorHost = null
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
