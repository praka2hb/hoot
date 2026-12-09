import { useEffect, useId, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, Ellipse, RadialGradient, Rect, Stop } from 'react-native-svg'

import type { BotAvatar } from '@/features/swarm/data-access/swarm-types'
import { EYE_HEIGHT, EYE_WIDTH, eyeCentres, GAZES } from '@/features/swarm/ui/avatar-faces'

const INK = '#101012'

function mix(hex: string, target: number, amount: number) {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  const channel = (shift: number) => {
    const base = (value >> shift) & 255
    return Math.round(base + (target - base) * amount)
  }
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`
}

/**
 * A bot's face: a soft orb of light whose edge melts into a glow, with two pill eyes that blink.
 * `float` adds a slow hover for hero placements; `still` turns all motion off. `face` swaps the
 * eyes for another expression, drawn in the same square as the orb.
 */
export function SwarmUiAvatar({
  avatar,
  dimmed,
  face,
  float,
  size = 48,
  still,
}: {
  avatar: BotAvatar
  dimmed?: boolean
  face?: ReactNode
  float?: boolean
  size?: number
  still?: boolean
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [blinkDelay] = useState(() => 1800 + Math.random() * 3600)
  const lid = useSharedValue(1)
  const hover = useSharedValue(0)
  const gaze = GAZES[avatar.shape]

  useEffect(() => {
    if (still || face) {
      return
    }
    lid.set(
      withRepeat(
        withSequence(
          withDelay(blinkDelay, withTiming(0.1, { duration: 80 })),
          withTiming(1, { duration: 130 }),
          // A quick second blink now and then reads as alive rather than mechanical.
          withDelay(180, withTiming(0.1, { duration: 70 })),
          withTiming(1, { duration: 120 }),
        ),
        -1,
      ),
    )
  }, [blinkDelay, face, lid, still])

  useEffect(() => {
    if (!float || still) {
      return
    }
    hover.set(withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true))
  }, [float, hover, still])

  const eyeStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: lid.get() }] }))
  const orbStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -hover.get() * size * 0.05 }] }))
  const glowStyle = useAnimatedStyle(() => ({
    opacity: 1 - hover.get() * 0.25,
    transform: [{ scale: 1 + hover.get() * 0.05 }],
  }))

  const layer = { height: size, position: 'absolute', width: size } as const

  return (
    <View style={{ height: size, opacity: dimmed ? 0.4 : 1, width: size }}>
      {/* The glow that spills below the orb, like light through frosted glass. */}
      <Animated.View style={[layer, glowStyle]}>
        <Svg height={size} viewBox="0 0 100 100" width={size}>
          <Defs>
            <RadialGradient cx="50%" cy="50%" id={`${id}h`} r="50%">
              <Stop offset="0" stopColor={avatar.color} stopOpacity={0.55} />
              <Stop offset="0.6" stopColor={avatar.color} stopOpacity={0.28} />
              <Stop offset="1" stopColor={avatar.color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx={50} cy={56} fill={`url(#${id}h)`} rx={50} ry={44} />
        </Svg>
      </Animated.View>

      <Animated.View style={[layer, orbStyle]}>
        <Svg height={size} viewBox="0 0 100 100" width={size}>
          <Defs>
            <RadialGradient cx="50%" cy="38%" id={`${id}o`} r="62%">
              <Stop offset="0" stopColor={mix(avatar.color, 255, 0.5)} />
              <Stop offset="0.45" stopColor={mix(avatar.color, 255, 0.12)} />
              <Stop offset="0.64" stopColor={avatar.color} stopOpacity={0.96} />
              <Stop offset="0.8" stopColor={avatar.color} stopOpacity={0.6} />
              <Stop offset="0.92" stopColor={avatar.color} stopOpacity={0.2} />
              <Stop offset="1" stopColor={avatar.color} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient cx="50%" cy="50%" id={`${id}s`} r="50%">
              <Stop offset="0" stopColor="#FFF" stopOpacity={0.5} />
              <Stop offset="1" stopColor="#FFF" stopOpacity={0} />
            </RadialGradient>
            <RadialGradient cx="50%" cy="50%" id={`${id}d`} r="50%">
              <Stop offset="0" stopColor={mix(avatar.color, 0, 0.35)} stopOpacity={0.45} />
              <Stop offset="1" stopColor={mix(avatar.color, 0, 0.35)} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={50} cy={49} fill={`url(#${id}o)`} r={48} />
          <Ellipse cx={50} cy={72} fill={`url(#${id}d)`} rx={30} ry={14} />
          <Ellipse cx={50} cy={22} fill={`url(#${id}s)`} rx={26} ry={13} />
        </Svg>

        {face ? (
          <View style={layer}>{face}</View>
        ) : (
          <Animated.View style={[layer, { transformOrigin: `50% ${gaze.y}%` }, eyeStyle]}>
            <Svg height={size} viewBox="0 0 100 100" width={size}>
              {eyeCentres(gaze).map((x) => (
                <Rect
                  fill={INK}
                  height={EYE_HEIGHT}
                  key={x}
                  rx={EYE_WIDTH / 2}
                  width={EYE_WIDTH}
                  x={x - EYE_WIDTH / 2}
                  y={gaze.y - EYE_HEIGHT / 2}
                />
              ))}
            </Svg>
          </Animated.View>
        )}
      </Animated.View>
    </View>
  )
}
