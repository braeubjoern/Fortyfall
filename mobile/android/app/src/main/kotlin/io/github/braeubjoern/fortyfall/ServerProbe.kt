package io.github.braeubjoern.fortyfall

import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.SSLException

// Looks at a server before its page is shown: does it answer, is it Fortyfall, and which pages does it have. Blocks,
// so it runs on its own thread. No cookies, no redirects but the one from http to https, no more than 256 KB.
internal class ServerProbe {
    enum class Failure { UNREACHABLE, CERT, NOT_FORTYFALL }

    class Refused(val failure: Failure) : Exception(failure.name)

    class Found(val origin: String, val full: Boolean)

    private class Answer(val status: Int, val type: String?, val location: String?, val body: String)

    @Volatile private var cancelled = false
    @Volatile private var connection: HttpURLConnection? = null

    // The thread that waits for the server ends soon after this, with a Refused that nobody reads.
    fun cancel() {
        cancelled = true
        connection?.disconnect()
    }

    fun run(origin: String, redirect: (String, String?) -> String? = ServerRules::secureRedirect): Found {
        var at = origin
        var page = get(at + ServerRules.DEFAULT_PAGE, MAX_PAGE, PAGE_MS)
        if (page.status in 300..399) {
            at = redirect(at, page.location) ?: throw Refused(Failure.NOT_FORTYFALL)
            page = get(at + ServerRules.DEFAULT_PAGE, MAX_PAGE, PAGE_MS)
        }
        if (!ServerRules.isFortyfall(page.status, page.type, page.body)) throw Refused(Failure.NOT_FORTYFALL)
        // A phone that hosts has no /healthz: then there is only the own seat.
        val full = try {
            get("$at/healthz", MAX_HEALTH, HEALTH_MS).let { ServerRules.isFullServer(it.status, it.body) }
        } catch (e: Refused) {
            false
        }
        return Found(at, full)
    }

    // For the search (ServerSearch): the game at this address, null when there is none.
    fun look(origin: String): ServerSearch.Found? = try {
        val health = get("$origin/healthz", MAX_HEALTH, HEALTH_MS)
        if (ServerRules.isFullServer(health.status, health.body)) {
            ServerSearch.Found(origin, ServerRules.nameOf(health.body), false)
        } else {
            val page = get(origin + ServerRules.DEFAULT_PAGE, MAX_PAGE, HEALTH_MS)
            if (ServerRules.isFortyfall(page.status, page.type, page.body)) ServerSearch.Found(origin, null, true) else null
        }
    } catch (e: Refused) {
        null
    }

    private fun get(url: String, max: Int, timeout: Int): Answer {
        val end = System.nanoTime() + timeout * 1_000_000L
        val c = try {
            URL(url).openConnection() as HttpURLConnection
        } catch (e: IOException) {
            throw Refused(Failure.UNREACHABLE)
        }
        connection = c
        try {
            if (cancelled) throw Refused(Failure.UNREACHABLE)
            c.instanceFollowRedirects = false
            c.useCaches = false
            c.connectTimeout = timeout
            c.readTimeout = timeout
            c.setRequestProperty("User-Agent", "FortyfallApp/1")
            c.setRequestProperty("Connection", "close")
            val status = c.responseCode
            val body = if (status == 200) c.inputStream.use { read(it, max, end) } else ""
            return Answer(status, c.contentType, c.getHeaderField("Location"), body)
        } catch (e: SSLException) {
            throw Refused(Failure.CERT)
        } catch (e: IOException) {
            throw Refused(Failure.UNREACHABLE)
        } catch (e: RuntimeException) { // broken answers and a disconnect from another thread
            throw Refused(Failure.UNREACHABLE)
        } finally {
            c.disconnect()
            connection = null
        }
    }

    // The first bytes only: a server that never stops sending is cut off, by size and by time.
    private fun read(input: InputStream, max: Int, end: Long): String {
        val bytes = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (bytes.size() < max) {
            if (cancelled || System.nanoTime() > end) throw IOException("too slow")
            val n = input.read(buffer, 0, minOf(buffer.size, max - bytes.size()))
            if (n < 0) break
            bytes.write(buffer, 0, n)
        }
        return bytes.toString("UTF-8")
    }

    private companion object {
        const val MAX_PAGE = 256 * 1024
        const val MAX_HEALTH = 4 * 1024
        const val PAGE_MS = 8000
        const val HEALTH_MS = 2500
    }
}
