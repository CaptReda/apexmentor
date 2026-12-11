import AppIntents

// Siri and Shortcuts: "Hey Siri, talk to APEX", "Practice Spanish with APEX".
// These phrases work as soon as the app is installed; no setup needed.

struct CallMentorIntent: AppIntent {
    static var title: LocalizedStringResource = "Call APEX Mentor"
    static var description = IntentDescription("Start a voice call with your APEX mentor.")
    static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        CallCenter.shared.startOutgoing(sparring: false)
        return .result()
    }
}

struct SpanishPracticeIntent: AppIntent {
    static var title: LocalizedStringResource = "Practice Spanish with APEX"
    static var description = IntentDescription("Start a Spanish sparring call with your APEX mentor.")
    static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        CallCenter.shared.startOutgoing(sparring: true)
        return .result()
    }
}

struct APEXShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: CallMentorIntent(),
            phrases: [
                "Talk to \(.applicationName)",
                "Call my mentor in \(.applicationName)",
                "Start a call with \(.applicationName)",
                "Check in with \(.applicationName)",
            ],
            shortTitle: "Call Mentor",
            systemImageName: "phone.fill"
        )
        AppShortcut(
            intent: SpanishPracticeIntent(),
            phrases: [
                "Practice Spanish with \(.applicationName)",
                "Start Spanish practice in \(.applicationName)",
            ],
            shortTitle: "Spanish Practice",
            systemImageName: "character.bubble.fill"
        )
    }
}
