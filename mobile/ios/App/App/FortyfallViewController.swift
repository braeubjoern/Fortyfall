import Capacitor
import UIKit

// The bridge of the app: its pages come from the routes of routes.json, and its plugins are registered here,
// because they are part of the app and not of a Capacitor package.
class FortyfallViewController: CAPBridgeViewController {
    override func router() -> Router {
        FortyfallRouter(pages: FortyfallRoutes.shared.app)
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LanHostPlugin())
        bridge?.registerPluginInstance(AppUiPlugin())
        bridge?.registerPluginInstance(ServerViewPlugin())
        bridge?.registerPluginInstance(ServerSearchPlugin())
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardGone), name: UIResponder.keyboardDidHideNotification, object: nil)
    }

    // iOS moves the page up for the keyboard. It stays there when the page with the field gives way to another one,
    // as from a name to the table. The shell itself never scrolls.
    @objc private func keyboardGone() {
        webView?.scrollView.setContentOffset(.zero, animated: false)
    }
}
