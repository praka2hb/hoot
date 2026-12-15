import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { Image, Pressable, ScrollView, Share, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiAura } from '@/features/shell/ui/shell-ui-aura'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { Text } from '@/features/shell/ui/text'
import { fmtAmount, fmtUsd, short } from '@/features/swarm/data-access/format'
import { SwarmUiTokenDetail, TOKEN_HAIRLINE as HAIRLINE, useTokenPage } from '@/features/swarm/ui/swarm-ui-token-detail'

/** The full-screen token page. A chat thread shows the same body unfolded inside a token card instead. */
export function SwarmFeatureToken({
  botId,
  mint,
  pool: initialPool,
  symbol: initialSymbol,
}: {
  botId?: string
  mint: string
  pool?: string
  symbol?: string
}) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const { foregroundColor, glass, isDark, mutedColor } = useTheme()
  const page = useTokenPage({ mint, pool: initialPool, symbol: initialSymbol })
  const { isUp, positionAmount, positionUsd, symbol, token } = page

  function openSwap(side: 'buy' | 'sell') {
    haptic()
    router.push({
      params: { ...(botId ? { botId } : {}), mint, side, symbol },
      pathname: '/swap',
    })
  }

  function askBotAlert() {
    haptic()
    if (botId) {
      router.replace({
        params: { draft: `Alert me if ${symbol} (${mint}) drops 10%`, id: botId },
        pathname: '/bot/[id]',
      })
    } else {
      router.back()
    }
  }

  return (
    <View className="flex-1 bg-background">
      <ShellUiAura colors={[isUp ? '#22C55E' : '#6366F1']} height={280} />

      {/* Top Navigation Bar matching reference layout */}
      <View className="flex-row items-center justify-between px-4 pb-2" style={{ paddingTop: insets.top + 8 }}>
        <ShellUiPress
          accessibilityLabel="Back"
          accessibilityRole="button"
          className="h-11 w-11 items-center justify-center rounded-full"
          onPress={() => router.back()}
          style={glass}
        >
          <Ionicons color={foregroundColor} name="chevron-back" size={22} />
        </ShellUiPress>

        <Pressable
          accessibilityLabel="Share token mint address"
          className="mx-2 flex-1 items-center"
          onPress={() => {
            haptic()
            void Share.share({ message: mint })
          }}
        >
          <View className="flex-row items-center gap-1">
            <Text className="text-[15px] font-bold text-foreground" numberOfLines={1}>
              {symbol}
            </Text>
            {token?.verified ? <Ionicons color="#3B82F6" name="checkmark-circle" size={14} /> : null}
          </View>
          <View className="flex-row items-center gap-1">
            <Text className="font-mono text-xs text-muted">{short(mint, 4)}</Text>
            <Ionicons color={mutedColor} name="copy-outline" size={11} />
          </View>
        </Pressable>

        <View className="flex-row items-center gap-2">
          {botId ? (
            <ShellUiPress
              accessibilityLabel="Set price alert"
              accessibilityRole="button"
              className="h-11 w-11 items-center justify-center rounded-full"
              onPress={askBotAlert}
              style={glass}
            >
              <Ionicons color={foregroundColor} name="notifications-outline" size={19} />
            </ShellUiPress>
          ) : null}
          <ShellUiPress
            accessibilityLabel="Open on Solscan"
            accessibilityRole="button"
            className="h-11 w-11 items-center justify-center rounded-full"
            onPress={() => void Linking.openURL(`https://solscan.io/token/${mint}`)}
            style={glass}
          >
            <Ionicons color={foregroundColor} name="open-outline" size={18} />
          </ShellUiPress>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: insets.bottom + 158 }}
        scrollEnabled={!page.scrubbing}
        showsVerticalScrollIndicator={false}
      >
        <SwarmUiTokenDetail mint={mint} page={page} width={width} />
      </ScrollView>

      {/* Floating Bottom Position + Buy Dock (matching reference screenshot) */}
      <View
        pointerEvents="box-none"
        style={{
          bottom: Math.max(insets.bottom, 10),
          left: 14,
          position: 'absolute',
          right: 14,
        }}
      >
        <View
          className="gap-3 rounded-[28px] p-3.5"
          style={{
            backgroundColor: isDark ? 'rgba(24, 26, 31, 0.96)' : 'rgba(255, 255, 255, 0.96)',
            borderColor: HAIRLINE,
            borderWidth: 1,
            elevation: 10,
            shadowColor: '#000',
            shadowOffset: { height: 6, width: 0 },
            shadowOpacity: isDark ? 0.45 : 0.12,
            shadowRadius: 16,
          }}
        >
          <View className="flex-row items-center justify-between px-1">
            <View className="flex-row items-center gap-2.5">
              <View className="h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-surface">
                <Text className="text-[10px] font-bold text-muted">{symbol.slice(0, 2).toUpperCase()}</Text>
                {token?.image ? (
                  <Image
                    source={{ uri: token.image }}
                    style={{ borderRadius: 16, height: 32, left: 0, position: 'absolute', top: 0, width: 32 }}
                  />
                ) : null}
              </View>
              <View>
                <Text className="text-sm font-bold text-foreground">{symbol} Position</Text>
                <Text className="text-xs text-muted">
                  {positionAmount > 0 ? `${fmtAmount(positionAmount)} ${symbol}` : 'Balance $0.00'}
                </Text>
              </View>
            </View>
            <View className="flex-row items-center gap-2">
              <Text className="font-mono text-sm font-bold text-foreground">
                {positionUsd > 0 ? fmtUsd(positionUsd) : '$0.00'}
              </Text>
              {positionAmount > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  className="rounded-full bg-surface px-3 py-1"
                  onPress={() => openSwap('sell')}
                >
                  <Text className="text-xs font-semibold text-foreground">Sell</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <ShellUiPress
            accessibilityRole="button"
            className="items-center rounded-full bg-accent py-3.5"
            onPress={() => openSwap('buy')}
          >
            <Text className="text-base font-bold text-accent-foreground">Buy</Text>
          </ShellUiPress>
        </View>
      </View>
    </View>
  )
}
