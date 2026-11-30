package com.orsted.overlay

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ObjectAnimator
import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.animation.PathInterpolator
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.OneShotPreDrawListener
import com.google.android.material.card.MaterialCardView

/** Spatial panels and expressive type. No scattered glyphs or fake pointer. */
class SpatialEntranceAnimator(private val root: ScrollView) {
    private val targets = mutableListOf<View>()
    private val pending = linkedSetOf<View>()
    private val typeAnimators = mutableSetOf<ObjectAnimator>()
    private val rect = Rect()
    private val easing = PathInterpolator(.16f, 1f, .3f, 1f)
    private var firstDraw: OneShotPreDrawListener? = null
    private var observing = false
    private val onScroll = ViewTreeObserver.OnScrollChangedListener {
        updateDepth()
        revealVisible()
    }

    fun prepare() {
        finish()
        targets.clear()
        fun collect(view: View) {
            if (view.visibility != View.VISIBLE) return
            if (view is MaterialCardView) { targets += view; return }
            if (view is TextView || view is ChessAtelierView) targets += view
            if (view is ViewGroup) for (i in 0 until view.childCount) collect(view.getChildAt(i))
        }
        collect(root)
        targets.forEach { view ->
            view.alpha = if (view is KineticTypeView) 1f else 0f
            view.translationY = 22f * root.resources.displayMetrics.density
            view.cameraDistance = 9000f * root.resources.displayMetrics.density
            view.rotationX = if (view is MaterialCardView) 9f else 0f
            view.rotationY = if (view is MaterialCardView) -4f else 0f
            view.scaleX = if (view is MaterialCardView) .96f else 1f
            view.scaleY = view.scaleX
            if (view is KineticTypeView) view.reveal = 0f
            pending += view
        }
        // Animate the section titles inside cards separately from the panel's depth.
        fun collectType(view: View) {
            if (view is KineticTypeView && view !in targets) {
                view.reveal = 0f
                targets += view
                pending += view
            }
            if (view is ViewGroup) for (i in 0 until view.childCount) collectType(view.getChildAt(i))
        }
        collectType(root)
        observing = true
        root.viewTreeObserver.addOnScrollChangedListener(onScroll)
        firstDraw = OneShotPreDrawListener.add(root) {
            firstDraw = null
            updateDepth()
            revealVisible()
        }
    }

    private fun updateDepth() {
        root.findViewById<ChessAtelierView>(R.id.heroPiece)?.sceneParallax =
            (root.scrollY.toFloat() / maxOf(root.height, 1)).coerceIn(0f, 1f)
    }

    private fun revealVisible() {
        if (!observing) return
        val visible = pending.filter { it.getGlobalVisibleRect(rect) }
        visible.forEachIndexed { index, view ->
            pending.remove(view)
            val delay = minOf(index * 35L, 210L)
            view.animate().alpha(1f).translationY(0f).rotationX(0f).rotationY(0f)
                .scaleX(1f).scaleY(1f).setStartDelay(delay).setDuration(550L)
                .setInterpolator(easing).start()
            if (view is KineticTypeView) {
                val type = ObjectAnimator.ofFloat(view, "reveal", 0f, 1f).apply {
                    duration = 760L
                    startDelay = delay
                    interpolator = android.view.animation.LinearInterpolator()
                }
                type.addListener(object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: Animator) { typeAnimators.remove(type) }
                })
                typeAnimators += type
                type.start()
            }
        }
    }

    fun finish() {
        firstDraw?.removeListener()
        firstDraw = null
        observing = false
        if (root.viewTreeObserver.isAlive) root.viewTreeObserver.removeOnScrollChangedListener(onScroll)
        typeAnimators.toList().forEach { it.cancel() }
        typeAnimators.clear()
        targets.forEach { view ->
            view.animate().cancel()
            view.alpha = 1f
            view.translationY = 0f
            view.scaleX = 1f; view.scaleY = 1f
            view.rotationX = 0f; view.rotationY = 0f
            if (view is KineticTypeView) view.reveal = 1f
        }
        pending.clear()
        root.findViewById<ChessAtelierView>(R.id.heroPiece)?.sceneParallax = 0f
    }
}
