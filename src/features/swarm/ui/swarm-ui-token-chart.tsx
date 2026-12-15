import { useCallback, useMemo, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSharedValue } from 'react-native-reanimated'
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import type { OhlcvCandle } from '@/features/swarm/data-access/coingecko'
import { fmtUsd } from '@/features/swarm/data-access/format'

const UP_COLOR = '#22C55E'
const DOWN_COLOR = '#F45B5B'

const tooltipTimeFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  month: 'short',
})

/** Formats token price crisply for peak/trough labels without clutter. */
export function fmtChartPrice(price: number) {
  if (!Number.isFinite(price) || price <= 0) return '$0.00'
  if (price >= 1000) return `$${price.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  if (price >= 1) return `$${price.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}`
  if (price >= 0.01) return `$${price.toFixed(4)}`
  return fmtUsd(price)
}

interface Pt {
  x: number
  y: number
}

/**
 * Fritsch–Carlson monotone cubic Hermite spline: smooth organic curves like Jupiter/Phantom
 * that never overshoot past actual peaks or troughs.
 */
function buildMonotonePath(points: Pt[]) {
  const n = points.length
  if (n < 2) return ''
  if (n === 2) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`

  const dx: number[] = []
  const dy: number[] = []
  const m: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const dxi = points[i + 1].x - points[i].x || 1
    const dyi = points[i + 1].y - points[i].y
    dx.push(dxi)
    dy.push(dyi)
    m.push(dyi / dxi)
  }

  const tangents = new Array<number>(n).fill(0)
  tangents[0] = m[0]
  tangents[n - 1] = m[n - 2]
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-9) {
      tangents[i] = 0
      tangents[i + 1] = 0
    } else {
      const a = tangents[i] / m[i]
      const b = tangents[i + 1] / m[i]
      const h = Math.hypot(a, b)
      if (h > 3) {
        const t = 3 / h
        tangents[i] = t * a * m[i]
        tangents[i + 1] = t * b * m[i]
      }
    }
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < n - 1; i++) {
    const step = dx[i] / 3
    const cp1x = points[i].x + step
    const cp1y = points[i].y + tangents[i] * step
    const cp2x = points[i + 1].x - step
    const cp2y = points[i + 1].y - tangents[i + 1] * step
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${points[i + 1].x.toFixed(1)} ${points[i + 1].y.toFixed(1)}`
  }
  return d
}

export function SwarmUiTokenChart({
  candles,
  height = 264,
  loading,
  mode,
  onHover,
  onScrubChange,
  width,
}: {
  candles: OhlcvCandle[]
  height?: number
  loading?: boolean
  mode: 'line' | 'candle'
  onHover: (candle: OhlcvCandle | null) => void
  onScrubChange?: (active: boolean) => void
  width: number
}) {
  const { isDark, mutedColor } = useTheme()
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const lastIndex = useSharedValue(-1)

  const padTop = 34
  const padBottom = 32
  const padRight = 14
  const padLeft = 2
  const plotW = Math.max(100, width - padLeft - padRight)
  const plotH = Math.max(100, height - padTop - padBottom)

  const geometry = useMemo(() => {
    if (candles.length < 2) return null
    const values =
      mode === 'candle'
        ? candles.flatMap((c) => [c.low, c.high])
        : candles.map((c) => c.close)
    const minVal = Math.min(...values)
    const maxVal = Math.max(...values)
    const span = maxVal - minVal || minVal * 0.01 || 1

    const maxVol = Math.max(...candles.map((c) => c.volume), 1)
    const toX = (i: number) => padLeft + (i / (candles.length - 1)) * plotW
    const toY = (v: number) => padTop + (1 - (v - minVal) / span) * plotH

    let highIdx = 0
    let lowIdx = 0
    const points: Pt[] = candles.map((c, i) => {
      if (c.close > candles[highIdx].close) highIdx = i
      if (c.close < candles[lowIdx].close) lowIdx = i
      return { x: toX(i), y: toY(c.close) }
    })

    const linePath = buildMonotonePath(points)
    const last = points[points.length - 1]
    const first = points[0]
    const areaPath = `${linePath} L ${last.x.toFixed(1)} ${(height - 6).toFixed(1)} L ${first.x.toFixed(1)} ${(height - 6).toFixed(1)} Z`
    const up = candles[candles.length - 1].close >= candles[0].close

    return {
      areaPath,
      color: up ? UP_COLOR : DOWN_COLOR,
      highIdx,
      linePath,
      lowIdx,
      maxVal,
      maxVol,
      minVal,
      points,
      toX,
      toY,
      up,
    }
  }, [candles, height, mode, padLeft, padTop, plotH, plotW])

  const handleSelectIndex = useCallback(
    (idx: number) => {
      haptic(5)
      setActiveIndex(idx)
      onHover(candles[idx] ?? null)
    },
    [candles, onHover],
  )

  const handleStartScrub = useCallback(
    (idx: number) => {
      onScrubChange?.(true)
      haptic(5)
      setActiveIndex(idx)
      onHover(candles[idx] ?? null)
    },
    [candles, onHover, onScrubChange],
  )

  const handleClear = useCallback(() => {
    setActiveIndex(null)
    onHover(null)
    onScrubChange?.(false)
  }, [onHover, onScrubChange])

  const count = candles.length
  const gesture = useMemo(() => {
    const indexForX = (touchX: number) => {
      'worklet'
      if (count < 2) return -1
      const ratio = Math.min(1, Math.max(0, (touchX - padLeft) / plotW))
      return Math.round(ratio * (count - 1))
    }

    const pan = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .failOffsetY([-22, 22])
      .onBegin((e) => {
        const idx = indexForX(e.x)
        if (idx >= 0) {
          lastIndex.set(idx)
          scheduleOnRN(handleStartScrub, idx)
        }
      })
      .onUpdate((e) => {
        const idx = indexForX(e.x)
        if (idx >= 0 && idx !== lastIndex.get()) {
          lastIndex.set(idx)
          scheduleOnRN(handleSelectIndex, idx)
        }
      })
      .onFinalize(() => {
        lastIndex.set(-1)
        scheduleOnRN(handleClear)
      })

    const hold = Gesture.LongPress()
      .minDuration(110)
      .maxDistance(1000)
      .onStart((e) => {
        const idx = indexForX(e.x)
        if (idx >= 0) {
          lastIndex.set(idx)
          scheduleOnRN(handleStartScrub, idx)
        }
      })
      .onFinalize(() => {
        lastIndex.set(-1)
        scheduleOnRN(handleClear)
      })

    return Gesture.Simultaneous(pan, hold)
  }, [count, handleClear, handleSelectIndex, handleStartScrub, lastIndex, padLeft, plotW])

  if (loading) {
    return (
      <View className="items-center justify-center" style={{ height, width }}>
        <ActivityIndicator color={mutedColor} />
      </View>
    )
  }

  if (!geometry) {
    return (
      <View className="items-center justify-center" style={{ height, width }}>
        <Text className="text-sm text-muted">Not enough chart data for this timeframe</Text>
      </View>
    )
  }

  const activeCandle = activeIndex !== null ? candles[activeIndex] : null
  const activePoint = activeIndex !== null ? geometry.points[activeIndex] : null
  const lastPoint = geometry.points[geometry.points.length - 1]
  const highPoint = geometry.points[geometry.highIdx]
  const lowPoint = geometry.points[geometry.lowIdx]
  const candleWidth = Math.max(2.5, Math.min(10, (plotW / candles.length) * 0.62))
  const crosshairColor = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.22)'
  const clampLabelLeft = (x: number, labelW = 84) => Math.min(Math.max(8, x - labelW / 2), width - labelW - 8)

  return (
    <GestureDetector gesture={gesture}>
      <View style={{ height, position: 'relative', width }}>
        {/* Hover timestamp & OHLC tooltip */}
        {activeCandle && activePoint ? (
          <View
            pointerEvents="none"
            style={{
              backgroundColor: isDark ? 'rgba(28, 30, 36, 0.94)' : 'rgba(18, 20, 24, 0.9)',
              borderRadius: 999,
              left: clampLabelLeft(activePoint.x, mode === 'candle' ? 210 : 126),
              paddingHorizontal: 10,
              paddingVertical: 4,
              position: 'absolute',
              top: 2,
              zIndex: 10,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '600', textAlign: 'center' }}>
              {tooltipTimeFormat.format(new Date(activeCandle.at))}
              {mode === 'candle'
                ? `  H ${fmtChartPrice(activeCandle.high)} · L ${fmtChartPrice(activeCandle.low)}`
                : ''}
            </Text>
          </View>
        ) : null}

        {/* Peak High & Trough Low inline callouts (matching reference screenshot) */}
        {activeIndex === null && mode === 'line' ? (
          <>
            <View
              pointerEvents="none"
              style={{
                left: clampLabelLeft(highPoint.x, 86),
                position: 'absolute',
                top: Math.max(2, highPoint.y - 22),
                width: 86,
              }}
            >
              <Text
                className="font-mono text-[11px] font-semibold text-muted"
                numberOfLines={1}
                style={{ textAlign: 'center' }}
              >
                {fmtChartPrice(candles[geometry.highIdx].close)}
              </Text>
            </View>
            <View
              pointerEvents="none"
              style={{
                left: clampLabelLeft(lowPoint.x, 86),
                position: 'absolute',
                top: Math.min(height - 20, lowPoint.y + 8),
                width: 86,
              }}
            >
              <Text
                className="font-mono text-[11px] font-semibold text-muted"
                numberOfLines={1}
                style={{ textAlign: 'center' }}
              >
                {fmtChartPrice(candles[geometry.lowIdx].close)}
              </Text>
            </View>
          </>
        ) : null}

        <Svg height={height} width={width}>
          <Defs>
            <LinearGradient id="tokenChartArea" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor={geometry.color} stopOpacity={isDark ? '0.26' : '0.2'} />
              <Stop offset="0.82" stopColor={geometry.color} stopOpacity="0.02" />
              <Stop offset="1" stopColor={geometry.color} stopOpacity="0" />
            </LinearGradient>
          </Defs>

          {mode === 'line' ? (
            <>
              <Path d={geometry.areaPath} fill="url(#tokenChartArea)" />
              <Path
                d={geometry.linePath}
                fill="none"
                stroke={geometry.color}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.2}
              />
              {/* Pulsing-style live halo dot at the latest price tip */}
              {activeIndex === null ? (
                <>
                  <Circle
                    cx={lastPoint.x}
                    cy={lastPoint.y}
                    fill={geometry.color}
                    fillOpacity={0.14}
                    r={16}
                    stroke={geometry.color}
                    strokeOpacity={0.28}
                    strokeWidth={1}
                  />
                  <Circle cx={lastPoint.x} cy={lastPoint.y} fill={geometry.color} r={3.8} />
                </>
              ) : null}
            </>
          ) : (
            <>
              {/* Subtle volume bars at bottom */}
              {candles.map((c, i) => {
                const x = geometry.toX(i)
                const volH = Math.max(2, (c.volume / geometry.maxVol) * 28)
                const isUp = c.close >= c.open
                return (
                  <Rect
                    fill={isUp ? UP_COLOR : DOWN_COLOR}
                    fillOpacity={activeIndex === i ? 0.45 : 0.16}
                    height={volH}
                    key={`vol-${i}`}
                    rx={1}
                    width={candleWidth}
                    x={x - candleWidth / 2}
                    y={height - 4 - volH}
                  />
                )
              })}
              {/* OHLC Candles */}
              {candles.map((c, i) => {
                const x = geometry.toX(i)
                const yHigh = geometry.toY(c.high)
                const yLow = geometry.toY(c.low)
                const yOpen = geometry.toY(c.open)
                const yClose = geometry.toY(c.close)
                const bodyTop = Math.min(yOpen, yClose)
                const bodyH = Math.max(2, Math.abs(yClose - yOpen))
                const isUp = c.close >= c.open
                const fill = isUp ? UP_COLOR : DOWN_COLOR
                const dimmed = activeIndex !== null && activeIndex !== i
                return (
                  <G key={`c-${i}`}>
                    <Line
                      stroke={fill}
                      strokeOpacity={dimmed ? 0.35 : 0.9}
                      strokeWidth={1.3}
                      x1={x}
                      x2={x}
                      y1={yHigh}
                      y2={yLow}
                    />
                    <Rect
                      fill={fill}
                      fillOpacity={dimmed ? 0.35 : 1}
                      height={bodyH}
                      rx={1.5}
                      width={candleWidth}
                      x={x - candleWidth / 2}
                      y={bodyTop}
                    />
                  </G>
                )
              })}
            </>
          )}

          {/* Interactive Crosshair when scrubbing */}
          {activePoint ? (
            <>
              <Line
                stroke={crosshairColor}
                strokeDasharray="4,4"
                strokeWidth={1.2}
                x1={activePoint.x}
                x2={activePoint.x}
                y1={padTop - 8}
                y2={height - 6}
              />
              <Line
                stroke={crosshairColor}
                strokeDasharray="3,4"
                strokeOpacity={0.6}
                strokeWidth={1}
                x1={0}
                x2={width}
                y1={activePoint.y}
                y2={activePoint.y}
              />
              <Circle
                cx={activePoint.x}
                cy={activePoint.y}
                fill={geometry.color}
                fillOpacity={0.22}
                r={12}
              />
              <Circle
                cx={activePoint.x}
                cy={activePoint.y}
                fill={geometry.color}
                r={4.5}
                stroke="#FFFFFF"
                strokeWidth={2}
              />
            </>
          ) : null}
        </Svg>
      </View>
    </GestureDetector>
  )
}
