// The token page itself: live price, chart, order flow, security audit, holders and trades. It is shared by the
// full-screen token route and by the token cards in a chat thread, which unfold into it in place (`inline`).

import Ionicons from '@expo/vector-icons/Ionicons'
import { address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import * as Linking from 'expo-linking'
import { type ReactNode, useState } from 'react'
import { ActivityIndicator, Image, Pressable, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { Text } from '@/features/shell/ui/text'
import {
  type ChartTimeframe,
  getPoolCandles,
  getPoolTrades,
  getTokenDetail,
  getTopHolders,
  type OhlcvCandle,
} from '@/features/swarm/data-access/coingecko'
import { fmtAge, fmtUsd, short, timeAgo } from '@/features/swarm/data-access/format'
import { SOL_MINT } from '@/features/swarm/data-access/jupiter'
import { API_URL } from '@/features/swarm/data-access/swarm-store'
import { useNow } from '@/features/swarm/data-access/use-now'
import { fmtChartPrice, SwarmUiTokenChart } from '@/features/swarm/ui/swarm-ui-token-chart'
import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'

const TIMEFRAMES: ChartTimeframe[] = ['15m', '1H', '4H', '1D', '1W', '1M']
const HOLDER_COLORS = ['#3B82F6', '#8B5CF6', '#EC4899', '#F59E0B', '#14B8A6']
const UP = '#22C55E'
const UP_TEXT = '#16A34A'
const UP_BG = 'rgba(34, 197, 94, 0.14)'
const DOWN = '#F45B5B'
const DOWN_BG = 'rgba(244, 91, 91, 0.14)'
const AMBER = '#F59E0B'
const AMBER_TEXT = '#D97706'
const AMBER_BG = 'rgba(245, 158, 11, 0.14)'
export const TOKEN_HAIRLINE = 'rgba(128, 128, 128, 0.16)'

function fmtCompact(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return n.toLocaleString()
}

function fmtDeltaUsd(delta: number) {
  const abs = Math.abs(delta)
  const sign = delta >= 0 ? '+' : '-'
  if (abs >= 1) return `${sign}$${abs.toFixed(2)}`
  if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`
  if (abs === 0) return '$0.00'
  return `${sign}$${abs.toPrecision(3)}`
}

/** Everything a token page shows: the live queries, the chart controls and the numbers worked out from them. */
export function useTokenPage({
  mint,
  pool: initialPool,
  symbol: initialSymbol,
}: {
  mint: string
  pool?: string
  symbol?: string
}) {
  const { account } = useHootWallet()
  const { client } = useAppCluster()
  const now = useNow(30_000)

  const [timeframe, setTimeframe] = useState<ChartTimeframe>('1H')
  const [chartMode, setChartMode] = useState<'line' | 'candle'>('line')
  const [hovered, setHovered] = useState<OhlcvCandle | null>(null)
  const [scrubbing, setScrubbing] = useState(false)

  const detail = useQuery({
    queryFn: () => getTokenDetail(API_URL, mint),
    queryKey: ['token-detail', mint],
    staleTime: 25_000,
  })

  const activePool = detail.data?.pool ?? initialPool

  const candlesQuery = useQuery({
    enabled: Boolean(activePool),
    queryFn: () => getPoolCandles(API_URL, activePool!, timeframe),
    queryKey: ['token-candles', activePool, timeframe],
    staleTime: 45_000,
  })

  const holders = useQuery({
    queryFn: () => getTopHolders(API_URL, mint),
    queryKey: ['token-holders', mint],
    staleTime: 120_000,
  })

  const trades = useQuery({
    enabled: Boolean(activePool),
    queryFn: () => getPoolTrades(API_URL, activePool!),
    queryKey: ['token-trades', activePool],
    refetchInterval: 30_000,
    staleTime: 15_000,
  })

  // The connected wallet's holding of this token, for the position line.
  const holdingQuery = useQuery({
    enabled: Boolean(account?.address),
    queryFn: async () => {
      if (!account?.address) return 0
      if (mint === SOL_MINT) {
        const { value } = await client.rpc.getBalance(address(account.address), { commitment: 'confirmed' }).send()
        return Number(value) / 1e9
      }
      const { value } = await client.rpc
        .getTokenAccountsByOwner(
          address(account.address),
          { mint: address(mint) },
          { commitment: 'confirmed', encoding: 'jsonParsed' },
        )
        .send()
      return value.reduce((sum, item) => {
        const parsed = (item.account.data as { parsed?: { info?: { tokenAmount?: { uiAmountString?: string } } } })
          .parsed
        return sum + (Number(parsed?.info?.tokenAmount?.uiAmountString ?? '0') || 0)
      }, 0)
    },
    queryKey: ['token-position', mint, account?.address],
    staleTime: 30_000,
  })

  const token = detail.data
  const candles = candlesQuery.data ?? []
  const symbol = token?.symbol || initialSymbol || short(mint, 4)

  // Hero price and change: they follow the candle under the finger while scrubbing, and the live price at rest.
  const basePrice = candles.length >= 2 ? candles[0].close : (token?.priceUsd ?? 0)
  const displayPrice = hovered ? hovered.close : (token?.priceUsd ?? candles[candles.length - 1]?.close ?? 0)
  const computedDelta =
    hovered && basePrice > 0
      ? hovered.close - basePrice
      : candles.length >= 2
        ? candles[candles.length - 1].close - candles[0].close
        : token?.priceUsd && token.change24hPct !== null
          ? (token.priceUsd * token.change24hPct) / (100 + token.change24hPct)
          : 0
  const computedPct =
    hovered && basePrice > 0
      ? ((hovered.close - basePrice) / basePrice) * 100
      : candles.length >= 2 && candles[0].close > 0
        ? ((candles[candles.length - 1].close - candles[0].close) / candles[0].close) * 100
        : (token?.change24hPct ?? token?.change1hPct ?? 0)

  const isUp = computedPct >= 0
  const positionAmount = holdingQuery.data ?? 0

  return {
    candles,
    candlesLoading: candlesQuery.isPending,
    chartMode,
    computedDelta,
    computedPct,
    detail,
    displayPrice,
    holders: holders.data ?? [],
    hovered,
    isUp,
    now,
    positionAmount,
    positionUsd: positionAmount * (token?.priceUsd ?? 0),
    scrubbing,
    setChartMode,
    setHovered,
    setScrubbing,
    setTimeframe,
    symbol,
    timeframe,
    token,
    trades: trades.data ?? [],
  }
}

export type TokenPage = ReturnType<typeof useTokenPage>

function AuditCell({
  label,
  tone,
  value,
}: {
  label: string
  tone: 'good' | 'warn' | 'bad' | 'neutral'
  value: string
}) {
  const { foregroundColor } = useTheme()
  const color = tone === 'good' ? UP_TEXT : tone === 'bad' ? DOWN : tone === 'warn' ? AMBER_TEXT : foregroundColor
  return (
    <View className="w-[48%] rounded-2xl bg-surface px-3.5 py-3">
      <Text className="text-xs text-muted">{label}</Text>
      <Text style={{ color, fontSize: 14, fontWeight: '700', marginTop: 4 }}>{value}</Text>
    </View>
  )
}

/** A titled block: a glass card on the full page, a plain group inside a chat card. */
function Section({
  children,
  inline,
  right,
  title,
}: {
  children: ReactNode
  inline: boolean
  right?: ReactNode
  title: string
}) {
  const { glass } = useTheme()
  return (
    <View className={inline ? 'gap-2.5' : 'gap-3 rounded-[26px] p-4'} style={inline ? undefined : glass}>
      <View className="flex-row items-center justify-between px-1">
        <Text className="text-xs font-semibold uppercase tracking-wider text-muted">{title}</Text>
        {right}
      </View>
      {children}
    </View>
  )
}

/**
 * The body of a token page. `inline` is the version a chat card unfolds into: the card's own header already names
 * the token, so the identity row is left out and everything sits a little tighter.
 */
export function SwarmUiTokenDetail({
  inline = false,
  mint,
  page,
  width,
}: {
  inline?: boolean
  mint: string
  page: TokenPage
  width: number
}) {
  const { foregroundColor, glass, mutedColor } = useTheme()
  const { candles, chartMode, computedDelta, computedPct, detail, holders, hovered, isUp, now, symbol, token, trades } =
    page
  const accentColor = isUp ? UP : DOWN
  const padX = inline ? 'px-4' : 'px-5'

  if (detail.isPending) {
    return (
      <View className="items-center justify-center gap-3 py-20" style={inline ? { minHeight: 360 } : undefined}>
        <ActivityIndicator color={mutedColor} />
        <Text className="text-sm text-muted">Loading live market data…</Text>
      </View>
    )
  }

  if (detail.error || !token) {
    return (
      <View className={inline ? 'gap-3 p-4' : 'mx-4 mt-4 gap-3 rounded-[26px] p-5'} style={inline ? undefined : glass}>
        <Text className="text-base font-semibold text-foreground">Could not load token details</Text>
        <Text className="text-sm text-muted">
          {detail.error instanceof Error ? detail.error.message : 'Please try again in a moment.'}
        </Text>
        <ShellUiPress className="self-start rounded-full bg-accent px-4 py-2" onPress={() => void detail.refetch()}>
          <Text className="text-sm font-semibold text-accent-foreground">Retry</Text>
        </ShellUiPress>
      </View>
    )
  }

  const riskStyle =
    token.riskLevel === 'high'
      ? { badge: DOWN_BG, bar: DOWN, label: 'High Risk', text: DOWN }
      : token.riskLevel === 'medium'
        ? { badge: AMBER_BG, bar: AMBER, label: 'Caution', text: AMBER_TEXT }
        : { badge: UP_BG, bar: UP, label: 'Low Risk', text: UP_TEXT }

  const authLabel = (value?: string) => (value === 'no' ? 'Revoked' : value === 'yes' ? 'Enabled' : 'Unknown')
  const authTone = (value?: string): 'good' | 'warn' | 'bad' =>
    value === 'no' ? 'good' : value === 'yes' ? 'bad' : 'warn'

  const keyStats = (
    <View className="flex-row flex-wrap items-center gap-1.5">
      <Text className="text-xs text-muted">
        MC{' '}
        <Text className="font-mono text-xs font-semibold text-foreground">
          {fmtUsd(token.marketCapUsd || token.fdvUsd)}
        </Text>
      </Text>
      <Text className="text-xs text-muted">·</Text>
      <Text className="text-xs text-muted">
        V 24h <Text className="font-mono text-xs font-semibold text-foreground">{fmtUsd(token.volume24hUsd)}</Text>
      </Text>
      {token.holders !== null ? (
        <>
          <Text className="text-xs text-muted">·</Text>
          <View className="flex-row items-center gap-1">
            <Ionicons color={mutedColor} name="people-outline" size={12} />
            <Text className="font-mono text-xs font-semibold text-foreground">{fmtCompact(token.holders)}</Text>
          </View>
        </>
      ) : null}
    </View>
  )

  const tradeRows = trades.slice(0, inline ? 4 : 6).map((trade, index) => {
    const isBuy = trade.kind === 'buy'
    const ts = Date.parse(trade.at)
    return (
      <View
        className="flex-row items-center justify-between rounded-2xl bg-surface px-3.5 py-2.5"
        key={`${trade.wallet}-${trade.at}-${index}`}
      >
        <View className="flex-row items-center gap-2.5">
          <View
            style={{
              backgroundColor: isBuy ? UP_BG : DOWN_BG,
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 2.5,
            }}
          >
            <Text style={{ color: isBuy ? UP_TEXT : DOWN, fontSize: 11, fontWeight: '700' }}>
              {isBuy ? 'BUY' : 'SELL'}
            </Text>
          </View>
          <Text className="font-mono text-xs text-muted">{short(trade.wallet, 4)}</Text>
        </View>
        <View className="items-end">
          <Text className="font-mono text-sm font-semibold text-foreground">{fmtUsd(trade.valueUsd)}</Text>
          {Number.isFinite(ts) ? <Text className="text-[11px] text-muted">{timeAgo(ts, now)}</Text> : null}
        </View>
      </View>
    )
  })

  const timeline = !tradeRows.length ? null : inline ? (
    <Section inline title="Recent trades">
      <View className="gap-1.5">{tradeRows}</View>
    </Section>
  ) : (
    <View className="gap-2.5">
      <Text className="px-1 text-lg font-bold text-foreground">Timeline</Text>
      <View className="gap-1.5 rounded-[26px] p-3" style={glass}>
        {tradeRows}
      </View>
    </View>
  )

  return (
    <>
      {inline ? (
        <View className="flex-row flex-wrap items-center gap-1.5 px-4 pt-1">
          {keyStats}
          {token.poolAgeMin !== undefined ? (
            <View className="rounded-full bg-surface px-2 py-0.5">
              <Text className="text-[10px] font-semibold text-muted">{fmtAge(token.poolAgeMin)}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View className="flex-row items-center gap-3 px-5 pt-3">
          <View className="h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-surface">
            <Text className="text-sm font-bold text-muted">{symbol.slice(0, 2).toUpperCase()}</Text>
            {token.image ? (
              <Image
                source={{ uri: token.image }}
                style={{ borderRadius: 22, height: 44, left: 0, position: 'absolute', top: 0, width: 44 }}
              />
            ) : null}
          </View>
          <View className="flex-1 gap-0.5">
            <View className="flex-row items-center gap-1.5">
              <Text className="text-lg font-bold text-foreground" numberOfLines={1}>
                {token.name}
              </Text>
              {token.verified ? <Ionicons color="#3B82F6" name="checkmark-circle" size={16} /> : null}
              {token.poolAgeMin !== undefined ? (
                <View className="rounded-full bg-surface px-2 py-0.5">
                  <Text className="text-[10px] font-semibold text-muted">{fmtAge(token.poolAgeMin)}</Text>
                </View>
              ) : null}
            </View>
            {keyStats}
          </View>
        </View>
      )}

      {/* Hero price, with the change over the chart's range or up to the candle under the finger */}
      <View className={`flex-row items-end justify-between ${padX} pb-3 ${inline ? 'pt-3' : 'pt-4'}`}>
        <Text
          adjustsFontSizeToFit
          className="font-mono font-extrabold tracking-tight text-foreground"
          numberOfLines={1}
          style={{ flexShrink: 1, fontSize: inline ? 30 : 38, lineHeight: inline ? 36 : 44 }}
        >
          {fmtChartPrice(page.displayPrice)}
        </Text>
        <View className="items-end pl-3">
          <Text className="font-mono text-sm font-semibold" style={{ color: accentColor }}>
            {fmtDeltaUsd(computedDelta)}
          </Text>
          <View className="mt-0.5 flex-row items-center gap-1">
            <View
              style={{
                alignItems: 'center',
                backgroundColor: isUp ? UP_BG : DOWN_BG,
                borderRadius: 999,
                height: 16,
                justifyContent: 'center',
                width: 16,
              }}
            >
              <Ionicons color={accentColor} name={isUp ? 'arrow-up' : 'arrow-down'} size={10} />
            </View>
            <Text className="font-mono text-sm font-bold" style={{ color: accentColor }}>
              {Math.abs(computedPct).toFixed(2)}%
            </Text>
          </View>
        </View>
      </View>

      {/* Timeframe tabs */}
      <View
        className={`flex-row items-center justify-between ${inline ? 'px-1' : 'px-3'}`}
        style={{ borderBottomColor: TOKEN_HAIRLINE, borderBottomWidth: 1 }}
      >
        {TIMEFRAMES.map((tf) => {
          const active = tf === page.timeframe
          return (
            <Pressable
              accessibilityRole="button"
              className="items-center px-3 py-2.5"
              key={tf}
              onPress={() => {
                haptic()
                page.setHovered(null)
                page.setTimeframe(tf)
              }}
              style={
                active ? { borderBottomColor: foregroundColor, borderBottomWidth: 2, marginBottom: -1 } : undefined
              }
            >
              <Text className={active ? 'text-sm font-bold text-foreground' : 'text-sm font-medium text-muted'}>
                {tf}
              </Text>
            </Pressable>
          )
        })}
      </View>

      {/* Line or candlestick chart, scrubbable edge to edge */}
      <View className="pt-3">
        <View className={`flex-row items-center justify-between ${padX} pb-1`}>
          <Text className="text-[11px] font-medium text-muted">
            {hovered ? 'Release to return to live price' : 'Touch & drag chart to inspect'}
          </Text>
          <Pressable
            accessibilityLabel={chartMode === 'line' ? 'Switch to candlestick chart' : 'Switch to line chart'}
            accessibilityRole="button"
            className="h-9 w-9 items-center justify-center rounded-xl"
            onPress={() => {
              haptic()
              page.setChartMode((m) => (m === 'line' ? 'candle' : 'line'))
            }}
            style={inline ? undefined : glass}
          >
            <Ionicons
              color={foregroundColor}
              name={chartMode === 'line' ? 'options-outline' : 'analytics-outline'}
              size={18}
            />
          </Pressable>
        </View>

        <SwarmUiTokenChart
          candles={candles}
          height={inline ? 220 : 264}
          loading={page.candlesLoading}
          mode={chartMode}
          onHover={page.setHovered}
          onScrubChange={page.setScrubbing}
          width={width}
        />
      </View>

      <View className={inline ? 'gap-4 px-4 pt-4' : 'gap-4 px-4 pt-5'}>
        {inline ? null : timeline}

        <Section inline={inline} title="Liquidity & Order Flow">
          <View className="flex-row flex-wrap justify-between gap-2">
            <View className="w-[48%] rounded-2xl bg-surface px-3.5 py-3">
              <Text className="text-xs text-muted">Liquidity</Text>
              <Text className="mt-1 font-mono text-base font-bold text-foreground">{fmtUsd(token.liquidityUsd)}</Text>
            </View>
            <View className="w-[48%] rounded-2xl bg-surface px-3.5 py-3">
              <Text className="text-xs text-muted">1h Volume</Text>
              <Text className="mt-1 font-mono text-base font-bold text-foreground">{fmtUsd(token.volume1hUsd)}</Text>
            </View>
          </View>

          {token.buys1h !== null && token.sells1h !== null && token.buys1h + token.sells1h > 0 ? (
            <View className="gap-1.5 rounded-2xl bg-surface px-3.5 py-3">
              <View
                style={{
                  backgroundColor: DOWN_BG,
                  borderRadius: 999,
                  flexDirection: 'row',
                  height: 7,
                  overflow: 'hidden',
                  width: '100%',
                }}
              >
                <View
                  style={{
                    backgroundColor: UP,
                    height: '100%',
                    width: `${Math.round((token.buys1h / (token.buys1h + token.sells1h)) * 100)}%`,
                  }}
                />
              </View>
              <View className="flex-row justify-between">
                <Text style={{ color: UP_TEXT, fontSize: 12, fontWeight: '600' }}>
                  {token.buys1h} buys ({Math.round((token.buys1h / (token.buys1h + token.sells1h)) * 100)}%)
                </Text>
                <Text style={{ color: DOWN, fontSize: 12, fontWeight: '600' }}>{token.sells1h} sells</Text>
              </View>
            </View>
          ) : null}
        </Section>

        <Section
          inline={inline}
          right={
            <View
              style={{
                backgroundColor: riskStyle.badge,
                borderRadius: 999,
                paddingHorizontal: 12,
                paddingVertical: 4,
              }}
            >
              <Text style={{ color: riskStyle.text, fontSize: 12, fontWeight: '700' }}>
                {riskStyle.label} · {token.riskScore}/100
              </Text>
            </View>
          }
          title="Security Audit"
        >
          <View className="h-2 w-full overflow-hidden rounded-full bg-surface">
            <View
              style={{
                backgroundColor: riskStyle.bar,
                borderRadius: 999,
                height: '100%',
                width: `${Math.max(6, token.riskScore)}%`,
              }}
            />
          </View>

          <View className="flex-row flex-wrap justify-between gap-2">
            <AuditCell
              label="Mint authority"
              tone={authTone(token.mintAuthority)}
              value={authLabel(token.mintAuthority)}
            />
            <AuditCell
              label="Freeze authority"
              tone={authTone(token.freezeAuthority)}
              value={authLabel(token.freezeAuthority)}
            />
            <AuditCell
              label="Honeypot"
              tone={token.honeypot === 'no' ? 'good' : token.honeypot === 'yes' ? 'bad' : 'warn'}
              value={token.honeypot === 'no' ? 'Not flagged' : token.honeypot === 'yes' ? 'Flagged' : 'Unknown'}
            />
            <AuditCell
              label="Dev holding"
              tone={
                token.devHoldingPct === null
                  ? 'neutral'
                  : token.devHoldingPct > 10
                    ? 'bad'
                    : token.devHoldingPct > 3
                      ? 'warn'
                      : 'good'
              }
              value={token.devHoldingPct !== null ? `${token.devHoldingPct.toFixed(1)}%` : 'n/a'}
            />
            <AuditCell
              label="Top 10 share"
              tone={
                token.top10Pct === null ? 'warn' : token.top10Pct > 50 ? 'bad' : token.top10Pct > 30 ? 'warn' : 'good'
              }
              value={token.top10Pct !== null ? `${token.top10Pct.toFixed(1)}%` : 'Unreported'}
            />
            <AuditCell
              label="Trust score"
              tone={
                token.trustScore === null
                  ? 'neutral'
                  : token.trustScore >= 70
                    ? 'good'
                    : token.trustScore >= 40
                      ? 'warn'
                      : 'bad'
              }
              value={token.trustScore !== null ? `${Math.round(token.trustScore)}/100` : 'n/a'}
            />
          </View>

          {token.socials.length ? (
            <View className="flex-row flex-wrap gap-2 pt-1">
              {token.socials.map((social) => (
                <Pressable
                  accessibilityRole="button"
                  className="flex-row items-center gap-1.5 rounded-full bg-surface px-3.5 py-2"
                  key={social.url}
                  onPress={() => void Linking.openURL(social.url)}
                >
                  <Text className="text-xs font-semibold text-foreground">{social.label}</Text>
                  <Ionicons
                    color={mutedColor}
                    name="arrow-up-outline"
                    size={12}
                    style={{ transform: [{ rotate: '45deg' }] }}
                  />
                </Pressable>
              ))}
            </View>
          ) : null}
        </Section>

        {holders.length ? (
          <Section inline={inline} title="Top Holders">
            <View className="h-2.5 w-full flex-row overflow-hidden rounded-full bg-surface">
              {holders.slice(0, 5).map((holder, index) => (
                <View
                  key={holder.address || index}
                  style={{
                    backgroundColor: HOLDER_COLORS[index % HOLDER_COLORS.length],
                    width: `${Math.min(100, Math.max(2, holder.percentage))}%`,
                  }}
                />
              ))}
            </View>
            <View className="gap-1.5">
              {holders.slice(0, inline ? 5 : 6).map((holder, index) => (
                <View
                  className="flex-row items-center justify-between rounded-2xl bg-surface px-3.5 py-2.5"
                  key={holder.address || index}
                >
                  <View className="flex-1 flex-row items-center gap-2.5">
                    <View
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: index < HOLDER_COLORS.length ? HOLDER_COLORS[index] : '#737373' }}
                    />
                    <Text className="flex-1 text-sm font-medium text-foreground" numberOfLines={1}>
                      {holder.label || short(holder.address, 5)}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text className="font-mono text-sm font-bold text-foreground">{holder.percentage.toFixed(2)}%</Text>
                    {holder.valueUsd > 0 ? (
                      <Text className="font-mono text-[11px] text-muted">{fmtUsd(holder.valueUsd)}</Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          </Section>
        ) : null}

        {inline ? timeline : null}
      </View>
    </>
  )
}
