import Combine
import Capacitor
import PhotosUI
import UIKit
import WebKit

// Shows the pages of a Fortyfall server in a web view of its own, on top of the shell. We do not control these pages, so
// the web view has no Capacitor bridge, no message handler and no user script, and it stays on the opened server.
// Which addresses and navigations are allowed is decided in ServerRules.swift.
@objc(ServerViewPlugin)
public class ServerViewPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ServerViewPlugin"
    public let jsName = "ServerView"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
    ]

    // While a server is opened, and while it is shown.
    @MainActor private var opening: ServerOpening?
    @MainActor private var shown: ServerViewController?

    // Resolves { full } when the page is on the screen. Rejects ADDRESS, UNREACHABLE, CERT, NOT_FORTYFALL, CANCELLED,
    // BUSY and ARGS. PERMISSION is only for Android: iOS does not tell an app that the local network was refused.
    @objc func open(_ call: CAPPluginCall) {
        let url = call.getString("url") ?? ""
        guard let labels = ServerLabels(call.getObject("labels")) else {
            call.reject("a label is missing", "ARGS")
            return
        }
        DispatchQueue.main.async { [self] in
            guard opening == nil, shown == nil else {
                call.reject("a server is open already", ServerFailure.busy.rawValue)
                return
            }
            guard case .address(let address) = ServerRules.check(url) else {
                call.reject("the address is not allowed", ServerFailure.address.rawValue)
                return
            }
            let opening = ServerOpening(address: address, labels: labels)
            self.opening = opening
            Task { @MainActor in
                do {
                    let controller = try await show(opening)
                    self.opening = nil
                    shown = controller
                    controller.onClosed = { [weak self] reason in
                        self?.shown = nil
                        self?.notifyListeners("closed", data: ["reason": reason.rawValue])
                    }
                    call.resolve(["full": controller.full])
                    controller.didShow()
                } catch {
                    self.opening = nil
                    let failure = error as? ServerFailure ?? .unreachable
                    call.reject("the server could not be opened", failure.rawValue)
                }
            }
        }
    }

    // Closes the page, or stops the opening. The page sends no event for it.
    @objc func close(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            opening?.stop(.cancelled)
            guard let controller = shown else {
                call.resolve()
                return
            }
            controller.onClosed = { [weak self] _ in
                self?.shown = nil
                call.resolve()
            }
            controller.close(.leave)
        }
    }

    @MainActor private func show(_ opening: ServerOpening) async throws -> ServerViewController {
        guard let root = bridge?.viewController, let window = root.viewIfLoaded?.window else { throw ServerFailure.unreachable }
        let controller = try await opening.run(behind: window)
        NativeSheets.abandon()
        guard let presenter = NativeSheets.presenter(from: root) else {
            controller.discard()
            throw ServerFailure.unreachable
        }
        await withCheckedContinuation { done in
            presenter.present(controller, animated: true) { done.resume() }
        }
        // close() came while the page slid in.
        if let failure = opening.failure {
            await withCheckedContinuation { done in
                presenter.dismiss(animated: true) { done.resume() }
            }
            controller.discard()
            throw failure
        }
        return controller
    }
}

enum ServerFailure: String, Error {
    case address = "ADDRESS"
    case unreachable = "UNREACHABLE"
    case certificate = "CERT"
    case notFortyfall = "NOT_FORTYFALL"
    case cancelled = "CANCELLED"
    case busy = "BUSY"

    // A network error: the ones about the certificate or TLS, or simply no answer.
    init(_ error: Error) {
        if let failure = error as? ServerFailure {
            self = failure
            return
        }
        let error = error as NSError
        let tls = [NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateHasBadDate, NSURLErrorServerCertificateUntrusted,
                   NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid,
                   NSURLErrorClientCertificateRejected, NSURLErrorClientCertificateRequired]
        self = error.domain == NSURLErrorDomain && tls.contains(error.code) ? .certificate : .unreachable
    }
}

enum ServerCloseReason: String {
    case leave
    case crashed
}

// The texts of the native menu, in the language of the shell. All of them are needed.
struct ServerLabels {
    let seat, dashboard, settings, leave, cancel, leaveQ, leaveYes, leaveNo, menu: String

    init?(_ labels: JSObject?) {
        func text(_ key: String) -> String? {
            (labels?[key] as? String).flatMap { $0.isEmpty ? nil : $0 }
        }
        guard let seat = text("seat"), let dashboard = text("dashboard"), let settings = text("settings"), let leave = text("leave"),
              let cancel = text("cancel"), let leaveQ = text("leaveQ"), let leaveYes = text("leaveYes"), let leaveNo = text("leaveNo"),
              let menu = text("menu") else { return nil }
        self.seat = seat
        self.dashboard = dashboard
        self.settings = settings
        self.leave = leave
        self.cancel = cancel
        self.leaveQ = leaveQ
        self.leaveYes = leaveYes
        self.leaveNo = leaveNo
        self.menu = menu
    }
}

// MARK: Opening

// Looks for the server, then loads its page out of sight, all within 8 seconds.
@MainActor
final class ServerOpening {
    nonisolated static let seconds = 8.0

    private(set) var failure: ServerFailure?
    private let address: ServerAddress
    private let labels: ServerLabels
    private var work: Task<ServerViewController, Error>?
    private var controller: ServerViewController?

    init(address: ServerAddress, labels: ServerLabels) {
        self.address = address
        self.labels = labels
    }

    func stop(_ reason: ServerFailure) {
        if failure == nil { failure = reason }
        work?.cancel()
        controller?.stopFirstLoad()
    }

    func run(behind window: UIWindow) async throws -> ServerViewController {
        if let failure { throw failure }
        let work = Task { try await load(behind: window) }
        self.work = work
        let clock = Task { await runClock() }
        defer { clock.cancel() }
        do {
            let controller = try await work.value
            if let failure {
                controller.discard()
                throw failure
            }
            return controller
        } catch {
            controller?.discard()
            throw failure ?? ServerFailure(error)
        }
    }

    // The clock stands still while the app is not active: iOS asks for the local network at the first connection, and
    // the player may take longer than 8 seconds to answer.
    private func runClock() async {
        var left = Self.seconds
        while left > 0 {
            try? await Task.sleep(nanoseconds: 250_000_000)
            if Task.isCancelled { return }
            if UIApplication.shared.applicationState == .active { left -= 0.25 }
        }
        stop(.unreachable)
    }

    private func load(behind window: UIWindow) async throws -> ServerViewController {
        let (server, full) = try await ServerProbe().find(address)
        let rules = try await compileRules(for: server.origin)
        try Task.checkCancellation()
        let controller = ServerViewController(server: server, full: full, labels: labels, rules: rules)
        self.controller = controller
        try await controller.firstLoad(behind: window)
        return controller
    }

    // Without the rules no page is loaded.
    private func compileRules(for origin: ServerOrigin) async throws -> WKContentRuleList {
        guard let store = WKContentRuleListStore.default() else { throw ServerFailure.unreachable }
        return try await withCheckedThrowingContinuation { done in
            store.compileContentRuleList(forIdentifier: "fortyfall-server", encodedContentRuleList: ServerRules.contentRules(for: origin)) { list, error in
                if let list {
                    done.resume(returning: list)
                } else {
                    done.resume(throwing: error ?? ServerFailure.unreachable)
                }
            }
        }
    }
}

// Asks the address whether a Fortyfall server answers there, before any page of it is shown.
private struct ServerProbe {
    private struct Answer {
        let status: Int
        let type: String?
        let location: String?
        let body: Data
    }

    // The address with the origin that is used from now on, and whether it is a whole server.
    func find(_ address: ServerAddress) async throws -> (ServerAddress, Bool) {
        let configuration = URLSessionConfiguration.ephemeral
        // While iOS asks for the local network the connection has no path: it waits instead of failing (Apple's TN3179).
        configuration.waitsForConnectivity = true
        configuration.timeoutIntervalForRequest = ServerOpening.seconds
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        let session = URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }

        var server = address
        var page = try await firstPage(of: server, session)
        if (300..<400).contains(page.status), let location = page.location, let secure = ServerRules.upgrade(server.origin, to: location) {
            server = ServerAddress(origin: secure, page: address.page)
            page = try await get("/play", of: server, session, limit: ServerRules.maxPageBytes)
        }
        guard ServerRules.isFortyfall(status: page.status, type: page.type, body: page.body) else { throw ServerFailure.notFortyfall }
        let health = try? await get("/healthz", of: server, session, limit: 4096, seconds: 3)
        try Task.checkCancellation()
        return (server, health.map { ServerRules.isFullServer(status: $0.status, body: $0.body) } ?? false)
    }

    // The first connection to the own network may fail before the player has answered the question of iOS: it is tried
    // once more when the app is active again.
    private func firstPage(of server: ServerAddress, _ session: URLSession) async throws -> Answer {
        do {
            return try await get("/play", of: server, session, limit: ServerRules.maxPageBytes)
        } catch {
            guard server.isLocal, ServerFailure(error) == .unreachable, !Task.isCancelled else { throw error }
            repeat {
                try await Task.sleep(nanoseconds: 1_000_000_000)
            } while await !Self.isActive()
            return try await get("/play", of: server, session, limit: ServerRules.maxPageBytes)
        }
    }

    @MainActor private static func isActive() -> Bool {
        UIApplication.shared.applicationState == .active
    }

    // At most `limit` bytes are read. A redirect is an answer like any other (NoRedirects).
    private func get(_ path: String, of server: ServerAddress, _ session: URLSession, limit: Int, seconds: Double? = nil) async throws -> Answer {
        guard let url = URL(string: server.origin.text + path) else { throw ServerFailure.address }
        var request = URLRequest(url: url)
        if let seconds { request.timeoutInterval = seconds }
        let (bytes, response) = try await session.bytes(for: request)
        defer { bytes.task.cancel() }
        guard let http = response as? HTTPURLResponse else { throw ServerFailure.notFortyfall }
        var body = Data()
        if http.statusCode == 200 {
            for try await byte in bytes {
                body.append(byte)
                if body.count >= limit { break }
            }
        }
        return Answer(status: http.statusCode, type: http.value(forHTTPHeaderField: "Content-Type"),
                      location: http.value(forHTTPHeaderField: "Location"), body: body)
    }
}

final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

// MARK: The view

// The page of the server, up to the edges of the screen: it keeps clear of the camera itself (tellCut). The menu comes from the page's own button (fortyfall-app://menu). A page
// without that button gets a strip on top with ours, so there is always a visible way out. A swipe from the left edge
// and the escape gesture of VoiceOver open the menu too, also when the page hangs or hides its button.
final class ServerViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, UIGestureRecognizerDelegate {
    private static let background = UIColor(red: 13 / 255, green: 16 / 255, blue: 25 / 255, alpha: 1) // surface-950 of the default look
    private static let hasMenu = "!!document.querySelector('[data-app-menu]')"
    private static let tapSeconds = 1.0
    private static let crashSeconds = 60.0

    let full: Bool
    var onClosed: ((ServerCloseReason) -> Void)?

    private let server: ServerAddress
    private let labels: ServerLabels
    private let webView: WKWebView
    private let strip = UIView()
    private var stackTop = NSLayoutConstraint()
    private var buttonTop = NSLayoutConstraint()
    private var buttonRight = NSLayoutConstraint()
    private var lastCut = ""
    private var turning: AnyCancellable?
    private var loading: CheckedContinuation<Void, Error>?
    private var committed = false
    private var lastTap = Date.distantPast
    private var lastPage: String
    private var lastCrash = Date.distantPast
    private var reloading = false
    private var presented = false
    private var closing: ServerCloseReason?

    init(server: ServerAddress, full: Bool, labels: ServerLabels, rules: WKContentRuleList) {
        self.server = server
        self.full = full
        self.labels = labels
        lastPage = server.text

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default() // a login is kept, per origin
        configuration.userContentController.add(rules)
        // WebKit puts this at the end of its user agent. "Mobile/15E148" is its own default, which would be lost.
        configuration.applicationNameForUserAgent = "Mobile/15E148 FortyfallApp/1"
        configuration.allowsInlineMediaPlayback = true
        configuration.allowsPictureInPictureMediaPlayback = false
        configuration.dataDetectorTypes = []
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init(nibName: nil, bundle: nil)

        modalPresentationStyle = .fullScreen
        overrideUserInterfaceStyle = .dark
        webView.isInspectable = false
        webView.allowsLinkPreview = false
        webView.allowsBackForwardNavigationGestures = false
        webView.isOpaque = false
        webView.backgroundColor = Self.background
        webView.underPageBackgroundColor = Self.background
        webView.scrollView.backgroundColor = Self.background
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never // the page keeps its own room
        webView.navigationDelegate = self
        webView.uiDelegate = self
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
        tap.cancelsTouchesInView = false
        tap.delaysTouchesEnded = false
        tap.delegate = self
        webView.addGestureRecognizer(tap)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("made in code only")
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var prefersStatusBarHidden: Bool { StatusBar.shared.hidden }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.background
        view.tintColor = .white

        var look = UIButton.Configuration.plain()
        look.title = labels.menu
        look.image = UIImage(systemName: "line.3.horizontal")
        look.imagePadding = 8
        let button = UIButton(configuration: look, primaryAction: UIAction { [weak self] _ in self?.openMenu(from: self?.strip.bounds, in: self?.strip) })
        button.translatesAutoresizingMaskIntoConstraints = false
        strip.addSubview(button)
        webView.autoresizingMask = []
        webView.accessibilityElementsHidden = false

        // A hidden strip takes no place in the stack.
        let stack = UIStackView(arrangedSubviews: [strip, webView])
        stack.axis = .vertical
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        stackTop = stack.topAnchor.constraint(equalTo: view.topAnchor)
        buttonTop = button.topAnchor.constraint(equalTo: strip.topAnchor)
        buttonRight = button.trailingAnchor.constraint(equalTo: strip.trailingAnchor)
        NSLayoutConstraint.activate([
            stackTop,
            stack.bottomAnchor.constraint(equalTo: view.bottomAnchor), // to the screen edge: the page keeps clear of the home indicator itself
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            buttonTop,
            button.bottomAnchor.constraint(equalTo: strip.bottomAnchor),
            buttonRight,
            button.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
        ])

        // From one landscape to the other nothing is laid out again. The scene knows its new side a moment later.
        turning = NotificationCenter.default.publisher(for: UIDevice.orientationDidChangeNotification)
            .delay(for: .seconds(0.6), scheduler: RunLoop.main)
            .sink { [weak self] _ in self?.tellCut() }

        NotificationCenter.default.addObserver(self, selector: #selector(keyboardGone), name: UIResponder.keyboardDidHideNotification, object: nil)

        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(edgeSwiped))
        edge.edges = .left
        edge.delegate = self
        view.addGestureRecognizer(edge)
    }

    // As in FortyfallViewController, but a page of the server may scroll: only what is beyond its end goes back.
    @objc private func keyboardGone() {
        let scroll = webView.scrollView
        let end = max(0, scroll.contentSize.height - scroll.bounds.height)
        if scroll.contentOffset.y > end { scroll.setContentOffset(CGPoint(x: 0, y: end), animated: false) }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        tellCut()
    }

    // Where the camera and the round corners are, for setCut in public/themes.js. The sizes are those of onCutout in
    // native.capacitor.js. Sideways only the side with the camera needs all of the safe area. nil: nothing in the way,
    // or the status bar is shown, and the page starts below it.
    private func currentCut() -> (left: Double, right: Double, bottom: Double, corner: Double, sideL: Double, sideR: Double)? {
        let safe = view.safeAreaInsets
        let middle = view.bounds.width / 2
        if safe.left > 0 || safe.right > 0 {
            let turned = view.window?.windowScene?.interfaceOrientation
            return (0, 0, 0, 0, turned == .landscapeLeft ? 20 : safe.left, turned == .landscapeRight ? 20 : safe.right)
        }
        guard StatusBar.shared.hidden else { return nil }
        if safe.top >= 51 { return (middle - 63, middle + 63, safe.top - 11, 55, 0, 0) }
        if safe.top >= 44 { return (middle - 105, middle + 105, 33, 44, 0, 0) }
        return nil
    }

    // Six numbers for the page, nothing else goes there. again: the page is a new one.
    private func tellCut(again: Bool = false) {
        guard isViewLoaded, view.window != nil else { return }
        let cut = currentCut()
        let top = cut == nil ? view.safeAreaInsets.top : 0
        if stackTop.constant != top { stackTop.constant = top }
        let button = (cut?.bottom ?? 0, -(cut?.sideR ?? 0))
        if buttonTop.constant != button.0 { buttonTop.constant = button.0 }
        if buttonRight.constant != button.1 { buttonRight.constant = button.1 }
        let value = cut.map { "{left:\($0.left),right:\($0.right),bottom:\($0.bottom),corner:\($0.corner),sideL:\($0.sideL),sideR:\($0.sideR)}" }
            ?? "{left:0,right:0,bottom:0,corner:0,sideL:0,sideR:0}"
        if value == lastCut, !again { return }
        lastCut = value
        webView.evaluateJavaScript("window.VLThemes && VLThemes.setCut && VLThemes.setCut(\(value))") { _, _ in }
    }

    override func accessibilityPerformEscape() -> Bool {
        openMenu(from: nil, in: view)
        return true
    }

    // iOS before 18.4 has no way to refuse a file chooser in advance (see runOpenPanelWith below). Its pickers for photos,
    // the camera and files come through here.
    override func present(_ controller: UIViewController, animated: Bool, completion: (() -> Void)? = nil) {
        if controller is UIImagePickerController || controller is UIDocumentPickerViewController || controller is PHPickerViewController {
            completion?()
            return
        }
        super.present(controller, animated: animated, completion: completion)
    }

    // MARK: First load

    // The page loads behind everything else in the window, since WebKit slows down a page that is in none. It
    // returns when the page is loaded and the question for its menu button is answered.
    func firstLoad(behind window: UIWindow) async throws {
        webView.frame = window.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.accessibilityElementsHidden = true
        window.insertSubview(webView, at: 0)
        try await withCheckedThrowingContinuation { done in
            loading = done
            load(server.text)
        }
    }

    func stopFirstLoad() {
        webView.stopLoading()
        endFirstLoad(.failure(ServerFailure.unreachable))
    }

    // Takes a page that is not shown out of the window.
    func discard() {
        webView.stopLoading()
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        webView.removeFromSuperview()
    }

    private func endFirstLoad(_ result: Result<Void, Error>) {
        loading?.resume(with: result)
        loading = nil
    }

    private func load(_ address: String) {
        guard let url = URL(string: address) else { return }
        webView.load(URLRequest(url: url))
    }

    // MARK: Closing

    // The view is on the screen: from now on it can be dismissed.
    func didShow() {
        presented = true
        if let reason = closing { dismissNow(reason) }
    }

    func close(_ reason: ServerCloseReason) {
        guard closing == nil else { return }
        closing = reason
        if presented { dismissNow(reason) }
    }

    private func dismissNow(_ reason: ServerCloseReason) {
        NativeSheets.abandon()
        discard()
        let finish = { [self] in
            onClosed?(reason)
            onClosed = nil
        }
        // The presenter dismisses whatever is above this view as well, like a share sheet of the page.
        guard let presenter = presentingViewController else {
            finish()
            return
        }
        presenter.dismiss(animated: true, completion: finish)
    }

    // MARK: Menu

    // The page shows the menu and the question in its own look. An older server, a page without its state yet or one
    // that hangs does not answer with true in time: then the system's own sheet comes.
    private func askPage(_ script: String, otherwise native: @escaping @MainActor () -> Void) {
        var answered = false
        let answer: @MainActor (Bool) -> Void = { (done: Bool) in
            guard !answered else { return }
            answered = true
            if !done { native() }
        }
        webView.evaluateJavaScript("!!(window.VL && VL.pageState && \(script))") { result, _ in answer(result as? Bool ?? false) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { answer(false) }
    }

    private var currentEntry: String? {
        guard let url = webView.url?.absoluteString, ServerRules.origin(of: url) == server.origin else { return nil }
        switch ServerRules.path(of: url) {
        case "/play": return "seat"
        case "/dash": return "dashboard"
        case "/admin": return "settings"
        default: return nil
        }
    }

    private func openMenu(from anchor: CGRect?, in place: UIView?) {
        guard closing == nil else { return }
        askPage("VL.serverMenu && (VL.serverMenu(), true)") { [weak self] in self?.showMenu(from: anchor, in: place) }
    }

    private func showMenu(from anchor: CGRect?, in place: UIView?) {
        guard closing == nil else { return }
        var items = [NativeSheets.Item(id: "seat", label: labels.seat)]
        if full {
            items.append(NativeSheets.Item(id: "dashboard", label: labels.dashboard))
            items.append(NativeSheets.Item(id: "settings", label: labels.settings))
        }
        items.append(NativeSheets.Item(id: "leave", label: labels.leave))
        let current = currentEntry
        // When a sheet is open already, this one is dropped.
        try? NativeSheets.menu(on: self, items: items, current: current, cancel: labels.cancel, anchor: anchor, in: place ?? view) { [weak self] id in
            guard let self, let id, id != current else { return }
            switch id {
            case "seat": load(server.origin.text + "/play")
            case "dashboard": load(server.origin.text + "/dash")
            case "settings": load(server.origin.text + "/admin")
            default: showQuestion()
            }
        }
    }

    private func showQuestion() {
        guard closing == nil else { return }
        try? NativeSheets.confirm(on: self, text: labels.leaveQ, yes: labels.leaveYes, no: labels.leaveNo) { [weak self] yes in
            if yes { self?.close(.leave) }
        }
    }

    @objc private func edgeSwiped(_ gesture: UIScreenEdgePanGestureRecognizer) {
        if gesture.state == .began { openMenu(from: nil, in: view) }
    }

    // MARK: Navigation

    // The selectors are written out for the methods that keep the limits: were one of them only close to the
    // declaration of a newer SDK, WebKit would not call it and would allow what it forbids.
    @objc(webView:decidePolicyForNavigationAction:decisionHandler:)
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        decisionHandler(decide(action) && !action.shouldPerformDownload ? .allow : .cancel)
    }

    @objc(webView:decidePolicyForNavigationResponse:decisionHandler:)
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void) {
        let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        let download = disposition.lowercased().hasPrefix("attachment")
        decisionHandler(response.canShowMIMEType && !download ? .allow : .cancel)
    }

    // window.open() and links to a new window: the address is loaded in place or in the browser, never in a second view.
    @objc(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:)
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        _ = decide(action)
        return nil
    }

    // True when the web view may load it in this frame.
    private func decide(_ action: WKNavigationAction) -> Bool {
        guard let url = action.request.url else { return false }
        let target: ServerRules.Target = action.targetFrame.map { $0.isMainFrame ? .page : .frame } ?? .window
        // WebKit declares the source frame as always there, but has left it out before.
        let source: WKFrameInfo? = action.sourceFrame
        let tapped = target == .window || action.navigationType == .linkActivated ? isTapped : false
        switch ServerRules.navigation(url.absoluteString, in: server.origin, target: target, fromPage: source?.isMainFrame ?? false, tapped: tapped) {
        case .load:
            if target != .window { return true }
            if !action.shouldPerformDownload { webView.load(action.request) }
        case .browser:
            lastTap = .distantPast // one tap opens one page
            UIApplication.shared.open(url)
        case .menu(let anchor):
            openMenu(from: anchor.map { CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height) }, in: webView)
        case .leave:
            DispatchQueue.main.async { [weak self] in self?.close(.leave) } // later: it ends the web view that is asking
        case .drop:
            break
        }
        return false
    }

    // A script can click a link as well, so only a touch the app has seen itself counts. VoiceOver and switches press a
    // link without a touch.
    private var isTapped: Bool {
        Date().timeIntervalSince(lastTap) < Self.tapSeconds || UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
    }

    @objc private func tapped() {
        lastTap = Date()
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    // The system decides about certificates, and there is no way around its answer. Logins of HTTP itself are refused.
    @objc(webView:didReceiveAuthenticationChallenge:completionHandler:)
    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge,
                 completionHandler: @escaping @MainActor @Sendable (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let trust = challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust
        completionHandler(trust ? .performDefaultHandling : .rejectProtectionSpace, nil)
    }

    @objc(webView:authenticationChallenge:shouldAllowDeprecatedTLS:)
    func webView(_ webView: WKWebView, authenticationChallenge challenge: URLAuthenticationChallenge,
                 shouldAllowDeprecatedTLS decisionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        decisionHandler(false)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        committed = true
        if let url = webView.url?.absoluteString, ServerRules.origin(of: url) == server.origin { lastPage = url }
        tellCut(again: true)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        reloading = false
        tellCut(again: true)
        // In a world of its own, so the page cannot change what the question means. No answer counts as no button.
        webView.evaluateJavaScript(Self.hasMenu, in: nil, in: .defaultClient) { [weak self] result in
            self?.strip.isHidden = (try? result.get()) as? Bool ?? false
            self?.endFirstLoad(.success(()))
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    private func failed(_ error: Error) {
        let code = error as NSError
        if code.domain == NSURLErrorDomain && code.code == NSURLErrorCancelled { return } // another page took its place
        let refusedByUs = code.domain == "WebKitErrorDomain" && code.code == 102 // "frame load interrupted by policy change"
        if refusedByUs && (committed || loading == nil) { return }
        if loading != nil {
            endFirstLoad(.failure(refusedByUs ? ServerFailure.notFortyfall : ServerFailure(error)))
        } else if reloading {
            close(.crashed)
        } else {
            strip.isHidden = false
        }
    }

    // The first crash loads the page again, the second within a minute closes it.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if loading != nil {
            endFirstLoad(.failure(ServerFailure.unreachable))
            return
        }
        guard Date().timeIntervalSince(lastCrash) >= Self.crashSeconds else {
            close(.crashed)
            return
        }
        lastCrash = Date()
        reloading = true
        strip.isHidden = false
        load(lastPage)
    }

    // MARK: What a page may not use

    @objc(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }

    @objc(webView:requestDeviceOrientationAndMotionPermissionForOrigin:initiatedByFrame:decisionHandler:)
    func webView(_ webView: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }

    // iOS 27 asks here. Before, the missing NSLocationWhenInUseUsageDescription in Info.plist keeps the location away.
    @objc(webView:requestGeolocationPermissionForOrigin:initiatedByFrame:decisionHandler:)
    func webView(_ webView: WKWebView, requestGeolocationPermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }

    @available(iOS 18.4, *)
    @objc(webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:)
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        completionHandler(nil)
    }
}
