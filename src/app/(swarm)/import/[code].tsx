import { useLocalSearchParams } from 'expo-router'

import { SwarmFeatureImport } from '@/features/swarm/swarm-feature-import'

export default function ImportBot() {
  const { code } = useLocalSearchParams<{ code: string }>()
  return <SwarmFeatureImport code={String(code ?? '').toUpperCase()} />
}
