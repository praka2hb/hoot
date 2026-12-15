import Foundation
import Observation
import UserNotifications

@MainActor @Observable final class RoutineService {
  struct Device: Codable {
    let deviceId: String
    let deviceKey: String
    var token: String { deviceId + "." + deviceKey }
  }
  struct Status: Decodable {
    let id: String
    let enabled: Bool
    let lastRunAt: Double?
    let lastStatus: String?
  }
  /** The backend's latest word on each routine, by routine id. */
  var statuses: [String: Status] = [:]
  struct Listed: Decodable { let routines: [Status] }
  struct Inbox: Decodable {
    struct Fact: Decodable {
      let label: String
      let value: String
    }
    struct Report: Decodable {
      let id: String
      let botId: String
      let at: Double
      let title: String
      let body: String
      let facts: [Fact]
      let actions: [AgentAction]
    }
    let items: [Report]
  }
  private var device: Device? = Keychain.read("routineDevice")
  private var lastPayload: Data?
  private var syncing = false
  private var pulling = false
  private func payload(_ swarm: Swarm, _ wallet: Wallet) -> [String: Any] {
    let rows = swarm.bots.flatMap { bot in
      bot.routines.map { routine -> [String: Any] in
        var row: [String: Any] = [
          "id": routine.id, "botId": bot.id, "bot": API.context(bot),
          "enabled": routine.enabled && bot.active,
          "resumedAt": routine.resumedAt ?? 0, "spec": (try? API.object(routine.spec)) ?? [:],
        ]
        if wallet.cluster == .mainnet { row["wallet"] = wallet.address }
        return row
      }
    }
    return ["routines": rows, "tzOffsetMin": TimeZone.current.secondsFromGMT() / 60]
  }
  func fingerprint(_ swarm: Swarm, _ wallet: Wallet) -> Data {
    (try? JSONSerialization.data(withJSONObject: payload(swarm, wallet), options: .sortedKeys))
      ?? Data()
  }
  func sync(_ swarm: Swarm, _ wallet: Wallet) async {
    guard !syncing, device != nil || swarm.bots.contains(where: { !$0.routines.isEmpty }) else {
      return
    }
    syncing = true
    defer { syncing = false }
    do {
      if device == nil {
        let new: Device = try await API.request(
          API.base.appending(path: "device/register"), method: "POST")
        try Keychain.save(new, "routineDevice")
        device = new
      }
      while !Task.isCancelled {
        let next = fingerprint(swarm, wallet)
        guard next != lastPayload else { return }
        let _: Listed = try await API.request(
          API.base.appending(path: "routines"), body: payload(swarm, wallet), method: "PUT",
          token: device?.token)
        lastPayload = next
        swarm.routineError = nil
      }
    } catch { if !Task.isCancelled { swarm.routineError = error.localizedDescription } }
  }
  func pull(_ swarm: Swarm) async {
    guard !pulling, let device else { return }
    pulling = true
    defer { pulling = false }
    do {
      let inbox: Inbox = try await API.request(
        API.base.appending(path: "inbox"), token: device.token)
      for item in inbox.items {
        if UserDefaults.standard.bool(forKey: "localAlerts"),
          let bot = swarm.bots.first(where: { $0.id == item.botId }),
          !bot.messages.contains(where: { $0.id == item.id })
        {
          let content = UNMutableNotificationContent()
          content.title = bot.design.name
          content.body = item.title
          content.sound = .default
          content.userInfo = ["botID": item.botId]
          try? await UNUserNotificationCenter.current().add(
            UNNotificationRequest(identifier: item.id, content: content, trigger: nil))
        }
        swarm.edit(item.botId) { bot in
          guard !bot.messages.contains(where: { $0.id == item.id }) else { return }
          bot.messages.append(
            Message(
              id: item.id, date: Date(timeIntervalSince1970: item.at / 1000), text: item.body,
              actions: item.actions.compactMap(\.checked), title: item.title.isEmpty ? nil : item.title,
              facts: item.facts.isEmpty ? nil : item.facts.map { Fact(label: $0.label, value: $0.value) }))
        }
      }
      if !inbox.items.isEmpty {
        struct Ack: Decodable { let ok: Bool }
        let _: Ack = try await API.request(
          API.base.appending(path: "inbox/ack"), body: ["ids": inbox.items.map(\.id)],
          token: device.token)
      }
      let list: Listed = try await API.request(
        API.base.appending(path: "routines"), token: device.token)
      statuses = Dictionary(list.routines.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
      for bot in swarm.bots where bot.active {
        for routine in bot.routines where routine.enabled {
          if let status = list.routines.first(where: { $0.id == routine.id }), !status.enabled,
            (status.lastRunAt ?? 0) > (routine.resumedAt ?? 0)
          {
            swarm.edit(bot.id) { current in
              if let i = current.routines.firstIndex(where: { $0.id == routine.id }) {
                current.routines[i].enabled = false
              }
            }
          }
        }
      }
    } catch { if !Task.isCancelled { swarm.routineError = error.localizedDescription } }
  }
}
