import type { PropsWithChildren } from 'react'
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native'
import { TAP_SPRING } from '@/features/shell/data-access/motion'
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'

/** A Pressable that sinks slightly while held, so cards and buttons feel physical. */
export function ShellUiPress({
  children,
  className,
  ...props
}: PropsWithChildren<
  Omit<PressableProps, 'children' | 'style'> & { className?: string; style?: StyleProp<ViewStyle> }
>) {
  const scale = useSharedValue(1)
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }))

  return (
    <Animated.View style={style}>
      <Pressable
        {...props}
        className={className}
        onPressIn={(event) => {
          scale.set(withTiming(0.97, { duration: 90 }))
          props.onPressIn?.(event)
        }}
        onPressOut={(event) => {
          scale.set(withSpring(1, TAP_SPRING))
          props.onPressOut?.(event)
        }}
      >
        {children}
      </Pressable>
    </Animated.View>
  )
}
