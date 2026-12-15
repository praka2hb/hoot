// A swap ticket that opens inside a chat card, so buying or selling never leaves the thread: amount, live Jupiter
// quote, slippage and the hand-off to the wallet. It sends nothing itself. The wallet shows the transaction and
// the user approves or rejects it there.

import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useContext, useEffect, useRef } from 'react'
import { Pressable, View } from 'react-native'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text, TextInput } from '@/features/shell/ui/text'
import { fmtAmount, short } from '@/features/swarm/data-access/format'
import { LAMPORTS_PER_SOL } from '@/features/swarm/data-access/jupiter'
import {
  SWAP_PRESETS,
  SWAP_SELL_PRESETS,
  SWAP_SLIPPAGE_OPTIONS,
  useSwapTicket,
} from '@/features/swarm/data-access/use-swap-ticket'
import { type BuyMode, BuySwitches } from '@/features/swarm/ui/swarm-ui-picker-parts'
import { revealInThread, ThreadBot, type ThreadView } from '@/features/swarm/ui/swarm-ui-thread'
import { TOKEN_HAIRLINE } from '@/features/swarm/ui/swarm-ui-token-detail'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { formatError } from '@/features/wallet/util/format-error'

/** What the ticket opens with: the side, and any amount the bot already worked out. */
export interface SwapIntent {
  side: 'buy' | 'sell'
  /** SOL to spend on a buy. */
  amountSol?: number
  /** Share of the holding to sell. */
  sellPct?: number
}

const UP = '#22C55E'
const UP_BG = 'rgba(34, 197, 94, 0.14)'
const DOWN = '#F45B5B'
const DOWN_BG = 'rgba(244, 91, 91, 0.14)'

function Chip({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      className={
        active ? 'flex-1 items-center rounded-full bg-accent py-2' : 'flex-1 items-center rounded-full bg-surface py-2'
      }
      onPress={() => {
        haptic()
        onPress()
      }}
    >
      <Text
        className={
          active
            ? 'font-mono text-xs font-bold text-accent-foreground'
            : 'font-mono text-xs font-semibold text-foreground'
        }
      >
        {label}
      </Text>
    </Pressable>
  )
}

export function SwarmUiSwapTicket({
  flush = false,
  intent,
  mint,
  onClose,
  onSwitch,
  symbol,
}: {
  /** Drops the side padding and top rule, for a ticket placed inside a card body that already has its own. */
  flush?: boolean
  intent: SwapIntent
  mint: string
  onClose: () => void
  /** Swaps a buy for another way to buy: at a price, or a little at a time. Shown as pills in the header. */
  onSwitch?: (mode: BuyMode) => void
  symbol: string
}) {
  const botId = useContext(ThreadBot)
  const { foregroundColor, mutedColor } = useTheme()
  const box = useRef<ThreadView>(null)
  const {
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
    switchToMainnet,
  } = useSwapTicket({
    botId,
    initialAmount: intent.amountSol ? String(intent.amountSol) : undefined,
    initialPct: intent.sellPct,
    mint,
    side: intent.side,
    symbol,
  })

  useEffect(() => {
    // Opening a ticket low on the screen would leave its button out of sight; ask the thread to bring it up.
    revealInThread(box.current)
  }, [])

  const frame = flush ? 'gap-3 pt-1' : 'gap-3 px-4 pb-4 pt-3.5'
  const rule = flush ? undefined : { borderTopColor: TOKEN_HAIRLINE, borderTopWidth: 1 }

  if (swap.data) {
    return (
      <View className={frame} ref={box} style={rule}>
        <View className="flex-row items-center gap-2">
          <Ionicons color={UP} name="checkmark-circle" size={20} />
          <Text className="text-[15px] font-extrabold text-foreground">Swap sent</Text>
        </View>
        <Text className="text-xs leading-4 text-muted">
          Your wallet signed and submitted{' '}
          {selling ? `${sellPct}% of your ${symbol} → SOL` : `${amount} SOL → ${symbol}`}. It can take a few seconds to
          confirm.
        </Text>
        <Text className="font-mono text-[11px] text-muted" selectable>
          {short(swap.data, 10)}
        </Text>
        <View className="flex-row gap-2">
          <Pressable
            accessibilityRole="button"
            className="h-11 flex-1 items-center justify-center rounded-full bg-surface"
            onPress={() => void Linking.openURL(`https://solscan.io/tx/${swap.data}`)}
          >
            <Text className="text-sm font-bold text-foreground">View on Solscan</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            className="h-11 flex-1 items-center justify-center rounded-full bg-accent"
            onPress={onClose}
          >
            <Text className="text-sm font-bold text-accent-foreground">Done</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const waiting = !quote.data || swap.isPending

  return (
    <View className={frame} ref={box} style={rule}>
      <View className="flex-row items-center gap-2">
        <View className="flex-row items-center gap-2">
          <View
            className="h-7 w-7 items-center justify-center rounded-full"
            style={{ backgroundColor: selling ? DOWN_BG : UP_BG }}
          >
            <Ionicons color={selling ? DOWN : UP} name={selling ? 'arrow-up' : 'arrow-down'} size={15} />
          </View>
          <Text className="text-[15px] font-extrabold text-foreground">
            {selling ? 'Sell' : 'Buy'} {symbol}
          </Text>
        </View>
        <View className="flex-1" />
        {onSwitch && !selling ? <BuySwitches current="market" onSwitch={onSwitch} /> : null}
        <Pressable
          accessibilityLabel="Close swap"
          accessibilityRole="button"
          className="h-7 w-7 items-center justify-center rounded-full bg-surface"
          hitSlop={8}
          onPress={() => {
            haptic()
            onClose()
          }}
        >
          <Ionicons color={foregroundColor} name="close" size={15} />
        </Pressable>
      </View>

      {selling ? (
        <>
          <View className="justify-center rounded-2xl bg-surface px-3.5" style={{ minHeight: 46 }}>
            {!account ? (
              <Text className="text-xs text-muted">Connect your wallet to see how much {symbol} you hold.</Text>
            ) : held === null ? (
              <Text className="text-xs text-muted">Checking your {symbol} balance…</Text>
            ) : held === 0 ? (
              <Text className="text-xs text-red-600 dark:text-red-400">This wallet holds no {symbol}.</Text>
            ) : (
              <Text className="font-mono text-sm font-bold text-foreground">
                {fmtAmount((held * sellPct) / 100)}
                <Text className="font-mono text-xs font-medium text-muted">
                  {' '}
                  of {fmtAmount(held)} {symbol}
                </Text>
              </Text>
            )}
          </View>
          <View className="flex-row gap-2">
            {SWAP_SELL_PRESETS.map((preset) => (
              <Chip
                active={sellPct === preset}
                key={preset}
                label={preset === 100 ? 'All' : `${preset}%`}
                onPress={() => setSellPct(preset)}
              />
            ))}
          </View>
        </>
      ) : (
        <>
          <View className="flex-row items-center gap-2 rounded-2xl bg-surface px-3.5">
            <TextInput
              accessibilityLabel="Amount of SOL to spend"
              className="flex-1 py-2.5 font-mono text-xl font-bold text-foreground"
              keyboardType="decimal-pad"
              onChangeText={setAmount}
              placeholder="0.0"
              placeholderTextColor={mutedColor}
              style={{ minWidth: 0 }}
              value={amount}
            />
            <View className="items-end">
              <Text className="text-xs font-bold text-foreground">SOL</Text>
              {balance.data !== undefined ? (
                <Text className="font-mono text-[10px] text-muted">
                  Bal {fmtAmount(Number(balance.data) / LAMPORTS_PER_SOL)}
                </Text>
              ) : null}
            </View>
          </View>
          <View className="flex-row gap-2">
            {SWAP_PRESETS.map((preset) => (
              <Chip active={amount === preset} key={preset} label={preset} onPress={() => setAmount(preset)} />
            ))}
          </View>
        </>
      )}

      {/* A fixed height, so the ticket does not jump as quotes come and go. */}
      <View className="justify-center gap-1 rounded-2xl bg-surface px-3.5 py-2.5" style={{ minHeight: 62 }}>
        {inAmount === null ? (
          <Text className="text-xs text-muted">
            {selling
              ? account
                ? `Pick how much ${symbol} to sell to get a quote.`
                : 'The quote appears once your wallet is connected.'
              : 'Enter an amount of SOL to get a quote.'}
          </Text>
        ) : quote.isPending ? (
          <Text className="text-xs text-muted">Getting the best route…</Text>
        ) : quote.error ? (
          <Text className="text-xs text-red-600 dark:text-red-400" numberOfLines={2}>
            {formatError(quote.error)}
          </Text>
        ) : quote.data ? (
          <>
            <View className="flex-row items-baseline justify-between gap-3">
              <Text className="text-[11px] text-muted">You receive</Text>
              <Text className="flex-1 text-right font-mono text-[15px] font-bold text-foreground" numberOfLines={1}>
                {out === null ? '…' : `≈ ${fmtAmount(out)} ${outSymbol}`}
              </Text>
            </View>
            <View className="flex-row items-center justify-between gap-3">
              <Text className="flex-1 text-[11px] text-muted" numberOfLines={1}>
                Min {minOut === null ? '…' : fmtAmount(minOut)} · {quote.data.route.join(' → ') || 'Direct'}
              </Text>
              <Text
                className={
                  highImpact
                    ? 'font-mono text-[11px] font-bold text-red-600 dark:text-red-400'
                    : 'font-mono text-[11px] text-muted'
                }
              >
                Impact {quote.data.priceImpactPct.toFixed(2)}%
              </Text>
            </View>
          </>
        ) : null}
      </View>

      <View className="flex-row items-center justify-between">
        <Text className="text-[11px] text-muted">Max slippage</Text>
        <View className="flex-row gap-1.5">
          {SWAP_SLIPPAGE_OPTIONS.map((bps) => (
            <Pressable
              accessibilityLabel={`Max slippage ${bps / 100}%`}
              accessibilityRole="button"
              accessibilityState={{ selected: slippageBps === bps }}
              className="rounded-full px-2.5 py-1"
              key={bps}
              onPress={() => {
                haptic()
                setSlippageBps(bps)
              }}
              style={{ borderColor: slippageBps === bps ? foregroundColor : TOKEN_HAIRLINE, borderWidth: 1 }}
            >
              <Text className="font-mono text-[11px] font-semibold text-foreground">{bps / 100}%</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {highImpact ? (
        <Text className="text-xs leading-4 text-red-600 dark:text-red-400">
          This trade moves the price by {quote.data?.priceImpactPct.toFixed(1)}%. The pool is thin for this size; try a
          smaller amount.
        </Text>
      ) : null}

      {swap.error ? (
        <Text className="text-xs leading-4 text-red-600 dark:text-red-400">{formatError(swap.error)}</Text>
      ) : null}

      {!onMainnet ? (
        <>
          <Text className="text-xs leading-4 text-muted">
            The app is on {cluster.label}. Swaps happen on Mainnet; switching may ask you to reconnect your wallet.
          </Text>
          <Pressable
            accessibilityRole="button"
            className="h-11 items-center justify-center rounded-full bg-accent"
            onPress={switchToMainnet}
          >
            <Text className="text-sm font-bold text-accent-foreground">Switch to Mainnet</Text>
          </Pressable>
        </>
      ) : !account ? (
        <WalletUiConnectButton connect={connect} size="lg">
          Connect wallet to swap
        </WalletUiConnectButton>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: waiting }}
          className="h-11 items-center justify-center rounded-full bg-accent"
          disabled={waiting}
          onPress={() => {
            haptic()
            swap.mutate()
          }}
          style={{ opacity: waiting ? 0.5 : 1 }}
        >
          <Text className="text-sm font-bold text-accent-foreground">
            {swap.isPending ? 'Waiting for your wallet…' : 'Review in wallet'}
          </Text>
        </Pressable>
      )}

      <Text className="text-center text-[10px] leading-4 text-muted">
        Routed by Jupiter. Nothing is sent until you approve it in your wallet. Not financial advice.
      </Text>
    </View>
  )
}
