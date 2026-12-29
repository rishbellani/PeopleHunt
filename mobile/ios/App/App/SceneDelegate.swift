import UIKit
import Capacitor

// SwiftUI owns the window. This only handles the long-press menu on the app icon.
// Do not add scene(_:openURLContexts:) here: it would take URL delivery away from App.swift's .onOpenURL.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        if let item = connectionOptions.shortcutItem { open(item) }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        completionHandler(open(shortcutItem))
    }

    @discardableResult
    private func open(_ item: UIApplicationShortcutItem) -> Bool {
        guard item.type == "report-a-bug", let url = URL(string: "publik-report://open") else { return false }
        SceneDelegateProxy.shared.handle(openURL: url)
        return true
    }
}
