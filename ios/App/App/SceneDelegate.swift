import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    func sceneDidBecomeActive(_ scene: UIScene) {
        if #available(iOS 16.1, *) {
            Task { await StreakCountdownPlugin.endExpiredActivities() }
        }
    }
}
