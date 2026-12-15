import { useEffect, useState } from 'react'
import { Pressable } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  type SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg'

import clips from '../../../../assets/agents/motion.json'
import type { BotAvatar } from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'

type Mark = { start: number; end: number; points: number[][]; weight?: number }
type Track = number[][]
type Motion = Partial<Record<'x' | 'y' | 'turn' | 'stretch' | 'zoom' | 'lookX' | 'lookY' | 'lid', Track>> & {
  marks: Mark[]
}
const AnimatedPath = Animated.createAnimatedComponent(Path)

// [milliseconds, value] in the same 128-point coordinate system as the iPhone renderer.
function sample(track: Track | undefined, ms: number, fallback = 0) {
  'worklet'
  if (!track?.length) return fallback
  let previous = track[0]
  if (ms <= previous[0]) return previous[1]
  for (let i = 1; i < track.length; i++) {
    const point = track[i]
    if (ms <= point[0]) {
      const t = (ms - previous[0]) / (point[0] - previous[0])
      return previous[1] + (point[1] - previous[1]) * t * t * (3 - 2 * t)
    }
    previous = point
  }
  return previous[1]
}

function Accent({ mark, clock, color }: { mark: Mark; clock: SharedValue<number>; color: string }) {
  const { points, weight, start, end } = mark
  const [origin, ...rest] = points
  const length = rest.reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i][0], y - points[i][1]), 0)
  const animatedProps = useAnimatedProps(() => {
    const ms = clock.get()
    return {
      opacity: Math.max(0, Math.min(1, (ms - start) / 110, (end - ms) / 150)),
      strokeDashoffset: length * (1 - Math.max(0, Math.min(1, (ms - start) / 165))),
    }
  })
  return (
    <AnimatedPath
      d={`M${origin.join(' ')} ${points.length === 4 ? 'C' : 'L'}${rest.flat().join(' ')}`}
      animatedProps={animatedProps}
      fill="none"
      stroke={color}
      strokeWidth={weight ?? 4}
      strokeDasharray={[length, length]}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  )
}

export function AgentPortrait({
  id,
  avatar,
  side,
  active,
}: {
  id: string
  avatar: BotAvatar
  side: number
  active: boolean
}) {
  const clip: Motion = clips[id as keyof typeof clips]
  const [replay, setReplay] = useState(0)
  const clock = useSharedValue(0)
  const idle = useSharedValue(0)
  const unit = side / 128

  useEffect(() => {
    clock.set(0)
    idle.set(0)
    if (!active) return
    clock.set(withDelay(90, withTiming(1550, { duration: 1550, easing: Easing.linear })))
    idle.set(withDelay(1640, withRepeat(withTiming(4800, { duration: 4800, easing: Easing.linear }), -1)))
    return () => {
      cancelAnimation(clock)
      cancelAnimation(idle)
    }
  }, [active, clock, idle, replay])

  const position = useDerivedValue(() => ({
    x: sample(clip.x, clock.get()),
    y: sample(clip.y, clock.get()) - 2.5 * (1 - Math.cos((idle.get() * Math.PI) / 2400)),
  }))
  const eyes = useDerivedValue(() => ({
    x: sample(clip.lookX, clock.get()),
    y: sample(clip.lookY, clock.get()),
    lid: sample(clip.lid, clock.get(), 1) * Math.min(1, 0.1 + Math.abs(idle.get() - 2100) / 110),
  }))
  const head = useAnimatedStyle(() => {
    const ms = clock.get()
    const zoom = sample(clip.zoom, ms, 1)
    const stretch = sample(clip.stretch, ms, 1)
    return {
      transform: [
        { translateX: position.get().x * unit },
        { translateY: position.get().y * unit },
        { rotate: `${sample(clip.turn, ms)}deg` },
        { scaleX: zoom / Math.sqrt(stretch) },
        { scaleY: zoom * stretch },
      ],
    }
  })
  const shadow = useAnimatedStyle(() => ({
    opacity: Math.min(1, 1 + position.get().y / 36),
    transform: [{ translateX: position.get().x * unit * 0.6 }, { scaleX: 1 + position.get().y / 80 }],
  }))

  return (
    <Pressable
      accessible={false}
      disabled={!active}
      onPress={() => setReplay((n) => n + 1)}
      style={{ width: side, height: side }}
    >
      <Animated.View style={[{ position: 'absolute', top: side * 0.97 }, shadow]}>
        <Svg width={side} height={side * 0.18}>
          <Defs>
            <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0" stopColor={avatar.color} stopOpacity={0.2} />
              <Stop offset="1" stopColor={avatar.color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx="50%" cy="50%" rx="36%" ry="50%" fill={`url(#${id})`} />
        </Svg>
      </Animated.View>
      <Animated.View style={head}>
        <SwarmUiAvatar avatar={avatar} size={side} still eyes={eyes} />
      </Animated.View>
      {active && (
        <Svg
          pointerEvents="none"
          width={side * 1.5}
          height={side * 1.5}
          viewBox="-32 -32 192 192"
          style={{ position: 'absolute', left: -side * 0.25, top: -side * 0.25 }}
        >
          {clip.marks.map((mark, i) => (
            <Accent key={i} mark={mark} clock={clock} color={avatar.color} />
          ))}
        </Svg>
      )}
    </Pressable>
  )
}
