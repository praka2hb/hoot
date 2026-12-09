import { useStore } from '@nanostores/react'
import { useRouter } from 'expo-router'
import { ScrollView, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'

import { Text } from '@/features/shell/ui/text'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiAura } from '@/features/shell/ui/shell-ui-aura'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { timeAgo } from '@/features/swarm/data-access/format'
import { $bots, $reports, markAllRead } from '@/features/swarm/data-access/swarm-store'
import { useNow } from '@/features/swarm/data-access/use-now'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'

const DOT = { alert: 'bg-amber-500', critical: 'bg-red-500', info: 'bg-neutral-400' } as const
const LIMIT = 60

/** Everything the bots have reported, newest first, across the whole swarm. */
export function SwarmFeatureActivity() {
  const bots = useStore($bots)
  const reports = useStore($reports)
  const router = useRouter()
  const { glass } = useTheme()
  const now = useNow()

  // Reports the bots raised themselves. Chat replies and the user's own messages stay in the thread.
  const items = reports.filter((report) => report.from !== 'user' && report.title).slice(0, LIMIT)
  const unread = items.some((report) => !report.read)

  if (!items.length) {
    return (
      <View className="flex-1 items-center justify-center gap-5 bg-background px-8 pb-24">
        <ShellUiAura />
        <SwarmUiAvatar avatar={{ color: '#737373', shape: 'star' }} float size={112} />
        <Text className="text-xl font-semibold text-foreground">All quiet</Text>
      </View>
    )
  }

  return (
    <View className="flex-1 bg-background">
      <ShellUiAura height={320} />
      <ScrollView contentContainerClassName="gap-2.5 px-4 pb-10 pt-3" showsVerticalScrollIndicator={false}>
        {unread ? (
          <ShellUiPress
            accessibilityRole="button"
            className="mb-1 self-end rounded-full px-4 py-2"
            onPress={markAllRead}
            style={glass}
          >
            <Text className="text-[13px] font-semibold text-foreground">Mark all read</Text>
          </ShellUiPress>
        ) : null}
        {items.map((report, index) => {
          const bot = bots.find((item) => item.id === report.botId)
          if (!bot) {
            return null
          }
          return (
            <Animated.View entering={FadeInDown.delay(Math.min(index, 8) * 35).duration(280)} key={report.id}>
              <ShellUiPress
                accessibilityRole="button"
                className="flex-row gap-3 rounded-[26px] p-3.5"
                onPress={() => router.push({ params: { id: bot.id }, pathname: '/bot/[id]' })}
                style={glass}
              >
                <SwarmUiAvatar avatar={bot.avatar} size={40} still />
                <View className="flex-1 gap-1">
                  <View className="flex-row items-center gap-2">
                    <View className={`h-2 w-2 rounded-full ${DOT[report.severity]}`} />
                    <Text className="flex-shrink text-[13px] font-medium text-muted" numberOfLines={1}>
                      {bot.name}
                    </Text>
                    <View className="flex-1" />
                    <Text className="text-xs text-muted">{timeAgo(report.at, now).replace(' ago', '')}</Text>
                    {report.read ? null : <View className="h-2 w-2 rounded-full bg-accent" />}
                  </View>
                  <Text
                    className={
                      report.read
                        ? 'text-[15px] leading-5 text-foreground'
                        : 'text-[15px] font-semibold leading-5 text-foreground'
                    }
                    numberOfLines={2}
                  >
                    {report.title}
                  </Text>
                  <Text className="text-[13px] leading-5 text-muted" numberOfLines={2}>
                    {report.body}
                  </Text>
                </View>
              </ShellUiPress>
            </Animated.View>
          )
        })}
      </ScrollView>
    </View>
  )
}
