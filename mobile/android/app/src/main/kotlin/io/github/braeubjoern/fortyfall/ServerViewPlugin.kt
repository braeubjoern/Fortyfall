package io.github.braeubjoern.fortyfall

import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.activity.OnBackPressedCallback
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.net.InetAddress
import kotlin.concurrent.thread

// Connects the app to a server and shows its page over the shell (shell/native.js describes the calls). The codes of
// a reject: ARGS, ADDRESS, PERMISSION, UNREACHABLE, CERT, NOT_FORTYFALL, CANCELLED and BUSY. The state is only
// touched on the UI thread; the probe has a thread of its own, and an answer that comes too late is dropped.
@CapacitorPlugin(
    name = "ServerView",
    permissions = [Permission(strings = [LanHostPlugin.LOCAL_NETWORK], alias = LanHostPlugin.LOCAL_NETWORK_ALIAS)],
)
class ServerViewPlugin : Plugin() {
    private class Labels(private val texts: Map<String, String>) {
        operator fun get(id: String): String = texts.getValue(id)
    }

    // One open() until it has its answer.
    private class Opening(val call: PluginCall, val url: String) {
        val probe = ServerProbe()
    }

    private class Shown(val page: ServerPage, val origin: String, val full: Boolean, val labels: Labels) {
        val crashes = CrashGuard()
        val backPresses = BackPresses()
    }

    private val main = Handler(Looper.getMainLooper())
    private var opening: Opening? = null
    private var shown: Shown? = null
    private val tooSlow = Runnable { fail(opening, ServerProbe.Failure.UNREACHABLE.name) }

    // Over the shell's own back button while a page is shown: the last one added is asked first.
    private val back = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() = goBack()
    }

    @PluginMethod
    fun open(call: PluginCall) {
        val labels = labelsOf(call) ?: return call.reject("labels are missing", "ARGS")
        val url = ServerRules.check(call.getString("url").orEmpty()) ?: return call.reject("the address is refused", "ADDRESS")
        main.post {
            if (opening != null || shown != null) return@post call.reject("a server is open", "BUSY")
            val o = Opening(call, url)
            opening = o
            when {
                localNetworkGranted() -> probe(o, labels)
                ServerRules.isLocal(url) -> askForLocalNetwork(o)
                else -> lookUp(o, labels)
            }
        }
    }

    @PermissionCallback
    fun permissionCallback(call: PluginCall) {
        main.post {
            val o = opening?.takeIf { it.call === call } ?: return@post // closed in the meantime
            val labels = labelsOf(call)
            if (labels != null && localNetworkGranted()) probe(o, labels) else fail(o, "PERMISSION")
        }
    }

    // Closes the page without an event. An open() that still runs is refused with CANCELLED.
    @PluginMethod
    fun close(call: PluginCall) {
        main.post {
            fail(opening, "CANCELLED")
            closePage()
            call.resolve()
        }
    }

    // The camera is somewhere else now, or the page has another room (MainActivity). UI thread only.
    fun cutout() {
        shown?.page?.tellCutout()
    }

    override fun handleOnDestroy() {
        fail(opening, "CANCELLED")
        closePage()
        super.handleOnDestroy()
    }

    private fun labelsOf(call: PluginCall): Labels? {
        val given = call.getObject("labels") ?: return null
        val texts = LABELS.associateWith { given.getString(it).orEmpty() }
        return if (texts.values.any { it.isBlank() }) null else Labels(texts)
    }

    // ---------- opening

    // A public name can lead into the own network, and Android 17 then wants the permission too.
    private fun lookUp(o: Opening, labels: Labels) {
        startClock()
        val host = ServerRules.host(o.url).orEmpty()
        inBackground(o, {
            try {
                InetAddress.getAllByName(host).any(ServerRules::isPrivate)
            } catch (e: java.io.IOException) {
                false // the probe says that nothing answers
            }
        }) { private -> if (private) askForLocalNetwork(o) else probe(o, labels) }
    }

    // The player may take their time to answer: the clock starts after it.
    private fun askForLocalNetwork(o: Opening) {
        main.removeCallbacks(tooSlow)
        requestPermissionForAlias(LanHostPlugin.LOCAL_NETWORK_ALIAS, o.call, "permissionCallback")
    }

    private fun probe(o: Opening, labels: Labels) {
        startClock()
        val origin = ServerRules.origin(o.url).orEmpty()
        inBackground(o, {
            try {
                Result.success(o.probe.run(origin))
            } catch (e: ServerProbe.Refused) {
                Result.failure(e)
            }
        }) { result ->
            result.fold({ load(o, labels, it) }, { fail(o, (it as ServerProbe.Refused).failure.name) })
        }
    }

    private fun load(o: Opening, labels: Labels, found: ServerProbe.Found) {
        val page = ServerPage(activity, found.origin, labels["menu"], object : ServerPage.Events {
            override fun ready() = show(o, found.full)
            override fun failed(failure: ServerProbe.Failure) = fail(o, failure.name)
            override fun menu() = openMenu()
            override fun leave() { if (shown != null) end("leave") }
            override fun crashed() = pageCrashed()
        })
        shown = Shown(page, found.origin, found.full, labels)
        // The page and the query of the address, at the origin that answered (http may have become https).
        page.open(found.origin + o.url.removePrefix(ServerRules.origin(o.url).orEmpty()))
    }

    private fun show(o: Opening, full: Boolean) {
        if (opening !== o) return
        main.removeCallbacks(tooSlow)
        opening = null
        activity.onBackPressedDispatcher.addCallback(activity, back)
        shown?.page?.show()
        o.call.resolve(JSObject().put("full", full))
    }

    private fun fail(o: Opening?, code: String) {
        if (o == null || opening !== o) return
        main.removeCallbacks(tooSlow)
        opening = null
        // disconnect() may wait for the network, which the UI thread must not do.
        thread(name = "serverprobe-cancel") { o.probe.cancel() }
        closePage()
        o.call.reject("the server cannot be opened", code)
    }

    private fun startClock() {
        main.removeCallbacks(tooSlow)
        main.postDelayed(tooSlow, OPEN_MS)
    }

    private fun <T> inBackground(o: Opening, work: () -> T, then: (T) -> Unit) {
        thread(name = "serverprobe") {
            val result = work()
            main.post { if (opening === o) then(result) }
        }
    }

    // ---------- the open page

    private fun openMenu() {
        val s = shown ?: return
        val ids = if (s.full) listOf("seat", "dashboard", "settings", "leave") else listOf("seat", "leave")
        val current = s.page.entry
        NativeSheets.menu(activity, ids.map { SheetItem(it, s.labels[it]) }, current, s.labels["cancel"]) { id ->
            when {
                shown !== s || id == null || id == current -> Unit
                id == "leave" -> askToLeave()
                else -> ServerRules.pageOf(id)?.let { s.page.open(s.origin + it) }
            }
        }
    }

    private fun askToLeave() {
        val s = shown ?: return
        NativeSheets.confirm(activity, s.labels["leaveQ"], s.labels["leaveYes"], s.labels["leaveNo"]) { yes ->
            if (yes && shown === s) end("leave")
        }
    }

    // First the page closes what it has open, then back to the seat, then the question. A page that never lets go
    // is left by pressing back three times.
    private fun goBack() {
        val s = shown ?: return
        if (s.backPresses.insists(SystemClock.elapsedRealtime())) return askToLeave()
        s.page.closeLayer { used ->
            when {
                used || shown !== s -> Unit
                s.page.entry == "seat" -> s.page.askLeave { asked -> if (!asked && shown === s) askToLeave() }
                else -> s.page.open(s.origin + ServerRules.DEFAULT_PAGE)
            }
        }
    }

    private fun pageCrashed() {
        val s = shown ?: return
        when {
            opening != null -> fail(opening, ServerProbe.Failure.UNREACHABLE.name)
            s.crashes.mayReload(SystemClock.elapsedRealtime()) -> s.page.open(s.origin + ServerRules.DEFAULT_PAGE)
            else -> end("crashed")
        }
    }

    private fun end(reason: String) {
        closePage()
        notifyListeners("closed", JSObject().put("reason", reason))
    }

    private fun closePage() {
        val s = shown ?: return
        shown = null
        back.remove()
        NativeSheets.dismiss()
        s.page.close()
    }

    private fun localNetworkGranted(): Boolean = !LanHostRules.needsLocalNetworkPermission(Build.VERSION.SDK_INT) ||
        ContextCompat.checkSelfPermission(context, LanHostPlugin.LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED

    private companion object {
        const val OPEN_MS = 8000L
        val LABELS = listOf("seat", "dashboard", "settings", "leave", "cancel", "leaveQ", "leaveYes", "leaveNo", "menu")
    }
}
