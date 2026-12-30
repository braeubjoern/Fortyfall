import XCTest
@testable import LanServer

final class LanRulesTests: XCTestCase {
    let routes = ["/play": "play.html", "/about": "about.html"]

    func testPagesAndRedirect() {
        XCTAssertEqual(LanRules.route(target: "/play", routes: routes), .file("play.html"))
        XCTAssertEqual(LanRules.route(target: "/play?x=1", routes: routes), .file("play.html"))
        XCTAssertEqual(LanRules.route(target: "/socket.io/socket.io.js", routes: routes), .file("socket.io/socket.io.js"))
        XCTAssertEqual(LanRules.route(target: "/", routes: routes), .redirect)
    }

    func testDoubleSlashIsBadRequest() {
        XCTAssertEqual(LanRules.route(target: "//host.js", routes: routes), .badRequest)
        XCTAssertEqual(LanRules.route(target: "/css//site.css", routes: routes), .badRequest)
    }

    func testEscapesNullBytesBackslashesAndDotSegmentsAreNotFound() {
        for target in ["/../host.js", "/..%2fhost.js", "/%2e%2e/host.js", "/..\\host.js", "/play%00.html",
                       "/css/../../host.js", "/./play.html", "/css/", "/.hidden", "/a b.html", "/play.html%00"] {
            XCTAssertEqual(LanRules.route(target: target, routes: routes), .notFound, target)
        }
    }

    func testHostNames() {
        XCTAssertTrue(LanRules.hostAllowed("192.168.1.5:8080"))
        XCTAssertTrue(LanRules.hostAllowed("localhost:8080"))
        XCTAssertTrue(LanRules.hostAllowed("phone.local:80"))
        XCTAssertTrue(LanRules.hostAllowed("[::1]:8080"))
        XCTAssertFalse(LanRules.hostAllowed("example.com"))
        XCTAssertFalse(LanRules.hostAllowed("evil.example.com:80"))
        XCTAssertFalse(LanRules.hostAllowed("localhost.evil.com"))
        XCTAssertFalse(LanRules.hostAllowed("x.local.example.com"))
        XCTAssertFalse(LanRules.hostAllowed("192.168.1.256"))
        XCTAssertFalse(LanRules.hostAllowed(nil))
    }

    func testOriginMustBeTheHostItself() {
        XCTAssertTrue(LanRules.originAllowed("http://192.168.1.5:8080", host: "192.168.1.5:8080"))
        XCTAssertTrue(LanRules.originAllowed("http://phone.local", host: "phone.local"))
        XCTAssertTrue(LanRules.originAllowed("http://phone.local:80", host: "phone.local"))
        XCTAssertFalse(LanRules.originAllowed(nil, host: "phone.local"))
        XCTAssertFalse(LanRules.originAllowed("null", host: "phone.local"))
        XCTAssertFalse(LanRules.originAllowed("http://example.com", host: "phone.local"))
        XCTAssertFalse(LanRules.originAllowed("http://192.168.1.5:8081", host: "192.168.1.5:8080"))
    }

    func testWebSocketKeyIsSixteenBytesOfBase64() {
        XCTAssertTrue(LanRules.validKey("dGhlIHNhbXBsZSBub25jZQ=="))
        XCTAssertFalse(LanRules.validKey("broken"))
        XCTAssertFalse(LanRules.validKey(""))
    }

    func testRoutesOfTheDefaultMatchRoutesJson() throws {
        let file = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("routes.json")
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any]
        let lan = try XCTUnwrap(json?["lan"] as? [String: String])
        XCTAssertEqual(lan, LanServer.defaultRoutes)
    }
}
