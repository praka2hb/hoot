import { address } from '@solana/kit'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { Button } from 'heroui-native/button'
import { useState } from 'react'
import { Linking, Pressable, ScrollView, View } from 'react-native'

import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'
import { Text, TextInput } from '@/features/shell/ui/text'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { executeSwap } from '@/features/swarm/data-access/execute-swap'
import { fmtAmount, short } from '@/features/swarm/data-access/format'
import { fromBaseUnits, getSwapQuote, LAMPORTS_PER_SOL, parseSol, SOL_MINT } from '@/features/swarm/data-access/jupiter'
import { addMessage } from '@/features/swarm/data-access/swarm-store'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { formatError } from '@/features/wallet/util/format-error'

const MAINNET = 'solana:mainnet' as SolanaClusterId
const PRESETS = ['0.01', '0.05', '0.1', '0.5']
const SELL_PRESETS = [25, 50, 75, 100]
const SLIPPAGE_OPTIONS = [50, 100, 300]
/** Above this the screen warns that the trade itself moves the price. */
const IMPACT_WARNING_PCT = 5

function Row({ label, tone, value }: { label: string; tone?: 'warn'; value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-4 py-1.5">
      <Text className="text-sm text-muted">{label}</Text>
      <Text
        className={`flex-1 text-right text-sm font-medium ${tone === 'warn' ? 'text-red-600 dark:text-red-400' : 'text-foreground'}`}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  )
}

export function SwarmFeatureSwap({
  botId,
  initialAmount,
  initialPct,
  mint,
  side = 'buy',
  symbol,
}: {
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
  const { mutedColor } = useTheme()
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

  if (swap.data) {
    return (
      <View className="flex-1 gap-4 bg-background p-5">
        <Text className="text-2xl font-bold text-foreground">Swap sent</Text>
        <Text className="text-base leading-6 text-muted">
          Your wallet signed and submitted{' '}
          {selling ? `${sellPct}% of your ${symbol} → SOL` : `${amount} SOL → ${symbol}`}. It can take a few seconds to
          confirm.
        </Text>
        <Text className="font-mono text-xs text-muted" selectable>
          {swap.data}
        </Text>
        <Button onPress={() => void Linking.openURL(`https://solscan.io/tx/${swap.data}`)} variant="outline">
          View on Solscan
        </Button>
      </View>
    )
  }

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-5 p-5 pb-10"
      keyboardShouldPersistTaps="handled"
    >
      <View className="gap-1">
        <Text className="text-2xl font-bold text-foreground">
          {selling ? 'Sell' : 'Buy'} {symbol}
        </Text>
        <Text className="font-mono text-xs text-muted" selectable>
          {mint}
        </Text>
      </View>

      {selling ? (
        <View className="gap-2">
          <Text className="text-sm font-medium text-foreground">How much to sell</Text>
          <View className="flex-row gap-2">
            {SELL_PRESETS.map((preset) => (
              <Pressable
                accessibilityRole="button"
                className={`rounded-full border px-3 py-1.5 ${sellPct === preset ? 'border-foreground bg-default' : 'border-border'}`}
                key={preset}
                onPress={() => setSellPct(preset)}
              >
                <Text className="text-sm text-foreground">{preset === 100 ? 'All' : `${preset}%`}</Text>
              </Pressable>
            ))}
          </View>
          {!account ? null : held === null ? (
            <Text className="text-xs text-muted">Checking your {symbol} balance…</Text>
          ) : held === 0 ? (
            <Text className="text-xs text-red-600 dark:text-red-400">This wallet holds no {symbol}.</Text>
          ) : (
            <Text className="text-xs text-muted">
              Selling {fmtAmount((held * sellPct) / 100)} of {fmtAmount(held)} {symbol}
            </Text>
          )}
        </View>
      ) : (
        <View className="gap-2">
          <Text className="text-sm font-medium text-foreground">You pay (SOL)</Text>
          <TextInput
            accessibilityLabel="Amount of SOL to spend"
            className="rounded-2xl border border-border bg-surface px-4 py-3 text-2xl font-semibold text-foreground"
            keyboardType="decimal-pad"
            onChangeText={setAmount}
            placeholder="0.0"
            placeholderTextColor={mutedColor}
            value={amount}
          />
          <View className="flex-row gap-2">
            {PRESETS.map((preset) => (
              <Pressable
                accessibilityRole="button"
                className={`rounded-full border px-3 py-1.5 ${amount === preset ? 'border-foreground bg-default' : 'border-border'}`}
                key={preset}
                onPress={() => setAmount(preset)}
              >
                <Text className="text-sm text-foreground">{preset}</Text>
              </Pressable>
            ))}
          </View>
          {balance.data !== undefined ? (
            <Text className="text-xs text-muted">
              Wallet balance: {fmtAmount(Number(balance.data) / LAMPORTS_PER_SOL)} SOL
            </Text>
          ) : null}
        </View>
      )}

      <View className="gap-2">
        <Text className="text-sm font-medium text-foreground">Max slippage</Text>
        <View className="flex-row gap-2">
          {SLIPPAGE_OPTIONS.map((bps) => (
            <Pressable
              accessibilityRole="button"
              className={`rounded-full border px-3 py-1.5 ${slippageBps === bps ? 'border-foreground bg-default' : 'border-border'}`}
              key={bps}
              onPress={() => setSlippageBps(bps)}
            >
              <Text className="text-sm text-foreground">{bps / 100}%</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View className="rounded-2xl border border-border bg-surface px-4 py-2">
        {inAmount === null ? (
          <Text className="py-2 text-sm text-muted">
            {selling
              ? account
                ? `Pick how much ${symbol} to sell to get a quote.`
                : `Connect your wallet to see how much ${symbol} you hold.`
              : 'Enter an amount of SOL to get a quote.'}
          </Text>
        ) : quote.isPending ? (
          <Text className="py-2 text-sm text-muted">Getting the best route…</Text>
        ) : quote.error ? (
          <Text className="py-2 text-sm text-red-600 dark:text-red-400">{formatError(quote.error)}</Text>
        ) : quote.data ? (
          <>
            <Row label="You receive (estimate)" value={out === null ? '…' : `${fmtAmount(out)} ${outSymbol}`} />
            <Row label="Minimum received" value={minOut === null ? '…' : `${fmtAmount(minOut)} ${outSymbol}`} />
            <Row
              label="Price impact"
              tone={highImpact ? 'warn' : undefined}
              value={`${quote.data.priceImpactPct.toFixed(2)}%`}
            />
            <Row label="Route" value={quote.data.route.join(' → ') || 'Direct'} />
          </>
        ) : null}
      </View>

      {highImpact ? (
        <Text className="text-sm leading-5 text-red-600 dark:text-red-400">
          This trade moves the price by {quote.data?.priceImpactPct.toFixed(1)}%. The pool is thin for this size; try a
          smaller amount.
        </Text>
      ) : null}

      {swap.error ? (
        <Text className="text-sm leading-5 text-red-600 dark:text-red-400">{formatError(swap.error)}</Text>
      ) : null}

      {!onMainnet ? (
        <View className="gap-2">
          <Text className="text-sm leading-5 text-muted">
            The app is on {cluster.label}. Swaps happen on Mainnet; switching may ask you to reconnect your wallet.
          </Text>
          <Button onPress={() => setCluster(MAINNET)} size="lg">
            Switch to Mainnet
          </Button>
        </View>
      ) : !account ? (
        <WalletUiConnectButton connect={connect} size="lg">
          Connect wallet to swap
        </WalletUiConnectButton>
      ) : (
        <Button isDisabled={!quote.data || swap.isPending} onPress={() => swap.mutate()} size="lg">
          {swap.isPending ? 'Waiting for your wallet…' : 'Review in wallet'}
        </Button>
      )}

      <Text className="text-center text-xs leading-5 text-muted">
        Routed by Jupiter. Nothing is sent until you approve the transaction in your wallet. Not financial advice.
      </Text>
    </ScrollView>
  )
}
