import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { View } from 'react-native'

import { Text, TextInput } from '@/features/shell/ui/text'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { getBackendHealth } from '@/features/swarm/data-access/coingecko'
import { $settings, API_URL, DEFAULT_RPC_URL, updateSettings } from '@/features/swarm/data-access/swarm-store'

const MODE = {
  demo: { dot: 'bg-green-500', label: 'CoinGecko Demo plan' },
  keyless: { dot: 'bg-amber-500', label: 'Public endpoints · rate limited' },
  pro: { dot: 'bg-green-500', label: 'CoinGecko paid plan' },
}

/** Where the bots get their data: the backend that holds the CoinGecko key, and an optional RPC override. */
export function SettingsFeatureSwarm() {
  const settings = useStore($settings)
  const { glass, mutedColor } = useTheme()
  const health = useQuery({ queryFn: () => getBackendHealth(API_URL), queryKey: ['swarm-backend-health', API_URL] })
  const mode = health.data ? MODE[health.data.coingecko] : null

  return (
    <View className="gap-4 rounded-[28px] p-4" style={glass}>
      <View className="flex-row items-center gap-3">
        <View className={`h-2.5 w-2.5 rounded-full ${mode ? mode.dot : 'bg-neutral-400'}`} />
        <View className="flex-1 gap-0.5">
          <Text className="text-base font-semibold text-foreground">
            {mode ? mode.label : health.isError ? 'Backend unreachable' : 'Checking'}
          </Text>
          <Text className="font-mono text-xs text-muted" numberOfLines={1}>
            {API_URL.replace('https://', '')}
          </Text>
        </View>
      </View>
      <View className="gap-2">
        <Text className="text-sm font-medium text-foreground">Mainnet RPC</Text>
        <TextInput
          accessibilityLabel="Mainnet RPC for wallet bots, optional"
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-2xl bg-default px-4 py-3 text-sm text-foreground"
          keyboardType="url"
          onChangeText={(rpcUrl) => updateSettings({ rpcUrl })}
          placeholder={DEFAULT_RPC_URL}
          placeholderTextColor={mutedColor}
          value={settings.rpcUrl}
        />
      </View>
    </View>
  )
}
