package io.github.braeubjoern.fortyfall.lan

import java.io.InputStream
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * Serves the phone app's pages to other phones in the same network and carries their WebSocket messages.
 *
 * Threads: [start], [stop], [send] and [close] can be called from any thread and do not wait for the phones.
 * The listener is called from one thread of its own, "lanserver-events", one event after the other. Its
 * events of one connection come in order: [LanListener.open], then the messages, then [LanListener.close], once.
 * A slow listener delays the events behind it, not the phones; it should return quickly.
 * The server itself runs on three more threads: "lanserver-boss" accepts, "lanserver-worker" handles all phones,
 * and "lanserver-files" reads the files of the pages. All of them are daemon threads, and [stop] ends them.
 *
 * Only for the local network: the server answers private addresses and names ending in ".local", never the internet.
 */
public class LanServer private constructor(
    private val files: LanFiles,
    private val listener: LanListener,
    private val routes: Map<String, String>,
    private val addressSource: () -> List<String>,
    private val headTimeoutMillis: Long,
    private val stallMillis: Long,
) {
    /** A server that uses the addresses of [addressSource] (by default those of this device). */
    public constructor(
        files: LanFiles,
        listener: LanListener,
        routes: Map<String, String>,
        addressSource: () -> List<String> = { LanAddresses.current() },
    ) : this(files, listener, routes, addressSource, HEAD_TIMEOUT_MILLIS, STALL_MILLIS)

    /** start and stop run one after the other, also from several threads; a start during a stop waits for it. */
    private val transition = ReentrantLock()
    @Volatile private var running: Running? = null

    /** Goes on across starts: a late call for a phone of an earlier start must not reach a new one. */
    private val nextId = AtomicLong(1)

    private class Running(val hub: LanHub, val net: LanNet, val failed: AtomicBoolean)

    /**
     * Starts the server on [port] (0: any free port) and returns the real port and the private addresses of
     * this device, Wi-Fi first. Throws [LanException] with [LanErrorCode.PORT] when the port is in use and
     * [LanErrorCode.NETWORK] when there is no private address or the socket cannot be opened.
     */
    public fun start(port: Int): LanStart = transition.withLock {
        val old = running
        check(old == null || old.failed.get()) { "the LanServer runs already" }
        if (old != null) teardown(old)
        running = null
        val addresses = addressSource()
        if (addresses.isEmpty()) throw LanException(LanErrorCode.NETWORK, "no private IPv4 address")
        val hub = LanHub(listener, nextId)
        val failed = AtomicBoolean(false)
        val net = LanNet(files, routes, hub, headTimeoutMillis, stallMillis) { message ->
            if (failed.compareAndSet(false, true)) hub.stoppedByItself(LanErrorCode.NETWORK, message)
        }
        val bound = try {
            net.bind(port)
        } catch (e: LanException) {
            teardown(Running(hub, net, failed))
            throw e
        }
        running = Running(hub, net, failed)
        LanStart(bound, addresses)
    }

    /** Ends every connection without close events. Can be called again; the port can be used at once. */
    public fun stop(): Unit = transition.withLock {
        val old = running
        running = null
        if (old != null) teardown(old)
    }

    /**
     * Sends [text] to the connection [id]. A connection with 256 messages waiting is closed, as the 257th
     * message comes; messages to unknown connections are dropped.
     */
    public fun send(id: String, text: String) {
        running?.hub?.send(id, text)
    }

    /** Closes the connection [id] like the phone closed it; its [LanListener.close] event follows. */
    public fun close(id: String) {
        running?.hub?.close(id)
    }

    /** Closes the server socket as if it had failed: the test hook for "the server ends by itself". */
    internal fun killServerSocketForTest() {
        running?.net?.closeSocketForTest()
    }

    private fun teardown(r: Running) {
        r.hub.invalidate()
        r.net.shutdown()
        r.hub.shutdown()
    }

    internal companion object {
        private const val HEAD_TIMEOUT_MILLIS = 10_000L
        private const val STALL_MILLIS = 30_000L

        /** A server with other times for a complete head and for a phone that takes nothing, for the tests. */
        internal fun forTest(
            files: LanFiles,
            listener: LanListener,
            routes: Map<String, String>,
            addressSource: () -> List<String>,
            headTimeoutMillis: Long,
            stallMillis: Long,
        ): LanServer = LanServer(files, listener, routes, addressSource, headTimeoutMillis, stallMillis)
    }
}

/** The result of [LanServer.start]: the port in use and the private IPv4 addresses, Wi-Fi first. */
public class LanStart(public val port: Int, public val addresses: List<String>)

/** Why a [LanServer] call failed. PERMISSION is for the app, which knows the permissions it has. */
public enum class LanErrorCode { PORT, NETWORK }

public class LanException(public val code: LanErrorCode, message: String) : Exception(message)

/** The files of the pages, read by path relative to the root, e.g. "play.html" or "css/shell.css". */
public fun interface LanFiles {
    /** The file at [path], or null when there is none. The path has only letters, digits, dots, dashes and slashes. */
    public fun open(path: String): LanFile?
}

public class LanFile(public val length: Long, public val bytes: () -> InputStream)

/**
 * Receives what the phones do. See [LanServer] for the threads. Default methods do nothing.
 */
public interface LanListener {
    public fun open(id: String) {}
    public fun message(id: String, text: String) {}
    public fun close(id: String) {}

    /** The server ended by itself, for example because its socket failed. Not called after [LanServer.stop]. */
    public fun stopped(reason: LanErrorCode, message: String) {}
}

/** The files of a folder, for the command line program and for tests. */
public class DirectoryFiles(private val root: java.io.File) : LanFiles {
    private val base = root.canonicalFile

    override fun open(path: String): LanFile? {
        val file = java.io.File(base, path).canonicalFile
        if (!file.path.startsWith(base.path + java.io.File.separator) || !file.isFile) return null
        return LanFile(file.length()) { file.inputStream() }
    }
}
