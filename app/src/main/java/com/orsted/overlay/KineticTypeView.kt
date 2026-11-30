package com.orsted.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.AttributeSet
import androidx.appcompat.widget.AppCompatTextView
import android.view.animation.PathInterpolator

/** Expressive line masks and outline-to-solid type, without splitting real text. */
class KineticTypeView @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : AppCompatTextView(context, attrs) {
    private val easing = PathInterpolator(.16f, 1f, .3f, 1f)
    var reveal: Float = 1f
        set(value) { field = value.coerceIn(0f, 1f); invalidate() }

    override fun onDraw(canvas: Canvas) {
        val textLayout = layout
        if (reveal >= 1f || textLayout == null || textLayout.lineCount == 0) {
            super.onDraw(canvas)
            return
        }
        val ink = paint
        val originalColor = ink.color
        val originalStyle = ink.style
        val originalStroke = ink.strokeWidth
        val originalAlpha = Color.alpha(currentTextColor)
        ink.color = currentTextColor
        canvas.save()
        canvas.translate((totalPaddingLeft - scrollX).toFloat(), (totalPaddingTop - scrollY).toFloat())
        try {
            for (line in 0 until textLayout.lineCount) {
                val delay = line.toFloat() / maxOf(textLayout.lineCount, 1) * .26f
                val local = ((reveal - delay) / .74f).coerceIn(0f, 1f)
                if (local == 0f) continue
                val progress = easing.getInterpolation(local)
                val top = textLayout.getLineTop(line).toFloat()
                val bottom = textLayout.getLineBottom(line).toFloat()
                canvas.save()
                canvas.clipRect(0f, top, textLayout.width.toFloat(), bottom)
                canvas.translate((1f - progress) * 24f, (bottom - top) * (1f - progress))
                canvas.skew(-.13f * (1f - progress), 0f)
                canvas.scale(1f + .12f * (1f - progress), 1f, 0f, bottom)
                // A displaced outline leads the fill, then disappears completely.
                ink.style = Paint.Style.STROKE
                ink.strokeWidth = resources.displayMetrics.density * .75f
                ink.alpha = (originalAlpha * (1f - progress) * .65f).toInt()
                canvas.save()
                canvas.translate(7f * (1f - progress), -3f * (1f - progress))
                textLayout.draw(canvas)
                canvas.restore()
                ink.style = Paint.Style.FILL
                ink.alpha = (originalAlpha * progress).toInt()
                textLayout.draw(canvas)
                canvas.restore()
            }
        } finally {
            ink.color = originalColor
            ink.style = originalStyle
            ink.strokeWidth = originalStroke
            ink.alpha = originalAlpha
            canvas.restore()
        }
    }
}
