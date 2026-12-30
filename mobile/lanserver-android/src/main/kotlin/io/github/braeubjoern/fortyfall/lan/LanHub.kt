package io.github.braeubjoern.fortyfall.lan

import io.netty.channel.Channel
import io.netty.channel.ChannelFutureListener
import io.netty.handler.codec.http.websocketx.CloseWebSocketFrame
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame
import io.netty.handler.codec.http.websocketx.WebSocketCloseStatus
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/**
 * The connections of the phones and the events for the listener. Events are queued and called by one thread,
 * "lanserver-events", so their order is the order in which they were queued. [invalidate] ends the hub for good:
 * the events still queued are dropped, and nothing queued afterwards is delivered.
 *
 * Per phone, the events waiting for the listener are limited to 256 messages or 1 MiB. Above that the phone is
 * not read until half of it is worked off, so a fast phone holds only its own bytes, not the others' events.
 */
internal class LanHub(private val listener: LanListener, private val nextId: AtomicLong = AtomicLong(1)) {
    private val conns = ConcurrentHashMap<String, Conn>()
    @Volatile private var closed = false
    @Volatile private var running = true
    private val events = LinkedBlockingQueue<() -> Unit>()
    private val thread = Thread({ deliver() }, "lanserver-events").apply { isDaemon = true }

    init {
        thread.start()
    }

    /** True once [invalidate] has been called: no phone is taken any more. */
    val isClosed: Boolean get() = closed

    private fun deliver() {
        while (running) {
            val action = try {
                events.take()
            } catch (e: InterruptedException) {
                return
            }
            if (closed) continue
            try {
                action()
            } catch (t: Throwable) {
                System.err.println("LanServer listener failed: $t")
            }
        }
    }

    private fun post(action: () -> Unit) {
        if (!closed) events.add(action)
    }

    /** No event is delivered after this call. */
    fun invalidate() {
        closed = true
    }

    /**
     * Ends the delivery thread. Called from another thread it waits for that thread; called from the listener's
     * own thread (a stop inside a callback) the thread ends after the callback.
     */
    fun shutdown() {
        invalidate()
        running = false
        if (Thread.currentThread() === thread) return
        thread.interrupt()
        uninterruptibly { thread.join(5000) }
        conns.clear()
    }

    fun stoppedByItself(reason: LanErrorCode, message: String) {
        post { listener.stopped(reason, message) }
    }

    /** A phone's WebSocket is open. Its open event is queued before any of its messages. */
    fun open(channel: Channel): Conn {
        val conn = Conn(nextId.getAndIncrement().toString(), channel)
        conns[conn.id] = conn
        post { listener.open(conn.id) }
        return conn
    }

    /** Called on the phone's event loop. [size] is the size of the message in bytes. */
    fun message(conn: Conn, text: String, size: Int = text.length) {
        val n = conn.waiting.incrementAndGet()
        val bytes = conn.waitingBytes.addAndGet(size.toLong())
        if ((n >= MAX_WAITING || bytes >= MAX_WAITING_BYTES) && conn.paused.compareAndSet(false, true)) {
            conn.channel.config().setAutoRead(false)
        }
        post {
            try {
                listener.message(conn.id, text)
            } finally {
                delivered(conn, size)
            }
        }
    }

    private fun delivered(conn: Conn, size: Int) {
        val n = conn.waiting.decrementAndGet()
        val bytes = conn.waitingBytes.addAndGet(-size.toLong())
        if (n <= MAX_WAITING / 2 && bytes <= MAX_WAITING_BYTES / 2 && conn.paused.compareAndSet(true, false)) {
            try {
                // Paused again before this runs: the newer pause counts.
                conn.channel.eventLoop().execute { if (!conn.paused.get()) conn.channel.config().setAutoRead(true) }
            } catch (e: RejectedExecutionException) {
                // the server is stopping
            }
        }
    }

    /** Called once when the channel is closed, however it ended. */
    fun closed(conn: Conn) {
        if (!conn.closed.compareAndSet(false, true)) return
        conns.remove(conn.id)
        post { listener.close(conn.id) }
    }

    /** Callable from any thread: queues the text, it does not wait for the phone. */
    fun send(id: String, text: String) {
        val conn = conns[id] ?: return
        if (!conn.queue.offer()) {
            // The 257th message: the phone does not read, so it is cut off at once.
            conn.channel.close()
            return
        }
        conn.channel.writeAndFlush(TextWebSocketFrame(text)).addListener(ChannelFutureListener { conn.queue.sent() })
    }

    fun close(id: String) {
        val conn = conns[id] ?: return
        try {
            conn.channel.eventLoop().execute { conn.closeWith(WebSocketCloseStatus.NORMAL_CLOSURE.code(), "closed by the host") }
        } catch (e: RejectedExecutionException) {
            // the server is stopping: the phone is closed anyway
        }
    }

    /**
     * One phone. [closing] and [fallback] are used on the channel's event loop only; the counters are shared.
     */
    internal inner class Conn(val id: String, val channel: Channel) {
        val queue = OutgoingQueue()
        val closed = AtomicBoolean(false)
        val waiting = AtomicInteger()
        val waitingBytes = AtomicLong()
        val paused = AtomicBoolean(false)
        var closing = false
            private set
        private var fallback: ScheduledFuture<*>? = null

        /** The host closes: a close frame with the status, and the channel closes when the phone answers or after 30 s. */
        fun closeWith(code: Int, reason: String) {
            if (closing) return
            closing = true
            channel.writeAndFlush(CloseWebSocketFrame(code, reason)).addListener(ChannelFutureListener {
                if (!it.isSuccess) channel.close()
            })
            fallback = channel.eventLoop().schedule(Runnable { channel.close() }, CLOSE_WAIT_SECONDS, TimeUnit.SECONDS)
        }

        /** The phone closes first, or answers the host's close frame: the channel closes after the answer. */
        fun answerClose() {
            if (closing) {
                channel.close()
                return
            }
            closing = true
            channel.writeAndFlush(CloseWebSocketFrame(WebSocketCloseStatus.NORMAL_CLOSURE)).addListener(ChannelFutureListener.CLOSE)
        }

        fun ended() {
            fallback?.cancel(false)
        }
    }

    private companion object {
        const val CLOSE_WAIT_SECONDS = 30L
        const val MAX_WAITING = 256
        const val MAX_WAITING_BYTES = 1L shl 20
    }
}

/** Runs [wait] until it returns without being interrupted; the interrupt flag is set again afterwards. */
internal fun uninterruptibly(wait: () -> Unit) {
    var interrupted = false
    while (true) {
        try {
            wait()
            break
        } catch (e: InterruptedException) {
            interrupted = true
        }
    }
    if (interrupted) Thread.currentThread().interrupt()
}

/** At most [limit] messages waiting for one phone. A message is waiting from [offer] until [sent]. */
internal class OutgoingQueue(private val limit: Int = 256) {
    private val waiting = AtomicInteger()

    fun offer(): Boolean {
        if (waiting.incrementAndGet() > limit) {
            waiting.decrementAndGet()
            return false
        }
        return true
    }

    fun sent() {
        waiting.decrementAndGet()
    }
}
