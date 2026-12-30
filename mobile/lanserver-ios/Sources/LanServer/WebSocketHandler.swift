import NIOCore
import NIOWebSocket
import Foundation

// The messages of one phone, in order. Frames come unmasked from the decoder; a message is kept
// only when it is complete, within 65536 bytes and within 1024 fragments, each checked before it is added.
// After a broken rule the phone is closing: its later frames are ignored and the connection ends.
final class WebSocketHandler: ChannelInboundHandler {
    typealias InboundIn = WebSocketFrame
    typealias OutboundOut = WebSocketFrame

    static let maxMessageBytes = 65536
    static let maxFragments = 1024

    private let connection: LanConnection
    private let registry: LanRegistry

    init(connection: LanConnection, registry: LanRegistry) {
        self.connection = connection
        self.registry = registry
    }

    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        let frame = unwrapInboundIn(data)
        guard !connection.closing else {
            // The answer to the close of the host: nothing more to wait for.
            if frame.opcode == .connectionClose { context.close(promise: nil) }
            return
        }
        let payload = frame.unmaskedData
        switch frame.opcode {
        case .text, .binary, .continuation:
            dataFrame(frame, payload, context: context)
        case .ping:
            connection.answerPing(payload)
        case .pong:
            break
        case .connectionClose:
            let code = payload.readableBytes >= 2 ? payload.getInteger(at: payload.readerIndex, as: UInt16.self) : nil
            close(context, code: code)
        default:
            close(context, code: 1002)
        }
    }

    private func dataFrame(_ frame: WebSocketFrame, _ payload: ByteBuffer, context: ChannelHandlerContext) {
        switch frame.opcode {
        case .binary:
            close(context, code: 1003, reason: "binary")
        case .text:
            guard connection.fragments == nil else { return close(context, code: 1002) }
            if frame.fin {
                deliver(payload, context: context)
            } else {
                guard payload.readableBytes <= Self.maxMessageBytes else { return close(context, code: 1009) }
                connection.fragments = payload
                connection.fragmentCount = 1
            }
        case .continuation:
            guard var message = connection.fragments else { return close(context, code: 1002) }
            connection.fragmentCount += 1
            guard connection.fragmentCount <= Self.maxFragments else { return close(context, code: 1009) }
            connection.fragments = nil
            guard message.readableBytes + payload.readableBytes <= Self.maxMessageBytes else {
                return close(context, code: 1009)
            }
            var rest = payload
            message.writeBuffer(&rest)
            if frame.fin {
                connection.fragmentCount = 0
                deliver(message, context: context)
            } else {
                connection.fragments = message
            }
        default:
            close(context, code: 1002)
        }
    }

    private func deliver(_ payload: ByteBuffer, context: ChannelHandlerContext) {
        guard let text = String(bytes: payload.readableBytesView, encoding: .utf8) else {
            return close(context, code: 1007)
        }
        guard !connection.isSilent else { return }
        if !connection.admit(text) {
            context.channel.setOption(ChannelOptions.autoRead, value: false).whenFailure { _ in }
        }
        connection.delivery.async { [connection] in connection.deliverNext() }
    }

    // RFC 6455 §5.5.1: a close is answered with a close, then the connection ends.
    private func close(_ context: ChannelHandlerContext, code: UInt16?, reason: String = "") {
        connection.close(code: code, reason: reason, after: registry.timing.closeDelay)
    }

    func errorCaught(context: ChannelHandlerContext, error: Error) {
        if let error = error as? NIOWebSocketError {
            close(context, code: error == .invalidFrameLength ? 1009 : 1002)
        } else {
            context.close(promise: nil)
        }
    }

    func channelInactive(context: ChannelHandlerContext) {
        connection.announceClose()
        registry.removePhone(connection.id)
        context.fireChannelInactive()
    }
}
