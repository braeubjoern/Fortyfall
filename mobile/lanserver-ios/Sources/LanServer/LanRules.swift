import Foundation

// The rules of mobile/PROTOCOL.md ("The network part"), as pure functions. The same answers as
// mobile/dev/lanhost.mjs.
public enum LanRoute: Equatable, Sendable {
    case redirect
    case file(String)
    case badRequest
    case notFound
}

public enum LanRules {
    // Path of a request target. Only plain names: letters, digits, dot, dash, underscore and
    // slashes, no empty or dot segments. Escapes, null bytes and backslashes are not files.
    public static func route(target: String, routes: [String: String]) -> LanRoute {
        let path = String(target.prefix { $0 != "?" })
        if path.contains("//") { return .badRequest }
        if path == "/" { return .redirect }
        guard isPlainPath(path) else { return .notFound }
        if let mapped = routes[path] { return .file(mapped) }
        return .file(String(path.dropFirst()))
    }

    static func isPlainPath(_ path: String) -> Bool {
        guard path.hasPrefix("/") else { return false }
        let allowed = path.utf8.allSatisfy { byte in
            (byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a)
                || byte == 0x2e || byte == 0x5f || byte == 0x2d || byte == 0x2f
        }
        guard allowed else { return false }
        return path.dropFirst().split(separator: "/", omittingEmptySubsequences: false)
            .allSatisfy { !$0.isEmpty && !$0.hasPrefix(".") }
    }

    // A Host header with an address, localhost or a name in the local network (.local), with a port.
    public static func hostAllowed(_ header: String?) -> Bool {
        guard let header, !header.isEmpty else { return false }
        if header.hasPrefix("[") {
            guard let close = header.firstIndex(of: "]") else { return false }
            let inner = header[header.index(after: header.startIndex)..<close]
            let rest = header[header.index(after: close)...]
            guard inner.contains(":"), inner.allSatisfy({ $0.isHexDigit || $0 == ":" || $0 == "." }) else { return false }
            return rest.isEmpty || (rest.hasPrefix(":") && isPort(rest.dropFirst()))
        }
        let parts = header.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count <= 2 else { return false }
        if parts.count == 2 && !isPort(parts[1]) { return false }
        let name = parts[0].lowercased()
        return isIPv4(name) || name == "localhost" || name.hasSuffix(".local")
    }

    // The Origin of a WebSocket upgrade is the page itself: the same host and port as the Host header.
    public static func originAllowed(_ origin: String?, host: String?) -> Bool {
        guard let origin, let host, let range = origin.range(of: "://") else { return false }
        let scheme = origin[..<range.lowerBound].lowercased()
        guard scheme == "http" || scheme == "https" else { return false }
        var authority = origin[range.upperBound...].prefix { $0 != "/" }.lowercased()
        guard !authority.isEmpty, !authority.contains("@") else { return false }
        if scheme == "http" && authority.hasSuffix(":80") { authority.removeLast(3) }
        if scheme == "https" && authority.hasSuffix(":443") { authority.removeLast(4) }
        return authority == host.lowercased()
    }

    // RFC 6455 §4.1: the key is the base64 of 16 random bytes.
    public static func validKey(_ key: String) -> Bool {
        Data(base64Encoded: key)?.count == 16
    }

    static func isPort(_ text: Substring) -> Bool {
        text.count >= 1 && text.count <= 5 && text.allSatisfy { $0.isASCII && $0.isNumber }
    }

    static func isIPv4(_ name: String) -> Bool {
        let parts = name.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return false }
        return parts.allSatisfy { part in
            !part.isEmpty && part.count <= 3 && part.allSatisfy { $0.isASCII && $0.isNumber } && (Int(part) ?? 256) <= 255
        }
    }
}
