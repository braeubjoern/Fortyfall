import NIOCore
import NIOHTTP1
import NIOPosix
import NIOWebSocket
import Foundation
@testable import LanServer

// A phone for the integration tests: the upgrade with NIO's client, then frames.
// Its state is written on the client's event loop and read by the tests under a lock.
final class TestPhone: @unchecked Sendable {
    static let group = MultiThreadedEventLoopGroup(numberOfThreads: 2)
    private let lock = NSLock()
    private var texts: [String] = []
    private var closes = 0
    private var closeCode: UInt16?
    private(set) var channel: Channel!

    static func connect(port: Int, origin: String? = "", host: String? = nil, autoRead: Bool = true) async throws -> (TestPhone?, Int) {
        let phone = TestPhone()
        let status = try await phone.open(port: port, origin: origin, host: host, autoRead: autoRead)
        return (status == 101 ? phone : nil, status)
    }

    private func open(port: Int, origin: String?, host: String?, autoRead: Bool) async throws -> Int {
        let promise = Self.group.next().makePromise(of: Int.self)
        let upgrader = NIOWebSocketClientUpgrader(maxFrameSize: 1 << 20, upgradePipelineHandler: { channel, _ in
            // The response handler only reads HTTP; it leaves the pipeline with the upgrade.
            // Reading is switched off only after the handshake: a phone that never reads cannot upgrade.
            channel.pipeline.handler(type: ResponseHandler.self)
                .flatMap { channel.pipeline.removeHandler($0) }
                .flatMap { channel.pipeline.addHandler(FrameHandler(phone: self)) }
                .flatMap { autoRead ? channel.eventLoop.makeSucceededVoidFuture() : channel.setOption(ChannelOptions.autoRead, value: false) }
                .map { promise.succeed(101) }
        })
        let config: NIOHTTPClientUpgradeConfiguration = (upgraders: [upgrader], completionHandler: { _ in })
        let channel = try await ClientBootstrap(group: Self.group)
            .connectTimeout(.seconds(3))
            .channelInitializer { channel in
                channel.pipeline.addHTTPClientHandlers(leftOverBytesStrategy: .forwardBytes, withClientUpgrade: config)
                    .flatMap { channel.pipeline.addHandler(ResponseHandler(promise: promise)) }
            }
            .connect(host: "127.0.0.1", port: port).get()
        self.channel = channel
        var headers = HTTPHeaders()
        headers.add(name: "Host", value: host ?? "127.0.0.1:\(port)")
        if let origin { headers.add(name: "Origin", value: origin) }
        // A refused upgrade can answer before the request is written: the answer is the result, not the write.
        channel.writeAndFlush(HTTPClientRequestPart.head(HTTPRequestHead(version: .http1_1, method: .GET, uri: "/ws", headers: headers)), promise: nil)
        channel.writeAndFlush(HTTPClientRequestPart.end(nil), promise: nil)
        return try await promise.futureResult.get()
    }

    func send(_ text: String) {
        channel.writeAndFlush(WebSocketFrame(fin: true, opcode: .text, maskKey: .random(), data: channel.allocator.buffer(string: text)), promise: nil)
    }

    func sendBinary(_ bytes: [UInt8]) {
        channel.writeAndFlush(WebSocketFrame(fin: true, opcode: .binary, maskKey: .random(), data: channel.allocator.buffer(bytes: bytes)), promise: nil)
    }

    func close() {
        channel?.close(promise: nil)
    }

    var received: [String] { lock.withLock { texts } }
    var closeEvents: Int { lock.withLock { closes } }
    var closedByServer: UInt16? { lock.withLock { closeCode } }

    fileprivate func record(text: String) { lock.withLock { texts.append(text) } }
    fileprivate func recordClose(code: UInt16?) { lock.withLock { closeCode = code } }
    fileprivate func recordChannelClosed() { lock.withLock { closes += 1 } }

    private final class ResponseHandler: ChannelInboundHandler, RemovableChannelHandler {
        typealias InboundIn = HTTPClientResponsePart
        let promise: EventLoopPromise<Int>
        init(promise: EventLoopPromise<Int>) { self.promise = promise }
        func channelRead(context: ChannelHandlerContext, data: NIOAny) {
            if case .head(let head) = unwrapInboundIn(data) { promise.succeed(Int(head.status.code)) }
        }
        func errorCaught(context: ChannelHandlerContext, error: Error) { promise.fail(error) }
    }

    private final class FrameHandler: ChannelInboundHandler {
        typealias InboundIn = WebSocketFrame
        let phone: TestPhone
        init(phone: TestPhone) { self.phone = phone }
        func channelRead(context: ChannelHandlerContext, data: NIOAny) {
            let frame = unwrapInboundIn(data)
            switch frame.opcode {
            case .text: phone.record(text: String(buffer: frame.unmaskedData))
            case .connectionClose:
                var data = frame.unmaskedData
                phone.recordClose(code: data.readInteger(as: UInt16.self))
            default: break
            }
        }
        func channelInactive(context: ChannelHandlerContext) {
            phone.recordChannelClosed()
            context.fireChannelInactive()
        }
    }
}

// A raw request for the handshake tests: the status line of the answer, or nil when the server just closed.
func rawRequest(port: Int, bytes: String) async throws -> Int? {
    let promise = TestPhone.group.next().makePromise(of: Int?.self)
    let channel = try await ClientBootstrap(group: TestPhone.group).connect(host: "127.0.0.1", port: port).get()
    channel.closeFuture.whenComplete { _ in promise.succeed(nil) }
    channel.pipeline.addHandler(RawHandler(promise: promise)).whenFailure { promise.fail($0) }
    var buffer = channel.allocator.buffer(capacity: bytes.utf8.count)
    buffer.writeString(bytes)
    try await channel.writeAndFlush(buffer).get()
    let status = try await promise.futureResult.get()
    channel.close(promise: nil)
    return status
}

private final class RawHandler: ChannelInboundHandler {
    typealias InboundIn = ByteBuffer
    let promise: EventLoopPromise<Int?>
    var seen = ""
    var done = false
    init(promise: EventLoopPromise<Int?>) { self.promise = promise }
    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        guard !done else { return }
        var buffer = unwrapInboundIn(data)
        seen += buffer.readString(length: buffer.readableBytes) ?? ""
        if let line = seen.split(separator: "\r\n", maxSplits: 1).first, line.hasPrefix("HTTP/1.1 "),
           let code = Int(line.dropFirst(9).prefix(3)) {
            done = true
            promise.succeed(code)
        }
    }
    func errorCaught(context: ChannelHandlerContext, error: Error) {
        if !done { done = true; promise.succeed(nil) }
        context.close(promise: nil)
    }
}

// Waits up to the given seconds for a condition; false when it did not come true.
func eventually(_ seconds: Double = 5, _ condition: () -> Bool) async -> Bool {
    let end = Date().addingTimeInterval(seconds)
    while Date() < end {
        if condition() { return true }
        try? await Task.sleep(nanoseconds: 10_000_000)
    }
    return condition()
}

final class RecordingListener: LanListener, @unchecked Sendable {
    // Events come from the server's event loops; the tests read them under the lock.
    private let lock = NSLock()
    private var items: [String] = []
    func open(id: String) { lock.withLock { items.append("open \(id)") } }
    func message(id: String, text: String) { lock.withLock { items.append("message \(id) \(text)") } }
    func close(id: String) { lock.withLock { items.append("close \(id)") } }
    func stopped(reason: String, message: String) { lock.withLock { items.append("stopped \(reason)") } }
    var all: [String] { lock.withLock { items } }
}

// A raw request on its own connection: the status of the answer (nil when the server closed the
// connection first), and whether the server closed the connection within three seconds of the answer.
func rawExchange(port: Int, bytes: String) async throws -> (status: Int?, closed: Bool) {
    let promise = TestPhone.group.next().makePromise(of: Int?.self)
    let channel = try await ClientBootstrap(group: TestPhone.group).connect(host: "127.0.0.1", port: port).get()
    channel.pipeline.addHandler(StatusHandler(promise: promise)).whenFailure { promise.fail($0) }
    var buffer = channel.allocator.buffer(capacity: bytes.utf8.count)
    buffer.writeString(bytes)
    try await channel.writeAndFlush(buffer).get()
    let status = try await promise.futureResult.get()
    let closed = await eventually(3) { !channel.isActive }
    channel.close(promise: nil)
    return (status, closed)
}

// Answers with the status of the first answer line, or nil when the connection ends first. Runs on one event loop.
private final class StatusHandler: ChannelInboundHandler {
    typealias InboundIn = ByteBuffer
    let promise: EventLoopPromise<Int?>
    private var done = false
    init(promise: EventLoopPromise<Int?>) { self.promise = promise }
    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        var buffer = unwrapInboundIn(data)
        // "HTTP/1.1 200": the status code is the 3 characters after the 9th.
        guard !done, buffer.readableBytes >= 12, let line = buffer.readString(length: 12) else { return }
        done = true
        promise.succeed(Int(line.dropFirst(9)))
    }
    func channelInactive(context: ChannelHandlerContext) {
        if !done {
            done = true
            promise.succeed(nil)
        }
    }
}

// Reads the body of an answer slowly: the client reads only when asked, a little at a time.
// Returns the number of body bytes that arrived before the answer ended.
func slowBody(port: Int, request: String, seconds: Double = 20) async throws -> Int {
    let channel = try await ClientBootstrap(group: TestPhone.group)
        .channelOption(ChannelOptions.autoRead, value: false)
        .connect(host: "127.0.0.1", port: port).get()
    let counter = ByteCounter()
    try await channel.pipeline.addHandler(CountingHandler(counter: counter)).get()
    var buffer = channel.allocator.buffer(capacity: request.utf8.count)
    buffer.writeString(request)
    try await channel.writeAndFlush(buffer).get()
    let end = Date().addingTimeInterval(seconds)
    while Date() < end && !counter.ended {
        channel.read()
        try await Task.sleep(nanoseconds: 2_000_000)
    }
    channel.close(promise: nil)
    return counter.body
}

// Counts the bytes of an answer: the head is found in the first bytes, the body is what follows it.
final class ByteCounter: @unchecked Sendable {
    private let lock = NSLock()
    private var total = 0
    private var head: [UInt8] = []
    private var bodyStart: Int?
    private var finished = false

    var ended: Bool { lock.withLock { finished } }
    var body: Int { lock.withLock { bodyStart.map { total - $0 } ?? 0 } }

    func add(_ bytes: [UInt8]) {
        lock.withLock {
            if bodyStart == nil {
                head.append(contentsOf: bytes)
                let marker: [UInt8] = [13, 10, 13, 10]
                if head.count >= 4, let at = (0...(head.count - 4)).first(where: { Array(head[$0..<$0 + 4]) == marker }) {
                    bodyStart = at + 4
                }
            }
            total += bytes.count
        }
    }

    func end() { lock.withLock { finished = true } }
}

final class CountingHandler: ChannelInboundHandler {
    typealias InboundIn = ByteBuffer
    let counter: ByteCounter
    init(counter: ByteCounter) { self.counter = counter }
    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        let buffer = unwrapInboundIn(data)
        counter.add(Array(buffer.readableBytesView))
    }
    func channelInactive(context: ChannelHandlerContext) {
        counter.end()
    }
}
