package io.github.braeubjoern.fortyfall

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.os.SystemClock
import android.view.View
import kotlin.math.PI
import kotlin.math.cos

// The square the player puts the code into: its four corners in the colour of the look, the picture around it darker.
// The corners breathe while the camera searches and turn green at a hit.
internal class ScanFrame(context: Context, tint: Int) : View(context) {
    private val density = resources.displayMetrics.density
    private var hit = false

    private val shadePaint = Paint().apply {
        color = Color.argb(115, 0, 0, 0)
        style = Paint.Style.FILL
        isAntiAlias = true
    }
    private val cornerPaint = Paint().apply {
        style = Paint.Style.STROKE
        strokeWidth = 5 * density
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        isAntiAlias = true
        color = tint
    }
    private val shade = Path()
    private val corners = Path()

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        val side = minOf(minOf(w, h) * 0.7f, 340 * density)
        val box = RectF((w - side) / 2f, (h - side) / 2f, (w + side) / 2f, (h + side) / 2f)
        val radius = 18 * density
        val arm = side * 0.18f
        shade.reset()
        shade.fillType = Path.FillType.EVEN_ODD // the box is a hole in the shade
        shade.addRect(0f, 0f, w.toFloat(), h.toFloat(), Path.Direction.CW)
        shade.addRoundRect(box, radius, radius, Path.Direction.CW)
        corners.reset()
        // One open sub-path per corner: along one side, around the rounding, along the other side.
        for ((sx, sy) in listOf(-1 to -1, 1 to -1, 1 to 1, -1 to 1)) {
            val cx = if (sx < 0) box.left else box.right
            val cy = if (sy < 0) box.top else box.bottom
            corners.moveTo(cx - sx * (radius + arm), cy)
            corners.lineTo(cx - sx * radius, cy)
            corners.quadTo(cx, cy, cx, cy - sy * radius)
            corners.lineTo(cx, cy - sy * (radius + arm))
        }
    }

    override fun onDraw(canvas: Canvas) {
        canvas.drawPath(shade, shadePaint)
        val breathing = !hit && ValueAnimator.areAnimatorsEnabled()
        cornerPaint.alpha = when {
            !breathing -> 255
            else -> {
                // Breathing: 255 down to 115 and back, every 1800 ms.
                val phase = (SystemClock.uptimeMillis() % 1800L) / 1800.0
                (185 + 70 * cos(2 * PI * phase)).toInt()
            }
        }
        canvas.drawPath(corners, cornerPaint)
        if (breathing) postInvalidateOnAnimation()
    }

    fun hit() {
        hit = true
        cornerPaint.color = Color.rgb(63, 207, 120)
        cornerPaint.strokeWidth = 8 * density
        invalidate()
    }
}