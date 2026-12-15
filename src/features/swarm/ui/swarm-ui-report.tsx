import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'
import { Pressable, Share, View } from 'react-native'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { fmtAmount } from '@/features/swarm/data-access/format'
import { $bots } from '@/features/swarm/data-access/swarm-store'
import type { BotAction, BotAvatar, BotHandoff, Report, Severity } from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'
import { SwarmUiCards } from '@/features/swarm/ui/swarm-ui-cards'
import { WIDGET_COLORS, WidgetHeader } from '@/features/swarm/ui/swarm-ui-widgets'

const SEVERITY: Record<Severity, { dot: string }> = {
  alert: { dot: 'bg-amber-500' },
  critical: { dot: 'bg-red-500' },
  info: { dot: 'bg-neutral-400' },
}

function actionLabel(action: BotAction) {
  switch (action.type) {
    case 'open':
      return action.label
    case 'roast':
      return 'Roast it'
    case 'swap':
      return action.side === 'sell'
        ? `Sell ${action.sellPct ? `${action.sellPct}% of ` : ''}${action.symbol}`
        : `Buy ${action.amountSol ? `${action.amountSol} SOL of ` : ''}${action.symbol}`
    case 'send':
      return `Send ${action.amountSol} SOL`
    case 'reply':
      return action.text
    case 'order':
      return action.kind === 'dca' ? `Review DCA into ${action.outputSymbol}` : `Review ${action.outputSymbol} order`
    case 'routine':
      return `Turn on: ${action.routine.title.length > 34 ? `${action.routine.title.slice(0, 33)}…` : action.routine.title}`
  }
}

/** "6s", or "1m 12s" for a long one. */
function thoughtLabel(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

const isPrimary = (action: BotAction) => action.type === 'swap' || action.type === 'send' || action.type === 'order'

/** Renders bot prose cleanly like modern AI apps: crisp paragraphs, bullet items, and subtle risk callouts. */
function RichBotText({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  return (
    <View className="gap-2">
      {lines.map((line, index) => {
        const isBullet = /^[-•*]\s+/.test(line)
        const clean = isBullet ? line.replace(/^[-•*]\s+/, '') : line
        const isCaveat = !isBullet && index > 0 && /^(caveat|main caveat|risk|warning|note)\b/i.test(clean)
        if (isCaveat) {
          return (
            <View
              className="flex-row items-start gap-2 rounded-2xl px-3 py-2.5"
              key={index}
              style={{ backgroundColor: 'rgba(245, 158, 11, 0.12)' }}
            >
              <Ionicons color="#D97706" name="alert-circle-outline" size={16} style={{ marginTop: 2 }} />
              <Text className="flex-1 text-[14px] leading-[20px] text-foreground">{clean}</Text>
            </View>
          )
        }
        if (isBullet) {
          return (
            <View className="flex-row items-start gap-2 pl-0.5" key={index}>
              <View
                style={{
                  backgroundColor: '#3B82F6',
                  borderRadius: 999,
                  height: 6,
                  marginTop: 8,
                  width: 6,
                }}
              />
              <Text className="flex-1 text-[15px] leading-[21px] text-foreground">{clean}</Text>
            </View>
          )
        }
        return (
          <Text
            className={
              index === 0
                ? 'text-[16px] font-medium leading-[23px] text-foreground'
                : 'text-[15px] leading-[21px] text-foreground/90'
            }
            key={index}
          >
            {clean}
          </Text>
        )
      })}
    </View>
  )
}

/** Rich ticket cards for proposed server routines and Jupiter orders, plus compact pills for swaps/replies. */
function Actions({
  actions,
  animate,
  onAction,
}: {
  actions: BotAction[]
  animate: boolean
  onAction(action: BotAction): void
}) {
  const { foregroundColor, glass } = useTheme()
  const tickets = actions.filter((action) => action.type === 'routine' || action.type === 'order')
  const pills = actions.filter((action) => action.type !== 'routine' && action.type !== 'order')

  return (
    <Animated.View className="w-full gap-2" entering={animate ? FadeInDown.duration(260) : undefined}>
      {tickets.map((action, index) => {
        if (action.type === 'routine') {
          return (
            <View
              className="flex-row items-center gap-3 rounded-[22px] px-4 py-3"
              key={`routine-${action.routine.id}-${index}`}
              style={glass}
            >
              <View
                className="h-9 w-9 items-center justify-center rounded-full"
                style={{ backgroundColor: 'rgba(59, 130, 246, 0.14)' }}
              >
                <Ionicons color="#3B82F6" name="notifications-outline" size={18} />
              </View>
              <View className="flex-1">
                <Text className="text-[11px] font-semibold uppercase tracking-wider text-muted">Background Watch</Text>
                <Text className="text-sm font-semibold text-foreground" numberOfLines={2}>
                  {action.routine.title}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                className="rounded-full bg-accent px-4 py-2"
                onPress={() => {
                  haptic()
                  onAction(action)
                }}
              >
                <Text className="text-xs font-bold text-accent-foreground">Turn on</Text>
              </Pressable>
            </View>
          )
        }
        if (action.type === 'order') {
          return (
            <View className="gap-2.5 rounded-[22px] p-4" key={`order-${index}`} style={glass}>
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <Ionicons color={foregroundColor} name="repeat" size={16} />
                  <Text className="text-xs font-semibold uppercase tracking-wider text-muted">
                    {action.kind === 'dca' ? 'Jupiter DCA Order' : 'Jupiter Limit Order'}
                  </Text>
                </View>
                <Text className="font-mono text-xs font-semibold text-muted">~${action.usdValue}</Text>
              </View>
              <Text className="text-[15px] font-bold text-foreground">
                {fmtAmount(action.inputAmount)} {action.inputSymbol} → {action.outputSymbol}
              </Text>
              <Pressable
                accessibilityRole="button"
                className="items-center rounded-full bg-accent py-2.5"
                onPress={() => {
                  haptic()
                  onAction(action)
                }}
              >
                <Text className="text-sm font-bold text-accent-foreground">Review & Sign</Text>
              </Pressable>
            </View>
          )
        }
        return null
      })}

      {pills.length ? (
        <View className="flex-row flex-wrap gap-2">
          {pills.map((action, index) => (
            <Pressable
              accessibilityRole="button"
              className={
                isPrimary(action)
                  ? 'rounded-full bg-accent px-4 py-2.5'
                  : action.type === 'reply'
                    ? 'rounded-full border border-border px-4 py-2.5'
                    : 'rounded-full bg-surface px-4 py-2.5'
              }
              key={`${action.type}-${index}`}
              onPress={() => {
                haptic()
                onAction(action)
              }}
            >
              <Text
                className={
                  isPrimary(action)
                    ? 'text-sm font-semibold text-accent-foreground'
                    : 'text-sm font-medium text-foreground'
                }
              >
                {actionLabel(action)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Animated.View>
  )
}

/** Reveals text smoothly, faster when cards are attached so interactive widgets appear immediately. */
function useStreamed(text: string, enabled: boolean, fast = false) {
  const [shown, setShown] = useState(enabled ? 0 : text.length)

  useEffect(() => {
    if (shown >= text.length) {
      return
    }
    const step = Math.max(fast ? 6 : 2, Math.ceil(text.length / (fast ? 35 : 90)))
    const timer = setTimeout(
      () =>
        setShown((count) => {
          const next = Math.min(text.length, count + step)
          const space = text.indexOf(' ', next)
          return space === -1 ? text.length : space
        }),
      fast ? 16 : 24,
    )
    return () => clearTimeout(timer)
  }, [fast, shown, text])

  return { done: shown >= text.length, text: shown >= text.length ? text : text.slice(0, shown) }
}

function shareText(report: Report) {
  const facts = report.facts.map((fact) => `${fact.label}: ${fact.value}`).join('\n')
  return [report.title, report.body, facts].filter(Boolean).join('\n\n')
}

function SwarmCrewCard({
  animate,
  handoffs,
  onOpenBot,
}: {
  animate: boolean
  handoffs: BotHandoff[]
  onOpenBot?: (botId: string) => void
}) {
  const { glass, isDark, mutedColor } = useTheme()
  const bots = useStore($bots)
  if (!handoffs.length) return null

  return (
    <Animated.View
      className="w-full overflow-hidden rounded-[24px]"
      entering={animate ? FadeInDown.duration(260) : undefined}
      style={[
        glass,
        { borderColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.07)', borderWidth: 1 },
      ]}
    >
      <WidgetHeader
        accent={WIDGET_COLORS.purple}
        accentBg={WIDGET_COLORS.purpleBg}
        icon="people-outline"
        right={`${handoffs.length} ${handoffs.length === 1 ? 'specialist' : 'specialists'}`}
        title="Swarm Crew Consensus"
      />
      {handoffs.map((item, index) => {
        const mate = bots.find((b) => b.id === item.botId)
        return (
          <Pressable
            className="flex-row items-start gap-3 px-4 py-3"
            key={`${item.botId}-${index}`}
            onPress={() => {
              if (!mate || !onOpenBot) return
              haptic()
              onOpenBot(mate.id)
            }}
            style={
              index < handoffs.length - 1
                ? { borderBottomColor: WIDGET_COLORS.hairline, borderBottomWidth: 1 }
                : undefined
            }
          >
            {mate ? (
              <SwarmUiAvatar avatar={mate.avatar} size={34} />
            ) : (
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: WIDGET_COLORS.purpleBg,
                  borderRadius: 999,
                  height: 34,
                  justifyContent: 'center',
                  width: 34,
                }}
              >
                <Text style={{ color: WIDGET_COLORS.purple, fontSize: 12, fontWeight: '800' }}>
                  {item.name.slice(0, 2).toUpperCase()}
                </Text>
              </View>
            )}
            <View className="flex-1 gap-0.5">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-xs font-extrabold text-foreground" numberOfLines={1}>
                  {item.name}
                </Text>
                {mate && onOpenBot ? <Ionicons color={mutedColor} name="chevron-forward" size={13} /> : null}
              </View>
              <Text className="text-[13px] leading-[18px] text-foreground/85" numberOfLines={3}>
                {item.answer}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </Animated.View>
  )
}

/**
 * One entry in a bot's thread: a crisp user bubble, an editorial AI message with inline interactive widgets,
 * or a background alert report card.
 */
export function SwarmUiMessage({
  botAvatar,
  botName,
  fresh = false,
  isDark: isDarkProp,
  onAction,
  onOpenBot,
  onOpenToken,
  report,
}: {
  botAvatar?: BotAvatar
  botName?: string
  fresh?: boolean
  isDark?: boolean
  onAction(action: BotAction): void
  onOpenBot?(botId: string): void
  onOpenToken?(token: { mint: string; symbol: string; pool?: string }): void
  report: Report
}) {
  const { glass, isDark: themeIsDark, mutedColor } = useTheme()
  const isDark = isDarkProp ?? themeIsDark
  const fromUser = report.from === 'user'
  const cards = report.cards ?? []
  const handoffs = report.handoffs ?? []
  const hasRichUi =
    cards.length > 0 || handoffs.length > 0 || report.actions.some((a) => a.type === 'routine' || a.type === 'order')
  const body = useStreamed(report.body, fresh && !fromUser, hasRichUi)
  const entering = fresh ? FadeInDown.duration(260) : undefined

  function share() {
    haptic(12)
    void Share.share({ message: shareText(report) })
  }

  if (fromUser) {
    return (
      <Animated.View
        className="max-w-[84%] self-end bg-accent px-4 py-2.5"
        entering={entering}
        style={{
          borderBottomLeftRadius: 22,
          borderBottomRightRadius: 7,
          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,
        }}
      >
        <Text className="text-[15px] font-medium leading-[22px] text-accent-foreground">{report.body}</Text>
      </Animated.View>
    )
  }

  if (!report.title) {
    // Open editorial AI layout (Claude / Perplexity style) for all bot answers, with inline interactive widgets.
    return (
      <Animated.View className="w-full gap-3 self-start py-1" entering={fresh ? FadeIn.duration(220) : undefined}>
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            {botAvatar ? <SwarmUiAvatar avatar={botAvatar} size={22} still /> : null}
            {botName ? <Text className="text-xs font-bold text-foreground/80">{botName}</Text> : null}
            {report.thoughtMs ? (
              <View className="flex-row items-center gap-1 rounded-full bg-surface px-2 py-0.5">
                <Ionicons color={mutedColor} name="sparkles-outline" size={10} />
                <Text className="font-mono text-[10px] font-medium text-muted">{thoughtLabel(report.thoughtMs)}</Text>
              </View>
            ) : null}
          </View>
          {body.done ? (
            <Pressable
              accessibilityLabel="Share answer"
              accessibilityRole="button"
              hitSlop={8}
              onPress={share}
              style={{ opacity: 0.7, padding: 2 }}
            >
              <Ionicons color={mutedColor} name="share-outline" size={15} />
            </Pressable>
          ) : null}
        </View>

        <Pressable accessibilityHint="Long press to share" className="px-0.5" onLongPress={share}>
          <RichBotText text={body.text} />
        </Pressable>

        {handoffs.length ? <SwarmCrewCard animate={fresh} handoffs={handoffs} onOpenBot={onOpenBot} /> : null}

        {cards.length && onOpenToken ? (
          <SwarmUiCards animate={fresh} cards={cards} onAction={onAction} onOpenToken={onOpenToken} />
        ) : null}

        {body.done && report.facts.length ? (
          <View className="flex-row flex-wrap gap-1.5">
            {report.facts.map((fact, idx) => (
              <View className="rounded-full bg-surface px-3 py-1" key={`${fact.label}-${idx}`}>
                <Text className="text-[11px] font-medium text-muted">
                  {fact.label}: {fact.value}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {body.done && report.actions.length ? (
          <Actions actions={report.actions} animate={fresh} onAction={onAction} />
        ) : null}
      </Animated.View>
    )
  }

  const severity = SEVERITY[report.severity]

  return (
    <Animated.View className="w-full self-start" entering={entering}>
      <Pressable
        accessibilityHint="Long press to share"
        className="gap-3 rounded-[24px] p-4"
        style={[
          glass,
          { borderColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.07)', borderWidth: 1 },
        ]}
        onLongPress={share}
      >
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-1 flex-row items-center gap-2">
            <View className={`h-2.5 w-2.5 rounded-full ${severity.dot}`} />
            <Text className="flex-shrink text-base font-bold leading-5 text-foreground">{report.title}</Text>
          </View>
          <Ionicons color={mutedColor} name="share-outline" size={15} />
        </View>
        <RichBotText text={body.text} />
        {cards.length && onOpenToken ? (
          <SwarmUiCards animate={fresh} cards={cards} onAction={onAction} onOpenToken={onOpenToken} />
        ) : null}
        {body.done && report.facts.length ? (
          <View className="flex-row flex-wrap gap-1.5">
            {report.facts.map((fact) => (
              <View className="rounded-xl bg-surface px-3 py-1.5" key={fact.label}>
                <Text className="text-[10px] text-muted">{fact.label}</Text>
                <Text className="font-mono text-xs font-bold text-foreground">{fact.value}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {body.done && report.actions.length ? (
          <Actions actions={report.actions} animate={fresh} onAction={onAction} />
        ) : null}
      </Pressable>
    </Animated.View>
  )
}
