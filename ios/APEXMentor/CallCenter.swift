import AVFoundation
import CallKit
import Observation
import PushKit
import UIKit

// Real phone calls from APEX: a VoIP push (sent by the server's call
// scheduler) rings the phone through CallKit, even when it's locked. Answering
// starts a native Gemini Live session. Calls started in the app or by Siri go
// through CallKit too, so they keep running with the screen off.

extension Notification.Name {
    /// The dashboard changed during a call: reload the web view.
    static let apexReloadWeb = Notification.Name("apexReloadWeb")
}

struct CallLine: Identifiable {
    let id = UUID()
    let role: LiveSession.Role
    var text: String
    let at: Date
}

struct CallActionItem: Identifiable {
    let id = UUID()
    let ok: Bool
    let text: String
}

@MainActor
@Observable
final class CallCenter: NSObject {
    static let shared = CallCenter()

    enum Phase: Equatable { case idle, connecting, live, ended }

    var phase: Phase = .idle
    var showCallUI = false
    var lines: [CallLine] = []
    var actions: [CallActionItem] = []
    var muted = false
    var speaking = false
    var sparring = false
    var notice: String?
    var error: String?
    var connectedAt: Date?

    @ObservationIgnored private let provider: CXProvider
    @ObservationIgnored private let controller = CXCallController()
    @ObservationIgnored private var registry: PKPushRegistry?
    @ObservationIgnored private var callUUID: UUID?
    @ObservationIgnored private var outgoing = false
    @ObservationIgnored private var incomingId: String?
    @ObservationIgnored private var live: LiveSession?
    @ObservationIgnored private var audioActive = false
    @ObservationIgnored private var startedAt: Date?
    @ObservationIgnored private var today = Backend.today(timezone: nil)
    @ObservationIgnored private var voipToken: String?
    @ObservationIgnored private var registeredKey: String?
    @ObservationIgnored private var speakingReset: Task<Void, Never>?
    @ObservationIgnored private var ringTimeout: Task<Void, Never>?

    override init() {
        let cfg = CXProviderConfiguration()
        cfg.supportsVideo = false
        cfg.maximumCallGroups = 1
        cfg.maximumCallsPerCallGroup = 1
        cfg.supportedHandleTypes = [.generic]
        cfg.includesCallsInRecents = true
        provider = CXProvider(configuration: cfg)
        super.init()
        provider.setDelegate(self, queue: nil) // main queue
        NotificationCenter.default.addObserver(forName: .apexSignedIn, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.registerDevice() }
        }
    }

    // MARK: - VoIP registration

    /// Must run at every launch: iOS delivers VoIP pushes only to apps that
    /// registered for them.
    func registerForVoIP() {
        guard registry == nil else { return }
        let r = PKPushRegistry(queue: .main)
        r.delegate = self
        r.desiredPushTypes = [.voIP]
        registry = r
    }

    /// Development builds (run from Xcode) get pushes from Apple's sandbox.
    static var sandbox: Bool {
        #if DEBUG
        return true
        #else
        return false
        #endif
    }

    private func registerDevice() {
        guard let token = voipToken, let s = Backend.shared.session else { return }
        let key = "\(s.user.id):\(token)"
        guard key != registeredKey else { return }
        registeredKey = key
        Task { @MainActor in
            do {
                try await Backend.shared.request("/api/calls", json: ["action": "register", "token": token, "sandbox": Self.sandbox])
            } catch {
                self.registeredKey = nil // try again next time
            }
        }
    }

    // MARK: - Starting calls

    private func reportIncoming(callId: String?, completion: @escaping () -> Void) {
        let uuid = UUID()
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: "APEX Mentor")
        update.localizedCallerName = "APEX Mentor"
        update.hasVideo = false
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        let busy = callUUID != nil
        if !busy {
            callUUID = uuid
            outgoing = false
            incomingId = callId
            sparring = false
            resetCallState()
            phase = .idle
            showCallUI = false
        }
        // iOS requires every VoIP push to be reported to CallKit.
        provider.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
            Task { @MainActor in
                defer { completion() }
                guard let self else { return }
                if busy {
                    self.provider.reportCall(with: uuid, endedAt: nil, reason: .unanswered)
                } else if error != nil {
                    self.callUUID = nil
                    self.incomingId = nil
                } else {
                    self.ringTimeout = Task { @MainActor [weak center = self] in
                        try? await Task.sleep(for: .seconds(45))
                        guard let center, !Task.isCancelled, center.callUUID == uuid, center.phase == .idle else { return }
                        center.provider.reportCall(with: uuid, endedAt: Date(), reason: .unanswered)
                        center.teardown(error: nil)
                    }
                }
            }
        }
    }

    #if DEBUG
    /// Simulator testing: rings like a scheduled call (VoIP pushes can't reach
    /// the simulator). Open apexmentor://test-incoming.
    func simulateIncoming() {
        reportIncoming(callId: nil) {}
    }
    #endif

    /// In-app mic button, Siri or a Shortcut.
    func startOutgoing(sparring: Bool) {
        if callUUID != nil {
            showCallUI = true
            return
        }
        resetCallState()
        guard Backend.shared.session != nil else {
            error = "Sign in to APEX first, then call your mentor."
            phase = .ended
            showCallUI = true
            return
        }
        let uuid = UUID()
        callUUID = uuid
        outgoing = true
        incomingId = nil
        self.sparring = sparring
        phase = .connecting
        showCallUI = true
        let action = CXStartCallAction(call: uuid, handle: CXHandle(type: .generic, value: "APEX Mentor"))
        action.isVideo = false
        controller.request(CXTransaction(action: action)) { [weak self] err in
            guard let err else { return }
            Task { @MainActor in
                guard let self, self.callUUID == uuid else { return }
                self.callUUID = nil
                self.error = "Couldn't start the call: \(err.localizedDescription)"
                self.phase = .ended
            }
        }
    }

    private var kickoff: String {
        sparring
            ? "[Call connected — Spanish sparring mode ON. Greet me in Spanish and start a short clinical role play at my level.]"
            : "[Call connected. Greet me and open with the single most important gap on my dashboard.]"
    }

    private func configureAudioSession(speaker: Bool) {
        var opts: AVAudioSession.CategoryOptions = [.allowBluetoothHFP]
        if speaker { opts.insert(.defaultToSpeaker) }
        try? AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .voiceChat, options: opts)
    }

    /// Fetch the live dashboard, mint a Gemini session on the server, connect.
    private func begin() {
        guard let uuid = callUUID else { return }
        Task { @MainActor in
            do {
                var incoming: Any = NSNull()
                if let id = incomingId,
                   let r = try? await Backend.shared.request("/api/calls", json: ["action": "answer", "id": id]),
                   let label = r["label"] as? String, let reason = r["reason"] as? String {
                    incoming = ["label": label, "reason": reason]
                }
                let st = try await Backend.shared.request("/api/state", method: "GET")
                guard let state = st["state"] as? [String: Any] else {
                    throw APIError(status: 0, message: "Open APEX once to finish setting up your account, then call again.")
                }
                let tz = (state["settings"] as? [String: Any])?["timezone"] as? String
                today = Backend.today(timezone: tz)
                let sess = try await Backend.shared.request("/api/mentor/session", json: [
                    "state": state, "today": today, "sparring": sparring, "incoming": incoming,
                ])
                guard let token = sess["token"] as? String, let setup = sess["setup"] as? [String: Any] else {
                    throw APIError(status: 0, message: "The APEX server needs an update before native calls work.")
                }
                guard callUUID == uuid else { return } // hung up while connecting
                let session = LiveSession(state: state, today: today)
                session.onEvent = { e in self.handle(e) } // cleared in teardown()
                live = session
                session.connect(token: token, setup: setup, kickoff: kickoff)
                if audioActive { session.startAudio() }
                if muted { session.setMuted(true) }
            } catch {
                guard callUUID == uuid else { return }
                fail(error.localizedDescription)
            }
        }
    }

    // MARK: - In-call controls

    func endCall() {
        guard let uuid = callUUID else {
            dismiss()
            return
        }
        controller.request(CXTransaction(action: CXEndCallAction(call: uuid))) { [weak self] err in
            guard err != nil else { return }
            Task { @MainActor in self?.teardown(error: nil) }
        }
    }

    func toggleMute() {
        guard let uuid = callUUID else { return }
        controller.request(CXTransaction(action: CXSetMutedCallAction(call: uuid, muted: !muted))) { _ in }
    }

    /// Close the call screen once the call is over.
    func dismiss() {
        guard callUUID == nil else { return }
        showCallUI = false
        phase = .idle
        error = nil
        notice = nil
    }

    // MARK: - Session events

    private func handle(_ e: LiveSession.Event) {
        switch e {
        case .connected:
            phase = .live
            connectedAt = Date()
            startedAt = Date()
            if outgoing, let uuid = callUUID { provider.reportOutgoingCall(with: uuid, connectedAt: Date()) }
        case .transcript(let role, let text):
            if let last = lines.last, last.role == role {
                lines[lines.count - 1].text += text
            } else {
                lines.append(CallLine(role: role, text: text, at: Date()))
            }
            if lines.count > 300 { lines.removeFirst(lines.count - 300) }
        case .action(let ok, let text):
            actions.insert(CallActionItem(ok: ok, text: text), at: 0)
        case .speaking:
            speaking = true
            speakingReset?.cancel()
            speakingReset = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .milliseconds(700))
                if !Task.isCancelled { self?.speaking = false }
            }
        case .notice(let n):
            notice = n
        case .closed(let err):
            if let uuid = callUUID {
                provider.reportCall(with: uuid, endedAt: Date(), reason: err == nil ? .remoteEnded : .failed)
            }
            teardown(error: err)
        }
    }

    private func fail(_ message: String) {
        if let uuid = callUUID { provider.reportCall(with: uuid, endedAt: Date(), reason: .failed) }
        showCallUI = true
        teardown(error: message)
    }

    private func resetCallState() {
        lines = []
        actions = []
        notice = nil
        error = nil
        muted = false
        speaking = false
        connectedAt = nil
        startedAt = nil
    }

    private func teardown(error: String?) {
        ringTimeout?.cancel()
        let session = live
        live = nil
        session?.onEvent = nil
        session?.end()
        let started = startedAt
        let changed = session?.stateChanged ?? false
        if let started { saveCall(started: started, ended: Date(), actions: session?.okActions ?? []) }
        else if changed { NotificationCenter.default.post(name: .apexReloadWeb, object: nil) }
        callUUID = nil
        incomingId = nil
        audioActive = false
        startedAt = nil
        speaking = false
        if let error { self.error = error }
        if showCallUI {
            phase = .ended
        } else {
            phase = .idle
        }
    }

    /// Saves the transcript under Recent calls, like the web call screen does.
    private func saveCall(started: Date, ended: Date, actions okActions: [String]) {
        let mins = max(1, Int((ended.timeIntervalSince(started) / 60).rounded()))
        let n = okActions.count
        let call: [String: Any] = [
            "id": Backend.uid("call"),
            "startedAt": Backend.iso(started),
            "endedAt": Backend.iso(ended),
            "sparring": sparring,
            "transcript": lines.map { ["role": $0.role == .you ? "you" : "mentor", "text": $0.text, "at": Backend.iso($0.at)] },
            "actions": okActions,
        ]
        let event: [String: Any] = [
            "id": Backend.uid("act"),
            "at": Backend.iso(ended),
            "date": today,
            "pillar": sparring ? "spanish" : "system",
            "kind": "system",
            "text": "Mentor call\(sparring ? " (sparring)" : "") · \(mins) min · \(n) update\(n == 1 ? "" : "s")",
            "source": "mentor",
        ]
        Task { @MainActor in
            _ = try? await Backend.shared.request("/api/state", method: "PUT", json: [
                "diff": ["upserts": ["calls": [call], "activity": [event]], "deletes": [String: Any]()],
            ])
            NotificationCenter.default.post(name: .apexReloadWeb, object: nil)
        }
    }
}

// MARK: - CallKit

extension CallCenter: CXProviderDelegate {
    nonisolated func providerDidReset(_ provider: CXProvider) {
        MainActor.assumeIsolated { self.teardown(error: nil) }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        MainActor.assumeIsolated {
            self.configureAudioSession(speaker: true)
            provider.reportOutgoingCall(with: action.callUUID, startedConnectingAt: Date())
            action.fulfill()
            self.begin()
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        MainActor.assumeIsolated {
            self.ringTimeout?.cancel()
            self.configureAudioSession(speaker: false)
            action.fulfill()
            self.phase = .connecting
            self.showCallUI = true
            self.begin()
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        MainActor.assumeIsolated {
            action.fulfill()
            self.teardown(error: nil)
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        MainActor.assumeIsolated {
            self.muted = action.isMuted
            self.live?.setMuted(action.isMuted)
            action.fulfill()
        }
    }

    nonisolated func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        MainActor.assumeIsolated {
            self.audioActive = true
            self.live?.startAudio()
        }
    }

    nonisolated func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        MainActor.assumeIsolated { self.audioActive = false }
    }
}

// MARK: - PushKit

extension CallCenter: PKPushRegistryDelegate {
    nonisolated func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        let hex = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
        MainActor.assumeIsolated {
            self.voipToken = hex
            self.registeredKey = nil
            self.registerDevice()
        }
    }

    nonisolated func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
        let callId = payload.dictionaryPayload["callId"] as? String
        MainActor.assumeIsolated { self.reportIncoming(callId: callId, completion: completion) }
    }

    nonisolated func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {}
}
