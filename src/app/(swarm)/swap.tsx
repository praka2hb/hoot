import { useLocalSearchParams } from 'expo-router'

import { SwarmFeatureSwap } from '@/features/swarm/swarm-feature-swap'

export default function Swap() {
  const { amount, botId, mint, pct, side, symbol } = useLocalSearchParams<{
    amount?: string
    botId?: string
    mint: string
    pct?: string
    side?: string
    symbol?: string
  }>()
  return (
    <SwarmFeatureSwap
      botId={botId}
      initialAmount={amount}
      initialPct={pct ? Number(pct) : undefined}
      mint={mint}
      side={side === 'sell' ? 'sell' : 'buy'}
      symbol={symbol || 'token'}
    />
  )
}
