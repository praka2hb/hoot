import { useLocalSearchParams } from 'expo-router'

import { SwarmFeatureSend } from '@/features/swarm/swarm-feature-send'

export default function Send() {
  const { amount, botId, to } = useLocalSearchParams<{ amount?: string; botId?: string; to: string }>()
  return <SwarmFeatureSend botId={botId} initialAmount={amount ?? ''} to={to} />
}
