package io.github.braeubjoern.fortyfall

import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit

// Looks for games in the own network: asks every address next to the own ones, because a server in Docker or a phone that
// hosts is not announced. What is announced comes in through offer(). Each find is checked before it is told, once.
// onFound is called on a thread of the search, and may still be called shortly after stop().
internal class ServerSearch(private val onFound: (Found) -> Unit) {
    class Found(val url: String, val name: String?, val phone: Boolean)

    private val pool = Executors.newFixedThreadPool(THREADS)
    private val seen = ConcurrentHashMap.newKeySet<String>()

    // Blocks until every address was asked and `minMs` have passed, or until stop().
    fun run(targets: List<Pair<String, Int>>, minMs: Long) {
        val end = System.nanoTime() + minMs * 1_000_000
        try {
            targets.map { (host, port) -> pool.submit { check(host, port, SCAN_MS) } }.forEach { it.get() }
            Thread.sleep(((end - System.nanoTime()) / 1_000_000).coerceAtLeast(0))
            pool.shutdown()
            pool.awaitTermination(LAST_MS, TimeUnit.MILLISECONDS)
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
        } catch (e: RejectedExecutionException) {
            return // stopped
        } catch (e: java.util.concurrent.CancellationException) {
            return
        } finally {
            pool.shutdownNow()
        }
    }

    // A server that was announced. After the end of the search it is ignored.
    fun offer(host: String, port: Int) {
        try {
            pool.execute { check(host, port, OFFER_MS) }
        } catch (e: RejectedExecutionException) {
            // stopped
        }
    }

    fun stop() {
        pool.shutdownNow().forEach { (it as? java.util.concurrent.Future<*>)?.cancel(false) }
    }

    private fun check(host: String, port: Int, timeout: Int) {
        val url = "http://$host:$port"
        if (pool.isShutdown || url in seen || !answers(host, port, timeout)) return
        val found = ServerProbe().look(url) ?: return
        if (seen.add(url)) onFound(found)
    }

    // Most addresses are not in use: a bare connection finds that out for the least.
    private fun answers(host: String, port: Int, timeout: Int): Boolean = try {
        Socket().use { it.connect(InetSocketAddress(host, port), timeout) }
        true
    } catch (e: IOException) {
        false
    }

    companion object {
        private const val THREADS = 96
        private const val SCAN_MS = 600
        private const val OFFER_MS = 3000
        private const val LAST_MS = 6000L

        // All addresses beside each own one (its /24), the first port everywhere before the next one.
        fun targets(own: List<String>, ports: List<Int>): List<Pair<String, Int>> {
            val hosts = own.map { it.substringBeforeLast('.') }.distinct()
                .flatMap { net -> (1..254).map { "$net.$it" } } - own.toSet()
            return ports.flatMap { port -> hosts.map { it to port } }
        }
    }
}
