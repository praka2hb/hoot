import { useEffect, useId, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg'

import type { BotAvatar } from '@/features/swarm/data-access/swarm-types'
import { EXPRESSIONS } from './avatar-faces'

const OUTLINE =
  'M20.6 9.6Q21.4 6.3 23.5 9L39 28.4Q62.5 24.5 87 28.4L106.7 15.4Q109.5 13.5 110.2 17C113.1 28.6 116.4 44.5 115.4 62.7C114 94.2 96.8 114.8 67.1 120.2Q63.6 120.9 60.2 120C29.3 113.9 12.9 92.4 12.2 62.2Q11.5 38.9 20.6 9.6Z'
const BEAK = 'M56 73Q55.5 72 56.8 72H64.1Q65.3 72 64.9 73.3Q63.8 78.6 61.2 81.8Q60.6 82.6 60 81.7Q57.3 78 56 73Z'
const BOX = '0 0 128 128'
const INK = '#131415'

const SHADING: Record<string, readonly [string, string, string]> = {
  '#08B85B': ['#82F981', '#007344', '#3AE692'],
  '#FF5125': ['#FFAC65', '#B72C18', '#FF8052'],
  '#225590': ['#72A8CC', '#112849', '#4C7FBA'],
  '#00B9BA': ['#6CF5D7', '#006B71', '#27D6CB'],
  '#3663FC': ['#73AEFF', '#2335AA', '#6388FF'],
  '#F13A83': ['#FFA1B8', '#AC1B5B', '#FF6A9E'],
}

function mix(hex: string, target: number, amount: number) {
  const rgb = Number.parseInt(hex.slice(1), 16)
  const channels = [16, 8, 0].map((shift) => {
    const base = (rgb >> shift) & 255
    return Math.round(base + (target - base) * amount)
  })
  return `rgb(${channels.join(',')})`
}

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
  const reducedMotion = useReducedMotion()
  const [blinkDelay] = useState(() => 1800 + Math.random() * 3600)
  const lid = useSharedValue(1)
  const hover = useSharedValue(0)
  const expression = EXPRESSIONS[avatar.shape] ?? EXPRESSIONS.circle
  const focused = avatar.shape === 'squircle'
  const color = avatar.color.toUpperCase()
  const [light, deep, rim] = SHADING[color] ?? [mix(color, 255, 0.38), mix(color, 0, 0.37), mix(color, 255, 0.18)]

  useEffect(() => {
    lid.set(1)
    hover.set(0)
    if (still || reducedMotion) return
    if (!face)
      lid.set(
        withRepeat(
          withSequence(withDelay(blinkDelay, withTiming(0.1, { duration: 80 })), withTiming(1, { duration: 130 })),
          -1,
        ),
      )
    if (float) hover.set(withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true))
    return () => {
      cancelAnimation(lid)
      cancelAnimation(hover)
    }
  }, [blinkDelay, face, float, hover, lid, still, reducedMotion])

  const blink = useAnimatedStyle(() => ({ transform: [{ scaleY: lid.get() }] }))
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateY: -hover.get() * size * 0.05 }, { rotate: `${expression.tilt}deg` }],
  }))
  const layer = { position: 'absolute', height: size, width: size } as const
  const discs = (
    <>
      <Circle cx={40.5} cy={56} r={focused ? 18.5 : 18.2} />
      <Circle cx={focused ? 83.5 : 84.4} cy={focused ? 56 : 58.3} r={focused ? 18.5 : 21.3} />
    </>
  )

  return (
    <View style={{ width: size, height: size, opacity: dimmed ? 0.4 : 1 }}>
      <Animated.View style={[layer, motion]}>
        <Svg height={size} width={size} viewBox={BOX}>
          <Defs>
            <RadialGradient id={id + 'body'} cx="32%" cy="23%" rx="88%" ry="88%">
              <Stop offset="0" stopColor={light} />
              <Stop offset={0.28} stopColor={color} />
              <Stop offset={0.66} stopColor={color} />
              <Stop offset={0.94} stopColor={deep} />
              <Stop offset="1" stopColor={rim} />
            </RadialGradient>
            <LinearGradient id={id + 'edge'} x2="55%" y2="100%">
              <Stop offset="0" stopColor={light} />
              <Stop offset={0.65} stopColor={deep} />
              <Stop offset="1" stopColor={rim} />
            </LinearGradient>
            <LinearGradient id={id + 'white'} x1="25%" x2="75%" y2="100%">
              <Stop offset="0" stopColor="#FFFFFF" />
              <Stop offset={0.63} stopColor="#FAFAF9" />
              <Stop offset="1" stopColor="#E5E5E3" />
            </LinearGradient>
          </Defs>
          <Path d={OUTLINE} fill={`url(#${id}body)`} stroke={`url(#${id}edge)`} strokeWidth={1} />
          <G fill={`url(#${id}white)`}>
            {discs}
            <Path d={BEAK} />
          </G>
        </Svg>
        {face ? (
          <View style={layer}>{face}</View>
        ) : (
          <Animated.View style={[layer, { transformOrigin: '50% 45%' }, blink]}>
            <Svg height={size} width={size} viewBox={BOX}>
              <Rect x={36.5 + expression.dx} y={47 + expression.dy} width={8.8} height={18} rx={4.4} fill={INK} />
              {avatar.shape === 'triangle' ? (
                <Path d="M74 59Q83 49 93 58" fill="none" stroke={INK} strokeWidth={4.7} strokeLinecap="round" />
              ) : (
                <Rect
                  x={79 + expression.dx}
                  y={(focused ? 47 : 48) + expression.dy}
                  width={focused ? 8.8 : 10}
                  height={focused ? 18 : 21}
                  rx={4.5}
                  fill={INK}
                />
              )}
            </Svg>
          </Animated.View>
        )}
        {expression.lids && !face && (
          <Svg height={size} width={size} viewBox={BOX} style={layer}>
            <Defs>
              <ClipPath id={id + 'lids'}>{discs}</ClipPath>
            </Defs>
            <Path d={expression.lids} fill={deep} clipPath={`url(#${id}lids)`} />
          </Svg>
        )}
      </Animated.View>
    </View>
  )
}
