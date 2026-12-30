import SwiftUI
import Capacitor

// Whether the system's status bar is hidden: set by the shell (AppUiPlugin), read by the views that fill the screen.
@MainActor
final class StatusBar: ObservableObject {
    static let shared = StatusBar()
    @Published var hidden = false
}

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate
    @StateObject private var statusBar = StatusBar.shared

    var body: some Scene {
        WindowGroup {
            CapacitorView()
                .ignoresSafeArea()
                .statusBarHidden(statusBar.hidden)
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
