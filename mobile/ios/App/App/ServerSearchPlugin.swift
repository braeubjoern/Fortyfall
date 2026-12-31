import Capacitor
import Foundation
import LanServer
import Network
import UIKit

// The search for games in the own network (native.js describes the calls). Two ways at once: Bonjour tells of the
// servers that announce themselves, and every address beside the own one is asked, because a server in Docker or a phone that
// hosts is not announced. iOS asks the player for the local network at the first search, never before it.
@objc(ServerSearchPlugin)
public class ServerSearchPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ServerSearchPlugin"
    public let jsName = "ServerSearch"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    @MainActor private var running: Task<Void, Never>?

    // Resolves when the search is over or stopped. Rejects ARGS, PERMISSION and NETWORK.
    @objc func start(_ call: CAPPluginCall) {
        let ports = (call.getArray("ports") ?? []).compactMap { ($0 as? NSNumber)?.intValue }.filter { (1...65535).contains($0) }
        guard !ports.isEmpty else {
            call.reject("the ports are missing", "ARGS")
            return
        }
        Task { @MainActor in
            running?.cancel()
            running = Task { @MainActor [weak self] in
                let failure = await ServerSearch(ports: ports) { found in
                    self?.notifyListeners("found", data: ["url": found.url, "name": found.name ?? NSNull(), "phone": found.phone])
                }.run()
                if let failure, !Task.isCancelled {
                    call.reject("the search ended", failure.rawValue)
                } else {
                    call.resolve()
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        Task { @MainActor in
            running?.cancel()
            running = nil
            call.resolve()
        }
    }
}

struct FoundServer: Sendable {
    let url: String
    let name: String?
    let phone: Bool
}

enum SearchFailure: String {
    case permission = "PERMISSION"
    case network = "NETWORK"
}

@MainActor
private final class ServerSearch {
    private static let service = "_fortyfall._tcp" // the name the servers announce (server/mdns.js)
    private static let parallel = 64

    private let ports: [Int]
    private let onFound: (FoundServer) -> Void
    private let session: URLSession
    private var seen: Set<String> = []
    private var denied = false
    private var offers: [Task<Void, Never>] = []

    init(ports: [Int], onFound: @escaping (FoundServer) -> Void) {
        self.ports = ports
        self.onFound = onFound
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 3
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.httpMaximumConnectionsPerHost = 4
        session = URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }

    func run() async -> SearchFailure? {
        defer { session.invalidateAndCancel() }
        let own = AddressChoice.choose(NetworkAddresses.current())
        guard !own.isEmpty else { return .network }

        let browser = browse()
        defer {
            browser.cancel()
            offers.forEach { $0.cancel() }
        }
        guard await allowed() else { return Task.isCancelled ? nil : .permission }
        let start = Date()
        await scan(Self.targets(own: own, ports: ports))
        // What Bonjour finds may take a moment longer.
        while !Task.isCancelled, Date().timeIntervalSince(start) < 5 { await Self.pause(0.2) }
        for offer in offers where !Task.isCancelled { await offer.value }
        return denied && seen.isEmpty ? .permission : nil
    }

    // All addresses beside each own one (its /24), the first port everywhere before the next one.
    static func targets(own: [String], ports: [Int]) -> [(host: String, port: Int)] {
        var hosts: [String] = []
        for address in own {
            let net = address.split(separator: ".").prefix(3).joined(separator: ".")
            for last in 1...254 {
                let host = "\(net).\(last)"
                if !own.contains(host), !hosts.contains(host) { hosts.append(host) }
            }
        }
        return ports.flatMap { port in hosts.map { ($0, port) } }
    }

    // While iOS shows its question the app is not active, and Bonjour already counts as denied: the answer counts only
    // after that. False when the player has refused.
    private func allowed() async -> Bool {
        var quiet = 0.0
        while quiet < 1.5 {
            await Self.pause(0.3)
            if Task.isCancelled { return false }
            quiet = UIApplication.shared.applicationState == .active ? quiet + 0.3 : 0
            if !denied, quiet >= 0.9 { return true }
        }
        return !denied
    }

    private static func pause(_ seconds: Double) async {
        try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
    }

    // MARK: Bonjour

    private func browse() -> NWBrowser {
        let browser = NWBrowser(for: .bonjour(type: Self.service, domain: nil), using: .tcp)
        browser.stateUpdateHandler = { [weak self] state in
            var refused = false
            if case .waiting(let error) = state, case .dns(let code) = error, Int(code) == -65570 { refused = true } // PolicyDenied
            Task { @MainActor in self?.denied = refused }
        }
        browser.browseResultsChangedHandler = { [weak self] _, changes in
            for case .added(let result) in changes {
                Task { @MainActor in self?.offer(result.endpoint) }
            }
        }
        browser.start(queue: .main)
        return browser
    }

    private func offer(_ endpoint: NWEndpoint) {
        offers.append(Task { @MainActor [weak self] in
            guard let (host, port) = await Probe.connect(to: endpoint, seconds: 3), AddressChoice.choose([NetworkAddress(interface: "", address: host)]) == [host] else { return }
            await self?.check(host, port)
        })
    }

    // MARK: The addresses

    private func scan(_ targets: [(host: String, port: Int)]) async {
        var next = targets.makeIterator()
        await withTaskGroup(of: (String, Int)?.self) { group in
            func add() {
                guard !Task.isCancelled, let target = next.next() else { return }
                group.addTask {
                    guard let port = NWEndpoint.Port(rawValue: UInt16(target.port)) else { return nil }
                    let answer = await Probe.connect(to: .hostPort(host: NWEndpoint.Host(target.host), port: port), seconds: 0.6)
                    return answer == nil ? nil : (target.host, target.port)
                }
            }
            for _ in 0..<Self.parallel { add() }
            while let answer = await group.next() {
                add()
                if let (host, port) = answer {
                    offers.append(Task { @MainActor [weak self] in await self?.check(host, port) })
                }
            }
        }
    }

    // Is it a game? Each one is told once.
    private func check(_ host: String, _ port: Int) async {
        let url = "http://\(host):\(port)"
        guard !seen.contains(url), !Task.isCancelled else { return }
        var found: FoundServer?
        if let health = await get(url + "/healthz", limit: 4096), ServerRules.isFullServer(status: health.status, body: health.body) {
            let json = (try? JSONSerialization.jsonObject(with: health.body)) as? [String: Any]
            found = FoundServer(url: url, name: json?["name"] as? String, phone: false)
        } else if let page = await get(url + "/play", limit: ServerRules.maxPageBytes),
                  ServerRules.isFortyfall(status: page.status, type: page.type, body: page.body) {
            found = FoundServer(url: url, name: nil, phone: true)
        }
        guard let found, !Task.isCancelled, seen.insert(url).inserted else { return }
        onFound(found)
    }

    private func get(_ text: String, limit: Int) async -> (status: Int, type: String?, body: Data)? {
        guard let url = URL(string: text), let (bytes, response) = try? await session.bytes(from: url) else { return nil }
        defer { bytes.task.cancel() }
        guard let http = response as? HTTPURLResponse else { return nil }
        var body = Data()
        if http.statusCode == 200 {
            do {
                for try await byte in bytes {
                    body.append(byte)
                    if body.count >= limit { break }
                }
            } catch {
                return nil
            }
        }
        return (http.statusCode, http.value(forHTTPHeaderField: "Content-Type"), body)
    }
}

// A bare connection: most addresses are not in use, and this finds that out for the least.
private enum Probe {
    private static let queue = DispatchQueue(label: "serversearch")

    // The IPv4 address and port that answered, nil when nothing did in time.
    static func connect(to endpoint: NWEndpoint, seconds: Double) async -> (String, Int)? {
        let parameters = NWParameters.tcp
        (parameters.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options)?.version = .v4
        let connection = NWConnection(to: endpoint, using: parameters)
        return await withCheckedContinuation { continuation in
            var waiting = true // only touched on the queue
            func end(_ answer: (String, Int)?) {
                guard waiting else { return }
                waiting = false
                connection.stateUpdateHandler = nil
                connection.cancel()
                continuation.resume(returning: answer)
            }
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    guard case .hostPort(.ipv4(let address), let port)? = connection.currentPath?.remoteEndpoint else { return end(nil) }
                    // The text may end with the interface: 192.168.1.5%en0
                    end((String("\(address)".prefix { $0 != "%" }), Int(port.rawValue)))
                case .failed, .cancelled: end(nil)
                case .waiting(.posix(.ECONNREFUSED)): end(nil)
                default: break
                }
            }
            queue.asyncAfter(deadline: .now() + seconds) { end(nil) }
            connection.start(queue: queue)
        }
    }
}
