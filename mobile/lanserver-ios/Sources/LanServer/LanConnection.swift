import NIOCore
import NIOWebSocket
import Foundation

// One phone with an open WebSocket. Its events (open, messages, close) run one after the other on
// its own delivery queue, never on the event loop, so a slow listener does not hold the network.
// The inbox, the close event and the silence flag are shared between the loop, the queue and stop(),
// so they are guarded by a lock. Fragments and pongs are used on the event loop only.
final class LanConnection: @unchecked Sendable {
    static let maxQueued = 256

    let id: String
    let channel: Channel
    let listener: any LanListener
    let delivery: DispatchQueue

    private let lock = NSLock()
    private var closeEventDue = false
    private var silent = false
    private var inbox = InboundQueue()

    // Event loop only. Closing: a close frame is out, the phone's further frames are ignored.
    private(set) var closing = false
    private var queued = 0
    var fragments: ByteBuffer?
    var fragmentCount = 0
    var pongs = PongQueue()

    init(id: String, channel: Channel, listener: any LanListener, delivery: DispatchQueue? = nil) {
        self.id = id
        self.channel = channel
        self.listener = listener
        self.delivery = delivery ?? DispatchQueue(label: "lanserver.phone.\(id)")
    }

    // stop() and the server's end: the phone is silent, so no event reaches the listener again.
    func silence() {
        lock.withLock { silent = true }
    }

    var isSilent: Bool {
        lock.withLock { silent }
    }

    // True once, and only when the close event is due. The phone is silent from then on.
    func claimCloseEvent() -> Bool {
        lock.withLock {
            let due = closeEventDue && !silent
            closeEventDue = false
            silent = true
            return due
        }
    }

    // Event loop: the open event, first in the phone's queue.
    func announceOpen() {
        delivery.async { [self] in
            let due = lock.withLock {
                closeEventDue = !silent
                return closeEventDue
            }
            if due { listener.open(id: id) }
        }
    }

    // Event loop: the message goes into the inbox; False when the inbox is full and reading must stop.
    func admit(_ text: String) -> Bool {
        lock.withLock {
            inbox.append(text)
            return inbox.reading
        }
    }

    // Delivery queue: one admitted message, in order. Reading goes on again on the event loop once
    // the inbox is worked off below half, unless a newer pause has been decided in the meantime.
    func deliverNext() {
        let (text, paused) = lock.withLock { (inbox.next(), !inbox.reading) }
        if let text, !isSilent {
            listener.message(id: id, text: text)
        }
        if paused {
            channel.eventLoop.execute { [self] in
                let resume = lock.withLock { inbox.resumeIfWorkedOff() }
                if resume {
                    channel.setOption(ChannelOptions.autoRead, value: true).whenFailure { _ in }
                }
            }
        }
    }

    // Event loop: the phone is gone; the close event follows its queued messages.
    func announceClose() {
        delivery.async { [self] in
            if claimCloseEvent() { listener.close(id: id) }
        }
    }

    // stop(): returns when the event that is being delivered has ended. A listener must not block an event on stop().
    func waitUntilDelivered() async {
        await withCheckedContinuation { continuation in
            delivery.async { continuation.resume() }
        }
    }

    // Event loop only: one close frame. The connection ends when the frame is written or, when the host closes,
    // when the phone answers it; in any case after the delay, also when the phone does not read.
    func close(code: UInt16?, reason: String = "", after delay: TimeAmount, awaitAnswer: Bool = false) {
        guard !closing else { return }
        closing = true
        var data = channel.allocator.buffer(capacity: 2 + reason.utf8.count)
        if let code {
            data.writeInteger(code)
            data.writeString(reason)
        }
        let channel = self.channel
        _ = channel.eventLoop.scheduleTask(in: delay) { channel.close(promise: nil) }
        channel.writeAndFlush(WebSocketFrame(fin: true, opcode: .connectionClose, data: data)).whenComplete { result in
            if case .success = result, awaitAnswer { return }
            channel.close(promise: nil)
        }
    }

    // The server closes the listener's phones itself: the close event is delivered before the
    // listener is told that the server stopped, so this waits for the queue.
    func closeNow() {
        delivery.sync { [self] in
            if claimCloseEvent() { listener.close(id: id) }
        }
    }

    // Event loop only. A phone that does not read gets at most 256 queued messages; the 257th closes it.
    func enqueue(_ text: String) {
        guard channel.isActive, !closing else { return }
        if queued >= Self.maxQueued {
            channel.close(promise: nil)
            return
        }
        queued += 1
        let frame = WebSocketFrame(fin: true, opcode: .text, data: channel.allocator.buffer(string: text))
        channel.writeAndFlush(frame).whenComplete { [self] _ in
            queued -= 1
        }
    }

    // On the event loop: one pong at a time; while one is being written, only the latest ping is kept.
    func answerPing(_ payload: ByteBuffer) {
        guard let next = pongs.ping(payload) else { return }
        sendPong(next)
    }

    private func sendPong(_ payload: ByteBuffer) {
        channel.writeAndFlush(WebSocketFrame(fin: true, opcode: .pong, data: payload)).whenComplete { [self] _ in
            if let next = pongs.finished() {
                sendPong(next)
            }
        }
    }
}

// The pong state of one phone, as a pure value so its limit can be tested.
struct PongQueue {
    private var inFlight = false
    private var latest: ByteBuffer?

    // The payload to send now, or nil when a pong is being written and this ping waits as the latest.
    mutating func ping(_ payload: ByteBuffer) -> ByteBuffer? {
        if inFlight {
            latest = payload
            return nil
        }
        inFlight = true
        return payload
    }

    // A pong is written: the latest waiting ping, if any, goes next.
    mutating func finished() -> ByteBuffer? {
        if let next = latest {
            latest = nil
            return next
        }
        inFlight = false
        return nil
    }

    var waiting: Bool { latest != nil }
}

// Messages admitted but not yet given to the listener: at most 256 or 1 MiB. Above that reading
// stops until half of the queue is worked off. Resuming is an explicit step, so a newer pause wins.
struct InboundQueue {
    static let maxMessages = 256
    static let maxBytes = 1 << 20

    private var items: [String] = []
    private var bytes = 0
    private(set) var reading = true

    var full: Bool { items.count >= Self.maxMessages || bytes >= Self.maxBytes }
    var halfWorkedOff: Bool { items.count <= Self.maxMessages / 2 && bytes <= Self.maxBytes / 2 }
    var count: Int { items.count }

    mutating func append(_ text: String) {
        items.append(text)
        bytes += text.utf8.count
        if full { reading = false }
    }

    mutating func next() -> String? {
        guard !items.isEmpty else { return nil }
        let text = items.removeFirst()
        bytes -= text.utf8.count
        return text
    }

    // True when reading may go on again; the caller starts it.
    mutating func resumeIfWorkedOff() -> Bool {
        guard !reading && halfWorkedOff else { return false }
        reading = true
        return true
    }
}
