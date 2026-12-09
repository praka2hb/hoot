import { useEffect, useState } from 'react'
import { Pressable, Share, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'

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
  }
}

/** Reveals text a few characters at a time, the way a reply reads while it is being written. */
function useStreamed(text: string, enabled: boolean) {
  const [shown, setShown] = useState(enabled ? 0 : text.length)

  useEffect(() => {
    if (shown >= text.length) {
      return
    }
    const step = Math.max(2, Math.ceil(text.length / 90))
    const timer = setTimeout(() => setShown((count) => Math.min(text.length, count + step)), 16)
    return () => clearTimeout(timer)
  }, [shown, text.length])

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
      <Animated.View className="max-w-[92%] self-start" entering={entering}>
        <Pressable accessibilityHint="Long press to share" onLongPress={share}>
          <Text className="text-base leading-6 text-foreground">{body.text}</Text>
        </Pressable>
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
          <View className="flex-row flex-wrap gap-2">
            {report.actions.map((action, index) => (
              <Pressable
                accessibilityRole="button"
                className={
                  action.type === 'swap' || action.type === 'send'
                    ? 'rounded-full bg-accent px-4 py-2.5'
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
                    action.type === 'swap' || action.type === 'send'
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
      </Pressable>
    </Animated.View>
  )
}
