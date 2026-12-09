import SwiftUI

struct BotChat: View {
  @Environment(Swarm.self) private var swarm
  @Environment(Wallet.self) private var wallet
  let id: String
  @State private var draft = ""
  @FocusState private var focused: Bool
  var body: some View {
    if let bot = swarm.bots.first(where: { $0.id == id }) {
      ScrollViewReader { scroll in
        ScrollView {
          LazyVStack(spacing: 16) {
            VStack(spacing: 8) {
              OwlAvatar(avatar: bot.design.avatar, size: 96)
              Text(bot.design.name).font(.title2.bold())
              if !bot.design.label.isEmpty { Text(bot.design.label).foregroundStyle(.secondary) }
            }.padding(.vertical)
            if bot.messages.isEmpty {
              ForEach(
                bot.design.starters.isEmpty ? ["What can you help me with?"] : bot.design.starters,
                id: \.self
              ) { starter in
                Button(starter) {
                  draft = starter
                  focused = true
                }.buttonStyle(.glass)
              }
            }
            ForEach(bot.messages) { message in
              VStack(alignment: .leading, spacing: 8) {
                Text(message.text).textSelection(.enabled)
                if !message.sources.isEmpty {
                  Text(message.sources.joined(separator: " · ")).font(.caption).foregroundStyle(
                    .secondary)
                }
                ForEach(Array(message.actions.enumerated()), id: \.offset) { _, action in
                  actionView(action)
                }
                Text(message.date, style: .time).font(.caption2).foregroundStyle(.secondary)
              }.padding(13).background(
                message.user
                  ? bot.design.avatar.tint.opacity(0.19) : Color(.secondarySystemGroupedBackground),
                in: RoundedRectangle(cornerRadius: 19)
              )
              .frame(maxWidth: .infinity, alignment: message.user ? .trailing : .leading)
              .padding(message.user ? .leading : .trailing, 32).id(message.id)
            }
            if swarm.working.contains(id) {
              ProgressView("Thinking…").frame(maxWidth: .infinity, alignment: .leading)
            }
            if let error = swarm.failures[id] {
              VStack(alignment: .leading) {
                Text(error).font(.footnote).foregroundStyle(.red)
                if let last = bot.messages.last, last.user {
                  Button("Try again") {
                    Task {
                      await swarm.ask(last.text, botID: id, wallet: mainnetWallet, retry: true)
                    }
                  }
                }
              }.frame(maxWidth: .infinity, alignment: .leading)
            }
            Color.clear.frame(height: 1).id("end")
          }.padding()
        }
        .onChange(of: bot.messages.count, initial: true) {
          if !bot.messages.isEmpty {
            scroll.scrollTo("end", anchor: .bottom)
            swarm.markRead(id)
          }
        }
        .scrollDismissesKeyboard(.interactively)
      }
      .background(Color(.systemGroupedBackground)).navigationTitle(bot.design.name)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        NavigationLink(value: Destination.profile(id)) { Image(systemName: "slider.horizontal.3") }
          .accessibilityLabel("Bot profile")
      }
      .safeAreaInset(edge: .bottom) {
        GlassEffectContainer(spacing: 8) {
          HStack(alignment: .bottom) {
            TextField("Message " + bot.design.name, text: $draft, axis: .vertical)
              .focused($focused).lineLimit(1...6).padding(.horizontal, 16).padding(.vertical, 13)
              .glassEffect(in: .rect(cornerRadius: 23))
            Button {
              let text = draft.trimmed
              draft = ""
              Task { await swarm.ask(text, botID: id, wallet: mainnetWallet) }
            } label: {
              Image(systemName: "arrow.up").frame(width: 30, height: 36)
            }
            .buttonStyle(.glassProminent).buttonBorderShape(.circle).accessibilityLabel(
              "Send message"
            )
            .disabled(draft.trimmed.isEmpty || swarm.working.contains(id))
          }.padding(.horizontal).padding(.bottom, 4)
        }
      }
      .onAppear { if bot.messages.isEmpty, draft.isEmpty { draft = bot.design.watch ?? "" } }
    } else {
      ContentUnavailableView("Bot removed", systemImage: "bubble.left")
    }
  }
  private var mainnetWallet: String? { wallet.cluster == .mainnet ? wallet.address : nil }
  @ViewBuilder private func actionView(_ action: AgentAction) -> some View {
    if action.type == "swap", let mint = action.mint, Base58.address(mint) {
      NavigationLink("Review swap", value: Destination.transaction(action)).buttonStyle(.bordered)
    } else if action.type == "send", let to = action.to, Base58.address(to) {
      NavigationLink("Review transfer", value: Destination.transaction(action)).buttonStyle(
        .bordered)
    } else if action.type == "roast", let mint = action.mint, Base58.address(mint) {
      Button("Check token risk") {
        draft = "Check the risks of " + mint
        focused = true
      }.buttonStyle(.bordered)
    } else if action.type == "open", let raw = action.url, let url = URL(string: raw),
      url.scheme == "https"
    {
      Link(action.label ?? "Open source", destination: url)
    }
  }
}

struct BotProfile: View {
  @Environment(Swarm.self) private var swarm
  @Environment(Wallet.self) private var wallet
  let id: String
  let removed: () -> Void
  @State private var deleting = false
  @State private var sharing = false
  @State private var code: String?
  @State private var error: String?
  var body: some View {
    if let bot = swarm.bots.first(where: { $0.id == id }) {
      let design = Binding(
        get: { swarm.bots.first { $0.id == id }?.design ?? bot.design },
        set: { new in
          swarm.edit(id) { $0.design = new }
          code = nil
        })
      Form {
        IdentityFields(design: design)
        Section("Personality") {
          Picker("Voice", selection: design.persona) {
            ForEach(["witty", "ruthless", "analytical", "memelord"], id: \.self) {
              Text($0.capitalized).tag($0)
            }
          }
        }
        Section("Role") {
          TextField("Standing instructions", text: design.role, axis: .vertical).lineLimit(2...10)
        }
        Section {
          ForEach(skillNames.keys.sorted(), id: \.self) { key in
            Toggle(
              skillNames[key] ?? key,
              isOn: Binding(
                get: { bot.design.skills.isEmpty || bot.design.skills.contains(key) },
                set: { enabled in
                  var skills = Set(
                    bot.design.skills.isEmpty ? Array(skillNames.keys) : bot.design.skills)
                  if enabled { skills.insert(key) } else { skills.remove(key) }
                  design.wrappedValue.skills = skills.sorted()
                }))
          }
        } header: {
          Text("Skills")
        } footer: {
          Text("An empty selection gives the bot access to all skills.")
        }
        Section("Routines") {
          if bot.routines.isEmpty {
            Text("Ask in chat to schedule a briefing or set an alert.").foregroundStyle(.secondary)
          }
          ForEach(bot.routines) { routine in
            Toggle(
              routine.title,
              isOn: Binding(
                get: { routine.enabled },
                set: { enabled in
                  swarm.edit(id) { current in
                    if let i = current.routines.firstIndex(where: { $0.id == routine.id }) {
                      current.routines[i].enabled = enabled
                      if enabled {
                        current.routines[i].resumedAt = Date().timeIntervalSince1970 * 1000
                      }
                    }
                  }
                }))
          }.onDelete { indices in swarm.edit(id) { $0.routines.remove(atOffsets: indices) } }
          if let err = swarm.routineError { Text(err).font(.footnote).foregroundStyle(.red) }
        }
        Section("Memory") {
          if bot.notes.isEmpty {
            Text("Things you ask this bot to remember appear here.").foregroundStyle(.secondary)
          }
          ForEach(bot.notes, id: \.self, content: Text.init(verbatim:)).onDelete { indices in
            swarm.edit(id) { $0.notes.remove(atOffsets: indices) }
          }
        }
        Section("Job") {
          Toggle(
            "Active",
            isOn: Binding(get: { bot.active }, set: { enabled in swarm.setActive(id, enabled) }))
          Button("Run now") {
            Task {
              await swarm.ask(
                bot.design.role.trimmed.isEmpty ? "Give me a briefing." : bot.design.role,
                botID: id, wallet: wallet.cluster == .mainnet ? wallet.address : nil)
            }
          }
          .disabled(swarm.working.contains(id))
        }
        Section {
          if let code {
            ShareLink(item: "hoot://import/" + code) {
              Label("Share " + code, systemImage: "square.and.arrow.up")
            }
          } else {
            Button(sharing ? "Preparing…" : "Create share link") { Task { await share(bot) } }
              .disabled(sharing)
          }
          if let error { Text(error).foregroundStyle(.red) }
        } footer: {
          Text("The link shares the bot’s setup. Chats, memory and wallet details stay private.")
        }
        Button("Delete bot", role: .destructive) { deleting = true }
      }.navigationTitle("Bot profile").navigationBarTitleDisplayMode(.inline)
        .alert("Delete this bot and its conversation?", isPresented: $deleting) {
          Button("Delete", role: .destructive) {
            swarm.bots.removeAll { $0.id == id }
            removed()
          }
          Button("Cancel", role: .cancel) {}
        }
    }
  }
  private func share(_ bot: Bot) async {
    error = nil
    sharing = true
    defer { sharing = false }
    do { code = try await API.share(bot) } catch { self.error = error.localizedDescription }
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
          description: Text("Reports from your bots will appear here."))
      } else {
        List {
          ForEach(reports, id: \.1.id) { bot, message in
            NavigationLink(value: Destination.chat(bot.id)) {
              HStack {
                OwlAvatar(avatar: bot.design.avatar, size: 42)
                VStack(alignment: .leading, spacing: 4) {
                  Text(bot.design.name).font(.headline)
                  Text(message.text).font(.subheadline).lineLimit(2)
                  Text(message.date, style: .relative).font(.caption).foregroundStyle(.secondary)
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
