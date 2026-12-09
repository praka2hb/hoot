import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Ellipse, G, Path, Rect } from 'react-native-svg'

import { useTheme } from '@/features/shell/data-access/use-theme'

const WIDTH = 354
const HEIGHT = 96
// The diagonals on the H and T echo the cut of the owl's ear tufts.
const H = 'M16 9H38L33 38H62L67 9H91L77 87H53L58 57H29L24 87H0L13 15Z'
const T = 'M271 9H354L350 24L344 30H318L308 87H283L293 30H267Z'
const EYES = [133, 220]

export function ShellUiWordmark({ height = 38, still = false }: { height?: number; still?: boolean }) {
  const { backgroundColor, foregroundColor } = useTheme()
  const reduceMotion = useReducedMotion()
  const lid = useSharedValue(1)
  const width = (height * WIDTH) / HEIGHT

  useEffect(() => {
    if (still || reduceMotion) {
      lid.set(1)
      return
    }
    lid.set(
      withRepeat(
        withSequence(withDelay(4100, withTiming(0.12, { duration: 85 })), withTiming(1, { duration: 140 })),
        -1,
      ),
    )
    return () => cancelAnimation(lid)
  }, [lid, reduceMotion, still])

  const blink = useAnimatedStyle(() => ({ transform: [{ scaleY: lid.get() }] }))
  const box = `0 0 ${WIDTH} ${HEIGHT}`

  return (
    <View accessible accessibilityLabel="Hoot" accessibilityRole="header" style={{ width, height }}>
      <Svg width={width} height={height} viewBox={box}>
        <G fill={foregroundColor}>
          <Path d={H} />
          {EYES.map((cx) => (
            <Ellipse key={cx} cx={cx} cy={48} rx={40} ry={41} />
          ))}
          <Path d={T} />
        </G>
      </Svg>
      <Animated.View style={[{ position: 'absolute', width, height }, blink]}>
        <Svg width={width} height={height} viewBox={box}>
          {EYES.map((cx) => (
            <Rect
              key={cx}
              x={cx - 8}
              y={29}
              width={17}
              height={38}
              rx={8.5}
              fill={backgroundColor}
              transform={`rotate(10 ${cx} 48)`}
            />
          ))}
        </Svg>
      </Animated.View>
    </View>
  )
}
