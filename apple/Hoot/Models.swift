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
  /** Standing instructions a bot made from this job starts with. */
  let role: String
  /** Live-data skills it starts with. Empty means all of them. */
  let skills: [String]
  /** The first message suggested in its empty thread. */
  let starter: String
  static let all = [
    Job(
      id: "scout", name: "Long-Tail Scout", short: "Scout", avatar: Avatar(),
      role:
        "Scout new and trending Solana pools with real liquidity and volume. If strict filters return nothing, widen and report the best live candidates right now, noting holder/authority risks and KOL sentiment, and offer a launch-watch routine for ongoing alerts.",
      skills: ["launches", "research", "traders", "trading"],
      starter: "Scout new pools with real liquidity, real volume and clean holders"),
    Job(
      id: "basis", name: "Basis Hunter", short: "Basis",
      avatar: Avatar(color: "#3663FC", shape: "squircle"),
      role:
        "Track tokenized stocks on Solana. Compare on-chain prices, 24h moves, liquidity and volume, and flag meaningful gaps.",
      skills: ["stocks", "research", "trading"],
      starter: "Watch tokenized stock wrappers on Solana and alert at a 1.5% premium or discount"),
    Job(
      id: "stalker", name: "Wallet Stalker", short: "Stalker",
      avatar: Avatar(color: "#225590", shape: "hexagon"),
      role:
        "Follow Solana whale wallets and top KOL traders. Inspect live swaps, transfers, holdings, top KOL open positions and X calls, and propose a wallet trade or SOL move watch when the user wants ongoing alerts.",
      skills: ["wallets", "traders", "research", "trading"], starter: "Watch wallet "),
    Job(
      id: "roaster", name: "Rug Roaster", short: "Roaster",
      avatar: Avatar(color: "#FF5125", shape: "star"),
      role:
        "Audit and roast Solana tokens for rug risk. Always check mint authority, freeze authority, honeypot status, top-10 holder share, whale wallets, dev holding and liquidity, then give a clear risk verdict.",
      skills: ["research", "wallets", "trading"], starter: "Roast "),
    Job(
      id: "guardian", name: "Position Guardian", short: "Guardian",
      avatar: Avatar(color: "#00B9BA", shape: "diamond"),
      role:
        "Guard the user’s Solana holdings. Check balances, concentration, KOL positioning and recent moves, and offer drift or token watches when asked to monitor.",
      skills: ["wallets", "research", "traders", "trading"],
      starter: "Guard my holdings and alert at a 10% move"),
    Job(
      id: "custom", name: "Custom Task Agent", short: "Custom",
      avatar: Avatar(color: "#F13A83", shape: "triangle"),
      role:
        "Answer Solana research questions with live data and propose background routines whenever the user asks for ongoing monitoring.",
      skills: [],
      starter:
        "Watch every new stock-paired meme and tell me only the ones with real volume in the first hour"),
  ]
}

let skillNames = [
  "research": "Token research", "launches": "New launches", "wallets": "Wallets",
  "traders": "Traders & sentiment", "trading": "Trading", "stocks": "Tokenized stocks",
]

struct RoutineSpec: Codable, Hashable {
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
  // A Jupiter order watch: fills, DCA buys and refunds for one order the user placed.
  var vault: String?
  var orderId: String?
  var kind: String?
  var inputMint: String?
  var inputSymbol: String?
  var outputMint: String?
  var outputSymbol: String?
  var rounds: Int?
  var intervalSeconds: Double?
  var triggerCondition: String?
  var triggerPriceUsd: Double?
  var endsAt: Double?
}
struct DriftTarget: Codable, Hashable {
  var mint: String
  var symbol: String
  var percent: Double
}
struct WatchCondition: Codable, Hashable {
  var metric: String
  var op: String
  var value: Double
}
struct Routine: Codable, Identifiable, Hashable {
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
  /** A tappable answer to the bot's question: sent as the user's next message. */
  var text: String?
  /** A routine the bot proposed. Nothing runs until the user turns it on. */
  var routine: Routine?
  // A Jupiter DCA or limit buy the bot prepared. Nothing moves until the user signs the deposit.
  var kind: String?
  var inputMint: String?
  var inputSymbol: String?
  var inputAmount: Double?
  var outputMint: String?
  var outputSymbol: String?
  var usdValue: Double?
  var rounds: Int?
  var intervalSeconds: Double?
  var triggerCondition: String?
  var triggerPriceUsd: Double?
  var expiresDays: Int?

  static func reply(_ text: String) -> AgentAction { AgentAction(type: "reply", text: text) }
  static func swap(_ mint: String, _ symbol: String, side: String = "buy", amountSol: Double? = nil)
    -> AgentAction
  {
    AgentAction(type: "swap", mint: mint, symbol: symbol, side: side, amountSol: amountSol)
  }

  /** What Jupiter orders may spend: whole units of these, and nothing else. */
  static let orderInputs: [String: (mint: String, decimals: Int)] = [
    "SOL": ("So11111111111111111111111111111111111111112", 9),
    "USDC": ("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", 6),
    "USDT": ("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", 6),
  ]

  /** Keeps only actions the app can show and act on; anything odd from the backend is dropped. */
  var checked: AgentAction? {
    switch type {
    case "swap":
      guard let mint, Base58.address(mint), let symbol else { return nil }
      var next = AgentAction.swap(
        mint, String(symbol.prefix(16)), side: side == "sell" ? "sell" : "buy")
      if next.side == "buy", let amountSol, amountSol > 0, amountSol <= 1000 {
        next.amountSol = amountSol
      }
      if next.side == "sell", let sellPct, (1...100).contains(sellPct) { next.sellPct = sellPct }
      return next
    case "roast":
      guard let mint, Base58.address(mint) else { return nil }
      return AgentAction(type: "roast", mint: mint, symbol: String((symbol ?? "token").prefix(16)))
    case "send":
      guard let to, Base58.address(to), let amountSol, amountSol > 0, amountSol <= 1000 else {
        return nil
      }
      return AgentAction(type: "send", amountSol: amountSol, to: to)
    case "open":
      guard let url, url.hasPrefix("https://"), let label else { return nil }
      return AgentAction(type: "open", url: url, label: String(label.prefix(40)))
    case "reply":
      guard let text = text?.trimmed, !text.isEmpty else { return nil }
      return .reply(String(text.prefix(40)))
    case "routine":
      return routine == nil ? nil : self
    case "order":
      return checkedOrder
    default: return nil
    }
  }
  private var checkedOrder: AgentAction? {
    guard let inputSymbol, let input = AgentAction.orderInputs[inputSymbol], inputMint == input.mint,
      let outputMint, Base58.address(outputMint), outputMint != input.mint,
      let inputAmount, inputAmount > 0, let usdValue, usdValue >= 9.5, usdValue <= 10_000
    else { return nil }
    var next = AgentAction(
      type: "order", kind: kind, inputMint: input.mint, inputSymbol: inputSymbol,
      inputAmount: inputAmount, outputMint: outputMint,
      outputSymbol: String((outputSymbol ?? "token").prefix(16)), usdValue: usdValue)
    if kind == "dca" {
      guard let rounds, (2...100).contains(rounds), let intervalSeconds,
        (60...31_536_000).contains(intervalSeconds)
      else { return nil }
      next.rounds = rounds
      next.intervalSeconds = intervalSeconds.rounded()
      return next
    }
    if kind == "limit" {
      guard let triggerPriceUsd, triggerPriceUsd > 0,
        triggerCondition == "above" || triggerCondition == "below"
      else { return nil }
      next.triggerPriceUsd = triggerPriceUsd
      next.triggerCondition = triggerCondition
      next.expiresDays = min(30, max(1, expiresDays ?? 30))
      return next
    }
    return nil
  }
}
struct Fact: Codable, Hashable {
  var label: String
  var value: String
}
/** A teammate the bot consulted while answering. */
struct Handoff: Codable {
  var botId: String
  var name: String
  var question: String
  var answer: String
}
struct Message: Codable, Identifiable {
  var id = UUID().uuidString
  var date = Date()
  var user = false
  var text: String
  var actions: [AgentAction] = []
  var read = false
  var sources: [String] = []
  /** Set on routine alerts from the backend; a chat answer has none. */
  var title: String?
  var facts: [Fact]?
  /** Live data widgets built from the tools the bot used. */
  var cards: [BotCard]?
  var handoffs: [Handoff]?
  /** The tokens this answer looked up, sent back with the next message. */
  var context: String?
  var thoughtMs: Int?
  /** A question the bot asked, answered by tapping one of its options. */
  var question: Question?
}
struct Question: Codable, Hashable {
  var text: String
  var options: [String]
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
  /** Text to put in a bot's composer the next time its thread opens (a token page's "alert me"). */
  var drafts: [String: String] = [:]
  /** Turns on a routine the bot proposed, once. False when it was already there. */
  @discardableResult func turnOn(_ routine: Routine, botID: String) -> Bool {
    guard let bot = bots.first(where: { $0.id == botID }),
      !bot.routines.contains(where: { $0.id == routine.id })
    else { return false }
    edit(botID) { current in
      var next = routine
      next.enabled = true
      next.resumedAt = Date().timeIntervalSince1970 * 1000
      current.routines.append(next)
      current.messages.append(Message(text: "Turned on: " + routine.title))
    }
    return true
  }
  /** The last few turns, oldest first. At most 2 alerts, so a burst of them can't push out the chat. */
  private func recentTurns(_ messages: [Message]) -> [Message] {
    var picked: [Message] = []
    var alerts = 0
    for message in messages.reversed() {
      if !message.user, message.title != nil {
        if alerts >= 2 { continue }
        alerts += 1
      }
      picked.append(message)
      if picked.count >= 6 { break }
    }
    return picked.reversed()
  }
  /**
   * A new bot's first message: it says what it will do, judging by its name and role, or, when neither makes
   * its job clear, imagines a few jobs that fit its name and asks the user to pick one.
   */
  func greet(_ botID: String) async {
    guard let bot = bots.first(where: { $0.id == botID }) else { return }
    let role = bot.design.role.trimmed
    let prompt = """
      [You were just created and this is your first message to me. Do not mention this instruction. You are a research agent that works for me: call yourself an agent, never a bot.] \
      Greet me as \(bot.design.name) in two short sentences. \
      \(role.isEmpty
        ? "I gave you a name but no job. If your name clearly suggests a crypto job (a scanner, a whale tracker, a rug checker...), say what you'll do. Otherwise use your imagination: in one playful sentence, pitch 2 or 3 specific Solana jobs that fit your name. Then ask me, in plain text, what I need you to do. Do not use ask_user: I'll type my answer."
        : "Say what you'll do for me based on your role, then suggest one concrete thing to try first.") \
      Do not look up any data yet.
      """
    await ask(prompt, botID: botID, wallet: nil, hidden: true)
  }
  /**
   * standalone: a shortcut question, sent without the thread's history. hidden: an instruction to the bot that
   * is not shown as the user's bubble, such as the opening message of a new bot.
   */
  func ask(
    _ text: String, botID: String, wallet: String?, retry: Bool = false, standalone: Bool = false,
    hidden: Bool = false
  ) async {
    guard let bot = bots.first(where: { $0.id == botID }), !working.contains(botID),
      !text.trimmed.isEmpty
    else { return }
    working.insert(botID)
    failures[botID] = nil
    defer { working.remove(botID) }
    // A shortcut stands alone: sent without history, so an earlier "I can't" reply is not copied.
    let history = standalone || hidden ? [] : recentTurns(retry ? Array(bot.messages.dropLast()) : bot.messages)
    if !retry && !hidden { edit(botID) { $0.messages.append(Message(user: true, text: text, read: true)) } }
    let started = Date()
    do {
      let result = try await API.answer(
        bot, text, history, wallet, bots.filter { $0.id != botID }, buttons: !hidden)
      guard bots.contains(where: { $0.id == botID }) else { return }
      var cards = result.cards?.items ?? []
      // An older backend sends no cards: build token cards from the tokens it looked up.
      if result.cards == nil, let context = result.context, !context.isEmpty {
        cards = await Market.tokenCards(context)
      }
      let removed = Set(result.memory?.remove ?? [])
      let current = bots.first { $0.id == botID }
      let forgotten = current?.notes.filter(removed.contains) ?? []
      let cancel = Set(result.routines?.cancel ?? [])
      let stopped = current?.routines.filter { cancel.contains($0.id) } ?? []
      var added: [String] = []
      var created: [Routine] = []
      edit(botID) { current in
        current.notes.removeAll(where: removed.contains)
        for note in result.memory?.add ?? []
        where !current.notes.contains(note) && current.notes.count < 20 {
          current.notes.append(note)
          added.append(note)
        }
        current.routines.removeAll { cancel.contains($0.id) }
        for new in result.routines?.create ?? []
        where !current.routines.contains(where: { $0.id == new.id }) {
          current.routines.append(new)
          created.append(new)
        }
      }
      let handoffs = (result.handoffs ?? []).filter { !$0.answer.isEmpty }
      // A teammate's answer also goes into its own thread, so the user can follow up with it there.
      for handoff in handoffs where bots.contains(where: { $0.id == handoff.botId }) {
        edit(handoff.botId) {
          $0.messages.append(
            Message(
              text: handoff.answer,
              facts: [
                Fact(label: "Asked by", value: bot.design.name),
                Fact(label: "Question", value: handoff.question),
              ]))
        }
      }
      let options = result.question.map { $0.options.count >= 2 ? $0.options : [] } ?? []
      let question = result.question.flatMap { asked in
        options.isEmpty ? nil : Question(text: asked.text, options: Array(options.prefix(4)))
      }
      let actions =
        (result.actions ?? []).compactMap(\.checked)
        + (result.routines?.propose ?? []).map { AgentAction(type: "routine", routine: $0) }
      let facts =
        added.map { Fact(label: "Remembered", value: $0) }
        + forgotten.map { Fact(label: "Forgot", value: $0) }
        + created.map { Fact(label: "Routine on", value: $0.title) }
        + stopped.map { Fact(label: "Routine off", value: $0.title) }
      edit(botID) { current in
        current.messages.append(
          Message(
            text: result.reply, actions: actions, sources: result.sources ?? [],
            facts: facts.isEmpty ? nil : facts, cards: cards.isEmpty ? nil : cards,
            handoffs: handoffs.isEmpty ? nil : handoffs,
            context: result.context.map { String($0.prefix(400)) }.flatMap { $0.isEmpty ? nil : $0 },
            thoughtMs: Int(Date().timeIntervalSince(started) * 1000), question: question))
      }
    } catch let error as URLError {
      failures[botID] =
        error.code == .timedOut
        ? "The agent took too long to answer. Try a narrower question."
        : "Could not reach the Hoot backend. Check your connection and try again."
    } catch { failures[botID] = error.localizedDescription }
  }
}
extension String {
  var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
  var shortened: String { count > 16 ? String(prefix(6)) + "…" + String(suffix(6)) : self }
}

/** Geometry shared with Android. The first point starts a path, followed by cubic Bézier triples. */
private struct AgentFace: Decodable {
  let curves: [[CGPoint]]
  let offsetX, offsetY, dx, dy: CGFloat
  let tilt: Double
  static let all: [String: AgentFace] = {
    guard let file = Bundle.main.url(forResource: "faces", withExtension: "json", subdirectory: "agents"),
      let data = try? Data(contentsOf: file),
      let faces = try? JSONDecoder().decode([String: AgentFace].self, from: data)
    else { return [:] }
    return faces
  }()

  static func path(_ curves: [[CGPoint]]) -> Path {
    var path = Path()
    guard let start = curves.first?.first else { return path }
    path.move(to: start)
    for curve in curves.dropFirst() where curve.count == 3 {
      path.addCurve(to: curve[2], control1: curve[0], control2: curve[1])
    }
    path.closeSubpath()
    return path
  }
}

struct OwlAvatar: View, Animatable {
  var avatar: Avatar
  var size: CGFloat = 64
  nonisolated var lid: CGFloat = 1
  nonisolated var glance: CGFloat = 0
  var gaze: CGPoint = .zero
  nonisolated var animatableData: AnimatablePair<CGFloat, CGFloat> {
    get { AnimatablePair(lid, glance) }
    set { lid = newValue.first; glance = newValue.second }
  }
  var body: some View {
    Canvas { context, size in
      context.scaleBy(x: size.width / 128, y: size.height / 128)
      guard let face = AgentFace.all[avatar.shape] ?? AgentFace.all["circle"] else { return }
      let tint = avatar.tint
      context.translateBy(x: 64, y: 64)
      context.rotate(by: .degrees(face.tilt))
      context.translateBy(x: -64, y: -64)
      context.fill(AgentFace.path(face.curves), with: .radialGradient(
        Gradient(stops: [
          .init(color: tint.mix(with: .white, by: 0.25), location: 0),
          .init(color: tint, location: 0.51),
          .init(color: tint.mix(with: .black, by: 0.16), location: 0.9),
          .init(color: tint, location: 1),
        ]), center: CGPoint(x: 44, y: 31), startRadius: 0, endRadius: 91))

      // Keep the asymmetric eyes and pupil proportions from assets/images/hoot/owl.svg.
      context.translateBy(x: face.offsetX, y: face.offsetY)
      var porcelain = Path(ellipseIn: CGRect(x: 22.3, y: 37.8, width: 36.4, height: 36.4))
      porcelain.addEllipse(in: CGRect(x: 63.1, y: 37, width: 42.6, height: 42.6))
      porcelain.move(to: .init(x: 56, y: 73))
      porcelain.addQuadCurve(to: .init(x: 56.8, y: 72), control: .init(x: 55.5, y: 72))
      porcelain.addLine(to: .init(x: 64.1, y: 72))
      porcelain.addQuadCurve(to: .init(x: 64.9, y: 73.3), control: .init(x: 65.3, y: 72))
      porcelain.addQuadCurve(to: .init(x: 61.2, y: 81.8), control: .init(x: 63.8, y: 78.6))
      porcelain.addQuadCurve(to: .init(x: 60, y: 81.7), control: .init(x: 60.6, y: 82.6))
      porcelain.addQuadCurve(to: .init(x: 56, y: 73), control: .init(x: 57.3, y: 78))
      porcelain.closeSubpath()
      context.fill(porcelain, with: .linearGradient(
        Gradient(stops: [
          .init(color: .white, location: 0),
          .init(color: Color(white: 0.98), location: 0.63),
          .init(color: Color(white: 0.9), location: 1),
        ]), startPoint: .init(x: 43, y: 37), endPoint: .init(x: 85, y: 82)))

      let ink = GraphicsContext.Shading.color(Color(white: 16.0 / 255))
      context.translateBy(x: face.dx + gaze.x + glance * (face.dx >= 0 ? -4 : 4), y: 56 + face.dy + gaze.y)
      context.scaleBy(x: 1, y: lid)
      context.translateBy(x: 0, y: -56)
      context.fill(Path(roundedRect: .init(x: 38.5, y: 46.2, width: 8.8, height: 18.2), cornerRadius: 4.4), with: ink)
      if avatar.shape == "triangle" {
        var wink = Path()
        wink.move(to: .init(x: 76, y: 60))
        wink.addQuadCurve(to: .init(x: 94, y: 60), control: .init(x: 85, y: 49))
        context.stroke(wink, with: ink, style: StrokeStyle(lineWidth: 5.5, lineCap: .round))
      } else {
        let h: CGFloat = avatar.shape == "star" ? 13 : 21.2
        context.fill(Path(roundedRect: .init(x: 81.4, y: 57.3 - h / 2, width: 10, height: h), cornerRadius: 5), with: ink)
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}
