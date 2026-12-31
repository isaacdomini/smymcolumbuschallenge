import ActivityKit
import SwiftUI
import WidgetKit

private let selahAccent = Color(red: 0.847, green: 0.518, blue: 0.141) // #D88424
private let selahBackground = Color(red: 0.082, green: 0.102, blue: 0.145)

private func readingURL(for dayNumber: Int, expired: Bool) -> URL? {
    if !expired && dayNumber >= 1 && dayNumber <= 365 {
        return URL(string: "https://smymgame.tesarsoft.com/bible-in-a-year/\(dayNumber)")
    }
    return URL(string: "https://smymgame.tesarsoft.com/bible-in-a-year")
}

private func streakLabel(for streak: Int) -> String {
    streak == 1 ? "1-day streak" : "\(streak)-day streak"
}

private func isActivityExpired(_ context: ActivityViewContext<StreakCountdownAttributes>) -> Bool {
    if context.state.midnightDate <= Date.now {
        return true
    }
    if #available(iOS 16.2, *) {
        return context.isStale
    }
    return false
}

private struct MidnightCountdownText: View {
    let midnightDate: Date

    var body: some View {
        let now = Date.now
        if midnightDate > now {
            Text(timerInterval: now...midnightDate, countsDown: true)
                .monospacedDigit()
        } else {
            Text("—")
                .monospacedDigit()
        }
    }
}

struct StreakCountdownLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: StreakCountdownAttributes.self) { context in
            let expired = isActivityExpired(context)
            // Lock Screen / Notification Center presentation
            HStack(spacing: 14) {
                ZStack {
                    Circle()
                        .fill(selahAccent.opacity(expired ? 0.12 : 0.2))
                        .frame(width: 44, height: 44)
                    Image(systemName: expired ? "clock" : "flame.fill")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundColor(expired ? .white.opacity(0.6) : selahAccent)
                }

                VStack(alignment: .leading, spacing: 3) {
                    Text(expired ? "Countdown ended" : streakLabel(for: context.state.streak))
                        .font(.headline)
                        .foregroundColor(.white)
                    if expired {
                        Text("Open Selah to check today's reading")
                            .font(.subheadline)
                            .foregroundColor(.white.opacity(0.72))
                    } else if context.state.dayNumber >= 1 && context.state.dayNumber <= 365 {
                        Text("Read Day \(context.state.dayNumber) before midnight")
                            .font(.subheadline)
                            .foregroundColor(.white.opacity(0.78))
                    } else {
                        Text("Finish today's reading before midnight")
                            .font(.subheadline)
                            .foregroundColor(.white.opacity(0.78))
                    }
                }

                Spacer(minLength: 8)

                if !expired {
                    VStack(alignment: .trailing, spacing: 2) {
                        MidnightCountdownText(midnightDate: context.state.midnightDate)
                            .font(.system(size: 22, weight: .bold, design: .rounded))
                            .foregroundColor(selahAccent)
                            .multilineTextAlignment(.trailing)
                        Text("left")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.65))
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .activityBackgroundTint(selahBackground)
            .activitySystemActionForegroundColor(.white)
            .widgetURL(readingURL(for: context.state.dayNumber, expired: expired))
        } dynamicIsland: { context in
            let expired = isActivityExpired(context)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        Image(systemName: expired ? "clock" : "flame.fill")
                            .foregroundColor(expired ? .white.opacity(0.65) : selahAccent)
                        Text(expired ? "Ended" : streakLabel(for: context.state.streak))
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(1)
                    }
                }

                DynamicIslandExpandedRegion(.trailing) {
                    if !expired {
                        MidnightCountdownText(midnightDate: context.state.midnightDate)
                            .font(.subheadline.weight(.bold))
                            .foregroundColor(selahAccent)
                            .multilineTextAlignment(.trailing)
                    }
                }

                DynamicIslandExpandedRegion(.bottom) {
                    HStack(spacing: 8) {
                        Image(systemName: "book.fill")
                            .font(.caption)
                            .foregroundColor(selahAccent)
                        if expired {
                            Text("Open Selah for today's reading")
                                .font(.caption)
                                .foregroundColor(.white.opacity(0.78))
                        } else if context.state.dayNumber >= 1 && context.state.dayNumber <= 365 {
                            Text("Bible in a Year · Day \(context.state.dayNumber)")
                                .font(.caption)
                                .foregroundColor(.white.opacity(0.85))
                        } else {
                            Text("Bible in a Year")
                                .font(.caption)
                                .foregroundColor(.white.opacity(0.85))
                        }
                        Spacer()
                        Text(expired ? "Open" : "Read now")
                            .font(.caption.weight(.semibold))
                            .foregroundColor(selahAccent)
                    }
                    .padding(.top, 2)
                }
            } compactLeading: {
                HStack(spacing: 3) {
                    Image(systemName: expired ? "clock" : "flame.fill")
                        .font(.caption2)
                        .foregroundColor(expired ? .white.opacity(0.65) : selahAccent)
                    Text(expired ? "—" : "\(context.state.streak)d")
                        .font(.caption2.weight(.bold))
                        .foregroundColor(.white)
                }
            } compactTrailing: {
                if expired {
                    Text("—")
                        .font(.caption2.weight(.semibold))
                        .foregroundColor(.white.opacity(0.65))
                        .frame(maxWidth: 52)
                        .multilineTextAlignment(.trailing)
                } else {
                    MidnightCountdownText(midnightDate: context.state.midnightDate)
                        .font(.caption2.weight(.semibold))
                        .foregroundColor(selahAccent)
                        .frame(maxWidth: 52)
                        .multilineTextAlignment(.trailing)
                }
            } minimal: {
                Image(systemName: expired ? "clock" : "flame.fill")
                    .font(.caption2)
                    .foregroundColor(expired ? .white.opacity(0.65) : selahAccent)
            }
            .widgetURL(readingURL(for: context.state.dayNumber, expired: expired))
            .keylineTint(selahAccent)
        }
    }
}
