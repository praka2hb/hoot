import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import { Text } from '@/features/shell/ui/text'

/** A small live indicator: a dot with a ring that keeps expanding away from it. */
export function SwarmUiPulse({ color = '#22C55E', size = 10 }: { color?: string; size?: number }) {
  const ring = useSharedValue(0)

  useEffect(() => {
    ring.set(withRepeat(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), -1))
  }, [ring])

  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.6 * (1 - ring.get()),
    transform: [{ scale: 1 + ring.get() * 1.6 }],
  }))

  return (
    <View style={{ height: size, width: size }}>
      <Animated.View
        style={[
          { backgroundColor: color, borderRadius: size, height: size, position: 'absolute', width: size },
          ringStyle,
        ]}
      />
      <View style={{ backgroundColor: color, borderRadius: size, height: size, width: size }} />
    </View>
  )
}

function Dot({ color, delay }: { color: string; delay: number }) {
  const lift = useSharedValue(0)

  useEffect(() => {
    lift.set(
      withDelay(delay, withRepeat(withTiming(1, { duration: 420, easing: Easing.inOut(Easing.quad) }), -1, true)),
    )
  }, [delay, lift])

  const style = useAnimatedStyle(() => ({
    opacity: 0.35 + lift.get() * 0.65,
    transform: [{ translateY: -lift.get() * 4 }],
  }))

  return <Animated.View style={[{ backgroundColor: color, borderRadius: 4, height: 7, width: 7 }, style]} />
}

/** Three bouncing dots shown while a bot is working, with a short line saying what it is doing. */
export function SwarmUiTyping({ color, label }: { color: string; label?: string }) {
  return (
    <View
      accessibilityLabel={label ?? 'Working'}
      className="flex-row items-center gap-2.5 self-start rounded-full bg-surface px-4 py-3"
    >
      <View className="flex-row items-center gap-1.5">
        <Dot color={color} delay={0} />
        <Dot color={color} delay={140} />
        <Dot color={color} delay={280} />
      </View>
      {label ? <Text className="text-sm text-muted">{label}</Text> : null}
    </View>
  )
}
