package io.github.braeubjoern.fortyfall.lan

import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.net.ServerSocket
import java.net.Socket
import java.nio.file.Files
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue

class LanServerTest {
    private val bigFile = ByteArray(300_000) { (it % 251).toByte() }
    private val pages = mapOf(
        "big.bin" to bigFile,
        "play.html" to "<html>play</html>".toByteArray(),
        "about.html" to "<html>about</html>".toByteArray(),
        "socket.io/socket.io.js" to "/* js */".toByteArray(),
        "fonts/x.woff2" to ByteArray(10) { it.toByte() },
    )
    private val files = LanFiles { name -> pages[name]?.let { LanFile(it.size.toLong()) { ByteArrayInputStream(it) } } }
    private val routes = mapOf("/play" to "play.html", "/about" to "about.html")
    private val addresses = { listOf("10.0.1.20") }

    private val servers = mutableListOf<LanServer>()

    private inner class Recorder : LanListener {
        val events = LinkedBlockingQueue<String>()
        override fun open(id: String) { events.add("open $id") }
        override fun message(id: String, text: String) { events.add("message $id $text") }
        override fun close(id: String) { events.add("close $id") }
        override fun stopped(reason: LanErrorCode, message: String) { events.add("stopped $reason") }

        fun next(prefix: String, ms: Long = 5000): String {
            val deadline = System.currentTimeMillis() + ms
            while (true) {
                val left = deadline - System.currentTimeMillis()
                val e = events.poll(left.coerceAtLeast(1), TimeUnit.MILLISECONDS) ?: throw AssertionError("no event $prefix")
                if (e.startsWith(prefix)) return e
            }
        }
    }

    private fun server(listener: LanListener = Recorder(), addr: () -> List<String> = addresses) =
        LanServer(files, listener, routes, addr).also { servers += it }

    @AfterEach
    fun stopAll() {
        servers.forEach { it.stop() }
        servers.clear()
    }

    @Test
    fun `start gives the port and the addresses, a second start is refused, stop can be repeated`() {
        val s = server()
        val started = s.start(0)
        assertTrue(started.port > 0)
        assertEquals(listOf("10.0.1.20"), started.addresses)
        assertFailing<IllegalStateException> { s.start(0) }
        s.stop()
        s.stop()
    }

    @Test
    fun `no private address gives NETWORK, a port in use gives PORT`() {
        val none = assertFailing<LanException> { server(addr = { emptyList() }).start(0) }
        assertEquals(LanErrorCode.NETWORK, none.code)
        ServerSocket(0).use { busy ->
            val e = assertFailing<LanException> { server().start(busy.localPort) }
            assertEquals(LanErrorCode.PORT, e.code)
        }
    }

    @Test
    fun `pages and HEAD, with the headers of the server`() {
        val port = server().start(0).port
        val r = rawHttp(port, "GET /play HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!
        assertEquals(200, r.status)
        assertEquals("text/html; charset=utf-8", r.headers["content-type"])
        assertEquals("no-cache", r.headers["cache-control"])
        assertEquals("DENY", r.headers["x-frame-options"])
        assertEquals("nosniff", r.headers["x-content-type-options"])
        assertEquals("no-referrer", r.headers["referrer-policy"])
        assertTrue(r.headers["content-security-policy"]!!.startsWith("default-src 'self'"))
        assertEquals("<html>play</html>", String(r.body))
        val head = rawHttp(port, "HEAD /play HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!
        assertEquals(200, head.status)
        assertEquals(0, head.body.size)
        val font = rawHttp(port, "GET /fonts/x.woff2 HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!
        assertEquals("public, max-age=2592000, immutable", font.headers["cache-control"])
    }

    @Test
    fun `other methods get 405, the root goes to play, unknown files 404`() {
        val port = server().start(0).port
        for (m in listOf("POST", "PUT", "DELETE")) {
            assertEquals(405, rawHttp(port, "$m /play HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!.status, m)
        }
        val root = rawHttp(port, "GET / HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!
        assertEquals(302, root.status)
        assertEquals("/play", root.headers["location"])
        assertEquals(404, rawHttp(port, "GET /nothing.html HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!.status)
        assertEquals(404, rawHttp(port, "GET /index.html HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!.status)
    }

    @Test
    fun `escapes and double slashes never give a file`() {
        val port = server().start(0).port
        for (t in listOf("/../host.js", "/%2e%2e/host.js", "/..%2fhost.js", "/..\\host.js", "/play%00.html", "//host.js", "/css/../../x")) {
            val r = rawHttp(port, "GET $t HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")
            assertTrue(r == null || r.status == 400 || r.status == 404, "$t ${r?.status}")
        }
    }

    @Test
    fun `a foreign or missing Host gets 403 or 400 on files and on ws`() {
        val port = server().start(0).port
        for (host in listOf("example.com", "evil.example.com:80", "localhost.evil.com")) {
            assertEquals(403, rawHttp(port, "GET /play HTTP/1.1\r\nHost: $host\r\nConnection: close\r\n\r\n")!!.status, host)
        }
        assertEquals(400, rawHttp(port, "GET /play HTTP/1.1\r\nConnection: close\r\n\r\n")!!.status)
        assertEquals(200, rawHttp(port, "GET /play HTTP/1.1\r\nHost: localhost:$port\r\nConnection: close\r\n\r\n")!!.status)
        val upgrade = "GET /ws HTTP/1.1\r\nHost: example.com\r\nOrigin: http://example.com\r\nUpgrade: websocket\r\n" +
            "Connection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
        assertEquals(403, rawHttp(port, upgrade)!!.status)
    }

    @Test
    fun `a second request with a foreign Host on the same connection is not served`() {
        val port = server().start(0).port
        java.net.Socket("127.0.0.1", port).use { s ->
            s.soTimeout = 5000
            s.getOutputStream().write("GET /play HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n\r\nGET /play HTTP/1.1\r\nHost: example.com\r\n\r\n".toByteArray())
            val text = String(s.getInputStream().readBytes(), Charsets.ISO_8859_1)
            assertEquals(1, Regex("HTTP/1.1 200").findAll(text).count())
            assertTrue(!text.contains("403"), text.take(200))
        }
    }

    @Test
    fun `WebSocket only on ws, and only from the page's own origin`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        val other = rawHttp(port, "GET /play HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nOrigin: http://127.0.0.1:$port\r\n\r\n")
        assertTrue(other == null || other.status != 101)
        assertEquals(403, WsStatus.handshake(port, origin = null))
        assertEquals(403, WsStatus.handshake(port, origin = "http://example.com"))
        assertEquals(403, WsStatus.handshake(port, origin = "null"))
        WsClient(port).use { assertEquals(101, it.status) }
    }

    @Test
    fun `open, text both ways, and close exactly once when the phone closes`() {
        val listener = Recorder()
        val s = server(listener)
        val port = s.start(0).port
        WsClient(port).use { ws ->
            val open = listener.next("open ")
            val id = open.removePrefix("open ")
            ws.sendText("hello \u00e4\u00f6\u00fc \uD83C\uDFB2")
            assertEquals("message $id hello \u00e4\u00f6\u00fc \uD83C\uDFB2", listener.next("message "))
            s.send(id, "back")
            assertEquals("back", ws.readText())
        }
        assertEquals("close", listener.next("close ").substringBefore(" "))
        Thread.sleep(300)
        assertNull(listener.events.poll(100, TimeUnit.MILLISECONDS)?.takeIf { it.startsWith("close") })
    }

    @Test
    fun `connection ids go on after stop and start, so a late call for an old phone reaches nobody`() {
        val listener = Recorder()
        val s = server(listener)
        val old = WsClient(s.start(0).port).use { listener.next("open ") }
        s.stop()
        listener.events.clear()
        WsClient(s.start(0).port).use { assertTrue(listener.next("open ") != old, "$old came twice") }
    }

    @Test
    fun `a message of 65536 bytes is kept, a binary one or 65537 bytes close the phone`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendText("x".repeat(65536))
            assertTrue(listener.next("message ").length > 65536)
            ws.sendRawFrame(0x82, ByteArray(3))
            assertTrue(ws.closedByServer())
            assertEquals(1003, ws.closeCode)
        }
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendText("x".repeat(65537))
            assertTrue(ws.closedByServer())
            assertEquals(1009, ws.closeCode)
        }
    }

    @Test
    fun `a close from the host and the phone give one close event`() {
        val listener = Recorder()
        val s = server(listener)
        val port = s.start(0).port
        WsClient(port).use { ws ->
            val id = listener.next("open ").removePrefix("open ")
            s.close(id)
            assertNull(ws.readText(), "the close frame of the host")
            ws.sendRawFrame(0x88, ByteArray(0)) // the phone answers the close frame
            assertEquals("close $id", listener.next("close "))
        }
        Thread.sleep(300)
        assertNull(listener.events.poll(100, TimeUnit.MILLISECONDS))
    }

    @Test
    fun `at most 128 open TCP connections, the 129th is closed at once`() {
        val port = server().start(0).port
        val idle = (0 until 128).map { java.net.Socket("127.0.0.1", port) }
        try {
            java.net.Socket("127.0.0.1", port).use { s ->
                s.soTimeout = 3000
                assertEquals(-1, s.getInputStream().read())
            }
        } finally {
            idle.forEach { it.close() }
        }
    }

    @Test
    fun `5000 messages keep their order in both directions`() {
        val listener = Recorder()
        val s = server(listener)
        val port = s.start(0).port
        WsClient(port).use { ws ->
            val id = listener.next("open ").removePrefix("open ")
            for (i in 0 until 5000) ws.sendText("c$i")
            for (i in 0 until 5000) assertEquals("message $id c$i", listener.next("message "))
            var sent = 0
            while (sent < 5000) {
                val batch = minOf(200, 5000 - sent)
                for (i in sent until sent + batch) s.send(id, "s$i")
                for (i in sent until sent + batch) assertEquals("s$i", ws.readText())
                sent += batch
            }
        }
    }

    @Test
    fun `a phone that does not read is closed at the 257th message, the others still get theirs`() {
        val listener = Recorder()
        val s = server(listener)
        val port = s.start(0).port
        WsClient(port).use { reader ->
            val readerId = listener.next("open ").removePrefix("open ")
            WsClient(port).use { idle ->
                val idleId = listener.next("open ").removePrefix("open ")
                // 3000 messages of 16 KiB: more than the socket buffers of a phone that does not read take.
                val big = "x".repeat(16384)
                for (i in 0 until 3000) s.send(idleId, big)
                assertEquals("close $idleId", listener.next("close "), "the 257th closes")
                s.send(readerId, "still here")
                assertEquals("still here", reader.readText())
            }
        }
    }

    @Test
    fun `40 broken handshakes take no place from other phones`() {
        val port = server().start(0).port
        repeat(40) {
            val r = rawHttp(port, "GET /ws HTTP/1.1\r\nHost: {host}\r\nOrigin: http://127.0.0.1:$port\r\nUpgrade: websocket\r\n" +
                "Connection: Upgrade\r\nSec-WebSocket-Key: broken\r\nSec-WebSocket-Version: 13\r\n\r\n")
            assertTrue(r == null || r.status != 101)
        }
        WsClient(port).use { assertEquals(101, it.status) }
    }

    @Test
    fun `the 33rd phone is refused before any message`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        val phones = (0 until 32).map { WsClient(port) }
        try {
            assertEquals(503, WsStatus.handshake(port, origin = "http://127.0.0.1:$port"))
        } finally {
            phones.forEach { it.close() }
        }
    }

    @Test
    fun `stop during traffic ends the phones without close events, and the port is free at once`() {
        val listener = Recorder()
        val s = server(listener)
        val port = s.start(0).port
        val ws = WsClient(port)
        val id = listener.next("open ").removePrefix("open ")
        ws.sendText("before")
        listener.next("message ")
        s.stop()
        Thread.sleep(200)
        val seen = generateSequence { listener.events.poll() }.toList()
        assertTrue(seen.none { it.startsWith("close") }, seen.toString())
        assertTrue(ws.closedByServer())
        ws.close()
        val again = s.start(port).port
        assertEquals(port, again)
        WsClient(port).use { assertEquals(101, it.status) }
        assertNotNull(id)
    }

    @Test
    fun `40 connections at the same time for the last slot give exactly one`() {
        val port = server().start(0).port
        val holders = (0 until 31).map { WsClient(port) }
        val pool = Executors.newFixedThreadPool(40)
        try {
            val go = CountDownLatch(1)
            val futures = (0 until 40).map { pool.submit(Callable { go.await(); WsClient(port) }) }
            go.countDown()
            val clients = futures.map { it.get(15, TimeUnit.SECONDS) }
            try {
                assertEquals(1, clients.count { it.status == 101 })
                assertEquals(39, clients.count { it.status == 503 })
            } finally {
                clients.forEach { it.close() }
            }
        } finally {
            pool.shutdownNow()
            holders.forEach { it.close() }
        }
    }

    @Test
    fun `40 broken handshakes give their slots back, so 32 phones still get in`() {
        val port = server().start(0).port
        repeat(40) {
            rawHttp(port, "GET /ws HTTP/1.1\r\nHost: {host}\r\nOrigin: http://127.0.0.1:$port\r\nUpgrade: websocket\r\n" +
                "Connection: Upgrade\r\nSec-WebSocket-Key: broken\r\nSec-WebSocket-Version: 13\r\n\r\n")
        }
        val phones = (0 until 32).map { WsClient(port) }
        try {
            assertEquals(List(32) { 101 }, phones.map { it.status })
        } finally {
            phones.forEach { it.close() }
        }
    }

    @Test
    fun `a head of 16 KiB is read, one byte more gives 431`() {
        val port = server().start(0).port
        assertEquals(200, rawHttp(port, paddedHead(port, 16384))!!.status)
        assertEquals(431, rawHttp(port, paddedHead(port, 16385))!!.status)
    }

    @Test
    fun `a head that is not complete in 10 seconds is closed without an answer`() {
        val s = LanServer.forTest(files, Recorder(), routes, addresses, 1000, 30_000)
        servers += s
        val port = s.start(0).port
        Socket("127.0.0.1", port).use { sock ->
            sock.soTimeout = 4000
            val out = sock.getOutputStream()
            out.write("GET /play HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n".toByteArray())
            out.flush()
            val began = System.nanoTime()
            var closedAfter = -1L
            while (closedAfter < 0 && System.nanoTime() - began < 4_000_000_000L) {
                try {
                    out.write('x'.code)   // one byte at a time, the head never ends
                    out.flush()
                    Thread.sleep(200)
                } catch (e: IOException) {
                    closedAfter = (System.nanoTime() - began) / 1_000_000
                }
            }
            assertTrue(closedAfter >= 900, "closed too early: $closedAfter ms")
            assertTrue(closedAfter in 900..2500, "closed after $closedAfter ms")
            assertEquals(-1, sock.getInputStream().read(), "no answer before the close")
        }
    }

    @Test
    fun `the process listens on the one port it was given and on no other`() {
        val port = server().start(0).port
        assertEquals(setOf(port), listeningPorts())
    }

    @Test
    fun `1000 requests leave no open channel behind`() {
        val port = server().start(0).port
        rawHttp(port, "GET /play HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")
        val before = socketCount()
        repeat(1000) {
            assertEquals(200, rawHttp(port, "GET /play HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!.status)
        }
        Thread.sleep(500)
        assertTrue(socketCount() <= before, "${socketCount()} sockets open, $before before")
    }

    @Test
    fun `more than 1024 fragments of one message close the phone with 1009`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendRawFrame(0x01, ByteArray(1))
            repeat(1024) { ws.sendRawFrame(0x00, ByteArray(1)) }
            assertTrue(ws.closedByServer())
            assertEquals(1009, ws.closeCode)
        }
    }

    @Test
    fun `a text message that is not UTF-8 closes the phone with 1007`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendRawFrame(0x81, byteArrayOf(0xff.toByte(), 0x41))
            assertTrue(ws.closedByServer())
            assertEquals(1007, ws.closeCode)
        }
    }

    /** A head of exactly [size] bytes: a request line, Host, and many short headers. */
    private fun paddedHead(port: Int, size: Int): String {
        val end = "\r\n"
        val sb = StringBuilder("GET /play HTTP/1.1\r\nHost: 127.0.0.1:$port\r\nConnection: close\r\n")
        var i = 0
        while (size - (sb.length + end.length) > 40) sb.append("X-$i: v\r\n").also { i++ }
        val rest = size - sb.length - end.length
        sb.append("X-Pad: ").append("v".repeat(rest - 9)).append("\r\n").append(end)
        check(sb.length == size)
        return sb.toString()
    }

    private fun socketInodes(): Set<String> = File("/proc/self/fd").listFiles()!!
        .mapNotNull { runCatching { Files.readSymbolicLink(it.toPath()).toString() }.getOrNull() }
        .filter { it.startsWith("socket:[") }
        .map { it.removePrefix("socket:[").removeSuffix("]") }
        .toSet()

    private fun socketCount(): Int = socketInodes().size

    /** The ports this process listens on: the rows of /proc/net/tcp and tcp6 in state 0A (LISTEN) with its inodes. */
    private fun listeningPorts(): Set<Int> {
        val inodes = socketInodes()
        return listOf("/proc/net/tcp", "/proc/net/tcp6").flatMap { File(it).readLines().drop(1) }.mapNotNull { line ->
            val f = line.trim().split(Regex("\\s+"))
            if (f[3] == "0A" && f[9] in inodes) f[1].substringAfter(':').toInt(16) else null
        }.toSet()
    }

    @Test
    fun `a file of more parts than one is sent whole`() {
        val port = server().start(0).port
        val r = rawHttp(port, "GET /big.bin HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!
        assertEquals(200, r.status)
        assertEquals("300000", r.headers["content-length"])
        assertTrue(r.body.contentEquals(bigFile), "the body of ${r.body.size} bytes differs")
    }

    @Test
    fun `header names are read whatever their case, and a head that ends at once gets no answer`() {
        val port = server().start(0).port
        assertEquals(200, rawHttp(port, "GET /play HTTP/1.1\r\nhost: {host}\r\nconnection: close\r\n\r\n")!!.status)
        Socket("127.0.0.1", port).use { s ->
            s.soTimeout = 5000
            s.getOutputStream().write("GET /play HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n".toByteArray())
            s.shutdownOutput()
            assertEquals(-1, s.getInputStream().read(), "no answer to an incomplete head")
        }
    }

    @Test
    fun `a broken handshake gets 400 for its key or its version`() {
        val port = server().start(0).port
        val head = "GET /ws HTTP/1.1\r\nHost: 127.0.0.1:$port\r\nOrigin: http://127.0.0.1:$port\r\nUpgrade: websocket\r\n" +
            "Connection: Upgrade\r\n"
        assertEquals(400, rawHttp(port, head + "Sec-WebSocket-Key: broken\r\nSec-WebSocket-Version: 13\r\n\r\n")!!.status)
        assertEquals(400, rawHttp(port, head + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 12\r\n\r\n")!!.status)
    }

    @Test
    fun `an unmasked frame or a control frame over 125 bytes closes the phone with 1002`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendRawFrame(0x89, ByteArray(126))
            assertTrue(ws.closedByServer())
            assertEquals(1002, ws.closeCode)
        }
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendUnmasked(0x81, "hi".toByteArray())
            assertTrue(ws.closedByServer())
            assertEquals(1002, ws.closeCode)
        }
    }

    @Test
    fun `fragments of one message count together, 65537 bytes in two frames give 1009`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendRawFrame(0x01, ByteArray(65000))
            ws.sendRawFrame(0x80, ByteArray(537))
            assertTrue(ws.closedByServer())
            assertEquals(1009, ws.closeCode)
        }
    }

    @Test
    fun `a frame that comes one byte at a time is checked the same way`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendFrameBytewise(0x81, ByteArray(65537) { 'x'.code.toByte() })
            assertTrue(ws.closedByServer())
            assertEquals(1009, ws.closeCode)
        }
    }

    @Test
    fun `Netty runs without sun Unsafe exactly when the build asks for it`() {
        val port = server().start(0).port
        assertEquals(200, rawHttp(port, "GET /play HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")!!.status)
        val noUnsafe = System.getProperty("io.netty.noUnsafe") == "true"
        assertEquals(!noUnsafe, io.netty.util.internal.PlatformDependent.hasUnsafe())
    }

    @Test
    fun `stop ends every thread of the server`() {
        val s = server()
        s.start(0)
        s.stop()
        val alive = Thread.getAllStackTraces().keys.filter { it.name.startsWith("lanserver") && it.isAlive }
        assertTrue(alive.isEmpty(), "still running: ${alive.map { it.name }}")
    }

    private fun lanThreadsAlive(): List<String> =
        Thread.getAllStackTraces().keys.filter { it.name.startsWith("lanserver") && it.isAlive }.map { it.name }

    @Test
    fun `stop and start inside a listener callback on the same port work`() {
        val port = ServerSocket(0).use { it.localPort }
        val result = LinkedBlockingQueue<Any>()
        lateinit var s: LanServer
        s = server(object : LanListener {
            var done = false
            override fun open(id: String) {
                if (done) return
                done = true
                s.stop()
                result.add(try { s.start(port).port } catch (e: Throwable) { e })
            }
        })
        s.start(port)
        WsClient(port).use { assertEquals(101, it.status) }
        assertEquals(port, result.poll(10, TimeUnit.SECONDS))
    }

    @Test
    fun `when the server ends by itself every phone is closed first, then stopped comes, and nothing after it`() {
        val listener = Recorder()
        val s = server(listener)
        val port = s.start(0).port
        WsClient(port).use { a -> WsClient(port).use { b ->
            listener.next("open ")
            listener.next("open ")
            s.killServerSocketForTest()
            val after = mutableListOf<String>()
            while (true) {
                val e = listener.events.poll(5, TimeUnit.SECONDS) ?: break
                after += e
                if (e.startsWith("stopped")) break
            }
            assertEquals(listOf("close", "close", "stopped"), after.map { it.substringBefore(' ') })
            assertNull(listener.events.poll(300, TimeUnit.MILLISECONDS))
        } }
    }

    @Test
    fun `stop on an interrupted thread waits, cleans up, and sets the interrupt flag again`() {
        val s = server()
        val port = s.start(0).port
        Thread.currentThread().interrupt()
        try {
            s.stop()
        } finally {
            assertTrue(Thread.interrupted(), "the interrupt flag is set again")
        }
        assertTrue(lanThreadsAlive().isEmpty(), "still running: ${lanThreadsAlive()}")
        ServerSocket(port).close()
    }

    @Test
    fun `start and stop from two threads, 200 rounds on one port, never give PORT and leave no thread`() {
        val s = server()
        val port = ServerSocket(0).use { it.localPort }
        val errors = ConcurrentLinkedQueue<Throwable>()
        val starter = Thread { repeat(200) { try { s.start(port); s.stop() } catch (t: Throwable) { errors.add(t) } } }
        val stopper = Thread { repeat(200) { try { s.stop() } catch (t: Throwable) { errors.add(t) } } }
        starter.start()
        stopper.start()
        starter.join()
        stopper.join()
        assertTrue(errors.isEmpty(), errors.firstOrNull()?.toString() ?: "")
        s.stop()
        assertTrue(lanThreadsAlive().isEmpty(), "still running: ${lanThreadsAlive()}")
    }

    @Test
    fun `a port in use gives PORT and leaves no thread behind`() {
        ServerSocket(0).use { busy ->
            val e = assertFailing<LanException> { server().start(busy.localPort) }
            assertEquals(LanErrorCode.PORT, e.code)
        }
        assertTrue(lanThreadsAlive().isEmpty(), "still running: ${lanThreadsAlive()}")
    }

    @Test
    fun `pongs that nobody reads do not pile up`() {
        val listener = Recorder()
        val port = server(listener).start(0).port
        WsClient(port).use { ws ->
            listener.next("open ")
            ws.sendRawFrames(0x89, ByteArray(125), 300_000)
            val answered = ws.countPongsUntilIdle()
            assertTrue(answered < 270_000, "$answered pongs for 300000 pings")
        }
    }

    @Test
    fun `a phone that sends faster than the listener is not read further until the listener catches up`() {
        val gate = CountDownLatch(1)
        val delivered = LinkedBlockingQueue<String>()
        val port = server(object : LanListener {
            override fun message(id: String, text: String) {
                gate.await()
                delivered.add(text)
            }
        }).start(0).port
        val count = 400
        WsClient(port).use { ws ->
            val sender = Thread { for (i in 0 until count) ws.sendText("$i " + "m".repeat(65000)) }
            sender.start()
            sender.join(2000)
            assertTrue(sender.isAlive, "the phone was read without limit while the listener waited")
            gate.countDown()
            sender.join(30_000)
            assertFalse(sender.isAlive)
            for (i in 0 until count) assertTrue(delivered.poll(30, TimeUnit.SECONDS)!!.startsWith("$i "), "message $i")
        }
    }

    @Test
    fun `files that are open when the server stops during a download are closed`() {
        val opened = AtomicInteger()
        val closed = AtomicInteger()
        val huge = ByteArray(8_000_000)
        val files = LanFiles { name ->
            if (name != "huge.bin") null else LanFile(huge.size.toLong()) {
                opened.incrementAndGet()
                object : ByteArrayInputStream(huge) {
                    override fun close() {
                        super.close()
                        closed.incrementAndGet()
                    }
                }
            }
        }
        val s = LanServer.forTest(files, Recorder(), mapOf("/huge" to "huge.bin"), addresses, 10_000, 30_000).also { servers += it }
        val port = s.start(0).port
        Socket("127.0.0.1", port).use { sock ->
            sock.soTimeout = 5000
            sock.getOutputStream().write("GET /huge HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n\r\n".toByteArray())
            sock.getInputStream().readNBytes(1000)
            s.stop()
        }
        assertTrue(opened.get() >= 1, "the download did not start")
        assertEquals(opened.get(), closed.get())
    }

    @Test
    fun `a phone that does not take its answer is closed after the stall time`() {
        val huge = ByteArray(8_000_000)
        val files = LanFiles { name -> if (name == "huge.bin") LanFile(huge.size.toLong()) { ByteArrayInputStream(huge) } else null }
        val s = LanServer.forTest(files, Recorder(), mapOf("/huge" to "huge.bin"), addresses, 10_000, 1_000).also { servers += it }
        val port = s.start(0).port
        Socket("127.0.0.1", port).use { sock ->
            sock.soTimeout = 10_000
            sock.getOutputStream().write("GET /huge HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n\r\n".toByteArray())
            Thread.sleep(3000)
            val rest = try {
                sock.getInputStream().readAllBytes()
            } catch (e: java.net.SocketException) {
                ByteArray(0)
            }
            assertTrue(rest.size < huge.size, "the server kept the answer open: read ${rest.size} bytes")
        }
    }
}

/** The status of a WebSocket handshake that the server answers (not 101). */
internal object WsStatus {
    fun handshake(port: Int, origin: String?): Int {
        val originLine = if (origin == null) "" else "Origin: $origin\r\n"
        return rawHttp(
            port,
            "GET /ws HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n${originLine}Upgrade: websocket\r\nConnection: Upgrade\r\n" +
                "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
        )?.status ?: -1
    }
}
