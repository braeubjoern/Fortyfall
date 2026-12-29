import NIOCore
import NIOEmbedded
import NIOPosix
import NIOWebSocket
import XCTest
@testable import LanServer

final class LimitsTests: XCTestCase {
    private func payload(_ text: String) -> ByteBuffer {
        ByteBuffer(string: text)
    }

    func testOnlyOnePongIsWrittenAtATime() {
        var pongs = PongQueue()
        XCTAssertEqual(pongs.ping(payload("1"))?.getString(at: 0, length: 1), "1")
        XCTAssertNil(pongs.ping(payload("2")))
        XCTAssertNil(pongs.ping(payload("3")))
        XCTAssertTrue(pongs.waiting)
        // The latest ping wins: 2 is dropped, 3 goes next.
        XCTAssertEqual(pongs.finished()?.getString(at: 0, length: 1), "3")
        XCTAssertNil(pongs.finished())
        XCTAssertFalse(pongs.waiting)
        XCTAssertEqual(pongs.ping(payload("4"))?.getString(at: 0, length: 1), "4")
    }

    func testInboxHoldsAtMost256MessagesThenStopsReadingUntilHalfIsWorkedOff() {
        var inbox = InboundQueue()
        for i in 0..<255 { inbox.append("\(i)") }
        XCTAssertTrue(inbox.reading)
        inbox.append("255")
        XCTAssertFalse(inbox.reading)
        for _ in 0..<127 { _ = inbox.next() }
        XCTAssertFalse(inbox.reading)
        _ = inbox.next()
        XCTAssertFalse(inbox.reading)
        XCTAssertTrue(inbox.resumeIfWorkedOff())
        XCTAssertTrue(inbox.reading)
    }

    func testInboxHoldsAtMostOneMiBOfText() {
        var inbox = InboundQueue()
        let big = String(repeating: "x", count: 512 * 1024)
        inbox.append(big)
        XCTAssertTrue(inbox.reading)
        inbox.append(big)
        XCTAssertFalse(inbox.reading)
        XCTAssertEqual(inbox.count, 2)
    }

    func testNoPhoneIsAddedAfterTheServerEndedByItself() {
        let recorder = RecordingListener()
        let registry = LanRegistry(listener: recorder)
        registry.listenerClosed()
        XCTAssertFalse(registry.addPhone(LanConnection(id: "9", channel: EmbeddedChannel(), listener: recorder)))
        XCTAssertEqual(recorder.all, ["stopped NETWORK"])
    }

    func testAPhoneThatWasNeverOpenedGivesNoCloseEvent() {
        let recorder = RecordingListener()
        let phone = LanConnection(id: "9", channel: EmbeddedChannel(), listener: recorder)
        phone.closeNow()
        phone.announceOpen()
        phone.closeNow()
        XCTAssertEqual(recorder.all, [])
    }

    func testOnlyNetworkAndPortErrorsComeFromStart() {
        let inUse = IOError(errnoCode: EADDRINUSE, reason: "bind")
        XCTAssertEqual(LanServer.error(for: inUse), .port)
        for code in [EACCES, ECONNRESET, ENETDOWN, EADDRNOTAVAIL] {
            XCTAssertEqual(LanServer.error(for: IOError(errnoCode: code, reason: "bind")).code, "NETWORK")
        }
        struct Other: Error {}
        XCTAssertEqual(LanServer.error(for: Other()).code, "NETWORK")
    }

    func testSilencedPhoneGivesNoMessages() throws {
        let recorder = WebSocketHandlerTests.Recorder()
        let channel = EmbeddedChannel()
        try channel.connect(to: SocketAddress(ipAddress: "127.0.0.1", port: 9)).wait()
        let phone = LanConnection(id: "1", channel: channel, listener: recorder)
        let registry = LanRegistry(listener: recorder)
        try channel.pipeline.addHandler(WebSocketHandler(connection: phone, registry: registry)).wait()
        phone.silence()
        try channel.writeInbound(WebSocketFrame(fin: true, opcode: .text, data: ByteBuffer(string: "late")))
        XCTAssertEqual(recorder.events, [])
    }

    func testWhenTheServerEndsItselfEveryPhoneIsClosedBeforeStopped() throws {
        let recorder = WebSocketHandlerTests.Recorder()
        let registry = LanRegistry(listener: recorder)
        let channel = EmbeddedChannel()
        try channel.connect(to: SocketAddress(ipAddress: "127.0.0.1", port: 9)).wait()
        let phone = LanConnection(id: "7", channel: channel, listener: recorder)
        XCTAssertTrue(registry.addPhone(phone))
        phone.announceOpen()
        registry.listenerClosed()
        XCTAssertEqual(recorder.events, ["open 7", "close 7", "stopped NETWORK"])
        // Nothing comes after stopped: the phone is silent, so its own close adds no event.
        channel.close(promise: nil)
        _ = try? channel.finish()
        XCTAssertEqual(recorder.events, ["open 7", "close 7", "stopped NETWORK"])
    }

    func testAPhoneIsNotAddedOnceTheServerStops() throws {
        let recorder = WebSocketHandlerTests.Recorder()
        let registry = LanRegistry(listener: recorder)
        let channel = EmbeddedChannel()
        try channel.connect(to: SocketAddress(ipAddress: "127.0.0.1", port: 9)).wait()
        registry.markStopping()
        XCTAssertFalse(registry.addPhone(LanConnection(id: "9", channel: channel, listener: recorder)))
        XCTAssertNil(registry.phone("9"))
    }

    func testTheListenerGetsTheMessagesOnThePhonesOwnQueue() throws {
        let key = DispatchSpecificKey<Bool>()
        let queue = DispatchQueue(label: "test.phone")
        queue.setSpecific(key: key, value: true)
        let recorder = ThreadRecorder(key: key)
        let channel = EmbeddedChannel()
        try channel.connect(to: SocketAddress(ipAddress: "127.0.0.1", port: 9)).wait()
        let phone = LanConnection(id: "3", channel: channel, listener: recorder, delivery: queue)
        try channel.pipeline.addHandler(WebSocketHandler(connection: phone, registry: LanRegistry(listener: recorder))).wait()
        try channel.writeInbound(WebSocketFrame(fin: true, opcode: .text, data: ByteBuffer(string: "hi")))
        queue.sync {}
        XCTAssertEqual(recorder.onOwnQueue, [true])
    }
}

final class ThreadRecorder: LanListener, @unchecked Sendable {
    private let lock = NSLock()
    private let key: DispatchSpecificKey<Bool>
    private var flags: [Bool] = []
    init(key: DispatchSpecificKey<Bool>) { self.key = key }
    var onOwnQueue: [Bool] { lock.withLock { flags } }
    func open(id: String) {}
    func message(id: String, text: String) {
        let flag = DispatchQueue.getSpecific(key: key) == true
        lock.withLock { flags.append(flag) }
    }
    func close(id: String) {}
    func stopped(reason: String, message: String) {}
}
