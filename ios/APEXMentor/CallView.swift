import SwiftUI

// Native call screen, styled like the web mentor screen.

private let ink = Color(red: 232 / 255, green: 230 / 255, blue: 227 / 255)
private let mute = Color(red: 138 / 255, green: 138 / 255, blue: 144 / 255)
private let pearl = Color(red: 232 / 255, green: 226 / 255, blue: 208 / 255)
private let good = Color(red: 52 / 255, green: 199 / 255, blue: 123 / 255)
private let bad = Color(red: 255 / 255, green: 90 / 255, blue: 95 / 255)

struct CallView: View {
    @Bindable var call: CallCenter

    var body: some View {
        ZStack {
            Color(apexBackground).ignoresSafeArea()
            VStack(spacing: 0) {
                header
                Spacer(minLength: 12)
                Orb(speaking: call.speaking, live: call.phase == .live)
                    .frame(width: 150, height: 150)
                    .padding(.bottom, 22)
                status
                if let error = call.error {
                    Text(error)
                        .font(.system(size: 14))
                        .foregroundStyle(bad)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 28)
                        .padding(.top, 10)
                }
                if let notice = call.notice {
                    Text(notice)
                        .font(.system(size: 13))
                        .foregroundStyle(mute)
                        .padding(.top, 8)
                }
                transcript
                    .padding(.top, 18)
                controls
                    .padding(.top, 12)
                    .padding(.bottom, 18)
            }
        }
        .preferredColorScheme(.dark)
    }

    private var header: some View {
        VStack(spacing: 4) {
            Text("APEX · MENTOR")
                .font(.system(size: 13, weight: .semibold))
                .tracking(3)
                .foregroundStyle(ink)
            if call.sparring {
                Text("Spanish sparring")
                    .font(.system(size: 12))
                    .foregroundStyle(mute)
            }
        }
        .padding(.top, 14)
    }

    private var status: some View {
        Group {
            switch call.phase {
            case .connecting:
                Text("Connecting…")
            case .live:
                if let start = call.connectedAt {
                    TimelineView(.periodic(from: start, by: 1)) { ctx in
                        Text(Self.clock(ctx.date.timeIntervalSince(start)))
                            .monospacedDigit()
                    }
                } else {
                    Text("Live")
                }
            case .ended:
                Text(call.connectedAt == nil && call.error != nil ? "Couldn't connect" : "Call ended")
            case .idle:
                Text("APEX Mentor")
            }
        }
        .font(.system(size: 22, weight: .semibold))
        .foregroundStyle(ink)
    }

    private var transcript: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    ForEach(call.actions.prefix(4)) { a in
                        HStack(spacing: 8) {
                            Image(systemName: a.ok ? "checkmark.circle.fill" : "xmark.circle.fill")
                                .foregroundStyle(a.ok ? good : bad)
                            Text(a.text)
                                .font(.system(size: 13))
                                .foregroundStyle(ink)
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
                    }
                    ForEach(call.lines) { line in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(line.role == .you ? "You" : "APEX")
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(mute)
                            Text(line.text.trimmingCharacters(in: .whitespaces))
                                .font(.system(size: 15))
                                .foregroundStyle(line.role == .you ? mute : ink)
                        }
                        .id(line.id)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 22)
            }
            .onChange(of: call.lines.last?.text) {
                if let id = call.lines.last?.id {
                    withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo(id, anchor: .bottom) }
                }
            }
        }
    }

    private var controls: some View {
        HStack(spacing: 56) {
            if call.phase == .ended || call.phase == .idle {
                RoundButton(symbol: "xmark", label: "Close", fill: Color.white.opacity(0.12)) {
                    call.dismiss()
                }
            } else {
                RoundButton(symbol: call.muted ? "mic.slash.fill" : "mic.fill", label: call.muted ? "Unmute" : "Mute",
                            fill: call.muted ? pearl.opacity(0.9) : Color.white.opacity(0.12),
                            tint: call.muted ? .black : ink) {
                    call.toggleMute()
                }
                RoundButton(symbol: "phone.down.fill", label: "End", fill: bad) {
                    call.endCall()
                }
            }
        }
    }

    static func clock(_ t: TimeInterval) -> String {
        let s = max(0, Int(t))
        return String(format: "%02d:%02d", s / 60, s % 60)
    }
}

private struct RoundButton: View {
    let symbol: String
    let label: String
    var fill: Color
    var tint: Color = .white
    let action: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            Button(action: action) {
                Image(systemName: symbol)
                    .font(.system(size: 26, weight: .semibold))
                    .foregroundStyle(tint)
                    .frame(width: 72, height: 72)
                    .background(fill, in: Circle())
            }
            .accessibilityLabel(label)
            Text(label)
                .font(.system(size: 12))
                .foregroundStyle(mute)
        }
    }
}

private struct Orb: View {
    let speaking: Bool
    let live: Bool
    @State private var pulse = false

    var body: some View {
        ZStack {
            Circle()
                .fill(pearl.opacity(0.18))
                .blur(radius: 30)
                .scaleEffect(speaking ? 1.35 : 1.0)
            Circle()
                .fill(RadialGradient(colors: [Color.white, pearl, Color(red: 0.55, green: 0.52, blue: 0.45)],
                                     center: UnitPoint(x: 0.35, y: 0.3), startRadius: 4, endRadius: 90))
                .scaleEffect(speaking ? 1.06 : (pulse ? 1.02 : 0.98))
                .opacity(live ? 1 : 0.75)
        }
        .animation(.easeInOut(duration: 0.35), value: speaking)
        .onAppear {
            withAnimation(.easeInOut(duration: 1.6).repeatForever(autoreverses: true)) { pulse = true }
        }
    }
}
