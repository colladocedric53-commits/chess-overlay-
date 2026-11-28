package com.orsted.overlay

import android.content.Context
import android.graphics.*
import android.util.AttributeSet
import android.view.View
import kotlin.math.cos
import kotlin.math.sin

/** A resolution-independent chess sculpture, drawn locally without downloaded assets. */
class ChessAtelierView @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val knight = Path().apply {
        // Forward-pitched muzzle, blade-like mane and armored neck.
        moveTo(82f, 173f); lineTo(104f, 129f); lineTo(102f, 112f)
        lineTo(87f, 106f); lineTo(65f, 116f); lineTo(46f, 105f)
        lineTo(52f, 88f); lineTo(82f, 56f)
        lineTo(79f, 29f); lineTo(101f, 44f)
        lineTo(117f, 23f); lineTo(126f, 51f)
        lineTo(146f, 60f); lineTo(137f, 65f)
        lineTo(159f, 80f); lineTo(147f, 83f)
        lineTo(168f, 103f); lineTo(153f, 102f)
        lineTo(164f, 126f); lineTo(150f, 121f)
        lineTo(145f, 144f); lineTo(157f, 173f); close()

    }
    private var accent = Color.rgb(46, 204, 113)
    private var ink = Color.WHITE
    var phase: Float = 0f
        set(value) { field = value; invalidate() }

    fun setPalette(color: Int, text: Int) { accent = color; ink = text; invalidate() }
    private fun alpha(color: Int, value: Int) = Color.argb(value, Color.red(color), Color.green(color), Color.blue(color))

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val scale = minOf(width / 340f, height / 270f)
        canvas.save()
        canvas.translate(width / 2f, height / 2f)
        canvas.scale(scale, scale)
        paint.shader = RadialGradient(0f, 0f, 150f, intArrayOf(alpha(accent, 48), alpha(accent, 0)), null, Shader.TileMode.CLAMP)
        paint.style = Paint.Style.FILL
        canvas.drawCircle(0f, 0f, 150f, paint)
        paint.shader = null
        // Perspective board, etched into the pedestal rather than an opaque background.
        paint.strokeWidth = 0.7f
        paint.color = alpha(accent, 40)
        for (i in -4..4) {
            canvas.drawLine(i * 26f, 65f, i * 42f, 130f, paint)
            canvas.drawLine(-155f, 65f + (i + 4) * 8f, 155f, 65f + (i + 4) * 8f, paint)
        }
        paint.style = Paint.Style.STROKE
        paint.color = alpha(accent, 80)
        canvas.drawOval(-113f, -110f, 113f, 116f, paint)
        paint.color = alpha(accent, 35)
        canvas.drawOval(-126f, -123f, 126f, 129f, paint)
        canvas.save()
        canvas.rotate(phase * 360f)
        paint.strokeWidth = 2f
        paint.color = alpha(accent, 190)
        canvas.drawArc(-113f, -110f, 113f, 116f, -85f, 34f, false, paint)
        paint.style = Paint.Style.FILL
        canvas.drawCircle(0f, -110f, 3f, paint)
        canvas.restore()
        // Sparse orbiting points add depth without obscuring the sculpture.
        for (i in 0..8) {
            val angle = i * 2.4 + phase * 6.28
            paint.color = alpha(ink, 35 + (i % 3) * 25)
            canvas.drawCircle((cos(angle) * 143).toFloat(), (sin(angle) * 100).toFloat(), if (i % 3 == 0) 2f else 1f, paint)
        }
        canvas.save()
        canvas.translate(-108f, -113f + sin(phase * 6.28).toFloat() * 5f)
        canvas.rotate(sin(phase * 6.28).toFloat() * 3f, 108f, 115f)
        paint.shader = LinearGradient(62f, 40f, 167f, 185f,
            intArrayOf(ink, accent, alpha(accent, 170)), null, Shader.TileMode.CLAMP)
        paint.style = Paint.Style.FILL
        canvas.drawPath(knight, paint)
        canvas.drawRoundRect(79f, 174f, 165f, 184f, 4f, 4f, paint)
        canvas.drawRoundRect(69f, 190f, 174f, 204f, 5f, 5f, paint)
        paint.shader = null
        paint.color = alpha(ink, 130)
        paint.strokeWidth = 1.2f
        paint.style = Paint.Style.STROKE
        canvas.drawPath(knight, paint)
        paint.style = Paint.Style.FILL
        paint.color = Color.rgb(12, 30, 25)
        val eye = Path().apply {
            moveTo(80f, 74f); lineTo(98f, 78f); lineTo(84f, 83f); close()
        }
        canvas.drawPath(eye, paint)
        // Faceted armor seams across the neck.
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.6f
        paint.color = alpha(ink, 110)
        canvas.drawLine(119f, 63f, 139f, 100f, paint)
        canvas.drawLine(139f, 100f, 119f, 150f, paint)
        canvas.drawLine(119f, 150f, 145f, 164f, paint)
        paint.color = alpha(accent, 220)
        canvas.drawLine(67f, 98f, 87f, 94f, paint)
        paint.style = Paint.Style.FILL
        canvas.restore()
        canvas.restore()
    }
}
