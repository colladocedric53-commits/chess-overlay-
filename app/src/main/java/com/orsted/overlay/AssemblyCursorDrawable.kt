package com.orsted.overlay

import android.graphics.*
import android.graphics.drawable.Drawable

/** Decorative only: a drawable in ViewOverlay has no touch or accessibility target. */
class AssemblyCursorDrawable(private val density: Float) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val arrow = Path().apply {
        moveTo(0f, 0f); lineTo(2f, 24f); lineTo(8f, 18f)
        lineTo(13f, 29f); lineTo(18f, 27f); lineTo(13f, 16f)
        lineTo(22f, 16f); close()
    }
    var x = 0f
    var y = 0f
    var visibility = 0f
    var pulse = 0f
    var angle = -8f

    override fun draw(canvas: Canvas) {
        if (visibility <= 0f) return
        canvas.save()
        canvas.translate(x, y)
        canvas.scale(density, density)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.5f
        paint.color = Color.argb((130 * visibility * (1f - pulse)).toInt(), 163, 204, 119)
        canvas.drawCircle(0f, 0f, 5f + pulse * 20f, paint)
        canvas.rotate(angle)
        canvas.save()
        canvas.translate(1.5f, 3f)
        paint.style = Paint.Style.FILL
        paint.color = Color.argb((80 * visibility).toInt(), 0, 0, 0)
        canvas.drawPath(arrow, paint)
        canvas.restore()
        paint.color = Color.argb((255 * visibility).toInt(), 249, 252, 245)
        canvas.drawPath(arrow, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.3f
        paint.color = Color.argb((255 * visibility).toInt(), 23, 35, 28)
        canvas.drawPath(arrow, paint)
        canvas.restore()
    }

    override fun setAlpha(alpha: Int) { visibility = alpha / 255f; invalidateSelf() }
    override fun setColorFilter(colorFilter: ColorFilter?) { }
    @Deprecated("Deprecated in Android")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
