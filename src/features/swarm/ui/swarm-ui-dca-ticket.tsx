// A DCA set by hand, inside the chat: how much each buy spends, how often, and how many buys. The schedule is a
// staircase of what will have been spent after each buy; drag its end to add or drop buys. One deposit is signed
// in the wallet and Jupiter does the buying from there. The ticket moves nothing itself.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSharedValue } from 'react-native-reanimated'
import Svg, { Line } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { getTokenDetail } from '@/features/swarm/data-access/coingecko'
import { fmtAmount, fmtUsd } from '@/features/swarm/data-access/format'
import { API_URL } from '@/features/swarm/data-access/swarm-store'
import { ORDER_INPUTS, type OrderDraft, parseOrderDraft } from '@/features/swarm/data-access/swarm-types'
import { describeOrder, every, usePlaceOrder } from '@/features/swarm/data-access/use-place-order'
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
  clamp,
  PickerChips,
  PickerHeader,
  pickerFrame,
  SliderLabels,
  SliderTrack,
  UP,
  UP_BG,
} from '@/features/swarm/ui/swarm-ui-picker-parts'
import { revealInThread, ThreadBot, type ThreadView } from '@/features/swarm/ui/swarm-ui-thread'
import { formatError } from '@/features/wallet/util/format-error'

/** Jupiter and the app both take 2 to 100 buys in one DCA. */
const MIN_ROUNDS = 2
const MAX_ROUNDS = 100
/** The slider is logarithmic, so the handful of buys most plans use get most of its length. */
const SLIDER_SPAN = Math.log(MAX_ROUNDS / MIN_ROUNDS)
const SLIDER_MIDDLE = Math.round(Math.sqrt(MIN_ROUNDS * MAX_ROUNDS))
const ROUND_PRESETS = [4, 7, 12, 30]
const HOUR = 3600
const INTERVALS = [HOUR, 4 * HOUR, 24 * HOUR, 168 * HOUR]
const INTERVAL_LABEL: Record<number, string> = {
  [HOUR]: 'Hour',
  [4 * HOUR]: '4 hours',
  [24 * HOUR]: 'Day',
  [168 * HOUR]: 'Week',
}
const GRAPH_H = 112
const PAD_TOP = 30
const PAD_BOTTOM = 6
const PLOT_H = GRAPH_H - PAD_TOP - PAD_BOTTOM
/** How wide the strip around the end line is that takes a drag. */
const GRIP_W = 48

/** How long something takes, roughly, as someone would say it: 7 days, 3 weeks, 6 hours. */
function span(seconds: number) {
  const say = (value: number, unit: string) => {
    const rounded = Number(value.toFixed(value < 10 ? 1 : 0))
    return `${rounded} ${unit}${rounded === 1 ? '' : 's'}`
  }
  const hours = seconds / HOUR
  if (hours < 1) return say(seconds / 60, 'minute')
  if (hours < 48) return say(hours, 'hour')
  const days = hours / 24
  if (days < 21) return say(days, 'day')
  if (days < 84) return say(days / 7, 'week')
  if (days < 730) return say(days / 30.4, 'month')
  return say(days / 365, 'year')
}

export function SwarmUiDcaTicket({
  flush = false,
  mint,
  onClose,
  onDragChange,
  onPlaced,
  onSwitch,
  order,
  start,
  symbol,
}: {
  /** Drops the side padding and top rule, for a ticket placed inside a card body that already has its own. */
  flush?: boolean
  mint: string
  onClose: () => void
  /** Told while a finger drags the end of the schedule, so the thread can stop scrolling under it. */
  onDragChange?: (dragging: boolean) => void
  /** Told once the wallet has signed the deposit and Jupiter has the order, with a line describing it. */
  onPlaced?: (summary: string) => void
  /** Swaps this ticket for another way to buy: at market, or at a price. Shown as pills in the header. */
  onSwitch?: (mode: BuyMode) => void
  /** A DCA the bot prepared. Its amount, pace and number of buys are where the ticket starts. */
  order?: OrderDraft
  /** What the bot offered when it asked how to set the DCA up. */
  start?: { intervalSeconds?: number; rounds?: number; usd?: number }
  symbol: string
}) {
  const botId = useContext(ThreadBot)
  const { mutedColor } = useTheme()
  const box = useRef<ThreadView>(null)
  const wallet = usePlaceOrder(botId)
  const { place } = wallet
  // The ticket works in what one buy spends; the order itself carries the total.
  const spend = useSpend(
    order ? { amount: order.inputAmount / (order.rounds ?? 1), pay: order.inputSymbol } : undefined,
    start?.usd,
  )
  const [interval, setInterval] = useState(order?.intervalSeconds ?? start?.intervalSeconds ?? 24 * HOUR)
  // Unset until the user picks: until then it is the bot's number of buys, or a week's worth.
  const [picked, setPicked] = useState<number | null>(null)
  // How many buys the graph has room for. While its end is dragged this holds still, so the bars stay put under
  // the finger; let go, or use the slider, and the graph refits around the new number.
  const [pinned, setPinned] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const [trackW, setTrackW] = useState(0)
  const live = useSharedValue({ axis: 1, rounds: 0, trackW: 0, width: 0 })
  const dragStart = useSharedValue(0)
  const frame = pickerFrame(flush)

  useEffect(() => {
    revealInThread(box.current)
  }, [])

  const detail = useQuery({
    queryFn: () => getTokenDetail(API_URL, mint),
    queryKey: ['token-detail', mint],
    staleTime: 25_000,
  })
  const name = detail.data?.symbol || symbol
  const now = detail.data?.priceUsd ?? 0

  const rounds = clamp(Math.round(picked ?? order?.rounds ?? start?.rounds ?? 7), MIN_ROUNDS, MAX_ROUNDS)
  const axis = pinned ?? clamp(Math.ceil(rounds * 1.5), 8, MAX_ROUNDS)
  const { amount, pay, usd } = spend
  const totalUsd = usd * rounds
  const total = Number((amount * rounds).toFixed(ORDER_INPUTS[pay].decimals))
  const sliderT = Math.log(rounds / MIN_ROUNDS) / SLIDER_SPAN
  const slot = width / axis
  const endX = clamp(rounds * slot, 0, width)

  useEffect(() => {
    live.set({ axis, rounds, trackW, width })
  })

  /** A number of buys picked on the graph: its scale stays where it was. */
  const applyGraph = useCallback((value: number, scale: number) => {
    setPinned(scale)
    setPicked(clamp(Math.round(value), MIN_ROUNDS, scale))
  }, [])

  /** A number of buys picked on the slider or a preset: the graph refits around it. */
  const applyRounds = useCallback((value: number) => {
    setPinned(null)
    setPicked(clamp(Math.round(value), MIN_ROUNDS, MAX_ROUNDS))
  }, [])

  const startDrag = useCallback(() => {
    haptic(5)
    onDragChange?.(true)
  }, [onDragChange])

  const endDrag = useCallback(() => {
    onDragChange?.(false)
    // An end left at the edge of the graph gets room past it for the next drag.
    setPinned(null)
  }, [onDragChange])

  const gestures = useMemo(() => {
    // Tap anywhere on the schedule to end it there; drag its end to add or drop buys.
    const graphTap = Gesture.Tap().onEnd((event) => {
      const { axis: scale, width: wide } = live.get()
      if (wide > 0) scheduleOnRN(applyGraph, (event.x / wide) * scale, scale)
    })
    const endDragging = Gesture.Pan()
      .activeOffsetX([-3, 3])
      .failOffsetY([-18, 18])
      .onStart(() => {
        dragStart.set(live.get().rounds)
        scheduleOnRN(startDrag)
      })
      .onUpdate((event) => {
        const { axis: scale, width: wide } = live.get()
        if (wide > 0) scheduleOnRN(applyGraph, dragStart.get() + (event.translationX / wide) * scale, scale)
      })
      .onFinalize(() => {
        scheduleOnRN(endDrag)
      })

    const pickOnSlider = (t: number) => {
      'worklet'
      scheduleOnRN(applyRounds, MIN_ROUNDS * Math.exp(Math.min(1, Math.max(0, t)) * SLIDER_SPAN))
    }
    const sliderDrag = Gesture.Pan()
      .activeOffsetX([-3, 3])
      .failOffsetY([-18, 18])
      .onStart(() => {
        dragStart.set(Math.log(live.get().rounds / MIN_ROUNDS) / SLIDER_SPAN)
      })
      .onUpdate((event) => {
        const track = live.get().trackW
        if (track > 0) pickOnSlider(dragStart.get() + event.translationX / track)
      })
    const sliderTap = Gesture.Tap().onEnd((event) => {
      const track = live.get().trackW
      if (track > 0) pickOnSlider(event.x / track)
    })

    return { endDragging, graphTap, slider: Gesture.Exclusive(sliderDrag, sliderTap) }
  }, [applyGraph, applyRounds, dragStart, endDrag, live, startDrag])

  const draft = parseOrderDraft({
    inputAmount: total,
    inputMint: ORDER_INPUTS[pay].mint,
    inputSymbol: pay,
    intervalSeconds: interval,
    kind: 'dca',
    outputMint: mint,
    outputSymbol: name.slice(0, 16),
    rounds,
    usdValue: Math.round(totalUsd * 100) / 100,
  })

  const problem = !spend.price
    ? spend.priceError
    : amount <= 0
      ? 'Enter how much each buy spends.'
      : usd < MIN_ORDER_USD
        ? `Jupiter needs at least $${MIN_ORDER_USD} a buy. This is ${fmtUsd(usd)}.`
        : totalUsd > MAX_ORDER_USD
          ? `One order goes up to $${MAX_ORDER_USD.toLocaleString('en-US')} here. This adds up to ${fmtUsd(totalUsd)}.`
          : !draft
            ? `${name} cannot be bought with ${pay} here. Pay with something else.`
            : null
  const ready = Boolean(draft && spend.price && !problem)

  if (place.data && place.variables) {
    return (
      <View className={frame.className} ref={box} style={frame.style}>
        <OrderPlaced onClose={onClose} order={place.variables} title="DCA started" />
      </View>
    )
  }

  const pace = every(interval)
  const plan = `${spend.price ? fmtUsd(usd) : '…'} × ${rounds}`
  // The bot's own pace gets a pill too when it is not one of the usual four.
  const paces = INTERVALS.includes(interval) ? INTERVALS : [...INTERVALS, interval].sort((a, b) => a - b)
  const barW = clamp(slot * 0.68, 1.5, 22)

  return (
    <View
      className={frame.className}
      onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width) - (flush ? 0 : 32))}
      ref={box}
      style={frame.style}
    >
      <PickerHeader
        closeLabel="Close DCA"
        icon="repeat"
        onClose={onClose}
        right={onSwitch ? <BuySwitches current="dca" onSwitch={onSwitch} /> : undefined}
        tint={UP}
        tintBg={UP_BG}
        title={`DCA into ${name}`}
      />

      {/* The plan, said plainly. */}
      <View className="flex-row items-end justify-between">
        <View className="flex-1">
          <Text className="text-[11px] text-muted">Buy every {pace}</Text>
          {/* A long plan ("$150.00 × 100") drops a size, so it never runs into the total beside it. */}
          <Text
            className="font-mono font-bold text-foreground"
            numberOfLines={1}
            style={{ fontSize: plan.length > 11 ? 19 : 24, lineHeight: 32 }}
          >
            {plan}
          </Text>
        </View>
        <View className="items-end gap-1" style={{ flexShrink: 0 }}>
          <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: UP_BG }}>
            <Text className="font-mono text-xs font-bold" style={{ color: UP }}>
              {spend.price ? `${fmtUsd(totalUsd)} in all` : '…'}
            </Text>
          </View>
          <Text className="font-mono text-[10px] text-muted">over about {span(rounds * interval)}</Text>
        </View>
      </View>

      {/* The schedule: one bar a buy, each as tall as what has been spent by then. Its end is the thing to drag. */}
      {width > 0 ? (
        <GestureDetector gesture={gestures.graphTap}>
          <View
            accessibilityLabel={`Schedule of ${rounds} buys. Tap or drag its end to change how many.`}
            className="overflow-hidden rounded-2xl bg-surface"
            style={{ height: GRAPH_H, width }}
          >
            {Array.from({ length: axis }, (_, index) => {
              const planned = index < rounds
              return (
                <View
                  key={index}
                  style={{
                    backgroundColor: planned ? UP : mutedColor,
                    borderTopLeftRadius: 2,
                    borderTopRightRadius: 2,
                    bottom: PAD_BOTTOM,
                    height: Math.max(2, ((index + 1) / axis) * PLOT_H),
                    left: slot * index + (slot - barW) / 2,
                    opacity: planned ? 0.85 : 0.22,
                    position: 'absolute',
                    width: barW,
                  }}
                />
              )
            })}

            <Svg height={GRAPH_H} pointerEvents="none" style={{ left: 0, position: 'absolute', top: 0 }} width={width}>
              <Line stroke={UP} strokeDasharray="6 4" strokeWidth={1.6} x1={endX} x2={endX} y1={0} y2={GRAPH_H} />
            </Svg>

            {/* The handle: a strip around the end line, with the number of buys at its top. */}
            <GestureDetector gesture={gestures.endDragging}>
              <View
                accessibilityHint="Drag right for more buys, left for fewer"
                accessibilityLabel="Last buy"
                className="absolute bottom-0 top-0 items-center"
                style={{ left: endX - GRIP_W / 2, paddingTop: 5, width: GRIP_W }}
              >
                <View
                  className="flex-row items-center gap-1 rounded-full px-2 py-1"
                  style={{
                    backgroundColor: UP,
                    // The tag stays whole at either edge of the graph.
                    transform: [{ translateX: clamp(0, 34 - endX, width - 34 - endX) }],
                  }}
                >
                  <Ionicons color="#fff" name="swap-horizontal" size={11} />
                  <Text className="font-mono text-[11px] font-bold text-white">{rounds}</Text>
                </View>
              </View>
            </GestureDetector>
          </View>
        </GestureDetector>
      ) : (
        <View style={{ height: GRAPH_H }} />
      )}

      {/* The slider: how many buys, across everything Jupiter takes. */}
      <GestureDetector gesture={gestures.slider}>
        <View
          accessibilityHint="Slide left for fewer buys, right for more"
          accessibilityLabel={`Number of buys, ${rounds}`}
          accessibilityRole="adjustable"
          className="justify-center"
          onLayout={(event) => setTrackW(event.nativeEvent.layout.width)}
          style={{ height: 34 }}
        >
          <SliderTrack t={sliderT} tone={UP} width={trackW} />
        </View>
      </GestureDetector>
      <SliderLabels labels={[`${MIN_ROUNDS} buys`, String(SLIDER_MIDDLE), `${MAX_ROUNDS} buys`]} />

      <PickerChips
        chips={ROUND_PRESETS.map((value) => ({
          active: rounds === value,
          label: `${value} buys`,
          onPress: () => applyRounds(value),
        }))}
      />

      <OptionRow
        describe={(option) => {
          const text = INTERVAL_LABEL[option] ?? every(option)
          return { label: text, spoken: `Buy every ${text.toLowerCase()}` }
        }}
        label="Every"
        onChoose={setInterval}
        options={paces}
        value={interval}
      />

      <SpendField label={`Amount of ${pay} each buy spends`} spend={spend} />

      {/* A fixed height, so the ticket does not jump as the numbers change. */}
      <View className="justify-center gap-1 rounded-2xl bg-surface px-3.5 py-2.5" style={{ minHeight: 84 }}>
        <SummaryRow
          label="Each buy"
          value={amount > 0 ? `${plain(amount)} ${pay}${spend.price ? ` · ${fmtUsd(usd)}` : ''}` : '…'}
        />
        <SummaryRow
          label="You deposit"
          value={amount > 0 ? `${plain(total)} ${pay}${spend.price ? ` · ${fmtUsd(totalUsd)}` : ''}` : '…'}
        />
        <SummaryRow
          label="At today's price"
          value={totalUsd > 0 && now > 0 ? `about ${fmtAmount(totalUsd / now)} ${name}` : '…'}
        />
      </View>

      {problem ? <Text className="text-xs leading-4 text-red-600 dark:text-red-400">{problem}</Text> : null}
      {place.error ? (
        <Text className="text-xs leading-4 text-red-600 dark:text-red-400">{formatError(place.error)}</Text>
      ) : null}

      <OrderButton
        connectLabel="Connect wallet to start it"
        label={spend.price ? 'Sign and start DCA' : 'Loading price…'}
        onPress={() => {
          if (draft) place.mutate(draft, { onSuccess: () => onPlaced?.(describeOrder(draft)) })
        }}
        ready={ready}
        wallet={wallet}
      />

      <Text className="text-center text-[10px] leading-4 text-muted">
        One deposit of the whole amount into your own Jupiter vault, which you approve in your wallet. Jupiter makes
        each buy at the price then, and refunds what is unspent if you cancel. Prices are not guaranteed.
      </Text>
    </View>
  )
}
