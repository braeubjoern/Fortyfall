import NIOCore
import NIOHTTP1
import NIOPosix
import NIOWebSocket
import Foundation

public protocol LanListener: Sendable {
    func open(id: String)
    func message(id: String, text: String)
    func close(id: String)
    func stopped(reason: String, message: String)
}

public struct LanStart: Sendable, Equatable {
    public let port: Int
    public let addresses: [String]
}

public enum LanServerError: Error, Equatable, Sendable {
    case port
    case network(String)
    case gone
    case started

    public var code: String {
        switch self {
        case .port: return "PORT"
        case .network: return "NETWORK"
        case .gone: return "GONE"
        case .started: return "STARTED"
        }
    }
}

// The network part of the phone app: it serves the lan/ files and the game's WebSocket on /ws.
// The state of the server is in this actor; the connections are on the event loops, and events
// reach the listener from there, in order.
public actor LanServer {
    public static let defaultRoutes = ["/play": "play.html", "/about": "about.html", "/dash": "dashboard.html"]

    private struct Running {
        let group: MultiThreadedEventLoopGroup
        let channel: Channel
        let registry: LanRegistry
        let threads: NIOThreadPool
    }

    private let routes: [String: String]
    private let timing: LanTiming
    // Connection ids go on across stop() and start().
    private let ids = LanIds()
    private var running: Running?
    // start() and stop() run one after the other: a call waits while another one is in progress.
    private var lifecycleBusy = false
    private var lifecycleWaiters: [CheckedContinuation<Void, Never>] = []

    public init(routes: [String: String] = LanServer.defaultRoutes) {
        self.routes = routes
        self.timing = .standard
    }

    init(routes: [String: String], timing: LanTiming) {
        self.routes = routes
        self.timing = timing
    }

    public func start(port: Int, root: String, listener: any LanListener) async throws -> LanStart {
        try await start(port: port, files: DirectoryFileSource(root: root), listener: listener)
    }

    public func start(port: Int, files: LanFileSource, listener: any LanListener) async throws -> LanStart {
        await lifecycleEnter()
        defer { lifecycleLeave() }
        if let running {
            guard running.registry.isDead else { throw LanServerError.started }
            await stopRunning()
        }
        let addresses = AddressChoice.choose(NetworkAddresses.current())
        guard !addresses.isEmpty else { throw LanServerError.network("no private IPv4 address") }

        let group = MultiThreadedEventLoopGroup(numberOfThreads: 2)
        let threads = NIOThreadPool(numberOfThreads: 1)
        threads.start()
        let registry = LanRegistry(listener: listener, ids: ids, timing: timing)
        let routes = self.routes
        let bootstrap = ServerBootstrap(group: group)
            .serverChannelOption(ChannelOptions.backlog, value: 256)
            .serverChannelOption(ChannelOptions.socketOption(.so_reuseaddr), value: 1)
            .childChannelInitializer { channel in
                Self.initialize(channel, files: files, routes: routes, registry: registry, threads: threads)
            }
        do {
            let channel = try await bootstrap.bind(host: "0.0.0.0", port: port).get()
            channel.closeFuture.whenComplete { _ in registry.listenerClosed() }
            running = Running(group: group, channel: channel, registry: registry, threads: threads)
            return LanStart(port: channel.localAddress?.port ?? port, addresses: addresses)
        } catch {
            try? await group.shutdownGracefully()
            await Self.shutDown(threads)
            throw Self.error(for: error)
        }
    }

    // Ends everything and waits until the sockets are closed and the event loops are shut down.
    // Phones are ended without close events, and no event is running when it returns. Calling it again does
    // nothing. A listener may call it from an event, but the event must not wait for it.
    public func stop() async {
        await lifecycleEnter()
        defer { lifecycleLeave() }
        await stopRunning()
    }

    private func stopRunning() async {
        guard let current = running else { return }
        running = nil
        current.registry.markStopping()
        let phones = current.registry.allPhones
        for phone in phones {
            phone.silence()
        }
        let channels = current.registry.allChannels
        try? await current.channel.close().get()
        for channel in channels {
            channel.close(promise: nil)
        }
        try? await EventLoopFuture.andAllSucceed(channels.map { $0.closeFuture }, on: current.group.next()).get()
        try? await current.group.shutdownGracefully()
        await Self.shutDown(current.threads)
        for phone in phones {
            await phone.waitUntilDelivered()
        }
    }

    private static func shutDown(_ pool: NIOThreadPool) async {
        await withCheckedContinuation { continuation in
            pool.shutdownGracefully { _ in continuation.resume() }
        }
    }

    private func lifecycleEnter() async {
        if lifecycleBusy {
            await withCheckedContinuation { lifecycleWaiters.append($0) }
        } else {
            lifecycleBusy = true
        }
    }

    // The next waiting call takes over without the flag going down.
    private func lifecycleLeave() {
        if lifecycleWaiters.isEmpty {
            lifecycleBusy = false
        } else {
            lifecycleWaiters.removeFirst().resume()
        }
    }

    public func isRunning() -> Bool {
        guard let running else { return false }
        return !running.registry.isDead && running.channel.isActive
    }

    public func send(id: String, text: String) throws {
        guard let phone = running?.registry.phone(id) else { throw LanServerError.gone }
        phone.channel.eventLoop.execute { phone.enqueue(text) }
    }

    public func close(id: String) throws {
        guard let phone = running?.registry.phone(id) else { throw LanServerError.gone }
        let delay = timing.closeDelay
        phone.channel.eventLoop.execute { phone.close(code: 1000, reason: "closed by the host", after: delay, awaitAnswer: true) }
    }

    private static func initialize(_ channel: Channel, files: LanFileSource, routes: [String: String], registry: LanRegistry, threads: NIOThreadPool) -> EventLoopFuture<Void> {
        let count = registry.addChannel(channel)
        channel.closeFuture.whenComplete { _ in registry.removeChannel(channel) }
        guard count <= LanRegistry.maxChannels else {
            channel.close(promise: nil)
            return channel.eventLoop.makeSucceededVoidFuture()
        }
        let guardHandler = HeadGuard(timeout: registry.timing.head)
        let upgrader = NIOWebSocketServerUpgrader(
            maxFrameSize: WebSocketHandler.maxMessageBytes,
            automaticErrorHandling: false,
            shouldUpgrade: { channel, head in
                let host = head.headers.first(name: "host")
                let accepted = !registry.isStopping
                    && head.uri.split(separator: "?", maxSplits: 1).first == "/ws"
                    && LanRules.hostAllowed(host)
                    && LanRules.originAllowed(head.headers.first(name: "origin"), host: host)
                    && LanRules.validKey(head.headers.first(name: "sec-websocket-key") ?? "")
                    && registry.reservePhoneSlot()
                if accepted {
                    channel.closeFuture.whenComplete { _ in registry.releasePhoneSlot() }
                }
                return channel.eventLoop.makeSucceededFuture(accepted ? HTTPHeaders() : nil)
            },
            upgradePipelineHandler: { channel, _ in
                // The phone is added first: a phone that upgrades while the server stops is closed and gets no events.
                let phone = LanConnection(id: registry.ids.take(), channel: channel, listener: registry.listener)
                guard registry.addPhone(phone) else {
                    channel.close(promise: nil)
                    return channel.eventLoop.makeSucceededVoidFuture()
                }
                return channel.pipeline.handler(type: HeadGuard.self)
                    .flatMap { channel.pipeline.removeHandler($0) }
                    .flatMap { channel.pipeline.handler(type: LanHTTPHandler.self) }
                    .flatMap { channel.pipeline.removeHandler($0) }
                    .flatMap { channel.pipeline.addHandler(WebSocketHandler(connection: phone, registry: registry)) }
                    .map { phone.announceOpen() }
                    .flatMapError { _ in
                        channel.close(promise: nil)
                        return channel.eventLoop.makeSucceededVoidFuture()
                    }
            }
        )
        return channel.pipeline.addHandler(guardHandler).flatMap {
            channel.pipeline.configureHTTPServerPipeline(
                withPipeliningAssistance: false,
                withServerUpgrade: (upgraders: [upgrader], completionHandler: { _ in }),
                withErrorHandling: true
            )
        }.flatMap {
            channel.pipeline.addHandler(LanHTTPHandler(files: files, routes: routes, guardHandler: guardHandler, registry: registry, threads: threads))
        }
    }

    // Only PORT and NETWORK: whatever goes wrong while binding, including a change of interfaces.
    static func error(for error: Error) -> LanServerError {
        if let io = error as? IOError, io.errnoCode == EADDRINUSE {
            return .port
        }
        return .network(String(describing: error))
    }
}
