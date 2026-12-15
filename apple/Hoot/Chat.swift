import SwiftUI

/** One-tap research prompts shown in an empty thread and on the quick rail, with the skill each needs. */
private let solanaActions: [(icon: String, tint: Color, label: String, sub: String, prompt: String, skill: String)] = [
  ("chart.line.uptrend.xyaxis", Palette.green, "Trending Solana", "Live pools & flow", "What Solana tokens are trending right now?", "launches"),
  ("trophy", Palette.purple, "Top KOL Positions", "Leaderboard & PnL", "Show top KOLs and their current open positions", "traders"),
  ("diamond", Palette.blue, "Smart Money", "Crowd vs pros", "Show smart money market signals right now", "traders"),
  ("checkmark.shield", Palette.amber, "Rug Audit", "Score & holders", "Is BONK safe? Run a full security audit", "research"),
  (
    "chart.xyaxis.line", Palette.green, "SOL Sentiment", "Long vs short",
    "How are top traders positioned on SOL and what are the bull and bear theses?", "traders"
  ),
  ("wallet.bifold", Palette.blue, "My Portfolio", "Balances & feed", "Check my wallet holdings and recent activity", "wallets"),
]
private let squadPrompt =
  "Consult my squad in parallel on BONK: rug audit, KOL sentiment, and trade flow verdict"

/** What the thinking indicator says while the bot works, from what was asked. */
private func thinkingSteps(_ prompt: String) -> [String] {
  let lower = prompt.lowercased()
  func has(_ words: String) -> Bool { words.split(separator: "|").contains { lower.contains($0) } }
  if has("squad|swarm|team|parallel|consensus") {
    return [
      "Dispatching specialist agents in parallel", "Cross-checking audit & KOL sentiment",
      "Merging live visual widgets", "Synthesizing swarm verdict",
    ]
  }
  if prompt.contains(/[1-9A-HJ-NP-Za-km-z]{32,44}/) || has("safe|rug|audit|honeypot|holder|roast") {
    return [
      "Checking mint & freeze authorities", "Scanning top holder concentration",
      "Evaluating live pool liquidity", "Building security score card",
    ]
  }
  if has("kol|trader|position|sentiment|bull|bear|thesis|theses|smart money|signal|call") {
    return [
      "Pulling top public trader records", "Checking live open positions",
      "Calculating long vs short flow", "Assembling KOL cards",
    ]
  }
  if has("swap|buy|sell|quote|dca|limit") {
    return ["Routing best Jupiter path", "Checking price impact & depth", "Preparing swap ticket"]
  }
  if has("wallet|portfolio|holding|activity|transaction|stalk") {
    return ["Reading Solana wallet balances", "Pricing live token positions", "Mapping recent activity"]
  }
  return ["Reading your request", "Fetching live Solana data", "Building visual report"]
}

struct BotChat: View {
  @Environment(Swarm.self) private var swarm
  @Environment(Wallet.self) private var wallet
  @Environment(\.openURL) private var openURL
  let id: String
  let navigate: (Destination) -> Void
  @State private var draft = ""
  @State private var lastPrompt = ""
  @State private var promptVisibility: Bool?
  @State private var openedAt = Date()
  @State private var away = false
  @FocusState private var focused: Bool
  var body: some View {
    if let bot = swarm.bots.first(where: { $0.id == id }) {
      let working = swarm.working.contains(id)
      ScrollViewReader { scroll in
        ScrollView {
          VStack(spacing: 14) {
            if bot.messages.isEmpty {
              hero(bot)
              prompts(bot)
            }
            ForEach(Array(bot.messages.enumerated()), id: \.element.id) { index, message in
              let previous = index > 0 ? bot.messages[index - 1].date : nil
              if previous.map({
                message.date.timeIntervalSince($0) >= 1800
                  || !Calendar.current.isDate($0, inSameDayAs: message.date)
              }) ?? true {
                Text(stamp(message.date)).font(.ui(.caption2).weight(.semibold)).foregroundStyle(.secondary)
                  .padding(.vertical, 4)
              }
              MessageView(
                message: message, bot: bot, fresh: message.date > openedAt,
                answer: message.question == nil
                  ? nil : bot.messages.dropFirst(index + 1).first { $0.user }?.text,
                onAction: handle,
                onToken: { navigate(.token($0)) },
                onOpenBot: { if $0 != id { navigate(.chat($0)) } }
              ).id(message.id)
            }
            if working {
              ThinkingView(avatar: bot.design.avatar, steps: thinkingSteps(lastPrompt))
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let error = swarm.failures[id] {
              VStack(alignment: .leading, spacing: 10) {
                Text(error).font(.ui(.footnote)).foregroundStyle(.red)
                if let last = bot.messages.last, last.user {
                  Button("Try again", systemImage: "arrow.clockwise") {
                    lastPrompt = last.text
                    Task { await swarm.ask(last.text, botID: id, wallet: mainnetWallet, retry: true) }
                  }.buttonStyle(.bordered).buttonBorderShape(.capsule)
                }
              }.padding(14).background(.red.opacity(0.1), in: RoundedRectangle(cornerRadius: 22))
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            Color.clear.frame(height: 1).id("end")
          }.padding(.horizontal, 18).padding(.vertical, 12)
        }
        .onScrollGeometryChange(for: Bool.self) { geo in
          geo.contentSize.height - geo.contentOffset.y - geo.containerSize.height > 260
        } action: { _, value in
          away = value
        }
        .overlay(alignment: .bottom) {
          if away {
            Button {
              withAnimation { scroll.scrollTo("end", anchor: .bottom) }
            } label: {
              Image(systemName: "arrow.down").font(.ui(.headline)).frame(width: 38, height: 38)
            }.buttonStyle(.glass).buttonBorderShape(.circle).padding(.bottom, 10)
              .accessibilityLabel("Jump to latest").transition(.opacity)
          }
        }
        .onChange(of: bot.messages.count, initial: true) {
          if !bot.messages.isEmpty {
            if !away { withAnimation { scroll.scrollTo("end", anchor: .bottom) } }
            swarm.markRead(id)
          }
        }
        .onChange(of: working) { if working { withAnimation { scroll.scrollTo("end", anchor: .bottom) } } }
        .scrollDismissesKeyboard(.interactively)
      }
      .background(alignment: .top) {
        RadialGradient(
          colors: [bot.design.avatar.tint.opacity(0.18), .clear], center: .top, startRadius: 0,
          endRadius: 320
        ).frame(height: 260).ignoresSafeArea().allowsHitTesting(false)
      }
      .navigationTitle(bot.design.name).navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .principal) {
          Button {
            navigate(.profile(id))
          } label: {
            // Messages-style contact header: the owl, with the name in a pill just under it.
            VStack(spacing: -8) {
              OwlAvatar(avatar: bot.design.avatar, size: 46)
              HStack(spacing: 4) {
                Circle().fill(bot.active ? Palette.green : Palette.amber).frame(width: 6, height: 6)
                Text(bot.design.name).font(.ui(.subheadline).bold()).lineLimit(1)
                Image(systemName: "chevron.forward").font(.system(size: 9, weight: .bold)).foregroundStyle(.secondary)
              }
              .padding(.horizontal, 12).padding(.vertical, 4)
              .glassEffect(in: .capsule)
            }
          }
          .buttonStyle(.plain).accessibilityLabel("\(bot.design.name), open agent profile")
        }
        ToolbarItem {
          Button {
            navigate(.profile(id))
          } label: {
            Image(systemName: "slider.horizontal.3")
          }.accessibilityLabel("Agent settings and skills")
        }
      }
      .safeAreaInset(edge: .bottom) { composer(for: bot) }
      .onAppear {
        if let text = swarm.drafts.removeValue(forKey: id) {
          draft = text
          focused = true
        } else if bot.messages.isEmpty, draft.isEmpty {
          draft = bot.design.watch ?? ""
        }
      }
    } else {
      ContentUnavailableView("Agent removed", systemImage: "bubble.left")
    }
  }
  private func status(_ bot: Bot) -> String {
    if !bot.active { return "Paused" }
    let live = bot.routines.filter(\.enabled).count
    if live > 0 { return "\(live) live \(live == 1 ? "watch" : "watches")" }
    return "\(bot.design.skills.isEmpty ? skillNames.count : bot.design.skills.count) Solana skills"
  }
  private func stamp(_ date: Date) -> String {
    let day =
      Calendar.current.isDateInToday(date)
      ? "Today"
      : Calendar.current.isDateInYesterday(date)
        ? "Yesterday" : date.formatted(.dateTime.month(.abbreviated).day().year())
    return day + ", " + date.formatted(date: .omitted, time: .shortened)
  }
  private func hero(_ bot: Bot) -> some View {
    VStack(spacing: 10) {
      OwlAvatar(avatar: bot.design.avatar, size: 76)
      Text(bot.design.name).font(.ui(.title2).weight(.heavy)).multilineTextAlignment(.center)
      Text(
        !bot.design.role.isEmpty
          ? bot.design.role
          : !bot.design.label.isEmpty
            ? bot.design.label
            : "Live Solana research, security audits, KOL positioning & self-custodial swaps."
      ).font(.ui(.footnote)).foregroundStyle(.secondary).multilineTextAlignment(.center).lineLimit(4)
        .padding(.horizontal, 20)
    }.padding(.top, 16)
  }
  private var teammates: Int { swarm.bots.count - 1 }
  @ViewBuilder private func prompts(_ bot: Bot) -> some View {
    VStack(spacing: 10) {
      if teammates > 0, bot.design.starters.isEmpty {
        Button {
          send(squadPrompt)
        } label: {
          HStack(spacing: 12) {
            Image(systemName: "person.3").foregroundStyle(Palette.purple).frame(width: 38, height: 38)
              .background(Palette.purple.opacity(0.16), in: RoundedRectangle(cornerRadius: 12))
            VStack(alignment: .leading, spacing: 2) {
              Text("Ask Full Swarm Verdict").font(.ui(.footnote).weight(.heavy))
              Text("Fan out across \(teammates) specialist \(teammates == 1 ? "agent" : "agents") in parallel")
                .font(.ui(.caption2)).foregroundStyle(.secondary)
            }
            Spacer()
            Image(systemName: "sparkles").foregroundStyle(Palette.purple)
          }.padding(14).frame(maxWidth: .infinity)
            .glassEffect(in: .rect(cornerRadius: 22))
            .overlay(RoundedRectangle(cornerRadius: 22).stroke(Palette.purple.opacity(0.38)))
        }.buttonStyle(.plain)
      }
      if !bot.design.starters.isEmpty {
        ForEach(bot.design.starters, id: \.self) { starter in
          Button {
            send(starter)
          } label: {
            HStack {
              Text(starter).font(.ui(.subheadline).weight(.medium)).multilineTextAlignment(.leading)
              Spacer()
              Image(systemName: "arrow.up.circle").foregroundStyle(.secondary)
            }.padding(.horizontal, 16).padding(.vertical, 12).glassEffect(in: .rect(cornerRadius: 20))
          }.buttonStyle(.plain)
        }
      } else {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible())], spacing: 10) {
          ForEach(solanaActions, id: \.label) { item in
            Button {
              send(item.prompt, standalone: true)
            } label: {
              VStack(alignment: .leading, spacing: 8) {
                Image(systemName: item.icon).font(.ui(.footnote)).foregroundStyle(item.tint)
                  .frame(width: 30, height: 30)
                  .background(item.tint.opacity(0.14), in: RoundedRectangle(cornerRadius: 11))
                VStack(alignment: .leading, spacing: 1) {
                  Text(item.label).font(.ui(.footnote).bold())
                  Text(item.sub).font(.ui(.caption2)).foregroundStyle(.secondary)
                }
              }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
                .glassEffect(in: .rect(cornerRadius: 20))
            }.buttonStyle(.plain)
          }
        }
      }
    }
  }
  private func composer(for bot: Bot) -> some View {
    let working = swarm.working.contains(id)
    let promptsOpen = promptVisibility ?? bot.messages.isEmpty
    let address = draft.firstMatch(of: /[1-9A-HJ-NP-Za-km-z]{32,44}/).map { String($0.output) }
      .flatMap { Base58.address($0) ? $0 : nil }
    return VStack(spacing: 8) {
      if !bot.messages.isEmpty, promptsOpen {
        ScrollView { prompts(bot).padding(.horizontal, 18) }.frame(maxHeight: 280)
      }
      if let address, !working {
        HStack(spacing: 8) {
          VStack(alignment: .leading, spacing: 0) {
            Text("SOLANA ADDRESS").font(.system(size: 10, weight: .bold)).foregroundStyle(.secondary)
            Text(Fmt.short(address, 5)).font(.caption.monospaced().bold())
          }
          Spacer()
          chip("Audit", Palette.amberText) { send("Run a full security audit on " + address) }
          chip("Stalk", Palette.blue) { send("Inspect wallet \(address) holdings and recent activity") }
          chip("Chart", Palette.greenText) {
            draft = ""
            navigate(.token(TokenRef(mint: address, symbol: Fmt.short(address, 3), botID: id)))
          }
        }.padding(.horizontal, 12).padding(.vertical, 8).glassEffect(in: .rect(cornerRadius: 20))
          .padding(.horizontal, 16).transition(.move(edge: .bottom).combined(with: .opacity))
      }
      if !bot.messages.isEmpty, draft.isEmpty, !promptsOpen, !working {
        ScrollView(.horizontal) {
          HStack(spacing: 7) {
            if teammates > 0 {
              Button {
                send(squadPrompt)
              } label: {
                Label("Ask Squad", systemImage: "person.3").font(.ui(.caption).bold())
              }.buttonStyle(.glass).tint(Palette.purple)
            }
            ForEach(solanaActions, id: \.label) { item in
              Button {
                send(item.prompt, standalone: true)
              } label: {
                Label {
                  Text(item.label).foregroundStyle(.primary)
                } icon: {
                  Image(systemName: item.icon).foregroundStyle(item.tint)
                }.font(.ui(.caption).weight(.semibold))
              }.buttonStyle(.glass)
            }
          }.padding(.horizontal, 18).padding(.vertical, 2)
        }.scrollIndicators(.hidden)
      }
      HStack(alignment: .bottom, spacing: 4) {
        Button {
          focused = false
          withAnimation { promptVisibility = !promptsOpen }
        } label: {
          Image(systemName: promptsOpen ? "xmark" : "square.grid.2x2").frame(width: 40, height: 40)
            .background(.primary.opacity(0.06), in: Circle())
        }.accessibilityLabel(promptsOpen ? "Hide commands" : "Show commands")
        TextField("Ask \(bot.design.name) or paste a CA…", text: $draft, axis: .vertical)
          .focused($focused).lineLimit(1...6).padding(.vertical, 10).padding(.horizontal, 4)
          .accessibilityLabel("Ask " + bot.design.name)
        Button {
          send(draft)
        } label: {
          Image(systemName: "arrow.up").font(.ui(.headline)).frame(width: 40, height: 40)
            .foregroundStyle(canSend(working) ? Color.white : Color.secondary)
            .background(
              canSend(working) ? AnyShapeStyle(bot.design.avatar.tint) : AnyShapeStyle(.primary.opacity(0.06)),
              in: Circle())
        }.accessibilityLabel("Send").disabled(!canSend(working))
      }
      .buttonStyle(.plain).padding(6).glassEffect(in: .rect(cornerRadius: 26))
      .padding(.horizontal, 16).padding(.bottom, 4)
    }
    .animation(.snappy, value: address)
    .onChange(of: focused) { if focused { promptVisibility = false } }
  }
  private func canSend(_ working: Bool) -> Bool { !draft.trimmed.isEmpty && !working }
  private func chip(_ title: String, _ color: Color, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Text(title).font(.system(size: 11, weight: .heavy)).foregroundStyle(color)
        .padding(.horizontal, 12).padding(.vertical, 6).background(color.opacity(0.16), in: Capsule())
    }.buttonStyle(.plain)
  }
  private var mainnetWallet: String? { wallet.cluster == .mainnet ? wallet.address : nil }
  /** standalone: a shortcut question, sent without the thread's history. */
  private func send(_ text: String, standalone: Bool = false) {
    let text = text.trimmed
    guard !text.isEmpty, !swarm.working.contains(id) else { return }
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
    lastPrompt = text
    // The answer to a new bot's opening question ("What should I do for you?") becomes its job.
    if let bot = swarm.bots.first(where: { $0.id == id }), bot.design.role.trimmed.isEmpty,
      bot.messages.count == 1, let first = bot.messages.first, !first.user, first.title == nil
    {
      // What the user says to a new bot's greeting becomes its job.
      swarm.edit(id) { $0.design.role = String(text.prefix(400)) }
    }
    draft = ""
    promptVisibility = false
    Task { await swarm.ask(text, botID: id, wallet: mainnetWallet, standalone: standalone) }
  }
  private func handle(_ action: AgentAction) {
    switch action.type {
    case "open": if let url = action.url.flatMap(URL.init(string:)) { openURL(url) }
    case "roast": if let mint = action.mint { send("Run a full security audit on " + mint) }
    case "swap", "send": navigate(.transaction(action))
    case "order": navigate(.order(action, id))
    case "reply": if let text = action.text { send(text) }
    case "routine": if let routine = action.routine { swarm.turnOn(routine, botID: id) }
    default: break
    }
  }
}

/** One entry in a thread: the user's bubble, a bot answer with its widgets, or a routine alert card. */
struct MessageView: View {
  @Environment(Swarm.self) private var swarm
  let message: Message
  let bot: Bot
  let fresh: Bool
  var answer: String?
  @State private var revealed = false
  let onAction: (AgentAction) -> Void
  let onToken: (TokenRef) -> Void
  let onOpenBot: (String) -> Void
  var body: some View {
    if message.user {
      Text(message.text).font(.ui(.body).weight(.medium)).foregroundStyle(Color(.systemBackground))
        .textSelection(.enabled).padding(.horizontal, 16).padding(.vertical, 10)
        .background(
          .primary,
          in: UnevenRoundedRectangle(
            topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 7, topTrailingRadius: 22)
        )
        .frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 56)
    } else if let title = message.title {
      VStack(alignment: .leading, spacing: 12) {
        HStack(spacing: 8) {
          Circle().fill(Palette.amber).frame(width: 10, height: 10)
          Text(title).font(.ui(.headline))
          Spacer()
          ShareLink(item: shareText) { Image(systemName: "square.and.arrow.up").font(.ui(.footnote)) }
            .foregroundStyle(.secondary)
        }
        if !message.text.isEmpty { RichText(text: message.text, animate: fresh) }
        cards
        if let facts = message.facts, !facts.isEmpty {
          FlowRow {
            ForEach(facts, id: \.self) { fact in
              VStack(alignment: .leading, spacing: 1) {
                Text(fact.label).font(.system(size: 10)).foregroundStyle(.secondary)
                Text(fact.value).font(.caption.monospaced().bold())
              }.padding(.horizontal, 12).padding(.vertical, 6)
                .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
            }
          }
        }
        ActionList(actions: message.actions, bot: bot, onAction: onAction)
      }.padding(16).background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(.primary.opacity(0.07)))
        .contextMenu { menu }
    } else {
      VStack(alignment: .leading, spacing: 6) {
        if let handoffs = message.handoffs, !handoffs.isEmpty {
          CrewCard(handoffs: handoffs, onOpenBot: onOpenBot)
        }
        interleaved
        if let question = message.question {
          QuestionCard(question: question, answer: answer) { onAction(.reply($0)) }
        }
        if let facts = message.facts, !facts.isEmpty {
          FlowRow {
            ForEach(facts, id: \.self) { fact in
              Text("\(fact.label): \(fact.value)").font(.ui(.caption2).weight(.medium)).foregroundStyle(.secondary)
                .lineLimit(1).truncationMode(.middle)
                .padding(.horizontal, 12).padding(.vertical, 4)
                .background(Color(.tertiarySystemFill), in: Capsule())
            }
          }
        }
        if !message.sources.isEmpty {
          Text(message.sources.joined(separator: " · ")).font(.ui(.caption2)).foregroundStyle(.secondary)
        }
        ActionList(actions: message.actions, bot: bot, onAction: onAction)
      }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 4)
    }
  }
  /**
   * The reply as chat bubbles, one per paragraph (a list stays in one), with each card set right after the
   * paragraph that talks about it, like a link preview in Messages.
   */
  @ViewBuilder private var interleaved: some View {
    let text = message.question.map { $0.text == message.text ? "" : message.text } ?? message.text
    let segments = ReplyLayout.segments(text, message.cards ?? [])
    let items = ReplyLayout.bubbles(segments)
    ForEach(Array(items.enumerated()), id: \.offset) { index, item in
      Group {
        switch item {
        case .text(let chunk, _):
          Bubble(last: index == items.count - 1 || { if case .cards = items[index + 1] { return true } else { return false } }()) {
            // One text size in every bubble, as in Messages.
            RichText(text: chunk, animate: fresh && index == 0, lead: false)
          }.contextMenu { menu }
        case .cards(let cards):
          BotCards(cards: cards, botID: bot.id, onAction: onAction, onToken: onToken)
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Theme.border))
        }
      }.opacity(index == 0 || revealed || !fresh ? 1 : 0)
    }
    .task(id: message.id) {
      guard fresh, !revealed, let first = items.first, case .text(let chunk, _) = first, items.count > 1
      else { revealed = true; return }
      let step = max(2, chunk.count / 90)
      try? await Task.sleep(for: .milliseconds(min(2400, chunk.count / step * 24)))
      withAnimation(.easeOut(duration: 0.35)) { revealed = true }
    }
  }
  @ViewBuilder private var cards: some View {
    if let cards = message.cards, !cards.isEmpty {
      BotCards(cards: cards, botID: bot.id, onAction: onAction, onToken: onToken)
    }
  }
  @ViewBuilder private var menu: some View {
    Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = shareText }
    ShareLink(item: shareText)
  }
  private var shareText: String {
    let facts = (message.facts ?? []).map { "\($0.label): \($0.value)" }.joined(separator: "\n")
    return [message.title ?? "", message.text, facts].filter { !$0.isEmpty }.joined(separator: "\n\n")
  }
  private func thought(_ ms: Int) -> String {
    let seconds = max(1, Int((Double(ms) / 1000).rounded()))
    return seconds < 60 ? "\(seconds)s" : "\(seconds / 60)m \(seconds % 60)s"
  }
}

/** Bot prose: a lead line, bullet items and highlighted caveats. New answers reveal word by word. */
struct RichText: View {
  let text: String
  let animate: Bool
  /** Whether the first line is the answer's lead, drawn a little stronger. */
  var lead = true
  @State private var shown: Int?
  @Environment(\.accessibilityReduceMotion) private var reduced
  var body: some View {
    let visible = shown.map { String(text.prefix($0)) } ?? text
    let lines = visible.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter {
      !$0.isEmpty
    }
    VStack(alignment: .leading, spacing: 8) {
      ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
        row(line, index)
      }
    }
    .textSelection(.enabled)
    .task(id: text) {
      guard animate, !reduced, shown == nil, text.count > 40 else { return }
      shown = 0
      let step = max(2, text.count / 90)
      while let count = shown, count < text.count {
        do { try await Task.sleep(for: .milliseconds(24)) } catch { break }
        let next = min(text.count, count + step)
        let rest = text.dropFirst(next)
        shown = rest.firstIndex(of: " ").map { text.distance(from: text.startIndex, to: $0) } ?? text.count
      }
      shown = nil
    }
  }
  @ViewBuilder private func row(_ line: String, _ index: Int) -> some View {
    let bullet = line.hasPrefix("- ") || line.hasPrefix("• ") || line.hasPrefix("* ")
    let clean = bullet ? String(line.dropFirst(2)) : line
    if !bullet, index > 0 || !lead,
      clean.lowercased().contains(/^(caveat|main caveat|risk|warning|note)\b/)
    {
      Label {
        Text(clean).font(.ui(.subheadline))
      } icon: {
        Image(systemName: "exclamationmark.circle").foregroundStyle(Palette.amberText)
      }.padding(.horizontal, 12).padding(.vertical, 10).frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.amber.opacity(0.12), in: RoundedRectangle(cornerRadius: 16))
    } else if bullet {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Circle().fill(Palette.blue).frame(width: 6, height: 6).alignmentGuide(.firstTextBaseline) { $0[.bottom] }
        Text(LocalizedStringKey(clean)).font(.ui(.body))
      }
    } else {
      Text(LocalizedStringKey(clean)).font(index == 0 && lead ? .ui(size: 17, weight: .medium) : .ui(.body))
        .foregroundStyle(.primary.opacity(index == 0 && lead ? 1 : 0.9))
    }
  }
}

/** Proposed routines and Jupiter orders as tickets, then quick replies, swaps and links as pills. */
struct ActionList: View {
  @Environment(Swarm.self) private var swarm
  let actions: [AgentAction]
  let bot: Bot
  let onAction: (AgentAction) -> Void
  var body: some View {
    let tickets = actions.filter { $0.type == "routine" || $0.type == "order" }
    let pills = actions.filter { $0.type != "routine" && $0.type != "order" }
    if !actions.isEmpty {
      VStack(alignment: .leading, spacing: 8) {
        ForEach(Array(tickets.enumerated()), id: \.offset) { _, action in
          if let routine = action.routine {
            let on = swarm.bots.first { $0.id == bot.id }?.routines.contains { $0.id == routine.id } == true
            HStack(spacing: 12) {
              Image(systemName: "bell").foregroundStyle(Palette.blue).frame(width: 36, height: 36)
                .background(Palette.blue.opacity(0.14), in: Circle())
              VStack(alignment: .leading, spacing: 1) {
                Text("BACKGROUND WATCH").font(.system(size: 10, weight: .semibold)).tracking(0.6)
                  .foregroundStyle(.secondary)
                Text(routine.title).font(.ui(.subheadline).weight(.semibold)).lineLimit(2)
              }
              Spacer()
              Button(on ? "On" : "Turn on") { onAction(action) }.font(.ui(.caption).bold())
                .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).disabled(on)
            }.padding(.horizontal, 16).padding(.vertical, 12).glassEffect(in: .rect(cornerRadius: 22))
          } else {
            VStack(alignment: .leading, spacing: 10) {
              HStack {
                Label(
                  action.kind == "dca" ? "JUPITER DCA ORDER" : "JUPITER LIMIT ORDER", systemImage: "repeat"
                ).font(.ui(.caption).weight(.semibold)).foregroundStyle(.secondary)
                Spacer()
                Text("~$\(Int(action.usdValue ?? 0))").font(.caption.monospaced().weight(.semibold))
                  .foregroundStyle(.secondary)
              }
              Text(
                "\(Fmt.amount(action.inputAmount ?? 0)) \(action.inputSymbol ?? "") → \(action.outputSymbol ?? "")"
              ).font(.ui(.subheadline).bold())
              Button {
                onAction(action)
              } label: {
                Text("Review & Sign").font(.ui(.subheadline).bold()).frame(maxWidth: .infinity)
              }.buttonStyle(.borderedProminent).buttonBorderShape(.capsule)
            }.padding(16).glassEffect(in: .rect(cornerRadius: 22))
          }
        }
        if !pills.isEmpty {
          FlowRow(spacing: 8) {
            ForEach(Array(pills.enumerated()), id: \.offset) { _, action in
              let primary = ["swap", "send", "order"].contains(action.type)
              Button(label(action)) { onAction(action) }.font(.ui(.subheadline).weight(primary ? .semibold : .medium))
                .buttonBorderShape(.capsule)
                .modifier(PillStyle(primary: primary))
            }
          }
        }
      }
    }
  }
  private func label(_ action: AgentAction) -> String {
    switch action.type {
    case "open": return action.label ?? "Open source"
    case "roast": return "Roast it"
    case "swap":
      let symbol = action.symbol ?? "token"
      return action.side == "sell"
        ? "Sell " + (action.sellPct.map { "\($0)% of " } ?? "") + symbol
        : "Buy " + (action.amountSol.map { "\($0.formatted()) SOL of " } ?? "") + symbol
    case "send": return "Send \(action.amountSol?.formatted() ?? "") SOL"
    case "reply": return action.text ?? ""
    default: return action.type
    }
  }
}
private struct PillStyle: ViewModifier {
  let primary: Bool
  func body(content: Content) -> some View {
    if primary { content.buttonStyle(.borderedProminent) } else { content.buttonStyle(.bordered) }
  }
}

/** The bot's progress while it works: the current step, with a light sweeping across it. */
struct ThinkingView: View {
  let avatar: Avatar
  let steps: [String]
  @State private var index = 0
  @State private var sweep = false
  @Environment(\.accessibilityReduceMotion) private var reduced
  var body: some View {
    HStack(spacing: 10) {
      OwlAvatar(avatar: avatar, size: 26)
      Text(steps[min(index, steps.count - 1)]).font(.ui(.subheadline).weight(.semibold))
        .foregroundStyle(.secondary)
        .overlay {
          if !reduced {
            GeometryReader { geo in
              LinearGradient(colors: [.clear, .primary, .clear], startPoint: .leading, endPoint: .trailing)
                .frame(width: geo.size.width * 0.4)
                .offset(x: sweep ? geo.size.width : -geo.size.width * 0.4)
            }.mask(
              Text(steps[min(index, steps.count - 1)]).font(.ui(.subheadline).weight(.semibold)))
          }
        }
        .id(index).transition(.push(from: .bottom).combined(with: .opacity))
    }
    .accessibilityElement(children: .combine).accessibilityLabel("Working: " + steps[min(index, steps.count - 1)])
    .onAppear {
      guard !reduced else { return }
      withAnimation(.easeInOut(duration: 1.6).repeatForever(autoreverses: false)) { sweep = true }
    }
    .task {
      while index < steps.count - 1 {
        do { try await Task.sleep(for: .milliseconds(2200)) } catch { return }
        withAnimation(.snappy) { index += 1 }
      }
    }
  }
}

struct BotProfile: View {
  @Environment(Swarm.self) private var swarm
  @Environment(Wallet.self) private var wallet
  @Environment(RoutineService.self) private var routineService
  let id: String
  let removed: () -> Void
  @State private var deleting = false
  @State private var sharing = false
  @State private var shareError: String?
  @State private var role = ""
  @State private var routineRemoval: Routine?
  @AppStorage("localAlerts") private var alerts = false
  @FocusState private var editingRole: Bool
  var body: some View {
    if let bot = swarm.bots.first(where: { $0.id == id }) {
      let design = Binding(
        get: { swarm.bots.first { $0.id == id }?.design ?? bot.design },
        set: { new in swarm.edit(id) { $0.design = new } })
      let skills = bot.design.skills.isEmpty ? skillBlurbs.map(\.id) : bot.design.skills
      ScrollView {
        VStack(alignment: .leading, spacing: 32) {
          IdentityForm(design: design, showsTitle: true)

          group("Personality") {
            WrapLayout(spacing: 8) {
              ForEach(personas, id: \.id) { persona in
                let selected = persona.id == bot.design.persona
                Button(persona.label) { design.wrappedValue.persona = persona.id }
                  .font(.ui(size: 14, weight: selected ? .semibold : .regular, relativeTo: .subheadline))
                  .foregroundStyle(selected ? Theme.onAccent : Theme.accent)
                  .padding(.horizontal, 16).padding(.vertical, 10)
                  .background(selected ? Theme.accent : Theme.surface, in: Capsule())
                  .buttonStyle(PressStyle())
                  .accessibilityAddTraits(selected ? .isSelected : [])
                  .accessibilityHint(persona.tagline)
              }
            }
          }

          group("Role") {
            TextField(
              "What it focuses on, what it checks first, how it answers", text: $role, axis: .vertical
            )
            .font(.ui(.body)).lineLimit(4...12).focused($editingRole)
            .frame(minHeight: 88, alignment: .topLeading)
            .field(22)
            .onChange(of: editingRole) { if !editingRole { save(role) } }
            .onSubmit { save(role) }
            .accessibilityLabel("Role")
          }

          group("Skills") {
            VStack(spacing: 0) {
              ForEach(Array(skillBlurbs.enumerated()), id: \.element.id) { index, skill in
                Toggle(
                  isOn: Binding(
                    get: { skills.contains(skill.id) },
                    set: { _ in toggle(skill.id, in: skills) })
                ) {
                  VStack(alignment: .leading, spacing: 1) {
                    Text(skill.label).font(.ui(.body)).foregroundStyle(Theme.accent)
                    Text(skill.blurb).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
                  }
                }
                .padding(.vertical, 12)
                if index < skillBlurbs.count - 1 { Divider().overlay(Theme.border) }
              }
            }.padding(.horizontal, 16).panel()
          }

          group("Routines") {
            VStack(spacing: 0) {
              if bot.routines.isEmpty {
                Text(
                  "None yet. Ask in chat, e.g. “every morning at 9 tell me what top traders are doing” or “ping me if JUP drops below $0.15”. Routines keep running when the app is closed."
                )
                .font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted).lineSpacing(2)
                .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 16)
              }
              ForEach(Array(bot.routines.enumerated()), id: \.element.id) { index, routine in
                HStack(alignment: .top, spacing: 12) {
                  VStack(alignment: .leading, spacing: 2) {
                    Text(routine.title).font(.ui(.body)).foregroundStyle(Theme.accent)
                    Text(
                      routineService.statuses[routine.id]?.lastStatus
                        ?? (routine.enabled ? "Waiting for its first run" : "Off")
                    ).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
                    Button("Delete") { routineRemoval = routine }
                      .font(.ui(size: 14, weight: .medium, relativeTo: .subheadline))
                      .foregroundStyle(Theme.danger).padding(.top, 4)
                      .accessibilityLabel("Delete routine: " + routine.title)
                  }
                  Spacer(minLength: 0)
                  Toggle(routine.title, isOn: Binding(get: { routine.enabled }, set: { setRoutine(routine.id, $0) }))
                    .labelsHidden()
                }
                .padding(.vertical, 12)
                if index < bot.routines.count - 1 { Divider().overlay(Theme.border) }
              }
            }.padding(.horizontal, 16).panel()
            if !bot.routines.isEmpty, !alerts {
              Text(
                "Turn on alerts in Settings to be notified while the app is closed. Results also appear here when you open the app."
              ).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
            }
            if let err = swarm.routineError {
              Text(err).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.danger)
            }
          }

          group("Memory") {
            VStack(spacing: 0) {
              if bot.notes.isEmpty {
                Text("Nothing yet. Tell it about your wallets, limits or preferences, or say “remember …”.")
                  .font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
                  .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 16)
              }
              ForEach(Array(bot.notes.enumerated()), id: \.offset) { index, note in
                HStack(spacing: 12) {
                  Text(note).font(.ui(.body)).foregroundStyle(Theme.accent)
                    .frame(maxWidth: .infinity, alignment: .leading)
                  Button("Forget") { swarm.edit(id) { $0.notes.removeAll { $0 == note } } }
                    .font(.ui(size: 14, weight: .medium, relativeTo: .subheadline))
                    .foregroundStyle(Theme.muted)
                    .accessibilityLabel("Forget: " + note)
                }.padding(.vertical, 12)
                if index < bot.notes.count - 1 { Divider().overlay(Theme.border) }
              }
            }.padding(.horizontal, 16).panel()
          }

          if bot.kind != nil || !bot.design.role.isEmpty {
            VStack(spacing: 0) {
              Toggle(isOn: Binding(get: { bot.active }, set: { swarm.setActive(id, $0) })) {
                Text("Active").font(.ui(.body)).foregroundStyle(Theme.accent)
              }.padding(.vertical, 12)
              Divider().overlay(Theme.border)
              Button {
                Task {
                  await swarm.ask(
                    bot.design.role.trimmed.isEmpty ? "Give me a briefing." : bot.design.role,
                    botID: id, wallet: wallet.cluster == .mainnet ? wallet.address : nil)
                }
              } label: {
                Text(swarm.working.contains(id) ? "Working…" : "Run now").font(.ui(.body))
                  .foregroundStyle(swarm.working.contains(id) ? Theme.muted : Theme.accent)
                  .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 16)
                  .contentShape(Rectangle())
              }
              .buttonStyle(.plain).disabled(swarm.working.contains(id))
            }.padding(.horizontal, 16).panel()
          }

          VStack(spacing: 8) {
            Button(sharing ? "Sharing…" : "Share " + bot.design.name) { Task { await share(bot) } }
              .buttonStyle(OutlineButton()).disabled(sharing)
            Text("Shares its setup, role, skills and routines. Its memory of you and your chats stay on this phone.")
              .font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
              .multilineTextAlignment(.center).frame(maxWidth: .infinity)
            if let shareError {
              Text(shareError).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.danger)
                .frame(maxWidth: .infinity)
            }
          }

          Button("Delete agent") { deleting = true }.buttonStyle(OutlineButton(tint: Theme.danger))
        }
        .padding(24)
      }
      .scrollDismissesKeyboard(.interactively)
      .screen()
      .navigationTitle("Profile").navigationBarTitleDisplayMode(.inline)
      .onAppear { role = bot.design.role }
      .onDisappear { save(role) }
      .alert("Delete \(bot.design.name)?", isPresented: $deleting) {
        Button("Delete", role: .destructive) {
          removed()
          swarm.bots.removeAll { $0.id == id }
        }
        Button("Cancel", role: .cancel) {}
      } message: {
        Text("The agent and its whole conversation are removed from this phone.")
      }
      .alert(
        "Delete this routine?",
        isPresented: Binding(get: { routineRemoval != nil }, set: { if !$0 { routineRemoval = nil } })
      ) {
        Button("Delete", role: .destructive) {
          if let routine = routineRemoval { swarm.edit(id) { $0.routines.removeAll { $0.id == routine.id } } }
        }
        Button("Cancel", role: .cancel) {}
      } message: {
        Text(routineRemoval?.title ?? "")
      }
    } else {
      ContentUnavailableView("Agent removed", systemImage: "bubble.left")
    }
  }
  private func group<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Eyebrow(title)
      content()
    }
  }
  private func save(_ text: String) {
    let trimmed = String(text.trimmed.prefix(800))
    guard swarm.bots.first(where: { $0.id == id })?.design.role != trimmed else { return }
    swarm.edit(id) { $0.design.role = trimmed }
  }
  private func setRoutine(_ routineID: String, _ enabled: Bool) {
    swarm.edit(id) { current in
      if let i = current.routines.firstIndex(where: { $0.id == routineID }) {
        current.routines[i].enabled = enabled
        if enabled { current.routines[i].resumedAt = Date().timeIntervalSince1970 * 1000 }
      }
    }
  }
  /** Keeps at least one skill on; all of them is stored as none, so new skills reach the bot too. */
  private func toggle(_ skill: String, in skills: [String]) {
    let next = skills.contains(skill) ? skills.filter { $0 != skill } : skills + [skill]
    guard !next.isEmpty else { return }
    swarm.edit(id) { $0.design.skills = next.count == skillBlurbs.count ? [] : next }
  }
  private func share(_ bot: Bot) async {
    shareError = nil
    sharing = true
    defer { sharing = false }
    do {
      let code = try await API.share(bot)
      let text =
        "Add my Hoot agent \(bot.design.name): hoot://import/\(code)\nOr in Hoot, tap New agent and enter code \(code)."
      present(UIActivityViewController(activityItems: [text], applicationActivities: nil))
    } catch { shareError = error.localizedDescription }
  }
  private func present(_ controller: UIViewController) {
    guard
      let root = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
        .flatMap(\.windows).first(where: \.isKeyWindow)?.rootViewController
    else { return }
    var top = root
    while let next = top.presentedViewController { top = next }
    top.present(controller, animated: true)
  }
}

struct ActivityView: View {
  @Environment(Swarm.self) private var swarm
  var body: some View {
    let reports = swarm.bots.flatMap { bot in bot.messages.filter { !$0.user }.map { (bot, $0) } }
      .sorted { $0.1.date > $1.1.date }
    Group {
      if reports.isEmpty {
        ContentUnavailableView(
          "All quiet", systemImage: "bell",
          description: Text("Reports from your agents will appear here."))
      } else {
        List {
          ForEach(reports, id: \.1.id) { bot, message in
            NavigationLink(value: Destination.chat(bot.id)) {
              HStack {
                OwlAvatar(avatar: bot.design.avatar, size: 42)
                VStack(alignment: .leading, spacing: 4) {
                  Text(bot.design.name).font(.ui(.headline))
                  Text(message.text).font(.ui(.subheadline)).lineLimit(2)
                  Text(message.date, style: .relative).font(.ui(.caption)).foregroundStyle(.secondary)
                }
                if !message.read {
                  Circle().fill(.blue).frame(width: 8, height: 8).accessibilityLabel("Unread")
                }
              }
            }
          }
        }.toolbar { Button("Mark all read") { for bot in swarm.bots { swarm.markRead(bot.id) } } }
      }
    }.navigationTitle("Activity")
  }
}

/** Splits a reply into paragraphs and cards, each card after the paragraph that names it. */
enum ReplyLayout {
  enum Segment {
    case text(String, lead: Bool)
    case cards([BotCard])
  }
  /** Splits each text segment into one bubble per paragraph; consecutive list lines share a bubble. */
  static func bubbles(_ segments: [Segment]) -> [Segment] {
    var out: [Segment] = []
    for segment in segments {
      guard case .text(let chunk, let lead) = segment else { out.append(segment); continue }
      var groups: [[String]] = []
      for line in chunk.split(separator: "\n").map({ $0.trimmingCharacters(in: .whitespaces) }) where !line.isEmpty {
        let bullet = line.range(of: #"^([-•*·]|\d{1,2}[.)])\s"#, options: .regularExpression) != nil
        let previous = groups.last?.last.map { $0.range(of: #"^([-•*·]|\d{1,2}[.)])\s"#, options: .regularExpression) != nil } ?? false
        if bullet && previous { groups[groups.count - 1].append(line) } else { groups.append([line]) }
      }
      for (index, group) in groups.enumerated() {
        out.append(.text(group.joined(separator: "\n"), lead: lead && index == 0))
      }
    }
    return out
  }
  static func segments(_ text: String, _ cards: [BotCard]) -> [Segment] {
    var lines = text.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    // The cards already list every item, so a bulleted or numbered list in the text would show it twice.
    if !cards.isEmpty {
      lines.removeAll { $0.range(of: #"^([-•*·]|\d{1,2}[.)])\s"#, options: .regularExpression) != nil }
    }
    let text = lines.joined(separator: "\n")
    guard !cards.isEmpty else { return lines.isEmpty ? [] : [.text(text, lead: true)] }
    guard !lines.isEmpty else { return [.cards(cards)] }
    let lowered = lines.map { $0.lowercased() }
    var after: [Int: [BotCard]] = [:]
    for card in cards {
      let keys = card.keywords.map { $0.lowercased() }.filter { $0.count >= 3 }
      var index = lowered.firstIndex { line in keys.contains { line.contains($0) } } ?? 0
      // Never split a bulleted list.
      while index + 1 < lines.count, bullet(lines[index]), bullet(lines[index + 1]) { index += 1 }
      after[index, default: []].append(card)
    }
    var segments: [Segment] = []
    var chunk: [String] = []
    for (index, line) in lines.enumerated() {
      chunk.append(line)
      if let placed = after[index] {
        segments.append(.text(chunk.joined(separator: "\n"), lead: segments.isEmpty))
        segments.append(.cards(placed))
        chunk = []
      }
    }
    if !chunk.isEmpty { segments.append(.text(chunk.joined(separator: "\n"), lead: segments.isEmpty)) }
    return segments
  }
  private static func bullet(_ line: String) -> Bool {
    line.hasPrefix("- ") || line.hasPrefix("• ") || line.hasPrefix("* ")
  }
}

/**
 * A question from the bot, asked the way Claude asks: the question, then numbered answers to tap,
 * and a line to write something else. Once answered it shows the answer and steps back.
 */
struct QuestionCard: View {
  let question: Question
  let answer: String?
  let send: (String) -> Void
  @State private var chosen: String?
  @State private var other = ""
  @FocusState private var writing: Bool
  var body: some View {
    let picked = answer ?? chosen
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 8) {
        Image(systemName: "questionmark.bubble").font(.system(size: 13, weight: .semibold))
          .foregroundStyle(Theme.muted)
        Text(picked == nil ? "Question" : "Answered").font(.ui(size: 13, weight: .semibold, relativeTo: .footnote))
          .foregroundStyle(Theme.muted)
      }.padding(.bottom, 8)
      Text(question.text).font(.ui(size: 17, weight: .semibold, relativeTo: .headline))
        .foregroundStyle(Theme.accent).fixedSize(horizontal: false, vertical: true).padding(.bottom, 12)
      VStack(spacing: 6) {
        ForEach(Array(question.options.enumerated()), id: \.offset) { index, option in
          let selected = picked == option
          Button {
            guard picked == nil else { return }
            chosen = option
            send(option)
          } label: {
            HStack(spacing: 12) {
              Text("\(index + 1)").font(.ui(size: 13, weight: .semibold, relativeTo: .footnote))
                .foregroundStyle(selected ? Theme.onAccent : Theme.muted)
                .frame(width: 26, height: 26)
                .background(selected ? Theme.accent : Theme.fill, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
              Text(option).font(.ui(size: 16, weight: selected ? .semibold : .regular, relativeTo: .body))
                .foregroundStyle(Theme.accent).multilineTextAlignment(.leading)
              Spacer(minLength: 0)
              if selected {
                Image(systemName: "checkmark").font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.accent)
              }
            }
            .padding(.horizontal, 12).padding(.vertical, 10)
            .background(
              RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(selected ? Theme.fill : Color.clear))
            .overlay(
              RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(selected ? Theme.accent.opacity(0.6) : Theme.border))
            .contentShape(Rectangle())
          }
          .buttonStyle(PressStyle())
          .opacity(picked != nil && !selected ? 0.45 : 1)
          .disabled(picked != nil)
          .accessibilityLabel("Answer \(index + 1): \(option)")
          .accessibilityAddTraits(selected ? .isSelected : [])
        }
        if picked == nil {
          HStack(spacing: 12) {
            Image(systemName: "pencil").font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.muted)
              .frame(width: 26, height: 26).background(Theme.fill, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            TextField("Something else", text: $other, axis: .vertical).font(.ui(size: 16))
              .lineLimit(1...4).focused($writing).submitLabel(.send)
              .onSubmit(sendOther)
            if !other.trimmed.isEmpty {
              Button(action: sendOther) {
                Image(systemName: "arrow.up").font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.onAccent)
                  .frame(width: 28, height: 28).background(Theme.accent, in: Circle())
              }.accessibilityLabel("Send answer")
            }
          }
          .padding(.horizontal, 12).padding(.vertical, 8)
          .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.border, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
        } else if let picked, !question.options.contains(picked) {
          HStack(spacing: 12) {
            Image(systemName: "checkmark").font(.system(size: 12, weight: .bold)).foregroundStyle(Theme.onAccent)
              .frame(width: 26, height: 26).background(Theme.accent, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            Text(picked).font(.ui(size: 16, weight: .semibold)).foregroundStyle(Theme.accent).lineLimit(3)
            Spacer(minLength: 0)
          }
          .padding(.horizontal, 12).padding(.vertical, 10)
          .background(Theme.fill, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
      }
    }
    .padding(16).card(22)
    .animation(.spring(duration: 0.3, bounce: 0), value: picked)
  }
  private func sendOther() {
    let text = other.trimmed
    guard !text.isEmpty, answer == nil, chosen == nil else { return }
    chosen = text
    writing = false
    send(text)
  }
}

/** An agent's chat bubble, in the style of Messages: the last one in a run gets the small tail corner. */
struct Bubble<Content: View>: View {
  var last = true
  @ViewBuilder let content: Content
  var body: some View {
    content
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, 16).padding(.vertical, 11)
      .background(
        Theme.fill,
        in: UnevenRoundedRectangle(
          topLeadingRadius: 22, bottomLeadingRadius: last ? 7 : 22, bottomTrailingRadius: 22,
          topTrailingRadius: 22, style: .continuous)
      )
      .frame(maxWidth: .infinity, alignment: .leading).padding(.trailing, 40)
  }
}
