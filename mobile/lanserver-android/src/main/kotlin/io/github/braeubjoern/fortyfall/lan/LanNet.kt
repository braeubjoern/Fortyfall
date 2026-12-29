package io.github.braeubjoern.fortyfall.lan

import io.netty.bootstrap.ServerBootstrap
import io.netty.buffer.ByteBuf
import io.netty.util.AttributeKey
import io.netty.util.concurrent.GlobalEventExecutor
import io.netty.util.internal.logging.InternalLoggerFactory
import io.netty.util.internal.logging.JdkLoggerFactory
import io.netty.buffer.Unpooled
import io.netty.channel.Channel
import io.netty.channel.ChannelFactory
import io.netty.channel.ChannelFutureListener
import io.netty.channel.ServerChannel
import io.netty.channel.group.ChannelGroupFutureListener
import io.netty.channel.group.DefaultChannelGroup
import io.netty.channel.ChannelHandlerContext
import io.netty.channel.ChannelInboundHandlerAdapter
import io.netty.channel.ChannelInitializer
import io.netty.channel.ChannelOption
import io.netty.channel.ChannelOutboundHandlerAdapter
import io.netty.channel.ChannelPromise
import io.netty.channel.SimpleChannelInboundHandler
import io.netty.channel.nio.NioEventLoopGroup
import io.netty.channel.socket.SocketChannel
import io.netty.channel.socket.nio.NioServerSocketChannel
import io.netty.handler.codec.TooLongFrameException
import io.netty.handler.codec.http.websocketx.BinaryWebSocketFrame
import io.netty.handler.codec.http.websocketx.CloseWebSocketFrame
import io.netty.handler.codec.http.websocketx.ContinuationWebSocketFrame
import io.netty.handler.codec.http.websocketx.CorruptedWebSocketFrameException
import io.netty.handler.codec.http.websocketx.PingWebSocketFrame
import io.netty.handler.codec.http.websocketx.PongWebSocketFrame
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame
import io.netty.handler.codec.http.websocketx.WebSocket13FrameDecoder
import io.netty.handler.codec.http.websocketx.WebSocket13FrameEncoder
import io.netty.handler.codec.http.websocketx.WebSocketFrame
import io.netty.handler.codec.http.websocketx.WebSocketFrameAggregator
import java.io.IOException
import java.io.InputStream
import java.net.BindException
import java.net.InetSocketAddress
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest
import java.util.Base64
import java.util.Collections
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ThreadFactory
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * The one server for the phones: Netty, with a boss thread that accepts ("lanserver-boss") and a worker thread
 * for all phones ("lanserver-worker"). Each phone's head, its slot and its WebSocket are handled on the worker
 * thread, so the slots need no lock. Files are opened and read on "lanserver-files", one part at a time, and
 * the next part is read only when the phone has taken the last one.
 *
 * The rules are those of [LanRules] and mobile/PROTOCOL.md. [headTimeoutMillis] is the time for a complete head.
 */
internal class LanNet(
    private val files: LanFiles,
    private val routes: Map<String, String>,
    private val hub: LanHub,
    private val headTimeoutMillis: Long,
    private val stallMillis: Long,
    private val onFailure: (String) -> Unit,
) {
    private val owned: MutableList<Thread> = Collections.synchronizedList(mutableListOf())
    private val boss = NioEventLoopGroup(1, factory("lanserver-boss"))
    private val worker = NioEventLoopGroup(1, factory("lanserver-worker"))
    private val fileThread: ExecutorService = Executors.newSingleThreadExecutor(factory("lanserver-files"))
    private val phoneGroup = DefaultChannelGroup(GlobalEventExecutor.INSTANCE)
    private val tcp = AtomicInteger()
    @Volatile private var stopping = false
    @Volatile private var channel: Channel? = null

    /** The phones with a WebSocket. Only the worker thread changes it. */
    private var phones = 0

    private fun factory(name: String) = ThreadFactory { r ->
        Thread(r, name).apply { isDaemon = true }.also { owned += it }
    }

    /** Binds [port] (0: any free one) on all addresses and returns the port in use. */
    fun bind(port: Int): Int {
        val ch = try {
            val bootstrap = ServerBootstrap()
                .group(boss, worker)
                // A factory, not the class: no reflection on the channel's constructor is needed (R8).
                .channelFactory(ChannelFactory<ServerChannel> { NioServerSocketChannel() })
                .option(ChannelOption.SO_REUSEADDR, true)
                .handler(ConnectionLimit())
                .childOption(ChannelOption.TCP_NODELAY, true)
                .childHandler(object : ChannelInitializer<SocketChannel>() {
                    override fun initChannel(ch: SocketChannel) {
                        if (ch.attr(SURPLUS).get() == true) {
                            ch.close()
                            return
                        }
                        phoneGroup.add(ch)
                        ch.pipeline().addLast(ProgressGuard(), HeadHandler())
                    }
                })
            bootstrap.bind(InetSocketAddress("0.0.0.0", port)).sync().channel()
        } catch (e: Throwable) {
            shutdown()
            if (e is Error) throw e
            val message = e.message ?: "bind failed"
            val code = if (e is BindException && message.contains("in use")) LanErrorCode.PORT else LanErrorCode.NETWORK
            throw LanException(code, message)
        }
        channel = ch
        ch.closeFuture().addListener(ChannelFutureListener {
            // The server ends by itself: every phone is closed first (their close events), then the failure is told.
            if (!stopping) phoneGroup.close().addListener(ChannelGroupFutureListener { onFailure("the socket was closed") })
        })
        return (ch.localAddress() as InetSocketAddress).port
    }

    /** Test hook: the socket is closed as if it had failed. */
    internal fun closeSocketForTest() {
        channel?.close()
    }

    /** Closes the socket and every phone, and returns when the threads have ended. */
    fun shutdown() {
        stopping = true
        channel?.close()?.awaitUninterruptibly()
        worker.shutdownGracefully(0, 5, TimeUnit.SECONDS).awaitUninterruptibly()
        boss.shutdownGracefully(0, 5, TimeUnit.SECONDS).awaitUninterruptibly()
        fileThread.shutdownNow()
        uninterruptibly { fileThread.awaitTermination(5, TimeUnit.SECONDS) }
        for (t in owned.toList()) if (t !== Thread.currentThread()) uninterruptibly { t.join(5000) }
    }

    /**
     * Counts the TCP connections at accept; the count is given back when the channel closes. A surplus connection
     * is marked here and closed once it is registered: Netty cannot close a channel that has no event loop yet.
     */
    private inner class ConnectionLimit : ChannelInboundHandlerAdapter() {
        override fun channelRead(ctx: ChannelHandlerContext, msg: Any) {
            val phone = msg as Channel
            if (tcp.incrementAndGet() > MAX_TCP) {
                tcp.decrementAndGet()
                phone.attr(SURPLUS).set(true)
            } else {
                phone.closeFuture().addListener(ChannelFutureListener { tcp.decrementAndGet() })
            }
            ctx.fireChannelRead(msg)
        }
    }

    /**
     * Every write that is not finished yet counts. A phone that takes nothing for 30 s is closed; a write that
     * finishes is progress, so a slow phone that reads is not cut off. Placed first, it sees every write.
     */
    private inner class ProgressGuard : ChannelOutboundHandlerAdapter() {
        private var pending = 0
        private var lastProgress = 0L

        override fun handlerAdded(ctx: ChannelHandlerContext) {
            val check = ctx.executor().scheduleAtFixedRate(Runnable {
                if (pending > 0 && System.nanoTime() - lastProgress > stallMillis * 1_000_000) ctx.channel().close()
            }, 1, 1, TimeUnit.SECONDS)
            ctx.channel().closeFuture().addListener(ChannelFutureListener { check.cancel(false) })
        }

        override fun write(ctx: ChannelHandlerContext, msg: Any, promise: ChannelPromise) {
            if (pending == 0) lastProgress = System.nanoTime()
            pending++
            val p = if (promise.isVoid) ctx.newPromise() else promise
            p.addListener(ChannelFutureListener {
                pending--
                lastProgress = System.nanoTime()
            })
            ctx.write(msg, p)
        }
    }

    /**
     * Reads the head of a request, at most [HEAD_LIMIT] bytes and within the head timeout. The head is then
     * answered, or the phone is upgraded to a WebSocket. A request body is never read.
     */
    private inner class HeadHandler : ChannelInboundHandlerAdapter() {
        private val bytes = ByteArray(HEAD_LIMIT)
        private var length = 0
        private var lineLength = 0
        private var decided = false
        private var upgraded = false
        private var timeout: ScheduledFuture<*>? = null

        override fun handlerAdded(ctx: ChannelHandlerContext) {
            timeout = ctx.executor().schedule(Runnable {
                if (!decided) {
                    decided = true
                    ctx.channel().close()
                }
            }, headTimeoutMillis, TimeUnit.MILLISECONDS)
            ctx.channel().closeFuture().addListener(ChannelFutureListener { timeout?.cancel(false) })
        }

        override fun channelRead(ctx: ChannelHandlerContext, msg: Any) {
            val buf = msg as ByteBuf
            if (upgraded) {
                ctx.fireChannelRead(buf)
                return
            }
            if (decided) {
                buf.release()
                return
            }
            var end = -1
            var tooLarge = false
            var i = buf.readerIndex()
            while (i < buf.writerIndex()) {
                val b = buf.getByte(i)
                i++
                if (length >= HEAD_LIMIT) {
                    tooLarge = true
                    break
                }
                bytes[length++] = b
                if (b == LF) {
                    if (lineLength == 0) {
                        end = i
                        break
                    }
                    lineLength = 0
                } else if (b != CR) {
                    lineLength++
                }
            }
            if (tooLarge) {
                buf.release()
                finishHead()
                reply(ctx.channel(), 431)
                return
            }
            if (end < 0) {
                buf.release()
                return
            }
            finishHead()
            buf.readerIndex(end)
            val rest = if (buf.isReadable) buf.retainedSlice() else null
            buf.release()
            val head = parse(length)
            if (head == null) {
                rest?.release()
                reply(ctx.channel(), 400)
            } else {
                decide(ctx, head, rest)
            }
        }

        private fun finishHead() {
            decided = true
            timeout?.cancel(false)
        }

        private fun parse(n: Int): RequestHead? {
            val lines = String(bytes, 0, n, Charsets.ISO_8859_1).split('\n').map { it.removeSuffix("\r") }
            val first = lines[0].split(' ')
            if (first.size != 3 || !first[2].startsWith("HTTP/")) return null
            val headers = ArrayList<Pair<String, String>>()
            for (line in lines.drop(1)) {
                if (line.isEmpty()) break
                val colon = line.indexOf(':')
                if (colon <= 0 || line.substring(0, colon).any { it == ' ' || it == '\t' }) return null
                headers += line.substring(0, colon) to line.substring(colon + 1).trim()
            }
            return RequestHead(first[0], first[1], headers)
        }

        private fun decide(ctx: ChannelHandlerContext, head: RequestHead, rest: ByteBuf?) {
            val ch = ctx.channel()
            if (head.isUpgrade) {
                val refusal = upgradeRefusal(head)
                if (refusal != null) {
                    rest?.release()
                    reply(ch, refusal.first, refusal.second)
                    return
                }
                upgrade(ctx, head.header("Sec-WebSocket-Key")!!, rest)
                return
            }
            rest?.release()
            val path = head.target.substringBefore('?')
            val host = head.header("Host")
            when {
                host.isNullOrEmpty() -> reply(ch, 400)
                !LanRules.hostAllowed(host) -> reply(ch, 403)
                head.method != "GET" && head.method != "HEAD" -> reply(ch, 405, listOf("Allow" to "GET, HEAD"))
                path.contains("//") -> reply(ch, 400)
                path == "/" -> reply(ch, 302, listOf("Location" to "/play"))
                else -> {
                    val name = LanRules.fileFor(path, routes)
                    if (name == null) reply(ch, 404) else serveFile(ch, path, name, head.method == "HEAD")
                }
            }
        }

        /** The checks of the reference host, in its order: path, Host, Origin, capacity, then the handshake. */
        private fun upgradeRefusal(head: RequestHead): Pair<Int, List<Pair<String, String>>>? {
            val host = head.header("Host")
            return when {
                head.target.substringBefore('?') != "/ws" -> 404 to emptyList()
                host.isNullOrEmpty() || !LanRules.hostAllowed(host) -> 403 to emptyList()
                !LanRules.originAllowed(head.header("Origin"), host) -> 403 to emptyList()
                phones >= MAX_PHONES -> 503 to emptyList()
                head.method != "GET" -> 405 to listOf("Allow" to "GET")
                !LanRules.handshakeOk(head.header("Sec-WebSocket-Key"), head.header("Sec-WebSocket-Version")) -> 400 to emptyList()
                else -> null
            }
        }

        /** The handshake is answered, the frame handlers are added, and the phone is taken: one step on the worker. */
        private fun upgrade(ctx: ChannelHandlerContext, key: String, rest: ByteBuf?) {
            val ch = ctx.channel()
            if (hub.isClosed) {
                rest?.release()
                ch.close()
                return
            }
            upgraded = true
            phones++
            val accept = Base64.getEncoder().encodeToString(
                MessageDigest.getInstance("SHA-1").digest((key + WS_GUID).toByteArray(Charsets.ISO_8859_1)),
            )
            ch.writeAndFlush(Unpooled.wrappedBuffer(responseHead(101, listOf(
                "Upgrade" to "websocket", "Connection" to "Upgrade", "Sec-WebSocket-Accept" to accept,
            ))))
            val pipeline = ch.pipeline()
            // The encoder comes before the decoder: the decoder writes its close frame through the handlers before it.
            pipeline.addLast("ws-encoder", WebSocket13FrameEncoder(false))
            pipeline.addLast("ws-decoder", WebSocket13FrameDecoder(true, false, MAX_MESSAGE, false))
            pipeline.addLast("fragments", FragmentLimit())
            pipeline.addLast("aggregate", WebSocketFrameAggregator(MAX_MESSAGE))
            val conn = hub.open(ch)
            pipeline.addLast("phone", PhoneFrames(conn))
            ch.closeFuture().addListener(ChannelFutureListener {
                conn.ended()
                phones--
                hub.closed(conn)
            })
            if (rest != null) ctx.fireChannelRead(rest)
        }
    }

    /** Frames of a phone: the handshake is done, so these are the messages, pings and closes. */
    private inner class PhoneFrames(private val conn: LanHub.Conn) : SimpleChannelInboundHandler<WebSocketFrame>() {
        private var pongWaiting = false
        private var latestPong: ByteBuf? = null

        /** At most one pong waits for the phone; a ping that comes meanwhile replaces the one waiting. */
        private fun answerPing(ctx: ChannelHandlerContext, content: ByteBuf) {
            if (pongWaiting) {
                latestPong?.release()
                latestPong = content
                return
            }
            pongWaiting = true
            ctx.writeAndFlush(PongWebSocketFrame(content)).addListener(ChannelFutureListener {
                pongWaiting = false
                val next = latestPong
                latestPong = null
                if (next != null) answerPing(ctx, next)
            })
        }

        override fun channelInactive(ctx: ChannelHandlerContext) {
            latestPong?.release()
            latestPong = null
            super.channelInactive(ctx)
        }

        override fun channelRead0(ctx: ChannelHandlerContext, frame: WebSocketFrame) {
            if (frame is CloseWebSocketFrame) {
                conn.answerClose()
                return
            }
            if (conn.closing) return
            when (frame) {
                is PingWebSocketFrame -> answerPing(ctx, frame.content().retain())
                is TextWebSocketFrame ->
                    if (validUtf8(frame)) hub.message(conn, frame.text(), frame.content().readableBytes()) else conn.closeWith(1007, "invalid UTF-8")
                is BinaryWebSocketFrame -> conn.closeWith(1003, "binary")
                else -> {}
            }
        }

        override fun exceptionCaught(ctx: ChannelHandlerContext, cause: Throwable) {
            when (cause) {
                is CorruptedWebSocketFrameException -> conn.closeWith(cause.closeStatus().code(), "protocol error")
                is TooLongFrameException -> conn.closeWith(1009, "too large")
                else -> ctx.close()
            }
        }

        private fun validUtf8(frame: WebSocketFrame): Boolean = try {
            Charsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(frame.content().nioBuffer())
            true
        } catch (e: CharacterCodingException) {
            false
        }
    }

    /** At most [MAX_FRAGMENTS] frames in one message; more closes the phone as too large (1009). */
    private class FragmentLimit : ChannelInboundHandlerAdapter() {
        private var fragments = 0

        override fun channelRead(ctx: ChannelHandlerContext, msg: Any) {
            if (msg is WebSocketFrame && (msg is TextWebSocketFrame || msg is BinaryWebSocketFrame || msg is ContinuationWebSocketFrame)) {
                fragments = if (msg is ContinuationWebSocketFrame) fragments + 1 else 1
                if (fragments > MAX_FRAGMENTS) {
                    msg.release()
                    ctx.fireExceptionCaught(TooLongFrameException("more than $MAX_FRAGMENTS fragments"))
                    return
                }
                if (msg.isFinalFragment) fragments = 0
            }
            ctx.fireChannelRead(msg)
        }
    }

    private fun serveFile(ch: Channel, path: String, name: String, headOnly: Boolean) {
        val cache = if (path.startsWith("/fonts/")) "public, max-age=2592000, immutable" else "no-cache"
        onFiles {
            val file = try {
                files.open(name)
            } catch (e: IOException) {
                null
            }
            if (file == null) {
                onLoop(ch) { reply(ch, 404) }
                return@onFiles
            }
            val headers = listOf(
                "Content-Type" to LanRules.contentType(name),
                "Cache-Control" to cache,
                "Content-Length" to file.length.toString(),
                "Connection" to "close",
            )
            if (headOnly) {
                onLoop(ch) { sendAndEnd(ch, responseHead(200, headers)) }
                return@onFiles
            }
            val input = try {
                file.bytes()
            } catch (e: IOException) {
                onLoop(ch) { ch.close() }
                return@onFiles
            }
            val download = Download(input)
            ch.closeFuture().addListener(ChannelFutureListener { download.close() })
            onLoop(ch) {
                ch.writeAndFlush(Unpooled.wrappedBuffer(responseHead(200, headers))).addListener(ChannelFutureListener {
                    if (!it.isSuccess) ch.close()
                })
                onFiles { readPart(ch, download, file.length) }
            }
        }
    }

    /** Runs on the files thread: one part of at most [PART] bytes, handed to the worker when read. */
    private fun readPart(ch: Channel, input: Download, remaining: Long) {
        if (!ch.isActive) {
            input.close()
            return
        }
        if (remaining <= 0) {
            input.close()
            onLoop(ch) { endAnswer(ch) }
            return
        }
        val size = minOf(PART.toLong(), remaining).toInt()
        val part = ByteArray(size)
        val n = try {
            readFully(input.input, part)
        } catch (e: IOException) {
            -1
        }
        if (n != size) {
            // The file is shorter than its length: the answer cannot be complete.
            input.close()
            onLoop(ch) { ch.close() }
            return
        }
        onLoop(ch) {
            ch.writeAndFlush(Unpooled.wrappedBuffer(part)).addListener(ChannelFutureListener { f ->
                if (f.isSuccess) {
                    onFiles { readPart(ch, input, remaining - size) }
                } else {
                    input.close()
                    ch.close()
                }
            })
        }
    }

    /** An open file of a download: closed once, by whichever comes first (the end, a failure, the channel's close). */
    private class Download(val input: InputStream) {
        private val done = AtomicBoolean(false)

        fun close() {
            if (done.compareAndSet(false, true)) closeQuietly(input)
        }
    }

    private fun reply(ch: Channel, status: Int, extra: List<Pair<String, String>> = emptyList()) {
        val headers = listOf("Cache-Control" to "no-cache", "Content-Length" to "0") + extra + listOf("Connection" to "close")
        sendAndEnd(ch, responseHead(status, headers))
    }

    private fun sendAndEnd(ch: Channel, bytes: ByteArray) {
        ch.writeAndFlush(Unpooled.wrappedBuffer(bytes)).addListener(ChannelFutureListener { f ->
            if (f.isSuccess) endAnswer(ch) else ch.close()
        })
    }

    /**
     * The answer is complete: the output is closed, and the phone has [DRAIN_MILLIS] to close its side. Closing at
     * once could reset the connection while the phone still sends its body, and the phone would lose the answer.
     */
    private fun endAnswer(ch: Channel) {
        (ch as SocketChannel).shutdownOutput().addListener(ChannelFutureListener {
            ch.eventLoop().schedule(Runnable { ch.close() }, DRAIN_MILLIS, TimeUnit.MILLISECONDS)
        })
    }

    private fun onLoop(ch: Channel, task: () -> Unit) {
        try {
            ch.eventLoop().execute(Runnable { task() })
        } catch (e: RejectedExecutionException) {
            // the server is stopping
        }
    }

    private fun onFiles(task: () -> Unit) {
        try {
            fileThread.execute(Runnable { task() })
        } catch (e: RejectedExecutionException) {
            // the server is stopping
        }
    }

    private fun responseHead(status: Int, headers: List<Pair<String, String>>): ByteArray {
        val sb = StringBuilder("HTTP/1.1 $status ${REASON.getValue(status)}\r\n")
        for ((name, value) in LanRules.SECURITY) sb.append(name).append(": ").append(value).append("\r\n")
        for ((name, value) in headers) sb.append(name).append(": ").append(value).append("\r\n")
        sb.append("\r\n")
        return sb.toString().toByteArray(Charsets.ISO_8859_1)
    }

    private class RequestHead(val method: String, val target: String, private val headers: List<Pair<String, String>>) {
        fun header(name: String): String? = headers.firstOrNull { it.first.equals(name, ignoreCase = true) }?.second

        val isUpgrade: Boolean
            get() = header("Upgrade") != null &&
                header("Connection")?.split(',')?.any { it.trim().equals("upgrade", ignoreCase = true) } == true
    }

    companion object {
        // Netty would look for a logging framework; Android apps have none, so the JDK logger is used.
        init {
            InternalLoggerFactory.setDefaultFactory(JdkLoggerFactory.INSTANCE)
        }

        const val MAX_TCP = 128
        const val MAX_PHONES = 32
        const val HEAD_LIMIT = 16384
        const val MAX_MESSAGE = 65536
        const val MAX_FRAGMENTS = 1024
        const val PART = 65536
        const val DRAIN_MILLIS = 500L
        const val WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        private const val CR: Byte = 13
        private const val LF: Byte = 10
        private val SURPLUS = AttributeKey.valueOf<Boolean>("lanserver.surplus")

        private val REASON = mapOf(
            101 to "Switching Protocols", 200 to "OK", 302 to "Found", 400 to "Bad Request", 403 to "Forbidden",
            404 to "Not Found", 405 to "Method Not Allowed", 431 to "Request Header Fields Too Large",
            503 to "Service Unavailable",
        )

        private fun readFully(input: InputStream, buf: ByteArray): Int {
            var off = 0
            while (off < buf.size) {
                val n = input.read(buf, off, buf.size - off)
                if (n < 0) break
                off += n
            }
            return off
        }

        private fun closeQuietly(input: InputStream) {
            try {
                input.close()
            } catch (e: IOException) {
                // nothing to do
            }
        }
    }
}
