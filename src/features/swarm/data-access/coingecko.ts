// CoinGecko client. No React Native imports so the bot runners can be exercised in Node.
//
// The CoinGecko API key never ships in the app. Requests go to the Hoot backend (a Cloudflare Worker,
// see /backend), which holds the key, allowlists the endpoints and caches answers.
//
// One exception: while the backend has no key configured it reports `coingecko: "keyless"`, and the public
// endpoints refuse Cloudflare's shared addresses almost every time. In that mode the app reads the same public,
// keyless endpoints straight from the phone. No key is involved either way.

const PUBLIC_CORE = 'https://api.coingecko.com/api/v3'
const PUBLIC_ONCHAIN = 'https://api.geckoterminal.com/api/v2'
const SOLANA = 'solana'
const HEALTH_TTL_MS = 5 * 60 * 1000
const HEALTH_FAILURE_TTL_MS = 10 * 1000
const HEALTH_TIMEOUT_MS = 5_000

export interface BackendHealth {
  coingecko: 'pro' | 'demo' | 'keyless'
  rpc: 'proxied' | 'direct'
  /** Whether the backend can read chat messages with a language model. */
  ai: 'on' | 'off'
  /** Whether bots can take on tasks with live data tools. */
  agent: 'on' | 'off'
  /** False when /health could not be reached; kept short-lived so transient blips do not lock bots offline. */
  reachable: boolean
}

const OFFLINE: BackendHealth = { agent: 'off', ai: 'off', coingecko: 'keyless', reachable: false, rpc: 'direct' }
const healthCache = new Map<string, { at: number; value: BackendHealth }>()

/** What the backend can currently do. Healthy answers cache for 5m; failures retry quickly. */
export async function getBackendHealth(apiUrl: string): Promise<BackendHealth> {
  if (!apiUrl) {
    return OFFLINE
  }
  const cached = healthCache.get(apiUrl)
  const ttl = cached?.value.reachable ? HEALTH_TTL_MS : HEALTH_FAILURE_TTL_MS
  if (cached && Date.now() - cached.at < ttl) {
    return cached.value
  }
  let value = OFFLINE
  try {
    const response = await fetch(`${apiUrl}/health`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    })
    if (response.ok) {
      const body = (await response.json()) as Partial<BackendHealth>
      value = {
        agent: body.agent ?? 'off',
        ai: body.ai ?? 'off',
        coingecko: body.coingecko ?? 'keyless',
        reachable: true,
        rpc: body.rpc ?? 'direct',
      }
    }
  } catch {
    // Offline or backend down: fall back briefly and retry on next request.
  }
  healthCache.set(apiUrl, { at: Date.now(), value })
  return value
}

const chains: Record<string, Promise<unknown>> = {}
const lastCall: Record<string, number> = {}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Serialises calls per host and spaces them out, because the keyless tiers are rate limited per IP. */
function throttled<T>(host: string, gapMs: number, fn: () => Promise<T>): Promise<T> {
  const previous = chains[host] ?? Promise.resolve()
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const wait = (lastCall[host] ?? 0) + gapMs - Date.now()
      if (wait > 0) {
        await sleep(wait)
      }
      try {
        return await fn()
      } finally {
        lastCall[host] = Date.now()
      }
    })
  chains[host] = next
  return next
}

function gapFor(host: string) {
  if (host === 'api.coingecko.com') return 6500
  if (host === 'api.geckoterminal.com') return 3200
  // Our own backend: keyed and cached, so it only needs light pacing.
  return 250
}

async function getJson<T>(url: string, viaBackend: boolean): Promise<T> {
  const host = new URL(url).host
  return throttled(host, gapFor(host), async () => {
    const headers = { accept: 'application/json' }
    let response = await fetch(url, { headers })
    if (response.status === 429) {
      // One patient retry: the limits reset within a minute.
      const retryAfter = Number.parseInt(response.headers.get('retry-after') ?? '', 10)
      await sleep(Math.min(Number.isFinite(retryAfter) ? retryAfter * 1000 : 20000, 45000))
      response = await fetch(url, { headers })
    }
    if (response.status === 429) {
      throw new Error(
        viaBackend
          ? 'Market data rate limit hit. The bot will retry on its next run.'
          : 'Public market data rate limit hit. The bot will retry on its next run.',
      )
    }
    if (!response.ok) {
      throw new Error(`Market data request failed (${response.status}) for ${new URL(url).pathname}`)
    }
    return (await response.json()) as T
  })
}

async function onchain<T>(path: string, apiUrl: string) {
  const viaBackend = (await getBackendHealth(apiUrl)).coingecko !== 'keyless'
  return getJson<T>(viaBackend ? `${apiUrl}/cg/onchain${path}` : `${PUBLIC_ONCHAIN}${path}`, viaBackend)
}

async function core<T>(path: string, apiUrl: string) {
  const viaBackend = (await getBackendHealth(apiUrl)).coingecko !== 'keyless'
  return getJson<T>(viaBackend ? `${apiUrl}/cg${path}` : `${PUBLIC_CORE}${path}`, viaBackend)
}

function num(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  return Number.isFinite(parsed) ? parsed : 0
}

export interface NewPool {
  address: string
  name: string
  dex: string
  createdAt: number
  ageMin: number
  liquidityUsd: number
  fdvUsd: number
  priceUsd: number
  volumeH1Usd: number
  volumeH24Usd: number
  priceChangeH1: number
  buysH1: number
  sellsH1: number
  buyersH1: number
  baseMint: string
  baseSymbol: string
  baseName: string
  /** Token logo from CoinGecko, when it has one. */
  baseImage?: string
  priceChangeH24: number
  quoteSymbol: string
}

interface RawPoolList {
  data: {
    attributes: Record<string, any>
    relationships: Record<string, { data: { id: string } }>
  }[]
  included?: { id: string; attributes: { address: string; image_url?: string; name: string; symbol: string } }[]
}

export async function getNewPools(apiUrl: string, page = 1): Promise<NewPool[]> {
  return toPools(
    await onchain<RawPoolList>(`/networks/${SOLANA}/new_pools?include=base_token,quote_token&page=${page}`, apiUrl),
  )
}

/** Pools GeckoTerminal ranks as trending on Solana right now. */
export async function getTrendingPools(apiUrl: string): Promise<NewPool[]> {
  return toPools(
    await onchain<RawPoolList>(`/networks/${SOLANA}/trending_pools?include=base_token,quote_token&page=1`, apiUrl),
  )
}

function toPools(raw: RawPoolList): NewPool[] {
  const tokens = new Map((raw.included ?? []).map((item) => [item.id, item.attributes]))

  return raw.data.map(({ attributes: a, relationships: r }) => {
    const base = tokens.get(r.base_token?.data.id)
    const quote = tokens.get(r.quote_token?.data.id)
    const createdAt = Date.parse(a.pool_created_at)
    return {
      address: a.address,
      ageMin: Math.max(0, (Date.now() - createdAt) / 60000),
      baseMint: base?.address ?? r.base_token?.data.id.replace(`${SOLANA}_`, '') ?? '',
      baseImage: base?.image_url?.startsWith('http') ? base.image_url : undefined,
      baseName: base?.name ?? a.name,
      baseSymbol: base?.symbol ?? String(a.name).split(' / ')[0],
      buyersH1: num(a.transactions?.h1?.buyers),
      buysH1: num(a.transactions?.h1?.buys),
      createdAt,
      dex: r.dex?.data.id ?? 'unknown',
      fdvUsd: num(a.fdv_usd),
      liquidityUsd: num(a.reserve_in_usd),
      name: a.name,
      priceChangeH1: num(a.price_change_percentage?.h1),
      priceChangeH24: num(a.price_change_percentage?.h24),
      priceUsd: num(a.base_token_price_usd),
      quoteSymbol: quote?.symbol ?? String(a.name).split(' / ')[1] ?? '',
      sellsH1: num(a.transactions?.h1?.sells),
      volumeH1Usd: num(a.volume_usd?.h1),
      volumeH24Usd: num(a.volume_usd?.h24),
    }
  })
}

export interface TokenInfo {
  mint: string
  name: string
  symbol: string
  gtScore: number | null
  holderCount: number | null
  top10Pct: number | null
  mintAuthority: string
  freezeAuthority: string
  honeypot: string
  devHoldingPct: number | null
  hasSocials: boolean
  verified: boolean
}

export async function getTokenInfo(apiUrl: string, mint: string): Promise<TokenInfo> {
  const raw = await onchain<{ data: { attributes: Record<string, any> } }>(
    `/networks/${SOLANA}/tokens/${mint}/info`,
    apiUrl,
  )
  const a = raw.data.attributes
  const top10 = a.holders?.distribution_percentage?.top_10
  return {
    devHoldingPct: a.developer_holding_percentage == null ? null : num(a.developer_holding_percentage),
    freezeAuthority: a.freeze_authority ?? 'unknown',
    gtScore: a.gt_score == null ? null : num(a.gt_score),
    hasSocials: Boolean(a.twitter_handle || a.telegram_handle || a.discord_url || a.websites?.length),
    holderCount: a.holders?.count == null ? null : num(a.holders.count),
    honeypot: a.is_honeypot ?? 'unknown',
    mint,
    mintAuthority: a.mint_authority ?? 'unknown',
    name: a.name,
    symbol: a.symbol,
    top10Pct: top10 == null ? null : num(top10),
    verified: Boolean(a.gt_verified),
  }
}

export interface TokenMarket {
  mint: string
  symbol: string
  priceUsd: number
  fdvUsd: number
  liquidityUsd: number
  volumeH24Usd: number
}

export async function getTokenMarket(apiUrl: string, mint: string): Promise<TokenMarket> {
  const raw = await onchain<{ data: { attributes: Record<string, any> } }>(`/networks/${SOLANA}/tokens/${mint}`, apiUrl)
  const a = raw.data.attributes
  return {
    fdvUsd: num(a.fdv_usd),
    liquidityUsd: num(a.total_reserve_in_usd),
    mint,
    priceUsd: num(a.price_usd),
    symbol: a.symbol,
    volumeH24Usd: num(a.volume_usd?.h24),
  }
}

/** USD price per mint. Mints GeckoTerminal has no pool for are simply absent from the result. */
export async function getTokenPrices(apiUrl: string, mints: string[]): Promise<Record<string, number>> {
  const prices: Record<string, number> = {}
  for (let index = 0; index < mints.length; index += 30) {
    const chunk = mints.slice(index, index + 30)
    const raw = await onchain<{ data: { attributes: { token_prices: Record<string, string | null> } } }>(
      `/simple/networks/${SOLANA}/token_price/${chunk.join(',')}`,
      apiUrl,
    )
    for (const [mint, price] of Object.entries(raw.data.attributes.token_prices ?? {})) {
      if (price != null && num(price) > 0) {
        prices[mint] = num(price)
      }
    }
  }
  return prices
}

export interface RwaWrapper {
  id: string
  symbol: string
  name: string
  issuer: string
  solanaMint: string
}

export interface Rwa {
  id: string
  symbol: string
  name: string
  /** Aggregate onchain tokenized price. This is not the underlying's spot market price. */
  tokenizedPriceUsd: number
  wrappers: RwaWrapper[]
}

export async function getTopStockRwaIds(apiUrl: string, limit: number): Promise<string[]> {
  const raw = await core<{ id: string; asset_type: string }[]>(`/rwas/markets?per_page=50`, apiUrl)
  return raw
    .filter((item) => item.asset_type === 'stock')
    .slice(0, limit)
    .map((item) => item.id)
}

export async function getRwa(apiUrl: string, id: string): Promise<Rwa> {
  const raw = await core<Record<string, any>>(
    `/rwas/${encodeURIComponent(id)}?tokens=true&tokenized_market_data=true`,
    apiUrl,
  )
  const wrappers: RwaWrapper[] = []
  for (const token of raw.tokens ?? []) {
    const solanaMint = token.platforms?.solana
    if (solanaMint) {
      wrappers.push({
        id: token.id,
        issuer: token.issuer_details?.name ?? 'Unknown issuer',
        name: token.name,
        solanaMint,
        symbol: String(token.symbol ?? '').toUpperCase(),
      })
    }
  }
  return {
    id: raw.id,
    name: raw.name,
    symbol: String(raw.symbol ?? '').toUpperCase(),
    tokenizedPriceUsd: num(raw.tokenized_market_data?.current_price),
    wrappers,
  }
}

export interface TokenDetail {
  mint: string
  symbol: string
  name: string
  image?: string
  priceUsd: number
  change1hPct: number | null
  change24hPct: number | null
  liquidityUsd: number
  fdvUsd: number
  marketCapUsd: number
  volume1hUsd: number
  volume24hUsd: number
  buys1h: number | null
  sells1h: number | null
  pool?: string
  dex?: string
  poolAgeMin?: number
  holders: number | null
  top10Pct: number | null
  devHoldingPct: number | null
  mintAuthority: string
  freezeAuthority: string
  honeypot: string
  trustScore: number | null
  verified: boolean
  socials: { label: string; url: string }[]
  riskScore: number
  riskLevel: 'low' | 'medium' | 'high'
}

export interface TokenHolder {
  address: string
  label: string | null
  percentage: number
  valueUsd: number
}

export interface PoolTrade {
  at: string
  kind: 'buy' | 'sell'
  valueUsd: number
  wallet: string
}

/** Fetches complete token market + security details for the native Token Detail page. */
export async function getTokenDetail(apiUrl: string, mint: string): Promise<TokenDetail> {
  const [market, info] = await Promise.all([
    onchain<{ data: { attributes: Record<string, any> }; included?: { attributes: Record<string, any>; relationships?: Record<string, any> }[] }>(
      `/networks/${SOLANA}/tokens/${mint}?include=top_pools`,
      apiUrl,
    ),
    onchain<{ data: { attributes: Record<string, any> } }>(`/networks/${SOLANA}/tokens/${mint}/info`, apiUrl).catch(
      () => null,
    ),
  ])
  const m = market.data.attributes ?? {}
  const i = info?.data.attributes ?? {}
  const topPool = market.included?.[0]
  const p = topPool?.attributes ?? {}
  const created = Date.parse(p.pool_created_at ?? '')
  const mintAuthority = String(i.mint_authority ?? 'unknown')
  const freezeAuthority = String(i.freeze_authority ?? 'unknown')
  const honeypot = String(i.is_honeypot ?? 'unknown')
  const top10Pct = i.holders?.distribution_percentage?.top_10 == null ? null : num(i.holders.distribution_percentage.top_10)
  const devHoldingPct = i.developer_holding_percentage == null ? null : num(i.developer_holding_percentage)
  const holders = i.holders?.count == null ? null : num(i.holders.count)
  const liquidityUsd = num(m.total_reserve_in_usd)
  const fdvUsd = num(m.fdv_usd)

  let risk = 0
  if (mintAuthority === 'yes') risk += 30
  if (freezeAuthority === 'yes') risk += 25
  if (mintAuthority === 'unknown' || freezeAuthority === 'unknown') risk += 10
  if (honeypot === 'yes') risk += 40
  if (top10Pct === null) risk += 10
  else if (top10Pct > 60) risk += 30
  else if (top10Pct > 35) risk += 15
  if (devHoldingPct !== null && devHoldingPct > 10) risk += 15
  if (liquidityUsd < 10_000) risk += 20
  else if (fdvUsd > 0 && liquidityUsd / fdvUsd < 0.02) risk += 10
  if (holders !== null && holders < 200) risk += 10
  const riskScore = Math.min(100, risk)
  const riskLevel: 'low' | 'medium' | 'high' = riskScore >= 60 ? 'high' : riskScore >= 30 ? 'medium' : 'low'

  const socials: { label: string; url: string }[] = []
  if (i.twitter_handle) socials.push({ label: 'X', url: `https://x.com/${i.twitter_handle}` })
  if (i.telegram_handle) socials.push({ label: 'Telegram', url: `https://t.me/${i.telegram_handle}` })
  for (const site of (i.websites ?? []).slice(0, 1)) {
    if (typeof site === 'string' && site.startsWith('https://')) socials.push({ label: 'Website', url: site })
  }

  const rawImage = m.image_url ?? i.image_url
  return {
    buys1h: p.transactions?.h1?.buys == null ? null : num(p.transactions.h1.buys),
    change1hPct: p.price_change_percentage?.h1 == null ? null : num(p.price_change_percentage.h1),
    change24hPct: p.price_change_percentage?.h24 == null ? null : num(p.price_change_percentage.h24),
    devHoldingPct,
    dex: topPool?.relationships?.dex?.data?.id,
    fdvUsd,
    freezeAuthority,
    holders,
    honeypot,
    image: typeof rawImage === 'string' && rawImage.startsWith('https://') ? rawImage : undefined,
    liquidityUsd,
    marketCapUsd: num(m.market_cap_usd) || fdvUsd,
    mint,
    mintAuthority,
    name: String(m.name ?? m.symbol ?? 'Token'),
    pool: typeof p.address === 'string' ? p.address : undefined,
    poolAgeMin: Number.isFinite(created) ? Math.max(0, Math.round((Date.now() - created) / 60_000)) : undefined,
    priceUsd: num(m.price_usd),
    riskLevel,
    riskScore,
    sells1h: p.transactions?.h1?.sells == null ? null : num(p.transactions.h1.sells),
    socials,
    symbol: String(m.symbol ?? 'TOKEN'),
    top10Pct,
    trustScore: i.gt_score == null ? null : num(i.gt_score),
    verified: Boolean(i.gt_verified),
    volume1hUsd: num(p.volume_usd?.h1),
    volume24hUsd: num(m.volume_usd?.h24),
  }
}

/** Largest holders for the Token Detail page. */
export async function getTopHolders(apiUrl: string, mint: string): Promise<TokenHolder[]> {
  const raw = await onchain<{ data?: { attributes?: { holders?: Record<string, any>[] } } }>(
    `/networks/${SOLANA}/tokens/${mint}/top_holders`,
    apiUrl,
  )
  return (raw.data?.attributes?.holders ?? []).slice(0, 8).map((holder) => ({
    address: String(holder.address ?? ''),
    label: typeof holder.label === 'string' && holder.label ? holder.label : null,
    percentage: num(holder.percentage),
    valueUsd: num(holder.value),
  }))
}

/** Recent trades for a pool on the Token Detail page. */
export async function getPoolTrades(apiUrl: string, pool: string): Promise<PoolTrade[]> {
  const raw = await onchain<{ data?: { attributes: Record<string, any> }[] }>(
    `/networks/${SOLANA}/pools/${pool}/trades`,
    apiUrl,
  )
  return (raw.data ?? []).slice(0, 10).map(({ attributes: t }) => ({
    at: String(t.block_timestamp ?? ''),
    kind: t.kind === 'sell' ? 'sell' : 'buy',
    valueUsd: num(t.volume_in_usd),
    wallet: String(t.tx_from_address ?? ''),
  }))
}

export interface OhlcvCandle {
  /** Unix timestamp in milliseconds. */
  at: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export type ChartTimeframe = '15m' | '1H' | '4H' | '1D' | '1W' | '1M'

const TIMEFRAME_QUERY: Record<ChartTimeframe, { path: 'minute' | 'hour' | 'day'; aggregate: number; limit: number }> = {
  '15m': { aggregate: 1, limit: 30, path: 'minute' },
  '1H': { aggregate: 1, limit: 60, path: 'minute' },
  '4H': { aggregate: 5, limit: 48, path: 'minute' },
  '1D': { aggregate: 15, limit: 96, path: 'minute' },
  '1W': { aggregate: 4, limit: 42, path: 'hour' },
  '1M': { aggregate: 12, limit: 60, path: 'hour' },
}

/** OHLCV candles for a pool (oldest to newest) supporting interactive line and candlestick charts. */
export async function getPoolCandles(
  apiUrl: string,
  pool: string,
  timeframe: ChartTimeframe = '1H',
): Promise<OhlcvCandle[]> {
  const { aggregate, limit, path } = TIMEFRAME_QUERY[timeframe]
  const raw = await onchain<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(
    `/networks/${SOLANA}/pools/${pool}/ohlcv/${path}?aggregate=${aggregate}&limit=${limit}`,
    apiUrl,
  )
  const list = raw.data?.attributes?.ohlcv_list ?? []
  return list
    .map((c) => ({
      at: Number(c[0]) * 1000,
      close: Number(c[4]),
      high: Number(c[2]),
      low: Number(c[3]),
      open: Number(c[1]),
      volume: Number(c[5]) || 0,
    }))
    .filter((c) => Number.isFinite(c.at) && Number.isFinite(c.close) && c.close > 0)
    .reverse()
}

/** Hydrates visual token cards for a list of mints via one batched market call (fallback if an older backend omits `cards`). */
export async function getTokenCardsForMints(apiUrl: string, mints: string[]) {
  const unique = [...new Set(mints)].slice(0, 5)
  if (!unique.length) return []
  const raw = await onchain<{
    data?: { attributes: Record<string, any>; relationships?: Record<string, any> }[]
    included?: { id: string; attributes: Record<string, any>; relationships?: Record<string, any> }[]
  }>(`/networks/${SOLANA}/tokens/multi/${unique.join(',')}?include=top_pools`, apiUrl)
  const pools = new Map((raw.included ?? []).map((pool) => [pool.id, pool]))
  return (raw.data ?? []).map((token) => {
    const a = token.attributes ?? {}
    const pool = pools.get(token.relationships?.top_pools?.data?.[0]?.id)
    const p = pool?.attributes ?? {}
    const created = Date.parse(p.pool_created_at ?? '')
    return {
      ...(Number.isFinite(created) ? { ageMinutes: Math.max(0, Math.round((Date.now() - created) / 60_000)) } : {}),
      ...(p.transactions?.h1?.buys != null ? { buys1h: num(p.transactions.h1.buys) } : {}),
      ...(p.price_change_percentage?.h1 != null ? { change1hPct: num(p.price_change_percentage.h1) } : {}),
      ...(p.price_change_percentage?.h24 != null ? { change24hPct: num(p.price_change_percentage.h24) } : {}),
      ...(pool?.relationships?.dex?.data?.id ? { dex: String(pool.relationships.dex.data.id) } : {}),
      ...(a.fdv_usd != null ? { fdvUsd: num(a.fdv_usd) } : {}),
      ...(typeof a.image_url === 'string' && a.image_url.startsWith('https://') ? { image: a.image_url } : {}),
      ...(a.total_reserve_in_usd != null ? { liquidityUsd: num(a.total_reserve_in_usd) } : {}),
      mint: String(a.address ?? ''),
      name: String(a.name ?? a.symbol ?? 'Token').slice(0, 48),
      ...(typeof p.address === 'string' ? { pool: p.address } : {}),
      ...(a.price_usd != null ? { priceUsd: num(a.price_usd) } : {}),
      ...(p.transactions?.h1?.sells != null ? { sells1h: num(p.transactions.h1.sells) } : {}),
      symbol: String(a.symbol ?? 'TOKEN').slice(0, 16),
      ...(p.volume_usd?.h1 != null ? { volume1hUsd: num(p.volume_usd.h1) } : {}),
      ...(a.volume_usd?.h24 != null ? { volume24hUsd: num(a.volume_usd.h24) } : {}),
    }
  })
}
