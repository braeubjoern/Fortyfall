package io.github.braeubjoern.fortyfall.lan

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assertions.assertFalse
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.Semaphore
import io.netty.channel.embedded.EmbeddedChannel
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class LanHubTest {
    @Test
    fun `a hub that was invalidated drops late events, also from a phone that opens after it`() {
        val got = LinkedBlockingQueue<String>()
        val hub = LanHub(object : LanListener {
            override fun open(id: String) { got.add("open") }
            override fun message(id: String, text: String) { got.add("message") }
            override fun close(id: String) { got.add("close") }
        })
        hub.invalidate()
        val conn = hub.open(EmbeddedChannel())
        hub.message(conn, "late")
        assertNull(got.poll(300, TimeUnit.MILLISECONDS))
        hub.shutdown()
    }

    /** Waits until [done] holds; the events thread works on its own. */
    private fun eventually(done: () -> Boolean) {
        val end = System.nanoTime() + 5_000_000_000L
        while (!done()) {
            assertTrue(System.nanoTime() < end, "not reached in 5 s")
            Thread.sleep(5)
        }
    }

    @Test
    fun `reading that is switched on late does not undo a newer pause`() {
        val seen = AtomicInteger()
        val gate = Semaphore(0)
        val hub = LanHub(object : LanListener {
            override fun open(id: String) {}
            override fun message(id: String, text: String) { gate.acquire(); seen.incrementAndGet() }
            override fun close(id: String) {}
            override fun stopped(reason: LanErrorCode, message: String) {}
        })
        // The loop of an EmbeddedChannel runs its tasks only when the test says so.
        val channel = EmbeddedChannel()
        val conn = hub.open(channel)
        repeat(256) { hub.message(conn, "a", 1) }
        assertFalse(channel.config().isAutoRead, "paused at 256")
        gate.release(256)
        eventually { seen.get() == 256 && !conn.paused.get() }
        repeat(256) { hub.message(conn, "b", 1) } // before the loop has switched reading on
        channel.runPendingTasks()
        assertFalse(channel.config().isAutoRead, "256 are waiting again, so it stays paused")
        gate.release(256)
        eventually { seen.get() == 512 && !conn.paused.get() }
        channel.runPendingTasks()
        assertTrue(channel.config().isAutoRead, "read again when they are worked off")
        hub.shutdown()
    }

    @Test
    fun `a listener that throws does not leave the phone paused`() {
        val hub = LanHub(object : LanListener {
            override fun open(id: String) {}
            override fun message(id: String, text: String) { throw IllegalStateException("test") }
            override fun close(id: String) {}
            override fun stopped(reason: LanErrorCode, message: String) {}
        })
        val conn = hub.open(EmbeddedChannel())
        repeat(300) { hub.message(conn, "a", 1) }
        eventually { conn.waiting.get() == 0 && !conn.paused.get() }
        hub.shutdown()
    }
}
