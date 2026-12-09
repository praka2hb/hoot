import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { Image, View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeading } from '@/features/shell/ui/shell-ui-heading'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { getTrendingPools, type NewPool } from '@/features/swarm/data-access/coingecko'
import { fmtPct, fmtUsd } from '@/features/swarm/data-access/format'
import { API_URL } from '@/features/swarm/data-access/swarm-store'

const ROWS = 5

/** Live trending Solana pools from CoinGecko. Tapping one hands the token to the Rug Roaster. */
export function SwarmUiTrending({ onRoast }: { onRoast: (pool: NewPool) => void }) {
  const { glass, mutedColor } = useTheme()
  const { data, isError, isPending } = useQuery({
    queryFn: () => getTrendingPools(API_URL),
    queryKey: ['trending-pools'],
    refetchInterval: 120_000,
    staleTime: 60_000,
  })

  // One row per token: the same token often trends in several pools at once.
  const pools = (data ?? [])
    .filter((pool, index, all) => pool.baseMint && all.findIndex((item) => item.baseMint === pool.baseMint) === index)
    .slice(0, ROWS)

  if (isError || (!isPending && !pools.length)) {
    return null
  }

  return (
    <View className="gap-3">
      <ShellUiHeading className="px-1">Trending On Solana</ShellUiHeading>
      <View className="rounded-[30px] px-2 py-1.5" style={glass}>
        {isPending
          ? Array.from({ length: ROWS }, (_, index) => (
              <View className="flex-row items-center gap-3 px-2 py-3" key={index}>
                <View className="h-10 w-10 rounded-full bg-default" />
                <View className="flex-1 gap-2">
                  <View className="h-3 w-24 rounded-full bg-default" />
                  <View className="h-2.5 w-36 rounded-full bg-default" />
                </View>
              </View>
            ))
          : pools.map((pool) => {
              const up = pool.priceChangeH24 >= 0
              return (
                <ShellUiPress
                  accessibilityHint="Sends this token to the Rug Roaster"
                  accessibilityLabel={`${pool.baseSymbol}, ${fmtPct(pool.priceChangeH24)} in 24 hours`}
                  accessibilityRole="button"
                  className="flex-row items-center gap-3 rounded-3xl px-2 py-2.5"
                  key={pool.address}
                  onPress={() => onRoast(pool)}
                >
                  <View className="h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-default">
                    <Text className="text-base font-semibold text-muted">
                      {pool.baseSymbol.slice(0, 1).toUpperCase()}
                    </Text>
                    {pool.baseImage ? (
                      <Image
                        source={{ uri: pool.baseImage }}
                        style={{ height: 40, left: 0, position: 'absolute', top: 0, width: 40 }}
                      />
                    ) : null}
                  </View>
                  <View className="flex-1 gap-0.5">
                    <Text className="text-base font-semibold text-foreground" numberOfLines={1}>
                      {pool.baseSymbol}
                    </Text>
                    <Text className="text-xs text-muted" numberOfLines={1}>
                      {fmtUsd(pool.liquidityUsd)} liq · {fmtUsd(pool.volumeH24Usd)} vol
                    </Text>
                  </View>
                  <View
                    className={
                      up ? 'rounded-full bg-green-500/15 px-2.5 py-1' : 'rounded-full bg-red-500/15 px-2.5 py-1'
                    }
                  >
                    <Text
                      className={
                        up
                          ? 'text-[13px] font-semibold text-green-700 dark:text-green-400'
                          : 'text-[13px] font-semibold text-red-600 dark:text-red-400'
                      }
                    >
                      {fmtPct(pool.priceChangeH24)}
                    </Text>
                  </View>
                  <Ionicons color={mutedColor} name="flame-outline" size={18} />
                </ShellUiPress>
              )
            })}
      </View>
    </View>
  )
}
