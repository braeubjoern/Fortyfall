package io.github.braeubjoern.fortyfall

import android.util.Size
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import java.util.concurrent.Executors

// The scanner for the QR code of a game: the camera picture with a frame for the code, a help text and a Cancel
// button, closed at the first code. Nothing is stored. The caller has the camera permission. UI thread only, done
// is called once.
internal class ScanView(
    private val activity: AppCompatActivity,
    help: String,
    cancel: String,
    color: Int,
    private val done: (Result) -> Unit,
) {
    sealed interface Result {
        data class Text(val text: String) : Result
        data object Cancelled : Result
        data class Failed(val code: String) : Result
    }

    private val analyzer = Executors.newSingleThreadExecutor()
    private val decoder = QrDecoder()
    private val picture = PreviewView(activity).apply {
        // A TextureView: a SurfaceView does not mix well with the web view below.
        implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        scaleType = PreviewView.ScaleType.FILL_CENTER
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    private val frame = ScanFrame(activity, color)
    private val overlay = Overlay(activity, build(help, cancel))
    private var provider: ProcessCameraProvider? = null
    private var closed = false
    private var hit = false
    private val back = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() = finish(Result.Cancelled)
    }

    fun show() {
        activity.onBackPressedDispatcher.addCallback(activity, back)
        overlay.cover()
        val future = ProcessCameraProvider.getInstance(activity)
        future.addListener({
            if (closed) return@addListener
            try {
                start(future.get())
            } catch (e: Exception) { // the camera service is not there, or no use case fits
                finish(Result.Failed("SCAN"))
            }
        }, ContextCompat.getMainExecutor(activity))
    }

    // Also when the activity goes away: the camera is free again and the call gets its answer.
    fun finish(result: Result) {
        if (closed) return
        closed = true
        back.remove()
        provider?.unbindAll()
        analyzer.shutdown()
        overlay.remove()
        done(result)
    }

    private fun start(cameras: ProcessCameraProvider) {
        val selector = listOf(CameraSelector.DEFAULT_BACK_CAMERA, CameraSelector.DEFAULT_FRONT_CAMERA)
            .firstOrNull { cameras.hasCamera(it) } ?: return finish(Result.Failed("CAMERA"))
        provider = cameras
        val preview = Preview.Builder().build().apply { surfaceProvider = picture.surfaceProvider }
        val size = ResolutionSelector.Builder()
            .setResolutionStrategy(ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
            .build()
        val analysis = ImageAnalysis.Builder().setResolutionSelector(size)
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
        analysis.setAnalyzer(analyzer) { image -> image.use(::analyze) }
        cameras.unbindAll()
        val camera = cameras.bindToLifecycle(activity, selector, preview, analysis)
        camera.cameraInfo.cameraState.observe(activity) { state ->
            val error = state.error ?: return@observe
            when {
                closed -> Unit
                error.code == CameraState.ERROR_CAMERA_DISABLED -> finish(Result.Failed("CAMERA"))
                error.type == CameraState.ErrorType.CRITICAL -> finish(Result.Failed("SCAN"))
            }
        }
    }

    // On the analyzer's thread. The first plane is the brightness, all that a QR code needs.
    private fun analyze(image: ImageProxy) {
        val plane = image.planes[0]
        val stride = plane.rowStride
        // The last line may end at its width: the decoder wants full lines.
        val luma = ByteArray(stride * image.height)
        plane.buffer.apply { rewind() }.let { it.get(luma, 0, minOf(it.remaining(), luma.size)) }
        val text = decoder.decode(luma, stride, image.width, image.height) ?: return
        activity.runOnUiThread { found(text) }
    }

    // The green corners stay for a moment, so the player sees that it worked. Cancel still works meanwhile.
    private fun found(text: String) {
        if (closed || hit) return
        hit = true
        frame.hit()
        frame.postDelayed({ finish(Result.Text(text)) }, HIT_MS)
    }

    private fun build(help: String, cancel: String): View {
        val dp = activity.resources.displayMetrics.density
        fun px(value: Int) = (value * dp).toInt()
        val background = ContextCompat.getColor(activity, R.color.app_background)
        val color = ContextCompat.getColor(activity, R.color.native_text)
        val text = TextView(activity).apply {
            this.text = help
            textSize = 18f
            setTextColor(color)
            setBackgroundColor(background)
            gravity = Gravity.CENTER
            setPadding(px(16), px(12), px(16), px(12))
        }
        val button = Button(activity).apply {
            this.text = cancel
            textSize = 18f
            isAllCaps = false
            minimumHeight = px(56)
            setOnClickListener { finish(Result.Cancelled) }
        }
        return LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(background)
            isClickable = true // no tap goes through to the page below
            ViewCompat.setAccessibilityPaneTitle(this, help)
            // The camera of a phone held sideways.
            (activity as? MainActivity)?.cutout?.let { if (it.size == 6) setPadding((it[4] * dp).toInt(), 0, (it[5] * dp).toInt(), 0) }
            addView(text, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            addView(FrameLayout(activity).apply { addView(picture, MATCH_PARENT, MATCH_PARENT); addView(frame, MATCH_PARENT, MATCH_PARENT) }, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            addView(button, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { setMargins(px(12), px(8), px(12), px(8)) })
        }
    }

    companion object {
        const val HIT_MS = 350L
    }
}
