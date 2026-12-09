import SwiftUI

struct Avatar: Codable, Equatable {
  var color = "#08B85B"
  var shape = "circle"
  static let colors = [
    "#08B85B", "#FF5125", "#225590", "#00B9BA", "#3663FC", "#F13A83", "#F97316", "#EAB308",
    "#22C55E", "#14B8A6", "#3B82F6", "#8B5CF6", "#EC4899", "#EF4444", "#737373",
  ]
  static let gazes = ["circle", "squircle", "diamond", "hexagon", "triangle", "star"]
  static let labels = ["Curious", "Focused", "Watchful", "Side-eye", "Winking", "Skeptical"]
  var tint: Color {
    let n = Int(color.dropFirst(), radix: 16) ?? 0x22C55E
    return Color(
      red: Double(n >> 16 & 255) / 255, green: Double(n >> 8 & 255) / 255,
      blue: Double(n & 255) / 255)
  }
}

struct Job: Identifiable {
  let id: String
  let name: String
  let short: String
  let avatar: Avatar
  let prompt: String
  static let all = [
    Job(
      id: "scout", name: "Long-Tail Scout", short: "Scout", avatar: Avatar(),
      prompt: "Scout new pools with real liquidity, real volume and clean holders."),
    Job(
      id: "basis", name: "Basis Hunter", short: "Basis",
      avatar: Avatar(color: "#3663FC", shape: "squircle"),
      prompt: "Check Solana stock wrappers for premiums and discounts."),
    Job(
      id: "stalker", name: "Wallet Stalker", short: "Stalker",
      avatar: Avatar(color: "#225590", shape: "hexagon"),
      prompt: "Help me follow a wallet’s swaps and transfers."),
    Job(
      id: "roaster", name: "Rug Roaster", short: "Roaster",
      avatar: Avatar(color: "#FF5125", shape: "star"),
      prompt: "Check a token for liquidity and holder risks."),
    Job(
      id: "guardian", name: "Position Guardian", short: "Guardian",
      avatar: Avatar(color: "#00B9BA", shape: "diamond"),
      prompt: "Check my wallet for large position moves."),
    Job(
      id: "custom", name: "Custom Task Bot", short: "Custom",
      avatar: Avatar(color: "#F13A83", shape: "triangle"),
      prompt: "Find new pools that match my filters."),
  ]
}

let skillNames = [
  "research": "Token research", "launches": "New launches", "wallets": "Wallets",
  "traders": "Traders & sentiment", "trading": "Trading", "stocks": "Tokenized stocks",
]

struct RoutineSpec: Codable {
  var type: String
  var task: String?
  var time: String?
  var everyHours: Double?
  var wallet: String?
  var minSol: Double?
  var mint: String?
  var symbol: String?
  var direction: String?
  var price: Double?
  var keyword: String?
  var minLiquidityUsd: Double?
  var minVolume1hUsd: Double?
  var maxAgeMinutes: Double?
  // A token watch. Kept so a watch made on Android or in a shared bot survives a sync from this app.
  var conditions: [WatchCondition]?
  var `repeat`: Bool?
  var cooldownMinutes: Double?
  var explain: Bool?
  // Wallet trades and drift watches, kept for the same reason.
  var side: String?
  var minUsd: Double?
  var newOnly: Bool?
  var targets: [DriftTarget]?
  var bandPct: Double?
}
struct DriftTarget: Codable {
  var mint: String
  var symbol: String
  var percent: Double
}
struct WatchCondition: Codable {
  var metric: String
  var op: String
  var value: Double
}
struct Routine: Codable, Identifiable {
  var id: String
  var title: String
  var spec: RoutineSpec
  var enabled: Bool
  var resumedAt: Double?
}
struct Design: Codable {
  var name = ""
  var label = ""
  var persona = "analytical"
  var avatar = Avatar()
  var role = ""
  var skills: [String] = []
  var starters: [String] = []
  var watch: String?
}
struct AgentAction: Codable, Hashable {
  var type: String
  var mint: String?
  var symbol: String?
  var side: String?
  var amountSol: Double?
  var sellPct: Int?
  var to: String?
  var url: String?
  var label: String?
}
struct Message: Codable, Identifiable {
  var id = UUID().uuidString
  var date = Date()
  var user = false
  var text: String
  var actions: [AgentAction] = []
  var read = false
  var sources: [String] = []
}
struct Bot: Codable, Identifiable {
  var id = UUID().uuidString
  var design: Design
  var kind: String?
  var pinned = false
  var active = true
  var created = Date()
  var notes: [String] = []
  var routines: [Routine] = []
  var messages: [Message] = []
}

@MainActor @Observable final class Swarm {
  var bots: [Bot] {
    didSet {
      if let bytes = try? JSONEncoder().encode(bots) {
        UserDefaults.standard.set(bytes, forKey: "hoot.bots.v1")
      }
    }
  }
  var working: Set<String> = []
  var failures: [String: String] = [:]
  var routineError: String?
  init() {
    let data = UserDefaults.standard.data(forKey: "hoot.bots.v1")
    bots = data.flatMap { try? JSONDecoder().decode([Bot].self, from: $0) } ?? []
  }
  func edit(_ id: String, _ change: (inout Bot) -> Void) {
    guard let i = bots.firstIndex(where: { $0.id == id }) else { return }
    change(&bots[i])
  }
  func setActive(_ id: String, _ active: Bool) {
    edit(id) { bot in
      bot.active = active
      if active {
        for i in bot.routines.indices where bot.routines[i].enabled {
          bot.routines[i].resumedAt = Date().timeIntervalSince1970 * 1000
        }
      }
    }
  }
  func markRead(_ id: String) {
    edit(id) { bot in
      for i in bot.messages.indices where !bot.messages[i].read { bot.messages[i].read = true }
    }
  }
  func ask(_ text: String, botID: String, wallet: String?, retry: Bool = false) async {
    guard let bot = bots.first(where: { $0.id == botID }), !working.contains(botID),
      !text.trimmed.isEmpty
    else { return }
    working.insert(botID)
    failures[botID] = nil
    defer { working.remove(botID) }
    let history = retry ? Array(bot.messages.dropLast()) : bot.messages
    if !retry { edit(botID) { $0.messages.append(Message(user: true, text: text, read: true)) } }
    do {
      let result = try await API.answer(bot, text, history, wallet, bots.filter { $0.id != botID })
      edit(botID) { current in
        current.messages.append(
          Message(text: result.reply, actions: result.actions ?? [], sources: result.sources ?? []))
        let removed = result.memory?.remove ?? []
        current.notes.removeAll(where: removed.contains)
        for note in result.memory?.add ?? []
        where !current.notes.contains(note) && current.notes.count < 20 {
          current.notes.append(note)
        }
        current.routines.removeAll { result.routines?.cancel?.contains($0.id) == true }
        for new in result.routines?.create ?? []
        where !current.routines.contains(where: { $0.id == new.id }) {
          current.routines.append(new)
        }
      }
      for handoff in result.handoffs ?? [] {
        edit(handoff.botId) {
          $0.messages.append(Message(text: handoff.question + "\n\n" + handoff.answer))
        }
      }
    } catch { failures[botID] = error.localizedDescription }
  }
}
extension String {
  var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
  var shortened: String { count > 16 ? String(prefix(6)) + "…" + String(suffix(6)) : self }
}

struct OwlAvatar: View {
  var avatar: Avatar
  var size: CGFloat = 64
  var body: some View {
    Canvas { context, size in
      context.scaleBy(x: size.width / 128, y: size.height / 128)
      let tint = avatar.tint
      let deep = tint.mix(with: .black, by: 0.38)
      var body = Path()
      body.move(to: .init(x: 20.6, y: 9.6))
      body.addQuadCurve(to: .init(x: 23.5, y: 9), control: .init(x: 21.4, y: 6.3))
      body.addLine(to: .init(x: 39, y: 28.4))
      body.addQuadCurve(to: .init(x: 87, y: 28.4), control: .init(x: 62.5, y: 24.5))
      body.addLine(to: .init(x: 106.7, y: 15.4))
      body.addQuadCurve(to: .init(x: 110.2, y: 17), control: .init(x: 109.5, y: 13.5))
      body.addQuadCurve(to: .init(x: 115.4, y: 62.7), control: .init(x: 117, y: 42))
      body.addCurve(
        to: .init(x: 67, y: 120.2), control1: .init(x: 114, y: 94.2),
        control2: .init(x: 96.8, y: 114.8))
      body.addQuadCurve(to: .init(x: 60.2, y: 120), control: .init(x: 63.6, y: 120.9))
      body.addCurve(
        to: .init(x: 12.2, y: 62.2), control1: .init(x: 29.3, y: 113.9),
        control2: .init(x: 12.9, y: 92.4))
      body.addQuadCurve(to: .init(x: 20.6, y: 9.6), control: .init(x: 11.5, y: 38.9))
      body.closeSubpath()
      context.fill(
        body,
        with: .radialGradient(
          Gradient(colors: [tint.mix(with: .white, by: 0.48), tint, tint, deep, tint]),
          center: .init(x: 43, y: 30), startRadius: 0, endRadius: 115))
      let focused = avatar.shape == "squircle"
      var eyes = Path(ellipseIn: CGRect(x: 22, y: 38, width: 37, height: 37))
      eyes.addEllipse(
        in: focused
          ? CGRect(x: 65, y: 38, width: 37, height: 37)
          : CGRect(x: 63, y: 37, width: 43, height: 43))
      context.fill(
        eyes,
        with: .linearGradient(
          Gradient(colors: [.white, Color(white: 0.92)]), startPoint: .init(x: 38, y: 35),
          endPoint: .init(x: 91, y: 80)))
      var beak = Path()
      beak.move(to: .init(x: 56, y: 72))
      beak.addLine(to: .init(x: 65, y: 72))
      beak.addQuadCurve(to: .init(x: 61, y: 82), control: .init(x: 64, y: 78))
      beak.addQuadCurve(to: .init(x: 56, y: 72), control: .init(x: 58, y: 79))
      context.fill(beak, with: .color(.white))
      let dx: CGFloat = avatar.shape == "hexagon" ? -7 : avatar.shape == "circle" ? 3 : 0
      let dy: CGFloat = avatar.shape == "circle" ? -4 : 0
      let ink = GraphicsContext.Shading.color(Color(white: 0.07))
      context.fill(
        Path(
          roundedRect: CGRect(x: 36.5 + dx, y: 47 + dy, width: 8.8, height: 18), cornerRadius: 4.4),
        with: ink)
      if avatar.shape == "triangle" {
        var wink = Path()
        wink.move(to: .init(x: 74, y: 59))
        wink.addQuadCurve(to: .init(x: 93, y: 58), control: .init(x: 83, y: 49))
        context.stroke(wink, with: ink, style: StrokeStyle(lineWidth: 4.7, lineCap: .round))
      } else {
        context.fill(
          Path(
            roundedRect: CGRect(
              x: 79 + dx, y: 48 + dy, width: focused ? 8.8 : 10, height: focused ? 18 : 21),
            cornerRadius: 4.5), with: ink)
      }
      if ["diamond", "star"].contains(avatar.shape) {
        context.clip(to: eyes)
        var lids = Path()
        lids.move(to: .init(x: 15, y: 27))
        lids.addLine(to: .init(x: 110, y: 27))
        lids.addLine(to: .init(x: 110, y: avatar.shape == "star" ? 38 : 47))
        lids.addLine(to: .init(x: 63, y: avatar.shape == "star" ? 54 : 45))
        lids.addLine(to: .init(x: 15, y: avatar.shape == "star" ? 38 : 47))
        lids.closeSubpath()
        context.fill(lids, with: .color(deep))
      }
    }.frame(width: size, height: size)
      .rotationEffect(
        .degrees(["circle": -6, "hexagon": -4, "triangle": 7, "star": 3][avatar.shape] ?? 0)
      )
      .accessibilityHidden(true)
  }
}
