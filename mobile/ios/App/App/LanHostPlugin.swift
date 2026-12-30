import Capacitor
import Foundation
import LanServer
import UIKit

// The LanHost of native.js on iOS: the phone serves the lan/ files of the app to other phones, and carries their
// messages to the page. The methods and events are the ones shell.js uses; the server is LanServer (lanserver-ios).
// Every call goes through one queue, so the messages to the server keep their order and each call resolves when
// its work is done.
@objc(LanHostPlugin)
public class LanHostPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LanHostPlugin"
    public let jsName = "LanHost"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
    ]

    private struct Job {
        let run: () async -> Void
    }

    private let server = LanServer(routes: FortyfallRoutes.shared.lan)
    private let events = LanEvents()
    private let queue = AsyncStream<Job>.makeStream()

    public override init() {
        super.init()
        events.plugin = self
    }

    deinit {
        queue.continuation.finish()
        NotificationCenter.default.removeObserver(self)
    }

    @objc override public func load() {
        Task { [stream = queue.stream] in
            for await job in stream {
                await job.run()
            }
        }
        NotificationCenter.default.addObserver(self, selector: #selector(didEnterBackground),
                                               name: UIApplication.didEnterBackgroundNotification, object: nil)
    }

    // iOS asks for no permission here: accepting connections from the local network is always allowed, only outgoing
    // ones need it (Apple's TN3179). So start never rejects with PERMISSION on iOS.
    @objc func start(_ call: CAPPluginCall) {
        let port = call.getInt("port") ?? 0
        let root = call.getString("root") ?? "lan"
        guard Self.isPlainName(root), let publicFolder = Bundle.main.resourceURL?.appendingPathComponent("public") else {
            call.reject("the folder is not one of the app's", "ROOT")
            return
        }
        let folder = publicFolder.appendingPathComponent(root).path
        submit { [self] in
            do {
                let started = try await server.start(port: port, root: folder, listener: events)
                call.resolve(["port": started.port, "addresses": started.addresses])
            } catch let error as LanServerError {
                call.reject(Self.message(for: error), Self.code(for: error))
            } catch {
                call.reject("the lan could not start", "NETWORK", error)
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        submit { [self] in
            await server.stop()
            setKeepAwake(false)
            call.resolve()
        }
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        setKeepAwake(call.getBool("on") ?? false)
        call.resolve()
    }

    // The same text to several phones in one call. A phone that is gone is skipped: its "close" event tells the page.
    @objc func send(_ call: CAPPluginCall) {
        guard let ids = call.getArray("ids", String.self), let text = call.getString("text") else {
            call.reject("ids and text are needed", "INVALID")
            return
        }
        submit { [self] in
            for id in ids {
                try? await server.send(id: id, text: text)
            }
            call.resolve()
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else {
            call.reject("id is needed", "INVALID")
            return
        }
        submit { [self] in
            do {
                try await server.close(id: id)
                call.resolve()
            } catch {
                call.reject("the phone is gone", "GONE", error)
            }
        }
    }

    // iOS has no back button, so there is no onBack: the shell's back is the page's own.
    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url)
            }
        }
        call.resolve()
    }

    // iOS suspends the sockets when the app leaves the foreground, so the server stops first, in the background time
    // that iOS gives; the page is told why, and starts the lan again on the same port when it is visible again.
    @objc private func didEnterBackground() {
        let background = BackgroundTask()
        submit { [self] in
            if await server.isRunning() {
                await server.stop()
                setKeepAwake(false)
                events.stopped(reason: "system", message: "the app left the foreground")
            }
            background.end()
        }
    }

    // The shell decides when the screen stays on: while the lan runs, and in a game if the player wants it. The idle timer is a UIKit setting: it is changed on the main thread.
    private func setKeepAwake(_ on: Bool) {
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
        }
    }

    private func submit(_ run: @escaping () async -> Void) {
        queue.continuation.yield(Job(run: run))
    }

    private static func isPlainName(_ name: String) -> Bool {
        !name.isEmpty && name.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
    }

    private static func code(for error: LanServerError) -> String {
        switch error {
        case .port: return "PORT"
        case .network: return "NETWORK"
        case .gone: return "GONE"
        case .started: return "STARTED"
        }
    }

    private static func message(for error: LanServerError) -> String {
        switch error {
        case .port: return "the port is in use"
        case .network: return "the lan could not start"
        case .gone: return "the phone is gone"
        case .started: return "the lan runs already"
        }
    }
}

// The server's events for the page. They are posted to the main thread and never waited for: the server may give
// an event while it is being stopped. The plugin is held weakly, so the server does not keep a dead bridge alive.
final class LanEvents: LanListener, @unchecked Sendable {
    weak var plugin: LanHostPlugin?

    func open(id: String) {
        post { $0.notifyListeners("open", data: ["id": id]) }
    }

    func message(id: String, text: String) {
        post { $0.notifyListeners("message", data: ["id": id, "text": text]) }
    }

    func close(id: String) {
        post { $0.notifyListeners("close", data: ["id": id]) }
    }

    func stopped(reason: String, message: String) {
        post { $0.notifyListeners("stopped", data: ["reason": reason, "message": message]) }
    }

    private func post(_ send: @escaping (LanHostPlugin) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let plugin = self?.plugin else { return }
            send(plugin)
        }
    }
}

// The background task of the stop when the app leaves the foreground. iOS may end it early; then it ends here too.
private final class BackgroundTask {
    private var identifier: UIBackgroundTaskIdentifier = .invalid

    init() {
        identifier = UIApplication.shared.beginBackgroundTask(withName: "fortyfall.lan.stop") { [weak self] in
            self?.end()
        }
    }

    func end() {
        DispatchQueue.main.async { [self] in
            guard identifier != .invalid else { return }
            UIApplication.shared.endBackgroundTask(identifier)
            identifier = .invalid
        }
    }
}
