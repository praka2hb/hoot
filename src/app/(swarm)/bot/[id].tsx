import { useLocalSearchParams } from 'expo-router'

import { SwarmFeatureBot } from '@/features/swarm/swarm-feature-bot'

export default function BotScreen() {
  const { draft, id } = useLocalSearchParams<{ draft?: string; id: string }>()
  return <SwarmFeatureBot draft={draft} id={id} key={id} />
}
