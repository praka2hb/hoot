import Charts
import SwiftUI

// Live data widgets a bot attaches to an answer, built by the backend from the tools it called. Every tap either
// opens a token page or sends a follow-up question; nothing here can move funds.

struct TokenRef: Hashable {
  var mint: String
  var symbol: String
  var pool: String?
  var botID: String?
}

/** Decodes a JSON array leniently and treats a missing key as an empty list. */
@propertyWrapper struct Lossy<T: Codable>: Codable {
  var wrappedValue: [T]
  init(wrappedValue: [T] = []) { self.wrappedValue = wrappedValue }
  init(from decoder: Decoder) throws { wrappedValue = try LossyList<T>(from: decoder).items }
  func encode(to encoder: Encoder) throws { try wrappedValue.encode(to: encoder) }
}
extension KeyedDecodingContainer {
  func decode<T>(_ type: Lossy<T>.Type, forKey key: Key) throws -> Lossy<T> {
    (try? decodeIfPresent(type, forKey: key)) ?? Lossy()
  }
}

struct TokenItem: Codable, Hashable {
  var mint: String
  var symbol: String
  var name: String?
  var image: String?
  var pool: String?
  var dex: String?
  var ageMinutes: Double?
  var priceUsd: Double?
  var change1hPct: Double?
  var change24hPct: Double?
  var liquidityUsd: Double?
  var volume1hUsd: Double?
  var volume24hUsd: Double?
  var fdvUsd: Double?
  var buys1h: Double?
  var sells1h: Double?
  var verified: Bool?
  var mintAuthorityDisabled: Bool?
  var freezeAuthorityDisabled: Bool?
}
struct HolderItem: Codable, Hashable {
  var address: String
  var label: String?
  var percentage: Double
  var valueUsd: Double?
}
struct TokensCard: Codable {
  var title: String?
  @Lossy var items: [TokenItem]
}
struct AuditCard: Codable {
  var mint: String
  var symbol: String
  var name: String?
  var image: String?
  var pool: String?
  var priceUsd: Double?
  var liquidityUsd: Double?
  var fdvUsd: Double?
  var marketCapUsd: Double?
  var volume24hUsd: Double?
  var holders: Double?
  var top10Pct: Double?
  var devHoldingPct: Double?
  var mintAuth: String?
  var freezeAuth: String?
  var honeypot: String?
  var trustScore: Double?
  var verified: Bool?
  var riskScore: Double?
  var riskLevel: String?
  @Lossy var topHolders: [HolderItem]
}
struct WalletCard: Codable {
  struct Holding: Codable {
    var mint: String
    var symbol: String
    var amount: Double?
    var valueUsd: Double?
  }
  var wallet: String
  var totalUsd: Double?
  var solAmount: Double?
  var solUsd: Double?
  @Lossy var holdings: [Holding]
}
struct ActivityCard: Codable {
  struct Event: Codable {
    var at: String?
    var type: String?
    var `protocol`: String?
    var description: String
    var failed: Bool?
    var signature: String
  }
  var wallet: String
  @Lossy var items: [Event]
}
struct QuoteCard: Codable {
  var inputMint: String
  var inputSymbol: String?
  var inputAmount: Double
  var outputMint: String
  var outputSymbol: String?
  var outputAmount: Double
  var priceImpactPct: Double?
  @Lossy var route: [String]
}
struct PositionItem: Codable {
  var asset: String
  var direction: String?
  var returnPct: Double?
  var entry: Double?
  var currentPrice: Double?
  var since: String?
}
struct TradersCard: Codable {
  struct Trader: Codable {
    var name: String
    var winRatePct: Double?
    var avgReturnPct: Double?
    var sharpe: Double?
    var positions: Double?
    var confidence: String?
    var bias: String?
    @Lossy var openPositions: [PositionItem]
  }
  var title: String?
  @Lossy var items: [Trader]
}
struct StocksCard: Codable {
  struct Stock: Codable {
    var symbol: String
    var name: String?
    var priceUsd: Double?
    var change24hPct: Double?
    var volume24hUsd: Double?
  }
  @Lossy var items: [Stock]
}
struct HoldersCard: Codable {
  var mint: String
  var top5Pct: Double?
  var top10Pct: Double?
  @Lossy var items: [HolderItem]
}
struct TradesCard: Codable {
  struct Trade: Codable {
    var at: String?
    var kind: String
    var valueUsd: Double?
    var wallet: String?
  }
  var pool: String
  var buyCount: Double?
  var sellCount: Double?
  var buyVolumeUsd: Double?
  var sellVolumeUsd: Double?
  @Lossy var items: [Trade]
}
struct TraderProfileCard: Codable {
  struct Window: Codable {
    var window: String
    var winRatePct: Double?
    var avgReturnPct: Double?
    var sharpe: Double?
    var positions: Double?
    var confidence: String?
  }
  var name: String
  var audience: Double?
  var bias: String?
  var profileUrl: String?
  @Lossy var windows: [Window]
  @Lossy var openPositions: [PositionItem]
}
struct CallsCard: Codable {
  struct Call: Codable {
    struct Pick: Codable {
      var asset: String
      var direction: String?
      var price: Double?
      var type: String?
    }
    var trader: String
    var at: String?
    var post: String?
    var url: String?
    @Lossy var calls: [Pick]
  }
  var title: String?
  @Lossy var items: [Call]
}
struct PositioningCard: Codable {
  var asset: String
  var symbol: String?
  var longPct: Double?
  var shortPct: Double?
  var longCount: Double?
  var shortCount: Double?
  var bias: String?
  @Lossy var topLong: [String]
  @Lossy var topShort: [String]
}
struct ThesesCard: Codable {
  struct Thesis: Codable {
    var side: String?
    var title: String
    var statement: String?
    var backers: Double?
  }
  var asset: String
  @Lossy var items: [Thesis]
}
struct SignalsCard: Codable {
  struct Signal: Codable {
    struct Metric: Codable {
      var label: String
      var value: String
    }
    var asset: String
    var symbol: String?
    var direction: String?
    @Lossy var metrics: [Metric]
  }
  var view: String?
  var title: String?
  @Lossy var items: [Signal]
}

enum BotCard: Codable {
  case tokens(TokensCard), audit(AuditCard), holders(HoldersCard), trades(TradesCard)
  case wallet(WalletCard), activity(ActivityCard), quote(QuoteCard), traders(TradersCard)
  case traderProfile(TraderProfileCard), calls(CallsCard), positioning(PositioningCard)
  case theses(ThesesCard), signals(SignalsCard), stocks(StocksCard)

  private enum Keys: String, CodingKey { case type }
  init(from decoder: Decoder) throws {
    let type = try decoder.container(keyedBy: Keys.self).decode(String.self, forKey: .type)
    switch type {
    case "tokens":
      var card = try TokensCard(from: decoder)
      card.items = card.items.filter { Base58.address($0.mint) }
      guard !card.items.isEmpty else { throw HootError("Empty card") }
      self = .tokens(card)
    case "audit":
      let card = try AuditCard(from: decoder)
      guard Base58.address(card.mint) else { throw HootError("Bad mint") }
      self = .audit(card)
    case "holders": self = .holders(try Self.nonEmpty(HoldersCard(from: decoder), \.items.count))
    case "trades": self = .trades(try Self.nonEmpty(TradesCard(from: decoder), \.items.count))
    case "wallet": self = .wallet(try WalletCard(from: decoder))
    case "activity": self = .activity(try Self.nonEmpty(ActivityCard(from: decoder), \.items.count))
    case "quote": self = .quote(try QuoteCard(from: decoder))
    case "traders": self = .traders(try Self.nonEmpty(TradersCard(from: decoder), \.items.count))
    case "trader_profile": self = .traderProfile(try TraderProfileCard(from: decoder))
    case "calls": self = .calls(try Self.nonEmpty(CallsCard(from: decoder), \.items.count))
    case "positioning": self = .positioning(try PositioningCard(from: decoder))
    case "theses": self = .theses(try Self.nonEmpty(ThesesCard(from: decoder), \.items.count))
    case "signals": self = .signals(try Self.nonEmpty(SignalsCard(from: decoder), \.items.count))
    case "stocks": self = .stocks(try Self.nonEmpty(StocksCard(from: decoder), \.items.count))
    default: throw HootError("Unknown card")
    }
  }
  private static func nonEmpty<T>(_ card: T, _ count: KeyPath<T, Int>) throws -> T {
    guard card[keyPath: count] > 0 else { throw HootError("Empty card") }
    return card
  }
  func encode(to encoder: Encoder) throws {
    let (type, card): (String, Encodable) =
      switch self {
      case .tokens(let c): ("tokens", c)
      case .audit(let c): ("audit", c)
      case .holders(let c): ("holders", c)
      case .trades(let c): ("trades", c)
      case .wallet(let c): ("wallet", c)
      case .activity(let c): ("activity", c)
      case .quote(let c): ("quote", c)
      case .traders(let c): ("traders", c)
      case .traderProfile(let c): ("trader_profile", c)
      case .calls(let c): ("calls", c)
      case .positioning(let c): ("positioning", c)
      case .theses(let c): ("theses", c)
      case .signals(let c): ("signals", c)
      case .stocks(let c): ("stocks", c)
      }
    try card.encode(to: encoder)
    var c = encoder.container(keyedBy: Keys.self)
    try c.encode(type, forKey: .type)
  }
}

// MARK: - Formatting

enum Fmt {
  static func usd(_ value: Double) -> String {
    let abs = Swift.abs(value)
    if abs >= 1e9 { return "$" + String(format: "%.2fB", value / 1e9) }
    if abs >= 1e6 { return "$" + String(format: "%.2fM", value / 1e6) }
    if abs >= 1e3 { return "$" + String(format: "%.1fK", value / 1e3) }
    if abs >= 1 { return "$" + String(format: "%.2f", value) }
    if abs == 0 { return "$0" }
    // Tiny prices keep three significant digits without scientific notation: $0.00000189.
    let zeros = max(0, Int(-log10(abs).rounded(.down)))
    return (value < 0 ? "-$" : "$") + String(format: "%.\(min(12, zeros + 2))f", abs)
  }
  static func pct(_ value: Double, digits: Int = 1) -> String {
    (value > 0 ? "+" : "") + String(format: "%.\(digits)f%%", value)
  }
  static func amount(_ value: Double) -> String {
    let abs = Swift.abs(value)
    if abs >= 1e6 { return String(format: "%.2fM", value / 1e6) }
    if abs >= 1e3 { return String(format: "%.1fK", value / 1e3) }
    return String(format: abs >= 1 ? "%.2f" : "%.4f", value)
  }
  static func age(_ minutes: Double) -> String {
    if minutes < 60 { return "\(Int(minutes.rounded()))m" }
    if minutes < 1440 { return String(format: "%.1fh", minutes / 60) }
    return "\(Int((minutes / 1440).rounded()))d"
  }
  static func compact(_ n: Double) -> String {
    if n >= 1e9 { return String(format: "%.1fB", n / 1e9) }
    if n >= 1e6 { return String(format: "%.1fM", n / 1e6) }
    if n >= 1e3 { return String(format: "%.1fK", n / 1e3) }
    return String(Int(n.rounded()))
  }
  static func short(_ address: String, _ size: Int = 4) -> String {
    address.count > size * 2 + 1 ? address.prefix(size) + "…" + address.suffix(size) : address
  }
  /** "45s", "12m", "3h", "2d" since an ISO date. */
  static func since(_ iso: String?, now: Date = .now) -> String {
    guard let iso, let date = parseDate(iso) else { return "" }
    let sec = max(0, Int(now.timeIntervalSince(date)))
    if sec < 60 { return "\(sec)s" }
    if sec < 3600 { return "\(sec / 60)m" }
    if sec < 86400 { return "\(sec / 3600)h" }
    return "\(sec / 86400)d"
  }
  static func parseDate(_ iso: String) -> Date? {
    let full = ISO8601DateFormatter()
    full.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return full.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
  }
}

extension Color {
  init(hex: UInt32) {
    self.init(
      red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255,
      blue: Double(hex & 255) / 255)
  }
}
enum Palette {
  static let green = Color(hex: 0x10B981)
  static let greenText = Color(hex: 0x059669)
  static let red = Color(hex: 0xEF4444)
  static let amber = Color(hex: 0xF59E0B)
  static let amberText = Color(hex: 0xD97706)
  static let blue = Color(hex: 0x3B82F6)
  static let purple = Color(hex: 0x8B5CF6)
  static let alloc = [blue, green, purple, amber, Color(hex: 0xEC4899), Color(hex: 0x14B8A6)]
  static func tone(_ value: Double) -> Color { value >= 0 ? greenText : red }
}

// MARK: - Shared pieces

struct Pill: View {
  var text: String
  var color: Color
  var body: some View {
    Text(text).font(.system(size: 10, weight: .heavy)).foregroundStyle(color)
      .padding(.horizontal, 8).padding(.vertical, 3).background(color.opacity(0.14), in: Capsule())
  }
}

struct PctBadge: View {
  var value: Double
  var label: String?
  var body: some View {
    Text(Fmt.pct(value) + (label.map { " " + $0 } ?? "")).font(.system(size: 11, weight: .bold))
      .foregroundStyle(Palette.tone(value)).padding(.horizontal, 8).padding(.vertical, 2.5)
      .background((value >= 0 ? Palette.green : Palette.red).opacity(0.14), in: Capsule())
  }
}

struct MetricChip: View {
  var label: String
  var value: String
  var body: some View {
    HStack(spacing: 4) {
      Text(label).foregroundStyle(.secondary)
      Text(value).monospaced().fontWeight(.semibold)
    }.font(.system(size: 11)).padding(.horizontal, 8).padding(.vertical, 4)
      .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 8))
  }
}

/** Green against red share, e.g. buys against sells. */
struct TugOfWar: View {
  var leftPct: Double
  var left: String
  var right: String
  var body: some View {
    VStack(spacing: 6) {
      GeometryReader { geo in
        Capsule().fill(Palette.red).overlay(alignment: .leading) {
          Rectangle().fill(Palette.green)
            .frame(width: geo.size.width * min(0.96, max(0.04, leftPct / 100)))
        }.clipShape(Capsule())
      }.frame(height: 8)
      HStack {
        Text(left).foregroundStyle(Palette.greenText)
        Spacer()
        Text(right).foregroundStyle(Palette.red)
      }.font(.system(size: 11, weight: .bold))
    }.accessibilityElement(children: .combine)
  }
}

struct ScoreRing: View {
  var score: Double
  var color: Color
  var size: CGFloat = 56
  var body: some View {
    let value = min(100, max(0, score.rounded()))
    ZStack {
      Circle().stroke(.primary.opacity(0.08), lineWidth: 5.5)
      Circle().trim(from: 0, to: value / 100)
        .stroke(color, style: StrokeStyle(lineWidth: 5.5, lineCap: .round)).rotationEffect(.degrees(-90))
      Text("\(Int(value))").font(.system(size: 15, weight: .heavy)).foregroundStyle(color)
    }.frame(width: size, height: size).accessibilityLabel("Risk score \(Int(value)) of 100")
  }
}

struct DonutRing: View {
  struct Slice: Identifiable {
    var id: Int
    var value: Double
    var color: Color
  }
  var slices: [Slice]
  var title: String
  var subtitle: String?
  var size: CGFloat = 78
  var body: some View {
    Chart(slices) { slice in
      SectorMark(angle: .value("Share", slice.value), innerRadius: .ratio(0.78), angularInset: 1)
        .foregroundStyle(slice.color)
    }
    .chartLegend(.hidden)
    .overlay {
      VStack(spacing: 0) {
        Text(title).font(.caption.monospaced().weight(.heavy))
        if let subtitle {
          Text(subtitle.uppercased()).font(.system(size: 8, weight: .semibold)).foregroundStyle(
            .secondary)
        }
      }
    }
    .frame(width: size, height: size).accessibilityHidden(true)
  }
}

struct TokenAvatar: View {
  var image: String?
  var symbol: String
  var size: CGFloat = 40
  var body: some View {
    ZStack {
      Circle().fill(Color(.tertiarySystemFill))
      Text(symbol.prefix(2).uppercased()).font(.system(size: size * 0.3, weight: .bold))
        .foregroundStyle(.secondary)
      if let image, let url = URL(string: image), image.hasPrefix("https://") {
        AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { Color.clear }
      }
    }.frame(width: size, height: size).clipShape(Circle()).accessibilityHidden(true)
  }
}

struct Tile: View {
  var label: String
  var value: String
  var color: Color = .primary
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(label).font(.ui(.caption2)).foregroundStyle(.secondary)
      Text(value).font(.ui(.footnote).bold()).foregroundStyle(color)
    }.frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 12).padding(.vertical, 10)
      .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 16))
  }
}

/** A full-width or compact button inside a card. */
struct CardButton: View {
  var title: String
  var icon: String?
  var prominent = false
  var tint: Color = Palette.blue
  var action: () -> Void
  var body: some View {
    Button(action: action) {
      HStack(spacing: 6) {
        if let icon { Image(systemName: icon).foregroundStyle(prominent ? Color.white : tint) }
        Text(title).fontWeight(.bold)
      }.font(.ui(.caption)).frame(maxWidth: .infinity).padding(.vertical, 10).padding(.horizontal, 12)
        .foregroundStyle(prominent ? Color(.systemBackground) : .primary)
        .background(
          prominent ? AnyShapeStyle(.primary) : AnyShapeStyle(Color(.tertiarySystemFill)),
          in: Capsule())
    }.buttonStyle(.plain)
  }
}

enum Risk {
  static func auth(_ value: String?) -> (String, Color) {
    value == "no"
      ? ("Revoked", Palette.greenText) : value == "yes" ? ("Enabled", Palette.red) : ("Unknown", Palette.amberText)
  }
  static func level(_ level: String?, score: Double) -> (label: String, color: Color) {
    let level = level ?? (score >= 60 ? "high" : score >= 30 ? "medium" : "low")
    return level == "high"
      ? ("High Risk", Palette.red) : level == "medium" ? ("Caution", Palette.amber) : ("Low Risk", Palette.green)
  }
  static func share(_ pct: Double?, bad: Double, warn: Double) -> Color {
    guard let pct else { return Palette.amberText }
    return pct > bad ? Palette.red : pct > warn ? Palette.amberText : Palette.greenText
  }
}

// MARK: - Editorial pieces

/**
 * A card in a reply reads like an editorial list: a plain heading, then rows with a picture on
 * the left, a numbered title, one line that matters and a quiet meta line, split by hairlines.
 */
struct CardShell<Content: View>: View {
  var title: String
  var right: Text?
  @ViewBuilder var content: Content
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(title).font(.ui(size: 20, weight: .semibold, relativeTo: .title3))
          .foregroundStyle(Theme.accent).accessibilityAddTraits(.isHeader)
        Spacer(minLength: 4)
        if let right { right.font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted) }
      }.padding(.bottom, 4)
      content
    }
    .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 8)
  }
}

/** The picture at the start of a row: a logo, an owl, or a tinted monogram or symbol. */
struct Thumb: View {
  enum Kind {
    case image(String?, String)
    case monogram(String, Color)
    case icon(String, Color)
    case owl(Avatar)
  }
  var kind: Kind
  var size: CGFloat = 64
  var body: some View {
    let shape = RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)
    ZStack {
      switch kind {
      case .image(let url, let symbol):
        shape.fill(Theme.fill)
        Text(symbol.prefix(2).uppercased()).font(.ui(size: size * 0.3, weight: .bold)).foregroundStyle(Theme.muted)
        if let url, url.hasPrefix("https://"), let link = URL(string: url) {
          AsyncImage(url: link) { $0.resizable().scaledToFill() } placeholder: { Color.clear }
        }
      case .monogram(let text, let tint):
        shape.fill(
          LinearGradient(
            colors: [tint.opacity(0.22), tint.opacity(0.1)], startPoint: .topLeading, endPoint: .bottomTrailing))
        Text(text.prefix(2).uppercased()).font(.ui(size: size * 0.32, weight: .bold)).foregroundStyle(tint)
      case .icon(let name, let tint):
        shape.fill(tint.opacity(0.13))
        Image(systemName: name).font(.system(size: size * 0.34, weight: .semibold)).foregroundStyle(tint)
      case .owl(let avatar):
        shape.fill(avatar.tint.opacity(0.14))
        OwlAvatar(avatar: avatar, size: size * 0.78)
      }
    }
    .frame(width: size, height: size).clipShape(shape).accessibilityHidden(true)
  }
}

/** One row: picture, "1. Title" (dotted when it opens something), a line, and a quiet meta line. */
struct EditorialRow<Accessory: View>: View {
  var index: Int?
  var thumb: Thumb?
  var title: String
  var line: Text?
  var meta: Text?
  var lineLimit = 2
  var action: (() -> Void)?
  @ViewBuilder var accessory: Accessory
  var body: some View {
    Button {
      action?()
    } label: {
      HStack(alignment: .top, spacing: 14) {
        if let thumb { thumb }
        VStack(alignment: .leading, spacing: 4) {
          HStack(alignment: .firstTextBaseline, spacing: 5) {
            (Text(index.map { "\($0). " } ?? "")
              + Text(title).underline(action != nil, pattern: .dot, color: Theme.muted.opacity(0.7)))
              .font(.ui(size: 17, weight: .semibold, relativeTo: .headline)).foregroundStyle(Theme.accent)
              .lineLimit(1)
            accessory
          }
          if let line {
            line.font(.ui(size: 15, relativeTo: .subheadline)).foregroundStyle(Theme.accent)
              .lineLimit(lineLimit).multilineTextAlignment(.leading).lineSpacing(2)
          }
          if let meta {
            meta.font(.ui(size: 14, relativeTo: .footnote)).foregroundStyle(Theme.muted).lineLimit(2)
              .multilineTextAlignment(.leading)
          }
        }
        .padding(.top, thumb == nil ? 0 : 2)
        Spacer(minLength: 0)
      }
      .padding(.vertical, 14).contentShape(Rectangle())
    }
    .buttonStyle(PressStyle()).disabled(action == nil)
    .accessibilityElement(children: .combine)
  }
}

extension EditorialRow where Accessory == EmptyView {
  init(
    index: Int? = nil, thumb: Thumb? = nil, title: String, line: Text? = nil, meta: Text? = nil,
    lineLimit: Int = 2, action: (() -> Void)? = nil
  ) {
    self.init(
      index: index, thumb: thumb, title: title, line: line, meta: meta, lineLimit: lineLimit, action: action
    ) { EmptyView() }
  }
}

/** Rows split by hairlines, none after the last. */
struct RowList<Item, Row: View>: View {
  var items: [Item]
  @ViewBuilder var row: (Int, Item) -> Row
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(items.enumerated()), id: \.offset) { index, item in
        row(index, item)
        if index < items.count - 1 { Divider().overlay(Theme.border) }
      }
    }
  }
}

/** A label and its value on one line, for the few facts a card needs. */
struct FactList: View {
  var rows: [(String, Text)]
  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
        HStack(alignment: .firstTextBaseline) {
          Text(row.0).font(.ui(size: 15, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
          Spacer(minLength: 12)
          row.1.font(.ui(size: 15, weight: .medium, relativeTo: .subheadline)).foregroundStyle(Theme.accent)
            .multilineTextAlignment(.trailing).lineLimit(2)
        }
        .padding(.vertical, 11).accessibilityElement(children: .combine)
        if index < rows.count - 1 { Divider().overlay(Theme.border) }
      }
    }
  }
}

/** A thin two-sided bar, such as buys against sells, with its two labels under it. */
struct SplitBar: View {
  var leftPct: Double
  var left: String
  var right: String
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      GeometryReader { geo in
        HStack(spacing: 3) {
          Capsule().fill(Palette.green).frame(width: max(4, (geo.size.width - 3) * min(1, max(0, leftPct / 100))))
          Capsule().fill(Palette.red)
        }
      }.frame(height: 5)
      HStack {
        Text(left)
        Spacer()
        Text(right)
      }.font(.ui(size: 13, relativeTo: .footnote)).foregroundStyle(Theme.muted)
    }
    .padding(.vertical, 8).accessibilityElement(children: .combine)
  }
}

/** Small actions under a card: quiet pills, the main one filled. */
struct ChipAction: Identifiable {
  var id: String { title }
  var title: String
  var icon: String?
  var prominent = false
  var run: () -> Void
}
struct ChipRow: View {
  var actions: [ChipAction]
  var body: some View {
    FlowRow(spacing: 8) {
      ForEach(actions) { action in
        Button(action: action.run) {
          HStack(spacing: 6) {
            if let icon = action.icon { Image(systemName: icon).font(.system(size: 12, weight: .semibold)) }
            Text(action.title)
          }
          .font(.ui(size: 14, weight: .semibold, relativeTo: .subheadline))
          .foregroundStyle(action.prominent ? Theme.onAccent : Theme.accent)
          .padding(.horizontal, 14).padding(.vertical, 9)
          .background(action.prominent ? Theme.accent : Theme.fill, in: Capsule())
        }.buttonStyle(PressStyle())
      }
    }.padding(.top, 10)
  }
}

private func tone(_ text: String, _ color: Color) -> Text { Text(text).foregroundStyle(color) }
private func joined(_ parts: [Text?], _ separator: String = " · ") -> Text? {
  let parts = parts.compactMap { $0 }
  guard var result = parts.first else { return nil }
  for part in parts.dropFirst() { result = result + Text(separator) + part }
  return result
}
private func plain(_ parts: [String?]) -> Text? {
  joined(parts.compactMap { $0.flatMap { $0.isEmpty ? nil : Text($0) } })
}
private func pctText(_ value: Double?) -> Text? {
  value.map { tone(Fmt.pct($0), Palette.tone($0)) }
}
/** "TRENDING ON SOLANA" or "trending on solana" reads as "Trending on Solana". */
func sentenceCase(_ title: String) -> String {
  guard title == title.uppercased() || title == title.lowercased() else { return title }
  let lower = title.lowercased().replacingOccurrences(of: "solana", with: "Solana")
    .replacingOccurrences(of: "kol", with: "KOL")
  return lower.prefix(1).uppercased() + lower.dropFirst()
}
private func directionColor(_ direction: String?) -> Color {
  let d = (direction ?? "").lowercased()
  if d.contains("short") || d.contains("bear") || d.contains("fade") { return Palette.red }
  if d.contains("long") || d.contains("bull") { return Palette.greenText }
  return Palette.blue
}
private func dexName(_ dex: String?) -> String? {
  dex.map { $0.replacingOccurrences(of: "_", with: " ").replacingOccurrences(of: "-", with: " ").capitalized }
}

// MARK: - Cards

struct BotCards: View {
  var cards: [BotCard]
  var botID: String?
  var onAction: (AgentAction) -> Void
  var onToken: (TokenRef) -> Void
  var body: some View {
    VStack(alignment: .leading, spacing: 18) {
      ForEach(Array(cards.enumerated()), id: \.offset) { _, card in
        cardView(card)
      }
    }
  }
  @ViewBuilder private func cardView(_ card: BotCard) -> some View {
    switch card {
    case .tokens(let c): TokensCardView(card: c, onAction: onAction, onToken: open)
    case .audit(let c): AuditCardView(card: c, onAction: onAction, onToken: open)
    case .holders(let c): HoldersCardView(card: c, onAction: onAction, onToken: open)
    case .trades(let c): TradesCardView(card: c, onAction: onAction)
    case .wallet(let c): WalletCardView(card: c, onAction: onAction, onToken: open)
    case .activity(let c): ActivityCardView(card: c, onAction: onAction)
    case .quote(let c): QuoteCardView(card: c, onAction: onAction)
    case .traders(let c): TradersCardView(card: c, onAction: onAction)
    case .traderProfile(let c): TraderProfileCardView(card: c, onAction: onAction)
    case .calls(let c): CallsCardView(card: c, onAction: onAction)
    case .positioning(let c): PositioningCardView(card: c, onAction: onAction)
    case .theses(let c): ThesesCardView(card: c, onAction: onAction)
    case .signals(let c): SignalsCardView(card: c, onAction: onAction)
    case .stocks(let c): StocksCardView(card: c, onAction: onAction)
    }
  }
  private func open(_ ref: TokenRef) {
    var ref = ref
    ref.botID = botID
    onToken(ref)
  }
}

extension BotCard {
  /** Words that tie this card to the sentence of the reply that talks about it. */
  var keywords: [String] {
    switch self {
    case .tokens(let c): c.items.flatMap { [$0.symbol, $0.name ?? ""] }
    case .audit(let c): [c.symbol, c.name ?? "", "audit", "rug", "mint authority"]
    case .holders: ["holder", "whale", "top 10", "concentrat"]
    case .trades: ["trades", "buys", "sells", "orderflow", "order flow"]
    case .wallet(let c): [String(c.wallet.prefix(4)), "portfolio", "holding", "balance"]
    case .activity(let c): [String(c.wallet.prefix(4)), "transaction", "activity", "swapped"]
    case .quote(let c): [c.inputSymbol ?? "", c.outputSymbol ?? "", "quote", "route"]
    case .traders(let c): c.items.map(\.name) + ["trader", "leaderboard"]
    case .traderProfile(let c): [c.name]
    case .calls(let c): c.items.map(\.trader) + ["call"]
    case .positioning(let c): [c.symbol ?? c.asset, "long", "short", "positioning"]
    case .theses(let c): [c.asset, "bull", "bear", "thesis"]
    case .signals(let c): c.items.map { $0.symbol ?? $0.asset } + ["signal", "smart money"]
    case .stocks(let c): c.items.map(\.symbol) + ["stock"]
    }
  }
}

struct TokensCardView: View {
  var card: TokensCard
  var onAction: (AgentAction) -> Void
  var onToken: (TokenRef) -> Void
  var body: some View {
    CardShell(title: sentenceCase(card.title ?? "Tokens")) {
      RowList(items: card.items) { index, item in row(index, item) }
    }
  }
  private func row(_ index: Int, _ item: TokenItem) -> some View {
    let ref = TokenRef(mint: item.mint, symbol: item.symbol, pool: item.pool)
    let volume = item.volume1hUsd ?? item.volume24hUsd
    return EditorialRow(
      index: index + 1, thumb: Thumb(kind: .image(item.image, item.symbol)), title: item.symbol,
      line: joined([item.priceUsd.map { Text(Fmt.usd($0)) }, pctText(item.change1hPct ?? item.change24hPct)], "  "),
      meta: joined([
        item.name.flatMap { $0.caseInsensitiveCompare(item.symbol) == .orderedSame ? nil : Text($0) },
        volume.map { Text(Fmt.usd($0) + " volume") },
        item.ageMinutes.map { Text(Fmt.age($0) + " old") },
        item.mintAuthorityDisabled == false ? tone("Mint live", Palette.red) : nil,
      ]),
      action: { onToken(ref) }
    ) {
      if item.verified == true {
        Image(systemName: "checkmark.seal.fill").font(.system(size: 12)).foregroundStyle(Palette.blue)
      }
    }
    .contextMenu {
      Button("Chart & audit", systemImage: "chart.xyaxis.line") { onToken(ref) }
      Button("Swap", systemImage: "arrow.left.arrow.right") { onAction(.swap(item.mint, item.symbol)) }
      Button("Set alert", systemImage: "bell") {
        onAction(.reply("Set a price alert for \(item.symbol) (\(item.mint))"))
      }
      Button("Copy address", systemImage: "doc.on.doc") { UIPasteboard.general.string = item.mint }
    }
  }
}

struct AuditCardView: View {
  var card: AuditCard
  var onAction: (AgentAction) -> Void
  var onToken: (TokenRef) -> Void
  var body: some View {
    let score = card.riskScore ?? 0
    let risk = Risk.level(card.riskLevel, score: score)
    let ref = TokenRef(mint: card.mint, symbol: card.symbol, pool: card.pool)
    let mint = Risk.auth(card.mintAuth)
    let freeze = Risk.auth(card.freezeAuth)
    let pct = { (value: Double?) in value.map { String(format: "%.1f%%", $0) } }
    CardShell(title: "Security audit") {
      EditorialRow(
        thumb: Thumb(kind: .image(card.image, card.symbol)), title: card.symbol,
        line: tone(risk.label, risk.color) + Text(" · \(Int(score.rounded()))/100 risk"),
        meta: plain([card.name, card.priceUsd.map(Fmt.usd), Fmt.short(card.mint)]),
        action: { onToken(ref) })
      Divider().overlay(Theme.border)
      FactList(
        rows: [
          ("Mint authority", tone(mint.0, mint.1)),
          ("Freeze authority", tone(freeze.0, freeze.1)),
          card.top10Pct.map { ("Top 10 holders", tone(pct($0) ?? "", Risk.share($0, bad: 50, warn: 30))) },
          card.devHoldingPct.map { ("Dev holding", tone(pct($0) ?? "", Risk.share($0, bad: 10, warn: 3))) },
          card.liquidityUsd.map { ("Liquidity", Text(Fmt.usd($0))) },
        ].compactMap { $0 })
      ChipRow(actions: [
        ChipAction(title: "Swap", icon: "arrow.left.arrow.right", prominent: true) {
          onAction(.swap(card.mint, card.symbol))
        },
        ChipAction(title: "Chart & holders", icon: "chart.xyaxis.line") { onToken(ref) },
        ChipAction(title: "Alert", icon: "bell") {
          onAction(.reply("Set a price or liquidity alert for \(card.symbol) (\(card.mint))"))
        },
      ])
    }
  }
}

struct HoldersCardView: View {
  var card: HoldersCard
  var onAction: (AgentAction) -> Void
  var onToken: (TokenRef) -> Void
  var body: some View {
    let top10 = card.top10Pct ?? 0
    let heavy = top10 >= 50
    let verdict = heavy ? "Whale heavy" : top10 >= 30 ? "Moderate" : "Well spread"
    let color = heavy ? Palette.red : top10 >= 30 ? Palette.amberText : Palette.greenText
    CardShell(title: "Top holders", right: tone(verdict, color)) {
      Text("The top 10 wallets hold \(String(format: "%.0f%%", top10)) of supply.")
        .font(.ui(size: 15, relativeTo: .subheadline)).foregroundStyle(Theme.muted).padding(.bottom, 2)
      RowList(items: Array(card.items.prefix(6))) { index, holder in
        EditorialRow(
          index: index + 1,
          thumb: Thumb(kind: .icon("person.fill", Palette.alloc[index % 6]), size: 48),
          title: holder.label ?? Fmt.short(holder.address, 5),
          line: Text(String(format: "%.2f%% of supply", holder.percentage)),
          meta: plain([holder.valueUsd.map(Fmt.usd), holder.label != nil ? Fmt.short(holder.address) : nil]),
          action: { onAction(.reply("Inspect wallet \(holder.address) holdings and recent trades")) })
      }
      ChipRow(actions: [
        ChipAction(title: "Chart & all holders", icon: "chart.xyaxis.line") {
          onToken(TokenRef(mint: card.mint, symbol: Fmt.short(card.mint, 3)))
        }
      ])
    }
  }
}

struct TradesCardView: View {
  var card: TradesCard
  var onAction: (AgentAction) -> Void
  var body: some View {
    let buyVol = card.buyVolumeUsd ?? 0
    let sellVol = card.sellVolumeUsd ?? 0
    let total = buyVol + sellVol
    CardShell(title: "Recent trades", right: Text("\(Int((card.buyCount ?? 0) + (card.sellCount ?? 0))) swaps")) {
      if total > 0 {
        SplitBar(
          leftPct: buyVol / total * 100, left: "Buys " + Fmt.usd(buyVol), right: "Sells " + Fmt.usd(sellVol))
      }
      TimelineView(.periodic(from: .now, by: 30)) { context in
        RowList(items: Array(card.items.prefix(6))) { _, trade in
          let buy = trade.kind == "buy"
          EditorialRow(
            thumb: Thumb(
              kind: .icon(buy ? "arrow.up.right" : "arrow.down.right", buy ? Palette.greenText : Palette.red),
              size: 40),
            title: (buy ? "Buy " : "Sell ") + (trade.valueUsd.map(Fmt.usd) ?? ""),
            meta: plain([
              trade.wallet.map { Fmt.short($0) }, Fmt.since(trade.at, now: context.date).isEmpty ? nil : Fmt.since(trade.at, now: context.date) + " ago",
            ]),
            action: trade.wallet.map { wallet in
              { onAction(.reply("Check wallet \(wallet) holdings and recent activity")) }
            })
        }
      }
    }
  }
}

struct WalletCardView: View {
  var card: WalletCard
  var onAction: (AgentAction) -> Void
  var onToken: (TokenRef) -> Void
  @Environment(\.openURL) private var openURL
  var body: some View {
    let total = card.totalUsd ?? 0
    CardShell(title: "Wallet portfolio", right: Text(Fmt.short(card.wallet))) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(Fmt.usd(total)).font(.ui(size: 30, weight: .bold, relativeTo: .title)).foregroundStyle(Theme.accent)
        Text("across \(card.holdings.count) \(card.holdings.count == 1 ? "asset" : "assets")")
          .font(.ui(size: 15, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
      }.padding(.bottom, 2)
      RowList(items: card.holdings) { index, holding in
        EditorialRow(
          thumb: Thumb(kind: .monogram(holding.symbol, Palette.alloc[index % 6]), size: 48),
          title: holding.symbol,
          line: holding.valueUsd.map { Text(Fmt.usd($0)) },
          meta: plain([
            Fmt.amount(holding.amount ?? 0) + " " + holding.symbol,
            total > 0 ? holding.valueUsd.map { String(format: "%.0f%% of wallet", $0 / total * 100) } : nil,
          ]),
          action: { onToken(TokenRef(mint: holding.mint, symbol: holding.symbol)) })
      }
      ChipRow(actions: [
        ChipAction(title: "Watch trades", icon: "bell", prominent: true) {
          onAction(.reply("Watch wallet \(card.wallet) for trades above 5 SOL"))
        },
        ChipAction(title: "Activity", icon: "clock") {
          onAction(.reply("Show recent transactions for wallet " + card.wallet))
        },
        ChipAction(title: "Solscan", icon: "arrow.up.right") {
          if let url = URL(string: "https://solscan.io/account/" + card.wallet) { openURL(url) }
        },
      ])
    }
  }
}

struct ActivityCardView: View {
  var card: ActivityCard
  var onAction: (AgentAction) -> Void
  @Environment(\.openURL) private var openURL
  var body: some View {
    CardShell(title: "Recent activity", right: Text(Fmt.short(card.wallet))) {
      RowList(items: card.items) { _, item in
        let failed = item.failed == true
        EditorialRow(
          thumb: Thumb(kind: .icon(icon(item.type), failed ? Palette.red : Palette.blue), size: 44),
          title: (item.type ?? "Transaction").capitalized,
          line: Text(item.description),
          meta: joined([
            item.protocol.map { Text($0) },
            Fmt.since(item.at).isEmpty ? nil : Text(Fmt.since(item.at) + " ago"),
            failed ? tone("Failed", Palette.red) : nil,
          ]),
          action: {
            if let url = URL(string: "https://solscan.io/tx/" + item.signature) { openURL(url) }
          })
      }
      ChipRow(actions: [
        ChipAction(title: "Watch this wallet", icon: "bell") {
          onAction(.reply("Watch wallet \(card.wallet) for trades above 5 SOL"))
        }
      ])
    }
  }
  private func icon(_ type: String?) -> String {
    let t = (type ?? "").lowercased()
    if t.contains("swap") { return "arrow.left.arrow.right" }
    if t.contains("transfer") { return "paperplane" }
    if t.contains("stake") { return "square.stack.3d.up" }
    return "doc.text"
  }
}

struct QuoteCardView: View {
  var card: QuoteCard
  var onAction: (AgentAction) -> Void
  var body: some View {
    let sol = Ledger.sol
    let impact = card.priceImpactPct
    let high = (impact ?? 0) >= 3
    let isSell = card.outputMint == sol && card.inputMint != sol
    let inSymbol = card.inputSymbol ?? "IN"
    let outSymbol = card.outputSymbol ?? "OUT"
    let rate = card.inputAmount > 0 ? card.outputAmount / card.inputAmount : 0
    CardShell(title: "Swap quote", right: Text("Jupiter")) {
      FactList(
        rows: [
          ("You pay", Text(Fmt.amount(card.inputAmount) + " " + inSymbol)),
          ("You receive", tone(Fmt.amount(card.outputAmount) + " " + outSymbol, high ? Palette.amberText : Palette.greenText)),
          rate > 0 ? ("Rate", Text("1 \(inSymbol) ≈ \(Fmt.amount(rate)) \(outSymbol)")) : nil,
          impact.map { ("Price impact", tone(String(format: "%.2f%%", $0), high ? Palette.red : Theme.accent)) },
          card.route.isEmpty ? nil : ("Route", Text(card.route.joined(separator: " → "))),
        ].compactMap { $0 })
      ChipRow(actions: [
        ChipAction(title: isSell ? "Sell \(inSymbol) for SOL" : "Swap to \(outSymbol)", icon: "bolt.fill", prominent: true) {
          onAction(
            .swap(
              isSell ? card.inputMint : card.outputMint, isSell ? inSymbol : outSymbol,
              side: isSell ? "sell" : "buy",
              amountSol: !isSell && card.inputMint == sol ? card.inputAmount : nil))
        }
      ])
    }
  }
}

struct TradersCardView: View {
  var card: TradersCard
  var onAction: (AgentAction) -> Void
  var body: some View {
    CardShell(title: sentenceCase(card.title ?? "Top traders"), right: Text("30 days")) {
      RowList(items: card.items) { index, trader in
        EditorialRow(
          index: index + 1, thumb: Thumb(kind: .monogram(trader.name, Palette.purple), size: 52),
          title: trader.name,
          line: joined([
            trader.winRatePct.map { Text("\(Int($0.rounded()))% win rate") },
            trader.avgReturnPct.map { pctText($0)! + Text(" avg") },
          ]),
          meta: plain([
            trader.openPositions.isEmpty
              ? nil
              : trader.openPositions.prefix(2).map {
                [($0.direction ?? "long").capitalized, $0.asset, $0.returnPct.map { Fmt.pct($0) }]
                  .compactMap { $0 }.joined(separator: " ")
              }.joined(separator: ", "),
            trader.positions.map { "\(Int($0)) trades" },
            trader.bias,
          ]),
          action: { onAction(.reply("Show full profile and open positions for " + trader.name)) })
      }
    }
  }
}

struct StocksCardView: View {
  var card: StocksCard
  var onAction: (AgentAction) -> Void
  var body: some View {
    CardShell(title: "Tokenized stocks", right: Text("24h on Solana")) {
      RowList(items: card.items) { index, stock in
        EditorialRow(
          index: index + 1, thumb: Thumb(kind: .monogram(stock.symbol, Palette.amberText), size: 52),
          title: stock.symbol,
          line: joined([stock.priceUsd.map { Text(Fmt.usd($0)) }, pctText(stock.change24hPct)], "  "),
          meta: plain([stock.name, stock.volume24hUsd.map { Fmt.usd($0) + " volume" }]),
          action: { onAction(.reply("Find \(stock.symbol) on Solana and quote buying 1 SOL worth")) })
      }
    }
  }
}

struct TraderProfileCardView: View {
  var card: TraderProfileCard
  var onAction: (AgentAction) -> Void
  @Environment(\.openURL) private var openURL
  var body: some View {
    CardShell(title: "Trader profile") {
      EditorialRow(
        thumb: Thumb(kind: .monogram(card.name, Palette.purple)), title: card.name,
        line: card.bias.map { tone($0.capitalized, directionColor($0)) },
        meta: plain([
          card.audience.map { Fmt.compact($0) + " followers" },
          "\(card.openPositions.count) open \(card.openPositions.count == 1 ? "position" : "positions")",
        ]))
      if !card.windows.isEmpty {
        Divider().overlay(Theme.border)
        FactList(
          rows: card.windows.map { win in
            (
              win.window,
              joined([
                pctText(win.avgReturnPct).map { $0 + Text(" avg") },
                win.winRatePct.map { Text("\(Int($0.rounded()))% win") },
              ]) ?? Text("No record")
            )
          })
      }
      if !card.openPositions.isEmpty {
        Text("Open positions").font(.ui(size: 16, weight: .semibold)).foregroundStyle(Theme.accent).padding(.top, 14)
        RowList(items: card.openPositions) { _, pos in
          let long = !(pos.direction ?? "long").lowercased().contains("short")
          EditorialRow(
            thumb: Thumb(
              kind: .icon(long ? "arrow.up.right" : "arrow.down.right", long ? Palette.greenText : Palette.red), size: 40),
            title: pos.asset,
            line: joined([Text((pos.direction ?? "Long").capitalized), pctText(pos.returnPct)]),
            meta: pos.entry.map { entry in
              Text("Entry " + Fmt.usd(entry) + (pos.currentPrice.map { " → " + Fmt.usd($0) } ?? ""))
            },
            action: { onAction(.reply("Find \(pos.asset) on Solana and check its price and safety")) })
        }
      }
      ChipRow(
        actions: [
          ChipAction(title: "Latest calls", icon: "megaphone") {
            onAction(.reply("Show latest trade calls from " + card.name))
          }
        ]
          + (card.profileUrl.flatMap { raw in
            raw.hasPrefix("https://") ? URL(string: raw) : nil
          }.map { url in [ChipAction(title: "Profile", icon: "arrow.up.right") { openURL(url) }] } ?? []))
    }
  }
}

struct CallsCardView: View {
  var card: CallsCard
  var onAction: (AgentAction) -> Void
  @Environment(\.openURL) private var openURL
  var body: some View {
    CardShell(title: sentenceCase(card.title ?? "Latest calls")) {
      RowList(items: card.items) { _, item in
        EditorialRow(
          thumb: Thumb(kind: .monogram(item.trader, Palette.blue), size: 48), title: item.trader,
          line: item.post.flatMap { $0.isEmpty ? nil : Text("“" + $0 + "”") },
          meta: joined(
            item.calls.prefix(3).map { call in
              tone(
                [call.direction?.capitalized, call.asset, call.price.map { "@ " + Fmt.usd($0) }]
                  .compactMap { $0 }.joined(separator: " "), directionColor(call.direction))
            } + [Fmt.since(item.at).isEmpty ? nil : Text(Fmt.since(item.at) + " ago")]),
          lineLimit: 3,
          action: { onAction(.reply("Show full profile and open positions for " + item.trader)) })
        .contextMenu {
          if let raw = item.url, raw.hasPrefix("https://"), let url = URL(string: raw) {
            Button("Open post", systemImage: "arrow.up.right") { openURL(url) }
          }
        }
      }
    }
  }
}

struct PositioningCardView: View {
  var card: PositioningCard
  var onAction: (AgentAction) -> Void
  var body: some View {
    let long = card.longPct ?? 50
    let short = card.shortPct ?? max(0, 100 - long)
    let symbol = card.symbol ?? String(card.asset.prefix(12)).uppercased()
    let bias = card.bias ?? (long >= 55 ? "Net long" : long <= 45 ? "Net short" : "Balanced")
    CardShell(title: symbol + " positioning", right: tone(bias, directionColor(bias))) {
      SplitBar(leftPct: long, left: "Long \(Int(long))%", right: "Short \(Int(short))%")
      FactList(
        rows: [
          card.topLong.isEmpty ? nil : ("Top bulls", Text(card.topLong.prefix(3).joined(separator: ", "))),
          card.topShort.isEmpty ? nil : ("Top bears", Text(card.topShort.prefix(3).joined(separator: ", "))),
        ].compactMap { $0 })
      ChipRow(actions: [
        ChipAction(title: "Trade " + symbol, prominent: true) {
          onAction(.reply("Find \(symbol) on Solana and show its price and liquidity"))
        },
        ChipAction(title: "Bull & bear cases", icon: "text.bubble") {
          onAction(.reply("What are the main bull and bear theses for \(symbol)?"))
        },
      ])
    }
  }
}

struct ThesesCardView: View {
  var card: ThesesCard
  var onAction: (AgentAction) -> Void
  var body: some View {
    CardShell(title: card.asset + " bull vs bear") {
      RowList(items: card.items) { _, item in
        let side = item.side == "long" ? "Bull case" : item.side == "short" ? "Bear case" : "Neutral"
        let color = item.side == "long" ? Palette.greenText : item.side == "short" ? Palette.red : Palette.blue
        EditorialRow(
          thumb: Thumb(
            kind: .icon(item.side == "long" ? "arrow.up.right" : item.side == "short" ? "arrow.down.right" : "minus", color),
            size: 44),
          title: item.title,
          line: item.statement.flatMap { $0.isEmpty ? nil : Text($0) },
          meta: joined([tone(side, color), item.backers.map { Text("\(Int($0)) backers") }]),
          lineLimit: 3)
      }
      ChipRow(actions: [
        ChipAction(title: "Long / short split", icon: "chart.xyaxis.line") {
          onAction(.reply("Check current trader positioning on " + card.asset))
        }
      ])
    }
  }
}

struct SignalsCardView: View {
  var card: SignalsCard
  var onAction: (AgentAction) -> Void
  var body: some View {
    let label =
      switch card.view {
      case "smart_money": "Smart money"
      case "crowd_fade": "Contrarian"
      case "early_opportunities": "Early movers"
      default: "7 day shift"
      }
    CardShell(title: sentenceCase(card.title ?? "Market signals"), right: Text(label)) {
      RowList(items: card.items) { index, item in
        let symbol = item.symbol ?? String(item.asset.prefix(10)).uppercased()
        EditorialRow(
          index: index + 1, thumb: Thumb(kind: .monogram(symbol, directionColor(item.direction)), size: 52),
          title: symbol,
          line: joined(
            [item.direction.map { tone($0.capitalized, directionColor($0)) }]
              + item.metrics.prefix(2).map { Text($0.label + " " + $0.value) }),
          meta: item.asset.caseInsensitiveCompare(symbol) == .orderedSame ? nil : Text(item.asset),
          action: { onAction(.reply("Check \(symbol) KOL positioning and Solana token details")) })
      }
    }
  }
}

/** The teammates a bot consulted for this answer, each opening its own thread. */
struct CrewCard: View {
  @Environment(Swarm.self) private var swarm
  var handoffs: [Handoff]
  var onOpenBot: (String) -> Void
  var body: some View {
    CardShell(title: "Asked the crew", right: Text("\(handoffs.count)")) {
      RowList(items: handoffs) { _, item in
        let mate = swarm.bots.first { $0.id == item.botId }
        EditorialRow(
          thumb: Thumb(kind: mate.map { .owl($0.design.avatar) } ?? .monogram(item.name, Palette.purple), size: 48),
          title: item.name, line: Text(item.answer), lineLimit: 4,
          action: mate.map { mate in { onOpenBot(mate.id) } })
      }
    }
  }
}

/** Lays chips out in rows that wrap. */
struct FlowRow<Content: View>: View {
  var spacing: CGFloat = 6
  @ViewBuilder var content: Content
  var body: some View {
    WrapLayout(spacing: spacing) { content }
  }
}
struct WrapLayout: Layout {
  var spacing: CGFloat = 6
  private struct Row {
    var indices: [Int] = []
    var width: CGFloat = 0
    var height: CGFloat = 0
  }
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let rows = arrange(proposal.width ?? .infinity, subviews)
    return CGSize(
      width: proposal.width ?? rows.map(\.width).max() ?? 0,
      height: rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(0, rows.count - 1)))
  }
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    var y = bounds.minY
    for row in arrange(bounds.width, subviews) {
      var x = bounds.minX
      for index in row.indices {
        let size = fitted(subviews[index], bounds.width)
        subviews[index].place(
          at: CGPoint(x: x, y: y + (row.height - size.height) / 2), proposal: ProposedViewSize(size))
        x += size.width + spacing
      }
      y += row.height + spacing
    }
  }
  private func arrange(_ width: CGFloat, _ subviews: Subviews) -> [Row] {
    var rows: [Row] = []
    var row = Row()
    for (index, subview) in subviews.enumerated() {
      let size = fitted(subview, width)
      let needed = row.indices.isEmpty ? size.width : row.width + spacing + size.width
      if needed > width, !row.indices.isEmpty {
        rows.append(row)
        row = Row()
      }
      row.width = row.indices.isEmpty ? size.width : row.width + spacing + size.width
      row.height = max(row.height, size.height)
      row.indices.append(index)
    }
    if !row.indices.isEmpty { rows.append(row) }
    return rows
  }
  /** A child's natural size, but never wider than the row. */
  private func fitted(_ subview: LayoutSubview, _ width: CGFloat) -> CGSize {
    let natural = subview.sizeThatFits(.unspecified)
    guard width.isFinite, natural.width > width else { return natural }
    return subview.sizeThatFits(ProposedViewSize(width: width, height: nil))
  }
}
