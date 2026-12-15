// Everything a swap form needs: the amount, the live Jupiter quote and the hand-off to the wallet. The full-screen
// swap and the ticket that opens inside a chat card both read from here, so the two can never disagree.

import { address } from '@solana/kit'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { useState } from 'react'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { executeSwap } from '@/features/swarm/data-access/execute-swap'
import { short } from '@/features/swarm/data-access/format'
import { fromBaseUnits, getSwapQuote, parseSol, SOL_MINT } from '@/features/swarm/data-access/jupiter'
import { addMessage } from '@/features/swarm/data-access/swarm-store'
import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'

const MAINNET = 'solana:mainnet' as SolanaClusterId
export const SWAP_PRESETS = ['0.01', '0.05', '0.1', '0.5']
export const SWAP_SELL_PRESETS = [25, 50, 75, 100]
export const SWAP_SLIPPAGE_OPTIONS = [50, 100, 300]
/** Above this the form warns that the trade itself moves the price. */
const IMPACT_WARNING_PCT = 5

export function useSwapTicket({
  botId,
  initialAmount,
  initialPct,
  mint,
  side = 'buy',
  symbol,
}: {
  /** The bot whose thread gets a line once the wallet has sent the swap. */
  botId?: string
  /** SOL to spend, prefilled by the bot that prepared this swap. */
  initialAmount?: string
  /** Share of the holding to sell, prefilled by the bot. */
  initialPct?: number
  mint: string
  side?: 'buy' | 'sell'
  symbol: string
}) {
  const { account, connect, getTransactionSigner } = useHootWallet()
  const { client, cluster, setCluster } = useAppCluster()
  const [amount, setAmount] = useState(initialAmount && parseSol(initialAmount) ? initialAmount : '0.05')
  const [sellPct, setSellPct] = useState(
    initialPct && initialPct > 0 && initialPct <= 100 ? Math.round(initialPct) : 50,
  )
  const [slippageBps, setSlippageBps] = useState(100)
  const selling = side === 'sell'

  const onMainnet = cluster.id === MAINNET

  const decimals = useQuery({
    enabled: onMainnet,
    queryFn: async () => (await client.rpc.getTokenSupply(address(mint)).send()).value.decimals,
    queryKey: ['swap-decimals', mint],
    staleTime: Infinity,
  })

  const balance = useQuery({
    enabled: onMainnet && !!account,
    queryFn: async () =>
      (await client.rpc.getBalance(address(account!.address), { commitment: 'confirmed' }).send()).value,
    queryKey: ['swap-balance', account?.address],
  })

  // What the wallet holds of this token, in base units, for a sell.
  const holding = useQuery({
    enabled: selling && onMainnet && !!account,
    queryFn: async () => {
      const { value } = await client.rpc
        .getTokenAccountsByOwner(
          address(account!.address),
          { mint: address(mint) },
          { commitment: 'confirmed', encoding: 'jsonParsed' },
        )
        .send()
      return value.reduce((sum, item) => {
        const parsed = (item.account.data as { parsed?: { info?: { tokenAmount?: { amount?: string } } } }).parsed
        return sum + BigInt(parsed?.info?.tokenAmount?.amount ?? '0')
      }, 0n)
    },
    queryKey: ['swap-holding', mint, account?.address],
  })

  const lamports = selling ? null : parseSol(amount)
  const sellAmount = selling && holding.data ? (holding.data * BigInt(sellPct)) / 100n : null
  const inAmount = selling ? (sellAmount && sellAmount > 0n ? sellAmount : null) : lamports

  const quote = useQuery({
    enabled: inAmount !== null,
    queryFn: () =>
      getSwapQuote({
        amount: inAmount!,
        inputMint: selling ? mint : SOL_MINT,
        outputMint: selling ? SOL_MINT : mint,
        slippageBps,
      }),
    queryKey: ['swap-quote', side, mint, String(inAmount), slippageBps],
    refetchInterval: 15000,
    retry: false,
  })

  const swap = useMutation({
    mutationFn: async () => {
      if (!account || !quote.data) {
        throw new Error('Connect a wallet and wait for a quote first.')
      }
      return executeSwap({ address: address(account.address), client, getTransactionSigner, quote: quote.data })
    },
    onSuccess: (signature) => {
      void balance.refetch()
      void holding.refetch()
      if (botId) {
        addMessage(
          botId,
          selling
            ? `You sold ${sellPct}% of your ${symbol} for SOL. Transaction ${short(signature, 6)} was sent from your wallet.`
            : `You swapped ${amount} SOL for ${symbol}. Transaction ${short(signature, 6)} was sent from your wallet.`,
          'bot',
        )
      }
    },
  })

  // Output is the token on a buy and SOL on a sell.
  const outDecimals = selling ? 9 : decimals.data
  const outSymbol = selling ? 'SOL' : symbol
  const out = quote.data && outDecimals !== undefined ? fromBaseUnits(quote.data.outAmount, outDecimals) : null
  const minOut = quote.data && outDecimals !== undefined ? fromBaseUnits(quote.data.minOutAmount, outDecimals) : null
  const held =
    holding.data !== undefined && decimals.data !== undefined ? fromBaseUnits(holding.data, decimals.data) : null
  const highImpact = (quote.data?.priceImpactPct ?? 0) >= IMPACT_WARNING_PCT

  return {
    account,
    amount,
    balance,
    cluster,
    connect,
    held,
    highImpact,
    inAmount,
    minOut,
    onMainnet,
    out,
    outSymbol,
    quote,
    selling,
    sellPct,
    setAmount,
    setSellPct,
    setSlippageBps,
    slippageBps,
    swap,
    switchToMainnet: () => setCluster(MAINNET),
  }
}

export type SwapTicket = ReturnType<typeof useSwapTicket>
