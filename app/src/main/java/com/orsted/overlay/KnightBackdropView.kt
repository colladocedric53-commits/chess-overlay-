package com.orsted.overlay

import android.content.Context
import android.graphics.*
import android.view.View
import kotlin.math.sin

/** The original glow, projected board and orbit lines, underneath the transparent mesh. */
class KnightBackdropView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    var accent = Color.rgb(163,204,119)
    var ink = Color.WHITE
    var phase = 0f
        set(value) { field=value; invalidate() }
    private fun tint(color:Int, alpha:Int) = Color.argb(alpha,Color.red(color),Color.green(color),Color.blue(color))
    override fun onDraw(canvas:Canvas) {
        super.onDraw(canvas)
        canvas.save()
        canvas.translate(width/2f,height/2f)
        val scale=minOf(width/340f,height/290f)
        canvas.scale(scale,scale)
        paint.style=Paint.Style.FILL
        paint.shader=RadialGradient(0f,0f,150f,intArrayOf(tint(accent,45),tint(accent,0)),null,Shader.TileMode.CLAMP)
        canvas.drawCircle(0f,0f,150f,paint);paint.shader=null
        paint.style=Paint.Style.STROKE;paint.strokeWidth=.75f
        paint.color=tint(accent,40)
        for(i in -4..4) {
            canvas.drawLine(i*26f,65f,i*42f,130f,paint)
            canvas.drawLine(-155f,65f+(i+4)*8f,155f,65f+(i+4)*8f,paint)
        }
        paint.color=tint(accent,80);canvas.drawOval(-113f,-110f,113f,116f,paint)
        paint.color=tint(accent,35);canvas.drawOval(-126f,-123f,126f,129f,paint)
        paint.color=tint(accent,180);paint.strokeWidth=1.5f
        canvas.drawArc(-113f,-110f,113f,116f,-85f+phase*360f,34f,false,paint)
        paint.color=tint(ink,100);paint.style=Paint.Style.FILL;paint.textSize=7f;paint.typeface=Typeface.MONOSPACE
        canvas.drawText("N / KNIGHT",-154f,-114f,paint)
        canvas.drawText("SPATIAL STUDY / 01",40f,144f,paint)
        canvas.restore()
    }
}
