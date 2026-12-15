import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useRef, useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { fmtAge, fmtAmount, fmtPct, fmtUsd, short } from '@/features/swarm/data-access/format'
import type {
  ActivityCard,
  BotAction,
  BotCard,
  QuoteCard,
  StocksCard,
  TokenAuditCard,
  TokenCardItem,
  TradersCard,
  WalletCard,
} from '@/features/swarm/data-access/swarm-types'
import { SwarmUiDcaTicket } from '@/features/swarm/ui/swarm-ui-dca-ticket'
import { SwarmUiLimitTicket } from '@/features/swarm/ui/swarm-ui-limit-ticket'
import type { BuyMode } from '@/features/swarm/ui/swarm-ui-picker-parts'
import { SwarmUiSwapTicket } from '@/features/swarm/ui/swarm-ui-swap-ticket'
import {
  MorphChevron,
  MorphHeight,
  setScrubbing,
  SwarmUiTokenMorph,
  type TokenOpenHandler,
  useTokenMorph,
  type ViewRef,
} from '@/features/swarm/ui/swarm-ui-token-morph'
import { SwarmUiWatchPicker } from '@/features/swarm/ui/swarm-ui-watch-picker'
import {
  CallsCardView,
  DonutRing,
  HoldersCardView,
  PositioningCardView,
  ScoreRing,
  SignalsCardView,
  ThesesCardView,
  TraderProfileCardView,
  TradesCardView,
  TugOfWarBar,
  WIDGET_COLORS,
  WidgetHeader,
} from '@/features/swarm/ui/swarm-ui-widgets'

const {
  alloc: ALLOC_COLORS,
  amber: AMBER,
  amberBg: AMBER_BG,
  amberText: AMBER_TEXT,
  blue: BLUE,
  blueBg: BLUE_BG,
  green: GREEN,
  greenBg: GREEN_BG,
  greenText: GREEN_TEXT,
  hairline: HAIRLINE,
  purple: PURPLE,
  purpleBg: PURPLE_BG,
  red: RED,
  redBg: RED_BG,
} = WIDGET_COLORS

const SOL_MINT = 'So11111111111111111111111111111111111111112'

function cardSurface(isDark: boolean, glass: Record<string, unknown>) {
  return {
    ...glass,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(15, 23, 42, 0.07)',
    borderWidth: 1,
  }
}

function formatDex(dex?: string) {
  if (!dex) return ''
  return dex
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .slice(0, 14)
}

function TokenAvatar({ image, size = 40, symbol }: { image?: string; size?: number; symbol: string }) {
  return (
    <View
      className="items-center justify-center overflow-hidden rounded-full bg-surface"
      style={{ height: size, width: size }}
    >
      <Text className="text-xs font-bold text-muted">{symbol.slice(0, 2).toUpperCase()}</Text>
      {image ? (
        <Image
          source={{ uri: image }}
          style={{ borderRadius: size / 2, height: size, left: 0, position: 'absolute', top: 0, width: size }}
        />
      ) : null}
    </View>
  )
}

function PctBadge({ label, value }: { label?: string; value: number }) {
  const up = value >= 0
  return (
    <View
      style={{
        backgroundColor: up ? GREEN_BG : RED_BG,
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 2.5,
      }}
    >
      <Text style={{ color: up ? GREEN_TEXT : RED, fontSize: 11, fontWeight: '700' }}>
        {fmtPct(value)}
        {label ? ` ${label}` : ''}
      </Text>
    </View>
  )
}

function MetricChip({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center gap-1 rounded-lg bg-surface px-2 py-1">
      <Text className="text-[11px] text-muted">{label}</Text>
      <Text className="font-mono text-[11px] font-semibold text-foreground">{value}</Text>
    </View>
  )
}

function TokenRow({
  divider,
  item,
  onOpenToken,
}: {
  divider: boolean
  item: TokenCardItem
  onOpenToken: TokenOpenHandler
}) {
  const { foregroundColor, mutedColor } = useTheme()
  const token = { mint: item.mint, pool: item.pool, priceUsd: item.priceUsd, symbol: item.symbol }
  const anchor = useRef<ViewRef>(null)
  const morph = useTokenMorph(token, onOpenToken, anchor)
  const pct = item.change1hPct ?? item.change24hPct
  const pctLabel = item.change1hPct !== undefined ? '1h' : '24h'
  const metaParts = [formatDex(item.dex), item.ageMinutes !== undefined ? fmtAge(item.ageMinutes) : ''].filter(Boolean)
  const totalTrades = (item.buys1h ?? 0) + (item.sells1h ?? 0)
  const buyPct = totalTrades > 0 ? Math.round(((item.buys1h ?? 0) / totalTrades) * 100) : 50

  // The top line stays where it is while the rest of the row unfolds into the token page beneath it.
  const collapsed = (
    <Pressable
      accessibilityHint={`Unfolds ${item.symbol} chart and audit`}
      accessibilityRole="button"
      className="px-4 pb-3.5"
      onPress={morph.toggle}
    >
      <View className="mt-2.5 flex-row flex-wrap items-center gap-1.5">
        {item.liquidityUsd !== undefined ? <MetricChip label="Liq" value={fmtUsd(item.liquidityUsd)} /> : null}
        {item.volume1hUsd !== undefined ? (
          <MetricChip label="1h Vol" value={fmtUsd(item.volume1hUsd)} />
        ) : item.volume24hUsd !== undefined ? (
          <MetricChip label="24h Vol" value={fmtUsd(item.volume24hUsd)} />
        ) : null}
        {item.fdvUsd !== undefined ? <MetricChip label="FDV" value={fmtUsd(item.fdvUsd)} /> : null}
        {item.mintAuthorityDisabled === false ? (
          <View style={{ backgroundColor: RED_BG, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text style={{ color: RED, fontSize: 10, fontWeight: '700' }}>Mint Live</Text>
          </View>
        ) : item.mintAuthorityDisabled && item.freezeAuthorityDisabled ? (
          <View style={{ backgroundColor: GREEN_BG, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text style={{ color: GREEN_TEXT, fontSize: 10, fontWeight: '700' }}>Auth Revoked</Text>
          </View>
        ) : null}
      </View>

      {totalTrades > 0 ? (
        <View className="mt-2.5">
          <TugOfWarBar
            leftLabel={`${buyPct}% buys (${item.buys1h ?? 0})`}
            leftPct={buyPct}
            rightLabel={`${item.sells1h ?? 0} sells`}
          />
        </View>
      ) : null}

      <View className="mt-2.5 flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-1.5">
          <Pressable
            accessibilityLabel={`Quick buy ${item.symbol}`}
            accessibilityRole="button"
            className="flex-row items-center gap-1 rounded-full bg-accent px-3 py-1.5"
            hitSlop={4}
            onPress={(event) => {
              event.stopPropagation()
              morph.swap({ side: 'buy' })
            }}
          >
            <Ionicons color="#fff" name="swap-horizontal" size={12} />
            <Text className="text-[11px] font-bold text-accent-foreground">Swap</Text>
          </Pressable>
          <Pressable
            accessibilityLabel={`Set alert for ${item.symbol}`}
            accessibilityRole="button"
            className="flex-row items-center gap-1 rounded-full bg-surface px-3 py-1.5"
            hitSlop={4}
            onPress={(event) => {
              event.stopPropagation()
              morph.alert()
            }}
          >
            <Ionicons color={foregroundColor} name="notifications-outline" size={12} />
            <Text className="text-[11px] font-semibold text-foreground">Alert</Text>
          </Pressable>
        </View>
        <View className="flex-row items-center gap-0.5">
          <Text className="text-[11px] font-semibold text-muted">Chart & Audit</Text>
          <Ionicons color={mutedColor} name="chevron-down" size={13} />
        </View>
      </View>
    </Pressable>
  )

  return (
    <View ref={anchor} style={divider ? { borderBottomColor: HAIRLINE, borderBottomWidth: 1 } : undefined}>
      <Pressable
        accessibilityHint={morph.open ? `Folds ${item.symbol} back into a row` : `Unfolds ${item.symbol} chart and audit`}
        accessibilityRole="button"
        accessibilityState={{ expanded: morph.open }}
        className="flex-row items-center gap-3 px-4 pt-3.5"
        onPress={morph.toggle}
      >
        <View>
          <TokenAvatar image={item.image} size={42} symbol={item.symbol} />
          {item.verified ? (
            <View
              style={{
                alignItems: 'center',
                backgroundColor: BLUE,
                borderRadius: 999,
                bottom: -1,
                height: 16,
                justifyContent: 'center',
                position: 'absolute',
                right: -1,
                width: 16,
              }}
            >
              <Ionicons color="#fff" name="checkmark" size={10} />
            </View>
          ) : null}
        </View>

        <View className="flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Text className="text-[15px] font-extrabold text-foreground" numberOfLines={1}>
              {item.symbol}
            </Text>
            {metaParts.length ? (
              <Text className="text-[11px] font-medium text-muted" numberOfLines={1}>
                {metaParts.join(' · ')}
              </Text>
            ) : null}
          </View>
          <Text className="text-xs text-muted" numberOfLines={1}>
            {item.name}
          </Text>
        </View>

        {morph.open ? (
          <MorphChevron open />
        ) : (
          <View className="items-end gap-1">
            {item.priceUsd !== undefined ? (
              <Text className="font-mono text-[13px] font-bold text-foreground">{fmtUsd(item.priceUsd)}</Text>
            ) : null}
            {pct !== undefined ? <PctBadge label={pctLabel} value={pct} /> : null}
          </View>
        )}
      </Pressable>

      <SwarmUiTokenMorph collapsed={collapsed} onClose={morph.close} open={morph.open} token={token} />
    </View>
  )
}

function AuditTile({
  label,
  tone,
  value,
}: {
  label: string
  tone: 'good' | 'warn' | 'bad' | 'neutral'
  value: string
}) {
  const { foregroundColor } = useTheme()
  const color =
    tone === 'good' ? GREEN_TEXT : tone === 'bad' ? RED : tone === 'warn' ? AMBER_TEXT : foregroundColor
  return (
    <View className="w-[48%] rounded-2xl bg-surface px-3 py-2.5">
      <Text className="text-[11px] text-muted">{label}</Text>
      <Text style={{ color, fontSize: 13, fontWeight: '700', marginTop: 2 }}>{value}</Text>
    </View>
  )
}

function AuditCardView({
  card,
  onOpenToken,
}: {
  card: TokenAuditCard
  onOpenToken: TokenOpenHandler
}) {
  const { foregroundColor, glass, isDark } = useTheme()
  const token = { mint: card.mint, pool: card.pool, priceUsd: card.priceUsd, symbol: card.symbol }
  const anchor = useRef<ViewRef>(null)
  const morph = useTokenMorph(token, onOpenToken, anchor)
  const riskMeta =
    card.riskLevel === 'high'
      ? { badge: RED_BG, bar: RED, label: 'High Risk', text: RED }
      : card.riskLevel === 'medium'
        ? { badge: AMBER_BG, bar: AMBER, label: 'Caution', text: AMBER_TEXT }
        : { badge: GREEN_BG, bar: GREEN, label: 'Low Risk', text: GREEN_TEXT }

  const authLabel = (value: string) => (value === 'no' ? 'Revoked' : value === 'yes' ? 'Enabled' : 'Unknown')
  const authTone = (value: string): 'good' | 'warn' | 'bad' =>
    value === 'no' ? 'good' : value === 'yes' ? 'bad' : 'warn'

  const collapsed = (
    <Pressable
      accessibilityHint={`Unfolds ${card.symbol} chart and holders`}
      accessibilityRole="button"
      className="gap-3 px-4 pb-4 pt-3"
      onPress={morph.toggle}
    >
      <View className="flex-row flex-wrap justify-between gap-2">
        <AuditTile label="Mint authority" tone={authTone(card.mintAuth)} value={authLabel(card.mintAuth)} />
        <AuditTile label="Freeze authority" tone={authTone(card.freezeAuth)} value={authLabel(card.freezeAuth)} />
        <AuditTile
          label="Top 10 holders"
          tone={
            card.top10Pct === undefined ? 'warn' : card.top10Pct > 50 ? 'bad' : card.top10Pct > 30 ? 'warn' : 'good'
          }
          value={card.top10Pct !== undefined ? `${card.top10Pct.toFixed(1)}%` : 'Unreported'}
        />
        <AuditTile
          label="Dev holding"
          tone={
            card.devHoldingPct === undefined
              ? 'neutral'
              : card.devHoldingPct > 10
                ? 'bad'
                : card.devHoldingPct > 3
                  ? 'warn'
                  : 'good'
          }
          value={card.devHoldingPct !== undefined ? `${card.devHoldingPct.toFixed(1)}%` : 'n/a'}
        />
      </View>

      <View className="flex-row justify-between rounded-2xl bg-surface px-3.5 py-2.5">
        <View>
          <Text className="text-[11px] text-muted">Liquidity</Text>
          <Text className="font-mono text-xs font-semibold text-foreground">
            {card.liquidityUsd !== undefined ? fmtUsd(card.liquidityUsd) : 'n/a'}
          </Text>
        </View>
        <View>
          <Text className="text-[11px] text-muted">FDV</Text>
          <Text className="font-mono text-xs font-semibold text-foreground">
            {card.fdvUsd !== undefined ? fmtUsd(card.fdvUsd) : 'n/a'}
          </Text>
        </View>
        <View>
          <Text className="text-[11px] text-muted">24h Vol</Text>
          <Text className="font-mono text-xs font-semibold text-foreground">
            {card.volume24hUsd !== undefined ? fmtUsd(card.volume24hUsd) : 'n/a'}
          </Text>
        </View>
        <View>
          <Text className="text-[11px] text-muted">Holders</Text>
          <Text className="font-mono text-xs font-semibold text-foreground">
            {card.holders !== undefined ? card.holders.toLocaleString() : 'n/a'}
          </Text>
        </View>
      </View>

      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityRole="button"
          className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-surface py-2.5"
          onPress={morph.toggle}
        >
          <Ionicons color={BLUE} name="stats-chart-outline" size={14} />
          <Text className="text-xs font-bold text-foreground">Chart & Holders</Text>
        </Pressable>
        <Pressable
          accessibilityLabel={`Set alert for ${card.symbol}`}
          accessibilityRole="button"
          className="h-10 w-10 items-center justify-center rounded-full bg-surface"
          onPress={(event) => {
            event.stopPropagation()
            morph.alert()
          }}
        >
          <Ionicons color={foregroundColor} name="notifications-outline" size={16} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          className="rounded-full bg-accent px-5 py-2.5"
          onPress={(event) => {
            event.stopPropagation()
            morph.swap({ side: 'buy' })
          }}
        >
          <Text className="text-xs font-bold text-accent-foreground">Swap</Text>
        </Pressable>
      </View>
    </Pressable>
  )

  return (
    <View className="overflow-hidden rounded-[24px]" ref={anchor} style={cardSurface(isDark, glass)}>
      <WidgetHeader
        accent={riskMeta.bar}
        accentBg={riskMeta.badge}
        icon="shield-checkmark-outline"
        right={riskMeta.label}
        title="Solana Security Audit"
      />

      <Pressable
        accessibilityHint={morph.open ? `Folds ${card.symbol} back into its audit` : `Unfolds ${card.symbol} chart and holders`}
        accessibilityRole="button"
        accessibilityState={{ expanded: morph.open }}
        className="flex-row items-center gap-3 px-4 pt-4"
        onPress={morph.toggle}
      >
        <TokenAvatar image={card.image} size={46} symbol={card.symbol} />
        <View className="flex-1">
          <View className="flex-row items-center gap-1.5">
            <Text className="text-lg font-extrabold text-foreground" numberOfLines={1}>
              {card.symbol}
            </Text>
            {card.verified ? <Ionicons color={BLUE} name="checkmark-circle" size={16} /> : null}
          </View>
          <Text className="text-xs text-muted" numberOfLines={1}>
            {card.name} · {short(card.mint, 4)}
          </Text>
          {card.priceUsd !== undefined && !morph.open ? (
            <Text className="mt-0.5 font-mono text-sm font-bold text-foreground">{fmtUsd(card.priceUsd)}</Text>
          ) : null}
        </View>
        {morph.open ? (
          <MorphChevron open />
        ) : (
          <ScoreRing color={riskMeta.bar} score={card.riskScore} size={56} strokeWidth={5.5} />
        )}
      </Pressable>

      <SwarmUiTokenMorph collapsed={collapsed} onClose={morph.close} open={morph.open} token={token} />
    </View>
  )
}

/** One holding in a wallet card. Tapping it unfolds that token's page inside the row. */
function HoldingRow({
  color,
  holding,
  onOpenToken,
}: {
  color: string
  holding: WalletCard['holdings'][number]
  onOpenToken: TokenOpenHandler
}) {
  const token = { mint: holding.mint, symbol: holding.symbol }
  const anchor = useRef<ViewRef>(null)
  const morph = useTokenMorph(token, onOpenToken, anchor)

  return (
    <View
      className={morph.open ? 'overflow-hidden rounded-2xl' : 'overflow-hidden rounded-2xl bg-surface'}
      ref={anchor}
      style={morph.open ? { borderColor: HAIRLINE, borderWidth: 1 } : undefined}
    >
      <Pressable
        accessibilityHint={morph.open ? `Folds ${holding.symbol}` : `Unfolds ${holding.symbol} chart and audit`}
        accessibilityRole="button"
        accessibilityState={{ expanded: morph.open }}
        className="flex-row items-center justify-between px-3 py-2.5"
        onPress={morph.toggle}
      >
        <View className="flex-row items-center gap-2.5">
          <View style={{ backgroundColor: color, borderRadius: 999, height: 9, width: 9 }} />
          <View>
            <Text className="text-sm font-bold text-foreground">{holding.symbol}</Text>
            <Text className="font-mono text-[11px] text-muted">{fmtAmount(holding.amount)}</Text>
          </View>
        </View>
        <View className="flex-row items-center gap-1.5">
          {holding.valueUsd !== undefined ? (
            <Text className="font-mono text-sm font-semibold text-foreground">{fmtUsd(holding.valueUsd)}</Text>
          ) : null}
          <MorphChevron open={morph.open} />
        </View>
      </Pressable>

      <SwarmUiTokenMorph collapsed={null} onClose={morph.close} open={morph.open} token={token} />
    </View>
  )
}

function WalletCardView({
  card,
  onAction,
  onOpenToken,
}: {
  card: WalletCard
  onAction: (action: BotAction) => void
  onOpenToken: TokenOpenHandler
}) {
  const { glass, isDark, mutedColor } = useTheme()
  // "Watch Trades" turns into the picker for how big a trade is worth an alert, here in the card.
  const [watching, setWatching] = useState(false)
  const segments = card.holdings
    .filter((h) => (h.valueUsd ?? 0) > 0)
    .map((holding, index) => ({
      color: ALLOC_COLORS[index % ALLOC_COLORS.length],
      value: holding.valueUsd ?? 0,
    }))

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurface(isDark, glass)}>
      <WidgetHeader
        accent={BLUE}
        accentBg={BLUE_BG}
        icon="wallet-outline"
        right={short(card.wallet, 4)}
        title="Solana Wallet Portfolio"
      />

      <View className="gap-3.5 p-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 gap-1">
            <Text className="text-xs font-medium text-muted">Total Holdings</Text>
            <Text className="font-mono text-2xl font-extrabold text-foreground">{fmtUsd(card.totalUsd)}</Text>
            <Pressable
              className="mt-0.5 flex-row items-center gap-1 self-start rounded-full bg-surface px-2.5 py-1"
              onPress={() => void Linking.openURL(`https://solscan.io/account/${card.wallet}`)}
            >
              <Text className="font-mono text-[11px] font-medium text-muted">{short(card.wallet, 5)}</Text>
              <Ionicons color={mutedColor} name="open-outline" size={11} />
            </Pressable>
          </View>
          {segments.length ? (
            <DonutRing
              centerSub="Assets"
              centerTitle={String(card.holdings.length)}
              segments={segments}
              size={76}
              strokeWidth={8.5}
            />
          ) : null}
        </View>

        <View className="gap-1.5">
          {card.holdings.map((holding, index) => (
            <HoldingRow
              color={ALLOC_COLORS[index % ALLOC_COLORS.length]}
              holding={holding}
              key={holding.mint}
              onOpenToken={onOpenToken}
            />
          ))}
        </View>

        <MorphHeight>
          {watching ? (
            <SwarmUiWatchPicker
              flush
              mode="both"
              onClose={() => setWatching(false)}
              onDragChange={setScrubbing}
              wallet={card.wallet}
            />
          ) : (
            <View className="flex-row gap-2">
              <Pressable
                accessibilityRole="button"
                className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-surface py-2.5"
                onPress={() => {
                  haptic()
                  onAction({ text: `Show recent transactions for wallet ${card.wallet}`, type: 'reply' })
                }}
              >
                <Ionicons color={BLUE} name="time-outline" size={14} />
                <Text className="text-xs font-bold text-foreground">Activity</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-accent py-2.5"
                onPress={() => {
                  haptic()
                  setWatching(true)
                }}
              >
                <Ionicons color="#fff" name="notifications-outline" size={14} />
                <Text className="text-xs font-bold text-accent-foreground">Watch Trades</Text>
              </Pressable>
            </View>
          )}
        </MorphHeight>
      </View>
    </View>
  )
}

function ActivityCardView({ card }: { card: ActivityCard }) {
  const { glass, isDark, mutedColor } = useTheme()
  const [watching, setWatching] = useState(false)
  const iconForType = (type?: string): keyof typeof Ionicons.glyphMap => {
    const t = (type ?? '').toLowerCase()
    if (t.includes('swap')) return 'swap-horizontal'
    if (t.includes('transfer')) return 'send-outline'
    if (t.includes('stake')) return 'layers-outline'
    return 'receipt-outline'
  }

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurface(isDark, glass)}>
      <WidgetHeader
        accent={BLUE}
        accentBg={BLUE_BG}
        icon="time-outline"
        right={short(card.wallet, 4)}
        title="On-Chain Activity Feed"
      />
      {card.items.map((item, index) => (
        <Pressable
          className="gap-1.5 px-4 py-3"
          key={`${item.signature}-${index}`}
          onPress={() => void Linking.openURL(`https://solscan.io/tx/${item.signature}`)}
          style={index < card.items.length - 1 ? { borderBottomColor: HAIRLINE, borderBottomWidth: 1 } : undefined}
        >
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-2">
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: item.failed ? RED_BG : BLUE_BG,
                  borderRadius: 8,
                  height: 24,
                  justifyContent: 'center',
                  width: 24,
                }}
              >
                <Ionicons color={item.failed ? RED : BLUE} name={iconForType(item.type)} size={13} />
              </View>
              <Text className="text-xs font-bold uppercase text-foreground">{item.type || 'Tx'}</Text>
              {item.protocol ? (
                <View style={{ backgroundColor: PURPLE_BG, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1.5 }}>
                  <Text style={{ color: PURPLE, fontSize: 10, fontWeight: '700' }}>{item.protocol}</Text>
                </View>
              ) : null}
            </View>
            <View className="flex-row items-center gap-1.5">
              {item.failed ? (
                <Text style={{ color: RED, fontSize: 10, fontWeight: '800' }}>FAILED</Text>
              ) : null}
              <Ionicons color={mutedColor} name="open-outline" size={12} />
            </View>
          </View>
          <Text className="text-[13px] leading-[18px] text-muted" numberOfLines={2}>
            {item.description}
          </Text>
        </Pressable>
      ))}
      <View className="px-4 py-3" style={{ borderTopColor: HAIRLINE, borderTopWidth: 1 }}>
        <MorphHeight>
          {watching ? (
            <SwarmUiWatchPicker
              flush
              onClose={() => setWatching(false)}
              onDragChange={setScrubbing}
              wallet={card.wallet}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              className="flex-row items-center justify-center gap-1.5 rounded-full bg-surface py-2.5"
              onPress={() => {
                haptic()
                setWatching(true)
              }}
            >
              <Ionicons color={BLUE} name="notifications-outline" size={14} />
              <Text className="text-xs font-bold text-foreground">Watch This Wallet Live</Text>
            </Pressable>
          )}
        </MorphHeight>
      </View>
    </View>
  )
}

function QuoteCardView({ card }: { card: QuoteCard }) {
  const { foregroundColor, glass, isDark } = useTheme()
  // The quote's own button turns into the swap ticket, prefilled with the quoted amount; a buy can switch to a
  // limit order or a DCA from there.
  const [ticket, setTicket] = useState<'dca' | 'limit' | 'swap' | null>(null)
  const switchBuy = (mode: BuyMode) => setTicket(mode === 'market' ? 'swap' : mode)
  const highImpact = (card.priceImpactPct ?? 0) >= 3
  const isSell = card.outputMint === SOL_MINT && card.inputMint !== SOL_MINT
  const swapMint = isSell ? card.inputMint : card.outputMint
  const swapSymbol = isSell ? card.inputSymbol : card.outputSymbol
  const rate = card.inputAmount > 0 ? card.outputAmount / card.inputAmount : 0

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurface(isDark, glass)}>
      <WidgetHeader
        accent={GREEN}
        accentBg={GREEN_BG}
        icon="swap-horizontal-outline"
        right={card.priceImpactPct !== undefined ? `Impact ${card.priceImpactPct.toFixed(2)}%` : 'Jupiter Route'}
        title="Live Swap Quote"
      />

      <View className="gap-3 p-4">
        <View className="gap-2">
          <View className="flex-row items-center justify-between rounded-2xl bg-surface px-3.5 py-3">
            <View>
              <Text className="text-[11px] font-medium text-muted">You pay</Text>
              <Text className="mt-0.5 font-mono text-lg font-extrabold text-foreground">
                {fmtAmount(card.inputAmount)} {card.inputSymbol}
              </Text>
            </View>
            <View className="rounded-full bg-background px-2.5 py-1">
              <Text className="text-xs font-bold text-foreground">{card.inputSymbol}</Text>
            </View>
          </View>

          <View className="-my-3.5 z-10 items-center">
            <View
              className="h-8 w-8 items-center justify-center rounded-full bg-background"
              style={{ borderColor: HAIRLINE, borderWidth: 1 }}
            >
              <Ionicons color={foregroundColor} name="arrow-down" size={15} />
            </View>
          </View>

          <View className="flex-row items-center justify-between rounded-2xl bg-surface px-3.5 py-3">
            <View>
              <Text className="text-[11px] font-medium text-muted">You receive</Text>
              <Text
                className="mt-0.5 font-mono text-lg font-extrabold"
                style={{ color: highImpact ? AMBER_TEXT : GREEN_TEXT }}
              >
                {fmtAmount(card.outputAmount)} {card.outputSymbol}
              </Text>
            </View>
            <View className="rounded-full bg-background px-2.5 py-1">
              <Text className="text-xs font-bold text-foreground">{card.outputSymbol}</Text>
            </View>
          </View>
        </View>

        <View className="flex-row items-center justify-between px-1">
          {rate > 0 ? (
            <Text className="font-mono text-[11px] text-muted">
              1 {card.inputSymbol} ≈ {fmtAmount(rate)} {card.outputSymbol}
            </Text>
          ) : null}
          {card.priceImpactPct !== undefined ? (
            <View
              style={{
                backgroundColor: highImpact ? RED_BG : GREEN_BG,
                borderRadius: 999,
                paddingHorizontal: 8,
                paddingVertical: 2,
              }}
            >
              <Text style={{ color: highImpact ? RED : GREEN_TEXT, fontSize: 10, fontWeight: '700' }}>
                {highImpact ? 'High Impact' : 'Clean Route'}
              </Text>
            </View>
          ) : null}
        </View>

        {card.route.length ? (
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Text className="text-[11px] text-muted">Via:</Text>
            {card.route.map((venue) => (
              <View className="rounded-full bg-surface px-2.5 py-0.5" key={venue}>
                <Text className="text-[11px] font-medium text-foreground">{venue}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <MorphHeight>
          {ticket === 'limit' ? (
            <SwarmUiLimitTicket
              flush
              mint={swapMint}
              onClose={() => setTicket(null)}
              onDragChange={setScrubbing}
              onSwitch={switchBuy}
              symbol={swapSymbol}
            />
          ) : ticket === 'dca' ? (
            <SwarmUiDcaTicket
              flush
              mint={swapMint}
              onClose={() => setTicket(null)}
              onDragChange={setScrubbing}
              onSwitch={switchBuy}
              symbol={swapSymbol}
            />
          ) : ticket ? (
            <SwarmUiSwapTicket
              flush
              intent={{
                amountSol: !isSell && card.inputMint === SOL_MINT ? card.inputAmount : undefined,
                side: isSell ? 'sell' : 'buy',
              }}
              mint={swapMint}
              onClose={() => setTicket(null)}
              onSwitch={switchBuy}
              symbol={swapSymbol}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              className="flex-row items-center justify-center gap-1.5 rounded-full bg-accent py-3"
              onPress={() => {
                haptic()
                setTicket('swap')
              }}
            >
              <Ionicons color="#fff" name="flash" size={14} />
              <Text className="text-sm font-bold text-accent-foreground">
                {isSell ? `Sell ${card.inputSymbol} for SOL` : `Swap to ${card.outputSymbol}`}
              </Text>
            </Pressable>
          )}
        </MorphHeight>
      </View>
    </View>
  )
}

function TradersCardView({
  card,
  onAction,
}: {
  card: TradersCard
  onAction: (action: BotAction) => void
}) {
  const { glass, isDark, mutedColor } = useTheme()
  const rankColors = ['#F59E0B', '#94A3B8', '#D97706']

  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurface(isDark, glass)}>
      <WidgetHeader
        accent={PURPLE}
        accentBg={PURPLE_BG}
        icon="trophy-outline"
        right="30D record"
        title={card.title}
      />
      {card.items.map((trader, index) => {
        const confBg =
          trader.confidence === 'high' ? GREEN_BG : trader.confidence === 'medium' ? BLUE_BG : AMBER_BG
        const confText =
          trader.confidence === 'high' ? GREEN_TEXT : trader.confidence === 'medium' ? BLUE : AMBER_TEXT
        const rankColor = rankColors[index] ?? mutedColor
        return (
          <Pressable
            className="gap-2 px-4 py-3.5"
            key={`${trader.name}-${index}`}
            onPress={() => {
              haptic()
              onAction({ text: `Show full profile and open positions for ${trader.name}`, type: 'reply' })
            }}
            style={index < card.items.length - 1 ? { borderBottomColor: HAIRLINE, borderBottomWidth: 1 } : undefined}
          >
            <View className="flex-row items-center justify-between gap-2">
              <View className="flex-1 flex-row items-center gap-2.5">
                <View
                  style={{
                    alignItems: 'center',
                    backgroundColor: index < 3 ? 'rgba(245, 158, 11, 0.14)' : 'rgba(128, 128, 128, 0.1)',
                    borderRadius: 10,
                    height: 30,
                    justifyContent: 'center',
                    width: 30,
                  }}
                >
                  <Text style={{ color: rankColor, fontSize: 12, fontWeight: '800' }}>#{index + 1}</Text>
                </View>
                <View className="flex-1 gap-0.5">
                  <View className="flex-row items-center gap-1.5">
                    <Text className="text-sm font-bold text-foreground" numberOfLines={1}>
                      {trader.name}
                    </Text>
                    <View style={{ backgroundColor: confBg, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1.5 }}>
                      <Text style={{ color: confText, fontSize: 10, fontWeight: '700' }}>
                        {trader.confidence ? `${trader.confidence} conf` : 'low sample'}
                      </Text>
                    </View>
                  </View>
                  <Text className="text-xs text-muted">
                    {[
                      trader.winRatePct !== undefined ? `${trader.winRatePct.toFixed(0)}% win` : '',
                      trader.positions !== undefined ? `${trader.positions} trades` : '',
                      trader.bias ?? '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center gap-1.5">
                {trader.avgReturnPct !== undefined ? <PctBadge label="avg" value={trader.avgReturnPct} /> : null}
                <Ionicons color={mutedColor} name="chevron-forward" size={14} />
              </View>
            </View>
            {trader.openPositions?.length ? (
              <View className="flex-row flex-wrap gap-1.5 pl-10">
                {trader.openPositions.map((pos, posIdx) => {
                  const isShort = pos.direction?.toLowerCase().includes('short')
                  const badgeBg = isShort ? RED_BG : GREEN_BG
                  const badgeText = isShort ? RED : GREEN_TEXT
                  const ret =
                    pos.returnPct !== undefined
                      ? ` ${pos.returnPct >= 0 ? '+' : ''}${pos.returnPct.toFixed(1)}%`
                      : ''
                  return (
                    <Pressable
                      key={`${pos.asset}-${posIdx}`}
                      onPress={(event) => {
                        event.stopPropagation()
                        haptic()
                        onAction({ text: `Find ${pos.asset} on Solana and check its positioning`, type: 'reply' })
                      }}
                      style={{
                        backgroundColor: badgeBg,
                        borderRadius: 999,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                      }}
                    >
                      <Text style={{ color: badgeText, fontSize: 11, fontWeight: '700' }}>
                        {(pos.direction ? `${pos.direction.toUpperCase()} ` : '') + pos.asset + ret}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}

function StocksCardView({
  card,
  onAction,
}: {
  card: StocksCard
  onAction: (action: BotAction) => void
}) {
  const { glass, isDark, mutedColor } = useTheme()
  return (
    <View className="overflow-hidden rounded-[24px]" style={cardSurface(isDark, glass)}>
      <WidgetHeader
        accent={AMBER}
        accentBg={AMBER_BG}
        icon="business-outline"
        right="24h onchain"
        title="Tokenized Stocks (Solana RWA)"
      />
      {card.items.map((stock, index) => (
        <Pressable
          className="flex-row items-center justify-between px-4 py-3"
          key={`${stock.symbol}-${index}`}
          onPress={() => {
            haptic()
            onAction({ text: `Find ${stock.symbol} on Solana and quote buying 1 SOL worth`, type: 'reply' })
          }}
          style={index < card.items.length - 1 ? { borderBottomColor: HAIRLINE, borderBottomWidth: 1 } : undefined}
        >
          <View className="flex-1 flex-row items-center gap-2.5">
            <View
              style={{
                alignItems: 'center',
                backgroundColor: AMBER_BG,
                borderRadius: 10,
                height: 34,
                justifyContent: 'center',
                width: 34,
              }}
            >
              <Text style={{ color: AMBER_TEXT, fontSize: 11, fontWeight: '800' }}>
                {stock.symbol.slice(0, 3).toUpperCase()}
              </Text>
            </View>
            <View className="flex-1">
              <Text className="text-sm font-bold text-foreground">{stock.symbol}</Text>
              <Text className="text-xs text-muted" numberOfLines={1}>
                {stock.name}
                {stock.volume24hUsd !== undefined ? ` · Vol ${fmtUsd(stock.volume24hUsd)}` : ''}
              </Text>
            </View>
          </View>
          <View className="flex-row items-center gap-2">
            <View className="items-end gap-1">
              {stock.priceUsd !== undefined ? (
                <Text className="font-mono text-sm font-bold text-foreground">{fmtUsd(stock.priceUsd)}</Text>
              ) : null}
              {stock.change24hPct !== undefined ? <PctBadge value={stock.change24hPct} /> : null}
            </View>
            <Ionicons color={mutedColor} name="chevron-forward" size={14} />
          </View>
        </Pressable>
      ))}
    </View>
  )
}

/** Interactive Solana crypto widgets rendered directly inside a bot message across all 14 data types. */
export function SwarmUiCards({
  animate,
  cards,
  onAction,
  onOpenToken,
}: {
  animate: boolean
  cards: BotCard[]
  onAction: (action: BotAction) => void
  onOpenToken: TokenOpenHandler
}) {
  const { glass, isDark } = useTheme()
  if (!cards.length) return null

  return (
    <Animated.View className="w-full gap-2.5" entering={animate ? FadeInDown.duration(260) : undefined}>
      {cards.map((card, index) => {
        switch (card.type) {
          case 'audit':
            return (
              <AuditCardView
                card={card}
                key={`audit-${card.mint}-${index}`}
                onOpenToken={onOpenToken}
              />
            )
          case 'holders':
            return (
              <HoldersCardView
                card={card}
                key={`holders-${card.mint}-${index}`}
                onAction={onAction}
                onOpenToken={onOpenToken}
              />
            )
          case 'trades':
            return <TradesCardView card={card} key={`trades-${card.pool}-${index}`} onAction={onAction} />
          case 'wallet':
            return (
              <WalletCardView
                card={card}
                key={`wallet-${card.wallet}-${index}`}
                onAction={onAction}
                onOpenToken={onOpenToken}
              />
            )
          case 'activity':
            return <ActivityCardView card={card} key={`activity-${card.wallet}-${index}`} />
          case 'quote':
            return <QuoteCardView card={card} key={`quote-${card.outputMint}-${index}`} />
          case 'traders':
            return <TradersCardView card={card} key={`traders-${index}`} onAction={onAction} />
          case 'trader_profile':
            return <TraderProfileCardView card={card} key={`profile-${card.name}-${index}`} onAction={onAction} />
          case 'calls':
            return <CallsCardView card={card} key={`calls-${index}`} onAction={onAction} />
          case 'positioning':
            return <PositioningCardView card={card} key={`pos-${card.symbol}-${index}`} onAction={onAction} />
          case 'theses':
            return <ThesesCardView card={card} key={`theses-${card.asset}-${index}`} onAction={onAction} />
          case 'signals':
            return <SignalsCardView card={card} key={`signals-${card.view}-${index}`} onAction={onAction} />
          case 'stocks':
            return <StocksCardView card={card} key={`stocks-${index}`} onAction={onAction} />
          case 'tokens':
            return (
              <View
                className="overflow-hidden rounded-[24px]"
                key={`tokens-${card.title}-${index}`}
                style={cardSurface(isDark, glass)}
              >
                <WidgetHeader
                  accent={GREEN}
                  accentBg={GREEN_BG}
                  icon="flame-outline"
                  right={`${card.items.length} ${card.items.length === 1 ? 'token' : 'tokens'}`}
                  title={card.title}
                />
                {card.items.map((item, itemIndex) => (
                  <TokenRow
                    divider={itemIndex < card.items.length - 1}
                    item={item}
                    key={item.mint}
                    onOpenToken={onOpenToken}
                  />
                ))}
              </View>
            )
        }
      })}
    </Animated.View>
  )
}
