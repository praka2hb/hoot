import SwiftUI
import UserNotifications

struct SettingsView: View {
  @Environment(Wallet.self) private var wallet
  @AppStorage("appearance") private var appearance = "System"
  @AppStorage("localAlerts") private var alerts = false
  @State private var health: String?
  @State private var healthFailed = false
  @State private var alertNote: String?
  @State private var denied = false
  @State private var rpc = UserDefaults.standard.string(forKey: "rpc." + Cluster.mainnet.rawValue) ?? ""
  @State private var rpcNote: String?
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 28) {
        section("Appearance") { themeSwitcher }
        section("Notifications") { alertsCard }
        section("Network") {
          VStack(spacing: 10) {
            NavigationLink(value: Destination.network) {
              row(icon: "server.rack", title: "Cluster", value: wallet.cluster.label)
            }.buttonStyle(PressStyle())
            NavigationLink(value: Destination.tools) {
              row(icon: "signature", title: "Wallet tools", value: nil)
            }.buttonStyle(PressStyle())
          }
        }
        section("Market Data") { marketCard }
        Text("Hoot v1.0").font(.ui(.caption)).foregroundStyle(Theme.muted)
          .frame(maxWidth: .infinity).padding(.top, 4)
      }
      .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 64)
    }
    .scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
    .safeAreaInset(edge: .top, spacing: 0) {
      Heading("Settings", page: true).frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 12).background(Theme.background)
    }
    .screen()
    .toolbar(.hidden, for: .navigationBar)
    .task { await check() }
    .refreshable { await check() }
  }

  private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      Heading(title).padding(.horizontal, 4)
      content()
    }
  }

  /** Segmented theme control: the chosen segment is a solid pill inside a card track. */
  private var themeSwitcher: some View {
    HStack(spacing: 0) {
      ForEach([("Dark", "moon"), ("Light", "sun.max"), ("System", "iphone")], id: \.0) { name, icon in
        let selected = appearance == name
        Button {
          withAnimation(.spring(duration: 0.35, bounce: 0)) { appearance = name }
        } label: {
          HStack(spacing: 8) {
            Image(systemName: icon).font(.system(size: 14, weight: .medium))
            Text(name).font(.ui(size: 14, weight: selected ? .semibold : .medium, relativeTo: .subheadline))
          }
          .foregroundStyle(selected ? Theme.onAccent : Theme.muted)
          .frame(maxWidth: .infinity).padding(.vertical, 12)
          .background { if selected { Capsule().fill(Theme.accent) } }
          .contentShape(Capsule())
        }
        .buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
      }
    }
    .padding(4).card(999)
  }

  private var alertsCard: some View {
    HStack(spacing: 12) {
      iconBubble("bell")
      VStack(alignment: .leading, spacing: 2) {
        Text("Alerts").font(.ui(size: 16, weight: .semibold)).foregroundStyle(Theme.accent)
        Text(alertNote ?? (denied ? "Blocked in iOS Settings" : alerts ? "On for this iPhone" : "Get agent alerts on this iPhone"))
          .font(.ui(.caption)).foregroundStyle(Theme.muted)
      }
      Spacer(minLength: 0)
      Button(denied ? "Open settings" : alerts ? "Send test" : "Turn on") {
        Task { await alertAction() }
      }
      .font(.ui(size: 14, weight: .semibold, relativeTo: .subheadline)).foregroundStyle(Theme.accent)
      .padding(.horizontal, 16).padding(.vertical, 8).background(Theme.fill, in: Capsule())
      .buttonStyle(PressStyle())
    }
    .padding(16).card(28)
    .contextMenu {
      if alerts { Button("Turn off alerts", systemImage: "bell.slash") { alerts = false } }
    }
  }

  private var marketCard: some View {
    let (label, dot): (String, Color) =
      switch health {
      case "keyless": ("Public endpoints · rate limited", .orange)
      case .some: ("Connected", .green)
      case nil: (healthFailed ? "Backend unreachable" : "Checking", Color(white: 0.6))
      }
    return VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 12) {
        Circle().fill(dot).frame(width: 10, height: 10)
        VStack(alignment: .leading, spacing: 2) {
          Text(label).font(.ui(size: 16, weight: .semibold)).foregroundStyle(Theme.accent)
          Text(API.base.host() ?? "").font(.caption.monospaced()).foregroundStyle(Theme.muted).lineLimit(1)
        }
      }
      VStack(alignment: .leading, spacing: 8) {
        Text("Mainnet RPC").font(.ui(size: 14, weight: .medium, relativeTo: .subheadline))
          .foregroundStyle(Theme.accent)
        TextField(Cluster.mainnet.defaultURL, text: $rpc)
          .font(.ui(size: 14, relativeTo: .subheadline)).keyboardType(.URL)
          .textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.done)
          .onSubmit(saveRPC)
          .padding(.horizontal, 16).padding(.vertical, 12)
          .background(Theme.fill, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
          .accessibilityLabel("Mainnet RPC for wallet agents, optional")
        if let rpcNote { Text(rpcNote).font(.ui(.caption)).foregroundStyle(Theme.muted) }
      }
    }
    .padding(16).card(28)
  }

  private func row(icon: String, title: String, value: String?) -> some View {
    HStack(spacing: 12) {
      iconBubble(icon)
      Text(title).font(.ui(size: 16, weight: .semibold)).foregroundStyle(Theme.accent)
      Spacer(minLength: 0)
      if let value { Text(value).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted) }
      Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.muted)
    }.padding(16).card(28)
  }

  private func iconBubble(_ name: String) -> some View {
    Image(systemName: name).font(.system(size: 16)).foregroundStyle(Theme.accent)
      .frame(width: 40, height: 40).background(Theme.fill, in: Circle())
  }

  private func saveRPC() {
    let key = "rpc." + Cluster.mainnet.rawValue
    if rpc.trimmed.isEmpty {
      UserDefaults.standard.removeObject(forKey: key)
      rpcNote = "Using the default RPC."
    } else if let url = URL(string: rpc.trimmed), url.scheme == "https", url.host != nil {
      UserDefaults.standard.set(url.absoluteString, forKey: key)
      rpcNote = "Saved."
    } else {
      rpcNote = "Enter an HTTPS URL."
    }
  }

  private func alertAction() async {
    let center = UNUserNotificationCenter.current()
    if denied {
      if let url = URL(string: UIApplication.openSettingsURLString) { await UIApplication.shared.open(url) }
      return
    }
    if alerts {
      let content = UNMutableNotificationContent()
      content.title = "Hoot"
      content.body = "Alerts are working."
      try? await center.add(
        UNNotificationRequest(
          identifier: UUID().uuidString, content: content,
          trigger: UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)))
      alertNote = "Test sent"
      return
    }
    do {
      alerts = try await center.requestAuthorization(options: [.alert, .sound])
      denied = !alerts
      alertNote = nil
    } catch { alertNote = error.localizedDescription }
  }

  private func check() async {
    struct Health: Decodable { let coingecko: String }
    let settings = await UNUserNotificationCenter.current().notificationSettings()
    denied = settings.authorizationStatus == .denied
    if denied { alerts = false }
    do {
      let value: Health = try await API.request(API.base.appending(path: "health"))
      health = value.coingecko
      healthFailed = false
    } catch { if !Task.isCancelled { healthFailed = true } }
  }
}

struct NetworkView: View {
  @Environment(Wallet.self) private var wallet
  @State private var custom = ""
  @State private var status = ""
  var body: some View {
    Form {
      Section {
        Picker(
          "Cluster", selection: Binding(get: { wallet.cluster }, set: { wallet.switchNetwork($0) })
        ) {
          ForEach(Cluster.allCases, id: \.self) { Text($0.label).tag($0) }
        }
      } footer: {
        Text("Switching networks disconnects the current wallet session.")
      }
      Section(wallet.cluster.label + " RPC") {
        TextField(wallet.cluster.defaultURL, text: $custom).keyboardType(.URL)
          .textInputAutocapitalization(.never).autocorrectionDisabled()
        Button("Save RPC") {
          let key = "rpc." + wallet.cluster.rawValue
          if custom.trimmed.isEmpty {
            UserDefaults.standard.removeObject(forKey: key)
            status = "Default RPC restored."
          } else if let u = URL(string: custom.trimmed), u.host != nil,
            u.scheme == "https"
              || (u.scheme == "http" && ["localhost", "127.0.0.1"].contains(u.host ?? ""))
          {
            UserDefaults.standard.set(u.absoluteString, forKey: key)
            status = "RPC saved."
          } else {
            status = "Enter an HTTPS URL or a localhost address."
          }
        }
        if !status.isEmpty { Text(status).font(.ui(.footnote)) }
      }
    }.navigationTitle("Network").onChange(of: wallet.cluster, initial: true) {
      custom = UserDefaults.standard.string(forKey: "rpc." + wallet.cluster.rawValue) ?? ""
      status = ""
    }
  }
}
struct ToolsView: View {
  var body: some View {
    List {
      NavigationLink(value: Destination.actions) {
        Label("Wallet actions", systemImage: "signature")
      }
    }.navigationTitle("Tools")
  }
}

struct WalletActions: View {
  @Environment(Wallet.self) private var wallet
  @State private var text = "Hello Solana!"
  @State private var working = false
  var body: some View {
    Form {
      if wallet.address == nil { Button("Connect wallet") { Task { await wallet.connect() } } }
      Section("Message") {
        TextField("Message to sign", text: $text, axis: .vertical)
        Button("Sign message") { perform { try await wallet.sign(message: text) } }
          .disabled(wallet.address == nil || text.trimmed.isEmpty || working)
        Button("Sign in with Solana") {
          perform {
            guard let address = wallet.address else { return }
            let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "")
            let challenge =
              "hoot wants you to sign in with your Solana account:\n\(address)\n\nSign in to Hoot on this device.\n\nURI: hoot://wallet\nVersion: 1\nChain ID: \(wallet.cluster.rawValue)\nNonce: \(nonce)\nIssued At: \(ISO8601DateFormatter().string(from: Date()))"
            try await wallet.sign(message: challenge)
          }
        }.disabled(wallet.address == nil || working)
      }
      Section {
        Button("Sign memo transaction") { memo(false) }
        Button("Sign and send memo") { memo(true) }
      } header: {
        Text("Memo transaction")
      } footer: {
        Text("Sending publishes the message on the selected network and uses a transaction fee.")
      }
      .disabled(wallet.address == nil || text.trimmed.isEmpty || text.utf8.count > 500 || working)
      if working { ProgressView() }
    }.navigationTitle("Wallet actions")
  }
  private func memo(_ broadcast: Bool) {
    perform {
      guard let address = wallet.address else { return }
      let network = wallet.cluster
      let tx = try await Ledger.transaction(
        address: address, endpoint: network.endpoint, memo: text)
      guard address == wallet.address, network == wallet.cluster else {
        throw HootError("Wallet changed. Review the request again.")
      }
      try await wallet.sign(transaction: tx, broadcast: broadcast)
    }
  }
  private func perform(_ action: @escaping () async throws -> Void) {
    working = true
    Task {
      defer { working = false }
      do { try await action() } catch { wallet.notice = error.localizedDescription }
    }
  }
}
