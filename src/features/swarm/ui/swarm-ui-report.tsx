import { useEffect, useState } from 'react'
import { Pressable, Share, View } from 'react-native'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'

import { Text } from '@/features/shell/ui/text'
import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { timeAgo } from '@/features/swarm/data-access/format'
import type { BotAction, Report, Severity } from '@/features/swarm/data-access/swarm-types'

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

/** The buttons under a message. Money moves stand out; answers and Turn on are quieter pills. */
function Actions({
  actions,
  animate,
  onAction,
}: {
  actions: BotAction[]
  animate: boolean
  onAction(action: BotAction): void
}) {
  return (
    <Animated.View className="flex-row flex-wrap gap-2" entering={animate ? FadeInDown.duration(260) : undefined}>
      {actions.map((action, index) => (
        <Pressable
          accessibilityRole="button"
          className={
            isPrimary(action)
              ? 'rounded-full bg-accent px-4 py-2.5'
              : action.type === 'reply'
                ? 'rounded-full border border-border px-4 py-2.5'
                : 'rounded-full bg-default px-4 py-2.5'
          }
          key={`${action.type}-${index}`}
          onPress={() => {
            haptic()
            onAction(action)
          }}
        >
          <Text
            className={
              isPrimary(action) ? 'text-sm font-semibold text-accent-foreground' : 'text-sm font-medium text-foreground'
            }
          >
            {actionLabel(action)}
          </Text>
        </Pressable>
      ))}
    </Animated.View>
  )
}

/** Reveals text a few characters at a time, the way a reply reads while it is being written. */
function useStreamed(text: string, enabled: boolean) {
  const [shown, setShown] = useState(enabled ? 0 : text.length)

  useEffect(() => {
    if (shown >= text.length) {
      return
    }
    const step = Math.max(2, Math.ceil(text.length / 90))
    const timer = setTimeout(
      () =>
        setShown((count) => {
          // Whole words only, so a word never appears half-written.
          const next = Math.min(text.length, count + step)
          const space = text.indexOf(' ', next)
          return space === -1 ? text.length : space
        }),
      24,
    )
    return () => clearTimeout(timer)
  }, [shown, text])

  return { done: shown >= text.length, text: shown >= text.length ? text : text.slice(0, shown) }
}

function shareText(report: Report) {
  const facts = report.facts.map((fact) => `${fact.label}: ${fact.value}`).join('\n')
  return [report.title, report.body, facts].filter(Boolean).join('\n\n')
}

/**
 * One entry in a bot's thread: a user bubble, a plain bot reply, or a full report with numbers and actions.
 * `fresh` entries arrived while the thread was open: they slide in and bot text is written out.
 */
export function SwarmUiMessage({
  fresh = false,
  now,
  onAction,
  report,
}: {
  fresh?: boolean
  now: number
  onAction(action: BotAction): void
  report: Report
}) {
  const { glass } = useTheme()
  const fromUser = report.from === 'user'
  const body = useStreamed(report.body, fresh && !fromUser)
  const entering = fresh ? FadeInDown.duration(260) : undefined

  function share() {
    haptic(12)
    void Share.share({ message: shareText(report) })
  }

  if (fromUser) {
    return (
      <Animated.View
        className="max-w-[85%] self-end rounded-[22px] rounded-br-md bg-accent px-4 py-2.5"
        entering={entering}
      >
        <Text className="text-base leading-6 text-accent-foreground">{report.body}</Text>
      </Animated.View>
    )
  }

  if (!report.title) {
    return (
      <Animated.View className="max-w-[92%] gap-2.5 self-start" entering={fresh ? FadeIn.duration(220) : undefined}>
        {report.thoughtMs ? (
          <Text className="text-xs font-medium text-muted">Thought for {thoughtLabel(report.thoughtMs)}</Text>
        ) : null}
        <Pressable accessibilityHint="Long press to share" onLongPress={share}>
          <Text className="text-base leading-6 text-foreground">{body.text}</Text>
        </Pressable>
        {body.done && report.facts.length ? (
          <Animated.View entering={fresh ? FadeIn.duration(260) : undefined}>
            <Text className="text-xs leading-5 text-muted">
              {report.facts.map((fact) => `${fact.label}: ${fact.value}`).join('  ·  ')}
            </Text>
          </Animated.View>
        ) : null}
        {body.done && report.actions.length ? (
          <Actions actions={report.actions} animate={fresh} onAction={onAction} />
        ) : null}
      </Animated.View>
    )
  }

  const severity = SEVERITY[report.severity]

  return (
    <Animated.View entering={entering}>
      <Pressable
        accessibilityHint="Long press to share"
        className="gap-3 rounded-[26px] p-4"
        onLongPress={share}
        style={glass}
      >
        <View className="flex-row items-center gap-2">
          <View className={`h-2 w-2 rounded-full ${severity.dot}`} />
          <Text className="text-xs font-medium text-muted">{timeAgo(report.at, now)}</Text>
        </View>
        <Text className="text-lg font-semibold leading-6 text-foreground">{report.title}</Text>
        <Text className="text-[15px] leading-6 text-muted">{body.text}</Text>
        {body.done && report.facts.length ? (
          <View className="flex-row flex-wrap py-1">
            {report.facts.map((fact) => (
              <View className="w-1/2 px-3 py-2" key={fact.label}>
                <Text className="text-xs text-muted">{fact.label}</Text>
                <Text className="font-mono text-sm font-semibold text-foreground">{fact.value}</Text>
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
