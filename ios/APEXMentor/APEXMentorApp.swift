import SwiftUI
import UIKit

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // iOS only delivers VoIP pushes (scheduled mentor calls) to an app
        // that registers at every launch, including background launches.
        CallCenter.shared.registerForVoIP()
        return true
    }
}

@main
struct APEXMentorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            RootView(call: CallCenter.shared)
        }
    }
}

struct RootView: View {
    @Bindable var call: CallCenter

    var body: some View {
        WebShell()
            .ignoresSafeArea()
            .background(Color(apexBackground).ignoresSafeArea())
            .fullScreenCover(isPresented: $call.showCallUI) {
                CallView(call: call)
            }
            // apexmentor://call, apexmentor://spanish (Shortcuts, widgets, links)
            .onOpenURL { url in
                switch url.host {
                case "call": call.startOutgoing(sparring: false)
                case "spanish": call.startOutgoing(sparring: true)
                #if DEBUG
                case "test-incoming": call.simulateIncoming()
                #endif
                default: break
                }
            }
            .preferredColorScheme(.dark)
            #if DEBUG
            // Simulator testing: launch with `-apexTest call|spanish|incoming`.
            .task {
                switch UserDefaults.standard.string(forKey: "apexTest") {
                case "call": call.startOutgoing(sparring: false)
                case "spanish": call.startOutgoing(sparring: true)
                case "incoming": call.simulateIncoming()
                default: break
                }
            }
            #endif
    }
}
