package com.orsted.overlay

import android.graphics.*
import android.graphics.drawable.Drawable

/** Etched tactical grid and corner inlays, clipped by the parent Material card. */
class CommandPanelDrawable(private val surface: Int, private val accent: Int) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private fun tint(a: Int) = Color.argb(a, Color.red(accent), Color.green(accent), Color.blue(accent))
    override fun draw(canvas: Canvas) {
        val b = bounds
        val w = b.width().toFloat()
        val h = b.height().toFloat()
        val unit = minOf(w, h) / 5f
        canvas.save()
        canvas.translate(b.left.toFloat(), b.top.toFloat())
        paint.style = Paint.Style.FILL
        paint.shader = LinearGradient(0f, 0f, w, h, intArrayOf(surface, surface, tint(65)), null, Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null
        paint.strokeWidth = 1f
        paint.color = tint(20)
        var x = w * 0.55f
        while (x < w + h) {
            canvas.drawLine(x, 0f, x - h, h, paint)
            x += maxOf(18f, unit)
        }
        paint.color = tint(75)
        paint.strokeWidth = 2f
        val inset = 14f
        val length = 18f
        canvas.drawLine(inset, inset, inset + length, inset, paint)
        canvas.drawLine(inset, inset, inset, inset + length, paint)
        canvas.drawLine(w - inset, h - inset, w - inset - length, h - inset, paint)
        canvas.drawLine(w - inset, h - inset, w - inset, h - inset - length, paint)
        paint.color = tint(110)
        canvas.drawRect(0f, h * .25f, 3f, h * .75f, paint)
        canvas.restore()
    }
    override fun setAlpha(alpha: Int) { }
    override fun setColorFilter(colorFilter: ColorFilter?) { }
    @Deprecated("Deprecated in Android")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
