import { Linking } from 'react-native'
import { Text } from '@/features/shell/ui/text'

/** Attribution required by CoinGecko wherever its market or on-chain data is shown. */
export function SwarmUiAttribution({ className = '' }: { className?: string }) {
  return (
    <Text className={`text-xs text-muted ${className}`}>
      Data provided by{' '}
      <Text className="text-foreground underline" onPress={() => Linking.openURL('https://www.coingecko.com')}>
        CoinGecko
      </Text>
      {' · '}On-chain data by{' '}
      <Text className="text-foreground underline" onPress={() => Linking.openURL('https://www.geckoterminal.com')}>
        GeckoTerminal
      </Text>
    </Text>
  )
}
