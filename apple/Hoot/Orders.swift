import SwiftUI

// Jupiter Trigger V2 (limit orders and DCA), through Hoot's backend so the Jupiter API key stays there.
// Custody: the deposit moves funds from the user's wallet into their own Jupiter vault, where Jupiter's keeper
// fills the order. Hoot never holds keys or funds; every deposit and withdrawal is signed in Phantom.

enum Jupiter {
  struct SignIn: Codable {
    var expiresAt: Double
    var token: String
    var wallet: String
  }
  struct Failure: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
  }
  static let base = API.base.appending(path: "jup/trigger")

  // The Jupiter sign-in lasts 24h and is kept in the Keychain. It can view, edit and cancel orders, but it cannot
  // withdraw funds: that always takes a transaction the wallet signs.
  static func session(_ wallet: String) -> String? {
    guard let saved: SignIn = Keychain.read("jupiter"), saved.wallet == wallet,
      saved.expiresAt > Date().timeIntervalSince1970
    else { return nil }
    return saved.token
  }
  static func forget() { Keychain.remove("jupiter") }

  static func call<T: Decodable>(_ path: String, body: Any? = nil, method: String? = nil, token: String? = nil)
    async throws -> T
  {
    var req = URLRequest(url: URL(string: base.absoluteString + path)!, timeoutInterval: 60)
    req.httpMethod = method ?? (body == nil ? "GET" : "POST")
    req.setValue("application/json", forHTTPHeaderField: "Accept")
    if let body {
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    if let token { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
    let (data, response) = try await URLSession.shared.data(for: req)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else {
      if status == 401 { forget() }
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      let message =
        (json?["error"] as? String) ?? (json?["message"] as? String) ?? "Jupiter answered \(status)."
      throw Failure(status: status, message: friendly(message))
    }
    return try JSONDecoder().decode(T.self, from: data)
  }
  static func friendly(_ message: String) -> String {
    let lower = message.lowercased()
    if lower.contains("at least 10 usd") { return "Jupiter needs at least $10 per order or per DCA round." }
    if lower.contains("maximum of 10 active") {
      return "Jupiter allows 10 open DCA orders per wallet. Cancel one first."
    }
    if lower.contains("insufficient") || lower.contains("not enough") {
      return "Not enough balance in your wallet for this deposit and fees."
    }
    return message
  }

  /** Signs Jupiter's sign-in challenge in Phantom. Signing in moves no funds. */
  @MainActor static func signIn(_ wallet: Wallet) async throws -> String {
    guard let address = wallet.address else { throw HootError("Connect Phantom first.") }
    if let token = session(address) { return token }
    struct Challenge: Decodable { let challenge: String }
    struct Verified: Decodable {
      let token: String?
      let accessToken: String?
    }
    let challenge: Challenge = try await call(
      "/auth/challenge", body: ["type": "message", "walletPubkey": address])
    let signature = try await wallet.signature(for: Array(challenge.challenge.utf8))
    let verified: Verified = try await call(
      "/auth/verify",
      body: ["type": "message", "walletPubkey": address, "signature": Base58.encode(signature)])
    guard let token = verified.token ?? verified.accessToken else {
      throw HootError("Jupiter did not sign you in. Try again.")
    }
    // The token lasts 24h; sign in again a little before that.
    try? Keychain.save(
      SignIn(expiresAt: Date().timeIntervalSince1970 + 20 * 3600, token: token, wallet: address), "jupiter")
    return token
  }
  /** The user's Jupiter vault, registered on first use. */
  static func vault(_ token: String) async throws -> String {
    struct Vault: Decodable { let vaultPubkey: String }
    do {
      let vault: Vault = try await call("/vault", token: token)
      return vault.vaultPubkey
    } catch let error as Failure where error.status == 404 {
      let vault: Vault = try await call("/vault/register", token: token)
      return vault.vaultPubkey
    }
  }
  @MainActor static func sign(_ base64: String, _ wallet: Wallet) async throws -> String {
    guard let bytes = Data(base64Encoded: base64), bytes.count > 65 else {
      throw HootError("Jupiter returned an invalid transaction.")
    }
    return Data(try await wallet.signed(Array(bytes))).base64EncodedString()
  }
  static func baseUnits(_ amount: Double, decimals: Int) -> String {
    let value = (Decimal(amount) * pow(Decimal(10), decimals))
    var rounded = Decimal()
    var copy = value
    NSDecimalRound(&rounded, &copy, 0, .down)
    return NSDecimalNumber(decimal: rounded).stringValue
  }

  struct Placed {
    var id: String
    var txSignature: String
    var endsAt: Double
    var vault: String
  }
  /** Signs in (first time only), crafts the deposit, has Phantom sign it, and opens the order. */
  @MainActor static func place(_ order: AgentAction, wallet: Wallet) async throws -> Placed {
    guard let symbol = order.inputSymbol, let input = AgentAction.orderInputs[symbol],
      input.mint == order.inputMint, let amount = order.inputAmount, let output = order.outputMint,
      let address = wallet.address
    else { throw HootError("This order pays with a token Hoot does not allow.") }
    let units = baseUnits(amount, decimals: input.decimals)
    let token = try await signIn(wallet)
    let vault = try await vault(token)
    struct Crafted: Decodable {
      let requestId: String
      let transaction: String
    }
    var craft: [String: Any] = [
      "amount": units, "inputMint": input.mint, "outputMint": output, "userAddress": address,
      "orderType": order.kind == "dca" ? "dca" : "price",
    ]
    if order.kind == "limit" { craft["orderSubType"] = "single" }
    let deposit: Crafted = try await call("/deposit/craft", body: craft, token: token)
    let signed = try await sign(deposit.transaction, wallet)
    var body: [String: Any] = [
      "depositRequestId": deposit.requestId, "depositSignedTx": signed, "inputAmount": units,
      "inputMint": input.mint, "outputMint": output, "userPubkey": address,
    ]
    struct Result: Decodable {
      let id: String
      let txSignature: String
    }
    let now = Date().timeIntervalSince1970 * 1000
    if order.kind == "dca" {
      body["intervalSeconds"] = order.intervalSeconds
      body["orderCount"] = order.rounds
      body["orderType"] = "time_based"
      let placed: Result = try await call("/orders/dca", body: body, token: token)
      let span = Double(order.rounds ?? 2) * (order.intervalSeconds ?? 0) * 1000
      return Placed(id: placed.id, txSignature: placed.txSignature, endsAt: now + span, vault: vault)
    }
    let expires = now + Double(order.expiresDays ?? 30) * 86_400_000
    body["expiresAt"] = expires
    body["orderType"] = "single"
    body["triggerCondition"] = order.triggerCondition
    body["triggerMint"] = output
    body["triggerPriceUsd"] = order.triggerPriceUsd
    // Buying a dip uses Jupiter's automatic slippage; a breakout buy would default to 20%, so cap it at 3%.
    if order.triggerCondition == "above" { body["slippageBps"] = 300 }
    let placed: Result = try await call("/orders/price", body: body, token: token)
    return Placed(id: placed.id, txSignature: placed.txSignature, endsAt: expires, vault: vault)
  }

  struct OpenOrder: Identifiable {
    var id: String
    var kind: String
    var inputMint: String
    var outputMint: String
    var remaining: String
    var state: String
    var triggerCondition: String?
    var triggerPriceUsd: Double?
    var roundsFilled: Int?
    var rounds: Int?
    var nextFillAt: String?
    var expiresAt: Double?
  }
  /** Orders that still hold funds in the vault: open, filling, or waiting for a signed withdrawal. */
  static func open(_ token: String) async throws -> [OpenOrder] {
    struct Price: Decodable {
      let id: String
      let orderState: String
      let inputMint: String
      let outputMint: String
      let remainingInputAmount: String
      let triggerCondition: String?
      let triggerPriceUsd: Double?
      let expiresAt: Double?
    }
    struct Dca: Decodable {
      let id: String
      let displayState: String
      let inputMint: String
      let outputMint: String
      let inputAmountRemaining: String
      let roundsFilled: Int
      let numberOfRounds: Int
      let nextFillAt: String?
    }
    struct List<T: Decodable>: Decodable { let orders: [T] }
    async let priceCall: List<Price> = call("/orders/history?state=active&limit=50", token: token)
    async let dcaCall: List<Dca> = call("/orders/history/dca?state=active&limit=50", token: token)
    let (price, dca) = try await (priceCall, dcaCall)
    return dca.orders.map {
      OpenOrder(
        id: $0.id, kind: "dca", inputMint: $0.inputMint, outputMint: $0.outputMint,
        remaining: $0.inputAmountRemaining, state: $0.displayState, roundsFilled: $0.roundsFilled,
        rounds: $0.numberOfRounds, nextFillAt: $0.nextFillAt)
    }
      + price.orders.map {
        OpenOrder(
          id: $0.id, kind: "limit", inputMint: $0.inputMint, outputMint: $0.outputMint,
          remaining: $0.remainingInputAmount, state: $0.orderState, triggerCondition: $0.triggerCondition,
          triggerPriceUsd: $0.triggerPriceUsd, expiresAt: $0.expiresAt)
      }
  }
  /** Cancels an order and returns the unfilled funds: Jupiter crafts the withdrawal, Phantom signs it. */
  @MainActor static func cancel(_ order: OpenOrder, token: String, wallet: Wallet) async throws {
    let path = order.kind == "dca" ? "dca" : "price"
    let id = order.id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? order.id
    struct Started: Decodable {
      let requestId: String
      let transaction: String
    }
    struct Done: Decodable { let id: String? }
    let started: Started = try await call("/orders/\(path)/cancel/\(id)", method: "POST", token: token)
    let signed = try await sign(started.transaction, wallet)
    let _: Done = try await call(
      "/orders/\(path)/confirm-cancel/\(id)",
      body: ["cancelRequestId": started.requestId, "signedTransaction": signed], token: token)
  }

  static func every(_ seconds: Double) -> String {
    let hours = seconds / 3600
    if hours == 24 { return "day" }
    if hours == 168 { return "week" }
    if hours >= 24, hours.truncatingRemainder(dividingBy: 24) == 0 { return "\(Int(hours / 24)) days" }
    if hours >= 1 { return "\((hours * 100).rounded() / 100) hours" }
    return "\(Int((seconds / 60).rounded())) minutes"
  }
  static func describe(_ order: AgentAction) -> String {
    let symbol = order.outputSymbol ?? "token"
    let input = order.inputSymbol ?? ""
    if order.kind == "dca" {
      let each = (order.inputAmount ?? 0) / Double(order.rounds ?? 1)
      return
        "Buy \(symbol) with \(Fmt.amount(each)) \(input) every \(every(order.intervalSeconds ?? 0)), \(order.rounds ?? 0) times"
    }
    return
      "Buy \(symbol) with \(Fmt.amount(order.inputAmount ?? 0)) \(input) when it goes \(order.triggerCondition ?? "") $\(order.triggerPriceUsd ?? 0)"
  }
}

extension Swarm {
  /** Turns on fill alerts for a placed order, on the bot that prepared it. False when the phone has no room. */
  func watch(order: AgentAction, placed: Jupiter.Placed, wallet: String, botID: String) -> Bool {
    let now = Date().timeIntervalSince1970 * 1000
    // Order watches whose order is long over make room first.
    for bot in bots {
      edit(bot.id) { current in
        current.routines.removeAll { $0.spec.type == "order" && ($0.spec.endsAt ?? 0) + 86_400_000 < now }
      }
    }
    guard bots.reduce(0, { $0 + $1.routines.count }) < 10, !placed.vault.isEmpty else { return false }
    let symbol = order.outputSymbol ?? "token"
    var spec = RoutineSpec(type: "order")
    spec.wallet = wallet
    spec.vault = placed.vault
    spec.orderId = placed.id
    spec.kind = order.kind
    spec.inputMint = order.inputMint
    spec.inputSymbol = order.inputSymbol
    spec.outputMint = order.outputMint
    spec.outputSymbol = order.outputSymbol
    spec.endsAt = placed.endsAt
    if order.kind == "dca" {
      spec.intervalSeconds = order.intervalSeconds
      spec.rounds = order.rounds
    } else {
      spec.triggerCondition = order.triggerCondition
      spec.triggerPriceUsd = order.triggerPriceUsd
    }
    let routine = Routine(
      id: String("o-\(placed.id)".prefix(40)),
      title: order.kind == "dca" ? "Jupiter DCA into \(symbol)" : "Jupiter order: \(symbol)", spec: spec,
      enabled: true, resumedAt: now)
    edit(botID) { $0.routines.append(routine) }
    return true
  }
}

private struct Row: View {
  var label: String
  var value: String
  var body: some View { LabeledContent(label) { Text(value).multilineTextAlignment(.trailing) } }
}

struct OrderReview: View {
  @Environment(Wallet.self) private var wallet
  @Environment(Swarm.self) private var swarm
  @Environment(\.openURL) private var openURL
  let order: AgentAction
  let botID: String?
  let showOrders: () -> Void
  @State private var placing = false
  @State private var placed: Jupiter.Placed?
  @State private var error: String?
  var body: some View {
    Form {
      if let placed {
        Section {
          Text(
            "\(Jupiter.describe(order)). Jupiter fills it from your vault, even while the app is closed, and sends the \(order.outputSymbol ?? "token") to your wallet."
          )
          Button("See your orders", action: showOrders)
          Button("View deposit on Solscan") {
            if let url = URL(string: "https://solscan.io/tx/" + placed.txSignature) { openURL(url) }
          }
        } header: {
          Text("Order placed")
        }
      } else {
        Section {
          Text(order.outputMint ?? "").font(.footnote.monospaced()).textSelection(.enabled)
        } header: {
          Text(order.kind == "dca" ? "DCA into \(order.outputSymbol ?? "")" : "Limit buy \(order.outputSymbol ?? "")")
        }
        Section {
          Row(
            label: "You deposit",
            value:
              "\(Fmt.amount(order.inputAmount ?? 0)) \(order.inputSymbol ?? "") (~$\(Int(order.usdValue ?? 0)))")
          if order.kind == "dca" {
            Row(
              label: "Each buy",
              value: "\(Fmt.amount((order.inputAmount ?? 0) / Double(order.rounds ?? 1))) \(order.inputSymbol ?? "")")
            Row(
              label: "Schedule",
              value: "Every \(Jupiter.every(order.intervalSeconds ?? 0)), \(order.rounds ?? 0) buys")
            Row(label: "Slippage", value: "Set by Jupiter each round")
          } else {
            Row(
              label: "Buys when",
              value:
                "\(order.outputSymbol ?? "") \(order.triggerCondition == "below" ? "drops below" : "rises above") $\(order.triggerPriceUsd ?? 0)"
            )
            Row(label: "Expires after", value: "\(order.expiresDays ?? 30) days, then unfilled funds return")
            Row(label: "Slippage", value: order.triggerCondition == "above" ? "Up to 3%" : "Automatic")
          }
        } footer: {
          Text(
            "Phantom signs one deposit into your own Jupiter vault. Jupiter runs the order from there and sends what it buys to your wallet. Hoot never holds your funds. You can cancel any time and get the unfilled part back. The price you get is not guaranteed."
          )
        }
        if let error { Text(error).foregroundStyle(.red) }
        Section {
          if wallet.cluster != .mainnet {
            Button("Switch to Mainnet") { wallet.switchNetwork(.mainnet) }
          } else if wallet.address == nil {
            Button("Connect wallet") { Task { await wallet.connect() } }
          } else if placing {
            HStack {
              ProgressView()
              Text("Waiting for Phantom…")
              Spacer()
              Button("Stop waiting") { wallet.cancelPending() }
            }
          } else {
            Button("Sign and place order") { Task { await place() } }.bold()
          }
        } footer: {
          Text(
            "Orders by Jupiter. The first time, Phantom asks you to sign in to Jupiter, then to approve the deposit. Not financial advice."
          )
        }
      }
    }.navigationTitle("Order").navigationBarTitleDisplayMode(.inline)
  }
  private func place() async {
    guard let address = wallet.address else { return }
    placing = true
    error = nil
    defer { placing = false }
    do {
      let result = try await Jupiter.place(order, wallet: wallet)
      placed = result
      guard let botID else { return }
      let alerts = swarm.watch(order: order, placed: result, wallet: address, botID: botID)
      swarm.edit(botID) {
        $0.messages.append(
          Message(
            text:
              "Order placed: \(Jupiter.describe(order)). Your \(order.inputSymbol ?? "") is in your Jupiter vault until it fills; cancel any time from Your orders. \(alerts ? "I'll tell you when it fills." : "This phone already has 10 routines, so I will not alert on this one; turn one off to make room.") Deposit \(Fmt.short(result.txSignature, 6))."
          ))
      }
    } catch { self.error = error.localizedDescription }
  }
}

struct OrdersView: View {
  @Environment(Wallet.self) private var wallet
  @State private var token: String?
  @State private var orders: [Jupiter.OpenOrder]?
  @State private var error: String?
  @State private var busy: String?
  @State private var cancelled = false
  var body: some View {
    List {
      if wallet.address == nil {
        Text("Connect your wallet to see the orders your agents set up.").foregroundStyle(.secondary)
        Button("Connect wallet") { Task { await wallet.connect() } }
      } else if token == nil {
        Section {
          Button(busy == "signin" ? "Waiting for Phantom…" : "Sign in to Jupiter") {
            Task { await signIn() }
          }.disabled(busy != nil)
        } footer: {
          Text("Your orders live with Jupiter. Sign in once with your wallet to see and cancel them; signing in moves no funds.")
        }
      } else if let orders {
        if orders.isEmpty {
          Text("No open orders. Ask an agent to DCA into a token or buy a dip, and it will prepare one for you to sign.")
            .foregroundStyle(.secondary)
        }
        ForEach(orders) { order in
          VStack(alignment: .leading, spacing: 6) {
            Text(summary(order).title).font(.ui(.headline))
            Text(summary(order).detail).font(.ui(.subheadline)).foregroundStyle(.secondary)
            if order.kind == "dca", let next = order.nextFillAt.flatMap(Fmt.parseDate) {
              Text("Next buy \(next.formatted(date: .abbreviated, time: .shortened))").font(.ui(.caption))
                .foregroundStyle(.secondary)
            }
            Button(
              busy == order.id
                ? "Waiting for Phantom…" : order.state == "pending_withdraw" ? "Withdraw funds" : "Cancel and withdraw"
            ) { Task { await cancel(order) } }
            .buttonStyle(.bordered).disabled(busy != nil || order.state == "executing")
          }.padding(.vertical, 4)
        }
      } else {
        ProgressView("Loading your orders…")
      }
      if let error { Text(error).foregroundStyle(.red) }
      if cancelled { Text("Cancelled. The unfilled funds are on their way back to your wallet.") }
      Section {
      } footer: {
        Text("Orders by Jupiter. Hoot never holds your funds.").frame(maxWidth: .infinity)
      }
    }
    .navigationTitle("Your orders")
    .refreshable { await load() }
    .task(id: wallet.address) {
      token = wallet.address.flatMap(Jupiter.session)
      while !Task.isCancelled {
        await load()
        do { try await Task.sleep(for: .seconds(30)) } catch { return }
      }
    }
  }
  private func summary(_ order: Jupiter.OpenOrder) -> (title: String, detail: String) {
    let input = AgentAction.orderInputs.first { $0.value.mint == order.inputMint }
    let left =
      input.map {
        "\(Fmt.amount((Double(order.remaining) ?? 0) / pow(10, Double($0.value.decimals)))) \($0.key)"
      } ?? "funds"
    let target = Fmt.short(order.outputMint)
    if order.kind == "dca" {
      return ("DCA into \(target)", "\(order.roundsFilled ?? 0) of \(order.rounds ?? 0) buys done · \(left) left")
    }
    let expires = order.expiresAt.map {
      Date(timeIntervalSince1970: $0 / 1000).formatted(date: .abbreviated, time: .omitted)
    }
    return (
      "Buy \(target) \(order.triggerCondition ?? "") $\(order.triggerPriceUsd ?? 0)",
      "\(left) waiting · expires \(expires ?? "later")"
    )
  }
  private func load() async {
    guard let token else { return }
    do {
      orders = try await Jupiter.open(token)
      error = nil
    } catch {
      if Task.isCancelled { return }
      self.error = error.localizedDescription
      if (error as? Jupiter.Failure)?.status == 401 { self.token = nil }
    }
  }
  private func signIn() async {
    busy = "signin"
    error = nil
    defer { busy = nil }
    do {
      token = try await Jupiter.signIn(wallet)
      await load()
    } catch { self.error = error.localizedDescription }
  }
  private func cancel(_ order: Jupiter.OpenOrder) async {
    guard let token else { return }
    busy = order.id
    error = nil
    cancelled = false
    defer { busy = nil }
    do {
      try await Jupiter.cancel(order, token: token, wallet: wallet)
      cancelled = true
      await load()
    } catch { self.error = error.localizedDescription }
  }
}
