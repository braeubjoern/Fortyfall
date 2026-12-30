package io.github.braeubjoern.fortyfall

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.WindowManager
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import io.github.braeubjoern.fortyfall.lan.LanErrorCode
import io.github.braeubjoern.fortyfall.lan.LanException
import io.github.braeubjoern.fortyfall.lan.LanListener
import io.github.braeubjoern.fortyfall.lan.LanServer
import java.io.IOException

// The LAN server of the phone app, for the page of the shell that hosts a game (shell/native.js describes the calls).
// Methods run on one worker thread in order, so a send never waits for the UI thread and sends keep their order.
// The events come from the server's own thread, one after the other.
@CapacitorPlugin(
    name = "LanHost",
    permissions = [Permission(strings = [LanHostPlugin.LOCAL_NETWORK], alias = LanHostPlugin.LOCAL_NETWORK_ALIAS)],
)
class LanHostPlugin : Plugin() {
    private val worker = SerialWorker("lanhost")

    // Only the worker touches the server; the events check alive, so none goes to a bridge that is gone.
    private var server: LanServer? = null
    private val phones = LanPhones()
    @Volatile private var alive = true

    @PluginMethod
    fun start(call: PluginCall) {
        val port = call.getInt("port") ?: 0
        val root = call.getString("root") ?: ""
        if (!LanHostRules.isValidPort(port)) return call.reject("no valid port", LanHostRules.codeOf(LanErrorCode.PORT))
        if (!LanHostRules.isValidRoot(root)) return call.reject("no valid root", LanHostRules.codeOf(LanErrorCode.NETWORK))
        if (!LanHostRules.needsLocalNetworkPermission(Build.VERSION.SDK_INT) || localNetworkGranted()) {
            return startServer(call, port, root)
        }
        // The answer comes to permissionCallback with this call, which then starts the server or refuses.
        call.setKeepAlive(true)
        requestPermissionForAlias(LOCAL_NETWORK_ALIAS, call, "permissionCallback")
    }

    @PermissionCallback
    fun permissionCallback(call: PluginCall) {
        if (!localNetworkGranted()) return call.reject("the local network permission is not given", "PERMISSION")
        startServer(call, call.getInt("port") ?: 0, call.getString("root") ?: "")
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        worker.submit {
            stopServer()
            call.resolve()
        }
    }

    // One job for all the ids: the same text to each open phone, in the order of the calls. A phone that is gone
    // is skipped; its close event has told the shell.
    @PluginMethod
    fun send(call: PluginCall) {
        val array = call.getArray("ids") ?: return call.reject("no ids", LanHostRules.codeOf(LanErrorCode.NETWORK))
        val text = call.getString("text") ?: return call.reject("no text", LanHostRules.codeOf(LanErrorCode.NETWORK))
        val ids = (0 until array.length()).map { array.optString(it) }
        worker.submit {
            for (id in phones.openOf(ids)) server?.send(id, text)
            call.resolve()
        }
    }

    @PluginMethod
    fun close(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("no id", LanHostRules.codeOf(LanErrorCode.NETWORK))
        worker.submit {
            server?.close(id)
            call.resolve()
        }
    }

    // The shell decides when the screen stays on: while the game is hosted, and in a game if the player wants it. The flag is set and cleared on the UI thread.
    @PluginMethod
    fun keepAwake(call: PluginCall) {
        val on = call.getBoolean("on", false) == true
        setKeepScreenOn(on)
        call.resolve()
    }

    @PluginMethod
    fun openSettings(call: PluginCall) {
        val uri = Uri.parse("package:${context.packageName}")
        activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri))
        call.resolve()
    }

    // The activity is gone: the server stops, and no event goes to the bridge any more.
    override fun handleOnDestroy() {
        alive = false
        worker.submit { stopServer() }
        worker.shutdown()
        super.handleOnDestroy()
    }

    private fun startServer(call: PluginCall, port: Int, root: String) {
        worker.submit {
            try {
                stopServer()
                val routes = FortyfallRoutes.parse(readText("public/routes.json"), "lan")
                val files = AssetLanFiles(AndroidAssets(context.assets, "public"), root)
                val lan = LanServer(files, events, routes)
                val started = lan.start(port)
                server = lan
                setKeepScreenOn(true)
                val addresses = JSArray()
                started.addresses.forEach { addresses.put(it) }
                call.resolve(JSObject().put("port", started.port).put("addresses", addresses))
            } catch (e: LanException) {
                call.reject(e.message, LanHostRules.codeOf(e.code))
            } catch (e: Exception) { // anything else too: a call without an answer leaves the shell waiting
                call.reject(e.message ?: e.toString(), LanHostRules.codeOf(LanErrorCode.NETWORK))
            }
        }
    }

    private fun stopServer() {
        server?.stop()
        server = null
        phones.clear()
        setKeepScreenOn(false)
    }

    private fun setKeepScreenOn(on: Boolean) {
        activity?.runOnUiThread {
            if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    private fun localNetworkGranted(): Boolean =
        ContextCompat.checkSelfPermission(context, LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED

    private fun readText(path: String): String = context.assets.open(path).bufferedReader().use { it.readText() }

    // The events are sent from the server's thread: their order is the order of the server.
    private val events = object : LanListener {
        override fun open(id: String) {
            phones.open(id)
            emit("open", JSObject().put("id", id))
        }

        override fun message(id: String, text: String) = emit("message", JSObject().put("id", id).put("text", text))

        override fun close(id: String) {
            phones.close(id)
            emit("close", JSObject().put("id", id))
        }

        override fun stopped(reason: LanErrorCode, message: String) {
            // The server is over by itself: the screen may sleep again, the shell says so and starts again.
            phones.clear()
            activity?.runOnUiThread { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
            emit("stopped", JSObject().put("reason", LanHostRules.codeOf(reason)).put("message", message))
        }

        private fun emit(name: String, data: JSObject) {
            if (alive) notifyListeners(name, data)
        }
    }

    companion object {
        const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
        const val LOCAL_NETWORK_ALIAS = "localNetwork"
    }
}

// The assets of the app under one folder ("public"), read through the AssetManager.
private class AndroidAssets(
    private val assets: android.content.res.AssetManager,
    private val base: String,
) : AssetFolder {
    override fun open(path: String): java.io.InputStream = assets.open("$base/$path")

    override fun list(path: String): Array<String> = assets.list("$base/$path") ?: emptyArray()

    override fun knownLength(path: String): Long? = try {
        assets.openFd("$base/$path").use { it.length.takeIf { length -> length >= 0 } }
    } catch (e: IOException) {
        null
    }
}
