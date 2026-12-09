import { useStore } from '@nanostores/react'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Pressable, View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { $bots } from '@/features/swarm/data-access/swarm-store'
import { SwarmFeatureBot } from '@/features/swarm/swarm-feature-bot'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'

export default function BotScreen() {
  const { draft, id } = useLocalSearchParams<{ draft?: string; id: string }>()
  const router = useRouter()
  const bot = useStore($bots).find((item) => item.id === id)

  return (
    <>
      <Stack.Screen
        options={{
          headerTitle: () =>
            bot ? (
              <Pressable
                accessibilityHint="Opens the bot's profile"
                accessibilityRole="button"
                className="flex-row items-center gap-2"
                onPress={() => router.push({ params: { id }, pathname: '/profile/[id]' })}
              >
                <SwarmUiAvatar avatar={bot.avatar} size={30} />
                <View>
                  <Text className="text-base font-semibold text-foreground" numberOfLines={1}>
                    {bot.name}
                  </Text>
                  <Text className="text-xs text-muted" numberOfLines={1}>
                    {bot.label || 'No job'}
                    {bot.kind !== 'unassigned' && !bot.enabled ? ' · Paused' : ''}
                  </Text>
                </View>
              </Pressable>
            ) : null,
        }}
      />
      <SwarmFeatureBot draft={draft} id={id} />
    </>
  )
}
