import AVFoundation
import Capacitor
import UIKit

// The system's own controls for the shell: haptics, share sheet, the QR code scanner and the status bar. The shell
// draws its menu and its questions itself now. The contract is in the comment of mobile/shell/native.js.
// Capacitor calls the methods on its own queue, UIKit needs the main one.
@objc(AppUiPlugin)
public class AppUiPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppUiPlugin"
    public let jsName = "AppUi"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "statusBar", returnType: CAPPluginReturnPromise),
    ]

    @MainActor private var scanning = false

    @objc func haptic(_ call: CAPPluginCall) {
        let kind = call.getString("kind")
        DispatchQueue.main.async {
            switch kind {
            case "tap": UIImpactFeedbackGenerator(style: .light).impactOccurred()
            case "press": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            case "alert": UINotificationFeedbackGenerator().notificationOccurred(.warning)
            default: break
            }
        }
        call.resolve()
    }

    @objc func statusBar(_ call: CAPPluginCall) {
        guard let hidden = call.getBool("hidden") else {
            call.reject("hidden is needed", "ARGS")
            return
        }
        DispatchQueue.main.async { [self] in
            StatusBar.shared.hidden = hidden
            // The page of a server is a view controller of its own (ServerViewPlugin).
            bridge?.viewController?.presentedViewController?.setNeedsStatusBarAppearanceUpdate()
            call.resolve()
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        guard let text = Self.text(call, "url"), let url = URL(string: text), ["http", "https"].contains(url.scheme?.lowercased()),
              let title = Self.text(call, "title") else {
            call.reject("url and title are needed", "ARGS")
            return
        }
        let anchor = Self.anchor(call)
        DispatchQueue.main.async { [self] in
            guard !NativeSheets.isOpen, let presenter = NativeSheets.presenter(from: bridge?.viewController) else {
                call.reject("nothing can be shown now", "UNAVAILABLE")
                return
            }
            let sheet = UIActivityViewController(activityItems: [SharedLink(url: url, title: title)], applicationActivities: nil)
            sheet.overrideUserInterfaceStyle = .dark
            // The handler may be called again when the player goes on after a cancelled activity: a call resolves once.
            var answered = false
            sheet.completionWithItemsHandler = { _, completed, _, _ in
                guard !answered else { return }
                answered = true
                call.resolve(["shared": completed])
            }
            NativeSheets.place(sheet, anchor: anchor, in: webView ?? presenter.view)
            presenter.present(sheet, animated: true)
        }
    }

    // CAMERA: refused, not allowed on this phone, or no camera. SCAN: every other failure.
    @objc func scan(_ call: CAPPluginCall) {
        guard let help = Self.text(call, "help"), let cancel = Self.text(call, "cancel") else {
            call.reject("help and cancel are needed", "ARGS")
            return
        }
        let color = Self.color(call.getString("color"))
        DispatchQueue.main.async { [self] in
            guard !scanning, !NativeSheets.isOpen else {
                call.reject("something is open already", "BUSY")
                return
            }
            scanning = true
            Task { @MainActor in
                defer { scanning = false }
                switch await scan(help: help, cancel: cancel, color: color) {
                case .text(let text): call.resolve(["text": text])
                case .cancelled: call.resolve(["cancelled": true])
                case .camera: call.reject("the camera cannot be used", "CAMERA")
                case .failed: call.reject("the scan failed", "SCAN")
                }
            }
        }
    }

    @MainActor private func scan(help: String, cancel: String, color: UIColor) async -> ScanResult {
        // The camera first: without one, or with a refusal from before, no question is asked.
        guard let camera = AVCaptureDevice.default(for: .video) else { return .camera }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: break
        case .notDetermined:
            guard await AVCaptureDevice.requestAccess(for: .video) else { return .camera }
        default: return .camera
        }
        guard let presenter = NativeSheets.presenter(from: bridge?.viewController) else { return .failed }
        return await withCheckedContinuation { answer in
            let scanner = ScannerViewController(device: camera, help: help, cancel: cancel, color: color) { answer.resume(returning: $0) }
            presenter.present(scanner, animated: true)
        }
    }

    private static func text(_ call: CAPPluginCall, _ key: String) -> String? {
        call.getString(key).flatMap { $0.isEmpty ? nil : $0 }
    }

    // "#rrggbb", otherwise the gold of the standard look.
    private static func color(_ hex: String?) -> UIColor {
        guard let hex, hex.count == 7, hex.hasPrefix("#"), let value = Int(hex.dropFirst(), radix: 16) else {
            return UIColor(red: CGFloat(0xcf) / 255, green: CGFloat(0xa1) / 255, blue: CGFloat(0x42) / 255, alpha: 1)
        }
        return UIColor(red: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255,
                       blue: CGFloat(value & 0xff) / 255, alpha: 1)
    }

    // CSS px of the shell's window are points of the bridge's web view, which fills the screen.
    private static func anchor(_ call: CAPPluginCall) -> CGRect? {
        guard let rect = call.getObject("anchor") else { return nil }
        let sides = ["x", "y", "width", "height"].compactMap { (rect[$0] as? NSNumber)?.doubleValue }
        guard sides.count == 4, sides.allSatisfy(\.isFinite) else { return nil }
        return CGRect(x: sides[0], y: sides[1], width: sides[2], height: sides[3])
    }
}

// A link with its title: mail takes the title as its subject.
private final class SharedLink: NSObject, UIActivityItemSource {
    private let url: URL
    private let title: String

    init(url: URL, title: String) {
        self.url = url
        self.title = title
    }

    func activityViewControllerPlaceholderItem(_ activityViewController: UIActivityViewController) -> Any {
        url
    }

    func activityViewController(_ activityViewController: UIActivityViewController, itemForActivityType activityType: UIActivity.ActivityType?) -> Any? {
        url
    }

    func activityViewController(_ activityViewController: UIActivityViewController,
                                subjectForActivityType activityType: UIActivity.ActivityType?) -> String {
        title
    }
}

// MARK: Scanner

enum ScanResult {
    case text(String)
    case cancelled
    case camera
    case failed
}

// The camera and the search for a QR code. The session is set up, started and stopped on its own queue, because
// startRunning() blocks. No picture is kept: the output gives only the text of a code.
private final class ScannerCamera: NSObject, AVCaptureMetadataOutputObjectsDelegate, @unchecked Sendable {
    let session = AVCaptureSession()
    // Both are set before start() and called on the main thread.
    var onText: ((String) -> Void)?
    var onFailure: (() -> Void)?
    private let device: AVCaptureDevice
    private let queue = DispatchQueue(label: "fortyfall.scanner")

    init(device: AVCaptureDevice) {
        self.device = device
        super.init()
        NotificationCenter.default.addObserver(self, selector: #selector(sessionFailed),
                                               name: AVCaptureSession.runtimeErrorNotification, object: session)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    func start(ready: @escaping @MainActor @Sendable () -> Void) {
        queue.async { [self] in
            guard configure() else {
                sessionFailed()
                return
            }
            session.startRunning()
            DispatchQueue.main.async { ready() }
        }
    }

    func stop() {
        queue.async { [session] in
            if session.isRunning { session.stopRunning() }
        }
    }

    private func configure() -> Bool {
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        let output = AVCaptureMetadataOutput()
        guard let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) else { return false }
        session.addInput(input)
        guard session.canAddOutput(output) else { return false }
        session.addOutput(output)
        // The types are only known, and may only be set, once the output belongs to a session with a camera.
        guard output.availableMetadataObjectTypes.contains(.qr) else { return false }
        output.setMetadataObjectsDelegate(self, queue: .main)
        output.metadataObjectTypes = [.qr]
        return true
    }

    @objc private func sessionFailed() {
        DispatchQueue.main.async { [self] in onFailure?() }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
        let codes = metadataObjects.compactMap { ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }
        if let text = codes.first(where: { !$0.isEmpty }) { onText?(text) }
    }
}

private final class ScannerPreview: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var video: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
}

// The whole screen: the camera picture, the frame for the code in the middle, the help text above and a Cancel
// button below that is always there. It closes by itself at the first QR code, and gives its result after it is gone.
private final class ScannerViewController: UIViewController {
    private let camera: ScannerCamera
    private let help: String
    private let cancel: String
    private let done: (ScanResult) -> Void
    private let preview = ScannerPreview()
    private let square: ScannerFrame
    private var result: ScanResult?
    private var appeared = false
    private var gone = false

    init(device: AVCaptureDevice, help: String, cancel: String, color: UIColor, done: @escaping (ScanResult) -> Void) {
        camera = ScannerCamera(device: device)
        self.help = help
        self.cancel = cancel
        square = ScannerFrame(color: color)
        self.done = done
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
        overrideUserInterfaceStyle = .dark
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("made in code only")
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        preview.video.session = camera.session
        preview.video.videoGravity = .resizeAspectFill

        let label = ScannerLabel()
        label.text = help
        label.font = .preferredFont(forTextStyle: .headline)
        label.adjustsFontForContentSizeCategory = true
        label.numberOfLines = 0
        label.textAlignment = .center
        label.textColor = .white
        label.backgroundColor = UIColor.black.withAlphaComponent(0.75)
        label.layer.cornerRadius = 10
        label.clipsToBounds = true

        var look = UIButton.Configuration.filled()
        look.title = cancel
        look.baseBackgroundColor = .white
        look.baseForegroundColor = .black
        look.buttonSize = .large
        let button = UIButton(configuration: look, primaryAction: UIAction { [weak self] _ in self?.finish(.cancelled) })

        for part in [preview, square, label, button] {
            part.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(part)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            preview.topAnchor.constraint(equalTo: view.topAnchor),
            preview.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            preview.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            preview.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            square.topAnchor.constraint(equalTo: view.topAnchor),
            square.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            square.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            square.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            label.topAnchor.constraint(equalTo: safe.topAnchor, constant: 16),
            label.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            label.leadingAnchor.constraint(greaterThanOrEqualTo: safe.leadingAnchor, constant: 16),
            label.widthAnchor.constraint(lessThanOrEqualToConstant: 480),
            button.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -16),
            button.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            button.leadingAnchor.constraint(greaterThanOrEqualTo: safe.leadingAnchor, constant: 16),
            button.heightAnchor.constraint(greaterThanOrEqualToConstant: 50),
            button.widthAnchor.constraint(greaterThanOrEqualToConstant: 200),
        ])

        camera.onText = { [weak self] in self?.found($0) }
        camera.onFailure = { [weak self] in self?.finish(.failed) }
        camera.start { [weak self] in self?.turnPreview() }
        // Turning from one landscape side to the other does not change the size, so there is no layout pass for it.
        NotificationCenter.default.addObserver(self, selector: #selector(turned), name: UIDevice.orientationDidChangeNotification, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        turnPreview()
    }

    // A code can be found while the view still slides in; UIKit does not dismiss a view before it is there.
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        appeared = true
        if result == nil { square.search() }
        if result != nil { leave() }
    }

    // The escape gesture of VoiceOver is the back of this view.
    override func accessibilityPerformEscape() -> Bool {
        finish(.cancelled)
        return true
    }

    @objc private func turned() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.turnPreview() }
    }

    // videoOrientation is deprecated since iOS 17 and works on every version from 16.4 on.
    private func turnPreview() {
        guard let connection = preview.video.connection, connection.isVideoOrientationSupported else { return }
        switch view.window?.windowScene?.interfaceOrientation {
        case .landscapeLeft: connection.videoOrientation = .landscapeLeft
        case .landscapeRight: connection.videoOrientation = .landscapeRight
        case .portraitUpsideDown: connection.videoOrientation = .portraitUpsideDown
        case .portrait: connection.videoOrientation = .portrait
        default: break
        }
    }

    // The green corners stay for a moment, so the player sees that it worked.
    private func found(_ text: String) {
        guard result == nil else { return }
        result = .text(text)
        camera.stop()
        square.hit()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
            guard let self, self.appeared else { return }
            self.leave()
        }
    }

    private func finish(_ result: ScanResult) {
        guard self.result == nil else { return }
        self.result = result
        camera.stop()
        if appeared { leave() }
    }

    private func leave() {
        guard !gone, let result else { return }
        gone = true
        dismiss(animated: true) { [done] in done(result) }
    }
}

// A label with space around its text.
private final class ScannerLabel: UILabel {
    private let space = UIEdgeInsets(top: 10, left: 14, bottom: 10, right: 14)

    override func drawText(in rect: CGRect) {
        super.drawText(in: rect.inset(by: space))
    }

    override func textRect(forBounds bounds: CGRect, limitedToNumberOfLines numberOfLines: Int) -> CGRect {
        super.textRect(forBounds: bounds.inset(by: space), limitedToNumberOfLines: numberOfLines)
            .inset(by: UIEdgeInsets(top: -space.top, left: -space.left, bottom: -space.bottom, right: -space.right))
    }
}

// The square the player puts the code into: its four corners in the colour of the look, the picture around it darker.
// The corners breathe while the camera searches and turn green at a hit.
private final class ScannerFrame: UIView {
    private let shade = CAShapeLayer()
    private let corners = CAShapeLayer()

    init(color: UIColor) {
        super.init(frame: .zero)
        isUserInteractionEnabled = false
        shade.fillRule = .evenOdd
        shade.fillColor = UIColor.black.withAlphaComponent(0.45).cgColor
        corners.fillColor = nil
        corners.strokeColor = color.cgColor
        corners.lineWidth = 5
        corners.lineCap = .round
        corners.lineJoin = .round
        layer.addSublayer(shade)
        layer.addSublayer(corners)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("made in code only")
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let side = min(min(bounds.width, bounds.height) * 0.62, 340)
        let box = CGRect(x: bounds.midX - side / 2, y: bounds.midY - side / 2, width: side, height: side)
        let around = UIBezierPath(rect: bounds)
        around.append(UIBezierPath(roundedRect: box, cornerRadius: 18))
        shade.path = around.cgPath
        corners.path = Self.corners(of: box, radius: 18, arm: side * 0.18).cgPath
    }

    // One open sub-path per corner: an arm on one side, the rounding with the corner itself as its control point,
    // an arm on the other side. Both arms reach in, away from the corner.
    static func corners(of box: CGRect, radius r: CGFloat, arm: CGFloat) -> UIBezierPath {
        let path = UIBezierPath()
        for (x, y, sx, sy) in [(box.minX, box.minY, 1, 1), (box.maxX, box.minY, -1, 1),
                               (box.maxX, box.maxY, -1, -1), (box.minX, box.maxY, 1, -1)] {
            let dx = CGFloat(sx) * (r + arm)
            let dy = CGFloat(sy) * (r + arm)
            path.move(to: CGPoint(x: x + dx, y: y))
            path.addLine(to: CGPoint(x: x + CGFloat(sx) * r, y: y))
            path.addQuadCurve(to: CGPoint(x: x, y: y + CGFloat(sy) * r), controlPoint: CGPoint(x: x, y: y))
            path.addLine(to: CGPoint(x: x, y: y + dy))
        }
        return path
    }

    func search() {
        guard !UIAccessibility.isReduceMotionEnabled else { return }
        let breathe = CABasicAnimation(keyPath: "opacity")
        breathe.fromValue = 1
        breathe.toValue = 0.45
        breathe.duration = 0.9
        breathe.autoreverses = true
        breathe.repeatCount = .infinity
        breathe.isRemovedOnCompletion = false
        corners.add(breathe, forKey: "search")
    }

    func hit() {
        corners.removeAnimation(forKey: "search")
        corners.strokeColor = UIColor(red: 0.25, green: 0.81, blue: 0.47, alpha: 1).cgColor
        corners.lineWidth = 8
    }
}
