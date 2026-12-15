import Charts
import SwiftUI

// Token market data for the token page and the chat's fallback token cards. Requests go through the Hoot backend,
// which holds the CoinGecko key; while it has none, the public GeckoTerminal API is read directly. No key either way.

enum Market {
  private static var onchainBase: (URL, Date)?
  /** The backend's CoinGecko proxy, or the public API while the backend runs keyless. Cached for 5 minutes. */
  static func base() async -> URL {
    if let (url, at) = onchainBase, Date().timeIntervalSince(at) < 300 { return url }
    struct Health: Decodable { let coingecko: String }
    let health: Health? = try? await API.request(API.base.appending(path: "health"))
    let url =
      health.map { $0.coingecko != "keyless" } == true
      ? API.base.appending(path: "cg/onchain") : URL(string: "https://api.geckoterminal.com/api/v2")!
    if health != nil { onchainBase = (url, Date()) }
    return url
  }
  static func json(_ path: String) async throws -> [String: Any] {
    guard let url = URL(string: (await base()).absoluteString + path) else {
      throw HootError("Bad market request.")
    }
    var req = URLRequest(url: url, timeoutInterval: 30)
    req.setValue("application/json", forHTTPHeaderField: "Accept")
    let (data, response) = try await URLSession.shared.data(for: req)
    guard (response as? HTTPURLResponse)?.statusCode == 200,
      let body = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else {
      throw HootError(
        "Market data is unavailable right now (\((response as? HTTPURLResponse)?.statusCode ?? 0)).")
    }
    return body
  }
  static func num(_ value: Any?) -> Double? {
    if let n = value as? Double { return n.isFinite ? n : nil }
    if let n = value as? Int { return Double(n) }
    if let s = value as? String, let n = Double(s), n.isFinite { return n }
    return nil
  }
  private static func dict(_ value: Any?) -> [String: Any] { value as? [String: Any] ?? [:] }
  private static func ageMinutes(_ value: Any?) -> Double? {
    guard let raw = value as? String, let date = Fmt.parseDate(raw) else { return nil }
    return max(0, (Date().timeIntervalSince(date) / 60).rounded())
  }

  /** Token cards for the mints an answer looked up, in one batched call (for backends without `cards`). */
  static func tokenCards(_ context: String) async -> [BotCard] {
    let found = context.matches(of: /[1-9A-HJ-NP-Za-km-z]{32,44}/).map { String($0.output) }
    var mints: [String] = []
    for mint in found where Base58.address(mint) && !mints.contains(mint) { mints.append(mint) }
    guard !mints.isEmpty,
      let raw = try? await json(
        "/networks/solana/tokens/multi/" + mints.prefix(5).joined(separator: ",") + "?include=top_pools")
    else { return [] }
    let pools = Dictionary(
      ((raw["included"] as? [[String: Any]]) ?? []).compactMap { pool in
        (pool["id"] as? String).map { ($0, pool) }
      }, uniquingKeysWith: { first, _ in first })
    let items = ((raw["data"] as? [[String: Any]]) ?? []).compactMap { token -> TokenItem? in
      let a = dict(token["attributes"])
      guard let mint = a["address"] as? String, Base58.address(mint) else { return nil }
      let poolID = (dict(dict(token["relationships"])["top_pools"])["data"] as? [[String: Any]])?.first?[
        "id"] as? String
      let pool = poolID.flatMap { pools[$0] } ?? [:]
      let p = dict(pool["attributes"])
      let tx = dict(dict(p["transactions"])["h1"])
      let image = a["image_url"] as? String
      return TokenItem(
        mint: mint, symbol: String(((a["symbol"] as? String) ?? "TOKEN").prefix(16)),
        name: String(((a["name"] as? String) ?? (a["symbol"] as? String) ?? "Token").prefix(48)),
        image: image?.hasPrefix("https://") == true ? image : nil,
        pool: p["address"] as? String,
        dex: (dict(dict(dict(pool["relationships"])["dex"])["data"])["id"] as? String),
        ageMinutes: ageMinutes(p["pool_created_at"]),
        priceUsd: num(a["price_usd"]),
        change1hPct: num(dict(p["price_change_percentage"])["h1"]),
        change24hPct: num(dict(p["price_change_percentage"])["h24"]),
        liquidityUsd: num(a["total_reserve_in_usd"]),
        volume1hUsd: num(dict(p["volume_usd"])["h1"]),
        volume24hUsd: num(dict(a["volume_usd"])["h24"]),
        fdvUsd: num(a["fdv_usd"]), buys1h: num(tx["buys"]), sells1h: num(tx["sells"]))
    }
    guard !items.isEmpty else { return [] }
    return [.tokens(TokensCard(title: items.count == 1 ? items[0].symbol : "Tokens Found", items: Lossy(wrappedValue: items)))]
  }

  struct Detail {
    var symbol: String
    var name: String
    var image: String?
    var priceUsd: Double
    var change1hPct: Double?
    var change24hPct: Double?
    var liquidityUsd: Double
    var fdvUsd: Double
    var marketCapUsd: Double
    var volume1hUsd: Double
    var volume24hUsd: Double
    var buys1h: Double?
    var sells1h: Double?
    var pool: String?
    var poolAgeMin: Double?
    var holders: Double?
    var top10Pct: Double?
    var devHoldingPct: Double?
    var mintAuthority: String
    var freezeAuthority: String
    var honeypot: String
    var trustScore: Double?
    var verified: Bool
    var socials: [(label: String, url: URL)]
    var riskScore: Double
  }
  static func detail(_ mint: String) async throws -> Detail {
    async let marketCall = json("/networks/solana/tokens/\(mint)?include=top_pools")
    async let infoCall = try? json("/networks/solana/tokens/\(mint)/info")
    let market = try await marketCall
    let info = await infoCall
    let m = dict(dict(market["data"])["attributes"])
    let i = dict(dict(info?["data"])["attributes"])
    let p = dict((market["included"] as? [[String: Any]])?.first?["attributes"])
    let mintAuthority = (i["mint_authority"] as? String) ?? "unknown"
    let freezeAuthority = (i["freeze_authority"] as? String) ?? "unknown"
    let honeypot = (i["is_honeypot"] as? String) ?? "unknown"
    let holders = dict(i["holders"])
    let top10 = num(dict(holders["distribution_percentage"])["top_10"])
    let dev = num(i["developer_holding_percentage"])
    let count = num(holders["count"])
    let liquidity = num(m["total_reserve_in_usd"]) ?? 0
    let fdv = num(m["fdv_usd"]) ?? 0
    // The same scoring the Android app uses, so both phones show the same verdict.
    var risk = 0.0
    if mintAuthority == "yes" { risk += 30 }
    if freezeAuthority == "yes" { risk += 25 }
    if mintAuthority == "unknown" || freezeAuthority == "unknown" { risk += 10 }
    if honeypot == "yes" { risk += 40 }
    if let top10 { risk += top10 > 60 ? 30 : top10 > 35 ? 15 : 0 } else { risk += 10 }
    if let dev, dev > 10 { risk += 15 }
    if liquidity < 10_000 { risk += 20 } else if fdv > 0, liquidity / fdv < 0.02 { risk += 10 }
    if let count, count < 200 { risk += 10 }
    var socials: [(String, URL)] = []
    if let handle = i["twitter_handle"] as? String, !handle.isEmpty,
      let url = URL(string: "https://x.com/" + handle)
    {
      socials.append(("X", url))
    }
    if let handle = i["telegram_handle"] as? String, !handle.isEmpty,
      let url = URL(string: "https://t.me/" + handle)
    {
      socials.append(("Telegram", url))
    }
    if let site = (i["websites"] as? [String])?.first, site.hasPrefix("https://"),
      let url = URL(string: site)
    {
      socials.append(("Website", url))
    }
    let tx = dict(dict(p["transactions"])["h1"])
    let image = (m["image_url"] as? String) ?? (i["image_url"] as? String)
    return Detail(
      symbol: (m["symbol"] as? String) ?? "TOKEN",
      name: (m["name"] as? String) ?? (m["symbol"] as? String) ?? "Token",
      image: image?.hasPrefix("https://") == true ? image : nil,
      priceUsd: num(m["price_usd"]) ?? 0,
      change1hPct: num(dict(p["price_change_percentage"])["h1"]),
      change24hPct: num(dict(p["price_change_percentage"])["h24"]),
      liquidityUsd: liquidity, fdvUsd: fdv,
      marketCapUsd: num(m["market_cap_usd"]).flatMap { $0 > 0 ? $0 : nil } ?? fdv,
      volume1hUsd: num(dict(p["volume_usd"])["h1"]) ?? 0,
      volume24hUsd: num(dict(m["volume_usd"])["h24"]) ?? 0,
      buys1h: num(tx["buys"]), sells1h: num(tx["sells"]), pool: p["address"] as? String,
      poolAgeMin: ageMinutes(p["pool_created_at"]), holders: count, top10Pct: top10,
      devHoldingPct: dev, mintAuthority: mintAuthority, freezeAuthority: freezeAuthority,
      honeypot: honeypot, trustScore: num(i["gt_score"]), verified: (i["gt_verified"] as? Bool) == true,
      socials: socials, riskScore: min(100, risk))
  }
  static func holders(_ mint: String) async throws -> [HolderItem] {
    let raw = try await json("/networks/solana/tokens/\(mint)/top_holders")
    let list = (dict(dict(raw["data"])["attributes"])["holders"] as? [[String: Any]]) ?? []
    return list.prefix(8).map {
      HolderItem(
        address: ($0["address"] as? String) ?? "", label: ($0["label"] as? String).flatMap { $0.isEmpty ? nil : $0 },
        percentage: num($0["percentage"]) ?? 0, valueUsd: num($0["value"]))
    }
  }
  static func trades(_ pool: String) async throws -> [TradesCard.Trade] {
    let raw = try await json("/networks/solana/pools/\(pool)/trades")
    return ((raw["data"] as? [[String: Any]]) ?? []).prefix(10).map {
      let t = dict($0["attributes"])
      return TradesCard.Trade(
        at: t["block_timestamp"] as? String, kind: t["kind"] as? String == "sell" ? "sell" : "buy",
        valueUsd: num(t["volume_in_usd"]), wallet: t["tx_from_address"] as? String)
    }
  }
  struct Candle: Identifiable, Equatable {
    var at: Date
    var open, high, low, close: Double
    var id: Date { at }
  }
  static let timeframes: [(label: String, path: String, aggregate: Int, limit: Int)] = [
    ("15m", "minute", 1, 30), ("1H", "minute", 1, 60), ("4H", "minute", 5, 48),
    ("1D", "minute", 15, 96), ("1W", "hour", 4, 42), ("1M", "hour", 12, 60),
  ]
  static func candles(_ pool: String, _ timeframe: String) async throws -> [Candle] {
    let tf = timeframes.first { $0.label == timeframe } ?? timeframes[1]
    let raw = try await json(
      "/networks/solana/pools/\(pool)/ohlcv/\(tf.path)?aggregate=\(tf.aggregate)&limit=\(tf.limit)")
    let list = (dict(dict(raw["data"])["attributes"])["ohlcv_list"] as? [[Any]]) ?? []
    return list.compactMap { row -> Candle? in
      guard row.count >= 5, let t = num(row[0]), let o = num(row[1]), let h = num(row[2]),
        let l = num(row[3]), let c = num(row[4]), c > 0
      else { return nil }
      return Candle(at: Date(timeIntervalSince1970: t), open: o, high: h, low: l, close: c)
    }.reversed()
  }
  /** How much of a token the wallet holds, in whole units. */
  static func position(_ mint: String, wallet: String, endpoint: URL) async throws -> Double {
    if mint == Ledger.sol { return try await Ledger.balance(wallet, endpoint) }
    let accounts: Ledger.Value<[Ledger.TokenAccount]> = try await API.rpc(
      endpoint, "getTokenAccountsByOwner", [wallet, ["mint": mint], ["encoding": "jsonParsed"]])
    return accounts.value.reduce(0) {
      $0 + (Double($1.account.data.parsed.info.tokenAmount.uiAmountString) ?? 0)
    }
  }
  static func price(_ value: Double) -> String {
    if value >= 1000 { return "$" + value.formatted(.number.precision(.fractionLength(2))) }
    if value >= 1 { return String(format: "$%.4f", value) }
    if value == 0 { return "$0.00" }
    return "$" + String(format: "%.4g", value)
  }
}

struct TokenView: View {
  @Environment(Wallet.self) private var wallet
  @Environment(Swarm.self) private var swarm
  @Environment(\.openURL) private var openURL
  let ref: TokenRef
  let alert: ((String) -> Void)?
  @State private var detail: Market.Detail?
  @State private var error: String?
  @State private var timeframe = "1H"
  @State private var candles: [Market.Candle] = []
  @State private var loadingChart = false
  @State private var candleMode = false
  @State private var hovered: Market.Candle?
  @State private var holders: [HolderItem] = []
  @State private var trades: [TradesCard.Trade] = []
  @State private var position = 0.0
  private var pool: String? { detail?.pool ?? ref.pool }
  private var symbol: String { detail?.symbol ?? ref.symbol }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if let detail {
          content(detail)
        } else if let error {
          VStack(alignment: .leading, spacing: 10) {
            Text("Could not load token details").font(.ui(.headline))
            Text(error).foregroundStyle(.secondary)
            Button("Retry") { Task { await load() } }.buttonStyle(.glassProminent)
          }.padding(20)
        } else {
          ProgressView("Loading live market data…").frame(maxWidth: .infinity).padding(.vertical, 80)
        }
      }.padding(.bottom, 130)
    }
    .navigationTitle(symbol).navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .principal) {
        ShareLink(item: ref.mint) {
          VStack(spacing: 0) {
            HStack(spacing: 4) {
              Text(symbol).font(.ui(.headline))
              if detail?.verified == true {
                Image(systemName: "checkmark.seal.fill").font(.ui(.caption)).foregroundStyle(Palette.blue)
              }
            }
            Label(Fmt.short(ref.mint), systemImage: "doc.on.doc").font(.caption2.monospaced())
              .foregroundStyle(.secondary)
          }
        }.accessibilityLabel("Share token mint address")
      }
      if let alert {
        ToolbarItem {
          Button {
            alert("Alert me if \(symbol) (\(ref.mint)) drops 10%")
          } label: {
            Image(systemName: "bell")
          }.accessibilityLabel("Set price alert")
        }
      }
      ToolbarItem {
        Link(destination: URL(string: "https://solscan.io/token/" + ref.mint)!) {
          Image(systemName: "arrow.up.right.square")
        }.accessibilityLabel("Open on Solscan")
      }
    }
    .safeAreaInset(edge: .bottom) { dock }
    .task { await load() }
    .task(id: (pool ?? "") + timeframe) { await loadCandles() }
    .task(id: pool) {
      guard let pool else { return }
      while !Task.isCancelled {
        if let next = try? await Market.trades(pool) { trades = next }
        do { try await Task.sleep(for: .seconds(30)) } catch { return }
      }
    }
    .task(id: wallet.address) {
      guard let address = wallet.address else { return position = 0 }
      position =
        (try? await Market.position(ref.mint, wallet: address, endpoint: wallet.cluster.endpoint)) ?? 0
    }
  }
  private func load() async {
    error = nil
    do {
      detail = try await Market.detail(ref.mint)
    } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    holders = (try? await Market.holders(ref.mint)) ?? []
  }
  private func loadCandles() async {
    guard let pool else { return }
    loadingChart = true
    defer { loadingChart = false }
    hovered = nil
    if let next = try? await Market.candles(pool, timeframe) { candles = next }
  }
  @ViewBuilder private func content(_ token: Market.Detail) -> some View {
    let base = candles.count >= 2 ? candles[0].close : token.priceUsd
    let shown = hovered?.close ?? token.priceUsd
    let pct: Double =
      if let hovered, base > 0 {
        (hovered.close - base) / base * 100
      } else if candles.count >= 2, base > 0 {
        (candles[candles.count - 1].close - base) / base * 100
      } else {
        token.change24hPct ?? token.change1hPct ?? 0
      }
    let delta = hovered.map { $0.close - base } ?? (candles.count >= 2 ? candles[candles.count - 1].close - base : 0)
    let up = pct >= 0
    let accent = up ? Color(hex: 0x22C55E) : Color(hex: 0xF45B5B)
    HStack(spacing: 12) {
      TokenAvatar(image: token.image, symbol: token.symbol, size: 44)
      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 6) {
          Text(token.name).font(.ui(.headline)).lineLimit(1)
          if let age = token.poolAgeMin { MetricChip(label: "", value: Fmt.age(age)) }
        }
        Text(
          "MC \(Fmt.usd(token.marketCapUsd)) · V 24h \(Fmt.usd(token.volume24hUsd))"
            + (token.holders.map { " · \(Fmt.compact($0)) holders" } ?? "")
        ).font(.caption.monospaced()).foregroundStyle(.secondary)
      }
    }.padding(.horizontal, 20).padding(.top, 12)
    HStack(alignment: .lastTextBaseline) {
      Text(Market.price(shown)).font(.system(size: 38, weight: .heavy, design: .monospaced))
        .minimumScaleFactor(0.5).lineLimit(1).contentTransition(.numericText())
      Spacer()
      VStack(alignment: .trailing, spacing: 2) {
        Text((delta >= 0 ? "+" : "-") + Market.price(Swift.abs(delta))).font(.subheadline.monospaced())
        Label(String(format: "%.2f%%", Swift.abs(pct)), systemImage: up ? "arrow.up" : "arrow.down")
          .font(.subheadline.monospaced().bold())
      }.foregroundStyle(accent)
    }.padding(.horizontal, 20).padding(.vertical, 12)
    Picker("Timeframe", selection: $timeframe) {
      ForEach(Market.timeframes.map(\.label), id: \.self) { Text($0) }
    }.pickerStyle(.segmented).padding(.horizontal, 16)
    HStack {
      Text(hovered == nil ? "Touch and drag the chart to inspect" : "Release to return to the live price")
        .font(.ui(.caption2)).foregroundStyle(.secondary)
      Spacer()
      Button {
        candleMode.toggle()
      } label: {
        Image(systemName: candleMode ? "chart.xyaxis.line" : "chart.bar.xaxis")
      }.buttonStyle(.glass).accessibilityLabel(candleMode ? "Show line chart" : "Show candlestick chart")
    }.padding(.horizontal, 20).padding(.top, 12)
    chart(accent).frame(height: 264).padding(.horizontal, 8)
    VStack(spacing: 16) {
      if !trades.isEmpty { timeline }
      stats(token)
      audit(token)
      if !holders.isEmpty { holderList }
    }.padding(.horizontal, 16).padding(.top, 20)
  }
  @ViewBuilder private func chart(_ accent: Color) -> some View {
    if candles.count < 2 {
      Group {
        if loadingChart || pool == nil && detail == nil {
          ProgressView()
        } else {
          Text("No chart for this token yet.").foregroundStyle(.secondary)
        }
      }.frame(maxWidth: .infinity, maxHeight: .infinity)
    } else {
      let low = candles.map(\.low).min() ?? 0
      let high = candles.map(\.high).max() ?? 1
      let pad = (high - low) * 0.08
      Chart {
        ForEach(candles) { candle in
          if candleMode {
            RuleMark(x: .value("Time", candle.at), yStart: .value("Low", candle.low), yEnd: .value("High", candle.high))
              .foregroundStyle(candle.close >= candle.open ? Color(hex: 0x22C55E) : Color(hex: 0xF45B5B))
            RectangleMark(
              x: .value("Time", candle.at), yStart: .value("Open", candle.open),
              yEnd: .value("Close", candle.close), width: .ratio(0.6)
            ).foregroundStyle(candle.close >= candle.open ? Color(hex: 0x22C55E) : Color(hex: 0xF45B5B))
          } else {
            AreaMark(x: .value("Time", candle.at), yStart: .value("Base", low - pad), yEnd: .value("Price", candle.close))
              .foregroundStyle(
                LinearGradient(colors: [accent.opacity(0.25), .clear], startPoint: .top, endPoint: .bottom))
            LineMark(x: .value("Time", candle.at), y: .value("Price", candle.close))
              .foregroundStyle(accent).lineStyle(StrokeStyle(lineWidth: 2))
          }
        }
        if let hovered {
          RuleMark(x: .value("Time", hovered.at)).foregroundStyle(.secondary)
            .annotation(position: .top, overflowResolution: .init(x: .fit, y: .disabled)) {
              Text(hovered.at, format: .dateTime.month(.abbreviated).day().hour().minute())
                .font(.ui(.caption2)).padding(4).background(.thinMaterial, in: Capsule())
            }
        }
      }
      .chartYScale(domain: (low - pad)...(high + pad))
      .chartXAxis(.hidden)
      .chartYAxis { AxisMarks(position: .trailing) { AxisValueLabel() } }
      .chartOverlay { proxy in
        GeometryReader { geo in
          Rectangle().fill(.clear).contentShape(Rectangle())
            .gesture(
              DragGesture(minimumDistance: 0)
                .onChanged { value in
                  guard let frame = proxy.plotFrame else { return }
                  let x = value.location.x - geo[frame].origin.x
                  guard let date: Date = proxy.value(atX: x) else { return }
                  let nearest = candles.min {
                    abs($0.at.timeIntervalSince(date)) < abs($1.at.timeIntervalSince(date))
                  }
                  if nearest != hovered {
                    hovered = nearest
                    UISelectionFeedbackGenerator().selectionChanged()
                  }
                }
                .onEnded { _ in hovered = nil })
        }
      }
      .accessibilityLabel("Price chart, \(timeframe)")
    }
  }
  private var timeline: some View {
    section("Timeline") {
      ForEach(Array(trades.prefix(6).enumerated()), id: \.offset) { _, trade in
        HStack {
          Pill(text: trade.kind == "buy" ? "BUY" : "SELL", color: trade.kind == "buy" ? Palette.greenText : Palette.red)
          Text(Fmt.short(trade.wallet ?? "")).font(.caption.monospaced()).foregroundStyle(.secondary)
          Spacer()
          VStack(alignment: .trailing) {
            Text(Fmt.usd(trade.valueUsd ?? 0)).font(.subheadline.monospaced().weight(.semibold))
            Text(Fmt.since(trade.at) + " ago").font(.ui(.caption2)).foregroundStyle(.secondary)
          }
        }.padding(.horizontal, 14).padding(.vertical, 10)
          .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 16))
      }
    }
  }
  private func stats(_ token: Market.Detail) -> some View {
    section("Liquidity & order flow") {
      HStack(spacing: 8) {
        Tile(label: "Liquidity", value: Fmt.usd(token.liquidityUsd))
        Tile(label: "1h Volume", value: Fmt.usd(token.volume1hUsd))
      }
      if let buys = token.buys1h, let sells = token.sells1h, buys + sells > 0 {
        let share = (buys / (buys + sells) * 100).rounded()
        TugOfWar(leftPct: share, left: "\(Int(buys)) buys (\(Int(share))%)", right: "\(Int(sells)) sells")
          .padding(12).background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 16))
      }
    }
  }
  private func audit(_ token: Market.Detail) -> some View {
    let risk = Risk.level(nil, score: token.riskScore)
    let mint = Risk.auth(token.mintAuthority)
    let freeze = Risk.auth(token.freezeAuthority)
    let honeypot: (String, Color) =
      token.honeypot == "no"
      ? ("Not flagged", Palette.greenText) : token.honeypot == "yes" ? ("Flagged", Palette.red) : ("Unknown", Palette.amberText)
    return section("Security audit", trailing: Pill(text: "\(risk.label) · \(Int(token.riskScore))/100", color: risk.color)) {
      ProgressView(value: max(6, token.riskScore), total: 100).tint(risk.color)
      Grid(horizontalSpacing: 8, verticalSpacing: 8) {
        GridRow {
          Tile(label: "Mint authority", value: mint.0, color: mint.1)
          Tile(label: "Freeze authority", value: freeze.0, color: freeze.1)
        }
        GridRow {
          Tile(label: "Honeypot", value: honeypot.0, color: honeypot.1)
          Tile(
            label: "Dev holding", value: token.devHoldingPct.map { String(format: "%.1f%%", $0) } ?? "n/a",
            color: token.devHoldingPct == nil ? .primary : Risk.share(token.devHoldingPct, bad: 10, warn: 3))
        }
        GridRow {
          Tile(
            label: "Top 10 share", value: token.top10Pct.map { String(format: "%.1f%%", $0) } ?? "Unreported",
            color: Risk.share(token.top10Pct, bad: 50, warn: 30))
          Tile(
            label: "Trust score", value: token.trustScore.map { "\(Int($0.rounded()))/100" } ?? "n/a",
            color: token.trustScore.map { $0 >= 70 ? Palette.greenText : $0 >= 40 ? Palette.amberText : Palette.red }
              ?? .primary)
        }
      }
      if !token.socials.isEmpty {
        HStack {
          ForEach(token.socials, id: \.label) { social in
            Link(destination: social.url) {
              Label(social.label, systemImage: "arrow.up.right").font(.ui(.caption).bold())
            }.buttonStyle(.bordered).buttonBorderShape(.capsule)
          }
        }
      }
    }
  }
  private var holderList: some View {
    section("Top holders") {
      GeometryReader { geo in
        HStack(spacing: 0) {
          ForEach(Array(holders.prefix(5).enumerated()), id: \.offset) { index, holder in
            Rectangle().fill(Palette.alloc[index % 6])
              .frame(width: geo.size.width * min(1, max(0.02, holder.percentage / 100)))
          }
          Spacer(minLength: 0)
        }.background(Color(.tertiarySystemFill)).clipShape(Capsule())
      }.frame(height: 10)
      ForEach(Array(holders.prefix(6).enumerated()), id: \.offset) { index, holder in
        HStack {
          Circle().fill(index < 5 ? Palette.alloc[index % 6] : .gray).frame(width: 8, height: 8)
          Text(holder.label ?? Fmt.short(holder.address, 5)).font(.ui(.subheadline)).lineLimit(1)
          Spacer()
          VStack(alignment: .trailing) {
            Text(String(format: "%.2f%%", holder.percentage)).font(.subheadline.monospaced().bold())
            if let value = holder.valueUsd, value > 0 {
              Text(Fmt.usd(value)).font(.caption2.monospaced()).foregroundStyle(.secondary)
            }
          }
        }.padding(.horizontal, 14).padding(.vertical, 10)
          .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 16))
      }
    }
  }
  private func section<C: View>(_ title: String, @ViewBuilder _ content: () -> C) -> some View {
    section(title, trailing: EmptyView(), content)
  }
  private func section<T: View, C: View>(
    _ title: String, trailing: T, @ViewBuilder _ content: () -> C
  ) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        Text(title).font(.ui(.headline))
        Spacer()
        trailing
      }
      content()
    }.padding(16).background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 26))
  }
  private var dock: some View {
    let value = position * (detail?.priceUsd ?? 0)
    return VStack(spacing: 10) {
      HStack(spacing: 10) {
        TokenAvatar(image: detail?.image, symbol: symbol, size: 32)
        VStack(alignment: .leading) {
          Text(symbol + " Position").font(.ui(.subheadline).bold())
          Text(position > 0 ? "\(Fmt.amount(position)) \(symbol)" : "Balance $0.00").font(.ui(.caption))
            .foregroundStyle(.secondary)
        }
        Spacer()
        Text(value > 0 ? Fmt.usd(value) : "$0.00").font(.subheadline.monospaced().bold())
        if position > 0 {
          NavigationLink("Sell", value: Destination.transaction(.swap(ref.mint, symbol, side: "sell")))
            .buttonStyle(.bordered).buttonBorderShape(.capsule)
        }
      }
      NavigationLink(value: Destination.transaction(.swap(ref.mint, symbol))) {
        Text("Buy").font(.ui(.headline)).frame(maxWidth: .infinity).padding(.vertical, 6)
      }.buttonStyle(.glassProminent)
    }.padding(14).glassEffect(in: .rect(cornerRadius: 28)).padding(.horizontal, 14).padding(.bottom, 4)
  }
}
