import { useEffect, useId } from 'react'
import { useWindowDimensions } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg'

import { useTheme } from '@/features/shell/data-access/use-theme'

const FALLBACK = ['#898986', '#A9A9A5', '#777775']

// Where each blob of light sits, as fractions of the canvas.
const BLOBS = [
  { cx: 0.12, cy: 0.2, rx: 0.62, ry: 0.42 },
  { cx: 0.92, cy: 0.1, rx: 0.58, ry: 0.4 },
  { cx: 0.6, cy: 0.62, rx: 0.6, ry: 0.4 },
]

/**
 * Soft, out-of-focus pools of colour behind a screen. Sits absolutely at the top of its parent
 * and drifts slowly, so glass surfaces above it feel lit from behind.
 */
export function ShellUiAura({ colors, height = 460 }: { colors?: string[]; height?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const { width } = useWindowDimensions()
  const { isDark } = useTheme()
  const drift = useSharedValue(0)
  const palette = colors?.length ? colors : FALLBACK

  useEffect(() => {
    drift.set(withRepeat(withTiming(1, { duration: 9000, easing: Easing.inOut(Easing.sin) }), -1, true))
  }, [drift])

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: (drift.get() - 0.5) * 36 }, { translateY: (drift.get() - 0.5) * 22 }, { scale: 1.12 }],
  }))

  return (
    <Animated.View pointerEvents="none" style={[{ height, left: 0, position: 'absolute', top: 0, width }, style]}>
      <Svg height={height} width={width}>
        <Defs>
          {BLOBS.map((_, index) => {
            const color = palette[index % palette.length]
            return (
              <RadialGradient cx="50%" cy="50%" id={`${id}${index}`} key={index} r="50%">
                <Stop offset="0" stopColor={color} stopOpacity={isDark ? 0.34 : 0.3} />
                <Stop offset="0.55" stopColor={color} stopOpacity={isDark ? 0.12 : 0.11} />
                <Stop offset="1" stopColor={color} stopOpacity={0} />
              </RadialGradient>
            )
          })}
        </Defs>
        {BLOBS.map((blob, index) => (
          <Ellipse
            cx={blob.cx * width}
            cy={blob.cy * height}
            fill={`url(#${id}${index})`}
            key={index}
            rx={blob.rx * width}
            ry={blob.ry * height}
          />
        ))}
      </Svg>
    </Animated.View>
  )
}
