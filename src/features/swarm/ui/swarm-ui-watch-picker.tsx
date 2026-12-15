// Watching a wallet, set by hand: its recent moves as bars, a line across them to drag to the size worth an alert,
// a slider and presets, then one button turns the watch on. The bot is not asked "above how much?".

import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSharedValue } from 'react-native-reanimated'
import Svg, { Line } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { getTokenPrices } from '@/features/swarm/data-access/coingecko'
import { fmtUsd, short } from '@/features/swarm/data-access/format'
import { SOL_MINT } from '@/features/swarm/data-access/jupiter'
import { getSignatures, getWalletMove, type WalletMove } from '@/features/swarm/data-access/solana-rpc'
import { settings, turnOnRoutine } from '@/features/swarm/data-access/swarm-engine'
import { API_URL } from '@/features/swarm/data-access/swarm-store'
import type { BotRoutine, RoutineSpec } from '@/features/swarm/data-access/swarm-types'
import {
  BLUE,
  BLUE_BG,
  clamp,
  DOWN,
  PickerChips,
  PickerHeader,
  pickerFrame,
  SliderLabels,
  SliderTrack,
  UP,
} from '@/features/swarm/ui/swarm-ui-picker-parts'
import { revealInThread, ThreadBot, type ThreadView } from '@/features/swarm/ui/swarm-ui-thread'
import { TOKEN_HAIRLINE } from '@/features/swarm/ui/swarm-ui-token-detail'

/** What counts: any SOL move, or only swaps of one side. */
export type WatchMode = 'all' | 'both' | 'buy' | 'sell'
export type WatchUnit = 'SOL' | 'USD'

const MODES: { id: WatchMode; label: string }[] = [
  { id: 'all', label: 'All moves' },
  { id: 'both', label: 'Trades' },
  { id: 'buy', label: 'Buys' },
  { id: 'sell', label: 'Sells' },
]
/** The slider's two ends and its presets. Both scales are logarithmic: a wallet's moves span many sizes. */
const RANGE: Record<WatchUnit, { max: number; min: number; presets: number[] }> = {
  SOL: { max: 1000, min: 0.1, presets: [1, 5, 25, 100, 500] },
  USD: { max: 100_000, min: 10, presets: [100, 500, 1000, 5000, 25_000] },
}
/** How many of the wallet's latest moves the bars show. Each one is a full transaction read. */
const MOVES = 8
const BARS_H = 104
const PAD_TOP = 10
const PAD_BOTTOM = 8
const PLOT_H = BARS_H - PAD_TOP - PAD_BOTTOM
const WSOL = SOL_MINT

function fmtSize(value: number, unit: WatchUnit) {
  if (unit === 'USD') return value >= 1000 ? `$${Number((value / 1000).toPrecision(3))}K` : `$${value}`
  return `${value >= 1000 ? `${Number((value / 1000).toPrecision(3))}K` : value} SOL`
}

/** Two significant digits: 0.1, 1.5, 25, 480. Fine enough for a size, and it reads as a number someone chose. */
function tidy(value: number, unit: WatchUnit) {
  const { max, min } = RANGE[unit]
  return clamp(Number(value.toPrecision(2)), min, max)
}

/** The wallet's latest moves, oldest first. Whatever could be read; none when the RPC refuses. */
async function recentMoves(wallet: string) {
  const { rpcUrl } = await settings()
  const signatures = (await getSignatures(rpcUrl, wallet, MOVES + 4)).filter((item) => !item.err).slice(0, MOVES)
  const moves: WalletMove[] = []
  for (const item of signatures) {
    try {
      const move = await getWalletMove(rpcUrl, wallet, item.signature)
      if (move) moves.push(move)
    } catch {
      // A public RPC stops answering after a few of these; show what came back.
      break
    }
  }
  return moves.reverse()
}

/** Whether a move is the kind the watch is for. A swap changes a token balance and SOL in opposite directions. */
function counts(move: WalletMove, mode: WatchMode) {
  if (mode === 'all') return true
  const tokens = move.tokenDeltas.filter((delta) => delta.mint !== WSOL)
  const bought = tokens.some((delta) => delta.delta > 0) && (move.solDelta < 0 || tokens.some((d) => d.delta < 0))
  const sold = tokens.some((delta) => delta.delta < 0) && (move.solDelta > 0 || tokens.some((d) => d.delta > 0))
  return mode === 'buy' ? bought : mode === 'sell' ? sold : bought || sold
}

const VERB: Record<WatchMode, string> = { all: 'moves', both: 'buys or sells', buy: 'buys', sell: 'sells' }

export function SwarmUiWatchPicker({
  flush = false,
  min: proposed,
  mode: startMode = 'all',
  newOnly = false,
  onClose,
  onDragChange,
  onSet,
  suggestions = [],
  unit = 'SOL',
  wallet,
}: {
  /** Drops the side padding and top rule, for a picker placed inside a card body that already has its own. */
  flush?: boolean
  /** The size to start on, when the bot already proposed one. */
  min?: number
  mode?: WatchMode
  /** Only the first trade of each token, as the bot proposed it. Kept as is; the picker does not change it. */
  newOnly?: boolean
  onClose: () => void
  /** Told while a finger drags the line across the bars, so the thread can stop scrolling under it. */
  onDragChange?: (dragging: boolean) => void
  /** Told once the watch is on, with its title ("Wallet 7xKX…gAsU moves ≥ 5 SOL"). */
  onSet?: (title: string) => void
  /** Sizes the bot offered when it asked which one to use. */
  suggestions?: number[]
  /** A watch on trades can be sized in dollars; a watch on every move is always in SOL. */
  unit?: WatchUnit
  wallet: string
}) {
  const botId = useContext(ThreadBot)
  const { foregroundColor, isDark, mutedColor } = useTheme()
  const box = useRef<ThreadView>(null)
  const [mode, setMode] = useState<WatchMode>(unit === 'USD' && startMode === 'all' ? 'both' : startMode)
  const [picked, setPicked] = useState<number | null>(null)
  // The size the bars' scale was last fitted to. Dragging the line across the bars leaves it alone, so the scale
  // holds still under the finger; the slider and presets move it, so the bars shrink to keep a big size in view.
  const [fitted, setFitted] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const [trackW, setTrackW] = useState(0)
  const [done, setDone] = useState<string | null>(null)
  // What the gestures read, so they stay the same objects while a drag re-renders the picker every frame.
  const tNow = useSharedValue(0)
  const chartNow = useSharedValue({ fit: 0, span: 1, t: 0 })
  const trackWNow = useSharedValue(0)
  const dragStartT = useSharedValue(0)
  const frame = pickerFrame(flush)
  const { max, min, presets } = RANGE[unit]
  const span = Math.log(max / min)

  useEffect(() => {
    revealInThread(box.current)
  }, [])

  const moves = useQuery({
    queryFn: () => recentMoves(wallet),
    queryKey: ['wallet-moves', wallet],
    retry: false,
    staleTime: 60_000,
  })
  const sol = useQuery({
    queryFn: async () => (await getTokenPrices(API_URL, [SOL_MINT]))[SOL_MINT] ?? 0,
    queryKey: ['sol-price'],
    staleTime: 60_000,
  })
  const solPrice = sol.data ?? 0

  const firstSuggestion = suggestions.find((value) => value > 0)
  const start = proposed && proposed > 0 ? proposed : (firstSuggestion ?? presets[1])
  const size = picked ?? tidy(start, unit)
  /** Where a size sits on the slider, 0 to 1, between its two ends on a log scale. */
  const t = clamp(Math.log(Math.max(size, min) / min) / span, 0, 1)

  const bars = useMemo(
    () =>
      (moves.data ?? []).map((move) => {
        const moved = Math.abs(move.solDelta) * (unit === 'USD' ? solPrice : 1)
        return { fits: counts(move, mode), incoming: move.solDelta > 0, moved, signature: move.signature }
      }),
    [mode, moves.data, solPrice, unit],
  )
  const caught = bars.filter((bar) => bar.fits && bar.moved >= size).length

  // The bars get their own scale, from the slider's low end up to a little over the biggest thing on show, so a
  // wallet that only moves a few SOL still fills the graph.
  const biggest = Math.max(0, ...bars.map((bar) => bar.moved))
  const fit = fitted ?? size
  const chartTop = clamp(Math.max(biggest, fit) * 3, min * 30, max)
  const chartSpan = Math.log(chartTop / min)
  const toChartT = (value: number) => clamp(Math.log(Math.max(value, min) / min) / chartSpan, 0, 1)
  const chartT = toChartT(size)
  const lineY = PAD_TOP + (1 - chartT) * PLOT_H

  useEffect(() => {
    tNow.set(t)
    chartNow.set({ fit, span: chartSpan, t: chartT })
    trackWNow.set(trackW)
  })

  /** A size picked across the bars: their scale stays where it was, so it holds still under the finger. */
  const applySize = useCallback(
    (value: number, scale: number) => {
      setFitted(scale)
      setPicked(tidy(value, unit))
    },
    [unit],
  )

  /** A position on the slider, 0 to 1: the bars rescale to keep the size in view. */
  const applyT = useCallback(
    (next: number) => {
      const value = tidy(min * Math.exp(clamp(next, 0, 1) * span), unit)
      setFitted(value)
      setPicked(value)
    },
    [min, span, unit],
  )

  const startDrag = useCallback(() => {
    haptic(5)
    onDragChange?.(true)
  }, [onDragChange])

  const endDrag = useCallback(() => {
    onDragChange?.(false)
    // A line left at the top of the bars gets room above it for the next drag.
    setFitted(null)
  }, [onDragChange])

  const gestures = useMemo(() => {
    // Tap anywhere on the bars to put the line there; drag the line itself to move it.
    const pickOnBars = (chartPosition: number) => {
      'worklet'
      const at = Math.min(1, Math.max(0, chartPosition))
      const { fit: scale, span: chartSpanNow } = chartNow.get()
      scheduleOnRN(applySize, min * Math.exp(at * chartSpanNow), scale)
    }
    const barsTap = Gesture.Tap().onEnd((event) => {
      pickOnBars(1 - (event.y - PAD_TOP) / PLOT_H)
    })
    const lineDrag = Gesture.Pan()
      .activeOffsetY([-3, 3])
      .onStart(() => {
        dragStartT.set(chartNow.get().t)
        scheduleOnRN(startDrag)
      })
      .onUpdate((event) => {
        pickOnBars(dragStartT.get() - event.translationY / PLOT_H)
      })
      .onFinalize(() => {
        scheduleOnRN(endDrag)
      })

    const sliderDrag = Gesture.Pan()
      .activeOffsetX([-3, 3])
      .failOffsetY([-18, 18])
      .onStart(() => {
        dragStartT.set(tNow.get())
      })
      .onUpdate((event) => {
        const track = trackWNow.get()
        if (track > 0) scheduleOnRN(applyT, dragStartT.get() + event.translationX / track)
      })
    const sliderTap = Gesture.Tap().onEnd((event) => {
      const track = trackWNow.get()
      if (track > 0) scheduleOnRN(applyT, event.x / track)
    })

    return { barsTap, lineDrag, slider: Gesture.Exclusive(sliderDrag, sliderTap) }
  }, [applySize, applyT, chartNow, dragStartT, endDrag, min, startDrag, tNow, trackWNow])

  function turnOn() {
    if (!botId) return
    haptic()
    const spec: RoutineSpec =
      mode === 'all'
        ? { minSol: size, type: 'wallet', wallet }
        : { ...(unit === 'USD' ? { minUsd: size } : { minSol: size }), newOnly, side: mode, type: 'trades', wallet }
    const routine: BotRoutine = {
      enabled: true,
      id: `watch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      spec,
      title: `Wallet ${short(wallet)} ${VERB[mode]}${mode !== 'all' && newOnly ? ' a new token' : ''} ≥ ${fmtSize(size, unit)}`,
    }
    if (turnOnRoutine(botId, routine)) {
      setDone(routine.title)
      onSet?.(routine.title)
    }
  }

  if (done) {
    return (
      <View className={frame.className} ref={box} style={frame.style}>
        <View className="flex-row items-center gap-2">
          <Ionicons color={UP} name="checkmark-circle" size={20} />
          <Text className="text-[15px] font-extrabold text-foreground">Watch on</Text>
        </View>
        <Text className="text-xs leading-4 text-muted">
          You get a push when {done}. It keeps watching while the app is closed, and you can turn it off from this
          bot&apos;s profile.
        </Text>
        <Pressable
          accessibilityRole="button"
          className="h-11 items-center justify-center rounded-full bg-surface"
          onPress={onClose}
        >
          <Text className="text-sm font-bold text-foreground">Done</Text>
        </Pressable>
      </View>
    )
  }

  const modes = unit === 'USD' ? MODES.filter((item) => item.id !== 'all') : MODES
  const chips = (suggestions.length ? suggestions.slice(0, 5) : presets).map((value) => tidy(value, unit))
  const slot = bars.length ? width / bars.length : 0
  const barW = clamp(slot * 0.56, 6, 30)

  return (
    <View
      className={frame.className}
      onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width) - (flush ? 0 : 32))}
      ref={box}
      style={frame.style}
    >
      <PickerHeader
        closeLabel="Close wallet watch"
        icon="eye"
        onClose={onClose}
        tint={BLUE}
        tintBg={BLUE_BG}
        title={`Watch ${short(wallet)}`}
      />

      {/* What counts as worth an alert. */}
      <View className="flex-row gap-1.5">
        {modes.map((item) => {
          const active = mode === item.id
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className="flex-1 items-center rounded-full py-1.5"
              key={item.id}
              onPress={() => {
                haptic()
                setMode(item.id)
              }}
              style={{ borderColor: active ? foregroundColor : TOKEN_HAIRLINE, borderWidth: 1 }}
            >
              <Text
                className={active ? 'text-[11px] font-bold text-foreground' : 'text-[11px] font-medium text-muted'}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </Pressable>
          )
        })}
      </View>

      {/* The size, said plainly. */}
      <View className="flex-row items-end justify-between">
        <View>
          <Text className="text-[11px] text-muted">Tell me when it {VERB[mode]} at least</Text>
          <Text className="font-mono text-2xl font-bold text-foreground">{fmtSize(size, unit)}</Text>
        </View>
        <View className="items-end gap-1">
          {bars.length ? (
            <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: BLUE_BG }}>
              <Text className="font-mono text-xs font-bold" style={{ color: BLUE }}>
                {caught} of last {bars.length}
              </Text>
            </View>
          ) : null}
          {unit === 'SOL' && solPrice ? (
            <Text className="font-mono text-[10px] text-muted">about {fmtUsd(size * solPrice)}</Text>
          ) : null}
        </View>
      </View>

      {/* The wallet's latest moves, by how much SOL each moved, with the line that decides which would alert. */}
      {width > 0 ? (
        <GestureDetector gesture={gestures.barsTap}>
          <View
            accessibilityLabel={`The wallet's recent moves, with the alert line at ${fmtSize(size, unit)}. Tap or drag to move it.`}
            className="overflow-hidden rounded-2xl bg-surface"
            style={{ height: BARS_H, width }}
          >
            {bars.map((bar, index) => {
              const over = bar.fits && bar.moved >= size
              const height = Math.max(3, toChartT(bar.moved) * PLOT_H)
              return (
                <View
                  key={bar.signature}
                  style={{
                    backgroundColor: over ? (bar.incoming ? UP : DOWN) : mutedColor,
                    borderTopLeftRadius: 4,
                    borderTopRightRadius: 4,
                    bottom: PAD_BOTTOM,
                    height,
                    left: slot * index + (slot - barW) / 2,
                    opacity: over ? 0.9 : isDark ? 0.3 : 0.35,
                    position: 'absolute',
                    width: barW,
                  }}
                />
              )
            })}

            {!bars.length ? (
              <Text className="absolute left-3 top-2 text-[10px] text-muted">
                {moves.isLoading ? 'Reading its recent moves…' : 'Its recent moves could not be read'}
              </Text>
            ) : null}

            <Svg height={BARS_H} pointerEvents="none" style={{ left: 0, position: 'absolute', top: 0 }} width={width}>
              <Line stroke={BLUE} strokeDasharray="6 4" strokeWidth={1.6} x1={0} x2={width} y1={lineY} y2={lineY} />
            </Svg>

            {/* The handle: a strip around the line, with the size on its right end. */}
            <GestureDetector gesture={gestures.lineDrag}>
              <View
                accessibilityHint="Drag up for bigger moves only, down to hear about smaller ones"
                accessibilityLabel="Size line"
                className="absolute left-0 right-0 flex-row items-center justify-end"
                style={{ height: 40, paddingRight: 6, top: clamp(lineY - 20, -12, BARS_H - 28) }}
              >
                <View className="flex-row items-center gap-1 rounded-full px-2 py-1" style={{ backgroundColor: BLUE }}>
                  <Ionicons color="#fff" name="reorder-two" size={11} />
                  <Text className="font-mono text-[11px] font-bold text-white">{fmtSize(size, unit)}</Text>
                </View>
              </View>
            </GestureDetector>
          </View>
        </GestureDetector>
      ) : (
        <View style={{ height: BARS_H }} />
      )}

      <GestureDetector gesture={gestures.slider}>
        <View
          accessibilityHint="Slide left to hear about smaller moves, right for bigger ones only"
          accessibilityLabel={`Smallest move worth an alert, ${fmtSize(size, unit)}`}
          accessibilityRole="adjustable"
          className="justify-center"
          onLayout={(event) => setTrackW(event.nativeEvent.layout.width)}
          style={{ height: 34 }}
        >
          <SliderTrack t={t} tone={BLUE} width={trackW} />
        </View>
      </GestureDetector>
      <SliderLabels
        labels={[fmtSize(min, unit), fmtSize(tidy(Math.sqrt(min * max), unit), unit), fmtSize(max, unit)]}
      />

      <PickerChips
        chips={chips.map((value) => ({
          active: size === value,
          label: fmtSize(value, unit),
          onPress: () => {
            setFitted(value)
            setPicked(value)
          },
        }))}
      />

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !botId }}
        className="h-11 flex-row items-center justify-center gap-1.5 rounded-full bg-accent"
        disabled={!botId}
        onPress={turnOn}
        style={{ opacity: botId ? 1 : 0.5 }}
      >
        <Ionicons color={isDark ? '#000' : '#fff'} name="eye" size={14} />
        <Text className="text-sm font-bold text-accent-foreground">
          Watch for {VERB[mode]} ≥ {fmtSize(size, unit)}
        </Text>
      </Pressable>
    </View>
  )
}
