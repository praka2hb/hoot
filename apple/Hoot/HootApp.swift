import SwiftUI
import UserNotifications

final class NotificationDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate
{
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = self
    return true
  }
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions {
    [.banner, .list, .sound]
  }
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
  ) async {
    if let id = response.notification.request.content.userInfo["botID"] as? String {
      await MainActor.run { UserDefaults.standard.set(id, forKey: "notificationBot") }
    }
  }
}

@main
struct HootApp: App {
  @UIApplicationDelegateAdaptor(NotificationDelegate.self) private var delegate
  @State private var swarm = Swarm()
  @State private var wallet = Wallet()
  var body: some Scene {
    WindowGroup { Root().environment(swarm).environment(wallet) }
  }
}

enum Destination: Hashable {
  case create(String?)
  case chat(String)
  case profile(String)
  case activity
  case shared(String)
  case walletActivity, tools, actions, network
  case transaction(AgentAction)
}

struct Root: View {
  @Environment(Swarm.self) private var swarm
  @Environment(Wallet.self) private var wallet
  @Environment(\.scenePhase) private var phase
  @AppStorage("notificationBot") private var notificationBot = ""
  @AppStorage("welcomeSeen") private var welcomed = false
  @AppStorage("appearance") private var appearance = "System"
  @State private var selected = 0
  @State private var botsPath: [Destination] = []
  @State private var walletPath: [Destination] = []
  @State private var settingsPath: [Destination] = []
  @State private var routines = RoutineService()
  var body: some View {
    Group {
      if welcomed {
        TabView(selection: $selected) {
          Tab("Bots", systemImage: "house", value: 0) {
            NavigationStack(path: $botsPath) {
              BotsHome().navigationDestination(for: Destination.self) {
                destination($0, path: $botsPath)
              }
            }
          }
          Tab("Wallet", systemImage: "wallet.bifold", value: 1) {
            NavigationStack(path: $walletPath) {
              WalletView().navigationDestination(for: Destination.self) {
                destination($0, path: $walletPath)
              }
            }
          }
          Tab("Settings", systemImage: "square.grid.2x2", value: 2) {
            NavigationStack(path: $settingsPath) {
              SettingsView().navigationDestination(for: Destination.self) {
                destination($0, path: $settingsPath)
              }
            }
          }
        }
      } else {
        Welcome { welcomed = true }
      }
    }
    .tint(.primary)
    .preferredColorScheme(appearance == "Dark" ? .dark : appearance == "Light" ? .light : nil)
    .environment(routines)
    .alert(
      "Wallet",
      isPresented: Binding(get: { wallet.notice != nil }, set: { if !$0 { wallet.notice = nil } })
    ) {
      Button("OK") { wallet.notice = nil }
    } message: {
      Text(wallet.notice ?? "")
    }
    .onChange(of: wallet.address) { _, address in if address != nil { welcomed = true } }
    .onChange(of: notificationBot, initial: true) {
      guard !notificationBot.isEmpty else { return }
      if swarm.bots.contains(where: { $0.id == notificationBot }) {
        welcomed = true
        selected = 0
        botsPath = [.chat(notificationBot)]
      }
      notificationBot = ""
    }
    .onOpenURL { url in
      guard url.scheme == "hoot" else { return }
      if url.host == "wallet" { Task { await wallet.callback(url) } }
      if url.host == "import", let code = API.shareCode(url.absoluteString) {
        welcomed = true
        selected = 0
        botsPath = [.shared(code)]
      }
    }
    .task(id: routines.fingerprint(swarm, wallet)) {
      do { try await Task.sleep(for: .milliseconds(350)) } catch { return }
      await routines.sync(swarm, wallet)
    }
    .task(id: phase) {
      guard phase == .active else { return }
      while !Task.isCancelled {
        await routines.pull(swarm)
        await routines.sync(swarm, wallet)
        do { try await Task.sleep(for: .seconds(60)) } catch { return }
      }
    }
  }
  @ViewBuilder func destination(_ dest: Destination, path: Binding<[Destination]>) -> some View {
    Group {
      switch dest {
      case .create(let kind):
        CreateBot(job: Job.all.first { $0.id == kind }) { id in
          path.wrappedValue = [.chat(id)]
        }
      case .chat(let id): BotChat(id: id)
      case .profile(let id): BotProfile(id: id) { path.wrappedValue = [] }
      case .activity: ActivityView()
      case .shared(let code): SharedBotView(code: code) { id in path.wrappedValue = [.chat(id)] }
      case .walletActivity: WalletHistory()
      case .network: NetworkView()
      case .tools: ToolsView()
      case .actions: WalletActions()
      case .transaction(let action): TransactionReview(action: action)
      }
    }.toolbarVisibility(.hidden, for: .tabBar)
  }
}

struct Welcome: View {
  @Environment(Wallet.self) private var wallet
  @Environment(\.accessibilityReduceMotion) private var reduced
  @Environment(\.colorScheme) private var scheme
  @ScaledMetric(relativeTo: .largeTitle) private var heading: CGFloat = 64
  @State private var revealed = false
  @State private var eyesOpen = false
  @State private var glancing = false
  let explore: () -> Void
  var body: some View {
    GeometryReader { geo in
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          ZStack {
            Ellipse().fill(
              RadialGradient(
                colors: [.gray.opacity(0.23), .clear], center: .center, startRadius: 0,
                endRadius: 150)
            )
            .frame(height: 100).offset(y: 105)
            GeometryReader { frame in
              let side = frame.size.width
              ZStack {
                Image("OwlBody").resizable().scaledToFit().opacity(revealed || reduced ? 1 : 0)
                ForEach([false, true], id: \.self) { right in
                  Capsule().fill(revealed || reduced ? Color(white: 0.06) : .white)
                    .frame(
                      width: side * (right ? 10 : 8.8) / 128,
                      height: side * (right ? 21.2 : 18.2) / 128
                    )
                    .scaleEffect(x: 1, y: eyesOpen || reduced ? 1 : 0.09)
                    .position(
                      x: side * ((right ? 86.4 : 42.9) + (glancing ? 2.5 : 0)) / 128,
                      y: side * (right ? 57.3 : 55.3) / 128)
                }
              }
            }.aspectRatio(1, contentMode: .fit)
              .frame(maxWidth: min(geo.size.width * 0.66, 270))
              .rotationEffect(.degrees(revealed || reduced ? 0 : -6))
              .scaleEffect(revealed || reduced ? 1 : 1.55)
              .accessibilityLabel("Hoot owl")
          }
          .frame(maxWidth: .infinity).frame(minHeight: max(220, geo.size.height * 0.47))
          Spacer(minLength: 12)
          VStack(alignment: .leading, spacing: 0) {
            Text("Eyes on\nSolana.").font(
              .system(size: min(heading, 86), weight: .heavy, design: .rounded)
            )
            .tracking(-3).lineSpacing(-8).accessibilityAddTraits(.isHeader)
            Text(
              "Give your bots a job. They scout new pools, flag token risks, and follow wallets."
            )
            .font(.title3).foregroundStyle(.secondary).padding(.top, 12)
            Button {
              Task { await wallet.connect() }
            } label: {
              Label("Connect wallet", systemImage: "wallet.bifold.fill").fontWeight(.semibold)
                .frame(maxWidth: .infinity).padding(.vertical, 9)
            }.buttonStyle(.glassProminent).tint(scheme == .dark ? .white : .black)
              .foregroundStyle(scheme == .dark ? .black : .white).padding(.top, 32)
            Button("Look around first", action: explore).font(.subheadline.weight(.semibold))
              .frame(maxWidth: .infinity, minHeight: 50)
          }.opacity(revealed || reduced ? 1 : 0)
            .allowsHitTesting(revealed || reduced).accessibilityHidden(!revealed && !reduced)
        }.frame(maxWidth: 490).padding(.horizontal, 24).frame(
          maxWidth: .infinity, minHeight: geo.size.height)
      }
    }
    .background(
      (!revealed && !reduced
        ? Color(white: 0.04)
        : scheme == .dark ? Color(white: 0.06) : Color(red: 0.966, green: 0.966, blue: 0.95))
        .ignoresSafeArea()
    )
    .overlay(alignment: .topTrailing) {
      if !revealed && !reduced { Button("Skip") { finishOpening() }.buttonStyle(.glass).padding() }
    }
    .task {
      if reduced {
        finishOpening()
        return
      }
      do {
        try await Task.sleep(for: .milliseconds(180))
        withAnimation(.easeOut(duration: 0.22)) { eyesOpen = true }
        try await Task.sleep(for: .milliseconds(260))
        withAnimation(.easeInOut(duration: 0.18)) { glancing = true }
        try await Task.sleep(for: .milliseconds(340))
        finishOpening()
      } catch { return }
    }
  }
  private func finishOpening() {
    withAnimation(reduced ? nil : .easeInOut(duration: 0.55)) {
      revealed = true
      eyesOpen = true
      glancing = false
    }
  }
}
