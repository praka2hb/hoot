import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useRef } from 'react'
import { Pressable, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { fmtUsd, short } from '@/features/swarm/data-access/format'
import type {
  BotAction,
  CallsCard,
  HoldersCard,
  PositioningCard,
  SignalsCard,
  ThesesCard,
  TraderProfileCard,
  TradesCard,
} from '@/features/swarm/data-access/swarm-types'
import { useNow } from '@/features/swarm/data-access/use-now'
import {
  SwarmUiTokenMorph,
  type TokenOpenHandler,
  useTokenMorph,
  type ViewRef,
} from '@/features/swarm/ui/swarm-ui-token-morph'

export const WIDGET_COLORS = {
  alloc: ['#3B82F6', '#10B981', '#8B5CF6', '#F59E0B', '#EC4899', '#14B8A6'],
  amber: '#F59E0B',
  amberBg: 'rgba(245, 158, 11, 0.14)',
  amberText: '#D97706',
  blue: '#3B82F6',
  blueBg: 'rgba(59, 130, 246, 0.14)',
  green: '#10B981',
  greenBg: 'rgba(16, 185, 129, 0.14)',
  greenText: '#059669',
  hairline: 'rgba(128, 128, 128, 0.14)',
  purple: '#8B5CF6',
  purpleBg: 'rgba(139, 92, 246, 0.14)',
  red: '#EF4444',
  redBg: 'rgba(239, 68, 68, 0.14)',
} as const

function relativeIso(iso: string | undefined, now: number) {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const sec = Math.max(0, Math.round((now - ts) / 1000))
  if (sec < 60) return `${sec}s`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}m`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h`
  return `${Math.floor(hr / 24)}d`
}

function fmtCompact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}

function cardSurfaceStyle(isDark: boolean, glass: Record<string, unknown>) {
  return {
    ...glass,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(15, 23, 42, 0.07)',
    borderWidth: 1,
  }
}

/** Crisp top bar with an icon badge, uppercase title, and optional right pill. */
export function WidgetHeader({
  accent = WIDGET_COLORS.blue,
  accentBg = WIDGET_COLORS.blueBg,
  icon,
  right,
  title,
}: {
  accent?: string
  accentBg?: string
  icon: keyof typeof Ionicons.glyphMap
  right?: string
  title: string
}) {
  return (
    <View
      className="flex-row items-center justify-between gap-2 px-4 py-3"
      style={{ borderBottomColor: WIDGET_COLORS.hairline, borderBottomWidth: 1 }}
    >
      <View className="flex-1 flex-row items-center gap-2">
        <View
          style={{
            alignItems: 'center',
            backgroundColor: accentBg,
            borderRadius: 10,
            height: 26,
            justifyContent: 'center',
            width: 26,
          }}
        >
          <Ionicons color={accent} name={icon} size={14} />
        </View>
        <Text className="flex-1 text-xs font-bold uppercase tracking-wider text-foreground" numberOfLines={1}>
          {title}
        </Text>
      </View>
      {right ? <Text className="font-mono text-[11px] font-semibold text-muted">{right}</Text> : null}
    </View>
  )
}

/** SVG circular score gauge (e.g. 0–100 safety score). */
export function ScoreRing({
  color,
  score,
  size = 54,
  strokeWidth = 5,
}: {
  color: string
  score: number
  size?: number
  strokeWidth?: number
}) {
  const { isDark } = useTheme()
  const clamped = Math.max(0, Math.min(100, Math.round(score)))
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - clamped / 100)
  const track = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)'

  return (
    <View style={{ alignItems: 'center', height: size, justifyContent: 'center', width: size }}>
      <Svg height={size} width={size}>
        <Circle cx={size / 2} cy={size / 2} fill="none" r={radius} stroke={track} strokeWidth={strokeWidth} />
        <Circle
          cx={size / 2}
          cy={size / 2}
          fill="none"
          originX={size / 2}
          originY={size / 2}
          r={radius}
          rotation={-90}
          stroke={color}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          strokeWidth={strokeWidth}
        />
      </Svg>
      <View style={{ alignItems: 'center', justifyContent: 'center', position: 'absolute' }}>
        <Text style={{ color, fontSize: 15, fontWeight: '800' }}>{clamped}</Text>
      </View>
    </View>
  )
}

/** SVG multi-segment donut ring for portfolio allocation or whale holder concentration. */
export function DonutRing({
  centerSub,
  centerTitle,
  segments,
  size = 76,
  strokeWidth = 9,
}: {
  centerSub?: string
  centerTitle: string
  segments: { color: string; value: number }[]
  size?: number
  strokeWidth?: number
}) {
  const { isDark } = useTheme()
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0)
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const track = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.07)'

  const arcs: { color: string; dashArray: string; dashOffset: number }[] = []
  let accumulated = 0
  if (total > 0) {
    for (const seg of segments) {
      const pct = Math.max(0, seg.value) / total
      if (pct <= 0.005) continue
      const length = pct * circumference
      const gap = Math.min(2.5, length * 0.25)
      arcs.push({
        color: seg.color,
        dashArray: `${Math.max(1, length - gap)} ${circumference}`,
        dashOffset: -accumulated * circumference,
      })
      accumulated += pct
    }
  }

  return (
    <View style={{ alignItems: 'center', height: size, justifyContent: 'center', width: size }}>
      <Svg height={size} width={size}>
        <Circle cx={size / 2} cy={size / 2} fill="none" r={radius} stroke={track} strokeWidth={strokeWidth} />
        {arcs.map((arc, index) => (
          <Circle
            cx={size / 2}
            cy={size / 2}
            fill="none"
            key={index}
            originX={size / 2}
            originY={size / 2}
            r={radius}
            rotation={-90}
            stroke={arc.color}
            strokeDasharray={arc.dashArray}
            strokeDashoffset={arc.dashOffset}
            strokeLinecap="butt"
            strokeWidth={strokeWidth}
          />
        ))}
      </Svg>
      <View style={{ alignItems: 'center', justifyContent: 'center', position: 'absolute' }}>
        <Text className="font-mono text-xs font-extrabold text-foreground">{centerTitle}</Text>
        {centerSub ? <Text className="text-[9px] font-semibold uppercase text-muted">{centerSub}</Text> : null}
      </View>
    </View>
  )
}

/** Visual green vs red tug-of-war ratio meter. */
export function TugOfWarBar({
  leftLabel,
  leftPct,
  rightLabel,
}: {
  leftLabel: string
  leftPct: number
  rightLabel: string
}) {
  const clamped = Math.max(4, Math.min(96, Math.round(leftPct)))
  return (
    <View className="gap-1.5">
      <View
        style={{
          backgroundColor: WIDGET_COLORS.red,
          borderRadius: 999,
          flexDirection: 'row',
          height: 8,
          overflow: 'hidden',
          width: '100%',
        }}
      >
        <View
          style={{
            backgroundColor: WIDGET_COLORS.green,
            borderRightColor: 'rgba(0,0,0,0.28)',
            borderRightWidth: 2,
            height: '100%',
            width: `${clamped}%`,
          }}
        />
      </View>
      <View className="flex-row items-center justify-between">
        <Text style={{ color: WIDGET_COLORS.greenText, fontSize: 11, fontWeight: '700' }}>{leftLabel}</Text>
        <Text style={{ color: WIDGET_COLORS.red, fontSize: 11, fontWeight: '700' }}>{rightLabel}</Text>
      </View>
    </View>
  )
}

/** 1. Whale Distribution & Top Holders Card. */
export function HoldersCardView({
  card,
  onAction,
  onOpenToken,
}: {
  card: HoldersCard
  onAction: (action: BotAction) => void
  onOpenToken: TokenOpenHandler
}) {
  const { glass, isDark } = useTheme()
  const token = { mint: card.mint, symbol: short(card.mint, 3) }
  const anchor = useRef<ViewRef>(null)
  const morph = useTokenMorph(token, onOpenToken, anchor)
  const restPct = Math.max(0, 100 - card.top10Pct)
  const segments = [
    ...card.items.slice(0, 5).map((item, idx) => ({
      color: WIDGET_COLORS.alloc[idx % WIDGET_COLORS.alloc.length],
      value: item.percentage,
    })),
    ...(card.top10Pct > card.top5Pct
      ? [{ color: 'rgba(148, 163, 184, 0.55)', value: card.top10Pct - card.top5Pct }]
      : []),
    ...(restPct > 0 ? [{ color: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)', value: restPct }] : []),
  ]
  const riskHigh = card.top10Pct >= 50

  return (
    <View className="overflow-hidden rounded-[24px]" ref={anchor} style={cardSurfaceStyle(isDark, glass)}>
      <WidgetHeader
        accent={riskHigh ? WIDGET_COLORS.red : WIDGET_COLORS.purple}
        accentBg={riskHigh ? WIDGET_COLORS.redBg : WIDGET_COLORS.purpleBg}
        icon="pie-chart-outline"
        right={short(card.mint, 4)}
        title="Whale Distribution"
      />

      <View className="gap-3 p-4">
        <View className="flex-row items-center gap-4">
          <DonutRing
            centerSub="Top 10"
            centerTitle={`${card.top10Pct.toFixed(0)}%`}
            segments={segments}
            size={80}
            strokeWidth={9}
          />
          <View className="flex-1 gap-2">
            <View className="flex-row items-center justify-between rounded-xl bg-surface px-3 py-2">
              <Text className="text-xs text-muted">Top 5 share</Text>
              <Text className="font-mono text-sm font-bold text-foreground">{card.top5Pct.toFixed(1)}%</Text>
            </View>
            <View className="flex-row items-center justify-between rounded-xl bg-surface px-3 py-2">
              <Text className="text-xs text-muted">Concentration</Text>
              <Text
                style={{
                  color: riskHigh
                    ? WIDGET_COLORS.red
                    : card.top10Pct >= 30
                      ? WIDGET_COLORS.amberText
                      : WIDGET_COLORS.greenText,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {riskHigh ? 'Whale Heavy' : card.top10Pct >= 30 ? 'Moderate' : 'Well Spread'}
              </Text>
            </View>
          </View>
        </View>

        <View className="gap-1.5">
          {card.items.slice(0, 6).map((holder, index) => (
            <Pressable
              className="flex-row items-center justify-between rounded-2xl bg-surface px-3 py-2.5"
              key={`${holder.address}-${index}`}
              onPress={() => {
                haptic()
                onAction({ text: `Inspect wallet ${holder.address} holdings and recent trades`, type: 'reply' })
              }}
            >
              <View className="flex-1 flex-row items-center gap-2.5">
                <View
                  style={{
                    backgroundColor: WIDGET_COLORS.alloc[index % WIDGET_COLORS.alloc.length],
                    borderRadius: 999,
                    height: 8,
                    width: 8,
                  }}
                />
                <View className="flex-1">
                  <Text className="text-xs font-bold text-foreground" numberOfLines={1}>
                    {holder.label || short(holder.address, 5)}
                  </Text>
                  {holder.label ? (
                    <Text className="font-mono text-[10px] text-muted">{short(holder.address, 4)}</Text>
                  ) : null}
                </View>
              </View>
              <View className="flex-row items-center gap-2.5">
                <View className="items-end">
                  <Text className="font-mono text-xs font-bold text-foreground">{holder.percentage.toFixed(2)}%</Text>
                  {holder.valueUsd !== undefined ? (
                    <Text className="font-mono text-[10px] text-muted">{fmtUsd(holder.valueUsd)}</Text>
                  ) : null}
                </View>
                <View style={{ backgroundColor: WIDGET_COLORS.blueBg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Text style={{ color: WIDGET_COLORS.blue, fontSize: 10, fontWeight: '700' }}>Stalk</Text>
                </View>
              </View>
            </Pressable>
          ))}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: morph.open }}
          className="flex-row items-center justify-center gap-1.5 rounded-full bg-surface py-2.5"
          onPress={morph.toggle}
        >
          <Ionicons
            color={WIDGET_COLORS.blue}
            name={morph.open ? 'chevron-up' : 'stats-chart-outline'}
            size={14}
          />
          <Text className="text-xs font-bold text-foreground">
            {morph.open ? 'Hide Token Chart' : 'Token Chart & Full Holders'}
          </Text>
        </Pressable>
      </View>

      {/* The token page unfolds under the holders, still inside this card. */}
      <SwarmUiTokenMorph collapsed={null} onClose={morph.close} open={morph.open} token={token} />
    </View>
  )
}

/** 2. Live Pool Trades / Whale Tape Card. */
export function TradesCardView({
  card,
  onAction,
}: {
  card: TradesCard
  onAction: (action: BotAction) => void
}) {
  const { glass, isDark } = useTheme()
  const now = useNow(30_000)
  const totalVol = card.buyVolumeUsd + card.sellVolumeUsd
  const buyPct = totalVol > 0 ? Math.round((card.buyVolumeUsd / totalVol) * 100) : 50

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurfaceStyle(isDark, glass)}>
      <WidgetHeader
        accent={WIDGET_COLORS.green}
        accentBg={WIDGET_COLORS.greenBg}
        icon="pulse-outline"
        right={`${card.buyCount + card.sellCount} swaps`}
        title="Live Orderflow Tape"
      />

      <View className="gap-3 p-4">
        <TugOfWarBar
          leftLabel={`Buys ${fmtUsd(card.buyVolumeUsd)} (${card.buyCount})`}
          leftPct={buyPct}
          rightLabel={`Sells ${fmtUsd(card.sellVolumeUsd)} (${card.sellCount})`}
        />

        <View className="gap-1.5">
          {card.items.slice(0, 6).map((trade, index) => {
            const isBuy = trade.kind === 'buy'
            const age = relativeIso(trade.at, now)
            return (
              <Pressable
                className="flex-row items-center justify-between rounded-2xl bg-surface px-3 py-2"
                key={`${trade.wallet ?? 'tx'}-${index}`}
                onPress={() => {
                  if (!trade.wallet) return
                  haptic()
                  onAction({ text: `Check wallet ${trade.wallet} holdings and recent activity`, type: 'reply' })
                }}
              >
                <View className="flex-row items-center gap-2">
                  <View
                    style={{
                      backgroundColor: isBuy ? WIDGET_COLORS.greenBg : WIDGET_COLORS.redBg,
                      borderRadius: 999,
                      paddingHorizontal: 8,
                      paddingVertical: 2.5,
                    }}
                  >
                    <Text style={{ color: isBuy ? WIDGET_COLORS.greenText : WIDGET_COLORS.red, fontSize: 10, fontWeight: '800' }}>
                      {isBuy ? 'BUY' : 'SELL'}
                    </Text>
                  </View>
                  <Text className="font-mono text-xs font-bold text-foreground">
                    {trade.valueUsd !== undefined ? fmtUsd(trade.valueUsd) : '—'}
                  </Text>
                </View>
                <View className="flex-row items-center gap-2">
                  {trade.wallet ? <Text className="font-mono text-[11px] text-muted">{short(trade.wallet, 4)}</Text> : null}
                  {age ? <Text className="text-[11px] text-muted">{age}</Text> : null}
                </View>
              </Pressable>
            )
          })}
        </View>
      </View>
    </View>
  )
}

/** 3. KOL Dossier / Trader Profile Card. */
export function TraderProfileCardView({
  card,
  onAction,
}: {
  card: TraderProfileCard
  onAction: (action: BotAction) => void
}) {
  const { foregroundColor, glass, isDark } = useTheme()
  const initials = card.name.slice(0, 2).toUpperCase()
  const isBull = card.bias?.toLowerCase().includes('long') || card.bias?.toLowerCase().includes('bull')
  const isBear = card.bias?.toLowerCase().includes('short') || card.bias?.toLowerCase().includes('bear')

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurfaceStyle(isDark, glass)}>
      <WidgetHeader
        accent={WIDGET_COLORS.purple}
        accentBg={WIDGET_COLORS.purpleBg}
        icon="person-circle-outline"
        right={card.audience ? `${fmtCompact(card.audience)} reach` : 'KOL Dossier'}
        title="KOL Profile & Positions"
      />

      <View className="gap-3 p-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 flex-row items-center gap-3">
            <View
              style={{
                alignItems: 'center',
                backgroundColor: WIDGET_COLORS.purpleBg,
                borderRadius: 999,
                height: 44,
                justifyContent: 'center',
                width: 44,
              }}
            >
              <Text style={{ color: WIDGET_COLORS.purple, fontSize: 15, fontWeight: '800' }}>{initials}</Text>
            </View>
            <View className="flex-1">
              <Text className="text-base font-extrabold text-foreground" numberOfLines={1}>
                {card.name}
              </Text>
              <Text className="text-xs text-muted">
                {card.openPositions.length} active {card.openPositions.length === 1 ? 'position' : 'positions'}
              </Text>
            </View>
          </View>
          {card.bias ? (
            <View
              style={{
                backgroundColor: isBull ? WIDGET_COLORS.greenBg : isBear ? WIDGET_COLORS.redBg : WIDGET_COLORS.blueBg,
                borderRadius: 999,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <Text
                style={{
                  color: isBull ? WIDGET_COLORS.greenText : isBear ? WIDGET_COLORS.red : WIDGET_COLORS.blue,
                  fontSize: 11,
                  fontWeight: '700',
                }}
              >
                {card.bias}
              </Text>
            </View>
          ) : null}
        </View>

        {card.windows.length ? (
          <View className="flex-row gap-2">
            {card.windows.map((win) => {
              const up = (win.avgReturnPct ?? 0) >= 0
              const confColor =
                win.confidence === 'high'
                  ? WIDGET_COLORS.green
                  : win.confidence === 'medium'
                    ? WIDGET_COLORS.blue
                    : WIDGET_COLORS.amber
              return (
                <View className="flex-1 gap-1 rounded-2xl bg-surface p-2.5" key={win.window}>
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-bold text-muted">{win.window}</Text>
                    <View style={{ backgroundColor: confColor, borderRadius: 999, height: 6, width: 6 }} />
                  </View>
                  <Text
                    className="font-mono text-sm font-extrabold"
                    style={{ color: win.avgReturnPct !== undefined ? (up ? WIDGET_COLORS.greenText : WIDGET_COLORS.red) : foregroundColor }}
                  >
                    {win.avgReturnPct !== undefined ? `${up ? '+' : ''}${win.avgReturnPct.toFixed(1)}%` : '—'}
                  </Text>
                  <Text className="text-[10px] text-muted">
                    {win.winRatePct !== undefined ? `${win.winRatePct.toFixed(0)}% win` : 'n/a'}
                    {win.positions !== undefined ? ` · ${win.positions}` : ''}
                  </Text>
                </View>
              )
            })}
          </View>
        ) : null}

        {card.openPositions.length ? (
          <View className="gap-1.5">
            <Text className="text-[11px] font-bold uppercase tracking-wider text-muted">Open Positions</Text>
            {card.openPositions.map((pos, index) => {
              const isShort = pos.direction?.toLowerCase().includes('short')
              const retUp = (pos.returnPct ?? 0) >= 0
              return (
                <Pressable
                  className="flex-row items-center justify-between rounded-2xl bg-surface px-3 py-2.5"
                  key={`${pos.asset}-${index}`}
                  onPress={() => {
                    haptic()
                    onAction({ text: `Find ${pos.asset} on Solana and check its price and safety`, type: 'reply' })
                  }}
                >
                  <View className="flex-row items-center gap-2">
                    <View
                      style={{
                        backgroundColor: isShort ? WIDGET_COLORS.redBg : WIDGET_COLORS.greenBg,
                        borderRadius: 999,
                        paddingHorizontal: 7,
                        paddingVertical: 2.5,
                      }}
                    >
                      <Text style={{ color: isShort ? WIDGET_COLORS.red : WIDGET_COLORS.greenText, fontSize: 10, fontWeight: '800' }}>
                        {(pos.direction ?? 'LONG').toUpperCase()}
                      </Text>
                    </View>
                    <View>
                      <Text className="text-sm font-bold text-foreground">{pos.asset}</Text>
                      {pos.entry !== undefined ? (
                        <Text className="font-mono text-[10px] text-muted">
                          Entry {fmtUsd(pos.entry)}
                          {pos.currentPrice !== undefined ? ` → ${fmtUsd(pos.currentPrice)}` : ''}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  {pos.returnPct !== undefined ? (
                    <View
                      style={{
                        backgroundColor: retUp ? WIDGET_COLORS.greenBg : WIDGET_COLORS.redBg,
                        borderRadius: 999,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                      }}
                    >
                      <Text style={{ color: retUp ? WIDGET_COLORS.greenText : WIDGET_COLORS.red, fontSize: 11, fontWeight: '800' }}>
                        {retUp ? '+' : ''}
                        {pos.returnPct.toFixed(1)}%
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              )
            })}
          </View>
        ) : (
          <View className="rounded-2xl bg-surface px-3 py-2.5">
            <Text className="text-xs text-muted">No open positions tracked right now.</Text>
          </View>
        )}

        <View className="flex-row gap-2">
          <Pressable
            accessibilityRole="button"
            className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-surface py-2.5"
            onPress={() => {
              haptic()
              onAction({ text: `Show latest trade calls from ${card.name}`, type: 'reply' })
            }}
          >
            <Ionicons color={WIDGET_COLORS.blue} name="megaphone-outline" size={14} />
            <Text className="text-xs font-bold text-foreground">Latest X Calls</Text>
          </Pressable>
          {card.profileUrl ? (
            <Pressable
              accessibilityRole="button"
              className="flex-row items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2.5"
              onPress={() => {
                haptic()
                void Linking.openURL(card.profileUrl!)
              }}
            >
              <Text className="text-xs font-bold text-accent-foreground">Profile</Text>
              <Ionicons color="#fff" name="open-outline" size={13} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  )
}

/** 4. KOL Alpha Call Feed Card. */
export function CallsCardView({
  card,
  onAction,
}: {
  card: CallsCard
  onAction: (action: BotAction) => void
}) {
  const { glass, isDark, mutedColor } = useTheme()
  const now = useNow(60_000)

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurfaceStyle(isDark, glass)}>
      <WidgetHeader
        accent={WIDGET_COLORS.blue}
        accentBg={WIDGET_COLORS.blueBg}
        icon="megaphone-outline"
        right={`${card.items.length} posts`}
        title={card.title}
      />

      {card.items.map((item, index) => {
        const age = relativeIso(item.at, now)
        return (
          <View
            className="gap-2 px-4 py-3"
            key={`${item.trader}-${index}`}
            style={index < card.items.length - 1 ? { borderBottomColor: WIDGET_COLORS.hairline, borderBottomWidth: 1 } : undefined}
          >
            <View className="flex-row items-center justify-between gap-2">
              <Pressable
                className="flex-1 flex-row items-center gap-2"
                onPress={() => {
                  haptic()
                  onAction({ text: `Show full profile and open positions for ${item.trader}`, type: 'reply' })
                }}
              >
                <View
                  style={{
                    alignItems: 'center',
                    backgroundColor: WIDGET_COLORS.blueBg,
                    borderRadius: 999,
                    height: 26,
                    justifyContent: 'center',
                    width: 26,
                  }}
                >
                  <Text style={{ color: WIDGET_COLORS.blue, fontSize: 11, fontWeight: '800' }}>
                    {item.trader.slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <Text className="text-sm font-bold text-foreground" numberOfLines={1}>
                  {item.trader}
                </Text>
                {age ? <Text className="text-[11px] text-muted">· {age}</Text> : null}
              </Pressable>
              {item.url ? (
                <Pressable
                  className="flex-row items-center gap-1 rounded-full bg-surface px-2.5 py-1"
                  onPress={() => {
                    haptic()
                    void Linking.openURL(item.url!)
                  }}
                >
                  <Text className="text-[10px] font-semibold text-muted">Post</Text>
                  <Ionicons color={mutedColor} name="open-outline" size={11} />
                </Pressable>
              ) : null}
            </View>

            {item.calls.length ? (
              <View className="flex-row flex-wrap gap-1.5">
                {item.calls.map((call, cIdx) => {
                  const isShort = call.direction?.toLowerCase().includes('short') || call.direction?.toLowerCase().includes('bear')
                  const isLong = call.direction?.toLowerCase().includes('long') || call.direction?.toLowerCase().includes('bull')
                  const bg = isShort ? WIDGET_COLORS.redBg : isLong ? WIDGET_COLORS.greenBg : WIDGET_COLORS.blueBg
                  const fg = isShort ? WIDGET_COLORS.red : isLong ? WIDGET_COLORS.greenText : WIDGET_COLORS.blue
                  return (
                    <Pressable
                      key={`${call.asset}-${cIdx}`}
                      onPress={() => {
                        haptic()
                        onAction({ text: `Check ${call.asset} positioning and Solana price`, type: 'reply' })
                      }}
                      style={{
                        backgroundColor: bg,
                        borderRadius: 999,
                        paddingHorizontal: 9,
                        paddingVertical: 3.5,
                      }}
                    >
                      <Text style={{ color: fg, fontSize: 11, fontWeight: '700' }}>
                        {call.direction ? `${call.direction.toUpperCase()} ` : ''}
                        {call.asset}
                        {call.price !== undefined ? ` @ ${fmtUsd(call.price)}` : ''}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            ) : null}

            {item.post ? (
              <Text className="text-[13px] leading-[18px] text-foreground/85" numberOfLines={3}>
                “{item.post}”
              </Text>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

/** 5. Asset Positioning (Long vs Short Sentiment Gauge) Card. */
export function PositioningCardView({
  card,
  onAction,
}: {
  card: PositioningCard
  onAction: (action: BotAction) => void
}) {
  const { glass, isDark } = useTheme()
  const longPct = card.longPct ?? 50
  const shortPct = card.shortPct ?? Math.max(0, 100 - longPct)

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurfaceStyle(isDark, glass)}>
      <WidgetHeader
        accent={longPct >= 50 ? WIDGET_COLORS.green : WIDGET_COLORS.red}
        accentBg={longPct >= 50 ? WIDGET_COLORS.greenBg : WIDGET_COLORS.redBg}
        icon="analytics-outline"
        right={card.bias ?? (longPct >= 55 ? 'Net Long' : longPct <= 45 ? 'Net Short' : 'Balanced')}
        title={`${card.symbol} KOL Positioning`}
      />

      <View className="gap-3.5 p-4">
        <TugOfWarBar
          leftLabel={`Long ${longPct}%${card.longCount !== undefined ? ` (${card.longCount})` : ''}`}
          leftPct={longPct}
          rightLabel={`Short ${shortPct}%${card.shortCount !== undefined ? ` (${card.shortCount})` : ''}`}
        />

        {card.topLong.length || card.topShort.length ? (
          <View className="gap-2.5">
            {card.topLong.length ? (
              <View className="gap-1.5">
                <Text className="text-[11px] font-bold uppercase tracking-wider text-muted">Top Bulls</Text>
                <View className="flex-row flex-wrap gap-1.5">
                  {card.topLong.map((name) => (
                    <Pressable
                      key={`long-${name}`}
                      onPress={() => {
                        haptic()
                        onAction({ text: `Show full profile and open positions for ${name}`, type: 'reply' })
                      }}
                      style={{
                        backgroundColor: WIDGET_COLORS.greenBg,
                        borderRadius: 999,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                      }}
                    >
                      <Text style={{ color: WIDGET_COLORS.greenText, fontSize: 11, fontWeight: '700' }}>{name}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {card.topShort.length ? (
              <View className="gap-1.5">
                <Text className="text-[11px] font-bold uppercase tracking-wider text-muted">Top Bears</Text>
                <View className="flex-row flex-wrap gap-1.5">
                  {card.topShort.map((name) => (
                    <Pressable
                      key={`short-${name}`}
                      onPress={() => {
                        haptic()
                        onAction({ text: `Show full profile and open positions for ${name}`, type: 'reply' })
                      }}
                      style={{
                        backgroundColor: WIDGET_COLORS.redBg,
                        borderRadius: 999,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                      }}
                    >
                      <Text style={{ color: WIDGET_COLORS.red, fontSize: 11, fontWeight: '700' }}>{name}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        <View className="flex-row gap-2">
          <Pressable
            accessibilityRole="button"
            className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-surface py-2.5"
            onPress={() => {
              haptic()
              onAction({ text: `What are the main bull and bear theses for ${card.symbol}?`, type: 'reply' })
            }}
          >
            <Ionicons color={WIDGET_COLORS.blue} name="chatbubbles-outline" size={14} />
            <Text className="text-xs font-bold text-foreground">Bull & Bear Theses</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            className="flex-row items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2.5"
            onPress={() => {
              haptic()
              onAction({ text: `Find ${card.symbol} on Solana and show its price and liquidity`, type: 'reply' })
            }}
          >
            <Text className="text-xs font-bold text-accent-foreground">Trade {card.symbol}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

/** 6. Bull vs Bear Theses Debate Card. */
export function ThesesCardView({
  card,
  onAction,
}: {
  card: ThesesCard
  onAction: (action: BotAction) => void
}) {
  const { glass, isDark } = useTheme()

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurfaceStyle(isDark, glass)}>
      <WidgetHeader
        accent={WIDGET_COLORS.amber}
        accentBg={WIDGET_COLORS.amberBg}
        icon="git-compare-outline"
        right={`${card.items.length} views`}
        title={`${card.asset} Bull vs Bear`}
      />

      <View className="gap-2.5 p-4">
        {card.items.map((item, index) => {
          const isBull = item.side === 'long'
          const isBear = item.side === 'short'
          const accent = isBull ? WIDGET_COLORS.green : isBear ? WIDGET_COLORS.red : WIDGET_COLORS.blue
          const bg = isBull ? WIDGET_COLORS.greenBg : isBear ? WIDGET_COLORS.redBg : WIDGET_COLORS.blueBg
          const textColor = isBull ? WIDGET_COLORS.greenText : isBear ? WIDGET_COLORS.red : WIDGET_COLORS.blue
          return (
            <View
              className="gap-1.5 rounded-2xl bg-surface p-3"
              key={`${item.title}-${index}`}
              style={{ borderLeftColor: accent, borderLeftWidth: 3 }}
            >
              <View className="flex-row items-center justify-between gap-2">
                <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <Text style={{ color: textColor, fontSize: 10, fontWeight: '800' }}>
                    {isBull ? 'BULL CASE' : isBear ? 'BEAR CASE' : 'NEUTRAL'}
                  </Text>
                </View>
                {item.backers !== undefined ? (
                  <Text className="font-mono text-[11px] font-semibold text-muted">{item.backers} backers</Text>
                ) : null}
              </View>
              <Text className="text-sm font-bold text-foreground">{item.title}</Text>
              {item.statement ? (
                <Text className="text-xs leading-[17px] text-muted" numberOfLines={3}>
                  {item.statement}
                </Text>
              ) : null}
            </View>
          )
        })}

        <Pressable
          accessibilityRole="button"
          className="flex-row items-center justify-center gap-1.5 rounded-full bg-surface py-2.5"
          onPress={() => {
            haptic()
            onAction({ text: `Check current trader positioning on ${card.asset}`, type: 'reply' })
          }}
        >
          <Ionicons color={WIDGET_COLORS.blue} name="analytics-outline" size={14} />
          <Text className="text-xs font-bold text-foreground">See Live Long / Short Split</Text>
        </Pressable>
      </View>
    </View>
  )
}

/** 7. Market Signals Radar Card. */
export function SignalsCardView({
  card,
  onAction,
}: {
  card: SignalsCard
  onAction: (action: BotAction) => void
}) {
  const { glass, isDark, mutedColor } = useTheme()
  const meta =
    card.view === 'smart_money'
      ? { accent: WIDGET_COLORS.purple, bg: WIDGET_COLORS.purpleBg, icon: 'diamond-outline' as const, tag: 'Smart Money' }
      : card.view === 'crowd_fade'
        ? { accent: WIDGET_COLORS.amber, bg: WIDGET_COLORS.amberBg, icon: 'contrast-outline' as const, tag: 'Contrarian' }
        : card.view === 'early_opportunities'
          ? { accent: WIDGET_COLORS.green, bg: WIDGET_COLORS.greenBg, icon: 'flash-outline' as const, tag: 'Early Movers' }
          : { accent: WIDGET_COLORS.blue, bg: WIDGET_COLORS.blueBg, icon: 'trending-up-outline' as const, tag: '7D Shift' }

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurfaceStyle(isDark, glass)}>
      <WidgetHeader accent={meta.accent} accentBg={meta.bg} icon={meta.icon} right={meta.tag} title={card.title} />

      {card.items.map((item, index) => {
        const dirLower = item.direction?.toLowerCase() ?? ''
        const isBear = dirLower.includes('short') || dirLower.includes('bear') || dirLower.includes('fade')
        const isBull = dirLower.includes('long') || dirLower.includes('bull')
        return (
          <Pressable
            className="gap-2 px-4 py-3"
            key={`${item.symbol}-${index}`}
            onPress={() => {
              haptic()
              onAction({ text: `Check ${item.symbol} KOL positioning and Solana token details`, type: 'reply' })
            }}
            style={index < card.items.length - 1 ? { borderBottomColor: WIDGET_COLORS.hairline, borderBottomWidth: 1 } : undefined}
          >
            <View className="flex-row items-center justify-between gap-2">
              <View className="flex-1 flex-row items-center gap-2">
                <View
                  style={{
                    alignItems: 'center',
                    backgroundColor: meta.bg,
                    borderRadius: 10,
                    height: 30,
                    justifyContent: 'center',
                    width: 30,
                  }}
                >
                  <Text style={{ color: meta.accent, fontSize: 11, fontWeight: '800' }}>{index + 1}</Text>
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-bold text-foreground" numberOfLines={1}>
                    {item.symbol}
                  </Text>
                  <Text className="text-[11px] text-muted" numberOfLines={1}>
                    {item.asset}
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center gap-1.5">
                {item.direction ? (
                  <View
                    style={{
                      backgroundColor: isBear ? WIDGET_COLORS.redBg : isBull ? WIDGET_COLORS.greenBg : meta.bg,
                      borderRadius: 999,
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                    }}
                  >
                    <Text
                      style={{
                        color: isBear ? WIDGET_COLORS.red : isBull ? WIDGET_COLORS.greenText : meta.accent,
                        fontSize: 10,
                        fontWeight: '800',
                      }}
                    >
                      {item.direction.toUpperCase()}
                    </Text>
                  </View>
                ) : null}
                <Ionicons color={mutedColor} name="chevron-forward" size={14} />
              </View>
            </View>

            {item.metrics.length ? (
              <View className="flex-row flex-wrap gap-1.5">
                {item.metrics.map((m) => (
                  <View className="flex-row items-center gap-1 rounded-lg bg-surface px-2 py-1" key={m.label}>
                    <Text className="text-[10px] text-muted">{m.label}</Text>
                    <Text className="font-mono text-[11px] font-bold text-foreground">{m.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}
