// A limit buy set by hand, inside the chat: drag the line to the price it should buy at, say how much to spend,
// and sign one deposit. Jupiter fills it later, even with the app closed. The ticket moves nothing itself; the
// wallet shows the deposit and the user approves or rejects it there.

import { useContext, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { fmtAmount, fmtPrice, fmtUsd } from '@/features/swarm/data-access/format'
import { ORDER_INPUTS, type OrderDraft, parseOrderDraft } from '@/features/swarm/data-access/swarm-types'
import { describeOrder, usePlaceOrder } from '@/features/swarm/data-access/use-place-order'
import {
  MAX_ORDER_USD,
  MIN_ORDER_USD,
  OptionRow,
  OrderButton,
  OrderPlaced,
  plain,
  SpendField,
  SummaryRow,
  useSpend,
} from '@/features/swarm/ui/swarm-ui-order-parts'
import {
  type BuyMode,
  BuySwitches,
  PickerHeader,
  pickerFrame,
  UP,
  UP_BG,
} from '@/features/swarm/ui/swarm-ui-picker-parts'
import { PriceLevelControl, usePriceLevel } from '@/features/swarm/ui/swarm-ui-price-level'
import { revealInThread, ThreadBot, type ThreadView } from '@/features/swarm/ui/swarm-ui-thread'
import { formatError } from '@/features/wallet/util/format-error'

const EXPIRY_DAYS = [1, 7, 30]
/** Mostly dips, one breakout: a limit buy is usually set under the current price. */
const LEVEL_PRESETS = [-25, -15, -10, -5, 5]
/** Closer to the current price than this, in percent, and the order would fill at once: that is a swap. */
const TOO_CLOSE_PCT = 0.2
/** A buy is green on both sides of the current price: the tinted zone is where it buys. */
const BUY_TONES = { above: UP, aboveBg: UP_BG, below: UP, belowBg: UP_BG }

export function SwarmUiLimitTicket({
  flush = false,
  mint,
  onClose,
  onDragChange,
  onPlaced,
  onSwitch,
  order,
  pool,
  priceUsd,
  suggestions,
  symbol,
}: {
  /** Drops the side padding and top rule, for a ticket placed inside a card body that already has its own. */
  flush?: boolean
  mint: string
  onClose: () => void
  /** Told while a finger drags the line on the chart, so the thread can stop scrolling under it. */
  onDragChange?: (dragging: boolean) => void
  /** Told once the wallet has signed the deposit and Jupiter has the order, with a line describing it. */
  onPlaced?: (summary: string) => void
  /** Swaps this ticket for another way to buy: at market, or a little at a time. Shown as pills in the header. */
  onSwitch?: (mode: BuyMode) => void
  /** An order the bot prepared. Its price, amount and expiry are where the ticket starts. */
  order?: OrderDraft
  pool?: string
  /** The price the card already shows, so the ticket has a level on its first frame. */
  priceUsd?: number
  /** Prices the bot offered when it asked where to buy. */
  suggestions?: number[]
  symbol: string
}) {
  const botId = useContext(ThreadBot)
  const box = useRef<ThreadView>(null)
  const [days, setDays] = useState(order?.expiresDays ?? 30)
  const wallet = usePlaceOrder(botId)
  const { place } = wallet
  const spend = useSpend(order ? { amount: order.inputAmount, pay: order.inputSymbol } : undefined)
  const control = usePriceLevel({
    level: order?.triggerPriceUsd,
    mint,
    pool,
    priceUsd,
    startBelow: true,
    suggestions,
    symbol,
  })
  const { above, level, name, now, pct, touched } = control
  const { amount, pay, usd } = spend
  const frame = pickerFrame(flush)

  useEffect(() => {
    revealInThread(box.current)
  }, [])

  const draft = parseOrderDraft({
    expiresDays: days,
    inputAmount: amount,
    inputMint: ORDER_INPUTS[pay].mint,
    inputSymbol: pay,
    kind: 'limit',
    outputMint: mint,
    outputSymbol: name.slice(0, 16),
    triggerCondition: above ? 'above' : 'below',
    triggerPriceUsd: level,
    usdValue: Math.round(usd * 100) / 100,
  })

  // The bot's level, left untouched, that the price has since crossed: placing it now would be a different order.
  const passed = Boolean(order && !touched && now && (order.triggerCondition === 'above') !== above)
  const problem = !now
    ? null
    : passed
      ? `${name} has already ${order?.triggerCondition === 'above' ? 'risen above' : 'dropped below'} ${fmtPrice(level)}. Move the line to a new level.`
      : Math.abs(pct) < TOO_CLOSE_PCT
        ? 'That is the current price, so it would fill right away. Move the line, or buy at market instead.'
        : !spend.price
          ? spend.priceError
          : amount <= 0
            ? 'Enter how much to spend.'
            : usd < MIN_ORDER_USD
              ? `Jupiter needs at least $${MIN_ORDER_USD} per order. This is ${fmtUsd(usd)}.`
              : usd > MAX_ORDER_USD
                ? `One order goes up to $${MAX_ORDER_USD.toLocaleString('en-US')} here.`
                : !draft
                  ? `${name} cannot be bought with ${pay} here. Pay with something else.`
                  : null
  const ready = Boolean(draft && now && spend.price && !problem)

  if (place.data && place.variables) {
    return (
      <View className={frame.className} ref={box} style={frame.style}>
        <OrderPlaced onClose={onClose} order={place.variables} title="Order placed" />
      </View>
    )
  }

  return (
    <View className={frame.className} ref={box} style={frame.style}>
      <PickerHeader
        closeLabel="Close limit order"
        icon="pricetag"
        onClose={onClose}
        right={onSwitch ? <BuySwitches current="limit" onSwitch={onSwitch} /> : undefined}
        tint={UP}
        tintBg={UP_BG}
        title={`Limit buy ${name}`}
      />

      <PriceLevelControl
        caption={above ? 'Buy when it rises above' : 'Buy when it drops below'}
        control={control}
        noun="limit"
        onDragChange={onDragChange}
        presets={LEVEL_PRESETS}
        tones={BUY_TONES}
      />

      <SpendField label={`Amount of ${pay} to spend`} spend={spend} />

      {/* A fixed height, so the ticket does not jump as the numbers change. */}
      <View className="justify-center gap-1 rounded-2xl bg-surface px-3.5 py-2.5" style={{ minHeight: 62 }}>
        <SummaryRow
          label="You deposit"
          value={amount > 0 ? `${plain(amount)} ${pay}${spend.price ? ` · ${fmtUsd(usd)}` : ''}` : '…'}
        />
        <SummaryRow
          label="You get about"
          value={usd > 0 && level > 0 ? `${fmtAmount(usd / level)} ${name} at ${fmtPrice(level)}` : '…'}
        />
      </View>

      <OptionRow
        describe={(option) => {
          const text = `${option} ${option === 1 ? 'day' : 'days'}`
          return { label: text, spoken: `Order ends after ${text}` }
        }}
        label="Give up after"
        onChoose={setDays}
        options={EXPIRY_DAYS}
        value={days}
      />

      {problem ? <Text className="text-xs leading-4 text-red-600 dark:text-red-400">{problem}</Text> : null}
      {place.error ? (
        <Text className="text-xs leading-4 text-red-600 dark:text-red-400">{formatError(place.error)}</Text>
      ) : null}

      <OrderButton
        connectLabel="Connect wallet to place it"
        label={now ? 'Sign and place order' : 'Loading price…'}
        onPress={() => {
          if (draft) place.mutate(draft, { onSuccess: () => onPlaced?.(describeOrder(draft)) })
        }}
        ready={ready}
        wallet={wallet}
      />

      <Text className="text-center text-[10px] leading-4 text-muted">
        One deposit into your own Jupiter vault, which you approve in your wallet. Jupiter buys when the price is
        reached and refunds what is unfilled when the order ends or you cancel. The price you get is not guaranteed.
      </Text>
    </View>
  )
}
