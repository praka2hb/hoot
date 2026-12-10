import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'
import { Text, TextInput } from '@/features/shell/ui/text'
import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiAura } from '@/features/shell/ui/shell-ui-aura'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { runBotNow, sendChatMessage, turnOnRoutine } from '@/features/swarm/data-access/swarm-engine'
import { $bots, $reports, $running, markBotRead, sendToRoaster } from '@/features/swarm/data-access/swarm-store'
import { BOT_KINDS, type BotAction, type BotKind } from '@/features/swarm/data-access/swarm-types'
import { useNow } from '@/features/swarm/data-access/use-now'
import { STARTERS } from '@/features/swarm/swarm-feature-new'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'
import { SwarmUiAttribution } from '@/features/swarm/ui/swarm-ui-attribution'
import { SwarmUiThinking } from '@/features/swarm/ui/swarm-ui-thinking'
import { SwarmUiMessage } from '@/features/swarm/ui/swarm-ui-report'

const WORKING: Record<BotKind, string> = {
  basis: 'Comparing wrappers',
  custom: 'Scanning pools',
  guardian: 'Pricing holdings',
  roaster: 'Digging through holders',
  scout: 'Scanning new pools',
  stalker: 'Reading wallets',
  unassigned: 'Thinking',
}

export function SwarmFeatureBot({ draft, id }: { draft?: string; id: string }) {
  const router = useRouter()
  const { account } = useHootWallet()
  const { backgroundColor, foregroundColor, glass, mutedColor } = useTheme()
  const insets = useSafeAreaInsets()
  const bot = useStore($bots).find((item) => item.id === id)
  const reports = useStore($reports).filter((report) => report.botId === id)
  const isRunning = useStore($running).includes(id)
  const now = useNow()
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const [text, setText] = useState(draft ?? '')
  const [sending, setSending] = useState(false)
  // Anything newer than this arrived while the thread was open, so it animates in.
  const [openedAt] = useState(() => Date.now())
  const [away, setAway] = useState(false)
  const unread = reports.some((report) => !report.read)

  useEffect(() => {
    if (unread) {
      markBotRead(id)
    }
  }, [id, unread])

  if (!bot) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-6">
        <Text className="text-center text-base text-muted">This bot no longer exists.</Text>
      </View>
    )
  }

  const botId = bot.id
  const botPersona = bot.persona
  // Stored newest first; a thread reads oldest first.
  const thread = [...reports].reverse()
  const canSend = text.trim().length > 0 && !sending

  async function send(message: string) {
    if (!message.trim() || sending) {
      return
    }
    haptic()
    setText('')
    setSending(true)
    try {
      await sendChatMessage(botId, message, account?.address)
    } finally {
      setSending(false)
    }
  }

  function handleAction(action: BotAction) {
    switch (action.type) {
      case 'open':
        void Linking.openURL(action.url)
        break
      case 'roast': {
        const roaster = sendToRoaster(action.mint, botPersona)
        void runBotNow(roaster.id)
        if (roaster.id !== botId) {
          router.push({ params: { id: roaster.id }, pathname: '/bot/[id]' })
        }
        break
      }
      case 'swap':
        // Opens the in-app swap sheet. The quote comes from Jupiter; the transaction is only ever
        // signed and sent by the user's own wallet through Mobile Wallet Adapter.
        router.push({
          params: {
            botId,
            mint: action.mint,
            side: action.side ?? 'buy',
            symbol: action.symbol,
            ...(action.amountSol ? { amount: String(action.amountSol) } : {}),
            ...(action.sellPct ? { pct: String(action.sellPct) } : {}),
          },
          pathname: '/swap',
        })
        break
      case 'send':
        // Opens the send review screen. The wallet shows the transfer again before anything is signed.
        router.push({ params: { amount: String(action.amountSol), botId, to: action.to }, pathname: '/send' })
        break
      case 'order': {
        // Opens the order review. The deposit is signed by the user's wallet; Jupiter fills the order later.
        const { type: _type, ...order } = action
        router.push({ params: { botId, order: JSON.stringify(order) }, pathname: '/order' })
        break
      }
      case 'reply':
        // An answer to the bot's question goes back as the user's next message.
        void send(action.text)
        break
      case 'routine':
        turnOnRoutine(botId, action.routine)
        break
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-background" keyboardVerticalOffset={insets.top + 56}>
      <ShellUiAura colors={[bot.avatar.color]} height={380} />
      <ScrollView
        contentContainerClassName="flex-grow justify-end gap-4 px-4 py-4"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        onScroll={({ nativeEvent: e }) =>
          setAway(e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height > 280)
        }
        ref={scroll}
        scrollEventThrottle={64}
      >
        {thread.length === 0 ? (
          <View className="flex-1 items-center justify-center gap-5 pb-4">
            <SwarmUiAvatar avatar={bot.avatar} float size={120} />
            <Text className="text-2xl font-semibold text-foreground">{bot.name}</Text>
            {bot.label ? <Text className="-mt-3 text-center text-base text-muted">{bot.label}</Text> : null}
            {bot.starters?.length ? (
              <View className="w-full gap-2">
                {bot.starters.map((starter) => (
                  <ShellUiPress
                    accessibilityRole="button"
                    className="rounded-[18px] px-4 py-3"
                    key={starter}
                    onPress={() => void send(starter)}
                    style={glass}
                  >
                    <Text className="text-sm leading-5 text-foreground">{starter}</Text>
                  </ShellUiPress>
                ))}
              </View>
            ) : (
              <View className="flex-row flex-wrap justify-center gap-2">
                {BOT_KINDS.map((meta) => (
                  <ShellUiPress
                    accessibilityRole="button"
                    className="rounded-full px-4 py-2.5"
                    key={meta.kind}
                    onPress={() => setText(STARTERS[meta.kind as keyof typeof STARTERS])}
                    style={glass}
                  >
                    <Text className="text-sm font-medium text-foreground">{meta.label}</Text>
                  </ShellUiPress>
                ))}
              </View>
            )}
          </View>
        ) : null}

        {thread.map((report) => (
          <SwarmUiMessage
            fresh={report.at > openedAt}
            key={report.id}
            now={now}
            onAction={handleAction}
            report={report}
          />
        ))}

        {isRunning || sending ? (
          <SwarmUiThinking
            avatar={bot.avatar}
            key={sending ? 'chat' : 'run'}
            steps={
              sending
                ? [
                    'Reading your message',
                    ...(bot.kind === 'unassigned' ? [] : [WORKING[bot.kind]]),
                    'Checking live data',
                    'Putting it together',
                  ]
                : [WORKING[bot.kind]]
            }
          />
        ) : null}
        {bot.lastError && !isRunning ? (
          <View className="gap-3 self-start rounded-[22px] bg-red-500/10 p-4">
            <Text className="text-sm leading-5 text-red-600 dark:text-red-400">{bot.lastError}</Text>
            <ShellUiPress
              accessibilityRole="button"
              className="flex-row items-center gap-1.5 self-start rounded-full bg-default px-3.5 py-2"
              onPress={() => {
                haptic()
                void runBotNow(botId, true)
              }}
            >
              <Ionicons color={foregroundColor} name="refresh" size={14} />
              <Text className="text-sm font-medium text-foreground">Try again</Text>
            </ShellUiPress>
          </View>
        ) : null}
        {thread.length ? <SwarmUiAttribution className="pt-1 text-center" /> : null}
      </ScrollView>

      {away ? (
        <Animated.View
          className="absolute self-center"
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(160)}
          style={{ bottom: Math.max(insets.bottom, 10) + 76 }}
        >
          <ShellUiPress
            accessibilityLabel="Jump to latest"
            accessibilityRole="button"
            className="h-10 w-10 items-center justify-center rounded-full bg-surface"
            onPress={() => scroll.current?.scrollToEnd({ animated: true })}
            style={glass}
          >
            <Ionicons color={foregroundColor} name="arrow-down" size={18} />
          </ShellUiPress>
        </Animated.View>
      ) : null}

      <View className="gap-2 px-3 pt-1" style={{ paddingBottom: Math.max(insets.bottom, 10) }}>
        {bot.kind !== 'unassigned' && !text && !sending ? (
          <View className="flex-row gap-2 px-1">
            {['Run now', 'Status', bot.enabled ? 'Pause' : 'Resume'].map((command) => (
              <ShellUiPress
                accessibilityRole="button"
                className="rounded-full px-3.5 py-2"
                key={command}
                onPress={() => void send(command)}
                style={glass}
              >
                <Text className="text-[13px] font-medium text-foreground">{command}</Text>
              </ShellUiPress>
            ))}
          </View>
        ) : null}
        <View className="flex-row items-end gap-2 rounded-[30px] py-2 pl-5 pr-2" style={glass}>
          <TextInput
            accessibilityLabel={`Message ${bot.name}`}
            autoCapitalize="sentences"
            className="max-h-32 flex-1 py-2 text-base text-foreground"
            multiline
            onChangeText={setText}
            placeholder={bot.kind === 'unassigned' && !bot.role ? 'Give it a job' : 'Message'}
            placeholderTextColor={mutedColor}
            value={text}
          />
          <Pressable
            accessibilityLabel="Send"
            accessibilityRole="button"
            className={
              canSend
                ? 'h-10 w-10 items-center justify-center rounded-full bg-accent'
                : 'h-10 w-10 items-center justify-center rounded-full bg-default'
            }
            disabled={!canSend}
            onPress={() => void send(text)}
          >
            <Ionicons color={canSend ? backgroundColor : mutedColor} name="arrow-up" size={20} />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}
