import SwiftUI
import UIKit

/// The Android app's look: monochrome, messenger-style, near-black on warm off-white (inverted in
/// dark mode), the Urbanist typeface, white cards with a hairline border, and soft colour auras.
enum Theme {
  static let background = Color(light: 0xF6F6F3, dark: 0x070707)
  static let surface = Color(light: 0xFFFFFF, dark: 0x131313)
  /** Quiet fill for chips and inputs ("default" on Android). */
  static let fill = Color(light: 0xEDEDEA, dark: 0x1E1E1E)
  static let border = Color(light: 0xE6E6E1, dark: 0x222222)
  static let accent = Color(light: 0x0A0A0A, dark: 0xFAFAFA)
  static let onAccent = Color(light: 0xFDFDFC, dark: 0x0A0A0A)
  static let muted = Color(light: 0x6B7280, dark: 0xA3A3A3)
  static let danger = Color(light: 0xDC2626, dark: 0xF87171)
  /** Card surface that lets an aura behind it show through. */
  static let glass = Color(
    UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 1, alpha: 0.055) : .white })
  static let glassStroke = Color(
    UIColor {
      $0.userInterfaceStyle == .dark ? UIColor(white: 1, alpha: 0.09) : UIColor(white: 0, alpha: 0.05)
    })

  static let family = "Urbanist"

  /** Makes navigation bars use the app typeface. */
  static func apply() {
    let title = UIFont(name: "Urbanist-SemiBold", size: 17) ?? .systemFont(ofSize: 17, weight: .semibold)
    let large = UIFont(name: "Urbanist-SemiBold", size: 32) ?? .systemFont(ofSize: 32, weight: .semibold)
    let bar = UINavigationBar.appearance()
    bar.titleTextAttributes = [.font: title]
    bar.largeTitleTextAttributes = [.font: large]
    let item = UIBarButtonItem.appearance()
    if let body = UIFont(name: "Urbanist-Medium", size: 17) {
      item.setTitleTextAttributes([.font: body], for: .normal)
    }
    for state: UIControl.State in [.normal, .selected] {
      if let tab = UIFont(name: "Urbanist-SemiBold", size: 10) {
        UITabBarItem.appearance().setTitleTextAttributes([.font: tab], for: state)
      }
    }
  }
}

extension Color {
  init(light: UInt32, dark: UInt32) {
    func color(_ hex: UInt32) -> UIColor {
      UIColor(
        red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255,
        blue: CGFloat(hex & 255) / 255, alpha: 1)
    }
    self.init(UIColor { $0.userInterfaceStyle == .dark ? color(dark) : color(light) })
  }
}

extension Font {
  /** A text style in Urbanist, scaling with Dynamic Type like the system styles. */
  static func ui(_ style: Font.TextStyle) -> Font {
    let (size, face): (CGFloat, String) =
      switch style {
      case .largeTitle: (34, "Bold")
      case .title: (28, "Bold")
      case .title2: (22, "SemiBold")
      case .title3: (20, "SemiBold")
      case .headline: (17, "SemiBold")
      case .callout: (16, "Regular")
      case .subheadline: (15, "Regular")
      case .footnote: (13, "Regular")
      case .caption: (12, "Regular")
      case .caption2: (11, "Regular")
      default: (17, "Regular")
      }
    return .custom("Urbanist-" + face, size: size, relativeTo: style)
  }
  /** A fixed size in Urbanist that still follows Dynamic Type around the given style. */
  static func ui(size: CGFloat, weight: Font.Weight = .regular, relativeTo style: Font.TextStyle = .body)
    -> Font
  {
    let face =
      switch weight {
      case .medium: "Medium"
      case .semibold: "SemiBold"
      case .bold: "Bold"
      case .heavy, .black: "ExtraBold"
      default: "Regular"
      }
    return .custom("Urbanist-" + face, size: size, relativeTo: style)
  }
}

// MARK: - Surfaces

extension View {
  /** Android's `glass` card: white (or faint white in dark mode) with a hairline border. */
  func card(_ radius: CGFloat = 30, fill: Color = Theme.glass) -> some View {
    background(fill, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
      .overlay(
        RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Theme.glassStroke))
  }
  /** Android's `bg-surface border border-border` panel. */
  func panel(_ radius: CGFloat = 26) -> some View {
    background(Theme.surface, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
      .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Theme.border))
  }
  /** A screen on the app's warm background. */
  func screen() -> some View {
    background(Theme.background.ignoresSafeArea()).scrollContentBackground(.hidden)
  }
}

/** Small uppercase caption above a group, like Android's section labels. */
struct Eyebrow: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text.uppercased()).font(.ui(size: 12, weight: .semibold, relativeTo: .caption))
      .tracking(0.8).foregroundStyle(Theme.muted)
  }
}

/** The app's two heading sizes: `page` names a screen, the default names a section. */
struct Heading: View {
  let text: String
  var page = false
  init(_ text: String, page: Bool = false) {
    self.text = text
    self.page = page
  }
  var body: some View {
    Text(text)
      .font(page ? .ui(size: 30, weight: .semibold, relativeTo: .largeTitle) : .ui(size: 22, weight: .medium, relativeTo: .title2))
      .tracking(page ? -0.5 : 0).foregroundStyle(Theme.accent).accessibilityAddTraits(.isHeader)
  }
}

// MARK: - Buttons

/** Sinks slightly while held, so cards and buttons feel physical. */
struct PressStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.contentShape(Rectangle())
      .scaleEffect(configuration.isPressed ? 0.97 : 1)
      .animation(
        configuration.isPressed ? .easeOut(duration: 0.09) : .spring(duration: 0.35, bounce: 0),
        value: configuration.isPressed)
  }
}

/** The filled, full-width pill used for a screen's main action. */
struct PrimaryButton: ButtonStyle {
  var compact = false
  @Environment(\.isEnabled) private var enabled
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.ui(size: 16, weight: .semibold, relativeTo: .body))
      .foregroundStyle(enabled ? Theme.onAccent : Theme.muted)
      .frame(maxWidth: compact ? nil : .infinity)
      .padding(.vertical, compact ? 11 : 16).padding(.horizontal, compact ? 20 : 24)
      .background(enabled ? Theme.accent : Theme.fill, in: Capsule())
      .scaleEffect(configuration.isPressed ? 0.97 : 1)
      .animation(.spring(duration: 0.3, bounce: 0), value: configuration.isPressed)
  }
}

/** The bordered pill used for secondary actions such as Share or Delete. */
struct OutlineButton: ButtonStyle {
  var tint: Color = Theme.accent
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.ui(size: 16, weight: .medium, relativeTo: .body)).foregroundStyle(tint)
      .frame(maxWidth: .infinity).padding(.vertical, 14)
      .overlay(Capsule().strokeBorder(Theme.border))
      .contentShape(Capsule())
      .opacity(configuration.isPressed ? 0.6 : 1)
  }
}

/** A quiet text link under a primary button, such as "Describe it instead". */
struct QuietLink: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.font(.ui(.subheadline)).foregroundStyle(Theme.muted)
      .frame(maxWidth: .infinity).padding(.vertical, 8).contentShape(Rectangle())
      .opacity(configuration.isPressed ? 0.5 : 1)
  }
}

/** A text field drawn like Android's inputs: rounded surface with a hairline border. */
struct FieldStyle: ViewModifier {
  var radius: CGFloat = 16
  func body(content: Content) -> some View {
    content.padding(.horizontal, 16).padding(.vertical, 14)
      .panel(radius)
  }
}

extension View {
  func field(_ radius: CGFloat = 16) -> some View { modifier(FieldStyle(radius: radius)) }
}

// MARK: - Aura

/**
 * Soft, out-of-focus pools of colour behind a screen. Sits at the top of its parent and drifts
 * slowly, so cards above it feel lit from behind.
 */
struct Aura: View {
  var colors: [Color]
  var height: CGFloat = 460
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var reduced
  @State private var drift = false
  private static let blobs: [(cx: CGFloat, cy: CGFloat, rx: CGFloat, ry: CGFloat)] = [
    (0.12, 0.2, 0.62, 0.42), (0.92, 0.1, 0.58, 0.4), (0.6, 0.62, 0.6, 0.4),
  ]
  var body: some View {
    GeometryReader { geo in
      let width = geo.size.width
      ZStack {
        ForEach(Self.blobs.indices, id: \.self) { index in
          let blob = Self.blobs[index]
          let color = colors.isEmpty ? Color.gray : colors[index % colors.count]
          let strong = scheme == .dark ? 0.34 : 0.3
          let soft = scheme == .dark ? 0.12 : 0.11
          Ellipse()
            .fill(
              RadialGradient(
                stops: [
                  .init(color: color.opacity(strong), location: 0),
                  .init(color: color.opacity(soft), location: 0.55),
                  .init(color: color.opacity(0), location: 1),
                ], center: .center, startRadius: 0, endRadius: blob.rx * width)
            )
            .frame(width: blob.rx * width * 2, height: blob.ry * height * 2)
            .position(x: blob.cx * width, y: blob.cy * height)
        }
      }
      .frame(width: width, height: height)
      .scaleEffect(1.12)
      .offset(x: drift ? 18 : -18, y: drift ? 11 : -11)
    }
    .frame(height: height).frame(maxHeight: .infinity, alignment: .top)
    .ignoresSafeArea().allowsHitTesting(false).accessibilityHidden(true)
    .onAppear {
      guard !reduced else { return }
      withAnimation(.easeInOut(duration: 9).repeatForever(autoreverses: true)) { drift = true }
    }
  }
}

// MARK: - Owl

/** The agent avatar with Android’s motion: it blinks now and then, and big ones float gently. */
struct LiveOwl: View {
  var avatar: Avatar
  var size: CGFloat = 64
  var float = false
  var dimmed = false
  @Environment(\.accessibilityReduceMotion) private var reduced
  @State private var lid: CGFloat = 1
  @State private var glance: CGFloat = 0
  @State private var hover = false
  var body: some View {
    OwlAvatar(avatar: avatar, size: size, lid: lid, glance: glance)
      .offset(y: hover ? -size * 0.05 : 0)
      .opacity(dimmed ? 0.4 : 1)
      .task(id: reduced) {
        guard !reduced else { hover = false; lid = 1; glance = 0; return }
        if float {
          withAnimation(.easeInOut(duration: 2.6).repeatForever(autoreverses: true)) { hover = true }
        }
        while !Task.isCancelled {
          do { try await Task.sleep(for: .milliseconds(Int.random(in: 1800...5400))) } catch { return }
          withAnimation(.easeIn(duration: 0.08)) { lid = 0.1 }
          do { try await Task.sleep(for: .milliseconds(90)) } catch { return }
          withAnimation(.easeOut(duration: 0.13)) { lid = 1 }
          if float {
            withAnimation(.easeOut(duration: 0.22)) { glance = 1 }
            do { try await Task.sleep(for: .milliseconds(880)) } catch { return }
            withAnimation(.easeInOut(duration: 0.3)) { glance = 0 }
          }
        }
      }
  }
}

/** Android's colour names for the owl palette. */
let avatarColorNames: [String: String] = [
  "#08B85B": "Emerald", "#FF5125": "Vermilion", "#225590": "Midnight", "#00B9BA": "Turquoise",
  "#3663FC": "Cobalt", "#F13A83": "Raspberry", "#F97316": "Tangerine", "#EAB308": "Gold",
  "#22C55E": "Leaf", "#14B8A6": "Jade", "#3B82F6": "Sky", "#8B5CF6": "Violet", "#EC4899": "Rose",
  "#EF4444": "Scarlet", "#737373": "Graphite",
]

let skillBlurbs: [(id: String, label: String, blurb: String)] = [
  ("research", "Token research", "Prices, safety checks, holders"),
  ("launches", "New launches", "New and trending pools, trades"),
  ("wallets", "Wallets", "Holdings and activity of any wallet"),
  ("traders", "Traders & sentiment", "Calls, positioning and track records"),
  ("trading", "Trading", "Quotes and Swap buttons you sign"),
  ("stocks", "Tokenized stocks", "xStocks and other tokenized stocks"),
]

let personas: [(id: String, label: String, tagline: String)] = [
  ("witty", "Witty", "Dry, quick, slightly smug."),
  ("ruthless", "Ruthless", "Zero filter, zero patience."),
  ("analytical", "Analytical", "Numbers first, feelings never."),
  ("memelord", "Meme-lord", "Terminally online."),
]

/** Short relative time like Android's list rows: "now", "5m", "3h", "2d". */
func shortAgo(_ date: Date, now: Date = Date()) -> String {
  let seconds = max(0, now.timeIntervalSince(date))
  if seconds < 60 { return "now" }
  if seconds < 3600 { return "\(Int(seconds / 60))m" }
  if seconds < 86400 { return "\(Int(seconds / 3600))h" }
  if seconds < 604800 { return "\(Int(seconds / 86400))d" }
  return date.formatted(.dateTime.month(.abbreviated).day())
}
