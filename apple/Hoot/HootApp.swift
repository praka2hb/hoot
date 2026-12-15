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
  init() { Theme.apply() }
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
  case token(TokenRef)
  case order(AgentAction, String?)
  case orders
}

struct Root: View {
  @Environment(Swarm.self) private var swarm
  @Environment(Wallet.self) private var wallet
  @Environment(\.scenePhase) private var phase
  @AppStorage("notificationBot") private var notificationBot = ""
  @AppStorage("welcomeSeen") private var welcomed = false
  @AppStorage("firstAgentSeen") private var firstAgentSeen = false
  @AppStorage("appearance") private var appearance = "System"
  @State private var selected = 0
  @State private var botsPath: [Destination] = []
  @State private var walletPath: [Destination] = []
  @State private var settingsPath: [Destination] = []
  @State private var routines = RoutineService()
  private var barVisible: Bool { [botsPath, walletPath, settingsPath][selected].isEmpty }
  private var choosingAgent: Bool {
    !firstAgentSeen && selected == 0 && botsPath.isEmpty && swarm.bots.isEmpty && !StarterAgent.all.isEmpty
  }
  private var tabs: some View {
    TabView(selection: $selected) {
      Tab(value: 0) {
        NavigationStack(path: $botsPath) {
          BotsHome().toolbarVisibility(.hidden, for: .tabBar).navigationDestination(for: Destination.self) {
            destination($0, path: $botsPath)
          }
        }
      } label: {
        Label { Text("Agents") } icon: { Image(uiImage: OwlGlyph.tabImage) }
      }
      Tab(value: 1) {
        NavigationStack(path: $walletPath) {
          WalletView().toolbarVisibility(.hidden, for: .tabBar).navigationDestination(for: Destination.self) {
            destination($0, path: $walletPath)
          }
        }
      } label: {
        Label { Text("Wallet") } icon: { Image(systemName: "creditcard") }
      }
      Tab(value: 2) {
        NavigationStack(path: $settingsPath) {
          SettingsView().toolbarVisibility(.hidden, for: .tabBar).navigationDestination(for: Destination.self) {
            destination($0, path: $settingsPath)
          }
        }
      } label: {
        Label { Text("Settings") } icon: { Image(systemName: "circle.grid.2x2") }
      }
    }
    // Icons only, as in the reference; VoiceOver still reads each tab's name.
    .labelStyle(.iconOnly)
  }
  var body: some View {
    Group {
      if welcomed {
        tabs
          // One bar over all three tabs, so its lens travels between them. It shows on each tab's
          // first screen only; a chat or any screen opened from one goes without it.
          .safeAreaBar(edge: .bottom, spacing: 0) {
            if barVisible { HootTabBar(selected: $selected).transition(.move(edge: .bottom).combined(with: .opacity)) }
          }
          .animation(.snappy(duration: 0.25), value: barVisible)
          .accessibilityHidden(choosingAgent)
          .allowsHitTesting(!choosingAgent)
          .overlay {
            if choosingAgent {
              FirstAgent {
                firstAgentSeen = true
              } start: { design in
                guard choosingAgent else { return }
                let bot = Bot(design: design)
                swarm.bots.append(bot)
                firstAgentSeen = true
                botsPath = [.chat(bot.id)]
              } custom: {
                firstAgentSeen = true
                botsPath = [.create(nil)]
              }
            }
          }
      } else {
        Welcome { welcomed = true }
      }
    }
    .tint(Theme.accent)
    .font(.ui(.body))
    .preferredColorScheme(appearance == "Dark" ? .dark : appearance == "Light" ? .light : nil)
    .environment(routines)
    .onChange(of: swarm.bots.isEmpty, initial: true) {
      if !swarm.bots.isEmpty { firstAgentSeen = true }
    }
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
      case .chat(let id): BotChat(id: id) { path.wrappedValue.append($0) }
      case .profile(let id): BotProfile(id: id) { path.wrappedValue = [] }
      case .activity: ActivityView()
      case .shared(let code): SharedBotView(code: code) { id in path.wrappedValue = [.chat(id)] }
      case .walletActivity: WalletHistory()
      case .network: NetworkView()
      case .tools: ToolsView()
      case .actions: WalletActions()
      case .transaction(let action): TransactionReview(action: action)
      case .token(let ref):
        TokenView(
          ref: ref,
          alert: ref.botID.map { botID in
            { text in
              swarm.drafts[botID] = text
              if let index = path.wrappedValue.lastIndex(of: .chat(botID)) {
                path.wrappedValue = Array(path.wrappedValue.prefix(index + 1))
              } else {
                path.wrappedValue.append(.chat(botID))
              }
            }
          })
      case .order(let order, let botID):
        OrderReview(order: order, botID: botID) {
          path.wrappedValue = path.wrappedValue.dropLast() + [.orders]
        }
      case .orders: OrdersView()
      }
    }.toolbarVisibility(.hidden, for: .tabBar).screen()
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
              "Give your agents a job. They scout new pools, flag token risks, and follow wallets."
            )
            .font(.ui(.title3)).foregroundStyle(.secondary).padding(.top, 12)
            Button {
              Task { await wallet.connect() }
            } label: {
              Label("Connect wallet", systemImage: "wallet.bifold.fill").fontWeight(.semibold)
                .frame(maxWidth: .infinity).padding(.vertical, 9)
            }.buttonStyle(.glassProminent).tint(scheme == .dark ? .white : .black)
              .foregroundStyle(scheme == .dark ? .black : .white).padding(.top, 32)
            Button("Look around first", action: explore).font(.ui(.subheadline).weight(.semibold))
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

/**
 Hoot's bottom bar, laid out like ChatGPT's: a full-width row of icons with no capsule behind it. It
 is attached with `safeAreaBar`, so iOS draws its own scroll-edge blur under it as content scrolls
 past. The control is the system segmented control, so the selection pill and the Liquid Glass lens
 you drag between tabs are iOS's own.
 */
struct HootTabBar: View {
  @Binding var selected: Int
  var body: some View {
    SegmentedTabs(selected: $selected)
      // Each tab is a third of the width, so this sets the pill: about 78 x 44 points.
      .frame(width: 234, height: 44)
      .frame(maxWidth: .infinity)
      .padding(.top, 6)
      // Sits low, in the home-indicator area, as ChatGPT's does.
      .padding(.bottom, -10)
  }
}

/**
 The system segmented control with its grey track hidden. The track is drawn by plain image views
 directly inside the control; the selection pill and its Liquid Glass lens live elsewhere and are
 left alone, so pressing and dragging behave exactly as in any iOS 26 segmented control.
 */
final class TracklessSegmentedControl: UISegmentedControl {
  override func layoutSubviews() {
    super.layoutSubviews()
    for view in subviews where view is UIImageView { view.isHidden = true }
  }
}

/** A UISegmentedControl of icons whose track is hidden, leaving only the system's selection pill. */
struct SegmentedTabs: UIViewRepresentable {
  @Binding var selected: Int

  func makeUIView(context: Context) -> TracklessSegmentedControl {
    let symbol = UIImage.SymbolConfiguration(pointSize: 19, weight: .regular)
    let images: [(String, UIImage)] = [
      ("Agents", OwlGlyph.tabImage),
      ("Wallet", UIImage(systemName: "creditcard", withConfiguration: symbol)!),
      ("Settings", UIImage(systemName: "circle.grid.2x2", withConfiguration: symbol)!),
    ]
    let control = TracklessSegmentedControl(items: images.map(\.1))
    for (index, item) in images.enumerated() { item.1.accessibilityLabel = item.0; control.setImage(item.1, forSegmentAt: index) }
    control.selectedSegmentIndex = selected
    control.addTarget(context.coordinator, action: #selector(Coordinator.changed(_:)), for: .valueChanged)
    // A soft grey pill, as in ChatGPT, instead of the white one meant for a grey track.
    control.selectedSegmentTintColor = UIColor.label.withAlphaComponent(0.08)
    control.setTitleTextAttributes([.foregroundColor: UIColor.secondaryLabel], for: .normal)
    control.setTitleTextAttributes([.foregroundColor: UIColor.label], for: .selected)
    // Take the bar's height rather than the control's default 32 points.
    control.setContentHuggingPriority(.defaultLow, for: .vertical)
    control.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
    return control
  }

  func updateUIView(_ control: TracklessSegmentedControl, context: Context) {
    context.coordinator.parent = self
    if control.selectedSegmentIndex != selected { control.selectedSegmentIndex = selected }
  }

  func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

  final class Coordinator: NSObject {
    var parent: SegmentedTabs
    init(parent: SegmentedTabs) { self.parent = parent }
    @objc func changed(_ control: UISegmentedControl) { parent.selected = control.selectedSegmentIndex }
  }
}

/** The agents icon: a minimal owl head, outlined, or solid with cut-out eyes when its tab is open. */
struct OwlGlyph: View {
  var filled = false

  /** The owl as a template image, so the system tab bar can tint it like any symbol. */
  @MainActor static let tabImage = render(filled: false)
  @MainActor private static func render(filled: Bool) -> UIImage {
    let renderer = ImageRenderer(content: OwlGlyph(filled: filled).frame(width: 24, height: 24).foregroundStyle(.black))
    renderer.scale = 3
    return (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysTemplate)
  }
  var body: some View {
    Canvas { context, size in
      let s = min(size.width, size.height) / 24
      var head = Path()
      head.move(to: CGPoint(x: 4 * s, y: 2.5 * s))
      head.addLine(to: CGPoint(x: 8.5 * s, y: 6.5 * s))
      head.addQuadCurve(to: CGPoint(x: 15.5 * s, y: 6.5 * s), control: CGPoint(x: 12 * s, y: 5.4 * s))
      head.addLine(to: CGPoint(x: 20 * s, y: 2.5 * s))
      head.addCurve(
        to: CGPoint(x: 12 * s, y: 21.5 * s), control1: CGPoint(x: 21.8 * s, y: 9 * s),
        control2: CGPoint(x: 20.5 * s, y: 20 * s))
      head.addCurve(
        to: CGPoint(x: 4 * s, y: 2.5 * s), control1: CGPoint(x: 3.5 * s, y: 20 * s),
        control2: CGPoint(x: 2.2 * s, y: 9 * s))
      head.closeSubpath()
      let eyes = [CGPoint(x: 8.8 * s, y: 12.6 * s), CGPoint(x: 15.2 * s, y: 12.6 * s)].map {
        Path(ellipseIn: CGRect(x: $0.x - 2.3 * s, y: $0.y - 2.3 * s, width: 4.6 * s, height: 4.6 * s))
      }
      if filled {
        context.fill(head, with: .foreground)
        context.blendMode = .destinationOut
        for eye in eyes { context.fill(eye, with: .color(.black)) }
      } else {
        context.stroke(head, with: .foreground, style: StrokeStyle(lineWidth: 1.7 * s, lineJoin: .round))
        for eye in eyes { context.fill(eye, with: .foreground) }
      }
    }
  }
}
