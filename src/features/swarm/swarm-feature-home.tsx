import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useRouter } from 'expo-router'
import { Alert, Image, ScrollView, Share, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'
import { Text } from '@/features/shell/ui/text'
import { ShellUiBlurScreen } from '@/features/shell/ui/shell-ui-blur-screen'
import { ShellUiHeading } from '@/features/shell/ui/shell-ui-heading'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { timeAgo } from '@/features/swarm/data-access/format'
import {
  $bots,
  $firstAgentSeen,
  $reports,
  $running,
  $unreadByBot,
  $unreadTotal,
  removeBot,
  updateBot,
} from '@/features/swarm/data-access/swarm-store'
import type { Bot } from '@/features/swarm/data-access/swarm-types'
import { useNow } from '@/features/swarm/data-access/use-now'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'
import { SwarmUiJobs } from '@/features/swarm/ui/swarm-ui-jobs'
import { SwarmUiPulse } from '@/features/swarm/ui/swarm-ui-pulse'
import { useWalletWorth } from '@/features/wallet/data-access/use-wallet-worth'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'

function openMenu(bot: Bot) {
  Alert.alert(bot.name, undefined, [
    { onPress: () => updateBot(bot.id, { pinned: !bot.pinned }), text: bot.pinned ? 'Unpin' : 'Pin' },
    ...(bot.kind === 'unassigned'
      ? []
      : [{ onPress: () => updateBot(bot.id, { enabled: !bot.enabled }), text: bot.enabled ? 'Pause' : 'Resume' }]),
    {
      onPress: () =>
        Alert.alert(`Delete ${bot.name}?`, 'The bot and its whole conversation are removed from this phone.', [
          { style: 'cancel', text: 'Cancel' },
          { onPress: () => removeBot(bot.id), style: 'destructive', text: 'Delete' },
        ]),
      style: 'destructive',
      text: 'Delete',
    },
    { style: 'cancel', text: 'Cancel' },
  ])
}

export function SwarmFeatureHome() {
  const bots = useStore($bots)
  const reports = useStore($reports)
  const running = useStore($running)
  const unread = useStore($unreadByBot)
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { glass, mutedColor } = useTheme()
  const unreadTotal = useStore($unreadTotal)
  const now = useNow()

  const { account, connect } = useHootWallet()
  const worth = useWalletWorth(account?.address)
  // Split so the cents can be shown quieter than the dollars.
  const [whole, fraction] = (worth.data ?? 0)
    .toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })
    .split('.')
  const known = worth.data !== undefined
  const dollars = known ? `$${whole}` : '$\u2013'
  const cents = known ? `.${fraction}` : ''
  const balanceNote = known
    ? worth.isError
      ? 'Last known wallet balance'
      : 'Wallet balance'
    : worth.isError
      ? 'Balance unavailable'
      : 'Loading balance\u2026'

  /** Funds come in by sending them to the connected wallet, so receiving means showing its address. */
  function receive(address: string) {
    Alert.alert('Deposit', `Send SOL or any Solana token to your wallet address:\n\n${address}`, [
      { style: 'cancel', text: 'Close' },
      { onPress: () => void Share.share({ message: address }), text: 'Share address' },
    ])
  }

  const balanceRow = { gap: 16, marginHorizontal: 20 }
  // A filled, rounded-rectangle call to action, like a bank app's primary button.
  const depositButton = { borderRadius: 16, height: 46, minWidth: 120, paddingHorizontal: 22 }

  const header = (
    <View className="flex-row items-center justify-between px-5 pb-2" style={{ paddingTop: insets.top + 10 }}>
      <Image
        accessible={false}
        source={require('../../../assets/images/hoot/splash.png')}
        style={{ height: 42, width: 42 }}
      />
      <View className="flex-row items-center">
        <ShellUiPress
          accessibilityLabel="Your orders"
          accessibilityRole="button"
          className="items-center justify-center"
          hitSlop={8}
          onPress={() => router.push('/orders')}
          style={{ height: 44, width: 44 }}
        >
          <Ionicons color={mutedColor} name="repeat" size={22} />
        </ShellUiPress>
        <ShellUiPress
          accessibilityLabel={unreadTotal ? `Activity, ${unreadTotal} unread` : 'Activity'}
          accessibilityRole="button"
          className="items-center justify-center"
          hitSlop={8}
          onPress={() => router.push('/activity')}
          style={{ height: 44, width: 44 }}
        >
          <Ionicons color={mutedColor} name="notifications" size={22} />
          {unreadTotal ? (
            <View
              style={{ position: 'absolute', right: 2, top: 2 }}
              className="h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1"
            >
              <Text className="text-[11px] font-bold text-white">{unreadTotal > 99 ? '99+' : unreadTotal}</Text>
            </View>
          ) : null}
        </ShellUiPress>
      </View>
    </View>
  )

  const latestAt = (bot: Bot) => reports.find((report) => report.botId === bot.id)?.at ?? bot.createdAt
  // Pinned bots stay on top; within each group the most recently active comes first.
  const sorted = [...bots].sort((a, b) => Number(b.pinned) - Number(a.pinned) || latestAt(b) - latestAt(a))

  return (
    <ShellUiBlurScreen>
      {header}
      <ScrollView
        contentContainerClassName="gap-6 pt-3"
        contentContainerStyle={{ paddingBottom: insets.bottom + 64 }}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View className="gap-6" entering={FadeInDown.duration(320)}>
          {account ? (
            <View className="flex-row items-center justify-between" style={balanceRow}>
              <View accessibilityLabel={`Balance ${dollars}${cents}`} accessible style={{ flexShrink: 1, gap: 2 }}>
                <Text
                  className="text-foreground"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{ fontSize: 34, fontWeight: '700', letterSpacing: -0.8 }}
                >
                  {dollars}
                  <Text className="text-muted">{cents}</Text>
                </Text>
                <Text className="text-muted" style={{ fontSize: 14 }}>
                  {balanceNote}
                </Text>
              </View>
              <ShellUiPress
                accessibilityRole="button"
                className="items-center justify-center bg-accent"
                onPress={() => receive(account.address)}
                style={depositButton}
              >
                <Text className="text-base font-semibold text-accent-foreground">Deposit</Text>
              </ShellUiPress>
            </View>
          ) : (
            <View className="flex-row items-center justify-between" style={balanceRow}>
              <View style={{ flexShrink: 1, gap: 2 }}>
                <Text className="text-muted" style={{ fontSize: 34, fontWeight: '700', letterSpacing: -0.8 }}>
                  $0<Text className="text-muted">.00</Text>
                </Text>
                <Text className="text-muted" style={{ fontSize: 14 }}>
                  Connect to see your balance
                </Text>
              </View>
              <WalletUiConnectButton connect={connect} size="sm">
                Connect wallet
              </WalletUiConnectButton>
            </View>
          )}

          <SwarmUiJobs
            onNew={() => router.push('/new')}
            onPick={(kind) => router.push({ params: { kind }, pathname: '/new' })}
            taken={bots.map((bot) => bot.kind)}
          />
        </Animated.View>

        {bots.length ? (
          <View className="gap-2.5 px-4">
            <ShellUiHeading>Your bots</ShellUiHeading>
            {sorted.map((bot, index) => {
              const latest = reports.find((report) => report.botId === bot.id)
              const count = unread[bot.id] ?? 0
              const isRunning = running.includes(bot.id)
              const paused = !bot.enabled && bot.kind !== 'unassigned'
              const preview = bot.lastError
                ? bot.lastError
                : latest
                  ? `${latest.from === 'user' ? 'You: ' : ''}${latest.title || latest.body}`
                  : bot.kind === 'unassigned'
                    ? bot.label || 'Give it a job'
                    : (bot.lastNote ?? bot.label)

              return (
                <Animated.View entering={FadeInDown.delay(60 + index * 45).duration(320)} key={bot.id}>
                  <ShellUiPress
                    accessibilityRole="button"
                    className="flex-row items-center gap-3 rounded-[30px] py-3 pl-2.5 pr-4"
                    style={glass}
                    onLongPress={() => openMenu(bot)}
                    onPress={() => router.push({ params: { id: bot.id }, pathname: '/bot/[id]' })}
                  >
                    <SwarmUiAvatar avatar={bot.avatar} dimmed={paused} size={56} />
                    <View className="flex-1 gap-1">
                      <View className="flex-row items-center gap-2">
                        <Text className="flex-shrink text-[17px] font-semibold text-foreground" numberOfLines={1}>
                          {bot.name}
                        </Text>
                        {bot.pinned ? <Ionicons color={mutedColor} name="pin" size={12} /> : null}
                        {isRunning ? <SwarmUiPulse size={8} /> : null}
                        <View className="flex-1" />
                        <Text className="text-xs text-muted">{timeAgo(latestAt(bot), now).replace(' ago', '')}</Text>
                      </View>
                      <View className="flex-row items-center gap-2">
                        <Text
                          className={
                            bot.lastError
                              ? 'flex-1 text-sm text-red-600 dark:text-red-400'
                              : count
                                ? 'flex-1 text-sm font-medium text-foreground'
                                : 'flex-1 text-sm text-muted'
                          }
                          numberOfLines={1}
                        >
                          {preview}
                        </Text>
                        {count ? (
                          <View className="h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5">
                            <Text className="text-xs font-bold text-accent-foreground">{count}</Text>
                          </View>
                        ) : paused ? (
                          <Ionicons color={mutedColor} name="pause" size={13} />
                        ) : null}
                      </View>
                    </View>
                  </ShellUiPress>
                </Animated.View>
              )
            })}
          </View>
        ) : (
          <View className="mx-4 items-center gap-4 px-6 py-6">
            <Image
              accessible={false}
              source={require('../../../assets/images/hoot/splash.png')}
              style={{ width: 60, height: 60 }}
            />
            <Text className="text-center text-2xl font-bold text-foreground">Create your first bot</Text>
            <ShellUiPress
              accessibilityRole="button"
              className="rounded-full bg-accent px-8 py-4"
              onPress={() => router.push('/new')}
            >
              <Text className="text-base font-semibold text-accent-foreground">Create a bot</Text>
            </ShellUiPress>
            <ShellUiPress accessibilityRole="button" onPress={() => $firstAgentSeen.set(false)} hitSlop={10}>
              <Text className="text-base font-semibold text-muted">Browse agents</Text>
            </ShellUiPress>
          </View>
        )}

      </ScrollView>
    </ShellUiBlurScreen>
  )
}
