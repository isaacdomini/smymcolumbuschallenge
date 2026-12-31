import ActivityKit
import Foundation

@available(iOS 16.1, *)
struct StreakCountdownAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        /// Current active consecutive reading streak count.
        var streak: Int
        /// Today's Bible in a Year plan day number (1...365).
        var dayNumber: Int
        /// User's next local midnight (countdown end).
        var midnightDate: Date
        /// Optional short chip label (e.g. "5d streak").
        var shortLabel: String
    }

    /// Fixed identifier so the Live Activity stays scoped to today's reading reminder.
    var activityKey: String
}
