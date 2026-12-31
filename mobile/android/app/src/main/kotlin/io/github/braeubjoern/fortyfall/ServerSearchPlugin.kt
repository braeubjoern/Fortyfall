package io.github.braeubjoern.fortyfall

import android.content.Context
import android.content.pm.PackageManager
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import io.github.braeubjoern.fortyfall.lan.LanAddresses
import java.net.Inet4Address
import java.net.InetAddress
import kotlin.concurrent.thread

// The search for games in the own network (shell/native.js describes the calls). The codes of a reject: ARGS, PERMISSION
// and NETWORK. The state is only touched on the UI thread. The system tells of the servers that announce
// themselves (_fortyfall._tcp), ServerSearch asks the addresses of the network.
@CapacitorPlugin(
    name = "ServerSearch",
    permissions = [Permission(strings = [LanHostPlugin.LOCAL_NETWORK], alias = LanHostPlugin.LOCAL_NETWORK_ALIAS)],
)
class ServerSearchPlugin : Plugin() {
    // One start() until it has its answer.
    private class Running(val call: PluginCall, val ports: List<Int>) {
        var search: ServerSearch? = null
        var listener: NsdManager.DiscoveryListener? = null
        val toResolve = ArrayDeque<NsdServiceInfo>() // before Android 14 the system resolves one at a time
        var resolving = false
    }

    private val main = Handler(Looper.getMainLooper())
    private var running: Running? = null
    private val nsd by lazy { context.getSystemService(Context.NSD_SERVICE) as? NsdManager }

    @PluginMethod
    fun start(call: PluginCall) {
        val given = call.getArray("ports")
        val ports = (0 until (given?.length() ?: 0)).map { given.optInt(it) }.filter { it in 1..65535 }
        if (ports.isEmpty()) return call.reject("the ports are missing", "ARGS")
        main.post {
            end(running)
            val r = Running(call, ports)
            running = r
            if (localNetworkGranted()) search(r) else requestPermissionForAlias(LanHostPlugin.LOCAL_NETWORK_ALIAS, call, "permissionCallback")
        }
    }

    @PermissionCallback
    fun permissionCallback(call: PluginCall) {
        main.post {
            val r = running?.takeIf { it.call === call } ?: return@post // stopped in the meantime
            if (localNetworkGranted()) search(r) else end(r, "PERMISSION")
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        main.post {
            end(running)
            call.resolve()
        }
    }

    override fun handleOnDestroy() {
        end(running)
        super.handleOnDestroy()
    }

    private fun localNetworkGranted() = !LanHostRules.needsLocalNetworkPermission(Build.VERSION.SDK_INT) ||
        ContextCompat.checkSelfPermission(context, LanHostPlugin.LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED

    private fun search(r: Running) {
        val search = ServerSearch { found -> main.post { if (running === r) tell(found) } }
        r.search = search
        thread(name = "serversearch") {
            val own = LanAddresses.current()
            if (own.isNotEmpty()) search.run(ServerSearch.targets(own, r.ports), MIN_MS)
            // After the last find: that was posted before.
            main.post { end(r, if (own.isEmpty()) "NETWORK" else null) }
        }
        listen(r)
    }

    private fun tell(found: ServerSearch.Found) {
        notifyListeners("found", JSObject().put("url", found.url).put("name", found.name).put("phone", found.phone))
    }

    private fun end(r: Running?, code: String? = null) {
        if (r == null || running !== r) return
        running = null
        r.search?.stop()
        try {
            r.listener?.let { nsd?.stopServiceDiscovery(it) }
        } catch (e: IllegalArgumentException) {
            // it never started
        }
        if (code == null) r.call.resolve() else r.call.reject("the search ended", code)
    }

    // ---------- the servers that announce themselves

    private fun listen(r: Running) {
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(type: String) = Unit
            override fun onDiscoveryStopped(type: String) = Unit
            override fun onStartDiscoveryFailed(type: String, error: Int) = Unit
            override fun onStopDiscoveryFailed(type: String, error: Int) = Unit
            override fun onServiceLost(info: NsdServiceInfo) = Unit
            override fun onServiceFound(info: NsdServiceInfo) {
                main.post { if (running === r) resolve(r, info) }
            }
        }
        try {
            nsd?.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, listener)
            r.listener = listener
        } catch (e: RuntimeException) {
            // without it the addresses are still asked
        }
    }

    private fun resolve(r: Running, info: NsdServiceInfo) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            r.toResolve += info
            return resolveNext(r)
        }
        val callback = object : NsdManager.ServiceInfoCallback {
            override fun onServiceInfoCallbackRegistrationFailed(error: Int) = Unit
            override fun onServiceLost() = Unit
            override fun onServiceInfoCallbackUnregistered() = Unit
            override fun onServiceUpdated(resolved: NsdServiceInfo) {
                offer(r, resolved.hostAddresses, resolved.port)
                try {
                    nsd?.unregisterServiceInfoCallback(this)
                } catch (e: IllegalArgumentException) {
                    // already gone
                }
            }
        }
        try {
            nsd?.registerServiceInfoCallback(info, { it.run() }, callback)
        } catch (e: RuntimeException) {
            // the server is gone again
        }
    }

    @Suppress("DEPRECATION") // resolveService and host: the way before Android 14
    private fun resolveNext(r: Running) {
        if (r.resolving || running !== r) return
        val info = r.toResolve.removeFirstOrNull() ?: return
        r.resolving = true
        val done = {
            main.post {
                r.resolving = false
                resolveNext(r)
            }
        }
        nsd?.resolveService(info, object : NsdManager.ResolveListener {
            override fun onResolveFailed(info: NsdServiceInfo, error: Int) {
                done()
            }

            override fun onServiceResolved(resolved: NsdServiceInfo) {
                offer(r, listOfNotNull(resolved.host), resolved.port)
                done()
            }
        })
    }

    // Only private IPv4 addresses, like the ones that are asked: so no server is listed twice.
    private fun offer(r: Running, hosts: List<InetAddress>, port: Int) {
        val host = hosts.firstOrNull { it is Inet4Address && ServerRules.isPrivate(it) }?.hostAddress ?: return
        r.search?.offer(host, port)
    }

    private companion object {
        const val SERVICE = "_fortyfall._tcp" // the name the servers announce (server/mdns.js)
        const val MIN_MS = 5000L
    }
}
