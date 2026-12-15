import { useStore } from '@nanostores/react'
import { usePathname } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  FadeOut,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { $landingDismissed } from '@/features/landing/data-access/landing-store'
import { LandingUiOwl } from '@/features/landing/ui/landing-ui-owl'
import { FirstAgent } from '@/features/landing/ui/first-agent'
import { $firstAgentSeen } from '@/features/swarm/data-access/swarm-store'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'
import { Text } from '@/features/shell/ui/text'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'

let openingSeen = false
const OPENING_MS = 2400

export function LandingFeature() {
  const { account, connect } = useHootWallet()
  const dismissed = useStore($landingDismissed)
  const seen = useStore($firstAgentSeen)
  const path = usePathname()
  if (!account && !dismissed) return <LandingScreen connect={connect} />
  return !seen && path === '/' ? <FirstAgent /> : null
}

function LandingScreen({ connect }: { connect: () => Promise<unknown> }) {
  const reducedMotion = useReducedMotion()
  const [opening, setOpening] = useState(() => !openingSeen && !reducedMotion)
  const time = useSharedValue(opening ? 0 : 1)
  const finishOpening = useCallback(() => {
    openingSeen = true
    setOpening(false)
  }, [])

  useEffect(() => {
    if (!opening) return
    time.set(
      withTiming(1, { duration: OPENING_MS, easing: Easing.linear }, (finished) => {
        if (finished) scheduleOnRN(finishOpening)
      }),
    )
    return () => cancelAnimation(time)
  }, [finishOpening, opening, time])

  function skipOpening() {
    cancelAnimation(time)
    time.set(1)
    finishOpening()
  }

  const curtain = useAnimatedStyle(() => ({
    opacity: interpolate(time.get(), [0.52, 0.84], [1, 0], Extrapolation.CLAMP),
  }))
  const reveal = useAnimatedStyle(() => ({
    opacity: interpolate(time.get(), [0.74, 0.97], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(time.get(), [0.74, 1], [17, 0], Extrapolation.CLAMP) }],
  }))

  const { backgroundColor, foregroundColor, mutedColor } = useTheme()
  const insets = useSafeAreaInsets()
  const { height, width } = useWindowDimensions()
  const contentWidth = Math.min(width - 40, 480)
  const sceneHeight = Math.min(contentWidth * 0.94, Math.max(160, (height - insets.top - insets.bottom) * 0.37))
  const titleSize = contentWidth < 330 ? 50 : 62

  return (
    <Animated.View
      accessibilityViewIsModal
      exiting={FadeOut.duration(180)}
      style={[StyleSheet.absoluteFill, { backgroundColor }]}
    >
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#090909' }, curtain]} />
      <ScrollView
        scrollEnabled={!opening}
        accessibilityElementsHidden={opening}
        importantForAccessibility={opening ? 'no-hide-descendants' : 'auto'}
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          alignItems: 'center',
          flexGrow: 1,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 8,
        }}
      >
        <View style={{ width: contentWidth, flexGrow: 1, gap: 18 }}>
          <View style={{ flexGrow: 1, justifyContent: 'center' }}>
            <LandingUiOwl opening={opening} time={time} height={sceneHeight} width={contentWidth} />
          </View>
          <Animated.View style={[{ paddingHorizontal: 4, paddingBottom: 12, gap: 10 }, reveal]}>
            <Text
              accessibilityRole="header"
              style={{
                color: foregroundColor,
                fontSize: titleSize,
                fontWeight: '800',
                letterSpacing: -2.8,
                lineHeight: titleSize + 1,
              }}
            >
              {'Eyes on\nSolana.'}
            </Text>
            <Text style={{ color: mutedColor, fontSize: 17, fontWeight: '500', lineHeight: 23, maxWidth: 355 }}>
              Give your bots a job. They scout new pools, flag token risks, and follow wallets.
            </Text>
          </Animated.View>
          <Animated.View style={reveal}>
            <WalletUiConnectButton connect={connect} size="lg">
              Connect wallet
            </WalletUiConnectButton>
            <ShellUiPress
              accessibilityRole="button"
              onPress={() => $landingDismissed.set(true)}
              style={{ alignItems: 'center', justifyContent: 'center', minHeight: 48 }}
            >
              <Text style={{ color: foregroundColor, fontWeight: '600', fontSize: 15 }}>Look around first</Text>
            </ShellUiPress>
          </Animated.View>
        </View>
      </ScrollView>
      {opening && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Skip opening animation"
          onPress={skipOpening}
          style={StyleSheet.absoluteFill}
        >
          <Text
            style={{
              alignSelf: 'flex-end',
              marginRight: 24,
              marginTop: insets.top + 12,
              fontSize: 14,
              color: '#989898',
            }}
          >
            Skip
          </Text>
        </Pressable>
      )}
    </Animated.View>
  )
}
