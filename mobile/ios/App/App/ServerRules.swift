import Foundation

// The address rules of the phone app on the native side: the same as mobile/shell/address.js, and stricter where the
// page could be tricked. ServerView checks every address and every navigation here, since it shows pages of servers
// that are not ours. Only Foundation, so the rules are tested without a phone (mobile/ios/ServerRulesTests).
//
// The address is taken apart by hand and written again from its parts. URL and URLComponents read some broken
// addresses differently from WebKit, and a check of one address must not open another.

enum ServerRefusal: String {
    case empty = "app.addrEmpty"
    case invalid = "app.addrInvalid"
    case https = "app.addrHttps"
}

struct ServerOrigin: Equatable {
    let scheme: String
    let host: String // lower case, an IPv6 address in brackets
    let port: Int

    var isDefaultPort: Bool { port == (scheme == "https" ? 443 : 80) }
    var text: String { "\(scheme)://\(host)" + (isDefaultPort ? "" : ":\(port)") }
}

struct ServerAddress: Equatable {
    let origin: ServerOrigin
    let page: String // "/play", "/dash" or "/admin", with its query

    var text: String { origin.text + page }
    // A server of the own network: http is allowed, and iOS asks for the local network.
    var isLocal: Bool { ServerRules.isLocal(origin.host) }
}

enum ServerCheck: Equatable {
    case address(ServerAddress)
    case refused(ServerRefusal)
}

// Points of the web view, as its page gives them for the menu button.
struct ServerAnchor: Equatable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}

// What happens to a navigation the page of a server asks for.
enum ServerNavigation: Equatable {
    case load
    case browser
    case menu(ServerAnchor?)
    case leave
    case drop
}

enum ServerRules {
    enum Target {
        case page, frame, window
    }

    static let defaultPort = 3000
    static let pages = ["/play", "/dash", "/admin"]
    static let maxPageBytes = 256 * 1024

    // MARK: Address

    // A typed or scanned address, or the one the shell made of it.
    static func check(_ text: String) -> ServerCheck {
        let typed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if typed.isEmpty { return .refused(.empty) }
        guard let parts = Parts(typed) else { return .refused(.invalid) }
        let local = isLocal(parts.host)
        let scheme = parts.scheme ?? (local ? "http" : "https")
        guard scheme == "http" || scheme == "https" else { return .refused(.invalid) }
        if scheme == "http" && !local { return .refused(.https) }
        let port = parts.port ?? (parts.scheme == nil && local ? defaultPort : standardPort(scheme))
        let known = pages.contains(parts.path)
        let page = known ? parts.path + parts.query : "/play"
        return .address(ServerAddress(origin: ServerOrigin(scheme: scheme, host: parts.host, port: port), page: page))
    }

    // The origin of a full http or https address, nil for everything else and for a refused host.
    static func origin(of url: String) -> ServerOrigin? {
        guard let parts = Parts(url), let scheme = parts.scheme, scheme == "http" || scheme == "https" else { return nil }
        return ServerOrigin(scheme: scheme, host: parts.host, port: parts.port ?? standardPort(scheme))
    }

    static func path(of url: String) -> String? {
        Parts(url)?.path
    }

    // Private addresses, .local names and names without a dot.
    static func isLocal(_ host: String) -> Bool {
        if host.hasPrefix("[") {
            guard let b = ipv6(String(host.dropFirst().dropLast())) else { return false }
            return (b[0] & 0xfe) == 0xfc || (b[0] == 0xfe && (b[1] & 0xc0) == 0x80)
        }
        if let b = ipv4(host) {
            return b[0] == 10 || (b[0] == 192 && b[1] == 168) || (b[0] == 172 && (16...31).contains(b[1]))
                || (b[0] == 169 && b[1] == 254) || (b[0] == 100 && (64...127).contains(b[1]))
        }
        return host.hasSuffix(".local") || !host.contains(".")
    }

    private static func standardPort(_ scheme: String) -> Int {
        scheme == "https" ? 443 : 80
    }

    // MARK: Navigation

    // `fromPage`: the main frame asked, not a frame in it. `tapped`: the player touched the page just now.
    static func navigation(_ url: String, in origin: ServerOrigin, target: Target, fromPage: Bool, tapped: Bool) -> ServerNavigation {
        let lower = url.lowercased()
        if lower.hasPrefix("fortyfall-app:") {
            guard target == .page, fromPage else { return .drop }
            if lower == "fortyfall-app://leave" { return .leave } // the main menu at the end of a game
            guard lower == "fortyfall-app://menu" || lower.hasPrefix("fortyfall-app://menu?") else { return .drop }
            return .menu(anchor(url))
        }
        if target == .frame && (lower == "about:blank" || lower == "about:srcdoc") { return .load }
        guard let other = self.origin(of: url) else { return .drop }
        if other == origin { return .load }
        return target != .frame && tapped ? .browser : .drop
    }

    private static func anchor(_ url: String) -> ServerAnchor? {
        var values: [String: Double] = [:]
        for pair in url.split(separator: "?", maxSplits: 1).dropFirst().joined().split(separator: "&") {
            let sides = pair.split(separator: "=", maxSplits: 1)
            if sides.count == 2, let value = Double(sides[1]), value.isFinite, abs(value) < 100_000 { values[String(sides[0])] = value }
        }
        guard let x = values["x"], let y = values["y"], let w = values["w"], let h = values["h"], w >= 0, h >= 0 else { return nil }
        return ServerAnchor(x: x, y: y, width: w, height: h)
    }

    // The one redirect that is followed when the server is looked for: from http to https of the same host.
    static func upgrade(_ from: ServerOrigin, to location: String) -> ServerOrigin? {
        guard from.scheme == "http", let next = origin(of: location), next.scheme == "https", next.host == from.host else { return nil }
        return next
    }

    // MARK: Is it Fortyfall?

    static func isFortyfall(status: Int, type: String?, body: Data) -> Bool {
        guard status == 200, let type = type?.lowercased(), type.hasPrefix("text/html") else { return false }
        return String(decoding: body, as: UTF8.self).contains("<title>Fortyfall")
    }

    // /healthz of a whole server. A phone that hosts has no such page: it offers only the seat.
    static func isFullServer(status: Int, body: Data) -> Bool {
        guard status == 200, let json = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] else { return false }
        return json["app"] as? String == "fortyfall"
    }

    // MARK: Subresources

    // WebKit does not ask the app about the parts of a page, so a content rule list keeps the limit there: nothing
    // loads over plain http or ws, except from the opened server itself.
    static func contentRules(for origin: ServerOrigin) -> String {
        func rule(_ filter: String, _ action: String) -> [String: Any] {
            ["trigger": ["url-filter": filter], "action": ["type": action]]
        }
        var rules = [rule("^http:", "block"), rule("^ws:", "block")]
        if origin.scheme == "http" {
            let place = String(origin.text.dropFirst("http".count))
            let escaped = place.map { ".[]".contains($0) ? "\\\($0)" : String($0) }.joined()
            rules.append(rule("^http\(escaped)/", "ignore-previous-rules"))
            rules.append(rule("^ws\(escaped)/", "ignore-previous-rules"))
        }
        let data = (try? JSONSerialization.data(withJSONObject: rules, options: [.sortedKeys, .withoutEscapingSlashes])) ?? Data()
        return String(decoding: data, as: UTF8.self)
    }

    // MARK: Parts

    private struct Parts {
        let scheme: String? // lower case
        let host: String
        let port: Int?
        let path: String // "/" when the address has none
        let query: String // with its "?", or empty

        init?(_ text: String) {
            guard text.unicodeScalars.allSatisfy({ (0x21...0x7e).contains($0.value) }) else { return nil }
            var rest = Substring(text)
            if let mark = text.range(of: "://"), ServerRules.isScheme(text[..<mark.lowerBound]) {
                scheme = text[..<mark.lowerBound].lowercased()
                rest = text[mark.upperBound...]
            } else {
                scheme = nil
            }
            let end = rest.firstIndex { "/?#".contains($0) } ?? rest.endIndex
            var name = rest[..<end]
            var tail = rest[end...]
            // The port, after the last colon that is not part of an IPv6 address.
            var number: Int?
            if let colon = name.lastIndex(of: ":"), !name.hasSuffix("]") {
                let digits = name[name.index(after: colon)...]
                name = name[..<colon]
                if !digits.isEmpty {
                    guard digits.allSatisfy({ ("0"..."9").contains($0) }), let value = Int(digits), (1...65535).contains(value) else { return nil }
                    number = value
                }
            }
            guard let clean = ServerRules.host(name.lowercased()) else { return nil }
            host = clean
            port = number
            if let hash = tail.firstIndex(of: "#") { tail = tail[..<hash] }
            let mark = tail.firstIndex(of: "?") ?? tail.endIndex
            path = mark == tail.startIndex ? "/" : String(tail[..<mark])
            query = tail[mark...].count > 1 ? String(tail[mark...]) : ""
        }
    }

    private static func isScheme(_ text: Substring) -> Bool {
        guard let first = text.first, first.isLetter else { return false }
        return text.allSatisfy { $0.isLetter || $0.isNumber || "+.-".contains($0) }
    }

    // The host in the one form that is used from here on, nil when it is broken or this phone itself. The app's own
    // pages live on localhost, so no server may.
    private static func host(_ text: String) -> String? {
        if text.hasPrefix("["), text.hasSuffix("]") {
            guard let bytes = ipv6(String(text.dropFirst().dropLast())) else { return nil }
            // ::, ::1 and the IPv4 addresses written as IPv6.
            if bytes[..<10].allSatisfy({ $0 == 0 }) && (bytes[10] == bytes[11]) && (bytes[10] == 0 || bytes[10] == 0xff) { return nil }
            return ipv6Text(bytes).map { "[\($0)]" }
        }
        guard text.count <= 253 else { return nil }
        let labels = text.split(separator: ".", omittingEmptySubsequences: false)
        guard let last = labels.last,
              labels.allSatisfy({ !$0.isEmpty && $0.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || "-_".contains($0) } }) else { return nil }
        // WebKit reads 2130706433, 0x7f.1 and 127.1 as IPv4 addresses too: only the usual form is taken.
        let hex = last.hasPrefix("0x") && last.dropFirst(2).allSatisfy(\.isHexDigit)
        if hex || last.allSatisfy(\.isNumber) {
            guard let bytes = ipv4(text), bytes[0] != 127, bytes[0] != 0 else { return nil }
            return text
        }
        if text == "localhost" || last == "localhost" { return nil }
        return text
    }

    private static func ipv4(_ text: String) -> [UInt8]? {
        let labels = text.split(separator: ".", omittingEmptySubsequences: false)
        let bytes = labels.compactMap { label -> UInt8? in
            guard let byte = UInt8(label), String(byte) == label else { return nil }
            return byte
        }
        return labels.count == 4 && bytes.count == 4 ? bytes : nil
    }

    private static func ipv6(_ text: String) -> [UInt8]? {
        // A zone ("%en0") is not part of an address in a URL.
        guard text.allSatisfy({ $0.isHexDigit || $0 == ":" || $0 == "." }) else { return nil }
        var address = in6_addr()
        guard inet_pton(AF_INET6, text, &address) == 1 else { return nil }
        return withUnsafeBytes(of: &address) { Array($0) }
    }

    private static func ipv6Text(_ bytes: [UInt8]) -> String? {
        var buffer = [CChar](repeating: 0, count: 64)
        guard inet_ntop(AF_INET6, bytes, &buffer, 64) != nil else { return nil }
        return String(cString: buffer)
    }
}
