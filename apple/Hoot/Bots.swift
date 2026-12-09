import SwiftUI

struct BotsHome: View {
  @Environment(Swarm.self) private var swarm
  @Environment(Wallet.self) private var wallet
  @State private var removal: Bot?
  @State private var balance: Double?
  @State private var balanceError = false
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 30) {
        HStack {
          VStack(alignment: .leading, spacing: 4) {
            Text(
              wallet.address == nil
                ? "$0.00"
                : balance.map {
                  wallet.cluster == .mainnet
                    ? $0.formatted(.currency(code: "USD")) : $0.formatted() + " SOL"
                } ?? "—"
            )
            .font(.system(.largeTitle, design: .rounded, weight: .bold)).monospacedDigit()
            Text(
              wallet.address == nil
                ? "Connect to see your balance"
                : balanceError ? "Balance unavailable" : "Wallet balance"
            ).foregroundStyle(.secondary).font(.subheadline)
          }
          Spacer()
          if let address = wallet.address {
            ShareLink(item: address) { Label("Deposit", systemImage: "arrow.down.left") }
              .buttonStyle(.glass)
          } else {
            Button("Connect wallet") { Task { await wallet.connect() } }.buttonStyle(.glass)
          }
        }.padding(.horizontal, 20)
        ScrollView(.horizontal) {
          HStack(alignment: .top, spacing: 14) {
            NavigationLink(value: Destination.create(nil)) {
              VStack {
                Image(systemName: "plus").font(.title).frame(width: 62, height: 62).glassEffect()
                Text("New").font(.caption)
              }
            }.accessibilityLabel("New bot")
            ForEach(Job.all.filter { job in !swarm.bots.contains { $0.kind == job.id } }) { job in
              NavigationLink(value: Destination.create(job.id)) {
                VStack {
                  OwlAvatar(avatar: job.avatar, size: 62)
                  Text(job.short).font(.caption)
                }
              }.accessibilityLabel("New " + job.name)
            }
          }.padding(.horizontal, 20).padding(.vertical, 4)
        }.scrollIndicators(.hidden)
        if swarm.bots.isEmpty {
          VStack(spacing: 14) {
            Image("Owl").resizable().scaledToFit().frame(width: 60, height: 60).accessibilityHidden(
              true)
            Text("Create your first bot").font(.title2.bold())
            NavigationLink("Create a bot", value: Destination.create(nil)).buttonStyle(
              .glassProminent
            ).controlSize(.large)
          }.frame(maxWidth: .infinity).padding(.vertical, 30)
        } else {
          VStack(alignment: .leading, spacing: 10) {
            Text("Your bots").font(.title2.bold())
            ForEach(sorted) { bot in
              NavigationLink(value: Destination.chat(bot.id)) {
                HStack(spacing: 12) {
                  OwlAvatar(avatar: bot.design.avatar, size: 54)
                  VStack(alignment: .leading, spacing: 4) {
                    HStack {
                      Text(bot.design.name).font(.headline)
                      if bot.pinned { Image(systemName: "pin.fill").font(.caption) }
                    }
                    Text(
                      bot.messages.last?.text
                        ?? (bot.design.label.isEmpty ? "Give it a job" : bot.design.label)
                    ).lineLimit(2).font(.subheadline).foregroundStyle(.secondary)
                  }
                  Spacer()
                  if !bot.active { Image(systemName: "pause.fill") }
                  let unread = bot.messages.filter { !$0.read && !$0.user }.count
                  if unread > 0 {
                    Text(unread, format: .number).font(.caption.bold()).padding(7).background(
                      .quaternary, in: Circle())
                  }
                  Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
                }.padding(12).background(
                  Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 24))
              }.contextMenu {
                Button(bot.pinned ? "Unpin" : "Pin", systemImage: "pin") {
                  swarm.edit(bot.id) { $0.pinned.toggle() }
                }
                Button(bot.active ? "Pause" : "Resume", systemImage: bot.active ? "pause" : "play")
                { swarm.setActive(bot.id, !bot.active) }
                Button("Delete", systemImage: "trash", role: .destructive) { removal = bot }
              }
            }
          }.padding(.horizontal, 18)
        }
      }.padding(.vertical, 18)
    }.background(Color(.systemGroupedBackground)).navigationTitle("Bots")
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Image("Owl").resizable().frame(width: 34, height: 34).accessibilityLabel("Hoot")
        }.sharedBackgroundVisibility(.hidden)
        ToolbarItem {
          NavigationLink(value: Destination.activity) { Image(systemName: "bell") }
            .accessibilityLabel("Activity")
        }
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
        Text("This also deletes its conversation on this iPhone.")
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
  private var sorted: [Bot] {
    swarm.bots.sorted {
      if $0.pinned != $1.pinned { return $0.pinned }
      return ($0.messages.last?.date ?? $0.created) > ($1.messages.last?.date ?? $1.created)
    }
  }
}

struct IdentityFields: View {
  @Binding var design: Design
  var body: some View {
    Section {
      OwlAvatar(avatar: design.avatar, size: 108).frame(maxWidth: .infinity)
      TextField("Bot name", text: $design.name)
      Picker("Color", selection: $design.avatar.color) {
        ForEach(
          Array(
            zip(
              Avatar.colors,
              [
                "Emerald", "Vermilion", "Midnight", "Turquoise", "Cobalt", "Raspberry", "Orange",
                "Yellow", "Green", "Teal", "Blue", "Violet", "Pink", "Red", "Gray",
              ])), id: \.0
        ) { hex, label in
          Text(label).tag(hex)
        }
        if !Avatar.colors.contains(design.avatar.color) { Text("Custom").tag(design.avatar.color) }
      }
      Picker("Expression", selection: $design.avatar.shape) {
        ForEach(Array(zip(Avatar.gazes, Avatar.labels)), id: \.0) { shape, label in
          Text(label).tag(shape)
        }
      }
    }
  }
}

struct CreateBot: View {
  @Environment(Swarm.self) private var swarm
  @State private var design: Design
  @State private var manual: Bool
  @State private var description = ""
  @State private var code = ""
  @State private var busy = false
  @State private var error: String?
  let job: Job?
  let created: (String) -> Void
  init(job: Job?, created: @escaping (String) -> Void) {
    self.job = job
    self.created = created
    _manual = State(initialValue: job != nil)
    _design = State(
      initialValue: Design(
        name: job?.name ?? "", label: job?.name ?? "", avatar: job?.avatar ?? Avatar(),
        role: job?.prompt ?? "", starters: job.map { [$0.prompt] } ?? []))
  }
  var body: some View {
    Form {
      if manual {
        IdentityFields(design: $design)
        Section("Role") {
          TextField("What should it focus on?", text: $design.role, axis: .vertical).lineLimit(
            2...8)
        }
        if !design.skills.isEmpty {
          Section("Skills") {
            Text(design.skills.compactMap { skillNames[$0] }.joined(separator: ", "))
          }
        }
        if let watch = design.watch { Section("Suggested first message") { Text(watch) } }
        if !design.starters.isEmpty {
          Section("Ask it") { ForEach(design.starters, id: \.self, content: Text.init(verbatim:)) }
        }
        Button("Create bot") {
          design.name = String(design.name.trimmed.prefix(32))
          let bot = Bot(design: design, kind: job?.id)
          swarm.bots.append(bot)
          created(bot.id)
        }.disabled(design.name.trimmed.isEmpty)
        if job == nil { Button("Describe it instead") { manual = false } }
      } else {
        Section("Describe your bot") {
          TextField("What should your bot do?", text: $description, axis: .vertical).lineLimit(
            3...8)
          Button {
            Task { await generate() }
          } label: {
            if busy { ProgressView() } else { Label("Design bot", systemImage: "sparkles") }
          }.disabled(busy || description.trimmed.count < 8)
        }
        Button("Set up manually") { manual = true }
        Section("Import a shared bot") {
          TextField("Share code or Hoot link", text: $code).textInputAutocapitalization(.characters)
            .autocorrectionDisabled()
          NavigationLink("Preview shared bot", value: Destination.shared(API.shareCode(code) ?? ""))
            .disabled(API.shareCode(code) == nil)
        }
      }
      if let error { Text(error).foregroundStyle(.red) }
    }.navigationTitle("New bot").navigationBarTitleDisplayMode(.inline)
  }
  private func generate() async {
    busy = true
    error = nil
    defer { busy = false }
    do {
      let reply: API.Designed = try await API.request(
        API.base.appending(path: "agent/design"), body: ["description": description.trimmed])
      design = reply.design
      manual = true
    } catch { self.error = error.localizedDescription }
  }
}

struct SharedBotView: View {
  @Environment(Swarm.self) private var swarm
  let code: String
  let added: (String) -> Void
  @State private var shared: API.Shared?
  @State private var error: String?
  var body: some View {
    Form {
      if let shared {
        Section {
          OwlAvatar(avatar: shared.bot.avatar, size: 100).frame(maxWidth: .infinity)
          Text(shared.bot.name).font(.title2.bold())
          Text(shared.bot.label)
        }
        Section("Role") { Text(shared.bot.role.isEmpty ? "No role set" : shared.bot.role) }
        Section("Skills") {
          Text(
            shared.bot.skills.isEmpty
              ? "All skills"
              : shared.bot.skills.compactMap { skillNames[$0] }.joined(separator: ", "))
        }
        if !shared.routines.isEmpty {
          Section("Routines · initially paused") { ForEach(shared.routines) { Text($0.title) } }
        }
        if !shared.bot.starters.isEmpty {
          Section("Ask it") {
            ForEach(shared.bot.starters, id: \.self, content: Text.init(verbatim:))
          }
        }
        Button("Add " + shared.bot.name) {
          let bot = Bot(design: shared.bot, routines: shared.routines)
          swarm.bots.append(bot)
          added(bot.id)
        }
      } else if let error {
        Text(error)
        Button("Retry") { Task { await load() } }
      } else {
        ProgressView("Opening shared bot…")
      }
    }.navigationTitle("Import bot").task(id: code) { await load() }
  }
  private func load() async {
    error = nil
    do { shared = try await API.request(API.base.appending(path: "bots/shared/" + code)) } catch {
      self.error = error.localizedDescription
    }
  }
}
