import NIOCore
import NIOPosix
import XCTest
@testable import LanServer

final class ServerTests: XCTestCase {
    var root: String!
    var server: LanServer!
    var listener: RecordingListener!

    override func setUp() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("lanserver-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir.appendingPathComponent("socket.io"), withIntermediateDirectories: true)
        try "<html>play</html>".write(to: dir.appendingPathComponent("play.html"), atomically: true, encoding: .utf8)
        try "<html>about</html>".write(to: dir.appendingPathComponent("about.html"), atomically: true, encoding: .utf8)
        try "console.log(1)".write(to: dir.appendingPathComponent("socket.io/socket.io.js"), atomically: true, encoding: .utf8)
        root = dir.path
        server = LanServer()
        listener = RecordingListener()
    }

    override func tearDown() async throws {
        await server.stop()
        try? FileManager.default.removeItem(atPath: root)
    }

    private func start(port: Int = 0) async throws -> LanStart {
        try await server.start(port: port, root: root, listener: listener)
    }

    func testStartGivesThePortAndAddresses() async throws {
        let started = try await start()
        XCTAssertGreaterThan(started.port, 0)
        let running = await server.isRunning()
        XCTAssertTrue(running)
        XCTAssertFalse(started.addresses.isEmpty)
    }

    func testStartTwiceIsRefused() async throws {
        _ = try await start()
        do {
            _ = try await start()
            XCTFail("a second start must fail")
        } catch let error as LanServerError {
            XCTAssertEqual(error.code, "STARTED")
        }
    }

    func testStopIsIdempotentAndStartsAgainOnTheSamePort() async throws {
        let first = try await start()
        await server.stop()
        await server.stop()
        let running = await server.isRunning()
        XCTAssertFalse(running)
        let second = try await start(port: first.port)
        XCTAssertEqual(second.port, first.port)
    }

    func testPortInUseIsPortError() async throws {
        let first = try await start()
        let other = LanServer()
        do {
            _ = try await other.start(port: first.port, root: root, listener: listener)
            XCTFail("the port is in use")
        } catch let error as LanServerError {
            XCTAssertEqual(error.code, "PORT")
        }
        await other.stop()
    }

    func testPagesAndHeaders() async throws {
        let started = try await start()
        let (phone, status) = try await (TestPhone.connect(port: started.port, origin: nil))
        XCTAssertNil(phone)
        XCTAssertEqual(status, 403)
        let page = try await rawRequest(port: started.port, bytes: "GET /play HTTP/1.1\r\nHost: 127.0.0.1:\(started.port)\r\n\r\n")
        XCTAssertEqual(page, 200)
    }

    func testOrderOf5000MessagesInBothDirections() async throws {
        let started = try await start()
        let (phoneOpt, status) = try await TestPhone.connect(port: started.port, origin: "http://127.0.0.1:\(started.port)")
        XCTAssertEqual(status, 101)
        let phone = try XCTUnwrap(phoneOpt)
        for i in 0..<5000 { phone.send("\(i)") }
        let arrivedAll = await eventually(10) { self.listener.all.count >= 5001 }
        XCTAssertTrue(arrivedAll)
        let id = try XCTUnwrap(listener.all.first?.dropFirst("open ".count))
        XCTAssertEqual(listener.all.first, "open \(id)")
        XCTAssertEqual(Array(listener.all.dropFirst()), (0..<5000).map { "message \(id) \($0)" })
        for i in 0..<5000 { try await server.send(id: String(id), text: "\(i)") }
        let back = await eventually(10) { phone.received.count >= 5000 }
        XCTAssertTrue(back)
        XCTAssertEqual(phone.received, (0..<5000).map { "\($0)" })
        phone.close()
    }

    func testOriginAndBrokenKeyAreRefusedWithoutTakingASlot() async throws {
        let started = try await start()
        let port = started.port
        for _ in 0..<40 {
            let status = try await rawRequest(port: port, bytes: "GET /ws HTTP/1.1\r\nHost: 127.0.0.1:\(port)\r\nOrigin: http://127.0.0.1:\(port)\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: broken\r\n\r\n")
            XCTAssertNotEqual(status, 101)
        }
        let (phone, status) = try await TestPhone.connect(port: port, origin: "http://127.0.0.1:\(port)")
        XCTAssertEqual(status, 101)
        XCTAssertNotNil(phone)
        phone?.close()
    }

    func testCloseEventOnceWhenBothSidesClose() async throws {
        let started = try await start()
        let (phoneOpt, _) = try await TestPhone.connect(port: started.port, origin: "http://127.0.0.1:\(started.port)")
        let phone = try XCTUnwrap(phoneOpt)
        _ = await eventually { self.listener.all.contains { $0.hasPrefix("open") } }
        let id = try XCTUnwrap(listener.all.first?.dropFirst("open ".count))
        phone.close()
        try? await server.close(id: String(id))
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(listener.all.filter { $0 == "close \(id)" }.count, 1)
    }

    func testThirtyThirdPhoneIsRefusedWith503() async throws {
        let started = try await start()
        let origin = "http://127.0.0.1:\(started.port)"
        var phones: [TestPhone] = []
        for _ in 0..<32 {
            let (phone, status) = try await TestPhone.connect(port: started.port, origin: origin)
            XCTAssertEqual(status, 101)
            phones.append(try XCTUnwrap(phone))
        }
        let (_, refused) = try await TestPhone.connect(port: started.port, origin: origin)
        XCTAssertEqual(refused, 503)
        phones.forEach { $0.close() }
    }

    func testStopEndsConnectionsWithoutCloseEvents() async throws {
        let started = try await start()
        let (phoneOpt, _) = try await TestPhone.connect(port: started.port, origin: "http://127.0.0.1:\(started.port)")
        let phone = try XCTUnwrap(phoneOpt)
        for i in 0..<200 { phone.send("\(i)") }
        _ = await eventually { phone.received.count > 0 || self.listener.all.count > 0 }
        await server.stop()
        try await Task.sleep(nanoseconds: 200_000_000)
        XCTAssertEqual(listener.all.filter { $0.hasPrefix("close") }.count, 0)
        let running = await server.isRunning()
        XCTAssertFalse(running)
    }

    func testPhoneThatDoesNotReadIsClosedAtTheTwoHundredFiftySeventhQueuedMessage() async throws {
        let started = try await start()
        let (phoneOpt, _) = try await TestPhone.connect(port: started.port, origin: "http://127.0.0.1:\(started.port)", autoRead: false)
        let phone = try XCTUnwrap(phoneOpt)
        _ = await eventually { self.listener.all.contains { $0.hasPrefix("open") } }
        let id = try XCTUnwrap(listener.all.first?.dropFirst("open ".count))
        let big = String(repeating: "x", count: 64 * 1024)
        for _ in 0..<600 {
            try await server.send(id: String(id), text: big)
        }
        let closed = await eventually(10) { self.listener.all.contains("close \(id)") }
        XCTAssertTrue(closed)
        XCTAssertLessThan(phone.received.count, 600)
        phone.close()
    }

    func testNoMoreThan128TCPConnectionsAreKept() async throws {
        let started = try await start()
        var channels: [Channel] = []
        for _ in 0..<130 {
            channels.append(try await ClientBootstrap(group: TestPhone.group).connect(host: "127.0.0.1", port: started.port).get())
        }
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertEqual(channels.filter { $0.isActive }.count, 128)
        channels.forEach { $0.close(promise: nil) }
    }

    func testConcurrentStopsEndAfterTheServerIsDownAndStartAgainOnTheSamePort() async throws {
        let started = try await start()
        let port = started.port
        let srv: LanServer = server
        async let first: Void = srv.stop()
        async let second: Void = srv.stop()
        _ = await (first, second)
        let running = await server.isRunning()
        XCTAssertFalse(running)
        let again = try await start(port: port)
        XCTAssertEqual(again.port, port)
    }

    func testConnectionIdsAreNotUsedAgainAfterARestart() async throws {
        let first = try await start()
        let (phoneOpt, _) = try await TestPhone.connect(port: first.port, origin: "http://127.0.0.1:\(first.port)")
        _ = try XCTUnwrap(phoneOpt)
        _ = await eventually { self.listener.all.contains { $0.hasPrefix("open") } }
        let oldId = try XCTUnwrap(listener.all.first(where: { $0.hasPrefix("open") })).dropFirst("open ".count)
        await server.stop()
        let second = try await start(port: first.port)
        let (phone2Opt, _) = try await TestPhone.connect(port: second.port, origin: "http://127.0.0.1:\(second.port)")
        _ = try XCTUnwrap(phone2Opt)
        _ = await eventually { self.listener.all.filter { $0.hasPrefix("open") }.count == 2 }
        let newId = try XCTUnwrap(listener.all.last(where: { $0.hasPrefix("open") })).dropFirst("open ".count)
        XCTAssertNotEqual(oldId, newId)
    }

    func testAnUpgradeThatIsNotAWebSocketIsAnsweredAndClosed() async throws {
        let started = try await start()
        let result = try await rawExchange(port: started.port, bytes: "GET /play HTTP/1.1\r\nHost: 127.0.0.1:\(started.port)\r\nUpgrade: h2c\r\nConnection: Upgrade, HTTP2-Settings\r\n\r\n")
        XCTAssertEqual(result.status, 200)
        XCTAssertTrue(result.closed)
    }

    func testTheListenerCanRestartTheServerFromACallback() async throws {
        let flag = RecordingFlag()
        let restarting = RestartingListener(server: server, root: root, flag: flag)
        let started = try await server.start(port: 0, root: root, listener: restarting)
        restarting.port = started.port
        let (phoneOpt, _) = try await TestPhone.connect(port: started.port, origin: "http://127.0.0.1:\(started.port)")
        let phone = try XCTUnwrap(phoneOpt)
        phone.send("first")
        // The restart runs from the listener's callback; the server is up again on the same port.
        let back = await eventually(10) { flag.value }
        XCTAssertTrue(back)
        let running = await server.isRunning()
        XCTAssertTrue(running)
    }

    func testCloseFromTheHostTellsThePhoneWithACloseFrame() async throws {
        let started = try await start()
        let (joined, _) = try await TestPhone.connect(port: started.port, origin: "http://127.0.0.1:\(started.port)")
        let phone = try XCTUnwrap(joined)
        let opened = await eventually { self.listener.all.contains("open 1") }
        XCTAssertTrue(opened)
        try await server.close(id: "1")
        let closed = await eventually { phone.closeEvents == 1 && self.listener.all.last == "close 1" }
        XCTAssertTrue(closed)
        XCTAssertEqual(phone.closedByServer, 1000)
        XCTAssertEqual(listener.all, ["open 1", "close 1"])
    }

    func testStopWaitsForAnEventThatIsBeingDelivered() async throws {
        let slow = SlowListener()
        let started = try await server.start(port: 0, root: root, listener: slow)
        let (joined, _) = try await TestPhone.connect(port: started.port, origin: "http://127.0.0.1:\(started.port)")
        let phone = try XCTUnwrap(joined)
        phone.send("a")
        let begun = await eventually { slow.state == "begun" }
        XCTAssertTrue(begun)
        await server.stop()
        XCTAssertEqual(slow.state, "ended")
        phone.close()
    }

    func testLargeFileWithConnectionCloseArrivesWhole() async throws {
        let size = 24 * 1024 * 1024
        let big = Data(repeating: 0x61, count: size)
        try big.write(to: URL(fileURLWithPath: root).appendingPathComponent("big.bin"))
        let started = try await start()
        let body = try await slowBody(port: started.port, request: "GET /big.bin HTTP/1.1\r\nHost: 127.0.0.1:\(started.port)\r\nConnection: close\r\n\r\n")
        XCTAssertEqual(body, size)
    }

    func testAnAnswerThatNobodyReadsIsClosedWhenNothingIsWritten() async throws {
        let size = 32 * 1024 * 1024
        try Data(repeating: 0x62, count: size).write(to: URL(fileURLWithPath: root).appendingPathComponent("huge.bin"))
        let quick = LanServer(routes: LanServer.defaultRoutes, timing: LanTiming(head: .seconds(10), progress: .milliseconds(1500), closeDelay: .seconds(1)))
        let started = try await quick.start(port: 0, root: root, listener: listener)
        let counter = ByteCounter()
        let channel = try await ClientBootstrap(group: TestPhone.group)
            .channelOption(ChannelOptions.autoRead, value: false)
            .connect(host: "127.0.0.1", port: started.port).get()
        try await channel.pipeline.addHandler(CountingHandler(counter: counter)).get()
        var buffer = channel.allocator.buffer(capacity: 128)
        buffer.writeString("GET /huge.bin HTTP/1.1\r\nHost: 127.0.0.1:\(started.port)\r\n\r\n")
        try await channel.writeAndFlush(buffer).get()
        // The phone reads nothing for four seconds; the server gives up on it after its progress limit.
        try await Task.sleep(nanoseconds: 4_000_000_000)
        try await channel.setOption(ChannelOptions.autoRead, value: true).get()
        let ended = await eventually(20) { counter.ended }
        XCTAssertTrue(ended)
        XCTAssertLessThan(counter.body, size)
        channel.close(promise: nil)
        await quick.stop()
    }
}

final class RecordingFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var set = false
    var value: Bool { lock.withLock { set } }
    func mark() { lock.withLock { set = true } }
}

// Restarts the server from its own callback, the way an app would after a network change.
final class RestartingListener: LanListener, @unchecked Sendable {
    let server: LanServer
    var port = 0
    let root: String
    let flag: RecordingFlag
    init(server: LanServer, root: String, flag: RecordingFlag) {
        self.server = server
        self.root = root
        self.flag = flag
    }
    func open(id: String) {}
    func message(id: String, text: String) {
        let server = self.server, port = self.port, root = self.root, flag = self.flag
        Task {
            await server.stop()
            _ = try? await server.start(port: port, root: root, listener: RecordingListener())
            flag.mark()
        }
    }
    func close(id: String) {}
    func stopped(reason: String, message: String) {}
}

// Takes half a second for a message.
private final class SlowListener: LanListener, @unchecked Sendable {
    private let lock = NSLock()
    private var value = "idle"
    var state: String { lock.withLock { value } }
    func open(id: String) {}
    func message(id: String, text: String) {
        lock.withLock { value = "begun" }
        Thread.sleep(forTimeInterval: 0.5)
        lock.withLock { value = "ended" }
    }
    func close(id: String) {}
    func stopped(reason: String, message: String) {}
}
