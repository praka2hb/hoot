import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'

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
