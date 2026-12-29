import NIOCore

// First handler of every phone connection, in front of the HTTP decoder. The bytes of a request
// head are counted before anything is decoded or kept. The limit of 10 seconds runs from the start
// of the connection, or from the end of the last answer, until the whole request is read (its
// body included): requestFinished() stops it, responseFinished() starts it again.
final class HeadGuard: ChannelInboundHandler, RemovableChannelHandler {
    typealias InboundIn = ByteBuffer
    typealias InboundOut = ByteBuffer

    static let maxHeadBytes = 16 * 1024

    private let timeout: TimeAmount
    // Event loop only.
    private var channel: Channel?
    private var timer: Scheduled<Void>?
    private var headBytes = 0
    private var lineBytes = 0
    private var lastByte: UInt8 = 0
    private var sawRequestLine = false

    init(timeout: TimeAmount = .seconds(10)) {
        self.timeout = timeout
    }

    func handlerAdded(context: ChannelHandlerContext) {
        channel = context.channel
        armTimer()
    }

    func handlerRemoved(context: ChannelHandlerContext) {
        cancelTimer()
        channel = nil
    }

    func channelInactive(context: ChannelHandlerContext) {
        cancelTimer()
        context.fireChannelInactive()
    }

    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        let buffer = unwrapInboundIn(data)
        guard countHeadBytes(buffer) else {
            // Nothing of the head is decoded, so nothing of it is kept.
            cancelTimer()
            channel?.close(promise: nil)
            return
        }
        context.fireChannelRead(data)
    }

    // The whole request is read: the connection now waits for its answer, which has its own limit.
    func requestFinished() {
        cancelTimer()
    }

    // A response is finished: the connection waits for its next request.
    func responseFinished() {
        armTimer()
    }

    // False when the head is over the limit. A head is a request line and then an empty line, LF or CRLF.
    // Empty lines before the request line are skipped, as RFC 7230 allows.
    private func countHeadBytes(_ buffer: ByteBuffer) -> Bool {
        for byte in buffer.readableBytesView {
            headBytes += 1
            if headBytes > Self.maxHeadBytes { return false }
            if byte == UInt8(ascii: "\n") {
                let emptyLine = lineBytes == 0 || (lineBytes == 1 && lastByte == UInt8(ascii: "\r"))
                lineBytes = 0
                if !emptyLine {
                    sawRequestLine = true
                } else if sawRequestLine {
                    headBytes = 0
                    sawRequestLine = false
                }
            } else {
                lineBytes += 1
            }
            lastByte = byte
        }
        return true
    }

    private func armTimer() {
        guard timer == nil, let channel else { return }
        timer = channel.eventLoop.scheduleTask(in: timeout) {
            channel.close(promise: nil)
        }
    }

    private func cancelTimer() {
        timer?.cancel()
        timer = nil
    }
}
