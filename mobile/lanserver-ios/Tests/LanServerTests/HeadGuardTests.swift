import NIOCore
import NIOEmbedded
import XCTest
@testable import LanServer

final class HeadGuardTests: XCTestCase {
    // An EmbeddedChannel is only active once it is connected.
    private func connected(_ handler: ChannelHandler) throws -> EmbeddedChannel {
        let channel = EmbeddedChannel(handler: handler)
        try channel.connect(to: SocketAddress(ipAddress: "127.0.0.1", port: 9)).wait()
        return channel
    }

    // Stops the limit the way the request decoder does once the whole request is read.
    private func guardHandler_(_ channel: EmbeddedChannel) {
        channel.pipeline.handler(type: HeadGuard.self).whenSuccess { $0.requestFinished() }
    }

    private func head(bytes: Int) -> String {
        let fixed = "GET /play HTTP/1.1\r\nHost: 192.168.1.5\r\nX-Pad: "
        let end = "\r\n\r\n"
        return fixed + String(repeating: "a", count: bytes - fixed.utf8.count - end.utf8.count) + end
    }

    func testHeadOf16KiBIsKept() throws {
        let channel = try connected(HeadGuard())
        try channel.writeInbound(ByteBuffer(string: head(bytes: 16 * 1024)))
        XCTAssertTrue(channel.isActive)
        XCTAssertEqual(try channel.readInbound(as: ByteBuffer.self)?.readableBytes, 16 * 1024)
    }

    func testHeadOver16KiBClosesAndIsNotForwarded() throws {
        let channel = try connected(HeadGuard())
        try? channel.writeInbound(ByteBuffer(string: head(bytes: 16 * 1024 + 1)))
        XCTAssertFalse(channel.isActive)
        XCTAssertNil(try channel.readInbound(as: ByteBuffer.self))
    }

    func testLimitCountsBytesAcrossReads() throws {
        let channel = try connected(HeadGuard())
        let text = Array(head(bytes: 16 * 1024 + 1).utf8)
        var start = 0
        while start < text.count {
            let end = min(start + 1000, text.count)
            try? channel.writeInbound(ByteBuffer(bytes: text[start..<end]))
            start = end
        }
        XCTAssertFalse(channel.isActive)
    }

    func testNoCompleteRequestIn10SecondsCloses() throws {
        let channel = try connected(HeadGuard())
        channel.embeddedEventLoop.advanceTime(by: .milliseconds(9_900))
        XCTAssertTrue(channel.isActive)
        channel.embeddedEventLoop.advanceTime(by: .milliseconds(200))
        XCTAssertFalse(channel.isActive)
    }

    func testCompleteHeadStopsTheTimer() throws {
        let channel = try connected(HeadGuard())
        try channel.writeInbound(ByteBuffer(string: "GET / HTTP/1.1\r\nHost: a\r\n\r\n"))
        guardHandler_(channel)
        channel.embeddedEventLoop.advanceTime(by: .seconds(60))
        XCTAssertTrue(channel.isActive)
    }

    func testBareLineFeedsEndTheHeadToo() throws {
        let channel = try connected(HeadGuard())
        try channel.writeInbound(ByteBuffer(string: "GET / HTTP/1.1\nHost: a\n\n"))
        guardHandler_(channel)
        channel.embeddedEventLoop.advanceTime(by: .seconds(60))
        XCTAssertTrue(channel.isActive)
    }

    func testFinishedResponseStartsTheTimerAgain() throws {
        let guardHandler = HeadGuard()
        let channel = try connected(guardHandler)
        try channel.writeInbound(ByteBuffer(string: "GET / HTTP/1.1\r\nHost: a\r\n\r\n"))
        guardHandler.requestFinished()
        channel.embeddedEventLoop.advanceTime(by: .seconds(60))
        XCTAssertTrue(channel.isActive)
        guardHandler.responseFinished()
        channel.embeddedEventLoop.advanceTime(by: .seconds(10))
        XCTAssertFalse(channel.isActive)
    }

    func testBlankLineBeforeTheRequestLineDoesNotEndTheLimit() throws {
        let channel = try connected(HeadGuard())
        try channel.writeInbound(ByteBuffer(string: "\r\n"))
        channel.embeddedEventLoop.advanceTime(by: .milliseconds(10_100))
        XCTAssertFalse(channel.isActive)
    }

    func testAnnouncedBodyThatNeverComesEndsTheLimit() throws {
        let channel = try connected(HeadGuard())
        try channel.writeInbound(ByteBuffer(string: "POST /play HTTP/1.1\r\nHost: a\r\nContent-Length: 5\r\n\r\n"))
        channel.embeddedEventLoop.advanceTime(by: .milliseconds(10_100))
        XCTAssertFalse(channel.isActive)
    }
}
