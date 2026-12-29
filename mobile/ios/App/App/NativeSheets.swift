import UIKit

// The menu and the question of the app as the system's own sheet and alert, for AppUi and for ServerView.
// One is open at a time. All of it is UIKit, so it runs on the main thread.
@MainActor
enum NativeSheets {
    struct Item {
        let id: String
        let label: String
    }

    enum Refusal: String, Error {
        case busy = "BUSY"
        case unavailable = "UNAVAILABLE"
    }

    @MainActor private final class Sheet {
        let alert: UIAlertController
        let done: (String?) -> Void
        let asked = Date()
        var visible = false
        var answered = false

        // A sheet that went away with its presenter, or never came up, gives no answer of its own.
        var isLost: Bool {
            !answered && alert.presentingViewController == nil && (visible || Date().timeIntervalSince(asked) > 2)
        }

        init(_ alert: UIAlertController, done: @escaping (String?) -> Void) {
            self.alert = alert
            self.done = done
        }
    }

    private static var current: Sheet?

    // The view controller on top of `root`, which can present something, or nil when nothing can be shown now.
    static func presenter(from root: UIViewController?) -> UIViewController? {
        guard var top = root else { return nil }
        while let next = top.presentedViewController { top = next }
        return canPresent(top) ? top : nil
    }

    static func canPresent(_ controller: UIViewController) -> Bool {
        controller.viewIfLoaded?.window != nil && controller.presentedViewController == nil
            && !controller.isBeingPresented && !controller.isBeingDismissed
    }

    static var isOpen: Bool {
        if let sheet = current, sheet.isLost { settle(sheet, nil) } // counts as cancelled
        return current != nil
    }

    // `done` gets the id of the entry, or nil when the menu was cancelled. Every entry looks the same, Leave too.
    // The anchor, in points of `view`, only counts on an iPad: there the sheet is a popover, which needs a place. An
    // iPhone gets none, so the sheet keeps its Cancel button (iOS drops it in a popover).
    static func menu(on presenter: UIViewController, items: [Item], current id: String?, cancel: String,
                     anchor: CGRect?, in view: UIView, done: @escaping (String?) -> Void) throws {
        let alert = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
        let sheet = Sheet(alert, done: done)
        for item in items {
            let label = item.id == id ? "✓ " + item.label : item.label
            alert.addAction(UIAlertAction(title: label, style: .default) { _ in answer(sheet, item.id) })
        }
        // A tap outside the popover calls this handler as well.
        alert.addAction(UIAlertAction(title: cancel, style: .cancel) { _ in answer(sheet, nil) })
        if UIDevice.current.userInterfaceIdiom == .pad { place(alert, anchor: anchor, in: view) }
        try show(sheet, on: presenter)
    }

    static func confirm(on presenter: UIViewController, text: String, yes: String, no: String, done: @escaping (Bool) -> Void) throws {
        let alert = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        let sheet = Sheet(alert) { done($0 == "yes") }
        alert.addAction(UIAlertAction(title: no, style: .default) { _ in answer(sheet, "no") })
        alert.addAction(UIAlertAction(title: yes, style: .default) { _ in answer(sheet, "yes") })
        try show(sheet, on: presenter)
    }

    // Closes an open sheet without an answer, because the view under it goes away.
    static func abandon() {
        guard let sheet = current, !sheet.answered else { return }
        sheet.alert.presentingViewController?.dismiss(animated: false)
        settle(sheet, nil)
    }

    // An iPad shows sheets and the share sheet as a popover, which must have a place or UIKit raises an exception.
    static func place(_ controller: UIViewController, anchor: CGRect?, in view: UIView) {
        guard let popover = controller.popoverPresentationController else { return }
        let bounds = view.bounds
        let bottom = CGRect(x: bounds.midX, y: bounds.maxY - 1, width: 1, height: 1)
        let wanted = anchor.map { $0.intersection(bounds) } ?? .null
        popover.sourceView = view
        popover.sourceRect = wanted.isNull ? bottom : wanted
    }

    private static func show(_ sheet: Sheet, on presenter: UIViewController) throws {
        if isOpen { throw Refusal.busy }
        guard canPresent(presenter) else { throw Refusal.unavailable }
        sheet.alert.overrideUserInterfaceStyle = .dark
        current = sheet
        presenter.present(sheet.alert, animated: true) { sheet.visible = true }
    }

    // The answer is given when the alert is off the screen: what follows may be another alert on the same presenter.
    private static func answer(_ sheet: Sheet, _ id: String?) {
        guard !sheet.answered else { return }
        sheet.answered = true
        Task {
            for _ in 0..<40 where sheet.alert.presentingViewController != nil {
                try? await Task.sleep(nanoseconds: 25_000_000)
            }
            finish(sheet, id)
        }
    }

    private static func settle(_ sheet: Sheet, _ id: String?) {
        sheet.answered = true
        finish(sheet, id)
    }

    private static func finish(_ sheet: Sheet, _ id: String?) {
        if current === sheet { current = nil }
        sheet.done(id)
    }
}
