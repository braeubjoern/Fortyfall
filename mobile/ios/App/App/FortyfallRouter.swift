import Capacitor

// The routes of routes.json, written by mobile/scripts/build.mjs into the app's public folder. The "app" routes
// are the pages of the app, the "lan" routes the pages other phones may load (see mobile/PROTOCOL.md).
enum FortyfallRoutes {
    struct Routes: Decodable {
        let app: [String: String]
        let lan: [String: String]
    }

    static let shared: Routes = {
        guard let url = Bundle.main.url(forResource: "routes", withExtension: "json", subdirectory: "public"),
              let data = try? Data(contentsOf: url),
              let routes = try? JSONDecoder().decode(Routes.self, from: data) else {
            assertionFailure("public/routes.json is missing or not valid")
            return Routes(app: [:], lan: [:])
        }
        return routes
    }()
}

// Capacitor's router answers a path without an extension with the start page, and that is the only page the shell
// would show. The pages of the app are answered with their own file, as FortyfallRoutes does on Android; every other
// path keeps Capacitor's answer (CapacitorRouter in node_modules/@capacitor/ios/Sources/Capacitor/Router.swift).
struct FortyfallRouter: Router {
    var basePath: String = ""
    private let pages: [String: String]

    init(pages: [String: String]) {
        self.pages = pages
    }

    func route(for path: String) -> String {
        if let page = pages[path] {
            return basePath + "/" + page
        }
        var capacitor = CapacitorRouter()
        capacitor.basePath = basePath
        return capacitor.route(for: path)
    }
}
