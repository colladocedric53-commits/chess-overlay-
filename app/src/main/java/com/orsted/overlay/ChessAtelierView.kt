package com.orsted.overlay

import android.app.ActivityManager
import android.content.Context
import android.graphics.Color
import android.opengl.GLSurfaceView
import android.util.AttributeSet
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.FrameLayout
import android.widget.TextView

/** Fixed-size real-time 3D viewport. Touch changes orientation only, never position. */
class ChessAtelierView @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : FrameLayout(context, attrs) {
    private val renderer = KnightRenderer { post { showFallback() } }
    private var surface: GLSurfaceView? = null
    private var lastX = 0f
    private var lastY = 0f
    private var pointer = MotionEvent.INVALID_POINTER_ID
    private var moved = false
    private var active = false
    private val hint = TextView(context).apply {
        setText(R.string.knight_rotate_hint)
        textSize = 10f
        gravity = Gravity.CENTER
        setTextColor(Color.LTGRAY)
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    init {
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
        isFocusable = true
        isClickable = true
        contentDescription = context.getString(R.string.knight_accessibility)
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        if (manager.deviceConfigurationInfo.reqGlEsVersion >= 0x20000) {
            surface = GLSurfaceView(context).apply {
                setEGLContextClientVersion(2)
                setEGLConfigChooser(8, 8, 8, 8, 16, 0)
                preserveEGLContextOnPause = true
                setRenderer(renderer)
                // Real 3D, but render only after rotation, resize or palette updates.
                renderMode = GLSurfaceView.RENDERMODE_WHEN_DIRTY
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }
            addView(surface, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        } else {
            addView(TextView(context).apply {
                setText(R.string.knight_unavailable); gravity = Gravity.CENTER
            }, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        }
        addView(hint, LayoutParams(LayoutParams.MATCH_PARENT, (28 * resources.displayMetrics.density).toInt(), Gravity.BOTTOM))
    }

    private fun showFallback() {
        surface?.let { removeView(it) }
        surface = null
        addView(TextView(context).apply {
            setText(R.string.knight_unavailable); gravity = Gravity.CENTER
            setTextColor(this@ChessAtelierView.hint.currentTextColor)
        }, 0, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        hint.visibility = View.GONE
        contentDescription = context.getString(R.string.knight_unavailable)
    }

    fun setScenePalette(color: Int, text: Int, background: Int) {
        renderer.palette(color, background)
        setBackgroundColor(background)
        hint.setTextColor(text)
        surface?.requestRender()
    }
    fun resumeRenderer() {
        if (active) return
        active = true
        surface?.onResume()
        surface?.requestRender()
    }
    fun pauseRenderer() {
        if (!active) return
        active = false
        pointer = MotionEvent.INVALID_POINTER_ID
        parent?.requestDisallowInterceptTouchEvent(false)
        surface?.onPause()
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean = surface != null

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (surface == null) return super.onTouchEvent(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                pointer = event.getPointerId(0)
                lastX = event.x; lastY = event.y; moved = false
                parent?.requestDisallowInterceptTouchEvent(true)
            }
            MotionEvent.ACTION_MOVE -> {
                val index = event.findPointerIndex(pointer)
                if (index >= 0) {
                    val x = event.getX(index); val y = event.getY(index)
                    val dx = x-lastX; val dy = y-lastY
                    if (dx*dx+dy*dy > 1f) moved = true
                    renderer.rotate(dx/resources.displayMetrics.density, dy/resources.displayMetrics.density)
                    surface?.requestRender()
                    lastX=x; lastY=y
                }
            }
            MotionEvent.ACTION_POINTER_UP -> {
                if (event.getPointerId(event.actionIndex) == pointer) {
                    val index = if (event.actionIndex == 0) 1 else 0
                    pointer = event.getPointerId(index)
                    lastX=event.getX(index); lastY=event.getY(index)
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (event.actionMasked == MotionEvent.ACTION_UP && !moved) performClick()
                pointer = MotionEvent.INVALID_POINTER_ID
                parent?.requestDisallowInterceptTouchEvent(false)
            }
        }
        return true
    }
    override fun performClick(): Boolean { super.performClick(); return true }
    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD)
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)
    }
    override fun performAccessibilityAction(action: Int, arguments: android.os.Bundle?): Boolean {
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD || action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) {
            renderer.rotate(if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) 45f else -45f, 0f)
            surface?.requestRender()
            return true
        }
        return super.performAccessibilityAction(action, arguments)
    }
}
