import SwiftUI

struct BotsHome: View {
  @AppStorage("firstAgentSeen") private var firstAgentSeen = false
  @Environment(Swarm.self) private var swarm
  @Environment(Wallet.self) private var wallet
  @State private var removal: Bot?
  @State private var balance: Double?
  @State private var balanceError = false
  @State private var depositing = false
  @State private var appeared = false
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) {
        VStack(alignment: .leading, spacing: 24) {
          balanceRow
          jobs
        }
        .opacity(appeared ? 1 : 0).offset(y: appeared ? 0 : 12)
        if swarm.bots.isEmpty { empty } else { list }
      }
      .padding(.top, 12).padding(.bottom, 64)
    }
    .scrollIndicators(.hidden)
    .safeAreaInset(edge: .top, spacing: 0) { header }
    .screen()
    .toolbar(.hidden, for: .navigationBar)
    .onAppear { withAnimation(.easeOut(duration: 0.32)) { appeared = true } }
    .alert("Deposit", isPresented: $depositing) {
      if let address = wallet.address {
        ShareLink("Share address", item: address)
      }
      Button("Close", role: .cancel) {}
    } message: {
      Text("Send SOL or any Solana token to your wallet address:\n\n" + (wallet.address ?? ""))
    }
    .alert(
      "Delete \(removal?.design.name ?? "bot")?",
      isPresented: Binding(get: { removal != nil }, set: { if !$0 { removal = nil } })
    ) {
      Button("Delete", role: .destructive) {
        if let id = removal?.id { swarm.bots.removeAll { $0.id == id } }
      }
      Button("Cancel", role: .cancel) {}
    } message: {
      Text("The agent and its whole conversation are removed from this phone.")
    }
    .task(id: (wallet.address ?? "") + wallet.cluster.endpoint.absoluteString) {
      balance = nil
      balanceError = false
      if let address = wallet.address {
        do {
          let value =
            wallet.cluster == .mainnet
            ? try await Ledger.worth(address, endpoint: wallet.cluster.endpoint)
            : try await Ledger.balance(address, wallet.cluster.endpoint)
          try Task.checkCancellation()
          balance = value
        } catch { if !Task.isCancelled { balanceError = true } }
      }
    }
  }

  private var header: some View {
    HStack {
      Image("Owl").resizable().scaledToFit().frame(width: 42, height: 42).accessibilityLabel("Hoot")
      Spacer()
      NavigationLink(value: Destination.orders) {
        Image(systemName: "repeat").font(.system(size: 19, weight: .medium))
          .frame(width: 44, height: 44)
      }.accessibilityLabel("Your orders")
      NavigationLink(value: Destination.activity) {
        Image(systemName: "bell.fill").font(.system(size: 19))
          .frame(width: 44, height: 44)
          .overlay(alignment: .topTrailing) {
            if unreadTotal > 0 {
              Text(unreadTotal > 99 ? "99+" : "\(unreadTotal)")
                .font(.ui(size: 11, weight: .bold, relativeTo: .caption2)).foregroundStyle(.white)
                .padding(.horizontal, 5).frame(minWidth: 20, minHeight: 20)
                .background(Color.red, in: Capsule()).offset(x: -2, y: 2)
            }
          }
      }.accessibilityLabel(unreadTotal > 0 ? "Activity, \(unreadTotal) unread" : "Activity")
    }
    .foregroundStyle(Theme.muted)
    .padding(.horizontal, 20).padding(.top, 10).padding(.bottom, 8)
    .background(Theme.background)
  }

  private var unreadTotal: Int {
    swarm.bots.reduce(0) { $0 + $1.messages.filter { !$0.read && !$0.user }.count }
  }

  @ViewBuilder private var balanceRow: some View {
    HStack(spacing: 16) {
      if wallet.address != nil {
        let (whole, cents) = split(balance)
        VStack(alignment: .leading, spacing: 2) {
          (Text(whole) + Text(cents).foregroundStyle(Theme.muted))
            .font(.ui(size: 34, weight: .bold, relativeTo: .largeTitle)).tracking(-0.8)
            .monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
            .foregroundStyle(Theme.accent)
          Text(
            balance != nil
              ? (balanceError ? "Last known wallet balance" : "Wallet balance")
              : (balanceError ? "Balance unavailable" : "Loading balance…")
          ).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
        }
        .accessibilityElement(children: .combine)
        Spacer(minLength: 0)
        Button("Deposit") { depositing = true }
          .font(.ui(size: 16, weight: .semibold))
          .foregroundStyle(Theme.onAccent)
          .frame(minWidth: 120, minHeight: 46).padding(.horizontal, 22)
          .background(Theme.accent, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
          .buttonStyle(PressStyle())
      } else {
        VStack(alignment: .leading, spacing: 2) {
          (Text("$0") + Text(".00"))
            .font(.ui(size: 34, weight: .bold, relativeTo: .largeTitle)).tracking(-0.8)
            .foregroundStyle(Theme.muted)
          Text("Connect to see your balance").font(.ui(size: 14, relativeTo: .subheadline))
            .foregroundStyle(Theme.muted)
        }
        Spacer(minLength: 0)
        Button("Connect wallet") { Task { await wallet.connect() } }
          .buttonStyle(PrimaryButton(compact: true))
      }
    }.padding(.horizontal, 20)
  }

  /** The balance split so the cents can be shown quieter than the whole amount. */
  private func split(_ value: Double?) -> (String, String) {
    guard let value else { return ("$–", "") }
    if wallet.cluster != .mainnet {
      return (value.formatted(.number.precision(.fractionLength(0...4))), " SOL")
    }
    let text = value.formatted(.number.precision(.fractionLength(2)).grouping(.automatic))
    let parts = text.split(separator: Locale.current.decimalSeparator?.first ?? ".", maxSplits: 1)
    return ("$" + String(parts.first ?? ""), parts.count > 1 ? "." + parts[1] : "")
  }

  /** Story-style row of bots to add: a blank one first, then one per job the swarm lacks. */
  private var jobs: some View {
    ScrollView(.horizontal) {
      HStack(alignment: .top, spacing: 16) {
        NavigationLink(value: Destination.create(nil)) {
          VStack(spacing: 8) {
            Image(systemName: "plus").font(.system(size: 22, weight: .regular))
              .foregroundStyle(Theme.accent)
              .frame(width: 64, height: 64).card(32)
            Text("New").font(.ui(size: 12, weight: .medium, relativeTo: .caption))
              .foregroundStyle(Theme.accent)
          }
        }.buttonStyle(PressStyle()).accessibilityLabel("New agent")
        ForEach(Job.all.filter { job in !swarm.bots.contains { $0.kind == job.id } }) { job in
          NavigationLink(value: Destination.create(job.id)) {
            VStack(spacing: 8) {
              OwlAvatar(avatar: job.avatar, size: 64)
              Text(job.short).font(.ui(size: 12, weight: .medium, relativeTo: .caption))
                .foregroundStyle(Theme.muted)
            }
          }.buttonStyle(PressStyle()).accessibilityLabel("New " + job.name)
        }
      }.padding(.horizontal, 20).padding(.vertical, 2)
    }.scrollIndicators(.hidden)
  }

  private var empty: some View {
    VStack(spacing: 16) {
      Image("Owl").resizable().scaledToFit().frame(width: 60, height: 60).accessibilityHidden(true)
      Text("Create your first agent").font(.ui(size: 24, weight: .bold, relativeTo: .title))
        .foregroundStyle(Theme.accent).multilineTextAlignment(.center)
      NavigationLink("Create an agent", value: Destination.create(nil))
        .buttonStyle(PrimaryButton(compact: true))
      if !StarterAgent.all.isEmpty {
        Button("Browse agents") { firstAgentSeen = false }
          .font(.ui(.headline)).foregroundStyle(Theme.muted)
      }
    }.frame(maxWidth: .infinity).padding(24)
  }

  private var list: some View {
    VStack(alignment: .leading, spacing: 10) {
      Heading("Your agents")
      ForEach(Array(sorted.enumerated()), id: \.element.id) { index, bot in
        NavigationLink(value: Destination.chat(bot.id)) { BotRow(bot: bot) }
          .buttonStyle(PressStyle())
          .opacity(appeared ? 1 : 0).offset(y: appeared ? 0 : 12)
          .animation(.easeOut(duration: 0.32).delay(0.06 + Double(index) * 0.045), value: appeared)
          .contextMenu {
            Button(bot.pinned ? "Unpin" : "Pin", systemImage: "pin") {
              swarm.edit(bot.id) { $0.pinned.toggle() }
            }
            if bot.kind != nil {
              Button(bot.active ? "Pause" : "Resume", systemImage: bot.active ? "pause" : "play") {
                swarm.setActive(bot.id, !bot.active)
              }
            }
            Button("Delete", systemImage: "trash", role: .destructive) { removal = bot }
          }
      }
    }.padding(.horizontal, 16)
  }

  private var sorted: [Bot] {
    swarm.bots.sorted {
      if $0.pinned != $1.pinned { return $0.pinned }
      return ($0.messages.last?.date ?? $0.created) > ($1.messages.last?.date ?? $1.created)
    }
  }
}

/** One bot in the home list, laid out like the Android row. */
struct BotRow: View {
  @Environment(Swarm.self) private var swarm
  let bot: Bot
  var body: some View {
    let unread = bot.messages.filter { !$0.read && !$0.user }.count
    let paused = !bot.active && bot.kind != nil
    let failure = swarm.failures[bot.id]
    HStack(spacing: 12) {
      LiveOwl(avatar: bot.design.avatar, size: 56, dimmed: paused)
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 8) {
          Text(bot.design.name).font(.ui(size: 17, weight: .semibold, relativeTo: .headline))
            .foregroundStyle(Theme.accent).lineLimit(1)
          if bot.pinned {
            Image(systemName: "pin.fill").font(.system(size: 10)).foregroundStyle(Theme.muted)
          }
          if swarm.working.contains(bot.id) { Pulse() }
          Spacer(minLength: 0)
          Text(shortAgo(bot.messages.last?.date ?? bot.created))
            .font(.ui(.caption)).foregroundStyle(Theme.muted)
        }
        HStack(spacing: 8) {
          Text(preview(failure))
            .font(.ui(size: 14, weight: unread > 0 && failure == nil ? .medium : .regular, relativeTo: .subheadline))
            .foregroundStyle(failure != nil ? Theme.danger : unread > 0 ? Theme.accent : Theme.muted)
            .lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
          if unread > 0 {
            Text("\(unread)").font(.ui(size: 12, weight: .bold, relativeTo: .caption))
              .foregroundStyle(Theme.onAccent).padding(.horizontal, 6)
              .frame(minWidth: 20, minHeight: 20).background(Theme.accent, in: Capsule())
          } else if paused {
            Image(systemName: "pause.fill").font(.system(size: 11)).foregroundStyle(Theme.muted)
          }
        }
      }
    }
    .padding(.vertical, 12).padding(.leading, 10).padding(.trailing, 16)
    .card(30)
    .accessibilityElement(children: .combine)
  }
  private func preview(_ failure: String?) -> String {
    if let failure { return failure }
    if let last = bot.messages.last {
      return (last.user ? "You: " : "") + (last.title ?? last.text)
    }
    return bot.kind == nil && bot.design.role.isEmpty
      ? "Give it a job" : (bot.design.label.isEmpty ? "Give it a job" : bot.design.label)
  }
}

/** A small breathing dot that shows a bot is working. */
struct Pulse: View {
  var size: CGFloat = 8
  @State private var on = false
  @Environment(\.accessibilityReduceMotion) private var reduced
  var body: some View {
    Circle().fill(Color.green).frame(width: size, height: size)
      .background(Circle().fill(Color.green.opacity(0.35)).scaleEffect(on ? 2.2 : 1).opacity(on ? 0 : 1))
      .onAppear {
        guard !reduced else { return }
        withAnimation(.easeOut(duration: 1.2).repeatForever(autoreverses: false)) { on = true }
      }
      .accessibilityLabel("Working")
  }
}

// MARK: - Identity

/** Picture, name and (optionally) title editor shared by the create and profile screens. */
struct IdentityForm: View {
  @Binding var design: Design
  var showsTitle = false
  var body: some View {
    VStack(spacing: 24) {
      LiveOwl(avatar: design.avatar, size: 176, float: true).padding(.vertical, 8)
      VStack(spacing: 12) {
        TextField("Name", text: $design.name)
          .font(.ui(size: 18, relativeTo: .title3)).field()
          .onChange(of: design.name) { if design.name.count > 32 { design.name = String(design.name.prefix(32)) } }
          .accessibilityLabel("Agent name")
        if showsTitle {
          TextField("Title (optional)", text: $design.label)
            .font(.ui(.body)).field()
            .onChange(of: design.label) { if design.label.count > 40 { design.label = String(design.label.prefix(40)) } }
            .accessibilityLabel("Agent title")
        }
      }
      AppearancePicker(avatar: $design.avatar)
    }
  }
}

/** Expression faces and the owl colour swatches. */
struct AppearancePicker: View {
  @Binding var avatar: Avatar
  var body: some View {
    let selected = avatar.color.uppercased()
    let colors = Avatar.colors.contains(selected) ? Avatar.colors : [selected] + Avatar.colors
    VStack(alignment: .leading, spacing: 20) {
      VStack(alignment: .leading, spacing: 8) {
        Text("Expression").font(.ui(size: 14, weight: .semibold, relativeTo: .subheadline))
          .foregroundStyle(Theme.accent)
        HStack(spacing: 4) {
          ForEach(Array(zip(Avatar.gazes, Avatar.labels)), id: \.0) { shape, label in
            Button {
              avatar.shape = shape
            } label: {
              OwlAvatar(avatar: Avatar(color: avatar.color, shape: shape), size: 40).padding(4)
                .background(
                  shape == avatar.shape ? Theme.fill : .clear,
                  in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(label).accessibilityAddTraits(shape == avatar.shape ? .isSelected : [])
          }
        }
      }
      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("Avatar color").font(.ui(size: 14, weight: .semibold, relativeTo: .subheadline))
            .foregroundStyle(Theme.accent)
          Spacer()
          Text(avatarColorNames[selected] ?? selected).font(.ui(size: 14, relativeTo: .subheadline))
            .foregroundStyle(Theme.muted)
        }
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 5), spacing: 0) {
          ForEach(colors, id: \.self) { color in
            Button {
              avatar.color = color
            } label: {
              Circle().fill(Avatar(color: color).tint).frame(width: 28, height: 28)
                .padding(2)
                .overlay(Circle().strokeBorder(color == selected ? Theme.accent : .clear, lineWidth: 2))
                .frame(maxWidth: .infinity, minHeight: 48)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(avatarColorNames[color] ?? color)
            .accessibilityAddTraits(color == selected ? .isSelected : [])
          }
        }
      }
    }
  }
}

// MARK: - Create

struct CreateBot: View {
  @Environment(Swarm.self) private var swarm
  @State private var design: Design
  @State private var manual: Bool
  @State private var designed: Design?
  @State private var description = ""
  @State private var code = ""
  @State private var busy = false
  @State private var error: String?
  @FocusState private var describing: Bool
  let job: Job?
  let created: (String) -> Void
  private static let examples = [
    "A risk officer that checks any token I send for rug signs before I buy",
    "Tracks what the best traders are long and short on SOL and BTC, and why",
    "Finds new cat-themed coins with real volume and tells me which look clean",
  ]
  init(job: Job?, created: @escaping (String) -> Void) {
    self.job = job
    self.created = created
    _manual = State(initialValue: job != nil)
    _design = State(
      initialValue: Design(
        name: job?.name ?? "", label: job?.name ?? "",
        avatar: job?.avatar ?? Avatar(color: Avatar.colors.randomElement() ?? "#08B85B", shape: Avatar.gazes.randomElement() ?? "circle"),
        role: job?.role ?? "", skills: job?.skills ?? [], watch: job?.starter))
  }
  var body: some View {
    ScrollView {
      Group {
        if manual {
          manualForm
        } else if designed != nil {
          preview
        } else {
          describeForm
        }
      }
      .padding(24)
      .animation(.spring(duration: 0.35, bounce: 0), value: designed != nil)
    }
    .scrollDismissesKeyboard(.interactively)
    .background(alignment: .top) {
      Aura(colors: [(designed?.avatar ?? design.avatar).tint], height: 360)
    }
    .screen()
    .navigationTitle("New agent").navigationBarTitleDisplayMode(.inline)
  }

  private var manualForm: some View {
    VStack(spacing: 32) {
      IdentityForm(design: $design)
      Button("Create agent") { create(design) }
        .buttonStyle(PrimaryButton())
        .disabled(design.name.trimmed.isEmpty)
      if job == nil {
        Button("Describe it instead") { withAnimation { manual = false } }.buttonStyle(QuietLink())
      }
    }
  }

  private var describeForm: some View {
    let canDesign = description.trimmed.count >= 8 && !busy
    return VStack(alignment: .leading, spacing: 20) {
      VStack(alignment: .leading, spacing: 4) {
        Text("What should it do?").font(.ui(size: 24, weight: .semibold, relativeTo: .title))
          .foregroundStyle(Theme.accent)
        Text("Describe the agent in your own words. Hoot gives it a role, the right data and a memory.")
          .font(.ui(.body)).foregroundStyle(Theme.muted).lineSpacing(3)
      }.padding(.top, 8)
      TextField("An agent that…", text: $description, axis: .vertical)
        .font(.ui(.body)).lineLimit(4...10).focused($describing)
        .onChange(of: description) { if description.count > 500 { description = String(description.prefix(500)) } }
        .frame(minHeight: 100, alignment: .topLeading)
        .field(22)
        .accessibilityLabel("Describe your agent")
      VStack(spacing: 8) {
        ForEach(Self.examples, id: \.self) { example in
          Button {
            description = example
          } label: {
            Text(example).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.accent)
              .multilineTextAlignment(.leading).lineSpacing(2)
              .frame(maxWidth: .infinity, alignment: .leading)
              .padding(.horizontal, 16).padding(.vertical, 12).card(18)
          }.buttonStyle(PressStyle())
        }
      }
      if let error {
        Text(error).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.danger)
      }
      Button {
        Task { await generate() }
      } label: {
        HStack(spacing: 8) {
          if busy { ProgressView().tint(Theme.muted) }
          Text(busy ? "Designing" : "Design my agent")
        }
      }
      .buttonStyle(PrimaryButton()).disabled(!canDesign)
      Button("Or set it up yourself") { withAnimation { manual = true } }.buttonStyle(QuietLink())
      HStack(spacing: 8) {
        TextField("Have a share code?", text: $code)
          .font(.ui(.body)).textInputAutocapitalization(.characters).autocorrectionDisabled()
          .submitLabel(.go)
          .accessibilityLabel("Share code")
        if let shared = API.shareCode(code) {
          NavigationLink("Open", value: Destination.shared(shared))
            .font(.ui(size: 16, weight: .semibold)).foregroundStyle(Theme.accent)
        }
      }
      .padding(.horizontal, 16).padding(.vertical, 12)
      .overlay(Capsule().strokeBorder(Theme.border))
    }
    .onAppear { describing = true }
  }

  @ViewBuilder private var preview: some View {
    if let chosen = designed {
      let shown = chosen.skills.isEmpty ? skillBlurbs : skillBlurbs.filter { chosen.skills.contains($0.id) }
      VStack(alignment: .leading, spacing: 20) {
        VStack(spacing: 12) {
          LiveOwl(avatar: chosen.avatar, size: 140, float: true)
          Text(chosen.name).font(.ui(size: 24, weight: .semibold, relativeTo: .title))
            .foregroundStyle(Theme.accent)
          if !chosen.label.isEmpty {
            Text(chosen.label).font(.ui(.body)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
          }
        }.frame(maxWidth: .infinity).padding(.vertical, 8)
        AppearancePicker(
          avatar: Binding(get: { designed?.avatar ?? chosen.avatar }, set: { designed?.avatar = $0 }))
        VStack(alignment: .leading, spacing: 8) {
          Eyebrow("Role")
          Text(chosen.role).font(.ui(.body)).foregroundStyle(Theme.accent).lineSpacing(3)
          Text((personas.first { $0.id == chosen.persona }?.label ?? chosen.persona.capitalized) + " voice")
            .font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.muted)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(16).panel()
        VStack(alignment: .leading, spacing: 8) {
          Eyebrow("Skills")
          WrapLayout(spacing: 8) {
            ForEach(shown, id: \.id) { skill in
              Text(skill.label).font(.ui(size: 14, relativeTo: .subheadline)).foregroundStyle(Theme.accent)
                .padding(.horizontal, 14).padding(.vertical, 8).card(20)
            }
          }
        }
        if let watch = chosen.watch, !watch.isEmpty {
          VStack(alignment: .leading, spacing: 4) {
            Eyebrow("Background job")
            Text(watch).font(.ui(.body)).foregroundStyle(Theme.accent).lineSpacing(3)
            Text("Ready to send as its first message.").font(.ui(size: 14, relativeTo: .subheadline))
              .foregroundStyle(Theme.muted)
          }.frame(maxWidth: .infinity, alignment: .leading).padding(16).panel()
        }
        if !chosen.starters.isEmpty {
          VStack(alignment: .leading, spacing: 8) {
            Eyebrow("Ask it")
            ForEach(chosen.starters, id: \.self) { starter in
              Text("“" + starter + "”").font(.ui(.body)).foregroundStyle(Theme.accent)
            }
          }
        }
        Button("Create " + chosen.name) { create(designed ?? chosen) }.buttonStyle(PrimaryButton())
        Button("Change the description") { designed = nil }.buttonStyle(QuietLink())
      }
    }
  }

  private func create(_ chosen: Design) {
    var chosen = chosen
    chosen.name = String(chosen.name.trimmed.prefix(32))
    let bot = Bot(design: chosen, kind: job?.id)
    swarm.bots.append(bot)
    created(bot.id)
    Task { await swarm.greet(bot.id) }
  }

  private func generate() async {
    describing = false
    busy = true
    error = nil
    defer { busy = false }
    do {
      let reply: API.Designed = try await API.request(
        API.base.appending(path: "agent/design"), body: ["description": description.trimmed])
      designed = reply.design
    } catch { self.error = error.localizedDescription }
  }
}

// MARK: - Shared

struct SharedBotView: View {
  @Environment(Swarm.self) private var swarm
  let code: String
  let added: (String) -> Void
  @State private var shared: API.Shared?
  @State private var error: String?
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        if let shared {
          let bot = shared.bot
          VStack(spacing: 12) {
            LiveOwl(avatar: bot.avatar, size: 140, float: true)
            Text(bot.name).font(.ui(size: 24, weight: .semibold, relativeTo: .title))
              .foregroundStyle(Theme.accent)
            if !bot.label.isEmpty {
              Text(bot.label).font(.ui(.body)).foregroundStyle(Theme.muted)
            }
          }.frame(maxWidth: .infinity).padding(.vertical, 8)
          VStack(alignment: .leading, spacing: 8) {
            Eyebrow("Role")
            Text(bot.role.isEmpty ? "No role set" : bot.role).font(.ui(.body))
              .foregroundStyle(Theme.accent).lineSpacing(3)
          }.frame(maxWidth: .infinity, alignment: .leading).padding(16).panel()
          VStack(alignment: .leading, spacing: 8) {
            Eyebrow("Skills")
            WrapLayout(spacing: 8) {
              ForEach(
                bot.skills.isEmpty ? skillBlurbs : skillBlurbs.filter { bot.skills.contains($0.id) },
                id: \.id
              ) { skill in
                Text(skill.label).font(.ui(size: 14, relativeTo: .subheadline))
                  .foregroundStyle(Theme.accent)
                  .padding(.horizontal, 14).padding(.vertical, 8).card(20)
              }
            }
          }
          if !shared.routines.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
              Eyebrow("Routines · start paused")
              ForEach(shared.routines) { routine in
                Text(routine.title).font(.ui(.body)).foregroundStyle(Theme.accent)
              }
            }.frame(maxWidth: .infinity, alignment: .leading).padding(16).panel()
          }
          if !bot.starters.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
              Eyebrow("Ask it")
              ForEach(bot.starters, id: \.self) { Text("“" + $0 + "”").font(.ui(.body)) }
            }
          }
          Button("Add " + bot.name) {
            let new = Bot(design: bot, routines: shared.routines)
            swarm.bots.append(new)
            added(new.id)
          }.buttonStyle(PrimaryButton())
        } else if let error {
          VStack(spacing: 16) {
            Text(error).font(.ui(.body)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
            Button("Try again") { Task { await load() } }.buttonStyle(PrimaryButton(compact: true))
          }.frame(maxWidth: .infinity).padding(.top, 80)
        } else {
          ProgressView("Opening shared agent…").font(.ui(.body)).frame(maxWidth: .infinity).padding(.top, 80)
        }
      }.padding(24)
    }
    .background(alignment: .top) { Aura(colors: [(shared?.bot.avatar ?? Avatar()).tint], height: 360) }
    .screen()
    .navigationTitle("Add a shared agent").navigationBarTitleDisplayMode(.inline)
    .task(id: code) { await load() }
  }
  private func load() async {
    error = nil
    do { shared = try await API.request(API.base.appending(path: "bots/shared/" + code)) } catch {
      self.error = error.localizedDescription
    }
  }
}
