// What the in-chat order tickets share: how much to spend and with what, the small option pills, the button that
// walks through network, wallet and signing, and the note once an order is placed.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, View } from 'react-native'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text, TextInput } from '@/features/shell/ui/text'
import { getTokenPrices } from '@/features/swarm/data-access/coingecko'
import { SOL_MINT } from '@/features/swarm/data-access/jupiter'
import { API_URL } from '@/features/swarm/data-access/swarm-store'
import type { OrderDraft } from '@/features/swarm/data-access/swarm-types'
import { describeOrder, type usePlaceOrder } from '@/features/swarm/data-access/use-place-order'
import { PickerChips, UP } from '@/features/swarm/ui/swarm-ui-picker-parts'
import { TOKEN_HAIRLINE } from '@/features/swarm/ui/swarm-ui-token-detail'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'

export type Pay = OrderDraft['inputSymbol']
const PAY: Pay[] = ['SOL', 'USDC', 'USDT']
/** How much to spend, as dollar amounts: the same chips whatever the order is paid with. */
const SPEND_USD = [15, 25, 50, 100]
/** Jupiter takes orders, and each round of a DCA, from $10; the app allows up to this much in one order. */
export const MIN_ORDER_USD = 10
export const MAX_ORDER_USD = 10_000

/** An amount of the paying token worth `usd`, rounded up so it does not slip under the dollar figure. */
function amountFor(usd: number, pay: Pay, price: number) {
  if (!(price > 0)) return ''
  return pay === 'SOL' ? String(Math.ceil((usd / price) * 1000) / 1000) : String(Math.ceil((usd / price) * 100) / 100)
}

/** An amount as someone would write it: 0.1, 1.25, 1,250. No padding zeros. */
export function plain(value: number) {
  return Number(value.toPrecision(4)).toLocaleString('en-US', { maximumFractionDigits: 6 })
}

/**
 * What an order spends: the paying token and an amount of it. `initial` is what the bot prepared; without it the
 * amount starts at `startUsd` dollars' worth, enough to clear Jupiter's minimum whatever it is paid with.
 */
export function useSpend(initial?: { amount: number; pay: Pay }, startUsd = 25) {
  const [pay, setPay] = useState<Pay>(initial?.pay ?? 'SOL')
  // Unset until the user types or taps an amount: until then it is the bot's, or the default.
  const [typed, setTyped] = useState<string | null>(initial ? String(Number(initial.amount.toPrecision(8))) : null)
  const sol = useQuery({
    queryFn: async () => (await getTokenPrices(API_URL, [SOL_MINT]))[SOL_MINT] ?? 0,
    queryKey: ['sol-price'],
    staleTime: 60_000,
  })
  const price = pay === 'SOL' ? (sol.data ?? 0) : 1
  const text = typed ?? amountFor(startUsd, pay, price)
  const amount = Number(text.replace(',', '.')) || 0
  const usd = amount * price

  function choosePay(next: Pay) {
    haptic()
    // The dollar amount stays; only what it is paid with changes. Whole cents first, so $25 of SOL becomes
    // 25 USDC and not 25.01.
    const nextPrice = next === 'SOL' ? (sol.data ?? 0) : 1
    if (typed !== null && usd > 0 && nextPrice > 0) setTyped(amountFor(Math.round(usd * 100) / 100, next, nextPrice))
    setPay(next)
  }

  return {
    amount,
    choosePay,
    pay,
    price,
    /** Why the paying token has no price, once it is clear it will not get one. */
    priceError: price > 0 || !sol.isError ? null : 'Could not get the SOL price. Pay with USDC or USDT instead.',
    setText: setTyped,
    text,
    usd,
  }
}

export type Spend = ReturnType<typeof useSpend>

/** The amount to type, the token it is paid with, and dollar amounts to tap. */
export function SpendField({ label, spend }: { label: string; spend: Spend }) {
  const { foregroundColor, mutedColor } = useTheme()
  const { choosePay, pay, price, setText, text } = spend
  return (
    <>
      <View className="flex-row items-center gap-2 rounded-2xl bg-surface px-3.5">
        <TextInput
          accessibilityLabel={label}
          className="flex-1 py-2.5 font-mono text-xl font-bold text-foreground"
          keyboardType="decimal-pad"
          onChangeText={setText}
          placeholder="0.0"
          placeholderTextColor={mutedColor}
          style={{ minWidth: 0 }}
          value={text}
        />
        <View className="flex-row gap-1">
          {PAY.map((option) => (
            <Pressable
              accessibilityLabel={`Pay with ${option}`}
              accessibilityRole="button"
              accessibilityState={{ selected: pay === option }}
              className="rounded-full px-2.5 py-1"
              key={option}
              onPress={() => choosePay(option)}
              style={{ borderColor: pay === option ? foregroundColor : TOKEN_HAIRLINE, borderWidth: 1 }}
            >
              <Text className="font-mono text-[11px] font-semibold text-foreground">{option}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <PickerChips
        chips={SPEND_USD.map((value) => {
          const worth = amountFor(value, pay, price)
          return {
            active: worth !== '' && text === worth,
            label: `$${value}`,
            onPress: () => {
              if (worth) setText(worth)
            },
          }
        })}
      />
    </>
  )
}

/** One setting with a few fixed choices, on one line: the label on the left, small pills on the right. */
export function OptionRow<T extends number | string>({
  describe,
  label,
  onChoose,
  options,
  value,
}: {
  /** What a choice is called, for the pill and for screen readers. */
  describe: (option: T) => { label: string; spoken: string }
  label: string
  onChoose: (option: T) => void
  options: T[]
  value: T
}) {
  const { foregroundColor } = useTheme()
  return (
    <View className="flex-row items-center justify-between gap-2">
      <Text className="text-[11px] text-muted">{label}</Text>
      <View className="flex-row gap-1.5">
        {options.map((option) => {
          const said = describe(option)
          return (
            <Pressable
              accessibilityLabel={said.spoken}
              accessibilityRole="button"
              accessibilityState={{ selected: value === option }}
              className="rounded-full px-2.5 py-1"
              key={String(option)}
              onPress={() => {
                haptic()
                onChoose(option)
              }}
              style={{ borderColor: value === option ? foregroundColor : TOKEN_HAIRLINE, borderWidth: 1 }}
            >
              <Text className="font-mono text-[11px] font-semibold text-foreground">{said.label}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

/** One line of a ticket's summary: what it is on the left, the figure on the right. */
export function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text className="text-[11px] text-muted">{label}</Text>
      <Text className="flex-1 text-right font-mono text-[13px] font-bold text-foreground" numberOfLines={1}>
        {value}
      </Text>
    </View>
  )
}

/**
 * The last button of an order ticket. It asks for Mainnet, then for a wallet, and only then offers to sign; the
 * wallet shows the deposit and the user approves or rejects it there.
 */
export function OrderButton({
  connectLabel,
  label,
  onPress,
  ready,
  wallet,
}: {
  connectLabel: string
  label: string
  onPress: () => void
  /** False while the order has a problem or its prices are still loading. */
  ready: boolean
  wallet: ReturnType<typeof usePlaceOrder>
}) {
  const { account, cluster, connect, onMainnet, place, switchToMainnet } = wallet
  if (!onMainnet) {
    return (
      <>
        <Text className="text-xs leading-4 text-muted">
          The app is on {cluster.label}. Orders run on Mainnet; switching may ask you to reconnect your wallet.
        </Text>
        <Pressable
          accessibilityRole="button"
          className="h-11 items-center justify-center rounded-full bg-accent"
          onPress={switchToMainnet}
        >
          <Text className="text-sm font-bold text-accent-foreground">Switch to Mainnet</Text>
        </Pressable>
      </>
    )
  }
  if (!account) {
    return (
      <WalletUiConnectButton connect={connect} size="lg">
        {connectLabel}
      </WalletUiConnectButton>
    )
  }
  const waiting = !ready || place.isPending
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: waiting }}
      className="h-11 items-center justify-center rounded-full bg-accent"
      disabled={waiting}
      onPress={() => {
        haptic()
        onPress()
      }}
      style={{ opacity: waiting ? 0.5 : 1 }}
    >
      <Text className="text-sm font-bold text-accent-foreground">
        {place.isPending ? 'Waiting for your wallet…' : label}
      </Text>
    </Pressable>
  )
}

/** What a ticket turns into once the wallet has signed the deposit and Jupiter has the order. */
export function OrderPlaced({ onClose, order, title }: { onClose: () => void; order: OrderDraft; title: string }) {
  return (
    <>
      <View className="flex-row items-center gap-2">
        <Ionicons color={UP} name="checkmark-circle" size={20} />
        <Text className="text-[15px] font-extrabold text-foreground">{title}</Text>
      </View>
      <Text className="text-xs leading-4 text-muted">
        {describeOrder(order)}. Jupiter fills it from your vault, even while the app is closed, and sends the{' '}
        {order.outputSymbol} to your wallet.
      </Text>
      <View className="flex-row gap-2">
        <Pressable
          accessibilityRole="button"
          className="h-11 flex-1 items-center justify-center rounded-full bg-surface"
          onPress={() => router.push('/orders')}
        >
          <Text className="text-sm font-bold text-foreground">Your orders</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          className="h-11 flex-1 items-center justify-center rounded-full bg-accent"
          onPress={onClose}
        >
          <Text className="text-sm font-bold text-accent-foreground">Done</Text>
        </Pressable>
      </View>
    </>
  )
}
