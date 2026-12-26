package se.applicaudia.inkbridge

import android.content.Context
import android.graphics.Color
import android.opengl.GLES20
import android.opengl.Matrix
import android.os.Build
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import androidx.graphics.lowlatency.BufferInfo
import androidx.graphics.lowlatency.GLFrontBufferedRenderer
import androidx.graphics.opengl.egl.EGLManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.events.RCTEventEmitter

/**
 * Front-buffered live-stroke surface (wet-ink layer) for inkbridge.
 * Classic ViewManager view (interop under the new architecture; event
 * delivery device-proven). Modeled on the androidx.graphics InkSurfaceView
 * sample, with PRODUCTION semantics:
 *
 * - WET LAYER ONLY: the multi-buffered layer holds at most ONE finished
 *   stroke (retention covering the JS commit round trip until the committed
 *   stroke rides pageData back into the SVG beneath); there is no scene
 *   accumulation. The JS side clears retention by bumping the clearToken
 *   prop (any pageData change, or a rejected/canceled gesture).
 * - Capture is NATIVE (MotionEvent: toolType of the ACTIVATING pointer via
 *   findPointerIndex, pressure, full historical batches,
 *   requestUnbufferedDispatch). No per-sample bridge traffic.
 * - ONE stroke-end event per gesture: raw PHYSICAL-PIXEL view coords packed
 *   x,y,pressure per point, plus the activating toolType and a canceled flag
 *   (ACTION_CANCEL discards without commit - JS decides, this view never
 *   judges gesture semantics).
 * - No lab counters (samples/frames/duration stay lab-only).
 *
 * captureRef cannot snapshot a SurfaceView: any mid-stroke screen capture
 * shows a hole where the live stroke is (accepted, plan M3).
 * API 29+ required (GLFrontBufferedRenderer @RequiresApi Q); the JS side
 * gates API<29 synchronously, and this view still emits an init failure
 * event instead of crashing.
 */
class InkGlfbrView(context: Context) : SurfaceView(context) {

    private val sceneLock = Any()

    private val callbacks = object : GLFrontBufferedRenderer.Callback<FloatArray> {
        private val orthoMatrix = FloatArray(MATRIX_SIZE)
        private val projectionMatrix = FloatArray(MATRIX_SIZE)
        private val retainedSegments = ArrayList<FloatArray>()

        /** Retention = at most the ONE most recent finished stroke. */
        fun swapRetained(segments: List<FloatArray>) {
            retainedSegments.clear()
            retainedSegments.addAll(segments)
        }

        fun clearRetained() {
            retainedSegments.clear()
        }

        override fun onDrawFrontBufferedLayer(
            eglManager: EGLManager,
            width: Int,
            height: Int,
            bufferInfo: BufferInfo,
            transform: FloatArray,
            param: FloatArray,
        ) {
            GLES20.glViewport(0, 0, bufferInfo.width, bufferInfo.height)
            Matrix.orthoM(
                orthoMatrix, 0,
                0f, bufferInfo.width.toFloat(),
                0f, bufferInfo.height.toFloat(),
                -1f, 1f,
            )
            Matrix.multiplyMM(projectionMatrix, 0, orthoMatrix, 0, transform, 0)
            obtainRenderer().drawSegment(projectionMatrix, param, strokeColorInt, strokeWidthPx())
        }

        override fun onDrawMultiBufferedLayer(
            eglManager: EGLManager,
            width: Int,
            height: Int,
            bufferInfo: BufferInfo,
            transform: FloatArray,
            params: Collection<FloatArray>,
        ) {
            GLES20.glViewport(0, 0, bufferInfo.width, bufferInfo.height)
            GLES20.glClearColor(0f, 0f, 0f, 0f)
            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
            Matrix.orthoM(
                orthoMatrix, 0,
                0f, bufferInfo.width.toFloat(),
                0f, bufferInfo.height.toFloat(),
                -1f, 1f,
            )
            Matrix.multiplyMM(projectionMatrix, 0, orthoMatrix, 0, transform, 0)
            val renderer = obtainRenderer()
            val snapshot: List<FloatArray>
            synchronized(sceneLock) {
                snapshot = ArrayList(retainedSegments)
            }
            for (segment in snapshot) {
                renderer.drawSegment(projectionMatrix, segment, strokeColorInt, strokeWidthPx())
            }
        }
    }

    private var frontBufferRenderer: GLFrontBufferedRenderer<FloatArray>? = null
    private var lineRenderer: InkLineRenderer? = null

    // @Volatile: written by ViewManager setters on the UI thread, read on
    // the GL render thread (gate finding 11).
    @Volatile private var strokeColorInt = DEFAULT_COLOR_INT
    @Volatile private var strokeWidthDp = DEFAULT_STROKE_WIDTH_DP

    private var activePointerId = NO_POINTER_ID
    private var activatingToolType = MotionEvent.TOOL_TYPE_FINGER
    private var lastX = 0f
    private var lastY = 0f
    private val strokePoints = ArrayList<Float>()
    private val strokeSegments = ArrayList<FloatArray>()

    // Surface readiness gate for commit(): androidx.graphics 1.0.4
    // commit() increments its pending-commit count BEFORE the SurfaceView
    // has created its render targets, and only a completed multi-buffered
    // render decrements it. A commit() landing in the attach-to-
    // surfaceCreated window strands the count at 1, and every later
    // renderFrontBufferedLayer is then swallowed by the library: live ink
    // goes invisible until some other multi-buffered render happens to
    // run. commit() is therefore deferred to surfaceCreated.
    @Volatile private var isSurfaceReady = false
    private var pendingCommit = false

    init {
        setZOrderOnTop(true)
        setOnTouchListener { _, event ->
            handleTouch(event)
            true
        }
        // Registered before the GLFrontBufferedRenderer attaches (init runs
        // ahead of onAttachedToWindow), so isSurfaceReady flips before the
        // library sees the surface.
        holder.addCallback(object : SurfaceHolder.Callback {
            override fun surfaceCreated(holder: SurfaceHolder) {
                isSurfaceReady = true
                flushPendingCommit()
            }

            override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = Unit

            override fun surfaceDestroyed(holder: SurfaceHolder) {
                isSurfaceReady = false
                pendingCommit = false
            }
        })
    }

    private fun handleTouch(event: MotionEvent) {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                requestUnbufferedDispatch(event)
                activePointerId = event.getPointerId(0)
                activatingToolType = event.getToolType(event.findPointerIndex(activePointerId))
                lastX = event.x
                lastY = event.y
                strokePoints.clear()
                strokeSegments.clear()
                appendPoint(event.x, event.y, event.pressure)
            }
            MotionEvent.ACTION_MOVE -> {
                val pointerIndex = event.findPointerIndex(activePointerId)
                if (pointerIndex < 0) return
                // Historical batches carry the full digitizer sample rate;
                // JS decimates by minimum page distance at ingest (the RNGH
                // arm keeps every point, so decimation stays on this side).
                for (historyIndex in 0 until event.historySize) {
                    appendPoint(
                        event.getHistoricalX(pointerIndex, historyIndex),
                        event.getHistoricalY(pointerIndex, historyIndex),
                        event.getHistoricalPressure(pointerIndex, historyIndex),
                    )
                }
                val x = event.getX(pointerIndex)
                val y = event.getY(pointerIndex)
                appendPoint(x, y, event.getPressure(pointerIndex))
                val segment = floatArrayOf(lastX, lastY, x, y)
                lastX = x
                lastY = y
                strokeSegments.add(segment)
                frontBufferRenderer?.renderFrontBufferedLayer(segment)
            }
            MotionEvent.ACTION_UP -> {
                finishStroke(event, event.findPointerIndex(activePointerId))
            }
            MotionEvent.ACTION_POINTER_UP -> {
                val pointerIndex = event.actionIndex
                if (event.getPointerId(pointerIndex) == activePointerId) {
                    finishStroke(event, pointerIndex)
                }
            }
            MotionEvent.ACTION_CANCEL -> {
                if (activePointerId == NO_POINTER_ID) return
                emitStrokeEnd(canceled = true)
                activePointerId = NO_POINTER_ID
                // Canceled gesture: flush the partial wet stroke but KEEP the
                // retained committed stroke (retention covers the commit round
                // trip; the scheduled multi-buffered pass redraws it). Wiping
                // retention here could erase a stroke the SVG has not painted
                // yet, leaving nothing on screen.
                frontBufferRenderer?.clear()
            }
            else -> Unit
        }
    }

    private fun finishStroke(event: MotionEvent, pointerIndex: Int) {
        if (activePointerId == NO_POINTER_ID) return
        if (pointerIndex < 0) {
            // Vanished activating pointer (driver edge case): close the
            // gesture out as canceled instead of silently stranding the JS
            // arm with neither points nor a stroke-end event.
            emitStrokeEnd(canceled = true)
            activePointerId = NO_POINTER_ID
            frontBufferRenderer?.clear()
            return
        }
        val x = event.getX(pointerIndex)
        val y = event.getY(pointerIndex)
        appendPoint(x, y, event.getPressure(pointerIndex))
        // Even a stationary tap needs a segment for the wet layer.
        val finalSegment = floatArrayOf(lastX, lastY, x, y)
        strokeSegments.add(finalSegment)
        frontBufferRenderer?.renderFrontBufferedLayer(finalSegment)
        emitStrokeEnd(canceled = false)
        activePointerId = NO_POINTER_ID
        synchronized(sceneLock) {
            callbacks.swapRetained(strokeSegments)
        }
        if (isSurfaceReady) {
            frontBufferRenderer?.commit()
        } else {
            pendingCommit = true
        }
    }

    private fun flushPendingCommit() {
        if (!pendingCommit) return
        pendingCommit = false
        frontBufferRenderer?.commit()
    }

    private fun appendPoint(x: Float, y: Float, pressure: Float) {
        strokePoints.add(x)
        strokePoints.add(y)
        strokePoints.add(pressure)
    }

    fun setColorInt(colorInt: Int) {
        strokeColorInt = colorInt
    }

    fun setStrokeWidthDp(widthDp: Float) {
        strokeWidthDp = widthDp
    }

    /** Wipes the retained stroke and clears both layers (clearToken bump). */
    fun clearRetainedStroke() {
        synchronized(sceneLock) {
            callbacks.clearRetained()
        }
        // React can update the previous page while a new stroke is in flight.
        // Leave that stroke alone; its completion will schedule another clear.
        if (activePointerId != NO_POINTER_ID) return
        // Unlike commit(), clear() does not increment the pending-commit count
        // before the SurfaceView has created its render targets. An early
        // commit can otherwise leave front-buffer requests permanently queued.
        frontBufferRenderer?.clear()
    }

    private fun obtainRenderer(): InkLineRenderer =
        lineRenderer ?: InkLineRenderer().also {
            it.initialize()
            lineRenderer = it
        }

    private fun strokeWidthPx(): Float = strokeWidthDp * resources.displayMetrics.density

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (Build.VERSION.SDK_INT < MIN_API_LEVEL) {
            emitInitResult(false)
            return
        }
        try {
            frontBufferRenderer = GLFrontBufferedRenderer(this, callbacks)
            // Success is explicit (plan M3 gate finding 8ii): silence would
            // strand a dead arm with no timeout on the JS side.
            emitInitResult(true)
        } catch (failure: Throwable) {
            emitInitResult(false)
        }
    }

    override fun onDetachedFromWindow() {
        if (activePointerId != NO_POINTER_ID) {
            // Navigation or teardown mid-stroke: the JS side has no timeout
            // on the stroke-end event, so the in-flight gesture must be
            // closed out (canceled) or the JS arm waits forever.
            emitStrokeEnd(canceled = true)
            activePointerId = NO_POINTER_ID
        }
        frontBufferRenderer?.release(true) {
            obtainRenderer().release()
            // Null the renderer so a reattach of this view instance lazily
            // initializes a fresh GL program instead of silently drawing
            // through the released one (gate finding: glUseProgram(-1)
            // fails, strokes vanish with no init-failure event).
            lineRenderer = null
        }
        frontBufferRenderer = null
        super.onDetachedFromWindow()
    }

    private fun emitStrokeEnd(canceled: Boolean) {
        val params = Arguments.createMap()
        params.putArray(KEY_POINTS, pointsArray(strokePoints))
        params.putInt(KEY_TOOL_TYPE, activatingToolType)
        params.putBoolean(KEY_CANCELED, canceled)
        emitEvent(EVENT_STROKE_END, params)
    }

    private fun emitInitResult(ok: Boolean) {
        val params = Arguments.createMap()
        params.putBoolean(KEY_OK, ok)
        emitEvent(EVENT_INIT_RESULT, params)
    }

    private fun pointsArray(points: List<Float>): WritableArray {
        val array = Arguments.createArray()
        for (point in points) {
            array.pushDouble(point.toDouble())
        }
        return array
    }

    private fun emitEvent(eventName: String, params: WritableMap) {
        val reactContext = context as? ReactContext ?: return
        reactContext.getJSModule(RCTEventEmitter::class.java).receiveEvent(id, eventName, params)
    }

    private companion object {
        const val MIN_API_LEVEL = 29
        const val DEFAULT_COLOR_INT = Color.BLACK
        const val DEFAULT_STROKE_WIDTH_DP = 6f
        const val NO_POINTER_ID = -1
        const val MATRIX_SIZE = 16
        const val EVENT_STROKE_END = "onStrokeEnd"
        const val EVENT_INIT_RESULT = "onInitResult"
        const val KEY_POINTS = "points"
        const val KEY_TOOL_TYPE = "toolType"
        const val KEY_CANCELED = "canceled"
        const val KEY_OK = "ok"
    }
}
