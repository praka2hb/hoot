import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { parseOrderDraft } from '@/features/swarm/data-access/swarm-types'
import { SwarmFeatureOrder } from '@/features/swarm/swarm-feature-order'

export default function Order() {
  const { botId, order } = useLocalSearchParams<{ botId?: string; order: string }>()
  let draft = null
  try {
    draft = parseOrderDraft(JSON.parse(order ?? 'null') ?? {})
  } catch {
    draft = null
  }
  if (!draft) {
    return (
      <View className="flex-1 bg-background p-5">
        <Text className="text-base text-muted">This order could not be read. Ask the bot to prepare it again.</Text>
      </View>
    )
  }
  return <SwarmFeatureOrder botId={botId} order={draft} />
}
