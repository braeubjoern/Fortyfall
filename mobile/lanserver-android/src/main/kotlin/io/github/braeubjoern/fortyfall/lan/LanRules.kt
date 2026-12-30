package io.github.braeubjoern.fortyfall.lan

import java.net.URI
import java.net.URISyntaxException

/** The rules of the network part (mobile/PROTOCOL.md, "The network part"), as pure functions. */
internal object LanRules {
    /** Word for word the Content-Security-Policy of server/http.js. */
    const val CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
        "font-src 'self'; media-src 'self'; connect-src 'self' ws: wss:; frame-src 'none'; frame-ancestors 'none'; " +
        "worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"

    /** The answers of every page and file, as server/http.js gives them. */
    val SECURITY: Map<String, String> = linkedMapOf(
        "Content-Security-Policy" to CSP,
        "X-Content-Type-Options" to "nosniff",
        "X-Frame-Options" to "DENY",
        "Referrer-Policy" to "no-referrer",
    )

    private val PLAIN_PATH = Regex("^/[A-Za-z0-9._\\-/]*$")
    private val HOST = Regex("^(?:\\[([0-9a-fA-F:.]+)]|([A-Za-z0-9.-]+))(?::(\\d{1,5}))?$")
    private val IPV4 = Regex("^\\d{1,3}(\\.\\d{1,3}){3}$")

    private val TYPES = mapOf(
        "html" to "text/html; charset=utf-8", "js" to "application/javascript; charset=utf-8",
        "css" to "text/css; charset=utf-8", "json" to "application/json", "webmanifest" to "application/manifest+json",
        "svg" to "image/svg+xml", "png" to "image/png", "jpg" to "image/jpeg", "webp" to "image/webp",
        "ico" to "image/x-icon", "woff2" to "font/woff2", "mp4" to "video/mp4", "txt" to "text/plain; charset=utf-8",
    )

    /**
     * The name of the file of lan/ for a request target (without query), or null. Only plain names: no escapes,
     * no empty or dot segments, no double slash. Routes map a path to its page first.
     */
    fun fileFor(target: String, routes: Map<String, String>): String? {
        if (!PLAIN_PATH.matches(target) || target.contains("//")) return null
        val name = routes[target] ?: target.substring(1)
        if (name.isEmpty() || name.split("/").any { it.isEmpty() || it.startsWith(".") }) return null
        return name
    }

    fun contentType(name: String): String = TYPES[name.substringAfterLast('.', "")] ?: "application/octet-stream"

    /** The Host header: an address, localhost, or a name ending in .local, with an optional port. */
    fun hostAllowed(host: String?): Boolean {
        if (host.isNullOrEmpty()) return false
        val m = HOST.matchEntire(host) ?: return false
        val name = m.groupValues[1].ifEmpty { m.groupValues[2] }.lowercase()
        return IPV4.matches(name) || name.contains(':') || name == "localhost" || name.endsWith(".local")
    }

    /** RFC 6455: a key of 16 random bytes in base64, and version 13. */
    fun handshakeOk(key: String?, version: String?): Boolean {
        if (version != "13" || key == null) return false
        return try {
            java.util.Base64.getDecoder().decode(key).size == 16
        } catch (e: IllegalArgumentException) {
            false
        }
    }

    /** The Origin of a WebSocket page must be the host and port the phone talks to. */
    fun originAllowed(origin: String?, host: String): Boolean {
        if (origin.isNullOrEmpty()) return false
        val uri = try { URI(origin) } catch (e: URISyntaxException) { return false }
        if (uri.scheme == null || uri.host == null) return false
        val authority = if (uri.port == -1) uri.host else "${uri.host}:${uri.port}"
        return authority.equals(host, ignoreCase = true)
    }
}
