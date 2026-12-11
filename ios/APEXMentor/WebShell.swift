import SwiftUI
import WebKit

// The whole APEX dashboard is the live web app, shown full-screen. A small
// bridge shares the sign-in with the native side (needed for calls while the
// phone is locked) and routes the mentor button to a native CallKit call.

let apexBackground = UIColor(red: 7 / 255, green: 7 / 255, blue: 10 / 255, alpha: 1)

enum Bridge {
    static func json(_ s: AuthSession?) -> String {
        guard let s, let data = try? JSONEncoder().encode(s), let str = String(data: data, encoding: .utf8) else { return "null" }
        return str
    }

    /// Writes the native session into the page if it's newer for the same
    /// user (refresh tokens rotate; only the newest copy works).
    static func adopt(_ s: AuthSession?) -> String {
        """
        (function () {
          try {
            var K = 'apex:session';
            var nat = \(json(s));
            var cur = JSON.parse(localStorage.getItem(K) || 'null');
            if (nat && (!cur || (cur.user && cur.user.id === nat.user.id && (cur.expiresAt || 0) < nat.expiresAt))) {
              localStorage.setItem(K, JSON.stringify(nat));
            }
          } catch (e) {}
        })();
        """
    }

    static func bootstrap(_ s: AuthSession?) -> String {
        """
        \(adopt(s))
        (function () {
          var K = 'apex:session';
          var post = function () {
            try { window.webkit.messageHandlers.apexSession.postMessage(localStorage.getItem(K) || ''); } catch (e) {}
          };
          var setItem = Storage.prototype.setItem, removeItem = Storage.prototype.removeItem;
          Storage.prototype.setItem = function (k, v) { setItem.call(this, k, v); if (k === K) post(); };
          Storage.prototype.removeItem = function (k) { removeItem.call(this, k); if (k === K) post(); };
          window.apexNative = {
            platform: 'ios',
            version: 1,
            call: function (o) { window.webkit.messageHandlers.apexCall.postMessage(o || {}); }
          };
          post();
        })();
        """
    }
}

/// WKUserContentController retains its handlers; this breaks the cycle.
@MainActor
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(ucc, didReceive: message)
    }
}

struct WebShell: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let c = context.coordinator
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.applicationNameForUserAgent = "APEXMentoriOS/1.0"
        let handler = WeakHandler(c)
        cfg.userContentController.add(handler, name: "apexSession")
        cfg.userContentController.add(handler, name: "apexCall")
        cfg.userContentController.addUserScript(
            WKUserScript(source: Bridge.bootstrap(Backend.shared.session), injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.navigationDelegate = c
        wv.uiDelegate = c
        wv.isOpaque = false
        wv.backgroundColor = apexBackground
        wv.scrollView.backgroundColor = apexBackground
        // The page lays itself out with env(safe-area-inset-*) (viewport-fit=cover).
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        wv.allowsBackForwardNavigationGestures = true
        #if DEBUG
        wv.isInspectable = true
        #endif
        c.webView = wv
        // Hide the "Powered by Netlify" badge that the free plan injects.
        let rules = #"[{"trigger":{"url-filter":"\\.netlify/scripts/hud"},"action":{"type":"block"}}]"#
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "apex-blocklist", encodedContentRuleList: rules) { list, _ in
            if let list { wv.configuration.userContentController.add(list) }
            wv.load(URLRequest(url: AppConfig.baseURL))
        }
        return wv
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        weak var webView: WKWebView?
        private var observers: [NSObjectProtocol] = []

        override init() {
            super.init()
            let nc = NotificationCenter.default
            observers.append(nc.addObserver(forName: .apexSessionChanged, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.pushSession() }
            })
            observers.append(nc.addObserver(forName: .apexReloadWeb, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { _ = self?.webView?.reload() }
            })
            observers.append(nc.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.pushSession() }
            })
        }

        private func pushSession() {
            webView?.evaluateJavaScript(Bridge.adopt(Backend.shared.session), completionHandler: nil)
        }

        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
            switch message.name {
            case "apexSession":
                let raw = message.body as? String ?? ""
                if raw.isEmpty {
                    Backend.shared.adoptFromWeb(nil)
                } else if let s = try? JSONDecoder().decode(AuthSession.self, from: Data(raw.utf8)) {
                    Backend.shared.adoptFromWeb(s)
                }
            case "apexCall":
                let body = message.body as? [String: Any]
                CallCenter.shared.startOutgoing(sparring: body?["sparring"] as? Bool ?? false)
            default:
                break
            }
        }

        // Microphone for any in-page audio: allowed for the APEX site only.
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(origin.host == AppConfig.baseURL.host ? .grant : .deny)
        }

        // Links to other sites open in Safari.
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url, let scheme = url.scheme?.lowercased() else {
                decisionHandler(.allow)
                return
            }
            let isWeb = scheme == "http" || scheme == "https"
            if isWeb, url.host != AppConfig.baseURL.host, navigationAction.targetFrame?.isMainFrame ?? true {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            if !isWeb, !["about", "blob", "data"].contains(scheme) {
                UIApplication.shared.open(url) // mailto:, tel:, sms:
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = navigationAction.request.url { UIApplication.shared.open(url) }
            return nil
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            let nsError = error as NSError
            if nsError.code == NSURLErrorCancelled { return }
            webView.loadHTMLString(Self.offlinePage, baseURL: nil)
        }

        private static var offlinePage: String {
            """
            <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
            <style>body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;
            background:#07070a;color:#e8e6e3;font:16px -apple-system,system-ui;text-align:center;padding:0 32px}
            a{margin-top:20px;padding:12px 28px;border-radius:999px;background:#e8e2d0;color:#07070a;text-decoration:none;font-weight:600}
            p{color:#8a8a90;line-height:1.5}</style></head><body>
            <h2>You're offline</h2><p>APEX needs a connection to load your dashboard.</p>
            <a href="\(AppConfig.baseURL.absoluteString)">Try again</a></body></html>
            """
        }
    }
}
