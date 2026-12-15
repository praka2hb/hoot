import SwiftUI

struct StarterAgent: Decodable, Identifiable {
  let id: String
  let summary: String
  let design: Design

  static let all: [StarterAgent] = {
    guard let url = Bundle.main.url(forResource: "agents", withExtension: "json", subdirectory: "agents"),
      let data = try? Data(contentsOf: url),
      let agents = try? JSONDecoder().decode([StarterAgent].self, from: data)
    else { return [] }
    return agents
  }()
}

struct FirstAgent: View {
  let skip: () -> Void
  let start: (Design) -> Void
  let custom: () -> Void
  @Environment(\.accessibilityReduceMotion) private var reduced
  @State private var selection: String? = StarterAgent.all.first?.id
  @State private var playing = StarterAgent.all.first?.id

  var body: some View {
    if let agent = StarterAgent.all.first(where: { $0.id == selection }) ?? StarterAgent.all.first {
      GeometryReader { geo in
        let side = min(218, geo.size.width * 0.52, max(128, geo.size.height * 0.29))
        ScrollView {
          VStack(spacing: 0) {
            Button("Skip", action: skip)
              .font(.ui(size: 16, weight: .semibold)).foregroundStyle(Theme.muted)
              .frame(minWidth: 48, minHeight: 48).contentShape(Rectangle())
              .frame(maxWidth: .infinity, alignment: .trailing).padding(.horizontal, 18)
              .accessibilityLabel("Skip agent selection")
            Text("Meet your first agent")
              .font(.ui(size: 29, weight: .bold, relativeTo: .title)).tracking(-0.7)
              .accessibilityAddTraits(.isHeader).padding(.horizontal, 20).padding(.top, 16)

            ScrollView(.horizontal) {
              HStack(spacing: 0) {
                ForEach(StarterAgent.all) { item in
                  page(item, side: side)
                    .containerRelativeFrame(.horizontal)
                    .accessibilityHidden(item.id != agent.id)
                }
              }.scrollTargetLayout()
            }
            .scrollIndicators(.hidden)
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $selection, anchor: .center)
            .onScrollPhaseChange { _, phase, context in
              guard phase == .idle else { return }
              let geo = context.geometry
              let index = Int((geo.contentOffset.x / max(1, geo.containerSize.width)).rounded())
              if StarterAgent.all.indices.contains(index) { playing = StarterAgent.all[index].id }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxHeight: .infinity)
            .padding(.vertical, 12)

            HStack(spacing: 0) {
              ForEach(StarterAgent.all) { item in
                let selected = item.id == agent.id
                Button {
                  withAnimation(reduced ? nil : .smooth(duration: 0.3)) { selection = item.id }
                } label: {
                  Capsule().fill(selected ? Theme.accent : Theme.muted.opacity(0.26))
                    .frame(width: selected ? 18 : 7, height: 7)
                    .frame(width: 28, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityLabel(item.design.name)
                .accessibilityAddTraits(selected ? .isSelected : [])
              }
            }
            .padding(.bottom, 10)
            VStack(spacing: 6) {
              Button { start(agent.design) } label: {
                Text("Start Chat").font(.ui(size: 18, weight: .bold))
                  .foregroundStyle(Theme.onAccent).padding(.vertical, 16)
                  .frame(maxWidth: .infinity, minHeight: 54).background(Theme.accent, in: Capsule())
              }.buttonStyle(PressStyle()).accessibilityHint("Start a chat with " + agent.design.name)
              Button("Create My Own", action: custom)
                .font(.ui(size: 17, weight: .semibold)).foregroundStyle(Theme.muted)
                .frame(minHeight: 48)
            }.frame(maxWidth: 440).padding(.horizontal, 24).padding(.bottom, 10)
          }
          .multilineTextAlignment(.center)
          .frame(minHeight: geo.size.height)
        }.scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .vertical)
      }
      .screen()
    }
  }

  private func page(_ agent: StarterAgent, side: CGFloat) -> some View {
    let design = agent.design
    return VStack(spacing: 0) {
      AgentPortrait(agent: agent, side: side, active: playing == agent.id && !reduced)
        .padding(.top, side * 0.13).padding(.bottom, side * 0.43)
      Text(design.name).font(.ui(size: 24, weight: .bold, relativeTo: .title2)).tracking(-0.4)
      Text(agent.summary).font(.ui(size: 17, weight: .medium)).foregroundStyle(Theme.muted)
        .lineSpacing(3).frame(maxWidth: 320).padding(.top, 9)
    }
    .padding(.horizontal, 28).accessibilityElement(children: .combine)
  }
}

/// Shared with Android. Each track holds [milliseconds, value] pairs in the logo’s 128-point space.
private struct AgentMotion: Decodable {
  struct Mark: Decodable {
    let start, end: CGFloat
    let points: [CGPoint]
    let weight: CGFloat?
  }
  let x, y, turn, zoom, stretch, lookX, lookY, lid: [CGPoint]?
  let marks: [Mark]
  static let all: [String: AgentMotion] = {
    guard let file = Bundle.main.url(forResource: "motion", withExtension: "json", subdirectory: "agents"),
      let data = try? Data(contentsOf: file),
      let clips = try? JSONDecoder().decode([String: AgentMotion].self, from: data)
    else { return [:] }
    return clips
  }()

  static func sample(_ track: [CGPoint]?, at ms: CGFloat, fallback: CGFloat = 0) -> CGFloat {
    guard let track, var previous = track.first else { return fallback }
    if ms <= previous.x { return previous.y }
    for point in track.dropFirst() {
      if ms <= point.x {
        let t = (ms - previous.x) / (point.x - previous.x)
        return previous.y + (point.y - previous.y) * t * t * (3 - 2 * t)
      }
      previous = point
    }
    return previous.y
  }
}

private struct AgentPortrait: View {
  let agent: StarterAgent
  let side: CGFloat
  let active: Bool
  @State private var start = Date()

  var body: some View {
    TimelineView(.animation(minimumInterval: 1.0 / 60, paused: !active)) { frame in
      let elapsed = active ? max(0, frame.date.timeIntervalSince(start) * 1000 - 90) : 0
      AgentPose(avatar: agent.design.avatar, side: side, clip: AgentMotion.all[agent.id], ms: elapsed)
    }
    .onChange(of: active, initial: true) { if active { start = Date() } }
    .contentShape(Rectangle())
    .onTapGesture { if active { start = Date() } }
  }
}

private struct AgentPose: View {
  let avatar: Avatar
  let side: CGFloat
  let clip: AgentMotion?
  let ms: CGFloat

  var body: some View {
    let unit = side / 128
    let idle = max(0, ms - 1550).truncatingRemainder(dividingBy: 4800)
    let x = AgentMotion.sample(clip?.x, at: ms)
    let y = AgentMotion.sample(clip?.y, at: ms) - 2.5 * (1 - cos(idle * .pi / 2400))
    let stretch = AgentMotion.sample(clip?.stretch, at: ms, fallback: 1)
    let zoom = AgentMotion.sample(clip?.zoom, at: ms, fallback: 1)
    let blink = min(1, 0.1 + abs(idle - 2100) / 110)
    let lid = AgentMotion.sample(clip?.lid, at: ms, fallback: 1) * blink
    let gaze = CGPoint(x: AgentMotion.sample(clip?.lookX, at: ms), y: AgentMotion.sample(clip?.lookY, at: ms))

    ZStack {
      Ellipse().fill(avatar.tint.opacity(0.19))
        .frame(width: side * 0.54, height: side * 0.065).blur(radius: side * 0.045)
        .scaleEffect(x: 1 + y / 80, y: 1).opacity(min(1, 1 + y / 36))
        .offset(x: x * unit * 0.6, y: side * 0.56)
      OwlAvatar(avatar: avatar, size: side, lid: lid, gaze: gaze)
        .scaleEffect(x: zoom / sqrt(stretch), y: zoom * stretch)
        .rotationEffect(.degrees(AgentMotion.sample(clip?.turn, at: ms)))
        .offset(x: x * unit, y: y * unit)
      if ms > 0, ms < 1550, let clip {
        Canvas { context, _ in
          context.translateBy(x: side * 0.25, y: side * 0.25)
          context.scaleBy(x: unit, y: unit)
          for mark in clip.marks where ms > mark.start && ms < mark.end {
            let p = mark.points
            var path = Path()
            path.move(to: p[0])
            if p.count == 4 {
              path.addCurve(to: p[3], control1: p[1], control2: p[2])
            } else {
              for point in p.dropFirst() { path.addLine(to: point) }
            }
            context.opacity = min(1, (ms - mark.start) / 110, (mark.end - ms) / 150)
            let reveal = min(1, (ms - mark.start) / 165)
            context.stroke(path.trimmedPath(from: 0, to: reveal), with: .color(avatar.tint),
              style: StrokeStyle(lineWidth: mark.weight ?? 4, lineCap: .round, lineJoin: .round))
          }
        }.frame(width: side * 1.5, height: side * 1.5).allowsHitTesting(false)
      }
    }.frame(width: side, height: side)
  }
}
