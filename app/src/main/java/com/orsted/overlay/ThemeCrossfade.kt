package com.orsted.overlay

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.TransitionDrawable
import android.view.ViewGroup
import kotlin.math.min
import kotlin.math.sqrt

/** One bounded, non-interactive viewport snapshot; original controls stay live beneath it. */
class ThemeCrossfade(private val root:ViewGroup) {
    private var animator:ValueAnimator?=null
    fun finish() { animator?.end();animator=null }
    fun change(update:()->Unit) {
        finish()
        if(root.width==0 || root.height==0) { update();return }
        val oldBackground=root.background
        val snapshot=try {
            val scale=min(1.0,sqrt(1000000.0/(root.width.toDouble()*root.height)))
            Bitmap.createBitmap(maxOf(1,(root.width*scale).toInt()),maxOf(1,(root.height*scale).toInt()),Bitmap.Config.ARGB_8888).also {
                val canvas=Canvas(it);canvas.scale(scale.toFloat(),scale.toFloat());root.draw(canvas)
            }
        } catch (_:OutOfMemoryError) { null }
        update()
        val targetBackground=root.background
        val transition=if(oldBackground!=null && targetBackground!=null) TransitionDrawable(arrayOf(oldBackground,targetBackground)).apply {
            isCrossFadeEnabled=true;root.background=this;startTransition(520)
        } else null
        val layer=snapshot?.let { BitmapDrawable(root.resources,it).apply { setBounds(0,0,root.width,root.height);root.overlay.add(this) } }
        val animation=ValueAnimator.ofInt(255,0).apply { duration=520L }
        animator=animation
        animation.addUpdateListener { layer?.alpha=it.animatedValue as Int }
        animation.addListener(object:AnimatorListenerAdapter() {
            override fun onAnimationEnd(animation:Animator) {
                layer?.let { root.overlay.remove(it) }
                if(root.background===transition) root.background=targetBackground
                if(animator===animation) animator=null
                // Let the bitmap be collected after the render thread releases it.
            }
        })
        animation.start()
    }
}
