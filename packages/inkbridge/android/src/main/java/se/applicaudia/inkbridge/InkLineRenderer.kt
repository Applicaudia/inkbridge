package se.applicaudia.inkbridge

import android.graphics.Color
import android.opengl.GLES20
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer

/**
 * GLES20 segment renderer for the InkGlfbrView wet layer.
 * Generalized from the androidx.graphics-core InkSurfaceView sample lineage
 * (Apache-2.0). Must be initialized lazily on the GL render thread; released
 * once on renderer release.
 *
 * Wide strokes draw as perpendicular-expanded triangle-strip quads:
 * glLineWidth support above ~8px is not guaranteed by GLES drivers, and the
 * area-eraser widths far exceed it.
 */
class InkLineRenderer {

    private var vertexShader = NO_SHADER
    private var fragmentShader = NO_SHADER
    private var glProgram = NO_PROGRAM

    private var positionHandle = NO_SHADER
    private var mvpMatrixHandle = NO_SHADER
    private var colorHandle = NO_SHADER

    /** Largest width the driver guarantees for glLineWidth (queried at init). */
    private var maxSupportedLineWidthPx = DEFAULT_MAX_LINE_WIDTH_PX

    private val colorArray = FloatArray(COLOR_CHANNELS)
    private var vertexBuffer: FloatBuffer? = null

    fun initialize() {
        release()
        GLES20.glEnable(GLES20.GL_BLEND)
        GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA)
        vertexShader = loadShader(GLES20.GL_VERTEX_SHADER, VERTEX_SHADER_CODE)
        fragmentShader = loadShader(GLES20.GL_FRAGMENT_SHADER, FRAGMENT_SHADER_CODE)
        glProgram = GLES20.glCreateProgram()
        GLES20.glAttachShader(glProgram, vertexShader)
        GLES20.glAttachShader(glProgram, fragmentShader)
        GLES20.glLinkProgram(glProgram)
        val byteBuffer = ByteBuffer.allocateDirect(QUAD_FLOATS * BYTES_PER_FLOAT)
            .order(ByteOrder.nativeOrder())
        vertexBuffer = byteBuffer.asFloatBuffer()
        positionHandle = GLES20.glGetAttribLocation(glProgram, ATTRIB_POSITION)
        mvpMatrixHandle = GLES20.glGetUniformLocation(glProgram, UNIFORM_MVP_MATRIX)
        colorHandle = GLES20.glGetUniformLocation(glProgram, UNIFORM_COLOR)
        val lineWidthRange = FloatArray(LINE_WIDTH_RANGE_VALUES)
        GLES20.glGetFloatv(GLES20.GL_ALIASED_LINE_WIDTH_RANGE, lineWidthRange, 0)
        if (lineWidthRange[1] > 0f) maxSupportedLineWidthPx = lineWidthRange[1]
    }

    fun release() {
        if (vertexShader != NO_SHADER) {
            GLES20.glDeleteShader(vertexShader)
            vertexShader = NO_SHADER
        }
        if (fragmentShader != NO_SHADER) {
            GLES20.glDeleteShader(fragmentShader)
            fragmentShader = NO_SHADER
        }
        if (glProgram != NO_PROGRAM) {
            GLES20.glDeleteProgram(glProgram)
            glProgram = NO_PROGRAM
        }
    }

    /**
     * Draws one segment [x1, y1, x2, y2] at the requested width: GL_LINES
     * while the driver supports the width, a filled quad (square brush
     * stamp) above it.
     */
    fun drawSegment(mvpMatrix: FloatArray, segment: FloatArray, color: Int, lineWidthPx: Float) {
        if (lineWidthPx <= maxSupportedLineWidthPx) {
            drawLines(mvpMatrix, segment, color, lineWidthPx)
        } else {
            drawQuad(mvpMatrix, segment, color, lineWidthPx)
        }
    }

    /** Draws [x1, y1, x2, y2, ...] pairs as GL_LINES segments in one pass. */
    fun drawLines(mvpMatrix: FloatArray, lines: FloatArray, color: Int, lineWidth: Float) {
        GLES20.glUseProgram(glProgram)
        GLES20.glLineWidth(lineWidth)
        drawVertices(mvpMatrix, color, lines, GLES20.GL_LINES, lines.size / FLOATS_PER_VERTEX)
    }

    /**
     * Draws one segment as a perpendicular-expanded triangle strip (quad).
     * NOTE: consecutive quads have no miter join, so bends show transient
     * notches vs the committed SVG (miter + square cap) at eraser widths;
     * visual-only during the live phase, self-correcting at commit.
     */
    private fun drawQuad(mvpMatrix: FloatArray, segment: FloatArray, color: Int, lineWidthPx: Float) {
        val x1 = segment[0]
        val y1 = segment[1]
        val x2 = segment[2]
        val y2 = segment[3]
        val deltaX = x2 - x1
        val deltaY = y2 - y1
        val length = Math.hypot(deltaX.toDouble(), deltaY.toDouble()).toFloat()
        // Degenerate (zero-length) segment: axis-aligned fallback so a tap
        // stamp still renders a square instead of vanishing.
        val halfWidth = lineWidthPx / 2f
        val quad = if (length > 0f) {
            val normalX = -deltaY / length * halfWidth
            val normalY = deltaX / length * halfWidth
            floatArrayOf(
                x1 + normalX, y1 + normalY,
                x1 - normalX, y1 - normalY,
                x2 + normalX, y2 + normalY,
                x2 - normalX, y2 - normalY,
            )
        } else {
            floatArrayOf(
                x1 - halfWidth, y1 - halfWidth,
                x1 + halfWidth, y1 - halfWidth,
                x1 - halfWidth, y1 + halfWidth,
                x1 + halfWidth, y1 + halfWidth,
            )
        }
        GLES20.glUseProgram(glProgram)
        drawVertices(mvpMatrix, color, quad, GLES20.GL_TRIANGLE_STRIP, quad.size / FLOATS_PER_VERTEX)
    }

    private fun drawVertices(
        mvpMatrix: FloatArray,
        color: Int,
        vertices: FloatArray,
        mode: Int,
        vertexCount: Int,
    ) {
        GLES20.glEnableVertexAttribArray(positionHandle)
        colorArray[0] = Color.red(color) / COLOR_MAX
        colorArray[1] = Color.green(color) / COLOR_MAX
        colorArray[2] = Color.blue(color) / COLOR_MAX
        colorArray[3] = Color.alpha(color) / COLOR_MAX
        GLES20.glUniform4fv(colorHandle, 1, colorArray, 0)
        GLES20.glUniformMatrix4fv(mvpMatrixHandle, 1, false, mvpMatrix, 0)
        val buffer = vertexBuffer
        if (buffer != null) {
            buffer.rewind()
            buffer.put(vertices)
            buffer.position(0)
            GLES20.glVertexAttribPointer(
                positionHandle,
                FLOATS_PER_VERTEX,
                GLES20.GL_FLOAT,
                false,
                VERTEX_STRIDE_BYTES,
                buffer,
            )
            GLES20.glDrawArrays(mode, 0, vertexCount)
        }
        GLES20.glDisableVertexAttribArray(positionHandle)
    }

    private fun loadShader(type: Int, code: String): Int {
        val shader = GLES20.glCreateShader(type)
        GLES20.glShaderSource(shader, code)
        GLES20.glCompileShader(shader)
        return shader
    }

    private companion object {
        const val NO_SHADER = -1
        const val NO_PROGRAM = -1
        const val COLOR_CHANNELS = 4
        const val COLOR_MAX = 255f
        const val BYTES_PER_FLOAT = 4
        const val FLOATS_PER_VERTEX = 2
        /** One quad = four 2-float vertices (larger than a line segment pair). */
        const val QUAD_FLOATS = 8
        const val LINE_WIDTH_RANGE_VALUES = 2
        /** GLES spec-guaranteed glLineWidth floor before the driver is queried. */
        const val DEFAULT_MAX_LINE_WIDTH_PX = 1f
        const val VERTEX_STRIDE_BYTES = FLOATS_PER_VERTEX * BYTES_PER_FLOAT
        const val UNIFORM_MVP_MATRIX = "uMVPMatrix"
        const val UNIFORM_COLOR = "uColor"
        const val ATTRIB_POSITION = "vPosition"
        val VERTEX_SHADER_CODE = """
            uniform mat4 $UNIFORM_MVP_MATRIX;
            attribute vec4 $ATTRIB_POSITION;
            void main() {
                gl_Position = $UNIFORM_MVP_MATRIX * $ATTRIB_POSITION;
            }
        """.trimIndent()
        val FRAGMENT_SHADER_CODE = """
            precision mediump float;
            uniform vec4 $UNIFORM_COLOR;
            void main() {
                gl_FragColor = $UNIFORM_COLOR;
            }
        """.trimIndent()
    }
}
