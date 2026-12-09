import SwiftUI
import UserNotifications

struct SettingsView: View {
  @Environment(Wallet.self) private var wallet
  @AppStorage("appearance") private var appearance = "System"
  @AppStorage("localAlerts") private var alerts = false
  @State private var health = "Checking…"
  @State private var alertError: String?
  var body: some View {
    Form {
      Section("Appearance") {
        Picker("Appearance", selection: $appearance) {
          ForEach(["System", "Light", "Dark"], id: \.self) { Text($0).tag($0) }
        }.pickerStyle(.segmented)
      }
      Section {
        Toggle(
          "Report alerts",
          isOn: Binding(
            get: { alerts },
            set: { enabled in
              if enabled { Task { await authorize() } } else { alerts = false }
            }))
        if let alertError { Text(alertError).font(.footnote).foregroundStyle(.secondary) }
      } header: {
        Text("Notifications")
      } footer: {
        Text("Notify when Hoot collects new routine reports on this iPhone.")
      }
      Section("Network") {
        NavigationLink(value: Destination.network) {
          LabeledContent("Cluster", value: wallet.cluster.label)
        }
      }
      Section("Market data") {
        LabeledContent("Hoot backend", value: health)
        Link("CoinGecko", destination: URL(string: "https://www.coingecko.com")!)
        Link("GeckoTerminal", destination: URL(string: "https://www.geckoterminal.com")!)
      }
      Section {
        NavigationLink("Tools", value: Destination.tools)
      } footer: {
        Text("Hoot v1.0")
      }
    }.navigationTitle("Settings").task { await check() }.refreshable { await check() }
  }
  private func authorize() async {
    do {
      alerts = try await UNUserNotificationCenter.current().requestAuthorization(options: [
        .alert, .sound,
      ])
      alertError = alerts ? nil : "Allow notifications in iOS Settings to enable report alerts."
    } catch { alertError = error.localizedDescription }
  }
  private func check() async {
    struct Health: Decodable { let coingecko: String }
    do {
      let value: Health = try await API.request(API.base.appending(path: "health"))
      health = value.coingecko == "keyless" ? "Public data" : "Connected"
    } catch { if !Task.isCancelled { health = "Unavailable" } }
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
        if !status.isEmpty { Text(status).font(.footnote) }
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
