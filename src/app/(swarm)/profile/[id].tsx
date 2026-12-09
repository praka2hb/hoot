import { useLocalSearchParams } from 'expo-router'

import { SwarmFeatureProfile } from '@/features/swarm/swarm-feature-profile'

export default function BotProfile() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <SwarmFeatureProfile id={id} />
}
