import NIOCore
import NIOHTTP1
import NIOPosix

// The answers for the pages of lan/, with the rules of mobile/PROTOCOL.md. Only GET and HEAD read
// anything; a request with a body is answered and its connection closed. One answer at a time: while
// an answer is unfinished no further request is read. A file is read off the event loop and sent in
// parts of 64 KiB, the next part when the last one is written. When nothing is written for the progress
// limit, the connection is closed. A connection that is not kept open is closed after its last byte.
final class LanHTTPHandler: ChannelInboundHandler, RemovableChannelHandler {
    typealias InboundIn = HTTPServerRequestPart
    typealias OutboundOut = HTTPServerResponsePart

    static let contentSecurityPolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self'; connect-src 'self' ws: wss:; frame-src 'none'; frame-ancestors 'none'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"
    static let partBytes = 64 * 1024

    private let files: LanFileSource
    private let routes: [String: String]
    private let guardHandler: HeadGuard
    private let registry: LanRegistry
    private let threads: NIOThreadPool
    private let progressLimit: TimeAmount

    // Event loop only.
    private var answering = false
    private var closeWhenDone = false
    private var progressTimer: Scheduled<Void>?

    init(files: LanFileSource, routes: [String: String], guardHandler: HeadGuard, registry: LanRegistry, threads: NIOThreadPool) {
        self.files = files
        self.routes = routes
        self.guardHandler = guardHandler
        self.registry = registry
        self.threads = threads
        self.progressLimit = registry.timing.progress
    }

    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        switch unwrapInboundIn(data) {
        case .head(let head):
            // A request that comes while an answer is unfinished is not read: the connection ends after the answer.
            guard !answering else {
                closeWhenDone = true
                return
            }
            respond(context.channel, head: head)
        case .body:
            break
        case .end:
            guardHandler.requestFinished()
        }
    }

    func channelInactive(context: ChannelHandlerContext) {
        progressTimer?.cancel()
        progressTimer = nil
        answering = false
        context.fireChannelInactive()
    }

    func handlerRemoved(context: ChannelHandlerContext) {
        progressTimer?.cancel()
        progressTimer = nil
    }

    private func respond(_ channel: Channel, head: HTTPRequestHead) {
        // An upgrade attempt that is not accepted ends its connection: NIO's decoder reads no further requests from it.
        let keepOpen = head.isKeepAlive && (head.method == .GET || head.method == .HEAD) && !hasBody(head) && !isUpgradeAttempt(head)
        beginAnswer(channel)
        guard let host = head.headers.first(name: "host") else { return reply(channel, .badRequest, keepOpen: false) }
        guard LanRules.hostAllowed(host) else { return reply(channel, .forbidden, keepOpen: keepOpen) }
        guard head.method == .GET || head.method == .HEAD else {
            return reply(channel, .methodNotAllowed, keepOpen: false, extra: [("Allow", "GET, HEAD")])
        }
        let path = String(head.uri.prefix { $0 != "?" })
        if path == "/ws" && isUpgradeAttempt(head) {
            return reply(channel, refusal(of: head, host: host), keepOpen: false)
        }
        switch LanRules.route(target: head.uri, routes: routes) {
        case .badRequest:
            reply(channel, .badRequest, keepOpen: keepOpen)
        case .redirect:
            reply(channel, .found, keepOpen: keepOpen, extra: [("Location", "/play")])
        case .notFound:
            reply(channel, .notFound, keepOpen: keepOpen)
        case .file(let name):
            let method = head.method
            let files = self.files
            threads.runIfActive(eventLoop: channel.eventLoop) { files.open(name) }
                .whenComplete { [self] result in
                    if case .success(let file?) = result {
                        serve(channel, file: file, name: name, path: path, method: method, keepOpen: keepOpen)
                    } else {
                        reply(channel, .notFound, keepOpen: keepOpen)
                    }
                }
        }
    }

    private func serve(_ channel: Channel, file: LanFile, name: String, path: String, method: HTTPMethod, keepOpen: Bool) {
        var headers = securityHeaders()
        headers.add(name: "Content-Type", value: LanContentType.of(name))
        headers.add(name: "Cache-Control", value: path.hasPrefix("/fonts/") ? "public, max-age=2592000, immutable" : "no-cache")
        headers.add(name: "Content-Length", value: String(file.bytes.count))
        if !keepOpen { headers.add(name: "Connection", value: "close") }
        channel.writeAndFlush(HTTPServerResponsePart.head(HTTPResponseHead(version: .http1_1, status: .ok, headers: headers)), promise: nil)
        var body: ByteBuffer?
        if method == .GET {
            var buffer = channel.allocator.buffer(capacity: file.bytes.count)
            buffer.writeBytes(file.bytes)
            body = buffer
        }
        writeParts(channel, body, from: 0, keepOpen: keepOpen)
    }

    // The next part goes out when the last one is written; each written part counts as progress.
    private func writeParts(_ channel: Channel, _ body: ByteBuffer?, from offset: Int, keepOpen: Bool) {
        guard let body, offset < body.readableBytes else {
            return finish(channel, keepOpen: keepOpen)
        }
        let end = min(offset + Self.partBytes, body.readableBytes)
        let part = body.getSlice(at: body.readerIndex + offset, length: end - offset) ?? ByteBuffer()
        armProgress(channel)
        channel.writeAndFlush(HTTPServerResponsePart.body(.byteBuffer(part))).whenComplete { [self] result in
            switch result {
            case .success: writeParts(channel, body, from: end, keepOpen: keepOpen)
            case .failure: channel.close(promise: nil)
            }
        }
    }

    private func reply(_ channel: Channel, _ status: HTTPResponseStatus, keepOpen: Bool, extra: [(String, String)] = []) {
        var headers = securityHeaders()
        headers.add(name: "Cache-Control", value: "no-cache")
        headers.add(name: "Content-Length", value: "0")
        if !keepOpen { headers.add(name: "Connection", value: "close") }
        for (name, value) in extra {
            headers.add(name: name, value: value)
        }
        channel.writeAndFlush(HTTPServerResponsePart.head(HTTPResponseHead(version: .http1_1, status: status, headers: headers)), promise: nil)
        finish(channel, keepOpen: keepOpen)
    }

    private func beginAnswer(_ channel: Channel) {
        answering = true
        channel.setOption(ChannelOptions.autoRead, value: false).whenFailure { _ in }
        armProgress(channel)
    }

    // The end of a response: the connection waits for the next request, or is closed once the end is written.
    private func finish(_ channel: Channel, keepOpen: Bool) {
        let keep = keepOpen && !closeWhenDone
        let guardHandler = self.guardHandler
        channel.writeAndFlush(HTTPServerResponsePart.end(nil)).whenComplete { [self] result in
            progressTimer?.cancel()
            progressTimer = nil
            answering = false
            guard case .success = result, keep else {
                return channel.close(promise: nil)
            }
            guardHandler.responseFinished()
            channel.setOption(ChannelOptions.autoRead, value: true).whenFailure { _ in }
        }
    }

    private func armProgress(_ channel: Channel) {
        progressTimer?.cancel()
        progressTimer = channel.eventLoop.scheduleTask(in: progressLimit) {
            channel.close(promise: nil)
        }
    }

    private func securityHeaders() -> HTTPHeaders {
        var headers = HTTPHeaders()
        headers.add(name: "Content-Security-Policy", value: Self.contentSecurityPolicy)
        headers.add(name: "X-Content-Type-Options", value: "nosniff")
        headers.add(name: "X-Frame-Options", value: "DENY")
        headers.add(name: "Referrer-Policy", value: "no-referrer")
        return headers
    }

    private func hasBody(_ head: HTTPRequestHead) -> Bool {
        if head.headers.contains(name: "transfer-encoding") { return true }
        return (head.headers.first(name: "content-length") ?? "0") != "0"
    }

    // Any Upgrade header counts, also "h2c" or "websocket, x": only an accepted WebSocket upgrade leaves HTTP.
    private func isUpgradeAttempt(_ head: HTTPRequestHead) -> Bool {
        head.headers.contains(name: "upgrade")
    }

    // Why the upgrade of /ws was not accepted: the same answers as the reference host.
    private func refusal(of head: HTTPRequestHead, host: String) -> HTTPResponseStatus {
        if !LanRules.originAllowed(head.headers.first(name: "origin"), host: host) { return .forbidden }
        if !LanRules.validKey(head.headers.first(name: "sec-websocket-key") ?? "") { return .badRequest }
        return .serviceUnavailable
    }
}
