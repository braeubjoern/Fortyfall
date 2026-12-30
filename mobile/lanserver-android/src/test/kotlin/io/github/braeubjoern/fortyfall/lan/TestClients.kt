package io.github.braeubjoern.fortyfall.lan

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.Socket
import java.security.SecureRandom
import java.util.Base64

// Raw HTTP and WebSocket clients for the tests: they send what a phone would, and what a broken phone would.

internal class RawResponse(val status: Int, val headers: Map<String, String>, val body: ByteArray)

internal fun rawHttp(port: Int, request: String, host: String = "127.0.0.1:$port"): RawResponse? {
    Socket("127.0.0.1", port).use { s ->
        s.soTimeout = 5000
        s.getOutputStream().write(request.replace("{host}", host).toByteArray())
        s.getOutputStream().flush()
        val bytes = try { s.getInputStream().readBytes() } catch (e: java.net.SocketException) { return null }
        if (bytes.isEmpty()) return null
        val end = indexOf(bytes, "\r\n\r\n".toByteArray())
        if (end < 0) return null
        val lines = String(bytes, 0, end, Charsets.ISO_8859_1).split("\r\n")
        val status = lines[0].split(" ")[1].toInt()
        val headers = lines.drop(1).associate { it.substringBefore(":").lowercase() to it.substringAfter(":").trim() }
        return RawResponse(status, headers, bytes.copyOfRange(end + 4, bytes.size))
    }
}

internal fun indexOf(hay: ByteArray, needle: ByteArray): Int {
    outer@ for (i in 0..hay.size - needle.size) {
        for (j in needle.indices) if (hay[i + j] != needle[j]) continue@outer
        return i
    }
    return -1
}

internal class WsClient(port: Int, origin: String? = "http://127.0.0.1:$port", host: String = "127.0.0.1:$port") : AutoCloseable {
    val socket = Socket("127.0.0.1", port).apply { soTimeout = 8000 }
    private val input: InputStream = socket.getInputStream()
    private val out = socket.getOutputStream()
    val status: Int

    init {
        val key = Base64.getEncoder().encodeToString(ByteArray(16).also { SecureRandom().nextBytes(it) })
        val sb = StringBuilder("GET /ws HTTP/1.1\r\nHost: $host\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n")
        sb.append("Sec-WebSocket-Key: $key\r\nSec-WebSocket-Version: 13\r\n")
        if (origin != null) sb.append("Origin: $origin\r\n")
        sb.append("\r\n")
        out.write(sb.toString().toByteArray())
        out.flush()
        val head = readHead()
        status = head.substringBefore("\r\n").split(" ")[1].toInt()
    }

    private fun readHead(): String {
        val buf = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b < 0) break
            buf.write(b)
            val a = buf.toByteArray()
            if (a.size >= 4 && a[a.size - 4] == '\r'.code.toByte() && a[a.size - 3] == '\n'.code.toByte() &&
                a[a.size - 2] == '\r'.code.toByte() && a[a.size - 1] == '\n'.code.toByte()
            ) break
        }
        return buf.toString(Charsets.ISO_8859_1.name())
    }

    fun sendText(text: String) = sendFrame(0x81, text.toByteArray(Charsets.UTF_8))

    fun sendRawFrame(first: Int, payload: ByteArray) = sendFrame(first, payload)

    private fun sendFrame(first: Int, payload: ByteArray) {
        out.write(frameBytes(first, payload))
        out.flush()
    }

    /** The bytes of a masked frame, as a phone sends them. */
    private fun frameBytes(first: Int, payload: ByteArray): ByteArray {
        val mask = ByteArray(4).also { SecureRandom().nextBytes(it) }
        val o = ByteArrayOutputStream()
        o.write(first)
        val n = payload.size
        when {
            n < 126 -> o.write(0x80 or n)
            n <= 65535 -> { o.write(0x80 or 126); o.write(n shr 8); o.write(n and 0xff) }
            else -> { o.write(0x80 or 127); repeat(4) { o.write(0) }; o.write(n ushr 24); o.write((n shr 16) and 0xff); o.write((n shr 8) and 0xff); o.write(n and 0xff) }
        }
        o.write(mask)
        payload.forEachIndexed { i, b -> o.write(b.toInt() xor mask[i % 4].toInt()) }
        return o.toByteArray()
    }

    /** A frame that comes one byte at a time. Stops at the first byte the server does not take. */
    fun sendFrameBytewise(first: Int, payload: ByteArray) {
        for (b in frameBytes(first, payload)) {
            try {
                out.write(b.toInt())
                out.flush()
            } catch (e: java.io.IOException) {
                return
            }
        }
    }

    /** The same frame [count] times, in one write: for many pings without reading the answers. */
    fun sendRawFrames(first: Int, payload: ByteArray, count: Int) {
        val one = frameBytes(first, payload)
        val all = ByteArray(one.size * count)
        for (i in 0 until count) one.copyInto(all, i * one.size)
        out.write(all)
        out.flush()
    }

    /** The pongs the server sends until it is quiet for a second. */
    fun countPongsUntilIdle(): Int {
        socket.soTimeout = 1000
        var pongs = 0
        try {
            while (true) {
                val b0 = input.read()
                if (b0 < 0) break
                val b1 = input.read()
                if (b1 < 0) break
                var len = (b1 and 0x7f).toLong()
                if (len == 126L) len = ((input.read() shl 8) or input.read()).toLong()
                if (len == 127L) { len = 0; repeat(8) { len = (len shl 8) or input.read().toLong() } }
                input.readNBytes(len.toInt())
                if ((b0 and 0x0f) == 10) pongs++
            }
        } catch (e: java.net.SocketTimeoutException) {
            // quiet: the count is complete
        } catch (e: java.net.SocketException) {
            // the server closed
        }
        return pongs
    }

    /** A frame without a mask, which a phone must not send. Only for payloads under 126 bytes. */
    fun sendUnmasked(first: Int, payload: ByteArray) {
        out.write(byteArrayOf(first.toByte(), payload.size.toByte()) + payload)
        out.flush()
    }

    /** The next text message from the server, or null when the connection ended. */
    fun readText(): String? {
        while (true) {
            val b0 = input.read()
            if (b0 < 0) return null
            val b1 = input.read()
            var len = (b1 and 0x7f).toLong()
            if (len == 126L) len = ((input.read() shl 8) or input.read()).toLong()
            if (len == 127L) { len = 0; repeat(8) { len = (len shl 8) or input.read().toLong() } }
            val payload = input.readNBytes(len.toInt())
            when (b0 and 0x0f) {
                1 -> return String(payload, Charsets.UTF_8)
                8 -> return null
                else -> {}
            }
        }
    }

    /** The status code of the close frame the server sent, or null when it sent none. */
    var closeCode: Int? = null
        private set

    /**
     * True when the server has closed the connection (end of stream or reset) without a message. A close frame
     * is answered, as a phone does, and its status code is kept in [closeCode].
     */
    fun closedByServer(): Boolean = try {
        var result: Boolean? = null
        while (result == null) {
            val b0 = input.read()
            if (b0 < 0) { result = true; break }
            val b1 = input.read()
            if (b1 < 0) { result = true; break }
            var len = (b1 and 0x7f).toLong()
            if (len == 126L) len = ((input.read() shl 8) or input.read()).toLong()
            if (len == 127L) { len = 0; repeat(8) { len = (len shl 8) or input.read().toLong() } }
            val payload = input.readNBytes(len.toInt())
            when (b0 and 0x0f) {
                8 -> {
                    closeCode = if (payload.size >= 2) ((payload[0].toInt() and 0xff) shl 8) or (payload[1].toInt() and 0xff) else 1005
                    sendFrame(0x88, ByteArray(0))
                }
                else -> result = false
            }
        }
        result ?: false
    } catch (e: java.net.SocketException) {
        true
    } catch (e: java.net.SocketTimeoutException) {
        false
    }

    override fun close() {
        try { socket.close() } catch (_: Exception) {}
    }
}

/** The exception that [block] throws; the test fails when it throws none. */
internal inline fun <reified T : Throwable> assertFailing(noinline block: () -> Unit): T =
    org.junit.jupiter.api.Assertions.assertThrows(T::class.java, block)
