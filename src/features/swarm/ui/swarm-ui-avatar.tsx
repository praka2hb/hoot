import { useEffect, useId, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg'

import type { BotAvatar } from '@/features/swarm/data-access/swarm-types'
import { EXPRESSIONS, outline } from './avatar-faces'

const INK = '#101010'
const BOX = '0 0 128 128'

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
  eyes,
  face,
  float,
  size = 48,
  still,
}: {
  avatar: BotAvatar
  dimmed?: boolean
  eyes?: SharedValue<{ x: number; y: number; lid: number }>
  face?: ReactNode
  float?: boolean
  size?: number
  still?: boolean
}) {
  const id = 'face' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const reducedMotion = useReducedMotion()
  const [blinkDelay] = useState(() => 1800 + Math.random() * 3600)
  const lid = useSharedValue(1)
  const hover = useSharedValue(0)
  const glance = useSharedValue(0)
  const expression = EXPRESSIONS[avatar.shape] ?? EXPRESSIONS.circle
  const { offsetX, offsetY, tilt, dx, dy } = expression
  const rightHeight = avatar.shape === 'star' ? 13 : 21.2
  const color = avatar.color

  useEffect(() => {
    lid.set(1)
    hover.set(0)
    glance.set(0)
    if (still || reducedMotion) return
    if (!face)
      lid.set(
        withRepeat(
          withSequence(withDelay(blinkDelay, withTiming(0.1, { duration: 80 })), withTiming(1, { duration: 130 })),
          -1,
        ),
      )
    if (float) {
      hover.set(withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true))
      glance.set(
        withRepeat(
          withSequence(
            withDelay(blinkDelay + 80, withTiming(1, { duration: 220 })),
            withDelay(660, withTiming(0, { duration: 300 })),
          ),
          -1,
        ),
      )
    }
    return () => {
      cancelAnimation(lid)
      cancelAnimation(hover)
      cancelAnimation(glance)
    }
  }, [blinkDelay, face, float, glance, hover, lid, still, reducedMotion])

  const blink = useAnimatedStyle(() => {
    const pose = eyes?.get()
    return {
      transform: [
        { translateX: ((pose?.x ?? glance.get() * (dx >= 0 ? -4 : 4)) * size) / 128 },
        { translateY: ((pose?.y ?? 0) * size) / 128 },
        { scaleY: pose?.lid ?? lid.get() },
      ],
    }
  })
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateY: -hover.get() * size * 0.05 }, { rotate: `${tilt}deg` }],
  }))
  const layer = { position: 'absolute', height: size, width: size } as const

  return (
    <Animated.View style={[{ width: size, height: size, opacity: dimmed ? 0.4 : 1 }, motion]}>
      <Svg height={size} width={size} viewBox={BOX}>
        <Defs>
          <RadialGradient id={id} gradientUnits="userSpaceOnUse" cx={44} cy={31} rx={91} ry={91}>
            <Stop offset="0" stopColor={mix(color, 255, 0.25)} />
            <Stop offset={0.51} stopColor={color} />
            <Stop offset={0.9} stopColor={mix(color, 0, 0.16)} />
            <Stop offset="1" stopColor={color} />
          </RadialGradient>
          <LinearGradient id={id + 'porcelain'} x1="25%" y1="0%" x2="75%" y2="100%">
            <Stop offset="0" stopColor="#FFFFFF" />
            <Stop offset={0.63} stopColor="#FAFAF9" />
            <Stop offset="1" stopColor="#E5E5E3" />
          </LinearGradient>
        </Defs>
        <Path d={outline(expression.curves)} fill={`url(#${id})`} />
        {/* Eye and beak geometry from assets/images/hoot/owl.svg. */}
        <G transform={`translate(${offsetX} ${offsetY})`} fill={`url(#${id}porcelain)`}>
          <Circle cx={40.5} cy={56} r={18.2} />
          <Circle cx={84.4} cy={58.3} r={21.3} />
          <Path d="M56 73Q55.5 72 56.8 72H64.1Q65.3 72 64.9 73.3Q63.8 78.6 61.2 81.8Q60.6 82.6 60 81.7Q57.3 78 56 73Z" />
        </G>
      </Svg>
      {face ? (
        <View style={layer}>{face}</View>
      ) : (
        <Animated.View
          style={[
            layer,
            {
              left: (size * (offsetX + dx)) / 128,
              top: (size * (offsetY + dy)) / 128,
              transformOrigin: '50% 43.75%',
            },
            blink,
          ]}
        >
          <Svg height={size} width={size} viewBox={BOX}>
            <Rect x={38.5} y={46.2} width={8.8} height={18.2} rx={4.4} fill={INK} />
            {avatar.shape === 'triangle' ? (
              <Path d="M76 60Q85 49 94 60" fill="none" stroke={INK} strokeWidth={5.5} strokeLinecap="round" />
            ) : (
              <Rect x={81.4} y={57.3 - rightHeight / 2} width={10} height={rightHeight} rx={5} fill={INK} />
            )}
          </Svg>
        </Animated.View>
      )}
    </Animated.View>
  )
}
