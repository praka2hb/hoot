import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { BlurView } from 'expo-blur'
import { usePathname } from 'expo-router'
import { useEffect, useId, useState } from 'react'
import { Keyboard, Platform, Pressable, useWindowDimensions, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { TAP_SPRING } from '@/features/shell/data-access/motion'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { $blurTarget } from '@/features/shell/ui/shell-ui-blur-screen'

type IconName = keyof typeof Ionicons.glyphMap

const TABS: Record<string, { icon: IconName; iconActive: IconName; label: string }> = {
  '(swarm)': { icon: 'home-outline', iconActive: 'home', label: 'Bots' },
  settings: { icon: 'grid-outline', iconActive: 'grid', label: 'Settings' },
  wallet: { icon: 'wallet-outline', iconActive: 'wallet', label: 'Wallet' },
}

// Each tab owns a wide slot; the pill behind the active one is narrower and centred in it.
const ITEM_WIDTH = 72
const ITEM_HEIGHT = 38
const PILL_WIDTH = 56
/** How far above the buttons the backdrop starts fading in. */
const FADE = 24
/** How far above the buttons the blur itself starts. */
const BLUR_LEAD = 8
const BLUR_INTENSITY = 80

interface TabRoute {
  key: string
  name: string
  state?: { index?: number }
}

interface TabBarProps {
  navigateToTab(routeKey: string): void
  state: { index: number; routes: TabRoute[] }
}

/**
 * Icon-only tabs with a pill that slides behind the active one. The bar floats over the screen:
 * content scrolls underneath and shows through a blurred backdrop whose top edge fades out.
 */
export function ShellUiTabBar({ navigateToTab, state }: TabBarProps) {
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const { backgroundColor, foregroundColor, isDark, mutedColor } = useTheme()
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const blurTarget = useStore($blurTarget)

  const routes = state.routes.filter((route) => TABS[route.name])
  const activeRoute = state.routes[state.index]
  const activeIndex = Math.max(
    0,
    routes.findIndex((route) => route.key === activeRoute?.key),
  )
  const offset = useSharedValue(activeIndex * ITEM_WIDTH)

  useEffect(() => {
    offset.set(withSpring(activeIndex * ITEM_WIDTH, TAP_SPRING))
  }, [activeIndex, offset])

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }))

  // Screens pushed on top of a tab (a chat, a sheet) get the whole height.
  const inChat = usePathname().startsWith('/bot/')
  const isNested = (activeRoute?.state?.index ?? 0) > 0
  if (keyboardOpen || (isNested && !inChat)) {
    return null
  }

  // iOS: tuck into the home-indicator zone, which is mostly empty. Android: stay clear of the
  // system navigation buttons / gesture bar, with a gap above them.
  const paddingBottom = Platform.OS === 'ios' ? Math.max(insets.bottom - 14, 8) : insets.bottom + 12
  const backdropHeight = FADE + ITEM_HEIGHT + paddingBottom
  const blurHeight = BLUR_LEAD + ITEM_HEIGHT + paddingBottom
  // The tint expo-blur lays over the blur for the two tints used below.
  const tintOpacity = (BLUR_INTENSITY / 100) * (isDark ? 0.75 : 0.78)

  return (
    <View
      pointerEvents="box-none"
      style={{
        alignItems: 'center',
        bottom: 0,
        left: 0,
        paddingBottom,
        paddingTop: inChat ? 6 : FADE,
        position: inChat ? 'relative' : 'absolute',
        backgroundColor: inChat ? backgroundColor : undefined,
        right: 0,
      }}
    >
      {!inChat && blurTarget ? (
        <BlurView
          blurMethod="dimezisBlurView"
          blurTarget={blurTarget}
          intensity={BLUR_INTENSITY}
          pointerEvents="none"
          style={{ bottom: 0, height: blurHeight, left: 0, position: 'absolute', right: 0 }}
          tint={isDark ? 'systemChromeMaterialDark' : 'light'}
        />
      ) : null}
      {!inChat && (
        <View pointerEvents="none" style={{ bottom: 0, left: 0, position: 'absolute' }}>
          <Svg height={backdropHeight} width={width}>
            <Defs>
              {/* Ramps the page up to the blur's own tint, so the blur starts without a visible line. */}
              <LinearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <Stop offset="0" stopColor={backgroundColor} stopOpacity={0} />
                <Stop offset="1" stopColor={backgroundColor} stopOpacity={tintOpacity} />
              </LinearGradient>
            </Defs>
            <Rect fill={`url(#${id})`} height={backdropHeight - blurHeight} width={width} />
          </Svg>
        </View>
      )}
      <View style={{ flexDirection: 'row' }}>
        <Animated.View
          style={[
            {
              backgroundColor: isDark ? '#3A3A3C' : '#E4E4DF',
              borderRadius: ITEM_HEIGHT / 2,
              height: ITEM_HEIGHT,
              left: (ITEM_WIDTH - PILL_WIDTH) / 2,
              position: 'absolute',
              top: 0,
              width: PILL_WIDTH,
            },
            pill,
          ]}
        />
        {routes.map((route, index) => {
          const tab = TABS[route.name]
          const focused = index === activeIndex
          return (
            <Pressable
              accessibilityLabel={tab.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              hitSlop={6}
              key={route.key}
              onPress={() => navigateToTab(route.key)}
              style={{ alignItems: 'center', height: ITEM_HEIGHT, justifyContent: 'center', width: ITEM_WIDTH }}
            >
              <Ionicons
                color={focused ? foregroundColor : mutedColor}
                name={focused ? tab.iconActive : tab.icon}
                size={22}
              />
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}
