import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  interpolateColor,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'

export function LandingUiOwl({
  width,
  height,
  opening,
  time,
}: {
  width: number
  height: number
  opening: boolean
  time: SharedValue<number>
}) {
  const still = useReducedMotion()
  const gaze = useSharedValue(0)
  const lid = useSharedValue(1)
  const size = Math.min(width * 0.64, height * 0.87, 270)

  useEffect(() => {
    if (still || opening) return
    gaze.set(
      withRepeat(
        withSequence(
          withDelay(1400, withTiming(1, { duration: 320 })),
          withDelay(650, withTiming(0, { duration: 380 })),
          withDelay(3400, withTiming(0, { duration: 1 })),
        ),
        -1,
      ),
    )
    lid.set(
      withRepeat(
        withSequence(
          withDelay(2900, withTiming(0.1, { duration: 75 })),
          withTiming(1, { duration: 120 }),
          withDelay(2600, withTiming(1, { duration: 1 })),
        ),
        -1,
      ),
    )
    return () => {
      cancelAnimation(gaze)
      cancelAnimation(lid)
    }
  }, [gaze, lid, opening, still])

  // Move the same owl into its resting position, so the reveal needs no swap between screens.
  const head = useAnimatedStyle(() => {
    const settle = Easing.inOut(Easing.cubic)(interpolate(time.get(), [0.38, 0.86], [0, 1], Extrapolation.CLAMP))
    return {
      transform: [
        { translateY: (1 - settle) * Math.min(height * 0.31, 98) },
        { rotate: `${(1 - settle) * -6 + gaze.get() * 2}deg` },
        { scale: 1 + (1 - settle) * 0.85 },
      ],
    }
  })
  const face = useAnimatedStyle(() => ({
    opacity: interpolate(time.get(), [0.37, 0.56], [0, 1], Extrapolation.CLAMP),
  }))
  const eyes = useAnimatedStyle(() => {
    const t = time.get()
    const blink = interpolate(t, [0, 0.05, 0.17, 0.32, 0.38, 0.47], [0.04, 0.04, 1, 1, 0.05, 1], Extrapolation.CLAMP)
    const glance = interpolate(t, [0.16, 0.24, 0.36, 0.56], [0, 1, 1, 0], Extrapolation.CLAMP)
    return {
      opacity: interpolate(t, [0, 0.09], [0, 1], Extrapolation.CLAMP),
      backgroundColor: interpolateColor(t, [0.37, 0.48], ['#FAFAF9', '#101010']),
      transform: [{ translateX: (glance + gaze.get()) * size * 0.019 }, { scaleY: blink * lid.get() }],
    }
  })

  return (
    <View
      accessible
      accessibilityLabel="Hoot owl"
      accessibilityRole="image"
      style={{ alignItems: 'center', justifyContent: 'center', height, width }}
    >
      <Animated.View style={[{ height: size, width: size }, head]}>
        <Animated.Image
          resizeMode="stretch"
          source={require('../../../../assets/images/hoot/owl-body.png')}
          style={[{ height: size, width: size }, face]}
        />
        {[
          [38.5, 46.2, 8.8, 18.2],
          [81.4, 46.7, 10, 21.2],
        ].map(([x, y, w, h]) => (
          <Animated.View
            key={x}
            style={[
              {
                position: 'absolute',
                left: (size * x) / 128,
                top: (size * y) / 128,
                width: (size * w) / 128,
                height: (size * h) / 128,
                borderRadius: (size * w) / 256,
              },
              eyes,
            ]}
          />
        ))}
      </Animated.View>
    </View>
  )
}
