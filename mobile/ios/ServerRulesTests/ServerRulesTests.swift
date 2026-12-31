import XCTest
@testable import ServerRules

// The addresses are the ones of mobile/conformance/addresses.json, which the tests of the shell and of Android read too.
final class ServerRulesTests: XCTestCase {
    private struct Cases: Decodable {
        let opened: [[String]] // typed text, the page it opens
        let refused: [[String]] // typed text, the reason
    }

    private let cases: Cases = {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("conformance/addresses.json")
        return try! JSONDecoder().decode(Cases.self, from: Data(contentsOf: file))
    }()

    private func text(_ typed: String) -> String {
        switch ServerRules.check(typed) {
        case .address(let address): return address.text
        case .refused(let reason): return reason.rawValue
        }
    }

    func testAddresses() {
        XCTAssertFalse(cases.opened.isEmpty)
        for c in cases.opened { XCTAssertEqual(text(c[0]), c[1], c[0]) }
    }

    func testRefused() {
        XCTAssertFalse(cases.refused.isEmpty)
        for c in cases.refused { XCTAssertEqual(text(c[0]), c[1], c[0]) }
    }

    // What the shell sends is an address of ours already: the check must not change it.
    func testCheckedAddressStaysTheSame() {
        for c in cases.opened { XCTAssertEqual(text(c[1]), c[1]) }
    }

    func testLoopbackIsRefused() {
        for host in ["localhost", "LOCALHOST", "app.localhost", "127.0.0.1", "127.8.9.1", "[::1]", "[0:0:0:0:0:0:0:1]", "[::]",
                     "0.0.0.0", "[::ffff:127.0.0.1]", "[::ffff:7f00:1]", "[::127.0.0.1]"] {
            for typed in [host, "\(host):3000", "http://\(host):3000/play", "https://\(host)/play"] {
                XCTAssertEqual(text(typed), "app.addrInvalid", typed)
            }
        }
    }

    // Forms that WebKit reads as another host than they seem to name.
    func testTrickyHostsAreRefused() {
        for typed in ["http://2130706433/", "http://0x7f000001/", "http://0x7f.1/", "http://127.1/", "http://192.168.1/", "http://192.168.01.5/",
                      "http://localhost./", "http://127.0.0.1./", "http://192.168.1.5\\@example.org/", "http://192.168.1.5%2eexample.org/",
                      "http://example.org@192.168.1.5/", "http://192.168.1.5:80:80/", "http://[fe80::1%25en0]/", "http://[fe80::1", "http://fe80::1/",
                      "http://\u{ff11}27.0.0.1/", "http://n\u{e4}s/", "http://a..local/", "http://.local/", "http:///play", "http://192.168.1.5:0/",
                      "http://192.168.1.5:+80/", "http://192.168.1.5/\u{0}", "://nas"] {
            XCTAssertEqual(text(typed), "app.addrInvalid", typed)
        }
    }

    func testLocalAddresses() {
        for host in ["10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.0.1", "169.254.1.1", "100.64.0.1", "100.127.0.1", "[fd12::1]", "[febf::1]", "nas", "a.b.local"] {
            XCTAssertTrue(ServerRules.isLocal(host), host)
        }
        for host in ["11.1.2.3", "172.15.0.1", "192.169.0.1", "100.128.0.1", "[2001:db8::1]", "[fec0::1]", "local.example.org", "notlocal.org", "8.8.8.8"] {
            XCTAssertFalse(ServerRules.isLocal(host), host)
            XCTAssertEqual(text("http://\(host)/play"), "app.addrHttps", host)
        }
    }

    private let server = ServerOrigin(scheme: "http", host: "192.168.1.5", port: 3000)

    private func go(_ url: String, _ target: ServerRules.Target = .page, fromPage: Bool = true, tapped: Bool = true) -> ServerNavigation {
        ServerRules.navigation(url, in: server, target: target, fromPage: fromPage, tapped: tapped)
    }

    func testOnlyTheOpenedOriginLoads() {
        for url in ["http://192.168.1.5:3000/play", "http://192.168.1.5:3000", "HTTP://192.168.1.5:3000/about?a=\\#b"] {
            XCTAssertEqual(go(url, tapped: false), .load, url)
            XCTAssertEqual(go(url, .frame, fromPage: false, tapped: false), .load, url)
        }
        for url in ["http://192.168.1.5/play", "https://192.168.1.5:3000/play", "http://192.168.1.6:3000/", "http://192.168.1.5.example.org:3000/", "https://example.org/"] {
            XCTAssertEqual(go(url), .browser, url)
            XCTAssertEqual(go(url, .window), .browser, url)
            XCTAssertEqual(go(url, tapped: false), .drop, url)
            XCTAssertEqual(go(url, .frame), .drop, url)
        }
    }

    func testOtherSchemesAreDropped() {
        for url in ["file:///etc/hosts", "content://x", "intent://x#Intent;end", "javascript:alert(1)", "data:text/html,x", "blob:http://192.168.1.5:3000/1",
                    "capacitor://localhost/", "tel:123", "mailto:a@b.c", "about:blank", "http://192.168.1.5:3000@example.org/", "http://localhost:3000/", ""] {
            XCTAssertEqual(go(url), .drop, url)
            XCTAssertEqual(go(url, .window), .drop, url)
        }
        XCTAssertEqual(go("about:blank", .frame), .load)
        XCTAssertEqual(go("about:srcdoc", .frame), .load)
    }

    func testMenuOnlyFromTheMainFrame() {
        XCTAssertEqual(go("fortyfall-app://menu?x=1&y=2.5&w=44&h=44", tapped: false), .menu(ServerAnchor(x: 1, y: 2.5, width: 44, height: 44)))
        for url in ["fortyfall-app://menu", "fortyfall-app://menu?x=1", "fortyfall-app://menu?x=nan&y=1&w=1&h=1", "fortyfall-app://menu?x=1&y=1&w=-1&h=1",
                    "fortyfall-app://menu?x=1e99&y=1&w=1&h=1"] {
            XCTAssertEqual(go(url), .menu(nil), url)
        }
        XCTAssertEqual(go("fortyfall-app://menu", fromPage: false), .drop)
        XCTAssertEqual(go("fortyfall-app://menu", .frame), .drop)
        XCTAssertEqual(go("fortyfall-app://menu", .window), .drop)
        XCTAssertEqual(go("fortyfall-app://leave"), .leave)
        XCTAssertEqual(go("fortyfall-app://leave", fromPage: false), .drop)
        XCTAssertEqual(go("fortyfall-app://leave", .frame), .drop)
        XCTAssertEqual(go("fortyfall-app://menus"), .drop)
    }

    func testRedirectOnlyToHttpsOfTheSameHost() {
        let nas = ServerOrigin(scheme: "http", host: "nas.local", port: 80)
        XCTAssertEqual(ServerRules.upgrade(nas, to: "https://nas.local/play")?.text, "https://nas.local")
        XCTAssertEqual(ServerRules.upgrade(nas, to: "https://NAS.local:8443/")?.text, "https://nas.local:8443")
        for location in ["http://nas.local:3000/play", "https://example.org/play", "/play", "https://localhost/", ""] {
            XCTAssertNil(ServerRules.upgrade(nas, to: location), location)
        }
        XCTAssertNil(ServerRules.upgrade(ServerOrigin(scheme: "https", host: "nas.local", port: 443), to: "https://nas.local:8443/play"))
    }

    func testFortyfallPage() {
        let page = Data("<!doctype html><head><title>Fortyfall</title>".utf8)
        XCTAssertTrue(ServerRules.isFortyfall(status: 200, type: "text/html; charset=utf-8", body: page))
        XCTAssertFalse(ServerRules.isFortyfall(status: 401, type: "text/html", body: page))
        XCTAssertFalse(ServerRules.isFortyfall(status: 200, type: "application/json", body: page))
        XCTAssertFalse(ServerRules.isFortyfall(status: 200, type: nil, body: page))
        XCTAssertFalse(ServerRules.isFortyfall(status: 200, type: "text/html", body: Data("<title>Router</title>".utf8)))
        XCTAssertTrue(ServerRules.isFullServer(status: 200, body: Data(#"{"ok":true,"app":"fortyfall"}"#.utf8)))
        XCTAssertFalse(ServerRules.isFullServer(status: 404, body: Data(#"{"app":"fortyfall"}"#.utf8)))
        XCTAssertFalse(ServerRules.isFullServer(status: 200, body: Data("ok".utf8)))
    }

    func testContentRules() throws {
        func filters(_ origin: ServerOrigin) throws -> [String] {
            let data = Data(ServerRules.contentRules(for: origin).utf8)
            let rules = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [[String: [String: String]]])
            return rules.map { "\($0["action"]!["type"]!) \($0["trigger"]!["url-filter"]!)" }
        }
        XCTAssertEqual(try filters(server), ["block ^http:", "block ^ws:", #"ignore-previous-rules ^http://192\.168\.1\.5:3000/"#,
                                             #"ignore-previous-rules ^ws://192\.168\.1\.5:3000/"#])
        XCTAssertEqual(try filters(ServerOrigin(scheme: "http", host: "[fd00::1]", port: 80))[2], #"ignore-previous-rules ^http://\[fd00::1\]/"#)
        XCTAssertEqual(try filters(ServerOrigin(scheme: "https", host: "example.org", port: 443)), ["block ^http:", "block ^ws:"])
    }
}
