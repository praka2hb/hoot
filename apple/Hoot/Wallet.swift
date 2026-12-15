import SwiftUI

enum Ledger {
  static let sol = "So11111111111111111111111111111111111111112"
  struct Value<T: Decodable>: Decodable { var value: T }
  struct Signature: Decodable, Identifiable {
    var signature: String
    var blockTime: Double?
    var confirmationStatus: String?
    var failed: Bool
    var id: String { signature }
    enum CodingKeys: String, CodingKey { case signature, blockTime, confirmationStatus, err }
    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      signature = try c.decode(String.self, forKey: .signature)
      blockTime = try c.decodeIfPresent(Double.self, forKey: .blockTime)
      confirmationStatus = try c.decodeIfPresent(String.self, forKey: .confirmationStatus)
      failed = try !c.decodeNil(forKey: .err)
    }
  }
  static func balance(_ address: String, _ url: URL) async throws -> Double {
    let reply: Value<UInt64> = try await API.rpc(
      url, "getBalance", [address, ["commitment": "confirmed"]])
    return Double(reply.value) / 1e9
  }
  struct TokenAccount: Decodable {
    struct Body: Decodable {
      struct ParsedData: Decodable {
        struct Parsed: Decodable {
          struct Info: Decodable {
            struct Tokens: Decodable {
              let amount: String
              let uiAmountString: String
            }
            let mint: String
            let tokenAmount: Tokens
          }
          let info: Info
        }
        let parsed: Parsed
      }
      let data: ParsedData
    }
    let account: Body
  }
  static func worth(_ address: String, endpoint: URL) async throws -> Double {
    struct Prices: Decodable {
      struct Payload: Decodable {
        struct Attributes: Decodable { let token_prices: [String: String?] }
        let attributes: Attributes
      }
      let data: Payload
    }
    struct Health: Decodable {
      let coingecko: String
      let rpc: String
    }
    let health: Health? = try? await API.request(API.base.appending(path: "health"))
    let rpc =
      endpoint.absoluteString == Cluster.mainnet.defaultURL && health?.rpc == "proxied"
      ? API.base.appending(path: "rpc") : endpoint
    let priceURL =
      health?.coingecko == "pro" || health?.coingecko == "demo"
      ? API.base.appending(path: "cg/onchain")
      : URL(string: "https://api.geckoterminal.com/api/v2")!
    var holdings = [sol: try await balance(address, rpc)]
    for program in [
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    ] {
      let accounts: Value<[TokenAccount]> = try await API.rpc(
        rpc, "getTokenAccountsByOwner",
        [address, ["programId": program], ["encoding": "jsonParsed"]])
      for item in accounts.value {
        let info = item.account.data.parsed.info
        if let amount = Double(info.tokenAmount.uiAmountString), amount > 0 {
          holdings[info.mint, default: 0] += amount
        }
      }
    }
    let mints = [sol] + holdings.keys.filter { $0 != sol }.sorted().prefix(59)
    var total = 0.0
    for i in stride(from: 0, to: mints.count, by: 30) {
      let chunk = mints[i..<min(i + 30, mints.count)].joined(separator: ",")
      let prices: Prices = try await API.request(
        priceURL.appending(path: "simple/networks/solana/token_price/" + chunk))
      for (mint, price) in prices.data.attributes.token_prices {
        if let price, let usd = Double(price) { total += usd * (holdings[mint] ?? 0) }
      }
    }
    return total
  }
  static func history(_ address: String, _ url: URL) async throws -> [Signature] {
    try await API.rpc(
      url, "getSignaturesForAddress", [address, ["limit": 25, "commitment": "confirmed"]])
  }
  static func compact(_ n: Int) -> [UInt8] {
    var count = n
    var bytes = [UInt8]()
    repeat {
      let byte = UInt8(count & 127)
      count >>= 7
      bytes.append(count == 0 ? byte : byte | 128)
    } while count > 0
    return bytes
  }
  static func transaction(
    address: String, endpoint: URL, memo: String? = nil, recipient: String? = nil,
    lamports: UInt64 = 0
  ) async throws -> [UInt8] {
    struct Block: Decodable { let blockhash: String }
    let block: Value<Block> = try await API.rpc(
      endpoint, "getLatestBlockhash", [["commitment": "confirmed"]])
    guard let signer = Base58.decode(address), signer.count == 32,
      let hash = Base58.decode(block.value.blockhash), hash.count == 32
    else { throw HootError("Invalid account or blockhash.") }
    var keys = signer
    let ix: [UInt8]
    let count: UInt8
    if let memo {
      let bytes = Array(memo.utf8)
      guard !bytes.isEmpty, bytes.count <= 500 else {
        throw HootError("Use a memo of 1–500 bytes.")
      }
      keys += Base58.decode("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr")!
      count = 2
      ix = [1, 1, 0] + compact(bytes.count) + bytes
    } else {
      guard let recipient, recipient != address, Base58.address(recipient),
        let to = Base58.decode(recipient), lamports > 0
      else { throw HootError("Check the recipient and amount.") }
      keys += to + Array(repeating: 0, count: 32)
      count = 3
      let amount = withUnsafeBytes(of: lamports.littleEndian) { Array($0) }
      ix = [2, 2, 0, 1, 12, 2, 0, 0, 0] + amount
    }
    let header: [UInt8] = [1, 0, 1, count]
    let message = header + keys + hash + [1] + ix
    return [1] + Array(repeating: UInt8(0), count: 64) + message
  }
  static func units(_ input: String, decimals: Int) -> UInt64? {
    guard (0...19).contains(decimals) else { return nil }
    let input = input.trimmed.replacingOccurrences(of: ",", with: ".")
    let parts = input.split(separator: ".", omittingEmptySubsequences: false)
    guard !input.isEmpty, parts.count <= 2,
      parts.allSatisfy({ $0.utf8.allSatisfy { (48...57).contains($0) } })
    else { return nil }
    let fraction = parts.count == 2 ? String(parts[1]) : ""
    guard fraction.count <= decimals else { return nil }
    let digits =
      String(parts[0]) + fraction + String(repeating: "0", count: decimals - fraction.count)
    guard let amount = UInt64(digits), amount > 0 else { return nil }
    return amount
  }
  static func formatted(_ units: String, decimals: Int) -> String {
    guard let n = Decimal(string: units), (0...255).contains(decimals) else { return "—" }
    return (n / pow(Decimal(10), decimals)).formatted()
  }
}

struct WalletView: View {
  @Environment(Wallet.self) private var wallet
  @State private var balance: Double?
  @State private var recent: [Ledger.Signature] = []
  @State private var error: String?
  @State private var loading = false
  @State private var disconnecting = false
  var body: some View {
    Group {
      if let address = wallet.address {
        ScrollView {
          VStack(alignment: .leading, spacing: 24) {
            hero(address)
            HStack(spacing: 32) {
              action(loading ? "arrow.triangle.2.circlepath" : "arrow.clockwise", "Refresh") {
                Task { await load(address) }
              }
              NavigationLink(value: Destination.walletActivity) { actionLabel("clock", "Activity") }
                .buttonStyle(PressStyle())
              action("power", "Disconnect") { disconnecting = true }
            }.frame(maxWidth: .infinity)
            if !recent.isEmpty {
              VStack(alignment: .leading, spacing: 12) {
                Heading("Recent").padding(.horizontal, 4)
                VStack(spacing: 0) {
                  ForEach(recent.prefix(5)) { row in TransactionRow(row: row, cluster: wallet.cluster) }
                }.padding(.horizontal, 8).padding(.vertical, 6).card(30)
              }
            }
          }
          .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 64)
        }
        .scrollIndicators(.hidden)
        .refreshable { await load(address) }
        .task(id: address + wallet.cluster.endpoint.absoluteString) { await load(address) }
      } else {
        VStack(spacing: 28) {
          LiveOwl(avatar: Avatar(color: "#8B5CF6", shape: "diamond"), size: 132, float: true)
          Heading("Connect Your Wallet").multilineTextAlignment(.center)
          Button("Connect Wallet") { Task { await wallet.connect() } }
            .buttonStyle(PrimaryButton(compact: true))
        }
        .padding(.horizontal, 32).padding(.bottom, 112)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .safeAreaInset(edge: .top, spacing: 0) {
      HStack {
        Heading("Wallet", page: true)
        Spacer()
        Menu {
          Picker("Cluster", selection: Binding(get: { wallet.cluster }, set: { wallet.switchNetwork($0) })) {
            ForEach(Cluster.allCases, id: \.self) { Text($0.label).tag($0) }
          }
          NavigationLink("RPC settings", value: Destination.network)
        } label: {
          HStack(spacing: 6) {
            Text(wallet.cluster.label).font(.ui(size: 15, weight: .medium, relativeTo: .subheadline))
            Image(systemName: "chevron.down").font(.system(size: 11, weight: .semibold))
          }
          .foregroundStyle(Theme.accent)
          .frame(minWidth: 128).padding(.horizontal, 16).padding(.vertical, 10).card(999)
        }
      }
      .padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 12).background(Theme.background)
    }
    .screen()
    .toolbar(.hidden, for: .navigationBar)
    .alert("Disconnect wallet?", isPresented: $disconnecting) {
      Button("Disconnect", role: .destructive) { wallet.disconnect() }
      Button("Cancel", role: .cancel) {}
    }
  }

  private func hero(_ address: String) -> some View {
    VStack(spacing: 16) {
      LiveOwl(avatar: Avatar(color: "#8B5CF6", shape: "diamond"), size: 76, float: true)
      VStack(spacing: 8) {
        Text("Phantom wallet").font(.ui(size: 16, weight: .semibold)).foregroundStyle(Theme.accent)
        ShareLink(item: address) {
          HStack(spacing: 6) {
            Text(address.shortened).font(.caption.monospaced())
            Image(systemName: "square.and.arrow.up").font(.system(size: 11))
          }
          .foregroundStyle(Theme.muted).padding(.horizontal, 12).padding(.vertical, 6)
          .background(Theme.fill, in: Capsule())
        }.accessibilityHint("Shares the address")
      }
      VStack(spacing: 2) {
        HStack(alignment: .lastTextBaseline, spacing: 8) {
          Text(balance.map { $0.formatted(.number.precision(.fractionLength(0...4))) } ?? (error == nil ? "···" : "—"))
            .font(.ui(size: 44, weight: .bold, relativeTo: .largeTitle)).tracking(-0.6).monospacedDigit()
            .foregroundStyle(Theme.accent).lineLimit(1).minimumScaleFactor(0.5)
          Text("SOL").font(.ui(size: 18, weight: .semibold, relativeTo: .title3)).foregroundStyle(Theme.muted)
        }
        if let error {
          Text(balance == nil ? error : "Last known value · refresh failed")
            .font(.ui(.caption)).foregroundStyle(balance == nil ? Theme.danger : Theme.muted)
            .multilineTextAlignment(.center)
        }
      }
    }
    .frame(maxWidth: .infinity).padding(.horizontal, 24).padding(.vertical, 28).card(32)
  }

  private func action(_ icon: String, _ label: String, perform: @escaping () -> Void) -> some View {
    Button(action: perform) { actionLabel(icon, label) }.buttonStyle(PressStyle())
  }

  private func actionLabel(_ icon: String, _ label: String) -> some View {
    VStack(spacing: 8) {
      Image(systemName: icon).font(.system(size: 19)).foregroundStyle(Theme.accent)
        .frame(width: 56, height: 56).card(28)
      Text(label).font(.ui(size: 12, weight: .medium, relativeTo: .caption)).foregroundStyle(Theme.muted)
    }.accessibilityElement(children: .combine).accessibilityLabel(label)
  }

  private func load(_ address: String) async {
    let url = wallet.cluster.endpoint
    loading = true
    defer { loading = false }
    do {
      let value = try await Ledger.balance(address, url)
      guard !Task.isCancelled, wallet.address == address, url == wallet.cluster.endpoint else {
        return
      }
      balance = value
      error = nil
      recent = try await Ledger.history(address, url)
    } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
  }
}

/** A transaction in the wallet's recent list: status badge, signature and age; opens the explorer. */
struct TransactionRow: View {
  let row: Ledger.Signature
  let cluster: Cluster
  var body: some View {
    let url =
      cluster == .localnet
      ? nil
      : URL(string: "https://explorer.solana.com/tx/" + row.signature + "?cluster=" + cluster.rawValue)
    Button {
      if let url { UIApplication.shared.open(url) }
    } label: {
      HStack(spacing: 12) {
        Image(systemName: row.failed ? "xmark" : "checkmark").font(.system(size: 15, weight: .semibold))
          .foregroundStyle(row.failed ? Color(red: 0.86, green: 0.15, blue: 0.15) : Color(red: 0.09, green: 0.64, blue: 0.29))
          .frame(width: 40, height: 40)
          .background((row.failed ? Color.red : Color.green).opacity(0.15), in: Circle())
        VStack(alignment: .leading, spacing: 2) {
          Text(row.signature.shortened).font(.subheadline.monospaced().weight(.semibold))
            .foregroundStyle(Theme.accent)
          Group {
            if let time = row.blockTime {
              Text(Date(timeIntervalSince1970: time), style: .relative) + Text(" ago")
            } else {
              Text("Time unavailable")
            }
          }.font(.ui(.caption)).foregroundStyle(Theme.muted)
        }
        Spacer(minLength: 0)
        if url != nil {
          Image(systemName: "arrow.up.right.square").font(.system(size: 15)).foregroundStyle(Theme.muted)
        }
      }
      .padding(.horizontal, 8).padding(.vertical, 12).contentShape(Rectangle())
    }
    .buttonStyle(PressStyle()).disabled(url == nil)
    .accessibilityHint(url == nil ? "" : "Opens this transaction in the explorer")
  }
}

struct SignatureRow: View {
  let row: Ledger.Signature
  let cluster: Cluster
  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      Text(row.signature.shortened).font(.body.monospaced()).textSelection(.enabled)
      HStack {
        Text(row.failed ? "Failed" : (row.confirmationStatus ?? "Submitted").capitalized)
        if let t = row.blockTime { Text(Date(timeIntervalSince1970: t), style: .relative) }
      }.font(.ui(.caption)).foregroundStyle(.secondary)
      if cluster != .localnet,
        let url = URL(
          string: "https://explorer.solana.com/tx/" + row.signature + "?cluster=" + cluster.rawValue
        )
      {
        Link("View transaction", destination: url).font(.ui(.caption))
      }
    }
  }
}
struct WalletHistory: View {
  @Environment(Wallet.self) private var wallet
  @State private var rows: [Ledger.Signature] = []
  @State private var error: String?
  @State private var loading = true
  var body: some View {
    List { ForEach(rows) { SignatureRow(row: $0, cluster: wallet.cluster) } }
      .overlay {
        if loading {
          ProgressView()
        } else if rows.isEmpty {
          ContentUnavailableView(error ?? "No transactions yet", systemImage: "clock")
        }
      }.navigationTitle("Wallet activity").task { await load() }.refreshable { await load() }
  }
  private func load() async {
    defer { loading = false }
    guard let address = wallet.address else { return }
    do {
      rows = try await Ledger.history(address, wallet.cluster.endpoint)
      error = nil
    } catch { self.error = error.localizedDescription }
  }
}

/** Jupiter swaps go through the Hoot backend, which holds the API key; an older backend without the route falls back. */
enum SwapRoute {
  static let fallback = URL(string: "https://lite-api.jup.ag/swap/v1")!
  static func fetch(_ path: String, query: [URLQueryItem] = [], body: Any? = nil) async throws -> Data {
    func attempt(_ base: URL) async throws -> (Data, Int) {
      var url = URLComponents(url: base.appending(path: path), resolvingAgainstBaseURL: false)!
      if !query.isEmpty { url.queryItems = query }
      var req = URLRequest(url: url.url!, timeoutInterval: 30)
      req.setValue("application/json", forHTTPHeaderField: "Accept")
      if let body {
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
      }
      let (data, response) = try await URLSession.shared.data(for: req)
      return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }
    var (data, status) = try await attempt(API.base.appending(path: "jup/swap/v1"))
    if status == 404 || status == 501 { (data, status) = try await attempt(fallback) }
    guard status == 200 else {
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      throw HootError((json?["error"] as? String) ?? "Jupiter could not quote this swap. Try another amount.")
    }
    return data
  }
}

struct SwapQuote: Decodable {
  var inputMint: String
  var outputMint: String
  var inAmount: String
  var outAmount: String
  var otherAmountThreshold: String
  var priceImpactPct: String
  struct Hop: Decodable {
    struct Info: Decodable { var label: String? }
    var swapInfo: Info
  }
  var routePlan: [Hop]
}

struct TransactionReview: View {
  @Environment(Wallet.self) private var wallet
  let action: AgentAction
  @State private var amount: String
  @State private var pct: Int
  @State private var slippage = 50
  @State private var scale = 0
  @State private var holding: UInt64?
  @State private var quote: SwapQuote?
  @State private var rawQuote: Data?
  @State private var error: String?
  @State private var preparing = false
  @State private var confirm = false
  init(action: AgentAction) {
    self.action = action
    _amount = State(
      initialValue: action.amountSol.map { NSDecimalNumber(value: $0).stringValue } ?? "")
    _pct = State(initialValue: min(100, max(1, action.sellPct ?? 25)))
  }
  private var swap: Bool { action.type == "swap" }
  private var sell: Bool { swap && action.side == "sell" }
  private var symbol: String { action.symbol ?? "token" }
  private var units: UInt64? {
    if sell, let holding {
      return (holding / 100) * UInt64(pct) + (holding % 100) * UInt64(pct) / 100
    }
    return Ledger.units(amount, decimals: 9)
  }
  private var key: String {
    [amount, String(pct), String(slippage), wallet.address ?? "", wallet.cluster.rawValue].joined(
      separator: "/")
  }
  var body: some View {
    Form {
      Section(swap ? "Token" : "Recipient") {
        if swap { Text(symbol).font(.ui(.headline)) }
        Text((swap ? action.mint : action.to) ?? "Missing address").font(.footnote.monospaced())
          .textSelection(.enabled)
      }
      Section(sell ? "How much to sell" : "You pay (SOL)") {
        if sell {
          Picker("Share of holding", selection: $pct) {
            ForEach(Array(Set([25, 50, 75, 100, pct])).sorted(), id: \.self) {
              Text("\($0)%").tag($0)
            }
          }.pickerStyle(.segmented)
          if let holding {
            LabeledContent(
              "Holding", value: Ledger.formatted(String(holding), decimals: scale) + " " + symbol)
          }
        } else {
          TextField("0.0", text: $amount).keyboardType(.decimalPad)
          HStack {
            ForEach(["0.01", "0.05", "0.1", "1"], id: \.self) { preset in
              Button(preset) { amount = preset }.buttonStyle(.bordered)
            }
          }
        }
      }
      if swap {
        Section("Max slippage") {
          Picker("Slippage", selection: $slippage) {
            ForEach([50, 100, 300], id: \.self) { Text("\((Double($0)/100).formatted())%").tag($0) }
          }.pickerStyle(.segmented)
        }
        if let quote {
          Section("Quote") {
            LabeledContent("Estimated receive", value: display(quote.outAmount))
            LabeledContent("Minimum received", value: display(quote.otherAmountThreshold))
            if let impact = Double(quote.priceImpactPct) {
              LabeledContent("Price impact", value: impact.formatted(.percent))
            }
            Text(quote.routePlan.compactMap { $0.swapInfo.label }.joined(separator: " → ")).font(
              .caption)
          }
        }
      }
      if let error { Text(error).foregroundStyle(.red) }
      if preparing { ProgressView("Preparing…") }
      if wallet.cluster != .mainnet {
        Button("Switch to Mainnet") { wallet.switchNetwork(.mainnet) }
      } else if wallet.address == nil {
        Button("Connect wallet") { Task { await wallet.connect() } }
      } else {
        Button("Review in Phantom") { confirm = true }.disabled(
          (units ?? 0) == 0 || (swap && quote == nil) || preparing
            || (!swap && action.to == wallet.address))
      }
    }.navigationTitle(swap ? "Review swap" : "Send SOL")
      .task(id: key) { if swap { await refreshQuote() } }
      .confirmationDialog(
        "Approve this request in Phantom?", isPresented: $confirm, titleVisibility: .visible
      ) {
        Button("Open Phantom") { Task { await sign() } }
        Button("Cancel", role: .cancel) {}
      } message: {
        Text(
          swap
            ? "Swap \(sell ? "\(pct)% of your \(symbol)" : amount + " SOL") for approximately \(display(quote?.outAmount ?? "0"))."
            : "Send \(amount) SOL to \(action.to ?? "").")
      }
  }
  private func display(_ raw: String) -> String {
    Ledger.formatted(raw, decimals: sell ? 9 : scale) + " " + (sell ? "SOL" : symbol)
  }
  private func refreshQuote() async {
    quote = nil
    rawQuote = nil
    error = nil
    holding = nil
    guard let mint = action.mint, Base58.address(mint), wallet.cluster == .mainnet else { return }
    do {
      try await Task.sleep(for: .milliseconds(450))
      struct Supply: Decodable { let decimals: Int }
      let supply: Ledger.Value<Supply> = try await API.rpc(
        wallet.cluster.endpoint, "getTokenSupply", [mint])
      try Task.checkCancellation()
      scale = supply.value.decimals
      if sell {
        guard let address = wallet.address else { return }
        let accounts: Ledger.Value<[Ledger.TokenAccount]> = try await API.rpc(
          wallet.cluster.endpoint, "getTokenAccountsByOwner",
          [address, ["mint": mint], ["encoding": "jsonParsed"]])
        try Task.checkCancellation()
        holding = accounts.value.compactMap {
          UInt64($0.account.data.parsed.info.tokenAmount.amount)
        }.reduce(0, +)
        guard holding != 0 else { throw HootError("This wallet holds no " + symbol + ".") }
      }
      guard let units, units > 0 else { return }
      let input = sell ? mint : Ledger.sol
      let output = sell ? Ledger.sol : mint
      let data = try await SwapRoute.fetch(
        "quote",
        query: [
          "inputMint": input, "outputMint": output, "amount": String(units),
          "slippageBps": String(slippage), "restrictIntermediateTokens": "true",
        ].map { URLQueryItem(name: $0, value: $1) })
      try Task.checkCancellation()
      let result = try JSONDecoder().decode(SwapQuote.self, from: data)
      guard result.inputMint == input, result.outputMint == output, result.inAmount == String(units)
      else { throw HootError("The quote does not match this swap.") }
      quote = result
      rawQuote = data
    } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
  }
  private func sign() async {
    guard let address = wallet.address, wallet.cluster == .mainnet, let units, units > 0 else {
      return
    }
    let reviewed = key
    preparing = true
    error = nil
    defer { preparing = false }
    do {
      let tx: [UInt8]
      if swap {
        guard let rawQuote, quote?.inAmount == String(units) else {
          throw HootError("Refresh the quote first.")
        }
        struct Prepared: Decodable { let swapTransaction: String }
        let quoteObject = try JSONSerialization.jsonObject(with: rawQuote)
        let result = try JSONDecoder().decode(
          Prepared.self,
          from: try await SwapRoute.fetch(
            "swap",
            body: [
              "quoteResponse": quoteObject, "userPublicKey": address, "wrapAndUnwrapSol": true,
              "dynamicComputeUnitLimit": true,
              "prioritizationFeeLamports": [
                "priorityLevelWithMaxLamports": ["maxLamports": 1_000_000, "priorityLevel": "high"]
              ],
            ]))
        guard let bytes = Data(base64Encoded: result.swapTransaction), bytes.first == 1,
          bytes.count > 65
        else { throw HootError("Jupiter returned an invalid transaction.") }
        tx = Array(bytes)
      } else {
        tx = try await Ledger.transaction(
          address: address, endpoint: wallet.cluster.endpoint, recipient: action.to, lamports: units
        )
      }
      guard reviewed == key else { throw HootError("The request changed. Review it again.") }
      try await wallet.sign(transaction: tx, broadcast: true)
    } catch { self.error = error.localizedDescription }
  }
}
