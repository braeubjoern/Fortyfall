import Foundation

// The bytes of one file of lan/.
public struct LanFile: Sendable {
    public let bytes: [UInt8]

    public init(bytes: [UInt8]) {
        self.bytes = bytes
    }
}

// Where the files come from: the lan/ folder on the desktop, the app's assets in the phone app.
// A name is a plain path as LanRules.route gives it, without a leading slash.
public protocol LanFileSource: Sendable {
    func open(_ name: String) -> LanFile?
}

public struct DirectoryFileSource: LanFileSource {
    private let root: String

    public init(root: String) {
        self.root = URL(fileURLWithPath: root).standardizedFileURL.path
    }

    public func open(_ name: String) -> LanFile? {
        guard LanRules.isPlainPath("/" + name) else { return nil }
        let path = root + "/" + name
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory), !isDirectory.boolValue,
              let data = FileManager.default.contents(atPath: path) else { return nil }
        return LanFile(bytes: [UInt8](data))
    }
}

enum LanContentType {
    static func of(_ name: String) -> String {
        let ext = (name as NSString).pathExtension.lowercased()
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "js": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json"
        case "webmanifest": return "application/manifest+json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "ico": return "image/x-icon"
        case "woff2": return "font/woff2"
        case "mp4": return "video/mp4"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}
