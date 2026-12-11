import AVFoundation
import Foundation

// Native Gemini Live client: the same protocol the web call screen speaks via
// @google/genai, over a raw WebSocket so it keeps running inside a CallKit call
// with the screen locked. Mic: 16 kHz PCM16 mono in ~100 ms chunks. Model: 24 kHz.

final class AudioPipeline {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let playFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!
    private let sendFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
    private var converter: AVAudioConverter?
    private var pending = Data() // touched only on the audio tap thread
    private let lock = NSLock()
    private var _muted = false
    private var configObserver: NSObjectProtocol?

    /// Called on the audio thread with ~100 ms of 16 kHz PCM16.
    var onChunk: ((Data) -> Void)?
    private(set) var running = false

    var muted: Bool {
        get { lock.withLock { _muted } }
        set { lock.withLock { _muted = newValue } }
    }

    func start() throws {
        guard !running else { return }
        let input = engine.inputNode
        // Echo cancellation, so the mentor doesn't hear itself on speaker.
        try? input.setVoiceProcessingEnabled(true)
        let inFormat = input.outputFormat(forBus: 0)
        guard inFormat.sampleRate > 0, inFormat.channelCount > 0 else {
            throw APIError(status: 0, message: "No microphone is available.")
        }
        let conv = AVAudioConverter(from: inFormat, to: sendFormat)
        conv?.downmix = true
        converter = conv
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: playFormat)
        input.installTap(onBus: 0, bufferSize: 4096, format: inFormat) { [weak self] buf, _ in
            self?.capture(buf)
        }
        engine.prepare()
        try engine.start()
        player.play()
        running = true
        // Route changes (speaker, AirPods) stop the engine: start it again.
        configObserver = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            guard let self, self.running else { return }
            try? self.engine.start()
            self.player.play()
        }
    }

    private func capture(_ buf: AVAudioPCMBuffer) {
        guard let converter, !muted else { return }
        let ratio = sendFormat.sampleRate / buf.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buf.frameLength) * ratio) + 64
        guard let out = AVAudioPCMBuffer(pcmFormat: sendFormat, frameCapacity: capacity) else { return }
        var fed = false
        var err: NSError?
        let status = converter.convert(to: out, error: &err) { _, st in
            if fed {
                st.pointee = .noDataNow
                return nil
            }
            fed = true
            st.pointee = .haveData
            return buf
        }
        guard status != .error, out.frameLength > 0, let ch = out.int16ChannelData else { return }
        pending.append(Data(bytes: ch[0], count: Int(out.frameLength) * 2))
        if pending.count >= 3200 { // 100 ms at 16 kHz × 2 bytes
            let chunk = pending
            pending.removeAll(keepingCapacity: true)
            onChunk?(chunk)
        }
    }

    /// Queue a base64 PCM16 24 kHz chunk from the model.
    func play(base64: String) {
        guard running, let data = Data(base64Encoded: base64), data.count >= 2 else { return }
        let frames = data.count / 2
        guard let buf = AVAudioPCMBuffer(pcmFormat: playFormat, frameCapacity: AVAudioFrameCount(frames)),
              let dst = buf.floatChannelData?[0] else { return }
        buf.frameLength = AVAudioFrameCount(frames)
        data.withUnsafeBytes { raw in
            for i in 0..<frames {
                dst[i] = Float(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))) / 32768
            }
        }
        player.scheduleBuffer(buf, completionHandler: nil)
        if !player.isPlaying { player.play() }
    }

    /// The user talked over the mentor: drop what's queued.
    func interrupt() {
        guard running else { return }
        player.stop()
        player.play()
    }

    func stop() {
        guard running else { return }
        running = false
        if let configObserver { NotificationCenter.default.removeObserver(configObserver) }
        configObserver = nil
        engine.inputNode.removeTap(onBus: 0)
        player.stop()
        engine.stop()
    }
}

@MainActor
final class LiveSession {
    enum Role { case you, mentor }

    enum Event {
        case connected
        case transcript(Role, String)
        case action(ok: Bool, text: String)
        case speaking
        case notice(String)
        case closed(error: String?)
    }

    var onEvent: ((Event) -> Void)?
    private(set) var okActions: [String] = []
    private(set) var stateChanged = false

    private var state: [String: Any]
    private let today: String
    private let audio = AudioPipeline()
    private var ws: URLSessionWebSocketTask?
    private var ready = false
    private var closed = false
    private var userEnded = false
    private var kickoff = ""
    private var toolChain: Task<Void, Never>?

    init(state: [String: Any], today: String) {
        self.state = state
        self.today = today
    }

    func connect(token: String, setup: [String: Any], kickoff: String) {
        self.kickoff = kickoff
        var comps = URLComponents(string: "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained")!
        comps.queryItems = [URLQueryItem(name: "access_token", value: token)]
        let task = URLSession.shared.webSocketTask(with: comps.url!)
        task.maximumMessageSize = 16 * 1024 * 1024
        ws = task
        task.resume()
        send(["setup": setup])
        receive()
    }

    /// Start the mic and speaker (after CallKit activates the audio session).
    func startAudio() {
        guard !audio.running, !closed else { return }
        audio.onChunk = { [weak self] data in
            let b64 = data.base64EncodedString()
            Task { @MainActor in self?.sendAudio(b64) }
        }
        do {
            try audio.start()
        } catch {
            onEvent?(.notice("Microphone problem: \(error.localizedDescription)"))
        }
    }

    func setMuted(_ m: Bool) {
        audio.muted = m
        if m, ready { send(["realtimeInput": ["audioStreamEnd": true]]) }
    }

    func end() {
        userEnded = true
        finish(error: nil)
    }

    // MARK: - Wire

    private func send(_ obj: [String: Any]) {
        guard let ws, let data = try? JSONSerialization.data(withJSONObject: obj),
              let s = String(data: data, encoding: .utf8) else { return }
        ws.send(.string(s)) { _ in }
    }

    private func sendAudio(_ b64: String) {
        guard ready, !closed else { return }
        send(["realtimeInput": ["audio": ["data": b64, "mimeType": "audio/pcm;rate=16000"]]])
    }

    private func receive() {
        ws?.receive { [weak self] result in
            Task { @MainActor in
                guard let self, !self.closed else { return }
                switch result {
                case .failure:
                    let code = self.ws?.closeCode ?? .invalid
                    let reason = self.ws?.closeReason.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                    if self.userEnded || code == .normalClosure {
                        self.finish(error: nil)
                    } else {
                        self.finish(error: reason.isEmpty ? "The call dropped. Check your connection and call back." : "Session closed: \(reason)")
                    }
                case .success(let msg):
                    switch msg {
                    case .data(let d): self.handle(d)
                    case .string(let s): self.handle(Data(s.utf8))
                    @unknown default: break
                    }
                    self.receive()
                }
            }
        }
    }

    private func handle(_ data: Data) {
        guard let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
        if m["setupComplete"] != nil {
            ready = true
            send(["clientContent": ["turns": [["role": "user", "parts": [["text": kickoff]]]], "turnComplete": true]])
            onEvent?(.connected)
        }
        if let sc = m["serverContent"] as? [String: Any] {
            if sc["interrupted"] as? Bool == true { audio.interrupt() }
            if let parts = (sc["modelTurn"] as? [String: Any])?["parts"] as? [[String: Any]] {
                for p in parts {
                    if let d = p["inlineData"] as? [String: Any], let b64 = d["data"] as? String,
                       (d["mimeType"] as? String ?? "").hasPrefix("audio/") {
                        audio.play(base64: b64)
                        onEvent?(.speaking)
                    }
                }
            }
            if let t = (sc["inputTranscription"] as? [String: Any])?["text"] as? String, !t.isEmpty {
                onEvent?(.transcript(.you, t))
            }
            if let t = (sc["outputTranscription"] as? [String: Any])?["text"] as? String, !t.isEmpty {
                onEvent?(.transcript(.mentor, t))
            }
        }
        if let calls = (m["toolCall"] as? [String: Any])?["functionCalls"] as? [[String: Any]], !calls.isEmpty {
            runTools(calls)
        }
        if m["goAway"] != nil {
            onEvent?(.notice("The session will end shortly. Wrap up or call back."))
        }
    }

    /// Tool calls run in order through the APEX server, which applies them to
    /// your data and returns the updated dashboard.
    private func runTools(_ calls: [[String: Any]]) {
        let previous = toolChain
        toolChain = Task { @MainActor in
            await previous?.value
            var responses: [[String: Any]] = []
            for fc in calls {
                let name = fc["name"] as? String ?? ""
                let args = fc["args"] as? [String: Any] ?? [:]
                var response: [String: Any]
                do {
                    let r = try await Backend.shared.request("/api/mentor/tools", json: ["name": name, "args": args, "state": state, "today": today])
                    let ok = r["ok"] as? Bool ?? false
                    let message = r["message"] as? String ?? ""
                    if ok, name != "get_dashboard", let next = r["state"] as? [String: Any] {
                        state = next
                        stateChanged = true
                    }
                    if name != "get_dashboard" {
                        onEvent?(.action(ok: ok, text: message))
                        if ok { okActions.append(message) }
                    }
                    response = ["ok": ok, "message": message]
                    if let d = r["data"], !(d is NSNull) { response["data"] = d }
                } catch {
                    response = ["ok": false, "message": "Couldn't reach the APEX server: \(error.localizedDescription)"]
                }
                var fr: [String: Any] = ["name": name, "response": response]
                if let id = fc["id"] { fr["id"] = id }
                responses.append(fr)
            }
            send(["toolResponse": ["functionResponses": responses]])
        }
    }

    private func finish(error: String?) {
        guard !closed else { return }
        closed = true
        ready = false
        audio.stop()
        ws?.cancel(with: .normalClosure, reason: nil)
        ws = nil
        onEvent?(.closed(error: error))
    }
}
