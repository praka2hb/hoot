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

import { Text } from '@/features/shell/ui/text'
import type { BotAvatar } from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from './swarm-ui-avatar'

/** How long each step line stays before the next one slides in. The last one stays. */
const STEP_MS = 2400
/** Width of the bright band that sweeps across the label, as a share of its length. */
const BAND = 0.22
const SWEEP_MS = 1700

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
    // The band starts before the first letter and ends after the last, so the sweep never jumps.
    const center = sweep.get() * (1 + BAND * 2) - BAND
    const distance = Math.abs(center - index / Math.max(1, count - 1))
    const glow = Math.max(0, 1 - distance / BAND)
    return { opacity: 0.42 + glow * 0.58 }
  })
  return (
    <Animated.View style={style}>
      <Text className="text-[15px] font-medium leading-5 text-foreground">{char === ' ' ? ' ' : char}</Text>
    </Animated.View>
  )
}

/** A label with a soft light passing over it, left to right, the way a thought moves. */
function Shimmer({ text }: { text: string }) {
  const reducedMotion = useReducedMotion()
  const sweep = useSharedValue(0)

  useEffect(() => {
    if (reducedMotion) return
    sweep.set(0)
    sweep.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }), -1))
  }, [reducedMotion, sweep, text])

  if (reducedMotion) {
    return <Text className="text-[15px] font-medium leading-5 text-muted">{text}</Text>
  }
  const chars = [...text]
  return (
    <View className="flex-row">
      {chars.map((char, index) => (
        <Letter char={char} count={chars.length} index={index} key={index} sweep={sweep} />
      ))}
    </View>
  )
}

/**
 * Shown while a bot works on an answer: its owl, floating, next to a line saying what it is doing. The line
 * moves through `steps` and holds on the last one; after a few seconds a quiet timer appears. The timer counts
 * from when this appears, so give it a new `key` for each wait.
 */
export function SwarmUiThinking({ avatar, steps }: { avatar: BotAvatar; steps: string[] }) {
  const [since] = useState(() => Date.now())
  const [step, setStep] = useState(0)
  const [seconds, setSeconds] = useState(0)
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

  return (
    <Animated.View
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      className="flex-row items-center gap-3 self-start"
      entering={FadeIn.duration(240)}
      exiting={FadeOut.duration(180)}
      layout={LinearTransition.duration(220)}
    >
      <SwarmUiAvatar avatar={avatar} float size={32} />
      <View className="gap-0.5">
        {/* Each step slides up and out as the next slides in. Fixed height keeps the row still. */}
        <View className="h-5 min-w-56 overflow-hidden">
          <Animated.View
            className="absolute left-0 top-0"
            entering={FadeInDown.duration(280)}
            exiting={FadeOutUp.duration(220)}
            key={label}
          >
            <Shimmer text={label} />
          </Animated.View>
        </View>
        {seconds >= 3 ? (
          <Animated.Text className="font-mono text-xs text-muted" entering={FadeIn.duration(300)}>
            {seconds}s
          </Animated.Text>
        ) : null}
      </View>
    </Animated.View>
  )
}
