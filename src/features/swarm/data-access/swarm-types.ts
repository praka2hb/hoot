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

export interface Fact {
  label: string
  value: string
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
