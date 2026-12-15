/** `unassigned` is a freshly created bot that has not been given a job in chat yet. */
export type BotKind = 'unassigned' | 'scout' | 'basis' | 'stalker' | 'roaster' | 'guardian' | 'custom'
export type AvatarShape = 'circle' | 'squircle' | 'diamond' | 'hexagon' | 'triangle' | 'star'

export interface BotAvatar {
  shape: AvatarShape
  color: string
}

export const AVATAR_SHAPES: AvatarShape[] = ['circle', 'squircle', 'diamond', 'hexagon', 'triangle', 'star']
export const JOB_AVATARS: Record<Exclude<BotKind, 'unassigned'>, BotAvatar> = {
  scout: { shape: 'circle', color: '#08B85B' },
  roaster: { shape: 'star', color: '#FF5125' },
  stalker: { shape: 'hexagon', color: '#225590' },
  guardian: { shape: 'diamond', color: '#00B9BA' },
  basis: { shape: 'squircle', color: '#3663FC' },
  custom: { shape: 'triangle', color: '#F13A83' },
}

export const AVATAR_COLOR_NAMES: Record<string, string> = {
  '#08B85B': 'Emerald',
  '#FF5125': 'Vermilion',
  '#225590': 'Midnight',
  '#00B9BA': 'Turquoise',
  '#3663FC': 'Cobalt',
  '#F13A83': 'Raspberry',
  '#F97316': 'Tangerine',
  '#EAB308': 'Gold',
  '#22C55E': 'Leaf',
  '#14B8A6': 'Jade',
  '#3B82F6': 'Sky',
  '#8B5CF6': 'Violet',
  '#EC4899': 'Rose',
  '#EF4444': 'Scarlet',
  '#737373': 'Graphite',
}
export const AVATAR_COLORS = Object.keys(AVATAR_COLOR_NAMES)
export type PersonaId = 'witty' | 'ruthless' | 'analytical' | 'memelord'

/** Groups of live-data tools a bot can use when it answers. The backend maps each to its tools. */
export type SkillId = 'research' | 'launches' | 'wallets' | 'traders' | 'trading' | 'stocks'
export const SKILLS: { id: SkillId; label: string; blurb: string }[] = [
  { blurb: 'Prices, safety checks, holders', id: 'research', label: 'Token research' },
  { blurb: 'New and trending pools, trades', id: 'launches', label: 'New launches' },
  { blurb: 'Holdings and activity of any wallet', id: 'wallets', label: 'Wallets' },
  { blurb: 'Calls, positioning and track records', id: 'traders', label: 'Traders & sentiment' },
  { blurb: 'Quotes and Swap buttons you sign', id: 'trading', label: 'Trading' },
  { blurb: 'xStocks and other tokenized stocks', id: 'stocks', label: 'Tokenized stocks' },
]
/** Work a bot does on the Hoot backend, which keeps running while the app is closed. */
export type RoutineSpec =
  | { type: 'briefing'; task: string; time?: string; everyHours?: number }
  | { type: 'wallet'; wallet: string; minSol: number }
  | { type: 'price'; mint: string; symbol: string; direction: 'above' | 'below'; price: number }
  | { type: 'launches'; keyword?: string; minLiquidityUsd: number; minVolume1hUsd: number; maxAgeMinutes: number }
  /** Alerts when every condition holds at once. The backend checks the metric names and units. */
  | {
      type: 'watch'
      mint: string
      symbol: string
      conditions: { metric: string; op: 'above' | 'below'; value: number }[]
      repeat: boolean
      cooldownMinutes: number
      explain: boolean
    }
  /** Alerts when a wallet buys or sells a token, at least minUsd or minSol in size. */
  | { type: 'trades'; wallet: string; side: 'buy' | 'sell' | 'both'; minUsd?: number; minSol?: number; newOnly: boolean }
  /** Alerts when a wallet's mix of these tokens is more than bandPct points off target. */
  | {
      type: 'drift'
      wallet: string
      targets: { mint: string; symbol: string; percent: number }[]
      bandPct: number
      cooldownMinutes: number
    }
  /** Alerts for one Jupiter order the user placed: fills, DCA buys and refunds. Ends with the order. */
  | {
      type: 'order'
      wallet: string
      vault: string
      orderId: string
      kind: 'dca' | 'limit'
      inputMint: string
      inputSymbol: string
      outputMint: string
      outputSymbol: string
      rounds?: number
      intervalSeconds?: number
      triggerCondition?: 'above' | 'below'
      triggerPriceUsd?: number
      endsAt: number
    }

export interface BotRoutine {
  id: string
  /** One line from the backend, e.g. "JUP below $0.15". */
  title: string
  spec: RoutineSpec
  enabled: boolean
  /** When the user last switched it on, so the backend can tell that from a stale copy. */
  resumedAt?: number
}

/** Notes a bot keeps about its user. */
export const MAX_NOTES = 20
export type Severity = 'info' | 'alert' | 'critical'

export interface BotConfig {
  /** Wallets, token mints or RWA ids, depending on the bot kind. */
  targets: string[]
  minLiquidityUsd?: number
  minVolumeUsd?: number
  maxAgeMin?: number
  keyword?: string
  requireCleanHolders?: boolean
  /** Percent for price/basis bots, SOL for the wallet stalker. */
  threshold?: number
}

export interface Bot {
  id: string
  kind: BotKind
  name: string
  /** Short role line shown under the name. */
  label: string
  avatar: BotAvatar
  pinned: boolean
  persona: PersonaId
  mission: string
  config: BotConfig
  enabled: boolean
  intervalSec: number
  createdAt: number
  lastRunAt?: number
  lastError?: string
  /** One-line result of the last run, shown on the bot card even when nothing was worth a report. */
  lastNote?: string
  /** Opaque per-bot state the runner carries between runs (seen pools, last signatures, last prices). */
  memory: Record<string, unknown>
  /** Standing instructions in the user's words: what to focus on and how to answer. */
  role?: string
  /** What the bot remembers about its user, shown and editable on its profile. */
  notes?: string[]
  /** Live-data tools it may use. Empty means all of them. */
  skills?: SkillId[]
  /** Questions offered in an empty thread. */
  starters?: string[]
  /** Server-side routines: briefings, wallet watches, price alerts, launch scouts. */
  routines?: BotRoutine[]
}

export type BotAction =
  | {
      type: 'swap'
      mint: string
      symbol: string
      /** Buy with SOL (the default) or sell the token for SOL. */
      side?: 'buy' | 'sell'
      /** Prefilled SOL to spend on a buy. */
      amountSol?: number
      /** Prefilled share of the holding to sell. */
      sellPct?: number
    }
  | { type: 'send'; to: string; amountSol: number }
  | { type: 'roast'; mint: string; symbol: string }
  | { type: 'open'; url: string; label: string }
  /** One tappable answer to the bot's question: sends `text` as the user's next message. */
  | { type: 'reply'; text: string }
  /** A routine the bot proposed. Nothing runs until the user taps it on. */
  | { type: 'routine'; routine: BotRoutine }
  /** A Jupiter DCA or limit buy the bot prepared. Nothing moves until the user signs the deposit. */
  | ({ type: 'order' } & OrderDraft)

/** What the user pays an order with. Orders only ever spend these. */
export const ORDER_INPUTS: Record<string, { decimals: number; mint: string }> = {
  SOL: { decimals: 9, mint: 'So11111111111111111111111111111111111111112' },
  USDC: { decimals: 6, mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  USDT: { decimals: 6, mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' },
}

export interface OrderDraft {
  kind: 'dca' | 'limit'
  inputMint: string
  inputSymbol: 'SOL' | 'USDC' | 'USDT'
  /** Whole units of the input token, in total. */
  inputAmount: number
  outputMint: string
  outputSymbol: string
  /** USD value when the bot prepared it. */
  usdValue: number
  rounds?: number
  intervalSeconds?: number
  triggerCondition?: 'above' | 'below'
  triggerPriceUsd?: number
  expiresDays?: number
}

/** Keeps only an order the app can show and Jupiter can take; anything odd is dropped. */
export function parseOrderDraft(raw: Record<string, unknown>): OrderDraft | null {
  const inputSymbol = String(raw.inputSymbol ?? '') as OrderDraft['inputSymbol']
  const input = ORDER_INPUTS[inputSymbol]
  const outputMint = typeof raw.outputMint === 'string' && ADDRESS.test(raw.outputMint) ? raw.outputMint : null
  const inputAmount = Number(raw.inputAmount)
  const usdValue = Number(raw.usdValue)
  if (!input || raw.inputMint !== input.mint || !outputMint || outputMint === input.mint) return null
  if (!(inputAmount > 0) || !(usdValue >= 9.5 && usdValue <= 10_000)) return null
  const base = {
    inputAmount,
    inputMint: input.mint,
    inputSymbol,
    outputMint,
    outputSymbol: typeof raw.outputSymbol === 'string' ? raw.outputSymbol.slice(0, 16) : 'token',
    usdValue,
  }
  if (raw.kind === 'dca') {
    const rounds = Number(raw.rounds)
    const intervalSeconds = Number(raw.intervalSeconds)
    if (!Number.isInteger(rounds) || rounds < 2 || rounds > 100) return null
    if (!(intervalSeconds >= 60 && intervalSeconds <= 31_536_000)) return null
    return { ...base, intervalSeconds: Math.round(intervalSeconds), kind: 'dca', rounds }
  }
  if (raw.kind === 'limit') {
    const triggerPriceUsd = Number(raw.triggerPriceUsd)
    const expiresDays = Math.min(30, Math.max(1, Math.round(Number(raw.expiresDays) || 30)))
    if (!(triggerPriceUsd > 0)) return null
    if (raw.triggerCondition !== 'above' && raw.triggerCondition !== 'below') return null
    return { ...base, expiresDays, kind: 'limit', triggerCondition: raw.triggerCondition, triggerPriceUsd }
  }
  return null
}

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

/** Reads an action from the backend, keeping only well-formed ones. */
export function parseBotAction(raw: unknown): BotAction | null {
  const action = raw as Record<string, unknown> | null
  if (!action || typeof action !== 'object') return null
  const mint = typeof action.mint === 'string' && ADDRESS.test(action.mint) ? action.mint : null
  const symbol = typeof action.symbol === 'string' ? action.symbol.slice(0, 16) : null
  const amount = Number(action.amountSol)
  if (action.type === 'swap' && mint && symbol) {
    const sellPct = Number(action.sellPct)
    return {
      mint,
      side: action.side === 'sell' ? 'sell' : 'buy',
      symbol,
      type: 'swap',
      ...(action.side !== 'sell' && amount > 0 && amount <= 1000 ? { amountSol: amount } : {}),
      ...(action.side === 'sell' && sellPct > 0 && sellPct <= 100 ? { sellPct: Math.round(sellPct) } : {}),
    }
  }
  if (action.type === 'roast' && mint && symbol) return { mint, symbol, type: 'roast' }
  if (action.type === 'order') {
    const order = parseOrderDraft(action)
    return order ? { ...order, type: 'order' } : null
  }
  if (
    action.type === 'send' &&
    typeof action.to === 'string' &&
    ADDRESS.test(action.to) &&
    amount > 0 &&
    amount <= 1000
  ) {
    return { amountSol: amount, to: action.to, type: 'send' }
  }
  if (
    action.type === 'open' &&
    typeof action.url === 'string' &&
    action.url.startsWith('https://') &&
    typeof action.label === 'string'
  ) {
    return { label: action.label.slice(0, 40), type: 'open', url: action.url }
  }
  if (action.type === 'reply' && typeof action.text === 'string' && action.text.trim()) {
    return { text: action.text.trim().slice(0, 40), type: 'reply' }
  }
  const routine = action.routine as Record<string, any> | undefined
  if (
    action.type === 'routine' &&
    typeof routine?.id === 'string' &&
    typeof routine.title === 'string' &&
    typeof routine.spec?.type === 'string'
  ) {
    return { routine: routine as BotRoutine, type: 'routine' }
  }
  return null
}

export interface TokenCardItem {
  mint: string
  symbol: string
  name: string
  image?: string
  pool?: string
  dex?: string
  ageMinutes?: number
  priceUsd?: number
  change1hPct?: number
  change24hPct?: number
  liquidityUsd?: number
  volume1hUsd?: number
  volume24hUsd?: number
  fdvUsd?: number
  buys1h?: number
  sells1h?: number
  verified?: boolean
  mintAuthorityDisabled?: boolean
  freezeAuthorityDisabled?: boolean
  topHoldersPct?: number
}

export interface TokenAuditCard {
  type: 'audit'
  mint: string
  symbol: string
  name: string
  image?: string
  pool?: string
  priceUsd?: number
  liquidityUsd?: number
  fdvUsd?: number
  marketCapUsd?: number
  volume24hUsd?: number
  holders?: number
  top10Pct?: number
  devHoldingPct?: number
  mintAuth: string
  freezeAuth: string
  honeypot: string
  trustScore?: number
  verified: boolean
  riskScore: number
  riskLevel: 'low' | 'medium' | 'high'
  topHolders?: { address: string; label?: string; percentage: number; valueUsd?: number }[]
}

export interface WalletCard {
  type: 'wallet'
  wallet: string
  totalUsd: number
  solAmount?: number
  solUsd?: number
  holdings: { mint: string; symbol: string; amount: number; valueUsd?: number }[]
}

export interface ActivityCard {
  type: 'activity'
  wallet: string
  items: { at?: string; type?: string; protocol?: string; description: string; failed?: boolean; signature: string }[]
}

export interface QuoteCard {
  type: 'quote'
  inputMint: string
  inputSymbol: string
  inputAmount: number
  outputMint: string
  outputSymbol: string
  outputAmount: number
  priceImpactPct?: number
  route: string[]
}

export interface TradersCard {
  type: 'traders'
  title: string
  items: {
    name: string
    winRatePct?: number
    avgReturnPct?: number
    sharpe?: number
    positions?: number
    confidence?: string | null
    bias?: string
    openPositions?: { asset: string; direction?: string; returnPct?: number }[]
  }[]
}

export interface StocksCard {
  type: 'stocks'
  items: { symbol: string; name: string; priceUsd?: number; change24hPct?: number; volume24hUsd?: number }[]
}

export interface HoldersCard {
  type: 'holders'
  mint: string
  top5Pct: number
  top10Pct: number
  items: { address: string; label?: string; percentage: number; valueUsd?: number }[]
}

export interface TradesCard {
  type: 'trades'
  pool: string
  buyCount: number
  sellCount: number
  buyVolumeUsd: number
  sellVolumeUsd: number
  items: { at?: string; kind: 'buy' | 'sell'; valueUsd?: number; wallet?: string }[]
}

export interface TraderProfileCard {
  type: 'trader_profile'
  name: string
  audience?: number
  bias?: string
  profileUrl?: string
  windows: {
    window: '1D' | '7D' | '30D'
    winRatePct?: number
    avgReturnPct?: number
    sharpe?: number
    positions?: number
    confidence?: string | null
  }[]
  openPositions: {
    asset: string
    direction?: string
    entry?: number
    currentPrice?: number
    returnPct?: number
    since?: string
  }[]
}

export interface CallsCard {
  type: 'calls'
  title: string
  items: {
    trader: string
    at?: string
    post: string
    url?: string
    calls: { asset: string; direction?: string; price?: number; type?: string }[]
  }[]
}

export interface PositioningCard {
  type: 'positioning'
  asset: string
  symbol: string
  longPct?: number
  shortPct?: number
  longCount?: number
  shortCount?: number
  bias?: string
  topLong: string[]
  topShort: string[]
}

export interface ThesesCard {
  type: 'theses'
  asset: string
  items: { side: 'long' | 'short' | 'neutral'; title: string; statement: string; backers?: number }[]
}

export interface SignalsCard {
  type: 'signals'
  view: 'trending' | 'smart_money' | 'crowd_fade' | 'early_opportunities'
  title: string
  items: {
    asset: string
    symbol: string
    direction?: string
    metrics: { label: string; value: string }[]
  }[]
}

export type BotCard =
  | { type: 'tokens'; title: string; items: TokenCardItem[] }
  | TokenAuditCard
  | HoldersCard
  | TradesCard
  | WalletCard
  | ActivityCard
  | QuoteCard
  | TradersCard
  | TraderProfileCard
  | CallsCard
  | PositioningCard
  | ThesesCard
  | SignalsCard
  | StocksCard

function optNum(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

function optImg(value: unknown) {
  return typeof value === 'string' && value.startsWith('https://') ? value.slice(0, 300) : undefined
}

function parseTokenItem(raw: unknown): TokenCardItem | null {
  const item = raw as Record<string, unknown> | null
  if (!item || typeof item !== 'object') return null
  const mint = typeof item.mint === 'string' && ADDRESS.test(item.mint) ? item.mint : null
  if (!mint) return null
  const symbol = typeof item.symbol === 'string' && item.symbol.trim() ? item.symbol.trim().slice(0, 16) : 'TOKEN'
  const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 48) : symbol
  return {
    mint,
    name,
    symbol,
    ...(optImg(item.image) ? { image: optImg(item.image) } : {}),
    ...(typeof item.pool === 'string' && ADDRESS.test(item.pool) ? { pool: item.pool } : {}),
    ...(typeof item.dex === 'string' ? { dex: item.dex.slice(0, 24) } : {}),
    ...(optNum(item.ageMinutes) !== undefined ? { ageMinutes: optNum(item.ageMinutes) } : {}),
    ...(optNum(item.priceUsd) !== undefined ? { priceUsd: optNum(item.priceUsd) } : {}),
    ...(optNum(item.change1hPct) !== undefined ? { change1hPct: optNum(item.change1hPct) } : {}),
    ...(optNum(item.change24hPct) !== undefined ? { change24hPct: optNum(item.change24hPct) } : {}),
    ...(optNum(item.liquidityUsd) !== undefined ? { liquidityUsd: optNum(item.liquidityUsd) } : {}),
    ...(optNum(item.volume1hUsd) !== undefined ? { volume1hUsd: optNum(item.volume1hUsd) } : {}),
    ...(optNum(item.volume24hUsd) !== undefined ? { volume24hUsd: optNum(item.volume24hUsd) } : {}),
    ...(optNum(item.fdvUsd) !== undefined ? { fdvUsd: optNum(item.fdvUsd) } : {}),
    ...(optNum(item.buys1h) !== undefined ? { buys1h: optNum(item.buys1h) } : {}),
    ...(optNum(item.sells1h) !== undefined ? { sells1h: optNum(item.sells1h) } : {}),
    ...(typeof item.verified === 'boolean' ? { verified: item.verified } : {}),
    ...(typeof item.mintAuthorityDisabled === 'boolean' ? { mintAuthorityDisabled: item.mintAuthorityDisabled } : {}),
    ...(typeof item.freezeAuthorityDisabled === 'boolean'
      ? { freezeAuthorityDisabled: item.freezeAuthorityDisabled }
      : {}),
    ...(optNum(item.topHoldersPct) !== undefined ? { topHoldersPct: optNum(item.topHoldersPct) } : {}),
  }
}

export function parseBotCards(raw: unknown): BotCard[] {
  if (!Array.isArray(raw)) return []
  const cards: BotCard[] = []
  for (const entry of raw.slice(0, 4)) {
    const card = entry as Record<string, unknown> | null
    if (!card || typeof card !== 'object') continue
    if (card.type === 'tokens' && Array.isArray(card.items)) {
      const items = card.items.map(parseTokenItem).filter((item): item is TokenCardItem => Boolean(item))
      if (items.length) {
        cards.push({
          items,
          title: typeof card.title === 'string' && card.title.trim() ? card.title.trim().slice(0, 48) : 'Tokens',
          type: 'tokens',
        })
      }
    } else if (card.type === 'audit' && typeof card.mint === 'string' && ADDRESS.test(card.mint)) {
      const riskScore = Math.min(100, Math.max(0, Math.round(Number(card.riskScore) || 0)))
      const riskLevel =
        card.riskLevel === 'high' || card.riskLevel === 'medium' || card.riskLevel === 'low'
          ? card.riskLevel
          : riskScore >= 60
            ? 'high'
            : riskScore >= 30
              ? 'medium'
              : 'low'
      const topHolders = Array.isArray(card.topHolders)
        ? card.topHolders
            .map((h: any) =>
              h && typeof h.address === 'string' && Number.isFinite(Number(h.percentage))
                ? {
                    address: h.address.slice(0, 44),
                    ...(typeof h.label === 'string' && h.label ? { label: h.label.slice(0, 32) } : {}),
                    percentage: Number(h.percentage),
                    ...(optNum(h.valueUsd) !== undefined ? { valueUsd: optNum(h.valueUsd) } : {}),
                  }
                : null,
            )
            .filter((item): item is NonNullable<typeof item> => Boolean(item))
            .slice(0, 5)
        : undefined
      cards.push({
        ...(optNum(card.devHoldingPct) !== undefined ? { devHoldingPct: optNum(card.devHoldingPct) } : {}),
        ...(optNum(card.fdvUsd) !== undefined ? { fdvUsd: optNum(card.fdvUsd) } : {}),
        freezeAuth: typeof card.freezeAuth === 'string' ? card.freezeAuth : 'unknown',
        ...(optNum(card.holders) !== undefined ? { holders: optNum(card.holders) } : {}),
        honeypot: typeof card.honeypot === 'string' ? card.honeypot : 'unknown',
        ...(optImg(card.image) ? { image: optImg(card.image) } : {}),
        ...(optNum(card.liquidityUsd) !== undefined ? { liquidityUsd: optNum(card.liquidityUsd) } : {}),
        ...(optNum(card.marketCapUsd) !== undefined ? { marketCapUsd: optNum(card.marketCapUsd) } : {}),
        mint: card.mint,
        mintAuth: typeof card.mintAuth === 'string' ? card.mintAuth : 'unknown',
        name: typeof card.name === 'string' && card.name.trim() ? card.name.trim().slice(0, 48) : 'Token',
        ...(typeof card.pool === 'string' && ADDRESS.test(card.pool) ? { pool: card.pool } : {}),
        ...(optNum(card.priceUsd) !== undefined ? { priceUsd: optNum(card.priceUsd) } : {}),
        riskLevel,
        riskScore,
        symbol: typeof card.symbol === 'string' && card.symbol.trim() ? card.symbol.trim().slice(0, 16) : 'TOKEN',
        ...(optNum(card.top10Pct) !== undefined ? { top10Pct: optNum(card.top10Pct) } : {}),
        ...(topHolders?.length ? { topHolders } : {}),
        ...(optNum(card.trustScore) !== undefined ? { trustScore: optNum(card.trustScore) } : {}),
        type: 'audit',
        verified: Boolean(card.verified),
        ...(optNum(card.volume24hUsd) !== undefined ? { volume24hUsd: optNum(card.volume24hUsd) } : {}),
      })
    } else if (card.type === 'wallet' && typeof card.wallet === 'string' && Array.isArray(card.holdings)) {
      const holdings = card.holdings
        .map((h: any) =>
          h && typeof h.mint === 'string' && ADDRESS.test(h.mint) && typeof h.symbol === 'string'
            ? {
                amount: Number(h.amount) || 0,
                mint: h.mint,
                symbol: h.symbol.slice(0, 14),
                ...(optNum(h.valueUsd) !== undefined ? { valueUsd: optNum(h.valueUsd) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 7)
      cards.push({
        holdings,
        ...(optNum(card.solAmount) !== undefined ? { solAmount: optNum(card.solAmount) } : {}),
        ...(optNum(card.solUsd) !== undefined ? { solUsd: optNum(card.solUsd) } : {}),
        totalUsd: Number(card.totalUsd) || 0,
        type: 'wallet',
        wallet: card.wallet.slice(0, 44),
      })
    } else if (card.type === 'activity' && typeof card.wallet === 'string' && Array.isArray(card.items)) {
      const items = card.items
        .map((ev: any) =>
          ev && typeof ev.description === 'string' && typeof ev.signature === 'string'
            ? {
                ...(typeof ev.at === 'string' ? { at: ev.at } : {}),
                description: ev.description.slice(0, 180),
                failed: Boolean(ev.failed),
                ...(typeof ev.protocol === 'string' ? { protocol: ev.protocol.slice(0, 20) } : {}),
                signature: ev.signature.slice(0, 96),
                ...(typeof ev.type === 'string' ? { type: ev.type.slice(0, 20) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 6)
      if (items.length) cards.push({ items, type: 'activity', wallet: card.wallet.slice(0, 44) })
    } else if (
      card.type === 'quote' &&
      typeof card.inputMint === 'string' &&
      typeof card.outputMint === 'string' &&
      optNum(card.inputAmount) !== undefined &&
      optNum(card.outputAmount) !== undefined
    ) {
      cards.push({
        inputAmount: optNum(card.inputAmount)!,
        inputMint: card.inputMint.slice(0, 44),
        inputSymbol: typeof card.inputSymbol === 'string' ? card.inputSymbol.slice(0, 16) : 'IN',
        outputAmount: optNum(card.outputAmount)!,
        outputMint: card.outputMint.slice(0, 44),
        outputSymbol: typeof card.outputSymbol === 'string' ? card.outputSymbol.slice(0, 16) : 'OUT',
        ...(optNum(card.priceImpactPct) !== undefined ? { priceImpactPct: optNum(card.priceImpactPct) } : {}),
        route: Array.isArray(card.route)
          ? card.route.filter((r): r is string => typeof r === 'string').slice(0, 4)
          : [],
        type: 'quote',
      })
    } else if (card.type === 'traders' && Array.isArray(card.items)) {
      const items = card.items
        .map((t: any) =>
          t && typeof t.name === 'string'
            ? {
                ...(optNum(t.avgReturnPct) !== undefined ? { avgReturnPct: optNum(t.avgReturnPct) } : {}),
                ...(typeof t.bias === 'string' ? { bias: t.bias.slice(0, 16) } : {}),
                confidence: typeof t.confidence === 'string' ? t.confidence : null,
                name: t.name.slice(0, 32),
                ...(Array.isArray(t.openPositions)
                  ? {
                      openPositions: t.openPositions
                        .map((pos: any) =>
                          pos && typeof pos.asset === 'string'
                            ? {
                                asset: pos.asset.slice(0, 16),
                                ...(typeof pos.direction === 'string' ? { direction: pos.direction.slice(0, 10) } : {}),
                                ...(optNum(pos.returnPct) !== undefined ? { returnPct: optNum(pos.returnPct) } : {}),
                              }
                            : null,
                        )
                        .filter((p: unknown): p is { asset: string; direction?: string; returnPct?: number } => Boolean(p))
                        .slice(0, 3),
                    }
                  : {}),
                ...(optNum(t.positions) !== undefined ? { positions: optNum(t.positions) } : {}),
                ...(optNum(t.sharpe) !== undefined ? { sharpe: optNum(t.sharpe) } : {}),
                ...(optNum(t.winRatePct) !== undefined ? { winRatePct: optNum(t.winRatePct) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 5)
      if (items.length) {
        cards.push({
          items,
          title: typeof card.title === 'string' ? card.title.slice(0, 40) : 'Top Traders',
          type: 'traders',
        })
      }
    } else if (card.type === 'stocks' && Array.isArray(card.items)) {
      const items = card.items
        .map((s: any) =>
          s && typeof s.symbol === 'string'
            ? {
                ...(optNum(s.change24hPct) !== undefined ? { change24hPct: optNum(s.change24hPct) } : {}),
                name: typeof s.name === 'string' ? s.name.slice(0, 40) : s.symbol,
                ...(optNum(s.priceUsd) !== undefined ? { priceUsd: optNum(s.priceUsd) } : {}),
                symbol: s.symbol.slice(0, 12),
                ...(optNum(s.volume24hUsd) !== undefined ? { volume24hUsd: optNum(s.volume24hUsd) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 6)
      if (items.length) cards.push({ items, type: 'stocks' })
    } else if (card.type === 'holders' && typeof card.mint === 'string' && Array.isArray(card.items)) {
      const items = card.items
        .map((h: any) =>
          h && typeof h.address === 'string' && optNum(h.percentage) !== undefined
            ? {
                address: h.address.slice(0, 44),
                ...(typeof h.label === 'string' ? { label: h.label.slice(0, 32) } : {}),
                percentage: optNum(h.percentage)!,
                ...(optNum(h.valueUsd) !== undefined ? { valueUsd: optNum(h.valueUsd) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 8)
      if (items.length) {
        cards.push({
          items,
          mint: card.mint.slice(0, 44),
          top10Pct: optNum(card.top10Pct) ?? 0,
          top5Pct: optNum(card.top5Pct) ?? 0,
          type: 'holders',
        })
      }
    } else if (card.type === 'trades' && typeof card.pool === 'string' && Array.isArray(card.items)) {
      const items = card.items
        .map((t: any) =>
          t && (t.kind === 'buy' || t.kind === 'sell')
            ? {
                ...(typeof t.at === 'string' ? { at: t.at.slice(0, 32) } : {}),
                kind: t.kind as 'buy' | 'sell',
                ...(optNum(t.valueUsd) !== undefined ? { valueUsd: optNum(t.valueUsd) } : {}),
                ...(typeof t.wallet === 'string' ? { wallet: t.wallet.slice(0, 44) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 8)
      if (items.length) {
        cards.push({
          buyCount: optNum(card.buyCount) ?? 0,
          buyVolumeUsd: optNum(card.buyVolumeUsd) ?? 0,
          items,
          pool: card.pool.slice(0, 44),
          sellCount: optNum(card.sellCount) ?? 0,
          sellVolumeUsd: optNum(card.sellVolumeUsd) ?? 0,
          type: 'trades',
        })
      }
    } else if (card.type === 'trader_profile' && typeof card.name === 'string') {
      const windows = (Array.isArray(card.windows) ? card.windows : [])
        .map((w: any) =>
          w && (w.window === '1D' || w.window === '7D' || w.window === '30D')
            ? {
                ...(optNum(w.avgReturnPct) !== undefined ? { avgReturnPct: optNum(w.avgReturnPct) } : {}),
                confidence: typeof w.confidence === 'string' ? w.confidence : null,
                ...(optNum(w.positions) !== undefined ? { positions: optNum(w.positions) } : {}),
                ...(optNum(w.sharpe) !== undefined ? { sharpe: optNum(w.sharpe) } : {}),
                window: w.window as '1D' | '7D' | '30D',
                ...(optNum(w.winRatePct) !== undefined ? { winRatePct: optNum(w.winRatePct) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
      const openPositions = (Array.isArray(card.openPositions) ? card.openPositions : [])
        .map((p: any) =>
          p && typeof p.asset === 'string'
            ? {
                asset: p.asset.slice(0, 16),
                ...(optNum(p.currentPrice) !== undefined ? { currentPrice: optNum(p.currentPrice) } : {}),
                ...(typeof p.direction === 'string' ? { direction: p.direction.slice(0, 10) } : {}),
                ...(optNum(p.entry) !== undefined ? { entry: optNum(p.entry) } : {}),
                ...(optNum(p.returnPct) !== undefined ? { returnPct: optNum(p.returnPct) } : {}),
                ...(typeof p.since === 'string' ? { since: p.since.slice(0, 32) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 6)
      cards.push({
        ...(optNum(card.audience) !== undefined ? { audience: optNum(card.audience) } : {}),
        ...(typeof card.bias === 'string' ? { bias: card.bias.slice(0, 24) } : {}),
        name: card.name.slice(0, 36),
        openPositions,
        ...(typeof card.profileUrl === 'string' && card.profileUrl.startsWith('https://')
          ? { profileUrl: card.profileUrl.slice(0, 200) }
          : {}),
        type: 'trader_profile',
        windows,
      })
    } else if (card.type === 'calls' && Array.isArray(card.items)) {
      const items = card.items
        .map((c: any) =>
          c && typeof c.trader === 'string'
            ? {
                ...(typeof c.at === 'string' ? { at: c.at.slice(0, 32) } : {}),
                calls: (Array.isArray(c.calls) ? c.calls : [])
                  .map((item: any) =>
                    item && typeof item.asset === 'string'
                      ? {
                          asset: item.asset.slice(0, 16),
                          ...(typeof item.direction === 'string' ? { direction: item.direction.slice(0, 12) } : {}),
                          ...(optNum(item.price) !== undefined ? { price: optNum(item.price) } : {}),
                          ...(typeof item.type === 'string' ? { type: item.type.slice(0, 12) } : {}),
                        }
                      : null,
                  )
                  .filter((item: unknown): item is { asset: string; direction?: string; price?: number; type?: string } => Boolean(item))
                  .slice(0, 3),
                post: typeof c.post === 'string' ? c.post.slice(0, 180) : '',
                trader: c.trader.slice(0, 32),
                ...(typeof c.url === 'string' && c.url.startsWith('https://') ? { url: c.url.slice(0, 200) } : {}),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 5)
      if (items.length) {
        cards.push({
          items,
          title: typeof card.title === 'string' ? card.title.slice(0, 40) : 'Latest KOL Calls',
          type: 'calls',
        })
      }
    } else if (card.type === 'positioning' && typeof card.asset === 'string') {
      cards.push({
        asset: card.asset.slice(0, 40),
        ...(typeof card.bias === 'string' ? { bias: card.bias.slice(0, 24) } : {}),
        ...(optNum(card.longCount) !== undefined ? { longCount: optNum(card.longCount) } : {}),
        ...(optNum(card.longPct) !== undefined ? { longPct: optNum(card.longPct) } : {}),
        ...(optNum(card.shortCount) !== undefined ? { shortCount: optNum(card.shortCount) } : {}),
        ...(optNum(card.shortPct) !== undefined ? { shortPct: optNum(card.shortPct) } : {}),
        symbol: typeof card.symbol === 'string' ? card.symbol.slice(0, 16) : card.asset.slice(0, 12).toUpperCase(),
        topLong: (Array.isArray(card.topLong) ? card.topLong : [])
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 5),
        topShort: (Array.isArray(card.topShort) ? card.topShort : [])
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 5),
        type: 'positioning',
      })
    } else if (card.type === 'theses' && typeof card.asset === 'string' && Array.isArray(card.items)) {
      const items = card.items
        .map((t: any) =>
          t && typeof t.title === 'string'
            ? {
                ...(optNum(t.backers) !== undefined ? { backers: optNum(t.backers) } : {}),
                side: (t.side === 'long' || t.side === 'short' ? t.side : 'neutral') as 'long' | 'short' | 'neutral',
                statement: typeof t.statement === 'string' ? t.statement.slice(0, 180) : '',
                title: t.title.slice(0, 72),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 6)
      if (items.length) {
        cards.push({
          asset: card.asset.slice(0, 40),
          items,
          type: 'theses',
        })
      }
    } else if (card.type === 'signals' && Array.isArray(card.items)) {
      const view =
        card.view === 'smart_money' || card.view === 'crowd_fade' || card.view === 'early_opportunities'
          ? card.view
          : 'trending'
      const items = card.items
        .map((s: any) =>
          s && typeof s.asset === 'string'
            ? {
                asset: s.asset.slice(0, 36),
                ...(typeof s.direction === 'string' ? { direction: s.direction.slice(0, 20) } : {}),
                metrics: (Array.isArray(s.metrics) ? s.metrics : [])
                  .map((m: any) =>
                    m && typeof m.label === 'string' && typeof m.value === 'string'
                      ? { label: m.label.slice(0, 20), value: m.value.slice(0, 20) }
                      : null,
                  )
                  .filter((m: unknown): m is { label: string; value: string } => Boolean(m))
                  .slice(0, 3),
                symbol: typeof s.symbol === 'string' ? s.symbol.slice(0, 12) : s.asset.slice(0, 10).toUpperCase(),
              }
            : null,
        )
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .slice(0, 6)
      if (items.length) {
        cards.push({
          items,
          title: typeof card.title === 'string' ? card.title.slice(0, 44) : 'Market Signals',
          type: 'signals',
          view,
        })
      }
    }
  }
  return cards
}

export interface Fact {
  label: string
  value: string
}

export interface BotHandoff {
  botId: string
  name: string
  question: string
  answer: string
}

export interface Report {
  id: string
  botId: string
  at: number
  severity: Severity
  title: string
  body: string
  facts: Fact[]
  actions: BotAction[]
  /** Structured interactive token/audit cards attached to this message. */
  cards?: BotCard[]
  /** Specialist teammates consulted in parallel during this answer. */
  handoffs?: BotHandoff[]
  read: boolean
  /** Set on messages the user typed. Everything else in a thread came from the bot. */
  from?: 'user'
  /** Tokens the bot looked up for this answer ("BONK <mint>"), sent back so a follow-up can say "buy it". */
  context?: string
  /** How long the bot took to answer a chat message, shown as "Thought for 6s". */
  thoughtMs?: number
}

export type ReportDraft = Pick<Report, 'severity' | 'title' | 'body' | 'facts' | 'actions'>

export interface SwarmSettings {
  /** Hoot backend that fronts CoinGecko. The API key lives there, never in the app. */
  apiUrl: string
  /** Mainnet RPC used by the wallet bots. */
  rpcUrl: string
}

export interface RunContext {
  settings: SwarmSettings
  /** True when the user tapped "Run now": ignore dedupe memory where it makes sense. */
  force: boolean
}

export interface RunResult {
  reports: ReportDraft[]
  memory: Record<string, unknown>
  note: string
}

export interface BotKindMeta {
  kind: BotKind
  label: string
  emoji: string
  blurb: string
  defaultMission: string
  defaultIntervalSec: number
  targetLabel?: string
  targetPlaceholder?: string
  targetRequired?: boolean
  thresholdLabel?: string
  defaultConfig: BotConfig
}

export const BOT_KINDS: BotKindMeta[] = [
  {
    kind: 'scout',
    label: 'Long-Tail Scout',
    emoji: '🛰️',
    blurb: 'Scans new Solana pools. Speaks only when liquidity, volume and holders all check out.',
    defaultMission: 'Scan new Solana pools and flag only the ones with real liquidity, real volume and clean holders.',
    defaultIntervalSec: 120,
    defaultConfig: {
      targets: [],
      minLiquidityUsd: 15000,
      minVolumeUsd: 10000,
      maxAgeMin: 180,
      requireCleanHolders: true,
    },
  },
  {
    kind: 'basis',
    label: 'Basis Hunter',
    emoji: '⚖️',
    blurb: 'Compares each Solana tokenized-stock wrapper against the aggregate tokenized price.',
    defaultMission: 'Watch tokenized stock wrappers on Solana and yell when one trades away from the pack.',
    defaultIntervalSec: 300,
    targetLabel: 'RWA ids (optional)',
    targetPlaceholder: 'nvidia, tesla — blank = top stocks',
    thresholdLabel: 'Alert at % gap',
    defaultConfig: { targets: [], threshold: 1.5 },
  },
  {
    kind: 'stalker',
    label: 'Wallet Stalker',
    emoji: '🕵️',
    blurb: 'Watches wallets around the clock and reports when they move size.',
    defaultMission: 'Watch these wallets and report every meaningful move.',
    defaultIntervalSec: 90,
    targetLabel: 'Wallet addresses',
    targetPlaceholder: 'One or more, comma separated',
    targetRequired: true,
    thresholdLabel: 'Min SOL moved',
    defaultConfig: { targets: [], threshold: 1 },
  },
  {
    kind: 'roaster',
    label: 'Rug Roaster',
    emoji: '🔥',
    blurb: 'Throw it a token. It comes back with a data-backed roast: holders, authorities, liquidity.',
    defaultMission: 'Roast any token I throw at you using holder, authority and liquidity data.',
    defaultIntervalSec: 600,
    targetLabel: 'Token mints',
    targetPlaceholder: 'One or more, comma separated',
    targetRequired: true,
    defaultConfig: { targets: [] },
  },
  {
    kind: 'guardian',
    label: 'Position Guardian',
    emoji: '🛡️',
    blurb: 'Tracks what a wallet holds and warns when a position moves hard.',
    defaultMission: 'Watch my holdings and warn me when anything moves hard.',
    defaultIntervalSec: 180,
    targetLabel: 'Wallet address',
    targetPlaceholder: 'Defaults to your connected wallet',
    targetRequired: true,
    thresholdLabel: 'Alert at % move',
    defaultConfig: { targets: [], threshold: 10 },
  },
  {
    kind: 'custom',
    label: 'Custom Task Bot',
    emoji: '🧪',
    blurb: 'Describe a mission in plain words. It turns it into pool filters and gets to work.',
    defaultMission: 'Watch every new stock-paired meme and tell me only the ones with real volume in the first hour.',
    defaultIntervalSec: 120,
    defaultConfig: { targets: [] },
  },
]

const UNASSIGNED: BotKindMeta = {
  blurb: 'Waiting for a job.',
  defaultConfig: { targets: [] },
  defaultIntervalSec: 120,
  defaultMission: '',
  emoji: '💬',
  kind: 'unassigned',
  label: 'No job yet',
}

export function getKindMeta(kind: BotKind) {
  return BOT_KINDS.find((item) => item.kind === kind) ?? UNASSIGNED
}
