import ActivityKit
import Capacitor
import Foundation

@objc(StreakCountdownPlugin)
public class StreakCountdownPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StreakCountdownPlugin"
    public let jsName = "StreakCountdown"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "dismiss", returnType: CAPPluginReturnPromise),
    ]

    private var midnightEndTask: Task<Void, Never>?

    override public func load() {
        if #available(iOS 16.1, *) {
            Task { await Self.endExpiredActivities() }
        }
    }

    /// Ends Live Activities whose countdown midnight has already passed.
    /// iOS does not run app code at midnight on its own, so this also runs when the app becomes active.
    @available(iOS 16.1, *)
    static func endExpiredActivities() async {
        let now = Date()
        for activity in Activity<StreakCountdownAttributes>.activities {
            let midnight = midnightDate(of: activity)
            if midnight <= now {
                await end(activity)
            }
        }
    }

    @available(iOS 16.1, *)
    private static func midnightDate(of activity: Activity<StreakCountdownAttributes>) -> Date {
        if #available(iOS 16.2, *) {
            return activity.content.state.midnightDate
        }
        return activity.contentState.midnightDate
    }

    @available(iOS 16.1, *)
    private static func end(_ activity: Activity<StreakCountdownAttributes>) async {
        if #available(iOS 16.2, *) {
            await activity.end(nil, dismissalPolicy: .immediate)
        } else {
            await activity.end(using: nil, dismissalPolicy: .immediate)
        }
    }

    @objc func isSupported(_ call: CAPPluginCall) {
        if #available(iOS 16.1, *) {
            call.resolve(["supported": ActivityAuthorizationInfo().areActivitiesEnabled])
        } else {
            call.resolve(["supported": false])
        }
    }

    @objc func sync(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.resolve(["active": false, "scheduled": false])
            return
        }

        let streak = call.getInt("streak", 0)
        let dayNumber = call.getInt("dayNumber", 0)
        let midnightEpochMs = call.getDouble("midnightEpochMs", 0)
        let eveningStartEpochMs = call.getDouble("eveningStartEpochMs", 0)
        let rawLabel = call.getString("shortLabel")?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let shortLabel = rawLabel.isEmpty ? (streak > 0 ? "\(streak)d streak" : "Read today") : rawLabel

        let now = Date()
        let midnightDate = Date(timeIntervalSince1970: midnightEpochMs / 1000.0)
        let eveningStartDate = Date(timeIntervalSince1970: eveningStartEpochMs / 1000.0)

        guard streak > 0, midnightDate > now else {
            Task {
                await endAllActivities()
                call.resolve(["active": false, "scheduled": false])
            }
            return
        }

        // iOS does not allow starting a Live Activity locally in the background without server push-to-start,
        // so clear any stale activity before the evening window and start/update once inside the window.
        guard now >= eveningStartDate else {
            Task {
                await endAllActivities()
                call.resolve(["active": false, "scheduled": false])
            }
            return
        }

        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            call.resolve(["active": false, "scheduled": false])
            return
        }

        let state = StreakCountdownAttributes.ContentState(
            streak: streak,
            dayNumber: dayNumber,
            midnightDate: midnightDate,
            shortLabel: shortLabel
        )

        Task {
            do {
                let existing = Activity<StreakCountdownAttributes>.activities
                if let current = existing.first {
                    if #available(iOS 16.2, *) {
                        let content = ActivityContent(state: state, staleDate: midnightDate)
                        await current.update(content)
                    } else {
                        await current.update(using: state)
                    }
                    // Clean up any duplicate activities if present.
                    for extra in existing.dropFirst() {
                        await Self.end(extra)
                    }
                    self.scheduleMidnightEnd(at: midnightDate)
                    call.resolve(["active": true, "scheduled": false])
                    return
                }

                let attributes = StreakCountdownAttributes(activityKey: "daily-streak")
                if #available(iOS 16.2, *) {
                    let content = ActivityContent(state: state, staleDate: midnightDate)
                    _ = try Activity<StreakCountdownAttributes>.request(
                        attributes: attributes,
                        content: content,
                        pushType: nil
                    )
                } else {
                    _ = try Activity<StreakCountdownAttributes>.request(
                        attributes: attributes,
                        contentState: state,
                        pushType: nil
                    )
                }
                self.scheduleMidnightEnd(at: midnightDate)
                call.resolve(["active": true, "scheduled": false])
            } catch {
                CAPLog.print("StreakCountdownPlugin sync error: \(error)")
                call.resolve(["active": false, "scheduled": false])
            }
        }
    }

    @objc func dismiss(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.resolve()
            return
        }

        Task {
            await endAllActivities()
            call.resolve()
        }
    }

    @available(iOS 16.1, *)
    private func endAllActivities() async {
        midnightEndTask?.cancel()
        midnightEndTask = nil
        for activity in Activity<StreakCountdownAttributes>.activities {
            await Self.end(activity)
        }
    }

    @available(iOS 16.1, *)
    private func scheduleMidnightEnd(at midnightDate: Date) {
        midnightEndTask?.cancel()
        midnightEndTask = Task {
            let delay = midnightDate.timeIntervalSinceNow
            if delay > 0 {
                let nanoseconds = UInt64(delay * 1_000_000_000)
                try? await Task.sleep(nanoseconds: nanoseconds)
            }
            guard !Task.isCancelled else { return }
            await Self.endExpiredActivities()
        }
    }
}
