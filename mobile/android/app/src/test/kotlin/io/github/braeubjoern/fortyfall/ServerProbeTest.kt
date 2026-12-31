package io.github.braeubjoern.fortyfall

import io.github.braeubjoern.fortyfall.ServerProbe.Failure
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class ServerProbeTest {
    private val page = answer("200 OK", "text/html; charset=UTF-8", "<!doctype html>\n<title>Fortyfall</title>")
    private val health = answer("200 OK", "application/json", """{"ok":true,"app":"fortyfall"}""")
    private val missing = answer("404 Not Found", "text/plain", "no")

    private fun answer(status: String, type: String, body: String, more: String = "") =
        "HTTP/1.1 $status\r\nContent-Type: $type\r\nContent-Length: ${body.toByteArray().size}\r\n${more}Connection: close\r\n\r\n$body"

    // A small server on this computer: the answer by path. The probe itself does not check addresses, open() does.
    private fun serve(answers: Map<String, String>, test: (String, List<String>) -> Unit) {
        val requests = CopyOnWriteArrayList<String>()
        ServerSocket(0, 10, InetAddress.getByName("127.0.0.1")).use { server ->
            thread(isDaemon = true) {
                while (!server.isClosed) {
                    val socket = try { server.accept() } catch (e: java.io.IOException) { break }
                    thread(isDaemon = true) { reply(socket, answers, requests) }
                }
            }
            test("http://127.0.0.1:${server.localPort}", requests)
        }
    }

    private fun reply(socket: Socket, answers: Map<String, String>, requests: MutableList<String>) = socket.use {
        val lines = generateSequence(it.getInputStream().bufferedReader()::readLine).takeWhile { l -> l.isNotEmpty() }.toList()
        val path = lines.first().split(' ')[1]
        requests += path
        val text = answers[path] ?: missing
        if (text == SILENT) Thread.sleep(20_000)
        it.getOutputStream().apply { write(text.toByteArray()); flush() }
    }

    private fun refused(failure: Failure, run: () -> Unit) = try {
        run()
        fail("not refused")
    } catch (e: ServerProbe.Refused) {
        assertEquals(failure, e.failure)
    }

    @Test
    fun aServerAndAHostingPhone() {
        serve(mapOf("/play" to page, "/healthz" to health)) { origin, _ ->
            val found = ServerProbe().run(origin)
            assertEquals(origin, found.origin)
            assertEquals(true, found.full)
        }
        serve(mapOf("/play" to page)) { origin, _ -> assertEquals(false, ServerProbe().run(origin).full) }
    }

    @Test
    fun theSearchFindsAServerAndAHostingPhoneOnce() {
        fun search(origin: String): List<ServerSearch.Found> {
            val found = CopyOnWriteArrayList<ServerSearch.Found>()
            val port = origin.substringAfterLast(':').toInt()
            ServerSearch { found += it }.apply { offer("127.0.0.1", port) }.run(listOf("127.0.0.1" to port, "127.0.0.1" to 1), 300)
            return found
        }
        val named = answer("200 OK", "application/json", "{\"ok\":true,\"app\":\"fortyfall\",\"name\":\"table.local\"}")
        serve(mapOf("/play" to page, "/healthz" to named)) { origin, _ ->
            val one = search(origin).single()
            assertEquals(listOf(origin, "table.local", false), listOf(one.url, one.name, one.phone))
        }
        serve(mapOf("/play" to page)) { origin, _ ->
            val one = search(origin).single()
            assertEquals(listOf(origin, null, true), listOf(one.url, one.name, one.phone))
        }
        serve(mapOf("/play" to answer("200 OK", "text/html", "<title>Router</title>"))) { origin, _ -> assertTrue(search(origin).isEmpty()) }
    }

    @Test
    fun aStoppedSearchEndsAtOnce() {
        val search = ServerSearch { fail("found") }
        thread { Thread.sleep(200); search.stop() }
        val start = System.nanoTime()
        search.run(ServerSearch.targets(listOf("192.0.2.1"), (3000..3009).toList()), 20_000)
        assertTrue((System.nanoTime() - start) / 1_000_000 < 5000)
    }

    @Test
    fun theSearchAsksTheAddressesBesideTheOwnOnes() {
        val targets = ServerSearch.targets(listOf("192.168.1.5", "192.168.1.6", "10.0.0.1"), listOf(3000, 3001))
        assertEquals(2 * (252 + 253), targets.size)
        assertEquals("192.168.1.1" to 3000, targets.first())
        assertTrue(targets.none { it.first == "192.168.1.5" || it.first == "10.0.0.1" })
        assertTrue(targets.take(505).all { it.second == 3000 })
    }

    @Test
    fun anotherServerIsRefused() {
        serve(mapOf("/play" to answer("200 OK", "text/html", "<title>Router</title>"))) { origin, _ ->
            refused(Failure.NOT_FORTYFALL) { ServerProbe().run(origin) }
        }
        serve(emptyMap()) { origin, _ -> refused(Failure.NOT_FORTYFALL) { ServerProbe().run(origin) } }
        serve(mapOf("/play" to answer("401 Unauthorized", "text/html", "x", "WWW-Authenticate: Basic realm=\"x\"\r\n"))) { origin, _ ->
            refused(Failure.NOT_FORTYFALL) { ServerProbe().run(origin) }
        }
    }

    @Test
    fun onlyTheFirstPartOfAPageIsRead() {
        serve(mapOf("/play" to answer("200 OK", "text/html", " ".repeat(256 * 1024) + "<title>Fortyfall"))) { origin, _ ->
            refused(Failure.NOT_FORTYFALL) { ServerProbe().run(origin) }
        }
    }

    @Test
    fun aRedirectIsFollowedOnceAndOnlyWhenTheRulesAllowIt() {
        val away = answer("302 Found", "text/html", "", "Location: /other\r\n")
        serve(mapOf("/play" to away, "/other" to page)) { origin, requests ->
            refused(Failure.NOT_FORTYFALL) { ServerProbe().run(origin) }
            assertEquals(listOf("/play"), requests)
        }
        serve(mapOf("/play" to page, "/healthz" to health)) { target, _ ->
            serve(mapOf("/play" to away)) { origin, _ ->
                val found = ServerProbe().run(origin) { _, _ -> target }
                assertEquals(target, found.origin)
                assertEquals(true, found.full)
                refused(Failure.NOT_FORTYFALL) { ServerProbe().run(origin) { from, _ -> from } }
            }
        }
    }

    @Test
    fun nothingThereAndTlsThatFails() {
        val free = ServerSocket(0).use { it.localPort }
        refused(Failure.UNREACHABLE) { ServerProbe().run("http://127.0.0.1:$free") }
        // Answers without TLS, as an http server does on its port.
        ServerSocket(0, 10, InetAddress.getByName("127.0.0.1")).use { server ->
            thread(isDaemon = true) { server.accept().use { it.getOutputStream().write(missing.toByteArray()); Thread.sleep(500) } }
            refused(Failure.CERT) { ServerProbe().run("https://127.0.0.1:${server.localPort}") }
        }
    }

    @Test
    fun cancelEndsASilentServerAtOnce() {
        serve(mapOf("/play" to SILENT)) { origin, _ ->
            val probe = ServerProbe()
            thread { Thread.sleep(300); probe.cancel() }
            val start = System.nanoTime()
            refused(Failure.UNREACHABLE) { probe.run(origin) }
            assertTrue("ended by cancel", (System.nanoTime() - start) / 1_000_000 < 4000)
        }
    }

    private companion object {
        const val SILENT = "silent"
    }
}
