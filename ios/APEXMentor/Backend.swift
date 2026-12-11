import Foundation
import Security

// The signed-in session, shared with the web app (localStorage "apex:session")
// and kept in the Keychain so scheduled calls work while the phone is locked.

struct AuthUser: Codable, Equatable {
    var id: String
    var email: String
    var name: String
}

struct AuthSession: Codable, Equatable {
    var accessToken: String
    var refreshToken: String
    var expiresAt: Double // unix seconds
    var user: AuthUser
}

enum AppConfig {
    static let baseURL: URL = {
        if let s = Bundle.main.object(forInfoDictionaryKey: "APEXBaseURL") as? String, let u = URL(string: s) { return u }
        return URL(string: "https://apexmentorapp.netlify.app")!
    }()
}

extension Notification.Name {
    /// Posted when the native side changed the session (refresh / sign-out),
    /// so the web view gets the newest copy.
    static let apexSessionChanged = Notification.Name("apexSessionChanged")
    /// Posted whenever a session arrives or changes, from either side.
    static let apexSignedIn = Notification.Name("apexSignedIn")
}

struct APIError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
}

private enum Keychain {
    static let service = "com.apexmentor.app.session"

    static func load() -> AuthSession? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(AuthSession.self, from: data)
    }

    static func save(_ s: AuthSession?) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
        SecItemDelete(base as CFDictionary)
        guard let s, let data = try? JSONEncoder().encode(s) else { return }
        var add = base
        add[kSecValueData as String] = data
        // Readable after the first unlock, so a VoIP push can wake the app and
        // start the mentor call from the lock screen.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }
}

@MainActor
final class Backend {
    static let shared = Backend()

    private(set) var session: AuthSession? = Keychain.load()
    private var refreshing: Task<AuthSession?, Never>?

    /// The web app reported its session (or sign-out).
    /// Refresh tokens rotate, so only the newest copy may be used: if the
    /// native copy is newer for the same user, hand it back to the web view.
    func adoptFromWeb(_ s: AuthSession?) {
        if s == session { return }
        if let s, let cur = session, cur.user.id == s.user.id, cur.expiresAt > s.expiresAt {
            NotificationCenter.default.post(name: .apexSessionChanged, object: nil)
            return
        }
        session = s
        Keychain.save(s)
        NotificationCenter.default.post(name: .apexSignedIn, object: nil)
    }

    private func store(_ s: AuthSession?) {
        session = s
        Keychain.save(s)
        NotificationCenter.default.post(name: .apexSessionChanged, object: nil)
        NotificationCenter.default.post(name: .apexSignedIn, object: nil)
    }

    /// Exchanges the refresh token (single-flight). Nil = signed out.
    func refresh() async -> AuthSession? {
        if let t = refreshing { return await t.value }
        guard let cur = session else { return nil }
        let t = Task { @MainActor () -> AuthSession? in
            defer { self.refreshing = nil }
            do {
                let (data, status) = try await self.send("/api/auth", method: "POST", json: ["action": "refresh", "refreshToken": cur.refreshToken], token: nil)
                if status == 401 {
                    self.store(nil)
                    return nil
                }
                guard status == 200, let s = try? JSONDecoder().decode(AuthSession.self, from: data) else { return cur }
                self.store(s)
                return s
            } catch {
                return cur // offline: keep the old session
            }
        }
        refreshing = t
        return await t.value
    }

    private func validToken() async throws -> String {
        guard let s = session else { throw APIError(status: 401, message: "Open APEX and sign in first.") }
        if s.expiresAt - Date().timeIntervalSince1970 > 90 { return s.accessToken }
        guard let r = await refresh() else { throw APIError(status: 401, message: "Your session expired. Open APEX and sign in again.") }
        return r.accessToken
    }

    private func send(_ path: String, method: String, json: Any?, token: String?) async throws -> (Data, Int) {
        var req = URLRequest(url: AppConfig.baseURL.appendingPathComponent(path))
        req.httpMethod = method
        req.timeoutInterval = 30
        req.cachePolicy = .reloadIgnoringLocalCacheData
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let json {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: json)
        }
        let (data, resp) = try await URLSession.shared.data(for: req)
        return (data, (resp as? HTTPURLResponse)?.statusCode ?? 0)
    }

    /// Authenticated JSON request; refreshes the session once on 401.
    @discardableResult
    func request(_ path: String, method: String = "POST", json: Any? = nil) async throws -> [String: Any] {
        var token = try await validToken()
        for attempt in 0..<2 {
            let (data, status) = try await send(path, method: method, json: json, token: token)
            if status == 401, attempt == 0 {
                guard let s = await refresh() else { break }
                token = s.accessToken
                continue
            }
            let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
            guard (200..<300).contains(status) else {
                throw APIError(status: status, message: obj["error"] as? String ?? "Request failed (\(status)).")
            }
            return obj
        }
        throw APIError(status: 401, message: "Your session expired. Open APEX and sign in again.")
    }

    /// yyyy-MM-dd in the account's timezone (falls back to the phone's).
    static func today(timezone: String?) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = timezone.flatMap { TimeZone(identifier: $0) } ?? .current
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }

    static func uid(_ prefix: String) -> String {
        "\(prefix)_\(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(12))"
    }

    static func iso(_ d: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: d)
    }
}
