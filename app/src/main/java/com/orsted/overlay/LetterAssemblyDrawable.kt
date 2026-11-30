package com.orsted.overlay

import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.icu.text.BreakIterator
import android.text.TextPaint
import android.view.animation.PathInterpolator
import android.widget.TextView
import java.util.Locale

/** Temporary per-grapheme artwork over the real, unchanged TextView layout. */
class LetterAssemblyDrawable private constructor(private val view: TextView) : Drawable() {
    private data class Glyph(val start: Int, val end: Int, val x: Float, val baseline: Float,
                             val contextStart: Int, val contextEnd: Int, val rtl: Boolean)
    private val originalColors: ColorStateList = view.textColors
    private val paint = TextPaint(view.paint).apply { color = view.currentTextColor }
    private val originalAlpha = paint.alpha
    private val layout = view.layout
    private val text = layout.text
    private val glyphs = mutableListOf<Glyph>()
    private val easing = PathInterpolator(0.16f, 1f, 0.3f, 1f)
    private val density = view.resources.displayMetrics.density
    private var elapsed = 0f
    private var released = false

    init {
        val breaks = BreakIterator.getCharacterInstance(Locale.getDefault())
        breaks.setText(text.toString())
        var start = breaks.first()
        var end = breaks.next()
        while (end != BreakIterator.DONE) {
            val segment = text.subSequence(start, end).toString()
            if (segment.any { !it.isWhitespace() }) {
                val line = layout.getLineForOffset(start)
                val rtl = layout.isRtlCharAt(start)
                val left = layout.getPrimaryHorizontal(start)
                glyphs += Glyph(start, end,
                    left,
                    layout.getLineBaseline(line).toFloat(),
                    layout.getLineStart(line), layout.getLineEnd(line), rtl)
            }
            start = end
            end = breaks.next()
        }
        setBounds(0, 0, view.width, view.height)
        view.setTextColor(Color.TRANSPARENT)
        view.overlay.add(this)
    }

    fun seek(milliseconds: Float) {
        elapsed = milliseconds
        invalidateSelf()
    }

    override fun draw(canvas: Canvas) {
        if (released) return
        canvas.save()
        canvas.translate((view.totalPaddingLeft - view.scrollX).toFloat(),
            (view.totalPaddingTop - view.scrollY).toFloat())
        glyphs.forEachIndexed { index, glyph ->
            // Long descriptions still finish quickly; no per-letter Animator objects.
            val delay = minOf(index * 9f, 180f)
            val raw = ((elapsed - delay) / 420f).coerceIn(0f, 1f)
            if (raw <= 0f) return@forEachIndexed
            val progress = easing.getInterpolation(raw)
            val remaining = 1f - progress
            val direction = if (index % 2 == 0) -1f else 1f
            val scatterX = direction * (12f + index % 5 * 4f) * density
            val scatterY = (if (index % 3 == 0) -26f else 30f) * density
            paint.alpha = (originalAlpha * progress).toInt()
            canvas.save()
            canvas.translate(scatterX * remaining, scatterY * remaining)
            canvas.rotate(direction * (12f + index % 4 * 4f) * remaining, glyph.x, glyph.baseline)
            val scale = 1f - .18f * remaining
            canvas.scale(scale, scale, glyph.x, glyph.baseline)
            canvas.drawTextRun(text, glyph.start, glyph.end, glyph.contextStart,
                glyph.contextEnd, glyph.x, glyph.baseline, glyph.rtl, paint)
            canvas.restore()
        }
        canvas.restore()
    }

    fun release() {
        if (released) return
        released = true
        view.overlay.remove(this)
        // Restore the original stateful colors, not just one resolved text color.
        view.setTextColor(originalColors)
    }

    override fun setAlpha(alpha: Int) { }
    override fun setColorFilter(colorFilter: ColorFilter?) { }
    @Deprecated("Deprecated in Android")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

    companion object {
        fun attach(view: TextView): LetterAssemblyDrawable? {
            val layout = view.layout ?: return null
            if (layout.text.isEmpty() || view.width == 0) return null
            // Keep native shaping intact for bidirectional/ellipsized text.
            // These labels still receive the regular element entrance.
            for (line in 0 until layout.lineCount) {
                if (layout.getEllipsisCount(line) > 0 || layout.getParagraphDirection(line) < 0) return null
            }
            for (i in 0 until layout.text.length) if (layout.isRtlCharAt(i)) return null
            return LetterAssemblyDrawable(view)
        }
    }
}
