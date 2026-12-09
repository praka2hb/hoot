import { useQuery } from '@tanstack/react-query'

import { getTokenPrices } from '@/features/swarm/data-access/coingecko'
import { getHoldings, getSolBalance } from '@/features/swarm/data-access/solana-rpc'
import { settings } from '@/features/swarm/data-access/swarm-engine'

/** Wrapped SOL, which is how SOL itself is priced on-chain. */
const SOL_MINT = 'So11111111111111111111111111111111111111112'
/** CoinGecko prices this many mints comfortably in one go; a wallet's long tail of dust is left out. */
const MAX_PRICED = 60

/**
 * What a wallet is worth in US dollars on mainnet: its SOL plus every token CoinGecko has a
 * price for. Tokens without a price count as zero rather than failing the whole number.
 */
export function useWalletWorth(address: string | undefined) {
  return useQuery({
    enabled: Boolean(address),
    queryFn: async () => {
      const wallet = address as string
      const { apiUrl, rpcUrl } = await settings()
      const [sol, holdings] = await Promise.all([getSolBalance(rpcUrl, wallet), getHoldings(rpcUrl, wallet)])
      const mints = holdings.map((holding) => holding.mint).filter((mint) => mint !== SOL_MINT)
      const prices = await getTokenPrices(apiUrl, [SOL_MINT, ...mints.slice(0, MAX_PRICED - 1)])
      return holdings.reduce(
        (total, holding) => total + holding.amount * (prices[holding.mint] ?? 0),
        sol * (prices[SOL_MINT] ?? 0),
      )
    },
    queryKey: ['wallet-worth', address],
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}
