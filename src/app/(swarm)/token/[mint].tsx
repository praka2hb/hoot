import { useLocalSearchParams } from 'expo-router'

import { SwarmFeatureToken } from '@/features/swarm/swarm-feature-token'

export default function TokenScreen() {
  const { botId, mint, pool, symbol } = useLocalSearchParams<{
    botId?: string
    mint: string
    pool?: string
    symbol?: string
  }>()

  return <SwarmFeatureToken botId={botId} mint={mint} pool={pool} symbol={symbol} />
}
