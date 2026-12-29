import NIOCore
import NIOEmbedded
import NIOWebSocket
import XCTest
@testable import LanServer

final class WebSocketHandlerTests: XCTestCase {
    final class Recorder: LanListener, @unchecked Sendable {
        // The phone's events come on this queue in these tests; reading the events waits for it.
        let queue = DispatchQueue(label: "test.recorder")
        private let lock = NSLock()
        private var items: [String] = []
        var events: [String] { queue.sync { lock.withLock { items } } }
        private func add(_ text: String) { lock.withLock { items.append(text) } }
        func open(id: String) { add("open \(id)") }
        func message(id: String, text: String) { add("message \(id) \(text)") }
        func close(id: String) { add("close \(id)") }
        func stopped(reason: String, message: String) { add("stopped \(reason)") }
    }

    private func setUp(open: Bool = false) throws -> (EmbeddedChannel, Recorder) {
        let recorder = Recorder()
        let channel = EmbeddedChannel()
        try channel.connect(to: SocketAddress(ipAddress: "127.0.0.1", port: 9)).wait()
        let connection = LanConnection(id: "1", channel: channel, listener: recorder, delivery: recorder.queue)
        if open { connection.announceOpen() }
        try channel.pipeline.addHandler(WebSocketHandler(connection: connection, registry: LanRegistry(listener: recorder))).wait()
        return (channel, recorder)
    }

    private func client(_ opcode: WebSocketOpcode, _ data: [UInt8], fin: Bool = true) -> WebSocketFrame {
        WebSocketFrame(fin: fin, opcode: opcode, maskKey: nil, data: ByteBuffer(bytes: data))
    }

    private func closeCode(_ channel: EmbeddedChannel) throws -> UInt16? {
        guard let frame = try channel.readOutbound(as: WebSocketFrame.self), frame.opcode == .connectionClose else {
            return nil
        }
        var data = frame.data
        return data.readInteger(as: UInt16.self)
    }

    func testMessageOf65536BytesIsKept() throws {
        let (channel, recorder) = try setUp()
        let text = String(repeating: "a", count: 65536)
        try channel.writeInbound(client(.text, Array(text.utf8)))
        XCTAssertTrue(channel.isActive)
        XCTAssertEqual(recorder.events.last, "message 1 " + text)
    }

    func testFragmentsOver65536BytesCloseWith1009BeforeTheyAreKept() throws {
        let (channel, recorder) = try setUp()
        try channel.writeInbound(client(.text, Array(repeating: 97, count: 40000), fin: false))
        try channel.writeInbound(client(.continuation, Array(repeating: 97, count: 25537)))
        XCTAssertFalse(channel.isActive)
        XCTAssertEqual(try closeCode(channel), 1009)
        XCTAssertFalse(recorder.events.contains { $0.hasPrefix("message") })
    }

    func testFragmentsAddUpToOneMessage() throws {
        let (channel, recorder) = try setUp()
        try channel.writeInbound(client(.text, Array("ab".utf8), fin: false))
        try channel.writeInbound(client(.continuation, Array("cd".utf8)))
        XCTAssertEqual(recorder.events.last, "message 1 abcd")
    }

    func testBinaryMessageClosesWith1003() throws {
        let (channel, recorder) = try setUp()
        try channel.writeInbound(client(.binary, [1, 2, 3]))
        XCTAssertFalse(channel.isActive)
        XCTAssertEqual(try closeCode(channel), 1003)
        XCTAssertEqual(recorder.events.filter { $0.hasPrefix("message") }.count, 0)
    }

    func testInvalidUTF8ClosesWith1007() throws {
        let (channel, _) = try setUp()
        try channel.writeInbound(client(.text, [0xff, 0xfe]))
        XCTAssertFalse(channel.isActive)
        XCTAssertEqual(try closeCode(channel), 1007)
    }

    func testPingIsAnsweredWithPong() throws {
        let (channel, _) = try setUp()
        try channel.writeInbound(client(.ping, Array("hi".utf8)))
        let pong = try XCTUnwrap(try channel.readOutbound(as: WebSocketFrame.self))
        XCTAssertEqual(pong.opcode, .pong)
        XCTAssertEqual(String(buffer: pong.data), "hi")
        XCTAssertTrue(channel.isActive)
    }

    func testCloseFromPhoneIsEchoedAndClosesOnce() throws {
        let (channel, recorder) = try setUp(open: true)
        var code = ByteBuffer()
        code.writeInteger(UInt16(1000))
        try channel.writeInbound(WebSocketFrame(fin: true, opcode: .connectionClose, maskKey: nil, data: code))
        XCTAssertEqual(try closeCode(channel), 1000)
        XCTAssertFalse(channel.isActive)
        XCTAssertEqual(recorder.events.filter { $0.hasPrefix("close") }, ["close 1"])
    }

    func testEventsKeepTheOrderOfTheMessages() throws {
        let (channel, recorder) = try setUp()
        for i in 0..<100 {
            try channel.writeInbound(client(.text, Array("\(i)".utf8)))
        }
        XCTAssertEqual(recorder.events, (0..<100).map { "message 1 \($0)" })
    }

    func testAfterAProtocolErrorTheFramesAreIgnoredAndOneCloseIsSent() throws {
        let (channel, recorder) = try setUp()
        try channel.writeInbound(client(.binary, [1, 2, 3]))
        XCTAssertEqual(try closeCode(channel), 1003)
        // The channel is ending: a later frame is never handed on, and no second close frame goes out.
        _ = try? channel.writeInbound(client(.text, Array("late".utf8)))
        _ = try? channel.writeInbound(client(.binary, [9]))
        XCTAssertEqual(recorder.events.filter { $0.hasPrefix("message") }, [])
        XCTAssertNil(try channel.readOutbound(as: WebSocketFrame.self))
    }

    func testAMessageOfOneThousandTwentyFiveFragmentsIsClosedWith1009() throws {
        let (channel, _) = try setUp()
        try channel.writeInbound(client(.text, [97], fin: false))
        for _ in 0..<1023 {
            try channel.writeInbound(client(.continuation, [97], fin: false))
        }
        XCTAssertTrue(channel.isActive)
        try channel.writeInbound(client(.continuation, [97]))
        XCTAssertEqual(try closeCode(channel), 1009)
    }

    func testAMessageOfOneThousandTwentyFourFragmentsIsKept() throws {
        let (channel, recorder) = try setUp()
        try channel.writeInbound(client(.text, [97], fin: false))
        for _ in 0..<1022 {
            try channel.writeInbound(client(.continuation, [97], fin: false))
        }
        try channel.writeInbound(client(.continuation, [97]))
        XCTAssertEqual(recorder.events.last, "message 1 " + String(repeating: "a", count: 1024))
    }
}
