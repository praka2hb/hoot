import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutUp,
  LinearTransition,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import type { BotAvatar } from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from './swarm-ui-avatar'

/** How long each step line stays before the next one slides in. The last one stays. */
const STEP_MS = 2200
/** Width of the bright band that sweeps across the label, as a share of its length. */
const BAND = 0.24
const SWEEP_MS = 1600

function Letter({
  char,
  index,
  count,
  sweep,
}: {
  char: string
  index: number
  count: number
  sweep: SharedValue<number>
}) {
  const style = useAnimatedStyle(() => {
    const center = sweep.get() * (1 + BAND * 2) - BAND
    const distance = Math.abs(center - index / Math.max(1, count - 1))
    const glow = Math.max(0, 1 - distance / BAND)
    return { opacity: 0.44 + glow * 0.56 }
  })
  return (
    <Animated.View style={style}>
      <Text className="text-[14px] font-semibold leading-5 text-foreground">{char === ' ' ? ' ' : char}</Text>
    </Animated.View>
  )
}

function Shimmer({ text }: { text: string }) {
  const reducedMotion = useReducedMotion()
  const sweep = useSharedValue(0)

  useEffect(() => {
    if (reducedMotion) return
    sweep.set(0)
    sweep.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }), -1))
  }, [reducedMotion, sweep, text])

  if (reducedMotion) {
    return <Text className="text-[14px] font-semibold leading-5 text-muted">{text}</Text>
  }
  const chars = [...text]
  return (
    <View className="flex-row flex-wrap">
      {chars.map((char, index) => (
        <Letter char={char} count={chars.length} index={index} key={index} sweep={sweep} />
      ))}
    </View>
  )
}

/**
 * Elevated glass live-reasoning pill shown while a bot fetches Solana data or coordinates teammates.
 */
export function SwarmUiThinking({ avatar, steps }: { avatar: BotAvatar; steps: string[] }) {
  const { glass, isDark } = useTheme()
  const reducedMotion = useReducedMotion()
  const [since] = useState(() => Date.now())
  const [step, setStep] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const pulse = useSharedValue(0.4)
  const label = steps[Math.min(step, steps.length - 1)] ?? 'Thinking'

  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - since) / 1000)), 500)
    return () => clearInterval(timer)
  }, [since])

  useEffect(() => {
    if (step >= steps.length - 1) return
    const timer = setTimeout(() => setStep((value) => value + 1), STEP_MS)
    return () => clearTimeout(timer)
  }, [step, steps.length])

  useEffect(() => {
    if (reducedMotion) return
    pulse.set(withRepeat(withTiming(1, { duration: 950, easing: Easing.inOut(Easing.sin) }), -1, true))
  }, [pulse, reducedMotion])

  const dotStyle = useAnimatedStyle(() => ({
    opacity: pulse.get(),
    transform: [{ scale: 0.82 + pulse.get() * 0.25 }],
  }))

  const barStyle = useAnimatedStyle(() => ({
    opacity: 0.22 + pulse.get() * 0.28,
  }))

  const skeletonBg = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.09)'

  return (
    <Animated.View
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      className="w-full gap-2.5 self-start rounded-[22px] px-3.5 py-3"
      entering={FadeIn.duration(220)}
      exiting={FadeOut.duration(160)}
      layout={LinearTransition.duration(220)}
      style={[
        glass,
        {
          borderColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.06)',
          borderWidth: 1,
        },
      ]}
    >
      <View className="flex-row items-center gap-2.5">
        <SwarmUiAvatar avatar={avatar} float size={30} />
        <View className="flex-1 gap-0.5">
          <View className="h-5 overflow-hidden">
            <Animated.View
              className="absolute left-0 top-0"
              entering={FadeInDown.duration(260)}
              exiting={FadeOutUp.duration(200)}
              key={label}
            >
              <Shimmer text={label} />
            </Animated.View>
          </View>
        </View>
        <View className="flex-row items-center gap-1.5">
          {seconds >= 2 ? (
            <Animated.Text className="font-mono text-[11px] font-semibold text-muted" entering={FadeIn.duration(240)}>
              {seconds}s
            </Animated.Text>
          ) : null}
          <Animated.View
            style={[
              {
                backgroundColor: '#10B981',
                borderRadius: 999,
                height: 7,
                width: 7,
              },
              dotStyle,
            ]}
          />
        </View>
      </View>

      <View className="gap-1.5 pl-10 pr-4">
        <Animated.View style={[{ backgroundColor: skeletonBg, borderRadius: 999, height: 6, width: '78%' }, barStyle]} />
        <Animated.View style={[{ backgroundColor: skeletonBg, borderRadius: 999, height: 6, width: '48%' }, barStyle]} />
      </View>
    </Animated.View>
  )
}
