import ActivityKit
import SwiftUI
import WidgetKit

private let selahAccent = Color(red: 0.847, green: 0.518, blue: 0.141) // #D88424
private let selahBackground = Color(red: 0.082, green: 0.102, blue: 0.145)

private func readingURL(for dayNumber: Int) -> URL? {
    if dayNumber >= 1 && dayNumber <= 365 {
        return URL(string: "https://smymgame.tesarsoft.com/bible-in-a-year/\(dayNumber)")
    }
    return URL(string: "https://smymgame.tesarsoft.com/bible-in-a-year")
}

private func streakLabel(for streak: Int) -> String {
    streak == 1 ? "1-day streak" : "\(streak)-day streak"
}

private struct MidnightCountdownText: View {
    let midnightDate: Date

    var body: some View {
        let now = Date.now
        if midnightDate > now {
            Text(timerInterval: now...midnightDate, countsDown: true)
                .monospacedDigit()
        } else {
            Text("0:00")
                .monospacedDigit()
        }
    }
}

struct StreakCountdownLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: StreakCountdownAttributes.self) { context in
            // Lock Screen / Notification Center presentation
            HStack(spacing: 14) {
                ZStack {
                    Circle()
                        .fill(selahAccent.opacity(0.2))
                        .frame(width: 44, height: 44)
                    Image(systemName: "flame.fill")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundColor(selahAccent)
                }

                VStack(alignment: .leading, spacing: 3) {
                    Text(streakLabel(for: context.state.streak))
                        .font(.headline)
                        .foregroundColor(.white)
                    if context.state.dayNumber >= 1 && context.state.dayNumber <= 365 {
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
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .activityBackgroundTint(selahBackground)
            .activitySystemActionForegroundColor(.white)
            .widgetURL(readingURL(for: context.state.dayNumber))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        Image(systemName: "flame.fill")
                            .foregroundColor(selahAccent)
                        Text(streakLabel(for: context.state.streak))
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(1)
                    }
                }

                DynamicIslandExpandedRegion(.trailing) {
                    MidnightCountdownText(midnightDate: context.state.midnightDate)
                        .font(.subheadline.weight(.bold))
                        .foregroundColor(selahAccent)
                        .multilineTextAlignment(.trailing)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    HStack(spacing: 8) {
                        Image(systemName: "book.fill")
                            .font(.caption)
                            .foregroundColor(selahAccent)
                        if context.state.dayNumber >= 1 && context.state.dayNumber <= 365 {
                            Text("Bible in a Year · Day \(context.state.dayNumber)")
                                .font(.caption)
                                .foregroundColor(.white.opacity(0.85))
                        } else {
                            Text("Bible in a Year")
                                .font(.caption)
                                .foregroundColor(.white.opacity(0.85))
                        }
                        Spacer()
                        Text("Read now")
                            .font(.caption.weight(.semibold))
                            .foregroundColor(selahAccent)
                    }
                    .padding(.top, 2)
                }
            } compactLeading: {
                HStack(spacing: 3) {
                    Image(systemName: "flame.fill")
                        .font(.caption2)
                        .foregroundColor(selahAccent)
                    Text("\(context.state.streak)d")
                        .font(.caption2.weight(.bold))
                        .foregroundColor(.white)
                }
            } compactTrailing: {
                MidnightCountdownText(midnightDate: context.state.midnightDate)
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(selahAccent)
                    .frame(maxWidth: 52)
                    .multilineTextAlignment(.trailing)
            } minimal: {
                Image(systemName: "flame.fill")
                    .font(.caption2)
                    .foregroundColor(selahAccent)
            }
            .widgetURL(readingURL(for: context.state.dayNumber))
            .keylineTint(selahAccent)
        }
    }
}
