package io.github.braeubjoern.fortyfall

import java.net.Inet4Address
import java.net.InetAddress

// The limits of ServerView, without Android classes, so that the unit tests can check them. The page comes from a
// server the app does not control: everything here refuses what it does not know. The rules for http are the ones
// of shell/address.js, checked again here. On top of that loopback is refused: the app's own pages are
// at localhost, and a page from there would share their storage.
internal object ServerRules {
    enum class Nav { LOAD, BROWSER, MENU, LEAVE, DROP }

    const val MENU_URL = "fortyfall-app://menu"
    const val LEAVE_URL = "fortyfall-app://leave" // the main menu at the end of a game
    const val DEFAULT_PAGE = "/play"
    private const val PLAY = "seat"
    private val PAGES = mapOf("/play" to PLAY, "/dash" to "dashboard", "/admin" to "settings")

    private val URL = Regex(
        """^(https?)://(\[[0-9a-f:.]+]|[a-z0-9._-]+)(?::([0-9]{1,5}))?([/?#][^\u0000-\u0020\u007f]*)?$""",
        RegexOption.IGNORE_CASE,
    )
    private val IPV4 = Regex("""^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$""")
    // A browser reads a host as an IPv4 address when its last part is a number, also in short, octal and hex forms.
    private val NUMBER = Regex("^([0-9]+|0x[0-9a-f]*)$")

    private class Target(val scheme: String, val host: String, port: Int?, val rest: String) {
        val origin = "$scheme://$host" + if (port == null || port == defaultPort(scheme)) "" else ":$port"
        val path get() = rest.substringBefore('#').substringBefore('?').ifEmpty { "/" }
        val query get() = rest.substringBefore('#').let { if ('?' in it) "?" + it.substringAfter('?') else "" }
        private fun defaultPort(scheme: String) = if (scheme == "https") 443 else 80
    }

    // The address to open, with the page the shell asked for (or /play), or null when it is refused.
    fun check(url: String): String? {
        val t = parse(url) ?: return null
        return t.origin + if (t.path in PAGES) t.path + t.query else DEFAULT_PAGE
    }

    // scheme://host[:port] of an address that is allowed, else null.
    fun origin(url: String): String? = parse(url)?.origin

    fun host(url: String): String? = parse(url)?.host

    // Hosts of the own network by their name alone: Android 17 asks before the app may reach them.
    fun isLocal(url: String): Boolean = parse(url)?.let { isLocalHost(it.host) } == true

    // A public name can lead to a private address (a reverse proxy at home).
    fun isPrivate(address: InetAddress): Boolean = if (address is Inet4Address) {
        isPrivateIpv4(address.address.map { it.toInt() and 0xff })
    } else {
        address.isLinkLocalAddress || (address.address[0].toInt() and 0xfe) == 0xfc
    }

    // Where a main page or a frame may go. Links to other servers open in the browser, and only after a tap.
    fun navigation(url: String, origin: String, mainFrame: Boolean, tapped: Boolean): Nav {
        if (mainFrame && (url == MENU_URL || url.startsWith("$MENU_URL?"))) return Nav.MENU
        if (mainFrame && url == LEAVE_URL) return Nav.LEAVE
        val to = origin(url) ?: return Nav.DROP
        return when {
            to == origin -> Nav.LOAD
            mainFrame && tapped -> Nav.BROWSER
            else -> Nav.DROP
        }
    }

    // Whether the web view may send this request. A main page only to its own origin: this also catches forms, which
    // Android does not show to navigation(). data: never leaves the page.
    fun mayRequest(url: String, origin: String, mainFrame: Boolean): Boolean = when {
        mainFrame -> origin(url) == origin
        url.startsWith("data:", ignoreCase = true) -> true
        else -> parse(url) != null
    }

    // The new origin when a server sends its http visitors to https on the same host, else null.
    fun secureRedirect(from: String, location: String?): String? {
        val a = parse(from) ?: return null
        val b = parse(location ?: return null) ?: return null
        return b.origin.takeIf { a.scheme == "http" && b.scheme == "https" && a.host == b.host }
    }

    fun isFortyfall(status: Int, contentType: String?, body: String): Boolean = status == 200 &&
        contentType.orEmpty().trim().startsWith("text/html", ignoreCase = true) &&
        body.contains("<title>Fortyfall")

    // The id of the server software; it kept its first name (server/http.js).
    fun isFullServer(status: Int, body: String): Boolean =
        status == 200 && Regex(""""app"\s*:\s*"vibelife"""").containsMatchIn(body)

    // The name a server gives itself in /healthz, null without one.
    fun nameOf(body: String): String? = Regex(""""name"\s*:\s*"([^"\\]{1,60})""").find(body)?.groupValues?.get(1)

    // The menu entry of the page that is shown, null for other pages (/about).
    fun entryOf(url: String?): String? = PAGES[url?.let(::parse)?.path]

    fun pageOf(entry: String): String? = PAGES.entries.find { it.value == entry }?.key

    private fun parse(url: String): Target? {
        val m = URL.matchEntire(url) ?: return null
        val (scheme, host, port, rest) = m.destructured
        val name = host.lowercase()
        val number = if (port.isEmpty()) null else port.toInt()
        if (number != null && number !in 1..65535) return null
        if (!isHost(name) || isLoopback(name)) return null
        if (scheme.lowercase() == "http" && !isLocalHost(name)) return null
        return Target(scheme.lowercase(), name, number, rest)
    }

    private fun isHost(host: String): Boolean {
        if (host.startsWith("[")) return ipv6(host) != null
        val labels = host.split('.')
        if (labels.any { it.isEmpty() }) return false
        return !NUMBER.matches(labels.last()) || ipv4(host) != null
    }

    private fun isLoopback(host: String): Boolean {
        ipv4(host)?.let { return it[0] == 127 || it[0] == 0 }
        if (host.startsWith("[")) return ipv6(host)!!.let { it.isLoopbackAddress || it.isAnyLocalAddress }
        return host == "localhost" || host.endsWith(".localhost") || host == "ip6-localhost" || host == "ip6-loopback"
    }

    private fun isLocalHost(host: String): Boolean {
        ipv4(host)?.let { return isPrivateIpv4(it) }
        if (host.startsWith("[")) return isPrivate(ipv6(host)!!)
        return host.endsWith(".local") || '.' !in host
    }

    private fun isPrivateIpv4(ip: List<Int>): Boolean {
        val (a, b) = ip
        return a == 10 || (a == 192 && b == 168) || (a == 172 && b in 16..31) || (a == 169 && b == 254) ||
            (a == 100 && b in 64..127)
    }

    private fun ipv4(host: String): List<Int>? =
        IPV4.matchEntire(host)?.groupValues?.drop(1)?.map { it.toInt() }?.takeIf { ip -> ip.all { it <= 255 } }

    // Only literals come here, so nothing is looked up. An IPv4 address written as IPv6 is refused.
    private fun ipv6(host: String): InetAddress? = try {
        InetAddress.getByName(host).takeIf { ':' in host && it !is Inet4Address }
    } catch (e: java.net.UnknownHostException) {
        null
    }
}

// The way out of a page that keeps the back button for itself: the third press within three seconds asks to leave.
internal class BackPresses {
    private val times = ArrayDeque<Long>()

    fun insists(now: Long): Boolean {
        times.addLast(now)
        while (now - times.first() > WINDOW_MS) times.removeFirst()
        if (times.size < COUNT) return false
        times.clear()
        return true
    }

    private companion object {
        const val WINDOW_MS = 3000L
        const val COUNT = 3
    }
}

// A page that crashed is loaded again once; the second crash within a minute closes it.
internal class CrashGuard {
    private var last: Long? = null

    fun mayReload(now: Long): Boolean {
        val again = last?.let { now - it < 60_000 } == true
        last = now
        return !again
    }
}
