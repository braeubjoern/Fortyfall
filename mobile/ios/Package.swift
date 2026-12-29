// swift-tools-version: 5.9
import PackageDescription

// Only for the tests of ServerRules.swift, which needs no UIKit: `swift test` in this folder, on a Mac or on Linux.
// The app itself is built by App/App.xcodeproj, which takes the same file and does not know this package.
let package = Package(
    name: "ServerRules",
    defaultLocalization: "en",
    platforms: [.iOS("16.4"), .macOS("13")],
    targets: [
        .target(name: "ServerRules", path: "App/App",
                exclude: ["Assets.xcassets", "Base.lproj", "Info.plist", "PrivacyInfo.xcprivacy", "de.lproj", "en.lproj"],
                sources: ["ServerRules.swift"]),
        .testTarget(name: "ServerRulesTests", dependencies: ["ServerRules"], path: "ServerRulesTests"),
    ]
)
