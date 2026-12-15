import CryptoKit
import Security
import Sodium
import SwiftUI

enum Base58 {
  static let alphabet = Array("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".utf8)
  static func convert(_ input: [UInt8], from: Int, to: Int) -> [UInt8] {
    let zeros = input.prefix(while: { $0 == 0 }).count
    var digits: [UInt8] = []
    for byte in input.dropFirst(zeros) {
      var carry = Int(byte)
      for i in digits.indices {
        carry += Int(digits[i]) * from
        digits[i] = UInt8(carry % to)
        carry /= to
      }
      while carry > 0 {
        digits.append(UInt8(carry % to))
        carry /= to
      }
    }
    return Array(repeating: 0, count: zeros) + digits.reversed()
  }
  static func encode(_ data: [UInt8]) -> String {
    String(decoding: convert(data, from: 256, to: 58).map { alphabet[Int($0)] }, as: UTF8.self)
  }
  static func decode(_ value: String) -> [UInt8]? {
    guard !value.isEmpty, value.utf8.count <= 8192 else { return nil }
    var input: [UInt8] = []
    for c in value.utf8 {
      guard let i = alphabet.firstIndex(of: c) else { return nil }
      input.append(UInt8(i))
    }
    return convert(input, from: 58, to: 256)
  }
  static func address(_ value: String) -> Bool {
    (32...44).contains(value.utf8.count) && decode(value)?.count == 32
  }
}

enum Keychain {
  static func query(_ name: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.hoot.native",
      kSecAttrAccount as String: name,
    ]
  }
  static func read<T: Decodable>(_ name: String) -> T? {
    var q = query(name)
    q[kSecReturnData as String] = true
    var item: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data
    else { return nil }
    return try? JSONDecoder().decode(T.self, from: data)
  }
  static func save<T: Encodable>(_ value: T, _ name: String) throws {
    let data = try JSONEncoder().encode(value)
    let attrs: [String: Any] = [
      kSecValueData as String: data,
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
    let q = query(name)
    let updated = SecItemUpdate(q as CFDictionary, attrs as CFDictionary)
    if updated == errSecItemNotFound {
      guard SecItemAdd(q.merging(attrs) { _, new in new } as CFDictionary, nil) == errSecSuccess
      else { throw HootError("Could not save the device credentials.") }
    } else if updated != errSecSuccess {
      throw HootError("Could not update the device credentials.")
    }
  }
  static func remove(_ name: String) { SecItemDelete(query(name) as CFDictionary) }
}

enum Cluster: String, CaseIterable, Codable {
  case mainnet = "mainnet-beta"
  case devnet, testnet, localnet
  var label: String { self == .mainnet ? "Mainnet" : rawValue.capitalized }
  var defaultURL: String {
    self == .localnet ? "http://localhost:8899" : "https://api.\(rawValue).solana.com"
  }
  var endpoint: URL {
    URL(string: UserDefaults.standard.string(forKey: "rpc." + rawValue) ?? defaultURL) ?? URL(
      string: defaultURL)!
  }
}

@MainActor @Observable final class Wallet {
  struct Session: Codable {
    var pub: [UInt8]
    var secret: [UInt8]
    var peer: [UInt8]
    var address: String
    var token: String
    var network: Cluster
  }
  struct Pending {
    let state: String
    let method: String
    let pub: [UInt8]
    let secret: [UInt8]
    var message: [UInt8]?
    var transaction: [UInt8]?
    var broadcast = false
    /** Set when a caller awaits the result: the signature for a message, the signed bytes for a transaction. */
    var reply: CheckedContinuation<[UInt8], Error>?
  }
  var session: Session? = Keychain.read("phantom")
  var cluster = Cluster(rawValue: UserDefaults.standard.string(forKey: "cluster") ?? "") ?? .mainnet
  var pending: Pending?
  var notice: String?
  var busy = false
  var address: String? { session?.network == cluster ? session?.address : nil }
  /** Stops waiting for Phantom, for when the user came back without answering it. */
  func cancelPending() {
    pending?.reply?.resume(throwing: HootError("Cancelled in Hoot."))
    pending = nil
  }
  func disconnect() {
    cancelPending()
    session = nil
    Keychain.remove("phantom")
  }
  func switchNetwork(_ value: Cluster) {
    if cluster != value {
      disconnect()
      cluster = value
      UserDefaults.standard.set(value.rawValue, forKey: "cluster")
    }
  }
  func connect() async {
    guard cluster != .localnet else {
      notice = "Choose Mainnet, Devnet, or Testnet to connect Phantom."
      return
    }
    guard let keys = Sodium().box.keyPair() else {
      notice = "Could not start a secure session."
      return
    }
    let next = Pending(
      state: UUID().uuidString, method: "connect", pub: keys.publicKey, secret: keys.secretKey)
    await open(next, params: ["app_url": "hoot://wallet", "cluster": cluster.rawValue])
  }
  func sign(message: String) async throws {
    let bytes = Array(message.utf8)
    try await encrypted(
      "signMessage", params: ["message": Base58.encode(bytes), "display": "utf8"], message: bytes)
  }
  func sign(transaction: [UInt8], broadcast: Bool) async throws {
    try await encrypted(
      "signTransaction", params: ["transaction": Base58.encode(transaction)], tx: transaction,
      broadcast: broadcast)
  }
  /** Has Phantom sign a message and returns the 64-byte signature. */
  func signature(for message: [UInt8]) async throws -> [UInt8] {
    try await encrypted(
      "signMessage", params: ["message": Base58.encode(message), "display": "utf8"], message: message,
      awaiting: true)
  }
  /** Has Phantom sign a transaction without sending it, and returns the signed bytes. */
  func signed(_ transaction: [UInt8]) async throws -> [UInt8] {
    try await encrypted(
      "signTransaction", params: ["transaction": Base58.encode(transaction)], tx: transaction,
      awaiting: true)
  }
  @discardableResult private func encrypted(
    _ method: String, params: [String: String], message: [UInt8]? = nil, tx: [UInt8]? = nil,
    broadcast: Bool = false, awaiting: Bool = false
  ) async throws -> [UInt8] {
    guard let s = session, s.network == cluster else { throw HootError("Connect Phantom first.") }
    var fields = params
    fields["session"] = s.token
    let bytes = Array(try JSONEncoder().encode(fields))
    guard
      let sealed: (authenticatedCipherText: [UInt8], nonce: [UInt8]) = Sodium().box.seal(
        message: bytes, recipientPublicKey: s.peer, senderSecretKey: s.secret)
    else { throw HootError("Could not encrypt the wallet request.") }
    var next = Pending(
      state: UUID().uuidString, method: method, pub: s.pub, secret: s.secret, message: message,
      transaction: tx, broadcast: broadcast)
    let params = [
      "payload": Base58.encode(sealed.authenticatedCipherText), "nonce": Base58.encode(sealed.nonce),
    ]
    guard awaiting else {
      await open(next, params: params)
      return []
    }
    return try await withCheckedThrowingContinuation { reply in
      next.reply = reply
      Task { await open(next, params: params) }
    }
  }
  private func open(_ next: Pending, params: [String: String]) async {
    guard !busy else {
      next.reply?.resume(throwing: HootError("Phantom is still answering. Try again in a moment."))
      return
    }
    // A request the user never answered in Phantom gives way to this one.
    pending?.reply?.resume(throwing: HootError("Replaced by a newer wallet request."))
    var url = URLComponents(string: "https://phantom.com/ul/v1/" + next.method)!
    var fields = params
    fields["dapp_encryption_public_key"] = Base58.encode(next.pub)
    fields["redirect_link"] = "hoot://wallet/" + next.state
    url.queryItems = fields.map { URLQueryItem(name: $0, value: $1) }
    guard let link = url.url else { return }
    pending = next
    if !(await UIApplication.shared.open(link, options: [.universalLinksOnly: true])),
      pending?.state == next.state
    {
      pending = nil
      let message = "Install Phantom on this iPhone to connect a wallet."
      if let reply = next.reply { reply.resume(throwing: HootError(message)) } else { notice = message }
    }
  }
  func callback(_ url: URL) async {
    guard url.scheme == "hoot", url.host == "wallet", let p = pending, url.path == "/" + p.state
    else { return }
    pending = nil
    busy = true
    defer { busy = false }
    func field(_ name: String) -> String? {
      URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first {
        $0.name == name
      }?.value
    }
    do {
      if let error = field("errorMessage") { throw HootError(error) }
      let peer =
        p.method == "connect"
        ? field("phantom_encryption_public_key").flatMap(Base58.decode) : session?.peer
      guard let peer, peer.count == 32, let nonce = field("nonce").flatMap(Base58.decode),
        nonce.count == 24,
        let cipher = field("data").flatMap(Base58.decode), cipher.count >= 16,
        let bytes = Sodium().box.open(
          authenticatedCipherText: cipher, senderPublicKey: peer, recipientSecretKey: p.secret,
          nonce: nonce),
        let data = try JSONSerialization.jsonObject(with: Data(bytes)) as? [String: String]
      else { throw HootError("The wallet response could not be verified.") }
      if p.method == "connect" {
        guard let account = data["public_key"], Base58.address(account),
          let token = data["session"], !token.isEmpty
        else { throw HootError("Incomplete wallet response.") }
        let s = Session(
          pub: p.pub, secret: p.secret, peer: peer, address: account, token: token, network: cluster
        )
        try Keychain.save(s, "phantom")
        session = s
        return
      }
      guard let address, let keyBytes = Base58.decode(address) else {
        throw HootError("Wallet disconnected.")
      }
      let key = try Curve25519.Signing.PublicKey(rawRepresentation: keyBytes)
      if let message = p.message, let sig = data["signature"], let signature = Base58.decode(sig),
        key.isValidSignature(Data(signature), for: Data(message))
      {
        if let reply = p.reply { return reply.resume(returning: signature) }
        notice = "Message signed\n\n" + sig
      } else if let tx = p.transaction, let response = data["transaction"].flatMap(Base58.decode),
        let slot = Self.signedSlot(tx, response, key)
      {
        if let reply = p.reply { return reply.resume(returning: response) }
        let sig = Base58.encode(Array(response[(1 + slot * 64)..<(1 + slot * 64 + 64)]))
        if p.broadcast {
          let result: String = try await API.rpc(
            cluster.endpoint, "sendTransaction",
            [
              Data(response).base64EncodedString(),
              ["encoding": "base64", "preflightCommitment": "confirmed"],
            ])
          notice = "Transaction submitted\n\n" + result
        } else {
          notice = "Transaction signed\n\n" + sig
        }
      } else {
        throw HootError("The signature did not match the request.")
      }
    } catch {
      if let reply = p.reply { reply.resume(throwing: error) } else { notice = error.localizedDescription }
    }
  }
  /**
   * Checks that Phantom changed nothing but a signature, and that one of the signature slots is this wallet's.
   * Returns that slot. Transactions with several signers (a Jupiter deposit) keep the others as they were.
   */
  static func signedSlot(_ tx: [UInt8], _ response: [UInt8], _ key: Curve25519.Signing.PublicKey)
    -> Int?
  {
    guard let count = tx.first.map(Int.init), (1...127).contains(count), tx.count > 1 + count * 64,
      response.count == tx.count, response[0] == tx[0]
    else { return nil }
    let message = 1 + count * 64
    guard response.dropFirst(message).elementsEqual(tx.dropFirst(message)) else { return nil }
    let body = Data(tx.dropFirst(message))
    return (0..<count).first { slot in
      let range = (1 + slot * 64)..<(1 + slot * 64 + 64)
      return key.isValidSignature(Data(response[range]), for: body)
    }
  }
}
