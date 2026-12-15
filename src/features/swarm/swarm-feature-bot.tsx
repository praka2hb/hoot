import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { type ComponentRef, Fragment, useEffect, useRef, useState } from 'react'
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native'
import Animated, { FadeIn, FadeInDown, FadeOut } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiAura } from '@/features/shell/ui/shell-ui-aura'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { Text, TextInput } from '@/features/shell/ui/text'
import { getTokenCardsForMints } from '@/features/swarm/data-access/coingecko'
import { short } from '@/features/swarm/data-access/format'
import { runBotNow, sendChatMessage, turnOnRoutine } from '@/features/swarm/data-access/swarm-engine'
import {
  $bots,
  $reports,
  $running,
  addMessage,
  API_URL,
  markBotRead,
  sendToRoaster,
} from '@/features/swarm/data-access/swarm-store'
import { parseBotCards, SKILLS, type BotAction, type BotKind } from '@/features/swarm/data-access/swarm-types'
import { useNow } from '@/features/swarm/data-access/use-now'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'
import { SwarmUiMessage } from '@/features/swarm/ui/swarm-ui-report'
import { SwarmUiThinking } from '@/features/swarm/ui/swarm-ui-thinking'
import { onThreadReveal, ThreadBot } from '@/features/swarm/ui/swarm-ui-thread'
import {
  $autoOpenMint,
  $chartScrubbing,
  $openKey,
  type TokenOpenHandler,
  type ViewRef,
} from '@/features/swarm/ui/swarm-ui-token-morph'
import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'

const SOLANA_ADDRESS_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/

const SOLANA_ACTIONS: {
  accent: string
  bg: string
  icon: keyof typeof Ionicons.glyphMap
  label: string
  prompt: string
  sub: string
}[] = [
  {
    accent: '#10B981',
    bg: 'rgba(16, 185, 129, 0.14)',
    icon: 'flame-outline',
    label: 'Trending Solana',
    prompt: 'What Solana tokens are trending right now?',
    sub: 'Live pools & flow',
  },
  {
    accent: '#8B5CF6',
    bg: 'rgba(139, 92, 246, 0.14)',
    icon: 'trophy-outline',
    label: 'Top KOL Positions',
    prompt: 'Show top KOLs and their current open positions',
    sub: 'Leaderboard & PnL',
  },
  {
    accent: '#3B82F6',
    bg: 'rgba(59, 130, 246, 0.14)',
    icon: 'diamond-outline',
    label: 'Smart Money',
    prompt: 'Show smart money market signals right now',
    sub: 'Crowd vs pros',
  },
  {
    accent: '#F59E0B',
    bg: 'rgba(245, 158, 11, 0.14)',
    icon: 'shield-checkmark-outline',
    label: 'Rug Audit',
    prompt: 'Is BONK safe? Run a full security audit',
    sub: 'Score & holders',
  },
  {
    accent: '#10B981',
    bg: 'rgba(16, 185, 129, 0.14)',
    icon: 'analytics-outline',
    label: 'SOL Sentiment',
    prompt: 'How are top traders positioned on SOL and what are the bull and bear theses?',
    sub: 'Long vs short',
  },
  {
    accent: '#3B82F6',
    bg: 'rgba(59, 130, 246, 0.14)',
    icon: 'wallet-outline',
    label: 'My Portfolio',
    prompt: 'Check my wallet holdings and recent activity',
    sub: 'Balances & feed',
  },
]

const WORKING: Record<BotKind, string> = {
  basis: 'Comparing tokenized wrappers',
  custom: 'Scanning Solana pools',
  guardian: 'Pricing live holdings',
  roaster: 'Auditing holders & authorities',
  scout: 'Scanning new pools',
  stalker: 'Tracking wallets & KOLs',
  unassigned: 'Thinking',
}

function thinkingStepsFor(prompt: string, kind: BotKind): string[] {
  const lower = prompt.toLowerCase()
  if (/squad|swarm|team|parallel|consensus/.test(lower)) {
    return [
      'Dispatching specialist bots in parallel',
      'Cross-checking audit & KOL sentiment',
      'Merging live visual widgets',
      'Synthesizing swarm verdict',
    ]
  }
  if (SOLANA_ADDRESS_RE.test(prompt) || /safe|rug|audit|honeypot|holder|roast/.test(lower)) {
    return [
      'Checking mint & freeze authorities',
      'Scanning top holder concentration',
      'Evaluating live pool liquidity',
      'Building security score card',
    ]
  }
  if (/kol|trader|position|sentiment|bull|bear|thesis|theses|smart money|signal|call/.test(lower)) {
    return [
      'Pulling top public trader records',
      'Checking live open positions',
      'Calculating long vs short flow',
      'Assembling KOL cards',
    ]
  }
  if (/swap|buy|sell|quote|dca|limit/.test(lower)) {
    return ['Routing best Jupiter path', 'Checking price impact & depth', 'Preparing swap ticket']
  }
  if (/wallet|portfolio|holding|activity|transaction|stalk/.test(lower)) {
    return ['Reading Solana wallet balances', 'Pricing live token positions', 'Mapping recent activity']
  }
  return [
    'Reading your request',
    ...(kind === 'unassigned' ? [] : [WORKING[kind]]),
    'Fetching live Solana data',
    'Building visual report',
  ]
}

const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function threadTimestamp(at: number, now: number) {
  const date = new Date(at)
  const today = new Date(now)
  const yesterday = new Date(now)
  yesterday.setDate(today.getDate() - 1)
  const day =
    date.toDateString() === today.toDateString()
      ? 'Today'
      : date.toDateString() === yesterday.toDateString()
        ? 'Yesterday'
        : dayFormat.format(date)
  return `${day}, ${clockFormat.format(date)}`
}

export function SwarmFeatureBot({ draft, id }: { draft?: string; id: string }) {
  const router = useRouter()
  const { account } = useHootWallet()
  const { foregroundColor, glass, isDark, mutedColor } = useTheme()
  const insets = useSafeAreaInsets()
  const allBots = useStore($bots)
  const bot = allBots.find((item) => item.id === id)
  const teammateCount = allBots.filter((item) => item.id !== id).length
  const reports = useStore($reports).filter((report) => report.botId === id)
  const isRunning = useStore($running).includes(id)
  const now = useNow(60_000)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const scrollBox = useRef<ViewRef>(null)
  const scrollY = useRef(0)
  // Set while a token card is unfolded, so the thread stops chasing its own bottom edge as the card grows.
  const holdScroll = useRef(false)
  // The frame loop that keeps an unfolding card's top under the header; 0 when idle.
  const aligning = useRef(0)
  const contentH = useRef(0)
  const viewportH = useRef(0)
  const scrubbing = useStore($chartScrubbing)
  const tokenOpen = useStore($openKey) !== null

  useEffect(() => {
    // With every token page folded away, the thread goes back to following its newest message.
    if (tokenOpen) return
    holdScroll.current = false
    cancelAnimationFrame(aligning.current)
    aligning.current = 0
  }, [tokenOpen])

  useEffect(
    () => () => {
      cancelAnimationFrame(aligning.current)
    },
    [],
  )
  const [text, setText] = useState(draft ?? '')
  const [lastPrompt, setLastPrompt] = useState('')
  const [prompts, setPrompts] = useState<boolean>()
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

  // Nothing in the thread navigates away: a token card unfolds into its token page where it sits, and a swap
  // ticket opens inside the card. This eases what just opened into place, frame by frame while it grows: a card's
  // top up under the header ('top'), or a ticket's last row up into sight ('bottom'). Following each frame (not one
  // timed jump) keeps it right when the thread is still too short to scroll that far, or when another card above
  // is folding shut at the same time. Meanwhile the thread stops following its own bottom edge.
  function follow(anchor: ViewRef | null, edge: 'bottom' | 'top') {
    holdScroll.current = true
    cancelAnimationFrame(aligning.current)
    aligning.current = 0
    if (!anchor) return
    const started = Date.now()
    let last = started
    let frames = 0

    const stop = () => {
      aligning.current = 0
      // With no token page open, the thread goes back to following its newest message.
      if (!$openKey.get()) holdScroll.current = false
    }

    const tick = () => {
      const box = scrollBox.current
      const now = Date.now()
      // Counted in frames, not seconds, so a slow phone still gets the whole motion. About three seconds at 60Hz.
      if (!box || ++frames > 180) {
        stop()
        return
      }
      anchor.measureInWindow((_x, top, width, height) => {
        box.measureInWindow((_boxX, boxTop, _boxWidth, boxHeight) => {
          // Folded, dragged or unmounted while this frame was being measured.
          if (!aligning.current) return
          if (!width) {
            stop()
            return
          }
          const room = top - boxTop - 10
          // For a ticket: only as far as its bottom edge is cut off, and never so far that its top leaves the screen.
          const shift = edge === 'top' ? room : Math.max(0, Math.min(top + height - (boxTop + boxHeight) + 14, room))
          const step = Math.abs(shift) < 1 ? shift : shift * (1 - Math.exp(-Math.min(64, now - last) / 80))
          last = now
          const maxY = Math.max(0, contentH.current - viewportH.current)
          const y = Math.min(maxY, Math.max(0, scrollY.current + step))
          if (Math.abs(y - scrollY.current) > 0.5) {
            scrollY.current = y
            scroll.current?.scrollTo({ animated: false, y })
          } else if (now - started > 520 && Math.abs(shift) < 1) {
            // It has finished growing and sits where it belongs.
            stop()
            return
          }
          aligning.current = requestAnimationFrame(tick)
        })
      })
    }
    aligning.current = requestAnimationFrame(tick)
  }

  const openToken: TokenOpenHandler = (_token, anchor) => follow(anchor, 'top')

  useEffect(() => {
    // A swap ticket or alert picker asks for this as it opens. It opens after the card around it, so it has the
    // last word.
    onThreadReveal((view) => follow(view, 'bottom'))
    return () => onThreadReveal(null)
  })

  function goBack() {
    if (router.canGoBack()) router.back()
    else router.replace('/')
  }

  if (!bot) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-6">
        <Text className="text-center text-base text-muted">This bot no longer exists.</Text>
        <ShellUiPress accessibilityRole="button" onPress={goBack} className="p-4">
          <Text className="font-semibold text-foreground">Back to bots</Text>
        </ShellUiPress>
      </View>
    )
  }

  const botId = bot.id
  const botPersona = bot.persona
  const accentColor = bot.avatar.color || '#3B82F6'
  // Stored newest first; a thread reads oldest first.
  const thread = [...reports].reverse()
  const canSend = text.trim().length > 0 && !sending
  const detectedAddress = SOLANA_ADDRESS_RE.exec(text.trim())?.[0] ?? null
  const activeRoutines = (bot.routines ?? []).filter((r) => r.enabled).length
  const skillCount = bot.skills?.length ? bot.skills.length : Object.keys(SKILLS).length

  const showPrompts = prompts ?? !thread.length
  const paused = bot.kind !== 'unassigned' && !bot.enabled
  const showProfile = () => router.push({ params: { id }, pathname: '/profile/[id]' })

  async function send(message: string) {
    const trimmed = message.trim()
    if (!trimmed || sending) {
      return
    }
    haptic()
    // A new message always brings the thread back to its latest line, even with a token page open above.
    holdScroll.current = false
    setAway(false)
    setLastPrompt(trimmed)
    setPrompts(false)
    setText('')
    setSending(true)
    try {
      await sendChatMessage(botId, trimmed, account?.address)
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
        router.push({ params: { amount: String(action.amountSol), botId, to: action.to }, pathname: '/send' })
        break
      case 'order': {
        const { type: _type, ...order } = action
        router.push({ params: { botId, order: JSON.stringify(order) }, pathname: '/order' })
        break
      }
      case 'reply':
        void send(action.text)
        break
      case 'routine':
        turnOnRoutine(botId, action.routine)
        break
    }
  }

  /** "Chart" on a pasted address: drops that token's card into the thread, already unfolded. */
  async function chartAddress(mint: string) {
    haptic()
    setText('')
    setPrompts(false)
    const items = await getTokenCardsForMints(API_URL, [mint]).catch(() => [])
    const cards = parseBotCards(items.length ? [{ items, title: items[0].symbol, type: 'tokens' }] : [])
    if (!cards.length) {
      addMessage(botId, `No token found at ${short(mint, 5)}. If it is a wallet, tap Stalk instead.`, 'bot')
      return
    }
    $autoOpenMint.set(mint)
    addMessage(botId, `${items[0].symbol} chart and audit.`, 'bot', { cards, context: `${items[0].symbol} ${mint}` })
  }

  function openBot(targetId: string) {
    if (targetId !== botId) {
      router.push({ params: { id: targetId }, pathname: '/bot/[id]' })
    }
  }

  const cardBorder = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.07)'
  const navPillBg = isDark ? 'rgba(24, 24, 28, 0.88)' : 'rgba(255, 255, 255, 0.92)'

  const promptList = showPrompts ? (
    <View className="flex-row flex-wrap justify-between gap-2.5 py-2">
      {teammateCount > 0 && !bot.starters?.length ? (
        <ShellUiPress
          accessibilityRole="button"
          className="w-full flex-row items-center gap-3 rounded-[22px] p-3.5"
          onPress={() =>
            void send('Consult my squad in parallel on BONK: rug audit, KOL sentiment, and trade flow verdict')
          }
          style={[
            glass,
            {
              borderColor: 'rgba(139, 92, 246, 0.38)',
              borderWidth: 1,
            },
          ]}
        >
          <View
            style={{
              alignItems: 'center',
              backgroundColor: 'rgba(139, 92, 246, 0.16)',
              borderRadius: 12,
              height: 38,
              justifyContent: 'center',
              width: 38,
            }}
          >
            <Ionicons color="#8B5CF6" name="people-outline" size={19} />
          </View>
          <View className="flex-1">
            <Text className="text-[13px] font-extrabold text-foreground">Ask Full Swarm Verdict</Text>
            <Text className="text-[11px] text-muted">
              Fan out across {teammateCount} specialist {teammateCount === 1 ? 'bot' : 'bots'} in parallel
            </Text>
          </View>
          <Ionicons color="#8B5CF6" name="sparkles" size={16} />
        </ShellUiPress>
      ) : null}
      {bot.starters?.length
        ? bot.starters.map((starter) => (
            <ShellUiPress
              accessibilityRole="button"
              className="w-full flex-row items-center justify-between rounded-[20px] px-4 py-3"
              key={starter}
              onPress={() => void send(starter)}
              style={[glass, { borderColor: cardBorder, borderWidth: 1 }]}
            >
              <Text className="flex-1 text-sm font-medium text-foreground">{starter}</Text>
              <Ionicons color={mutedColor} name="arrow-up-circle-outline" size={18} />
            </ShellUiPress>
          ))
        : SOLANA_ACTIONS.map((item) => (
            <ShellUiPress
              accessibilityRole="button"
              className="w-[48.4%] gap-2 rounded-[20px] p-3.5"
              key={item.label}
              onPress={() => void send(item.prompt)}
              style={[glass, { borderColor: cardBorder, borderWidth: 1 }]}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: item.bg,
                  borderRadius: 11,
                  height: 30,
                  justifyContent: 'center',
                  width: 30,
                }}
              >
                <Ionicons color={item.accent} name={item.icon} size={16} />
              </View>
              <View>
                <Text className="text-[13px] font-bold text-foreground">{item.label}</Text>
                <Text className="text-[11px] text-muted">{item.sub}</Text>
              </View>
            </ShellUiPress>
          ))}
    </View>
  ) : null

  return (
    <ThreadBot.Provider value={botId}>
      <KeyboardAvoidingView behavior="padding" className="flex-1 bg-background">
        {/* Subtle bot-colored atmospheric glow behind the top header & hero */}
        <ShellUiAura colors={[accentColor]} height={250} />

        {/* Compact floating glass header */}
        <View
          className="flex-row items-center justify-between px-4 pb-2.5"
          style={{ paddingTop: insets.top + 8 }}
        >
          <ShellUiPress
            accessibilityLabel="Back"
            accessibilityRole="button"
            onPress={goBack}
            style={{
              alignItems: 'center',
              backgroundColor: navPillBg,
              borderColor: cardBorder,
              borderRadius: 21,
              borderWidth: 1,
              height: 42,
              justifyContent: 'center',
              width: 42,
            }}
          >
            <Ionicons color={foregroundColor} name="chevron-back" size={21} />
          </ShellUiPress>

          <Pressable
            accessibilityLabel={`${bot.name}, open bot profile`}
            accessibilityRole="button"
            onPress={() => {
              haptic()
              showProfile()
            }}
            style={{
              alignItems: 'center',
              backgroundColor: navPillBg,
              borderColor: cardBorder,
              borderRadius: 24,
              borderWidth: 1,
              flexDirection: 'row',
              gap: 9,
              maxWidth: '68%',
              paddingLeft: 6,
              paddingRight: 12,
              paddingVertical: 5,
            }}
          >
            <SwarmUiAvatar avatar={bot.avatar} size={32} still />
            <View className="flex-shrink">
              <Text className="text-[14px] font-bold text-foreground" numberOfLines={1}>
                {bot.name}
              </Text>
              <View className="flex-row items-center gap-1.5">
                <View
                  style={{
                    backgroundColor: paused ? '#F59E0B' : '#10B981',
                    borderRadius: 999,
                    height: 6,
                    width: 6,
                  }}
                />
                <Text className="text-[10px] font-semibold text-muted" numberOfLines={1}>
                  {paused
                    ? 'Paused'
                    : activeRoutines > 0
                      ? `${activeRoutines} live ${activeRoutines === 1 ? 'watch' : 'watches'}`
                      : `${skillCount} Solana skills`}
                </Text>
              </View>
            </View>
            <Ionicons color={mutedColor} name="chevron-forward" size={13} />
          </Pressable>

          <ShellUiPress
            accessibilityLabel="Bot settings and skills"
            accessibilityRole="button"
            onPress={() => {
              haptic()
              showProfile()
            }}
            style={{
              alignItems: 'center',
              backgroundColor: navPillBg,
              borderColor: cardBorder,
              borderRadius: 21,
              borderWidth: 1,
              height: 42,
              justifyContent: 'center',
              width: 42,
            }}
          >
            <Ionicons color={foregroundColor} name="options-outline" size={19} />
          </ShellUiPress>
        </View>

        <View className="flex-1" ref={scrollBox}>
          <ScrollView
            className="flex-1"
            contentContainerStyle={{
              flexGrow: 1,
              gap: 14,
              paddingBottom: 20,
              paddingHorizontal: 18,
              paddingTop: 6,
            }}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={(_width, height) => {
              contentH.current = height
              if (!away && !holdScroll.current) {
                scroll.current?.scrollToEnd({ animated: false })
                return
              }
              // A card folding back shortens the thread without a scroll event, so work out again how far the
              // bottom is, or the "jump to latest" button lingers.
              if (!viewportH.current) return
              scrollY.current = Math.min(scrollY.current, Math.max(0, height - viewportH.current))
              setAway(height - scrollY.current - viewportH.current > 260)
            }}
            onLayout={(event) => {
              viewportH.current = event.nativeEvent.layout.height
            }}
            onScroll={({ nativeEvent: e }) => {
              // While a card is being eased into place the loop above tracks the offset itself; these events lag it.
              if (!aligning.current) scrollY.current = e.contentOffset.y
              setAway(e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height > 260)
            }}
            onScrollBeginDrag={() => {
              // A finger on the thread means the reader is steering now.
              cancelAnimationFrame(aligning.current)
              aligning.current = 0
            }}
            ref={scroll}
            scrollEnabled={!scrubbing}
            scrollEventThrottle={64}
          >
            {/* Hero welcome stage when the conversation is fresh */}
            {!thread.length ? (
              <View className="items-center gap-2.5 pb-1 pt-4">
                <SwarmUiAvatar avatar={bot.avatar} float size={76} />
                <Text className="text-center text-2xl font-extrabold tracking-tight text-foreground">{bot.name}</Text>
                <Text className="max-w-[88%] text-center text-[13px] leading-[19px] text-muted">
                  {bot.role || bot.label || 'Live Solana research, security audits, KOL positioning & self-custodial swaps.'}
                </Text>
              </View>
            ) : null}

            {!thread.length ? promptList : null}

            {thread.map((report, index) => {
              const previous = thread[index - 1]
              const showTime =
                !previous ||
                report.at - previous.at >= 30 * 60_000 ||
                new Date(previous.at).toDateString() !== new Date(report.at).toDateString()
              return (
                <Fragment key={report.id}>
                  {showTime ? (
                    <Text className="py-1.5 text-center text-[11px] font-semibold text-muted/80">
                      {threadTimestamp(report.at, now)}
                    </Text>
                  ) : null}
                  <SwarmUiMessage
                    botAvatar={bot.avatar}
                    botName={bot.name}
                    fresh={report.at > openedAt}
                    isDark={isDark}
                    onAction={handleAction}
                    onOpenBot={openBot}
                    onOpenToken={openToken}
                    report={report}
                  />
                </Fragment>
              )
            })}

            {isRunning || sending ? (
              <SwarmUiThinking
                avatar={bot.avatar}
                key={sending ? `chat-${lastPrompt}` : 'run'}
                steps={sending ? thinkingStepsFor(lastPrompt, bot.kind) : [WORKING[bot.kind]]}
              />
            ) : null}

            {bot.lastError && !isRunning ? (
              <View
                className="gap-3 self-start rounded-[22px] p-4"
                style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', borderColor: 'rgba(239, 68, 68, 0.25)', borderWidth: 1 }}
              >
                <Text className="text-sm leading-5 text-red-500">{bot.lastError}</Text>
                <ShellUiPress
                  accessibilityRole="button"
                  className="flex-row items-center gap-1.5 self-start rounded-full bg-surface px-3.5 py-2"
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
          </ScrollView>

          {/* Floating scroll-to-latest pill (never shifts layout) */}
          {away ? (
            <Animated.View
              entering={FadeIn.duration(160)}
              exiting={FadeOut.duration(160)}
              style={{ alignSelf: 'center', bottom: 10, position: 'absolute' }}
            >
              <ShellUiPress
                accessibilityLabel="Jump to latest"
                accessibilityRole="button"
                onPress={() => {
                  haptic()
                  scroll.current?.scrollToEnd({ animated: true })
                }}
                style={{
                  alignItems: 'center',
                  backgroundColor: navPillBg,
                  borderColor: cardBorder,
                  borderRadius: 20,
                  borderWidth: 1,
                  height: 38,
                  justifyContent: 'center',
                  width: 38,
                }}
              >
                <Ionicons color={foregroundColor} name="arrow-down" size={17} />
              </ShellUiPress>
            </Animated.View>
          ) : null}
        </View>

        {/* Expandable command drawer when thread already has messages */}
        {thread.length > 0 && showPrompts ? (
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: 18 }}
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, maxHeight: '34%' }}
          >
            {promptList}
          </ScrollView>
        ) : null}

        {/* Instant Solana Address Detector Banner: zero-typing Audit / Stalk / Chart */}
        {detectedAddress && !sending ? (
          <Animated.View
            className="mx-4 mb-1.5 flex-row items-center gap-2 rounded-[20px] px-3 py-2"
            entering={FadeInDown.duration(180)}
            exiting={FadeOut.duration(140)}
            style={[
              glass,
              {
                borderColor: 'rgba(16, 185, 129, 0.35)',
                borderWidth: 1,
              },
            ]}
          >
            <View className="flex-1">
              <Text className="text-[10px] font-bold uppercase tracking-wider text-muted">Solana Address</Text>
              <Text className="font-mono text-xs font-bold text-foreground">{short(detectedAddress, 5)}</Text>
            </View>
            <Pressable
              className="rounded-full px-3 py-1.5"
              onPress={() => void send(`Run a full security audit on ${detectedAddress}`)}
              style={{ backgroundColor: 'rgba(245, 158, 11, 0.16)' }}
            >
              <Text style={{ color: '#D97706', fontSize: 11, fontWeight: '800' }}>Audit</Text>
            </Pressable>
            <Pressable
              className="rounded-full px-3 py-1.5"
              onPress={() => void send(`Inspect wallet ${detectedAddress} holdings and recent activity`)}
              style={{ backgroundColor: 'rgba(59, 130, 246, 0.16)' }}
            >
              <Text style={{ color: '#3B82F6', fontSize: 11, fontWeight: '800' }}>Stalk</Text>
            </Pressable>
            <Pressable
              className="rounded-full px-3 py-1.5"
              onPress={() => void chartAddress(detectedAddress)}
              style={{ backgroundColor: 'rgba(16, 185, 129, 0.16)' }}
            >
              <Text style={{ color: '#059669', fontSize: 11, fontWeight: '800' }}>Chart</Text>
            </Pressable>
          </Animated.View>
        ) : null}

        {/* One-thumb Quick Action Rail when mid-conversation & idle */}
        {thread.length > 0 && !text && !showPrompts && !sending ? (
          <ScrollView
            contentContainerStyle={{ gap: 7, paddingHorizontal: 18, paddingVertical: 5 }}
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
          >
            {teammateCount > 0 ? (
              <Pressable
                className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5"
                onPress={() =>
                  void send('Consult my squad in parallel on BONK: rug audit, KOL sentiment, and trade flow verdict')
                }
                style={[glass, { borderColor: 'rgba(139, 92, 246, 0.35)', borderWidth: 1 }]}
              >
                <Ionicons color="#8B5CF6" name="people-outline" size={13} />
                <Text className="text-xs font-bold text-foreground">Ask Squad</Text>
              </Pressable>
            ) : null}
            {SOLANA_ACTIONS.map((item) => (
              <Pressable
                className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5"
                key={`rail-${item.label}`}
                onPress={() => void send(item.prompt)}
                style={[glass, { borderColor: cardBorder, borderWidth: 1 }]}
              >
                <Ionicons color={item.accent} name={item.icon} size={13} />
                <Text className="text-xs font-semibold text-foreground">{item.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {/* Sleek floating composer bar */}
        <View className="px-4 pb-2 pt-1">
          <View
            className="flex-row items-end gap-1.5 px-1.5 py-1.5"
            style={[
              glass,
              {
                backgroundColor: navPillBg,
                borderColor: canSend ? accentColor : cardBorder,
                borderRadius: 28,
                borderWidth: 1,
                minHeight: 52,
              },
            ]}
          >
            <Pressable
              accessibilityLabel={showPrompts ? 'Hide commands' : 'Show commands'}
              accessibilityRole="button"
              accessibilityState={{ expanded: showPrompts }}
              onPress={() => {
                haptic()
                Keyboard.dismiss()
                setPrompts(!showPrompts)
              }}
              style={{
                alignItems: 'center',
                backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.05)',
                borderRadius: 19,
                height: 38,
                justifyContent: 'center',
                width: 38,
              }}
            >
              <Ionicons color={foregroundColor} name={showPrompts ? 'close' : 'apps-outline'} size={19} />
            </Pressable>

            <TextInput
              accessibilityLabel={`Ask ${bot.name}`}
              autoCapitalize="sentences"
              className="max-h-32 min-h-9 flex-1 px-1.5 py-2 text-[15px] text-foreground"
              multiline
              onChangeText={setText}
              onFocus={() => setPrompts(false)}
              placeholder={`Ask ${bot.name} or paste a CA…`}
              placeholderTextColor={mutedColor}
              value={text}
            />

            <Pressable
              accessibilityLabel="Send"
              accessibilityRole="button"
              disabled={!canSend}
              onPress={() => void send(text)}
              style={{
                alignItems: 'center',
                backgroundColor: canSend ? accentColor : isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)',
                borderRadius: 19,
                height: 38,
                justifyContent: 'center',
                width: 38,
              }}
            >
              <Ionicons color={canSend ? '#FFFFFF' : mutedColor} name="arrow-up" size={19} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </ThreadBot.Provider>
  )
}
