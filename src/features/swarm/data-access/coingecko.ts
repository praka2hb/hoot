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

export interface BackendHealth {
  coingecko: 'pro' | 'demo' | 'keyless'
  rpc: 'proxied' | 'direct'
  /** Whether the backend can read chat messages with a language model. */
  ai: 'on' | 'off'
  /** Whether bots can take on tasks with live data tools. */
  agent: 'on' | 'off'
}

const OFFLINE: BackendHealth = { agent: 'off', ai: 'off', coingecko: 'keyless', rpc: 'direct' }
const healthCache = new Map<string, { at: number; value: BackendHealth }>()

/** What the backend can currently do. Cached briefly; an unreachable backend counts as keyless. */
export async function getBackendHealth(apiUrl: string): Promise<BackendHealth> {
  if (!apiUrl) {
    return OFFLINE
  }
  const cached = healthCache.get(apiUrl)
  if (cached && Date.now() - cached.at < HEALTH_TTL_MS) {
    return cached.value
  }
  let value = OFFLINE
  try {
    const response = await fetch(`${apiUrl}/health`, { headers: { accept: 'application/json' } })
    if (response.ok) {
      const body = (await response.json()) as Partial<BackendHealth>
      value = {
        agent: body.agent ?? 'off',
        ai: body.ai ?? 'off',
        coingecko: body.coingecko ?? 'keyless',
        rpc: body.rpc ?? 'direct',
      }
    }
  } catch {
    // Offline or backend down: fall back to the public endpoints.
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
          ? 'CoinGecko rate limit hit. The bot will retry on its next run.'
          : 'CoinGecko public rate limit hit. The bot will retry on its next run.',
      )
    }
    if (!response.ok) {
      throw new Error(`CoinGecko request failed (${response.status}) for ${new URL(url).pathname}`)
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
