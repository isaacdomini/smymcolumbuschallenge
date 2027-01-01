import ActivityKit
import Capacitor
import Foundation

@available(iOS 16.1, *)
private struct StreakCountdownRequest: Sendable {
    let streak: Int
    let dayNumber: Int
    let midnightDate: Date
    let eveningStartDate: Date
    let shortLabel: String
}

@available(iOS 16.1, *)
private struct StreakCountdownResult: Sendable {
    let active: Bool
    let scheduled: Bool
}

@available(iOS 16.1, *)
private actor StreakCountdownCoordinator {
    static let shared = StreakCountdownCoordinator()

    private var generation: UInt64 = 0
    private var tail: Task<Void, Never>?
    private var midnightEndTask: Task<Void, Never>?
    private var eveningStartTask: Task<Void, Never>?

    private func enqueue<T: Sendable>(_ operation: @escaping @Sendable () async -> T) async -> T {
        let previous = tail
        let next = Task<T, Never> {
            await previous?.value
            return await operation()
        }
        tail = Task {
            _ = await next.value
        }
        return await next.value
    }

    private static func midnightDate(of activity: Activity<StreakCountdownAttributes>) -> Date {
        if #available(iOS 16.2, *) {
            return activity.content.state.midnightDate
        }
        return activity.contentState.midnightDate
    }

    private static func end(_ activity: Activity<StreakCountdownAttributes>) async {
        if #available(iOS 16.2, *) {
            await activity.end(nil, dismissalPolicy: .immediate)
        } else {
            await activity.end(using: nil, dismissalPolicy: .immediate)
        }
    }

    private static func sleepUntil(_ targetDate: Date) async -> Bool {
        let delay = targetDate.timeIntervalSinceNow
        if delay > 0 {
            let maxSafeSeconds = Double(UInt64.max / 2) / 1_000_000_000.0
            let nanoseconds = UInt64(min(delay, maxSafeSeconds) * 1_000_000_000.0)
            try? await Task.sleep(nanoseconds: nanoseconds)
        }
        return !Task.isCancelled
    }

    private func cancelTimers() {
        midnightEndTask?.cancel()
        midnightEndTask = nil
        eveningStartTask?.cancel()
        eveningStartTask = nil
    }

    private func endAllActivitiesNow() async {
        for activity in Activity<StreakCountdownAttributes>.activities {
            await Self.end(activity)
        }
    }

    private func startOrUpdateActivity(request: StreakCountdownRequest, expectedGeneration: UInt64) async -> StreakCountdownResult {
        guard generation == expectedGeneration else {
            return StreakCountdownResult(active: false, scheduled: false)
        }

        let now = Date()
        guard request.streak > 0, request.midnightDate > now else {
            await endAllActivitiesNow()
            return StreakCountdownResult(active: false, scheduled: false)
        }

        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            return StreakCountdownResult(active: false, scheduled: false)
        }

        let state = StreakCountdownAttributes.ContentState(
            streak: request.streak,
            dayNumber: request.dayNumber,
            midnightDate: request.midnightDate,
            shortLabel: request.shortLabel
        )

        do {
            let existing = Activity<StreakCountdownAttributes>.activities
            if let current = existing.first {
                if #available(iOS 16.2, *) {
                    let content = ActivityContent(state: state, staleDate: request.midnightDate)
                    await current.update(content)
                } else {
                    await current.update(using: state)
                }
                for extra in existing.dropFirst() {
                    await Self.end(extra)
                }
                if generation == expectedGeneration {
                    scheduleMidnightEnd(at: request.midnightDate, expectedGeneration: expectedGeneration)
                }
                return StreakCountdownResult(active: generation == expectedGeneration, scheduled: false)
            }

            let attributes = StreakCountdownAttributes(activityKey: "daily-streak")
            let created: Activity<StreakCountdownAttributes>
            if #available(iOS 16.2, *) {
                let content = ActivityContent(state: state, staleDate: request.midnightDate)
                created = try Activity<StreakCountdownAttributes>.request(
                    attributes: attributes,
                    content: content,
                    pushType: nil
                )
            } else {
                created = try Activity<StreakCountdownAttributes>.request(
                    attributes: attributes,
                    contentState: state,
                    pushType: nil
                )
            }

            guard generation == expectedGeneration else {
                await Self.end(created)
                return StreakCountdownResult(active: false, scheduled: false)
            }

            scheduleMidnightEnd(at: request.midnightDate, expectedGeneration: expectedGeneration)
            return StreakCountdownResult(active: true, scheduled: false)
        } catch {
            CAPLog.print("StreakCountdownPlugin sync error: \(error)")
            return StreakCountdownResult(active: false, scheduled: false)
        }
    }

    private func scheduleEveningStart(request: StreakCountdownRequest, expectedGeneration: UInt64) {
        eveningStartTask?.cancel()
        eveningStartTask = Task {
            guard await Self.sleepUntil(request.eveningStartDate) else { return }
            await self.handleEveningStart(request: request, expectedGeneration: expectedGeneration)
        }
    }

    private func handleEveningStart(request: StreakCountdownRequest, expectedGeneration: UInt64) async {
        _ = await enqueue {
            guard await self.isCurrentGeneration(expectedGeneration) else { return false }
            let result = await self.startOrUpdateActivity(request: request, expectedGeneration: expectedGeneration)
            return result.active
        }
    }

    private func scheduleMidnightEnd(at midnightDate: Date, expectedGeneration: UInt64) {
        midnightEndTask?.cancel()
        midnightEndTask = Task {
            guard await Self.sleepUntil(midnightDate) else { return }
            await self.endExpiredIfCurrent(expectedGeneration: expectedGeneration)
        }
    }

    private func endExpiredIfCurrent(expectedGeneration: UInt64) async {
        await enqueue {
            await self.endExpiredActivitiesNow()
            await self.clearMidnightTaskIfCurrent(expectedGeneration)
        }
    }

    private func clearMidnightTaskIfCurrent(_ expectedGeneration: UInt64) {
        if generation == expectedGeneration {
            midnightEndTask = nil
        }
    }

    private func isCurrentGeneration(_ expectedGeneration: UInt64) -> Bool {
        generation == expectedGeneration
    }

    private func endExpiredActivitiesNow() async {
        let now = Date()
        for activity in Activity<StreakCountdownAttributes>.activities {
            if Self.midnightDate(of: activity) <= now {
                await Self.end(activity)
            }
        }
    }

    func sync(_ request: StreakCountdownRequest) async -> StreakCountdownResult {
        generation &+= 1
        let myGeneration = generation
        cancelTimers()

        return await enqueue {
            guard await self.isCurrentGeneration(myGeneration) else {
                return StreakCountdownResult(active: false, scheduled: false)
            }

            let now = Date()
            guard request.streak > 0, request.midnightDate > now else {
                await self.endAllActivitiesNow()
                return StreakCountdownResult(active: false, scheduled: false)
            }

            // iOS does not allow starting a Live Activity locally in the background without server push-to-start.
            // Before the evening window, clear stale activities and retry if the app stays foregrounded until evening.
            if now < request.eveningStartDate {
                await self.endAllActivitiesNow()
                if await self.isCurrentGeneration(myGeneration) {
                    await self.scheduleEveningStart(request: request, expectedGeneration: myGeneration)
                    return StreakCountdownResult(active: false, scheduled: true)
                }
                return StreakCountdownResult(active: false, scheduled: false)
            }

            return await self.startOrUpdateActivity(request: request, expectedGeneration: myGeneration)
        }
    }

    func dismiss() async {
        generation &+= 1
        cancelTimers()
        await enqueue {
            await self.endAllActivitiesNow()
        }
    }

    func endExpiredActivities() async {
        await enqueue {
            await self.endExpiredActivitiesNow()
        }
    }
}

@objc(StreakCountdownPlugin)
public class StreakCountdownPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StreakCountdownPlugin"
    public let jsName = "StreakCountdown"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "dismiss", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        if #available(iOS 16.1, *) {
            Task { await Self.endExpiredActivities() }
        }
    }

    /// Ends Live Activities whose countdown midnight has already passed.
    /// iOS does not run app code at midnight on its own, so this also runs when the app becomes active.
    @available(iOS 16.1, *)
    static func endExpiredActivities() async {
        await StreakCountdownCoordinator.shared.endExpiredActivities()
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

        let request = StreakCountdownRequest(
            streak: streak,
            dayNumber: dayNumber,
            midnightDate: Date(timeIntervalSince1970: midnightEpochMs / 1000.0),
            eveningStartDate: Date(timeIntervalSince1970: eveningStartEpochMs / 1000.0),
            shortLabel: shortLabel
        )

        Task {
            let result = await StreakCountdownCoordinator.shared.sync(request)
            call.resolve(["active": result.active, "scheduled": result.scheduled])
        }
    }

    @objc func dismiss(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.resolve()
            return
        }

        Task {
            await StreakCountdownCoordinator.shared.dismiss()
            call.resolve()
        }
    }
}
