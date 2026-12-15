// Picking a price by hand: the last day of prices with a line to drag, a slider centred on the current price, and
// presets. A price alert and a limit order are both "at what price?", so both are built on this.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSharedValue } from 'react-native-reanimated'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { getPoolCandles, getTokenDetail } from '@/features/swarm/data-access/coingecko'
import { fmtPrice } from '@/features/swarm/data-access/format'
import { API_URL } from '@/features/swarm/data-access/swarm-store'
import {
  clamp,
  DOWN,
  DOWN_BG,
  PickerChips,
  SliderLabels,
  SliderTrack,
  UP,
  UP_BG,
} from '@/features/swarm/ui/swarm-ui-picker-parts'

const CHART_H = 136
const PAD_TOP = 12
const PAD_BOTTOM = 12
const PLOT_H = CHART_H - PAD_TOP - PAD_BOTTOM
/** Room at the right of the plot for the price tag on the line. */
const TAG_W = 92
/** The slider runs from a quarter of the current price to four times it, with the current price in the middle. */
const SLIDER_SPAN = Math.log(4)
const PRESETS = [-50, -20, 20, 50, 100]

export function fmtMove(pct: number) {
  const abs = Math.abs(pct)
  return `${pct >= 0 ? '+' : '−'}${abs >= 100 ? abs.toFixed(0) : abs.toFixed(1)}%`
}

/** Four significant digits is finer than any level needs and keeps it readable. */
function tidy(price: number) {
  return Number(price.toPrecision(4))
}

/** The level being picked for one token, with the prices the picker draws around it. */
export function usePriceLevel({
  level: proposed,
  mint,
  pool,
  priceUsd,
  startBelow = false,
  suggestions = [],
  symbol,
}: {
  /** The level to start on, when the bot already proposed one. */
  level?: number
  mint: string
  pool?: string
  /** The price the card already shows, so the picker has a level on its first frame. */
  priceUsd?: number
  /** Start under the current price, for "if it drops". */
  startBelow?: boolean
  /** Levels the bot offered when it asked which one to use. */
  suggestions?: number[]
  symbol: string
}) {
  // Unset until the user picks: until then the level follows the default below.
  const [picked, setPicked] = useState<number | null>(null)
  // The level the chart's scale was last fitted to. Dragging on the chart leaves it alone, so the scale holds still
  // under the finger; the slider and presets move it, so the chart zooms out to keep a far level in view.
  const [fitted, setFitted] = useState<number | null>(null)

  const detail = useQuery({
    queryFn: () => getTokenDetail(API_URL, mint),
    queryKey: ['token-detail', mint],
    staleTime: 25_000,
  })
  const activePool = detail.data?.pool ?? pool
  const candles = useQuery({
    enabled: Boolean(activePool),
    queryFn: () => getPoolCandles(API_URL, activePool!, '1D'),
    queryKey: ['token-candles', activePool, '1D'],
    staleTime: 45_000,
  })

  const now = detail.data?.priceUsd || priceUsd || 0
  const firstSuggestion = suggestions.find((value) => value > 0)
  const start = proposed && proposed > 0 ? proposed : firstSuggestion
  const level = picked ?? (start ? tidy(start) : now ? tidy(now * (startBelow ? 0.9 : 1.1)) : 0)
  const closes = useMemo(() => (candles.data ?? []).map((candle) => candle.close), [candles.data])

  /** A level picked on the chart: the scale stays where it was, so it holds still under the finger. */
  const applyChart = useCallback((price: number, scale: number) => {
    setFitted(scale)
    setPicked(tidy(price))
  }, [])

  /** A level picked on the slider or a preset: the chart rescales to keep it in view. */
  const applyLevel = useCallback((price: number) => {
    setFitted(tidy(price))
    setPicked(tidy(price))
  }, [])

  /** Called when a drag on the chart ends: the scale lets go and settles around where the line was left. */
  const refit = useCallback(() => setFitted(null), [])

  return {
    above: level >= now,
    applyChart,
    applyLevel,
    closes,
    fit: fitted ?? level,
    level,
    loading: candles.isLoading || detail.isLoading,
    name: detail.data?.symbol || symbol,
    now,
    pct: now ? (level / now - 1) * 100 : 0,
    refit,
    suggestions,
    /** Whether the user has moved the level themself, rather than leaving it where it started. */
    touched: picked !== null,
  }
}

export type PriceLevel = ReturnType<typeof usePriceLevel>

/** The readout, the chart with its line, the slider and the presets. The picker around it adds a title and a button. */
export function PriceLevelControl({
  caption,
  control,
  noun,
  onDragChange,
  presets = PRESETS,
  tones,
}: {
  /** What the level means, above the number: "Tell me when it goes above". */
  caption: string
  control: PriceLevel
  /** What the line is, for screen readers: "alert" or "limit". */
  noun: string
  /** Told while a finger drags the line on the chart, so the thread can stop scrolling under it. */
  onDragChange?: (dragging: boolean) => void
  /** Percent moves from the current price offered as chips, when the bot gave no levels of its own. */
  presets?: number[]
  /** Colours for a level above and below the current price. Green and red unless told otherwise. */
  tones?: { above: string; aboveBg: string; below: string; belowBg: string }
}) {
  const { above, applyChart, applyLevel, closes, fit, level, loading, now, pct, refit, suggestions } = control
  const { foregroundColor, isDark, mutedColor } = useTheme()
  const gradientId = `level-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const [width, setWidth] = useState(0)
  const [trackW, setTrackW] = useState(0)
  // What the gestures need from the latest render. They read it from here so the gestures stay the same objects
  // for the whole drag; a drag re-renders the picker every frame, and must not be rebuilt by it.
  const live = useSharedValue({ fit: 0, high: 1, low: 0, now: 0 })
  const lineYNow = useSharedValue(0)
  const sliderTNow = useSharedValue(0.5)
  const trackWNow = useSharedValue(0)
  const dragStartY = useSharedValue(0)
  const dragStartT = useSharedValue(0)

  const tone = above ? (tones?.above ?? UP) : (tones?.below ?? DOWN)
  const toneBg = above ? (tones?.aboveBg ?? UP_BG) : (tones?.belowBg ?? DOWN_BG)
  // Room past the line on both sides, so it can be dragged further the same way without running into the edge.
  const low = Math.min(...closes, now * 0.75, fit * 0.82)
  const high = Math.max(...closes, now * 1.33, fit * 1.18)
  const plotW = Math.max(60, width - TAG_W)
  const toY = (price: number) => PAD_TOP + (1 - (clamp(price, low, high) - low) / (high - low || 1)) * PLOT_H
  const lineY = toY(level)
  const nowY = toY(now)
  const offChart = level > high || level < low

  const history = useMemo(() => {
    if (closes.length < 2 || high <= low) return null
    const points = closes.map((close, index) => ({
      x: (index / (closes.length - 1)) * plotW,
      y: PAD_TOP + (1 - (close - low) / (high - low)) * PLOT_H,
    }))
    const line = points
      .map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
      .join(' ')
    const last = points[points.length - 1]
    return { area: `${line} L${last.x.toFixed(1)},${CHART_H} L0,${CHART_H} Z`, last, line }
  }, [closes, high, low, plotW])

  /** The slider's position, 0 to 1, for a level: the current price sits at the middle. */
  const sliderT = now && level ? clamp(0.5 + Math.log(level / now) / (2 * SLIDER_SPAN), 0, 1) : 0.5

  useEffect(() => {
    live.set({ fit, high, low, now })
    lineYNow.set(lineY)
    sliderTNow.set(sliderT)
    trackWNow.set(trackW)
  })

  const startDrag = useCallback(() => {
    haptic(5)
    onDragChange?.(true)
  }, [onDragChange])

  const endDrag = useCallback(() => {
    onDragChange?.(false)
    // A line left at the edge of the chart gets room on both sides for the next drag.
    refit()
  }, [onDragChange, refit])

  const gestures = useMemo(() => {
    const pickOnChart = (y: number) => {
      'worklet'
      const { fit: scale, high: top, low: bottom, now: current } = live.get()
      if (!current) return
      const ratio = Math.min(1, Math.max(0, (y - PAD_TOP) / PLOT_H))
      scheduleOnRN(applyChart, Math.max(bottom + (1 - ratio) * (top - bottom), current * 0.0001), scale)
    }
    const pickOnSlider = (t: number) => {
      'worklet'
      const { now: current } = live.get()
      if (!current) return
      scheduleOnRN(applyLevel, current * Math.exp((Math.min(1, Math.max(0, t)) - 0.5) * 2 * SLIDER_SPAN))
    }

    // Tap anywhere on the chart to put the line there.
    const chartTap = Gesture.Tap().onEnd((event) => {
      pickOnChart(event.y)
    })

    // Drag the line itself. Only the strip around the line takes the drag, so the thread still scrolls from the
    // rest of the chart.
    const lineDrag = Gesture.Pan()
      .activeOffsetY([-3, 3])
      .onStart(() => {
        dragStartY.set(lineYNow.get())
        scheduleOnRN(startDrag)
      })
      .onUpdate((event) => {
        pickOnChart(dragStartY.get() + event.translationY)
      })
      .onFinalize(() => {
        scheduleOnRN(endDrag)
      })

    const sliderDrag = Gesture.Pan()
      .activeOffsetX([-3, 3])
      .failOffsetY([-18, 18])
      .onStart(() => {
        dragStartT.set(sliderTNow.get())
      })
      .onUpdate((event) => {
        const track = trackWNow.get()
        if (track > 0) pickOnSlider(dragStartT.get() + event.translationX / track)
      })
    const sliderTap = Gesture.Tap().onEnd((event) => {
      const track = trackWNow.get()
      if (track > 0) pickOnSlider(event.x / track)
    })

    return { chartTap, lineDrag, slider: Gesture.Exclusive(sliderDrag, sliderTap) }
  }, [applyChart, applyLevel, dragStartT, dragStartY, endDrag, live, lineYNow, sliderTNow, startDrag, trackWNow])

  const chips = suggestions.length
    ? suggestions.slice(0, 4).map((price) => ({ label: fmtPrice(price), price: tidy(price) }))
    : presets.map((move) => ({
        label: `${move > 0 ? '+' : '−'}${Math.abs(move)}%`,
        price: tidy(now * (1 + move / 100)),
      }))

  return (
    <View className="gap-3" onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}>
      {/* The level, said plainly. */}
      <View className="flex-row items-end justify-between">
        <View>
          <Text className="text-[11px] text-muted">{caption}</Text>
          <Text className="font-mono text-2xl font-bold text-foreground">{now ? fmtPrice(level) : '…'}</Text>
        </View>
        <View className="items-end gap-1">
          <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: toneBg }}>
            <Text className="font-mono text-xs font-bold" style={{ color: tone }}>
              {now ? fmtMove(pct) : '…'}
            </Text>
          </View>
          <Text className="font-mono text-[10px] text-muted">now {now ? fmtPrice(now) : '…'}</Text>
        </View>
      </View>

      {/* The chart: the last day of prices, the current price, and the line to drag. */}
      {width > 0 ? (
        <GestureDetector gesture={gestures.chartTap}>
          <View
            accessibilityLabel={`Chart with the ${noun} line at ${fmtPrice(level)}. Tap or drag to move it.`}
            className="overflow-hidden rounded-2xl bg-surface"
            style={{ height: CHART_H, width }}
          >
            <Svg height={CHART_H} width={width}>
              <Defs>
                <LinearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                  <Stop offset="0" stopColor={foregroundColor} stopOpacity={isDark ? 0.07 : 0.05} />
                  <Stop offset="1" stopColor={foregroundColor} stopOpacity={0} />
                </LinearGradient>
              </Defs>

              {/* Where it fires: everything past the line. */}
              <Rect
                fill={tone}
                height={above ? lineY : CHART_H - lineY}
                opacity={0.1}
                width={width}
                x={0}
                y={above ? 0 : lineY}
              />

              {history ? (
                <>
                  <Path d={history.area} fill={`url(#${gradientId})`} />
                  <Path d={history.line} fill="none" stroke={foregroundColor} strokeOpacity={0.75} strokeWidth={1.6} />
                  <Circle cx={history.last.x} cy={history.last.y} fill={foregroundColor} r={3} />
                </>
              ) : null}

              <Line
                stroke={mutedColor}
                strokeDasharray="2 4"
                strokeOpacity={0.7}
                strokeWidth={1}
                x1={0}
                x2={width}
                y1={nowY}
                y2={nowY}
              />
              <Line stroke={tone} strokeDasharray="6 4" strokeWidth={1.6} x1={0} x2={width} y1={lineY} y2={lineY} />
            </Svg>

            {!history ? (
              <Text className="absolute left-3 top-2 text-[10px] text-muted">
                {loading ? 'Loading the last day…' : 'No price history for this token'}
              </Text>
            ) : null}

            {/* The handle: a strip around the line, with the price tag on its right end. */}
            <GestureDetector gesture={gestures.lineDrag}>
              <View
                accessibilityHint={`Drag up or down to move the ${noun} level`}
                accessibilityLabel={`${noun[0].toUpperCase()}${noun.slice(1)} line`}
                className="absolute left-0 right-0 flex-row items-center justify-end"
                style={{ height: 40, paddingRight: 6, top: clamp(lineY - 20, -12, CHART_H - 28) }}
              >
                <View className="flex-row items-center gap-1 rounded-full px-2 py-1" style={{ backgroundColor: tone }}>
                  <Ionicons
                    color="#fff"
                    name={offChart ? (above ? 'arrow-up' : 'arrow-down') : 'reorder-two'}
                    size={11}
                  />
                  <Text className="font-mono text-[11px] font-bold text-white">{fmtPrice(level)}</Text>
                </View>
              </View>
            </GestureDetector>
          </View>
        </GestureDetector>
      ) : (
        <View style={{ height: CHART_H }} />
      )}

      {/* The slider: how far from the current price, with the current price at the middle. */}
      <GestureDetector gesture={gestures.slider}>
        <View
          accessibilityHint="Slide left for a lower level, right for a higher one"
          accessibilityLabel={`${noun[0].toUpperCase()}${noun.slice(1)} level, ${fmtMove(pct)} from the current price`}
          accessibilityRole="adjustable"
          className="justify-center"
          onLayout={(event) => setTrackW(event.nativeEvent.layout.width)}
          style={{ height: 34 }}
        >
          <SliderTrack origin={0.5} t={sliderT} tone={tone} width={trackW} />
        </View>
      </GestureDetector>
      <SliderLabels labels={['−75%', 'now', '+300%']} />

      <PickerChips
        chips={chips.map((chip) => ({
          active: level === chip.price,
          label: chip.label,
          onPress: () => applyLevel(chip.price),
        }))}
      />
    </View>
  )
}
