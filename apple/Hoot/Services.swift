import Foundation

struct HootError: LocalizedError {
  let message: String
  init(_ message: String) { self.message = message }
  var errorDescription: String? { message }
}

enum API {
  static let base = URL(string: "https://seeker-swarm-backend.paddybhatt-29.workers.dev")!
  static func object<T: Encodable>(_ value: T) throws -> Any {
    try JSONSerialization.jsonObject(with: JSONEncoder().encode(value))
  }
  static func request<T: Decodable>(
    _ url: URL, body: Any? = nil, method: String? = nil, token: String? = nil
  ) async throws -> T {
    var req = URLRequest(url: url, timeoutInterval: 90)
    req.httpMethod = method ?? (body == nil ? "GET" : "POST")
    req.setValue("application/json", forHTTPHeaderField: "Accept")
    if let body {
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    if let token { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
    let (data, response) = try await URLSession.shared.data(for: req)
    guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      throw HootError(
        json?["error"] as? String
          ?? "The service returned an error (\((response as? HTTPURLResponse)?.statusCode ?? 0)).")
    }
    return try JSONDecoder().decode(T.self, from: data)
  }
  struct Answer: Decodable {
    struct Memory: Decodable {
      var add: [String]?
      var remove: [String]?
    }
    struct Changes: Decodable {
      var create: [Routine]?
      var cancel: [String]?
    }
    struct Handoff: Decodable {
      var botId: String
      var question: String
      var answer: String
    }
    var reply: String
    var actions: [AgentAction]?
    var sources: [String]?
    var memory: Memory?
    var routines: Changes?
    var handoffs: [Handoff]?
  }
  static func context(_ bot: Bot) -> [String: Any] {
    [
      "name": bot.design.name, "role": bot.design.role, "persona": bot.design.persona,
      "skills": bot.design.skills, "notes": bot.notes, "mission": bot.design.role,
    ]
  }
  static func answer(
    _ bot: Bot, _ message: String, _ history: [Message], _ wallet: String?, _ team: [Bot]
  ) async throws -> Answer {
    var body: [String: Any] = [
      "bot": context(bot), "message": message,
      "history": history.suffix(12).map { ["from": $0.user ? "user" : "bot", "text": $0.text] },
      "routines": bot.routines.map { ["id": $0.id, "title": $0.title] },
      "teammates": team.prefix(8).map { context($0).merging(["id": $0.id]) { _, new in new } },
      "tzOffsetMin": TimeZone.current.secondsFromGMT() / 60,
    ]
    body["wallet"] = wallet
    return try await request(base.appending(path: "agent/run"), body: body)
  }
  struct Designed: Decodable { var design: Design }
  struct Shared: Decodable {
    struct Setup: Decodable {
      struct Item: Decodable {
        var spec: RoutineSpec
        var title: String
      }
      var routines: [Item]
    }
    var bot: Design
    var routines: [Routine]
    enum CodingKeys: String, CodingKey { case bot }
    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      bot = try c.decode(Design.self, forKey: .bot)
      routines = try c.decode(Setup.self, forKey: .bot).routines.map {
        Routine(id: UUID().uuidString, title: $0.title, spec: $0.spec, enabled: false)
      }
    }
  }
  static func share(_ bot: Bot) async throws -> String {
    struct Reply: Decodable { var code: String }
    var setup = try object(bot.design) as? [String: Any] ?? [:]
    setup["watch"] = nil
    setup["routines"] = try object(bot.routines.map(\.spec))
    let result: Reply = try await request(base.appending(path: "bots/share"), body: ["bot": setup])
    return result.code
  }
  static func shareCode(_ input: String) -> String? {
    let value = input.trimmed.uppercased()
    let code = value.hasPrefix("HOOT://IMPORT/") ? String(value.dropFirst(14)) : value
    return code.range(of: "^[A-HJ-NP-Z2-9]{8}$", options: .regularExpression) != nil ? code : nil
  }
  struct RPCReply<T: Decodable>: Decodable {
    struct Problem: Decodable { var message: String }
    var result: T?
    var error: Problem?
  }
  static func rpc<T: Decodable>(_ url: URL, _ method: String, _ params: [Any]) async throws -> T {
    let reply: RPCReply<T> = try await request(
      url, body: ["jsonrpc": "2.0", "id": 1, "method": method, "params": params])
    guard let value = reply.result else {
      throw HootError(reply.error?.message ?? "The RPC returned no result.")
    }
    return value
  }
}
