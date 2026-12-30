package io.github.braeubjoern.fortyfall

import android.Manifest
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

// The system's own controls for the shell (shell/native.js describes the calls): menu, question, vibration, share
// sheet, the QR code scanner and the status bar. The codes of a reject: ARGS, BUSY, UNAVAILABLE, and for the scanner CAMERA and SCAN.
@CapacitorPlugin(
    name = "AppUi",
    permissions = [Permission(strings = [Manifest.permission.CAMERA], alias = AppUiPlugin.CAMERA_ALIAS)],
)
class AppUiPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())

    // UI thread only: the scan that waits for the permission or shows the camera.
    private var scanCall: PluginCall? = null
    private var scanner: ScanView? = null

    // Whether a target was chosen in the share sheet: the system tells it by a broadcast to the app itself.
    private var shareTaken = false
    private val shareReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            shareTaken = true
        }
    }

    override fun load() {
        ContextCompat.registerReceiver(context, shareReceiver, IntentFilter(shareAction()), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    @PluginMethod
    fun menu(call: PluginCall) {
        val array = call.getArray("items") ?: return call.reject("no items", "ARGS")
        val items = (0 until array.length()).map { i ->
            val o = array.optJSONObject(i)
            SheetItem(o?.optString("id").orEmpty(), o?.optString("label").orEmpty())
        }
        val cancel = call.getString("cancel").orEmpty()
        if (!SheetRules.isMenu(items, cancel)) return call.reject("no valid menu", "ARGS")
        onScreen(call) {
            val shown = NativeSheets.menu(activity, items, call.getString("current"), cancel) { id ->
                call.resolve(JSObject().put("id", id ?: org.json.JSONObject.NULL))
            }
            if (!shown) call.reject("the menu cannot be shown", "UNAVAILABLE")
        }
    }

    @PluginMethod
    fun confirm(call: PluginCall) {
        val texts = listOf("text", "yes", "no").map { call.getString(it).orEmpty() }
        if (texts.any { it.isBlank() }) return call.reject("text, yes and no are needed", "ARGS")
        onScreen(call) {
            val shown = NativeSheets.confirm(activity, texts[0], texts[1], texts[2]) { yes ->
                call.resolve(JSObject().put("yes", yes))
            }
            if (!shown) call.reject("the question cannot be shown", "UNAVAILABLE")
        }
    }

    // Never rejects: a phone that cannot vibrate just does not.
    @PluginMethod
    fun haptic(call: PluginCall) {
        try {
            vibrate(call.getString("kind") ?: "tap")
        } catch (e: RuntimeException) {
            // no vibrator, or the system refuses: nothing to do
        }
        call.resolve()
    }

    // The content follows by itself: MainActivity pads it with the bars that are there.
    @PluginMethod
    fun statusBar(call: PluginCall) {
        val hidden = call.getBoolean("hidden") ?: return call.reject("hidden is needed", "ARGS")
        main.post {
            (activity as MainActivity).under = hidden && call.getBoolean("under", false) == true
            val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (hidden) controller.hide(WindowInsetsCompat.Type.statusBars()) else controller.show(WindowInsetsCompat.Type.statusBars())
            call.resolve()
        }
    }

    // Where the camera and the round corners are, in px of the page. Kept for a shell that starts to listen later.
    fun cutout(values: List<Float>) {
        val data = JSObject()
        CUTOUT.zip(values).forEach { (name, value) -> data.put(name, value.toDouble()) }
        notifyListeners("cutout", data, true)
    }

    @PluginMethod
    fun share(call: PluginCall) {
        val url = call.getString("url").orEmpty()
        if (!Regex("^https?://\\S+$", RegexOption.IGNORE_CASE).matches(url)) return call.reject("no web address", "ARGS")
        onScreen(call) {
            val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url)
            call.getString("title")?.let { send.putExtra(Intent.EXTRA_SUBJECT, it) }
            // Mutable: the system adds the chosen target. Only this app gets it, the intent names the package.
            val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
            val chosen = PendingIntent.getBroadcast(
                context, 0, Intent(shareAction()).setPackage(context.packageName), PendingIntent.FLAG_UPDATE_CURRENT or mutable,
            )
            shareTaken = false
            try {
                startActivityForResult(call, Intent.createChooser(send, call.getString("title"), chosen.intentSender), "shareDone")
            } catch (e: RuntimeException) {
                call.reject("nothing can share here", "UNAVAILABLE")
            }
        }
    }

    // The sheet is gone. The broadcast about the target can come a moment later.
    @ActivityCallback
    fun shareDone(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        main.postDelayed({ call?.resolve(JSObject().put("shared", shareTaken)) }, 300)
    }

    @PluginMethod
    fun scan(call: PluginCall) {
        val help = call.getString("help").orEmpty()
        val cancel = call.getString("cancel").orEmpty()
        if (help.isBlank() || cancel.isBlank()) return call.reject("help and cancel are needed", "ARGS")
        onScreen(call) {
            if (scanCall != null) return@onScreen call.reject("a scan is open", "BUSY")
            if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) return@onScreen call.reject("no camera", "CAMERA")
            scanCall = call
            // The answer comes to cameraAnswer with this call. A camera refused for good answers at once.
            if (cameraGranted()) startScan(call) else requestPermissionForAlias(CAMERA_ALIAS, call, "cameraAnswer")
        }
    }

    @PermissionCallback
    fun cameraAnswer(call: PluginCall) {
        activity.runOnUiThread {
            if (cameraGranted() && NativeSheets.canShow(activity)) return@runOnUiThread startScan(call)
            scanCall = null
            call.reject("the camera is not allowed", "CAMERA")
        }
    }

    override fun handleOnDestroy() {
        context.unregisterReceiver(shareReceiver)
        scanner?.finish(ScanView.Result.Cancelled)
        NativeSheets.dismiss()
        super.handleOnDestroy()
    }

    private fun startScan(call: PluginCall) {
        val view = ScanView(activity, call.getString("help").orEmpty(), call.getString("cancel").orEmpty()) { result ->
            scanner = null
            scanCall = null
            when (result) {
                is ScanView.Result.Text -> call.resolve(JSObject().put("text", result.text))
                is ScanView.Result.Cancelled -> call.resolve(JSObject().put("cancelled", true))
                is ScanView.Result.Failed -> call.reject("the scan failed", result.code)
            }
        }
        scanner = view
        view.show()
    }

    // Runs on the UI thread, when the app can show something and nothing is open.
    private fun onScreen(call: PluginCall, show: () -> Unit) {
        main.post {
            when {
                !NativeSheets.canShow(activity) -> call.reject("the app is not on the screen", "UNAVAILABLE")
                NativeSheets.busy -> call.reject("a menu or a question is open", "BUSY")
                else -> show()
            }
        }
    }

    private fun vibrate(kind: String) {
        val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(VibratorManager::class.java).defaultVibrator
        } else {
            context.getSystemService(Vibrator::class.java)
        }
        val effect = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            VibrationEffect.createPredefined(
                when (kind) {
                    "press" -> VibrationEffect.EFFECT_HEAVY_CLICK
                    "alert" -> VibrationEffect.EFFECT_DOUBLE_CLICK
                    else -> VibrationEffect.EFFECT_CLICK
                },
            )
        } else {
            val ms = when (kind) {
                "press" -> 25L
                "alert" -> 80L
                else -> 12L
            }
            VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)
        }
        vibrator.vibrate(effect)
    }

    private fun shareAction() = "${context.packageName}.SHARE_TARGET"

    private fun cameraGranted(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    companion object {
        const val CAMERA_ALIAS = "camera"
        val CUTOUT = listOf("left", "right", "bottom", "corner", "sideL", "sideR") // the order of MainActivity.cutout
    }
}
