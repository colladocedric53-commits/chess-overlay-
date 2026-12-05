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
        // Glass-like light catches and a wireframe volume on the far edge.
        paint.style = Paint.Style.FILL
        paint.shader = RadialGradient(w * .95f, h * .15f, maxOf(w * .55f, 1f),
            intArrayOf(tint(45), tint(0)), null, Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null
        paint.strokeWidth = 1f
        paint.color = tint(80)
        canvas.drawLine(24f, 1f, w - 24f, 1f, paint)
        paint.color = tint(35)
        val cx = w - 58f
        val cy = h * .5f
        val cube = Path().apply {
            moveTo(cx, cy - 28f); lineTo(cx + 25f, cy - 14f)
            lineTo(cx + 25f, cy + 14f); lineTo(cx, cy + 28f)
            lineTo(cx - 25f, cy + 14f); lineTo(cx - 25f, cy - 14f); close()
            moveTo(cx - 25f, cy - 14f); lineTo(cx, cy)
            lineTo(cx + 25f, cy - 14f); moveTo(cx, cy); lineTo(cx, cy + 28f)
        }
        paint.style = Paint.Style.STROKE
        canvas.drawPath(cube, paint)
        paint.style = Paint.Style.FILL
        paint.color = tint(140)
        canvas.drawRect(0f, h * .25f, 3f, h * .75f, paint)
        canvas.restore()
    }
    override fun setAlpha(alpha: Int) { }
    override fun setColorFilter(colorFilter: ColorFilter?) { }
    @Deprecated("Deprecated in Android")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
