package com.orsted.overlay

import android.app.ActivityManager
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.animation.ValueAnimator
import android.animation.ArgbEvaluator
import android.os.SystemClock
import android.provider.Settings
import android.opengl.GLSurfaceView
import android.util.AttributeSet
import android.view.Gravity
import android.view.VelocityTracker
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
    private val momentum = RotationMomentum()
    private var velocityTracker: VelocityTracker? = null
    private var spinSound: KnightSpinSound? = null
    private var dragSpeed = 0f
    private var lastDragTime = 0L
    private var idleSpinning = false
    private var moved = false
    private var active = false
    private val backdrop = KnightBackdropView(context)
    private var lastInteraction = 0L
    private var lastFrame = 0L
    private var accentColor = Color.rgb(163,204,119)
    private var textColor = Color.WHITE
    private var paletteAnimator: ValueAnimator? = null
    private val visibleBounds = Rect()
    private val idleFrame = object : Runnable {
        override fun run() {
            if (!active || surface == null) return
            val time=SystemClock.uptimeMillis()
            val dt=if(lastFrame==0L) 0L else (time-lastFrame).coerceAtMost(100L)
            lastFrame=time
            val visible = getLocalVisibleRect(visibleBounds)
            val motionAllowed = Settings.Global.getFloat(context.contentResolver,
                Settings.Global.ANIMATOR_DURATION_SCALE,1f)>0f
            if (!visible || !motionAllowed) momentum.stop()
            var audibleSpeed = 0f
            idleSpinning = false
            if (visible && motionAllowed) {
                if (momentum.running) {
                    val (dx,dy)=momentum.step(dt/1000f)
                    renderer.rotate(dx,dy)
                    audibleSpeed = momentum.speed
                    lastInteraction=time
                    surface?.requestRender()
                } else if (pointer == MotionEvent.INVALID_POINTER_ID && time-lastInteraction>2500L) {
                    idleSpinning = true
                    renderer.rotate(dt/1000f*4f/.55f,0f)
                    backdrop.phase=(backdrop.phase+dt/90000f)%1f
                    surface?.requestRender()
                }
            }
            if (visible && pointer != MotionEvent.INVALID_POINTER_ID && time-lastDragTime<80L) {
                audibleSpeed = maxOf(audibleSpeed,dragSpeed)
            }
            if (visible && motionAllowed) spinSound?.update(audibleSpeed,dt/1000f)
            else spinSound?.stop()
            postOnAnimation(this)
        }
    }

    init {
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
        isFocusable = true
        isClickable = true
        contentDescription = context.getString(R.string.knight_accessibility)
        addView(backdrop, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        if (manager.deviceConfigurationInfo.reqGlEsVersion >= 0x20000) {
            surface = GLSurfaceView(context).apply {
                setZOrderOnTop(true)
                holder.setFormat(PixelFormat.TRANSLUCENT)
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
    }

    private fun showFallback() {
        spinSound?.stop()
        surface?.let { removeView(it) }
        surface = null
        addView(TextView(context).apply {
            setText(R.string.knight_unavailable); gravity = Gravity.CENTER
            setTextColor(textColor)
        }, 0, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        contentDescription = context.getString(R.string.knight_unavailable)
    }

    fun setScenePalette(color: Int, text: Int) {
        paletteAnimator?.cancel()
        val fromAccent=accentColor;val fromText=textColor
        fun apply(fraction:Float) {
            val evaluator=ArgbEvaluator()
            accentColor=evaluator.evaluate(fraction,fromAccent,color) as Int
            textColor=evaluator.evaluate(fraction,fromText,text) as Int
            renderer.palette(accentColor,textColor)
            backdrop.accent=accentColor;backdrop.ink=textColor;backdrop.invalidate()
            surface?.requestRender()
        }
        if (active && Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE,1f)>0f) {
            paletteAnimator=ValueAnimator.ofFloat(0f,1f).apply {
                duration=520L;addUpdateListener { apply(it.animatedValue as Float) };start()
            }
        } else apply(1f)
    }
    fun resumeRenderer() {
        if (active) return
        active = true
        if (spinSound == null && surface != null) spinSound = KnightSpinSound(context)
        surface?.onResume()
        surface?.requestRender()
        lastFrame=0L
        removeCallbacks(idleFrame);post(idleFrame)
    }
    fun pauseRenderer() {
        spinSound?.stop()
        dragSpeed=0f; idleSpinning=false
        momentum.stop()
        velocityTracker?.recycle(); velocityTracker=null
        if (!active) return
        active = false
        removeCallbacks(idleFrame)
        paletteAnimator?.end()
        pointer = MotionEvent.INVALID_POINTER_ID
        parent?.requestDisallowInterceptTouchEvent(false)
        surface?.onPause()
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean = surface != null

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (surface == null) return super.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            if (idleSpinning && !momentum.running) momentum.release(4f/.55f,0f)
            momentum.brake()
            dragSpeed=0f
            lastDragTime=SystemClock.uptimeMillis()
            velocityTracker?.recycle()
            velocityTracker=VelocityTracker.obtain()
        }
        velocityTracker?.addMovement(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                lastInteraction=SystemClock.uptimeMillis()
                pointer = event.getPointerId(0)
                lastX = event.x; lastY = event.y; moved = false
                parent?.requestDisallowInterceptTouchEvent(true)
            }
            MotionEvent.ACTION_MOVE -> {
                val index = event.findPointerIndex(pointer)
                if (index >= 0) {
                    val x = event.getX(index); val y = event.getY(index)
                    val dx = x-lastX; val dy = y-lastY
                    if (dx*dx+dy*dy > 1f) {
                        moved = true
                        // A deliberate drag takes control; stationary contact only brakes.
                        momentum.stop()
                    }
                    val now=SystemClock.uptimeMillis()
                    velocityTracker?.computeCurrentVelocity(1000)
                    dragSpeed=kotlin.math.hypot(velocityTracker?.getXVelocity(pointer) ?: 0f,
                        velocityTracker?.getYVelocity(pointer) ?: 0f)/resources.displayMetrics.density
                    lastDragTime=now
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
                    velocityTracker?.clear()
                    velocityTracker?.addMovement(event)
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                lastInteraction=SystemClock.uptimeMillis()
                if (event.actionMasked == MotionEvent.ACTION_UP && moved &&
                    Settings.Global.getFloat(context.contentResolver,Settings.Global.ANIMATOR_DURATION_SCALE,1f)>0f) {
                    velocityTracker?.let { tracker ->
                        tracker.computeCurrentVelocity(1000)
                        val density=resources.displayMetrics.density
                        momentum.release(tracker.getXVelocity(pointer)/density,tracker.getYVelocity(pointer)/density)
                    }
                } else if (event.actionMasked == MotionEvent.ACTION_CANCEL) momentum.stop()
                else momentum.brake()
                velocityTracker?.recycle();velocityTracker=null
                if (event.actionMasked == MotionEvent.ACTION_UP && !moved) performClick()
                pointer = MotionEvent.INVALID_POINTER_ID
                parent?.requestDisallowInterceptTouchEvent(false)
            }
        }
        return true
    }
    override fun onDetachedFromWindow() {
        removeCallbacks(idleFrame)
        spinSound?.release();spinSound=null
        momentum.stop()
        velocityTracker?.recycle();velocityTracker=null
        paletteAnimator?.cancel()
        super.onDetachedFromWindow()
    }
    override fun performClick(): Boolean { super.performClick(); return true }
    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD)
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)
    }
    override fun performAccessibilityAction(action: Int, arguments: android.os.Bundle?): Boolean {
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD || action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) {
            momentum.stop()
            lastInteraction=SystemClock.uptimeMillis()
            renderer.rotate(if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) 45f else -45f, 0f)
            surface?.requestRender()
            return true
        }
        return super.performAccessibilityAction(action, arguments)
    }
}
