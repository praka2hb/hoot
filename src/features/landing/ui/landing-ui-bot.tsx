import { useEffect } from 'react'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Path, Rect } from 'react-native-svg'

import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'

export type LandingMood = 'cool' | 'degen' | 'laughing' | 'lockedIn'

const INK = '#101012'
const BOX = '0 0 100 100'

/** A four-point sparkle centred on (cx, cy), used for the degen's star-struck eyes. */
function sparkle(cx: number, cy: number, r: number) {
  const k = r * 0.22
  return `M${cx} ${cy - r}Q${cx + k} ${cy - k} ${cx + r} ${cy}Q${cx + k} ${cy + k} ${cx} ${cy + r}Q${cx - k} ${cy + k} ${cx - r} ${cy}Q${cx - k} ${cy - k} ${cx} ${cy - r}Z`
}

/** A pill eye with its top half hidden behind a lid: flat on top, round underneath. */
function lidded(cx: number) {
  return `M${cx - 6} 43H${cx + 6}V52A6 6 0 0 1 ${cx - 6} 52Z`
}

/**
 * One of the landing screen's characters. Like every bot it has eyes and nothing else, so the
 * mood is all in their shape and in how the bot moves. `delay` is when the bot appears, so its
 * own gag can wait for it.
 */
export function LandingUiBot({
  color,
  delay = 0,
  mood,
  size,
}: {
  color: string
  delay?: number
  mood: LandingMood
  size: number
}) {
  // What the whole bot does: the laugher shakes, the degen can't sit still.
  const body = useSharedValue(0)
  // What the eyes do: a wink, a squint, a twinkle.
  const eyes = useSharedValue(0)

  useEffect(() => {
    if (mood === 'laughing') {
      const ha = withSequence(withTiming(1, { duration: 85 }), withTiming(0, { duration: 85 }))
      body.set(withDelay(delay + 500, withRepeat(withSequence(ha, ha, ha, ha, withDelay(1100, ha)), -1)))
      eyes.set(withRepeat(withTiming(1, { duration: 170, easing: Easing.inOut(Easing.quad) }), -1, true))
    }
    if (mood === 'degen') {
      const twitch = { duration: 110, easing: Easing.inOut(Easing.quad) }
      body.set(
        withDelay(
          delay + 900,
          withRepeat(
            withSequence(
              withTiming(1, twitch),
              withTiming(-1, twitch),
              withTiming(0, twitch),
              withDelay(1700, withTiming(0)),
            ),
            -1,
          ),
        ),
      )
      eyes.set(withRepeat(withTiming(1, { duration: 620, easing: Easing.inOut(Easing.sin) }), -1, true))
    }
    if (mood === 'cool') {
      // Leans back, and every so often lets one eye close.
      body.set(withRepeat(withTiming(1, { duration: 3200, easing: Easing.inOut(Easing.sin) }), -1, true))
      eyes.set(
        withDelay(
          delay + 1400,
          withRepeat(
            withSequence(
              withTiming(1, { duration: 140 }),
              withDelay(260, withTiming(0, { duration: 200 })),
              withDelay(3000, withTiming(0)),
            ),
            -1,
          ),
        ),
      )
    }
    if (mood === 'lockedIn') {
      // Never blinks. The stare just tightens and eases.
      eyes.set(withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin) }), -1, true))
    }
  }, [body, delay, eyes, mood])

  const bodyStyle = useAnimatedStyle(() => {
    if (mood === 'laughing') {
      return { transform: [{ translateY: -body.get() * size * 0.045 }] }
    }
    if (mood === 'cool') {
      return { transform: [{ rotate: `${-4 - body.get() * 5}deg` }] }
    }
    return { transform: [{ rotate: `${body.get() * 7}deg` }] }
  })
  const eyeStyle = useAnimatedStyle(() => {
    if (mood === 'cool') {
      return { transform: [{ scaleY: 1 - eyes.get() * 0.85 }] }
    }
    if (mood === 'degen') {
      return { transform: [{ scale: 0.86 + eyes.get() * 0.28 }] }
    }
    if (mood === 'laughing') {
      return { transform: [{ scaleY: 0.82 + eyes.get() * 0.3 }] }
    }
    return { transform: [{ scaleY: 1 - eyes.get() * 0.32 }, { scaleX: 1 + eyes.get() * 0.05 }] }
  })

  const layer = { height: size, position: 'absolute', width: size } as const

  let face = null
  if (mood === 'laughing') {
    // Eyes squeezed shut into two arches.
    face = (
      <Animated.View style={[layer, { transformOrigin: '50% 50%' }, eyeStyle]}>
        <Svg height={size} viewBox={BOX} width={size}>
          <Path d="M25 51Q36 33 47 51" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={7.5} />
          <Path d="M53 51Q64 33 75 51" fill="none" stroke={INK} strokeLinecap="round" strokeWidth={7.5} />
        </Svg>
      </Animated.View>
    )
  }
  if (mood === 'cool') {
    // Half-lidded and looking off to the side; the far eye is the one that winks.
    face = (
      <>
        <Svg height={size} style={layer} viewBox={BOX} width={size}>
          <Path d={lidded(44)} fill={INK} />
        </Svg>
        <Animated.View style={[layer, { transformOrigin: '50% 58%' }, eyeStyle]}>
          <Svg height={size} viewBox={BOX} width={size}>
            <Path d={lidded(70)} fill={INK} />
          </Svg>
        </Animated.View>
      </>
    )
  }
  if (mood === 'lockedIn') {
    // Narrowed to slits that slope in towards each other.
    face = (
      <Animated.View style={[layer, { transformOrigin: '50% 47%' }, eyeStyle]}>
        <Svg height={size} viewBox={BOX} width={size}>
          <Rect fill={INK} height={10} rx={5} transform="rotate(16 36 47)" width={20} x={26} y={42} />
          <Rect fill={INK} height={10} rx={5} transform="rotate(-16 64 47)" width={20} x={54} y={42} />
        </Svg>
      </Animated.View>
    )
  }
  if (mood === 'degen') {
    // Stars in its eyes.
    face = (
      <Animated.View style={[layer, { transformOrigin: '50% 46%' }, eyeStyle]}>
        <Svg height={size} viewBox={BOX} width={size}>
          <Path d={sparkle(35, 46, 14)} fill={INK} />
          <Path d={sparkle(65, 46, 14)} fill={INK} />
        </Svg>
      </Animated.View>
    )
  }

  return (
    <Animated.View style={bodyStyle}>
      <SwarmUiAvatar avatar={{ color, shape: 'diamond' }} face={face} size={size} />
    </Animated.View>
  )
}
