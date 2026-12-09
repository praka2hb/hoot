import {
  getNewPools,
  getRwa,
  getTokenInfo,
  getTokenMarket,
  getTokenPrices,
  getTopStockRwaIds,
  type NewPool,
  type TokenInfo,
} from './coingecko'
import { fmtAge, fmtAmount, fmtPct, fmtUsd, short } from './format'
import { speak } from './persona'
import { getHoldings, getSignatures, getWalletMove } from './solana-rpc'
import type { Bot, BotConfig, Fact, ReportDraft, RunContext, RunResult, Severity } from './swarm-types'

const MAX_SEEN = 400
const WSOL = 'So11111111111111111111111111111111111111112'

function list(memory: Record<string, unknown>, key: string): string[] {
  const value = memory[key]
  return Array.isArray(value) ? (value as string[]) : []
}

function record<T>(memory: Record<string, unknown>, key: string): Record<string, T> {
  const value = memory[key]
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, T>) : {}
}

// ---------------------------------------------------------------------------------------------------------
// Custom missions
// ---------------------------------------------------------------------------------------------------------

function parseMoney(text: string, words: string[]) {
  // "$50k volume", "volume over 50,000", "liquidity > 20k"
  for (const word of words) {
    const patterns = [
      new RegExp(`\\$?([\\d,.]+)\\s*([kmb])?\\s*(?:usd\\s*)?(?:in\\s+|of\\s+)?${word}`, 'i'),
      new RegExp(`${word}[^\\d$]{0,20}\\$?([\\d,.]+)\\s*([kmb])?`, 'i'),
    ]
    for (const pattern of patterns) {
      const match = pattern.exec(text)
      if (match) {
        const base = Number.parseFloat(match[1].replace(/,/g, ''))
        const scale = { b: 1e9, k: 1e3, m: 1e6 }[match[2]?.toLowerCase() as 'b' | 'k' | 'm'] ?? 1
        if (Number.isFinite(base)) {
          return base * scale
        }
      }
    }
  }
  return undefined
}

const STOCK_HINTS = ['stock', 'equity', 'equities', 'xstock', 'tokenized', 'rwa']
const STOCK_TICKERS = [
  'TSLA',
  'NVDA',
  'AAPL',
  'MSFT',
  'AMZN',
  'GOOGL',
  'META',
  'COIN',
  'MSTR',
  'SPY',
  'QQQ',
  'HOOD',
  'CRCL',
]

/**
 * Turns a plain-language mission into pool filters with keyword rules. It understands money thresholds for
 * volume and liquidity, "first hour" / "last N minutes|hours" age windows, "clean holders", stock pairing and
 * a quoted keyword. Anything else in the mission is ignored, and the bot shows which filters it derived.
 */
export function parseMission(mission: string): BotConfig {
  const text = mission.toLowerCase()
  const config: BotConfig = { targets: [] }

  config.minVolumeUsd = parseMoney(text, ['volume', 'vol'])
  config.minLiquidityUsd = parseMoney(text, ['liquidity', 'liq', 'tvl'])
  if (config.minVolumeUsd === undefined && /(real|serious|actual|strong|high)\s+volume/.test(text)) {
    config.minVolumeUsd = 25000
  }
  if (config.minLiquidityUsd === undefined && /(real|serious|actual|deep|strong)\s+liquidity/.test(text)) {
    config.minLiquidityUsd = 20000
  }

  const window = /(?:first|last|past|within)\s+(\d+)?\s*(minute|min|hour|hr|day)/.exec(text)
  if (window) {
    const count = window[1] ? Number.parseInt(window[1], 10) : 1
    const unit = window[2].startsWith('m') ? 1 : window[2].startsWith('h') ? 60 : 1440
    config.maxAgeMin = count * unit
  }

  if (/clean|safe|no rug|not a rug|legit/.test(text)) {
    config.requireCleanHolders = true
  }

  const quoted = /["'“]([^"'”]{2,24})["'”]/.exec(mission)
  if (quoted) {
    config.keyword = quoted[1]
  } else if (STOCK_HINTS.some((hint) => text.includes(hint))) {
    config.keyword = '@stock'
  }

  return config
}

export function describeFilters(config: BotConfig) {
  const parts: string[] = []
  if (config.minLiquidityUsd) parts.push(`liquidity ≥ ${fmtUsd(config.minLiquidityUsd)}`)
  if (config.minVolumeUsd) parts.push(`1h volume ≥ ${fmtUsd(config.minVolumeUsd)}`)
  if (config.maxAgeMin) parts.push(`pool age ≤ ${fmtAge(config.maxAgeMin)}`)
  if (config.keyword === '@stock') parts.push('stock-themed name or pair')
  else if (config.keyword) parts.push(`name contains "${config.keyword}"`)
  if (config.requireCleanHolders) parts.push('clean holders and authorities')
  return parts.length ? parts.join(' · ') : 'every new pool (no filters understood)'
}

// ---------------------------------------------------------------------------------------------------------
// Scout + Custom
// ---------------------------------------------------------------------------------------------------------

function matchesKeyword(pool: NewPool, keyword: string | undefined) {
  if (!keyword) {
    return true
  }
  const haystack = `${pool.name} ${pool.baseName} ${pool.baseSymbol} ${pool.quoteSymbol}`.toUpperCase()
  if (keyword === '@stock') {
    return (
      STOCK_TICKERS.some((ticker) => new RegExp(`(^|[^A-Z])${ticker}(X|ON)?([^A-Z]|$)`).test(haystack)) ||
      /STOCK|XSTOCK|TOKENIZED/.test(haystack)
    )
  }
  return haystack.includes(keyword.toUpperCase())
}

function cleanliness(info: TokenInfo): { clean: boolean; problems: string[] } {
  const problems: string[] = []
  if (info.mintAuthority === 'yes') problems.push('mint authority live')
  if (info.freezeAuthority === 'yes') problems.push('freeze authority live')
  if (info.honeypot === 'yes') problems.push('flagged honeypot')
  if (info.top10Pct === null) problems.push('no holder data yet')
  if (info.top10Pct !== null && info.top10Pct > 40) problems.push(`top 10 hold ${info.top10Pct.toFixed(0)}%`)
  if (info.devHoldingPct !== null && info.devHoldingPct > 10)
    problems.push(`dev holds ${info.devHoldingPct.toFixed(0)}%`)
  return { clean: problems.length === 0, problems }
}

async function runPoolWatcher(bot: Bot, ctx: RunContext): Promise<RunResult> {
  const { config } = bot
  const key = ctx.settings.apiUrl
  const seen = new Set(ctx.force ? [] : list(bot.memory, 'seen'))
  const pools = await getNewPools(key)

  const candidates = pools.filter(
    (pool) =>
      !seen.has(pool.address) &&
      pool.liquidityUsd >= (config.minLiquidityUsd ?? 0) &&
      pool.volumeH1Usd >= (config.minVolumeUsd ?? 0) &&
      pool.ageMin <= (config.maxAgeMin ?? Number.POSITIVE_INFINITY) &&
      matchesKeyword(pool, config.keyword),
  )

  // Strongest first, and only a few per run: each one costs an extra holder lookup on a rate-limited API.
  candidates.sort((a, b) => b.volumeH1Usd - a.volumeH1Usd)
  const shortlist = candidates.slice(0, 3)
  const reports: ReportDraft[] = []
  let rejected = 0

  for (const pool of shortlist) {
    seen.add(pool.address)
    let info: TokenInfo | null = null
    try {
      info = await getTokenInfo(key, pool.baseMint)
    } catch {
      // Brand new tokens often have no info record yet.
    }

    const verdict = info ? cleanliness(info) : { clean: false, problems: ['no holder data yet'] }
    if (config.requireCleanHolders && !verdict.clean) {
      rejected++
      continue
    }

    const severity: Severity = verdict.clean ? 'alert' : 'info'
    const facts: Fact[] = [
      { label: 'Liquidity', value: fmtUsd(pool.liquidityUsd) },
      { label: '1h volume', value: fmtUsd(pool.volumeH1Usd) },
      { label: 'Age', value: fmtAge(pool.ageMin) },
      { label: '1h price', value: fmtPct(pool.priceChangeH1) },
      { label: 'Buys / sells 1h', value: `${pool.buysH1} / ${pool.sellsH1}` },
      { label: 'FDV', value: fmtUsd(pool.fdvUsd) },
    ]
    if (info?.holderCount != null) facts.push({ label: 'Holders', value: info.holderCount.toLocaleString() })
    if (info?.top10Pct != null) facts.push({ label: 'Top 10', value: `${info.top10Pct.toFixed(1)}%` })

    const holderLine = verdict.clean ? 'Holders and authorities look clean.' : `Caveat: ${verdict.problems.join(', ')}.`
    const sentence =
      `${pool.baseSymbol} on ${pool.dex} is ${fmtAge(pool.ageMin)} old with ${fmtUsd(pool.liquidityUsd)} liquidity ` +
      `and ${fmtUsd(pool.volumeH1Usd)} traded in the last hour. ${holderLine}`

    reports.push({
      actions: [
        { mint: pool.baseMint, symbol: pool.baseSymbol, type: 'roast' },
        { mint: pool.baseMint, symbol: pool.baseSymbol, type: 'swap' },
        { label: 'Chart', type: 'open', url: `https://www.geckoterminal.com/solana/pools/${pool.address}` },
      ],
      body: speak(bot.persona, severity, sentence, pool.address),
      facts,
      severity,
      title: `${pool.baseSymbol} / ${pool.quoteSymbol}`,
    })
  }

  // Pools that failed the cheap filters will not pass later with the same numbers often enough to be worth
  // re-checking forever, but they may grow into the filters, so only the ones we actually examined are remembered.
  const note =
    `Scanned ${pools.length} new pools · ${candidates.length} passed filters` +
    (rejected ? ` · ${rejected} rejected on holders` : '') +
    ` · ${reports.length} reported`

  return { memory: { ...bot.memory, seen: [...seen].slice(-MAX_SEEN) }, note, reports }
}

// ---------------------------------------------------------------------------------------------------------
// Rug Roaster
// ---------------------------------------------------------------------------------------------------------

async function runRoaster(bot: Bot, ctx: RunContext): Promise<RunResult> {
  const key = ctx.settings.apiUrl
  const roasted = new Set(ctx.force ? [] : list(bot.memory, 'roasted'))
  const pending = bot.config.targets.filter((mint) => !roasted.has(mint)).slice(0, 3)
  const reports: ReportDraft[] = []

  for (const mint of pending) {
    const [info, market] = await Promise.all([getTokenInfo(key, mint), getTokenMarket(key, mint)])
    roasted.add(mint)

    const burns: string[] = []
    let risk = 0
    if (info.mintAuthority === 'yes') {
      risk += 30
      burns.push('the mint authority is still live, so supply is whatever the dev feels like today')
    }
    if (info.freezeAuthority === 'yes') {
      risk += 25
      burns.push('freeze authority is live, meaning your bag can be frozen in place')
    }
    if (info.mintAuthority === 'unknown' || info.freezeAuthority === 'unknown') {
      // Missing data is not a pass: say so instead of implying the authorities are revoked.
      risk += 10
      burns.push('mint or freeze authority could not be confirmed, so that part is unchecked')
    }
    if (info.honeypot === 'yes') {
      risk += 40
      burns.push('it is flagged as a honeypot')
    }
    if (info.top10Pct !== null) {
      if (info.top10Pct > 60) {
        risk += 30
        burns.push(`the top 10 wallets own ${info.top10Pct.toFixed(0)}% — that is a group chat, not a market`)
      } else if (info.top10Pct > 35) {
        risk += 15
        burns.push(`the top 10 wallets own ${info.top10Pct.toFixed(0)}%`)
      }
    } else {
      risk += 10
      burns.push('there is no holder distribution on record')
    }
    if (info.devHoldingPct !== null && info.devHoldingPct > 10) {
      risk += 15
      burns.push(`the dev still holds ${info.devHoldingPct.toFixed(0)}%`)
    }
    if (market.liquidityUsd < 10000) {
      risk += 20
      burns.push(`liquidity is ${fmtUsd(market.liquidityUsd)}, so exiting is a rumour`)
    } else if (market.fdvUsd > 0 && market.liquidityUsd / market.fdvUsd < 0.02) {
      risk += 10
      burns.push(`liquidity is only ${((market.liquidityUsd / market.fdvUsd) * 100).toFixed(1)}% of FDV`)
    }
    if (info.holderCount !== null && info.holderCount < 200) {
      risk += 10
      burns.push(`only ${info.holderCount} holders showed up`)
    }
    if (!info.hasSocials) {
      risk += 5
      burns.push('no website or socials are listed')
    }
    risk = Math.min(100, risk)

    const severity: Severity = risk >= 60 ? 'critical' : risk >= 30 ? 'alert' : 'info'
    const sentence = burns.length
      ? `${info.symbol} scores ${risk}/100 on risk: ${burns.join('; ')}.`
      : `${info.symbol} scores ${risk}/100 on risk. Authorities are revoked, holders are spread out and liquidity is real. Annoyingly, there is nothing to roast.`

    reports.push({
      actions: [
        { mint, symbol: info.symbol, type: 'swap' },
        { label: 'Chart', type: 'open', url: `https://www.geckoterminal.com/solana/tokens/${mint}` },
      ],
      body: speak(bot.persona, severity, sentence, mint),
      facts: [
        { label: 'Risk', value: `${risk}/100` },
        { label: 'Price', value: fmtUsd(market.priceUsd) },
        { label: 'Liquidity', value: fmtUsd(market.liquidityUsd) },
        { label: 'FDV', value: fmtUsd(market.fdvUsd) },
        { label: '24h volume', value: fmtUsd(market.volumeH24Usd) },
        { label: 'Holders', value: info.holderCount?.toLocaleString() ?? 'n/a' },
        { label: 'Top 10', value: info.top10Pct === null ? 'n/a' : `${info.top10Pct.toFixed(1)}%` },
        { label: 'Mint auth', value: info.mintAuthority },
        { label: 'Freeze auth', value: info.freezeAuthority },
        { label: 'GT score', value: info.gtScore === null ? 'n/a' : info.gtScore.toFixed(0) },
      ],
      severity,
      title: `Roast: ${info.symbol}`,
    })
  }

  const waiting = bot.config.targets.filter((mint) => !roasted.has(mint)).length
  return {
    memory: { ...bot.memory, roasted: [...roasted].slice(-MAX_SEEN) },
    note: reports.length
      ? `Roasted ${reports.length} token${reports.length > 1 ? 's' : ''}${waiting ? ` · ${waiting} queued` : ''}`
      : 'Queue empty. Throw me a token.',
    reports,
  }
}

// ---------------------------------------------------------------------------------------------------------
// Wallet Stalker
// ---------------------------------------------------------------------------------------------------------

async function runStalker(bot: Bot, ctx: RunContext): Promise<RunResult> {
  const { rpcUrl } = ctx.settings
  const minSol = bot.config.threshold ?? 1
  const lastSeen = record<string>(bot.memory, 'lastSig')
  const reports: ReportDraft[] = []
  let fresh = 0

  for (const wallet of bot.config.targets) {
    const signatures = await getSignatures(rpcUrl, wallet, 15)
    if (!signatures.length) {
      continue
    }
    const previous = lastSeen[wallet]
    lastSeen[wallet] = signatures[0].signature

    if (!previous) {
      reports.push({
        actions: [{ label: 'Explorer', type: 'open', url: `https://solscan.io/account/${wallet}` }],
        body: speak(
          bot.persona,
          'info',
          `Locked on to ${short(wallet)}. I will report anything moving ${minSol} SOL or more, and every token change.`,
          wallet,
        ),
        facts: [{ label: 'Wallet', value: short(wallet, 6) }],
        severity: 'info',
        title: `Watching ${short(wallet)}`,
      })
      continue
    }

    const cutoff = signatures.findIndex((item) => item.signature === previous)
    const unseen = (cutoff === -1 ? signatures : signatures.slice(0, cutoff)).filter((item) => !item.err)
    fresh += unseen.length

    // Decode only the newest few: each one is a full getTransaction on what is usually a public RPC.
    for (const item of unseen.slice(0, 4)) {
      const move = await getWalletMove(rpcUrl, wallet, item.signature)
      if (!move) {
        continue
      }
      const tokenMoves = move.tokenDeltas.filter((delta) => delta.mint !== WSOL)
      if (Math.abs(move.solDelta) < minSol && tokenMoves.length === 0) {
        continue
      }

      const parts: string[] = []
      if (Math.abs(move.solDelta) >= 0.01) {
        parts.push(`${move.solDelta > 0 ? 'received' : 'spent'} ${fmtAmount(Math.abs(move.solDelta))} SOL`)
      }
      for (const delta of tokenMoves.slice(0, 3)) {
        parts.push(
          `${delta.delta > 0 ? 'picked up' : 'dumped'} ${fmtAmount(Math.abs(delta.delta))} of ${short(delta.mint)}`,
        )
      }
      const big = Math.abs(move.solDelta) >= minSol * 10
      const severity: Severity = big ? 'critical' : 'alert'
      const bought = tokenMoves.find((delta) => delta.delta > 0)

      reports.push({
        actions: [
          ...(bought ? [{ mint: bought.mint, symbol: short(bought.mint), type: 'roast' as const }] : []),
          { label: 'Transaction', type: 'open', url: `https://solscan.io/tx/${move.signature}` },
        ],
        body: speak(bot.persona, severity, `${short(wallet)} just ${parts.join(' and ')}.`, move.signature),
        facts: [
          { label: 'Wallet', value: short(wallet, 6) },
          { label: 'SOL change', value: `${move.solDelta > 0 ? '+' : ''}${fmtAmount(move.solDelta)}` },
          ...tokenMoves.slice(0, 3).map((delta) => ({
            label: short(delta.mint),
            value: `${delta.delta > 0 ? '+' : ''}${fmtAmount(delta.delta)}`,
          })),
        ],
        severity,
        title: `${short(wallet)} moved`,
      })
    }
  }

  return {
    memory: { ...bot.memory, lastSig: lastSeen },
    note: `Watching ${bot.config.targets.length} wallet${bot.config.targets.length === 1 ? '' : 's'} · ${fresh} new tx · ${reports.length} reported`,
    reports,
  }
}

// ---------------------------------------------------------------------------------------------------------
// Position Guardian
// ---------------------------------------------------------------------------------------------------------

async function runGuardian(bot: Bot, ctx: RunContext): Promise<RunResult> {
  const threshold = bot.config.threshold ?? 10
  const wallet = bot.config.targets[0]
  if (!wallet) {
    throw new Error('No wallet to guard. Edit the bot and add a wallet address.')
  }

  const holdings = await getHoldings(ctx.settings.rpcUrl, wallet)
  if (!holdings.length) {
    return { memory: bot.memory, note: `${short(wallet)} holds no tokens`, reports: [] }
  }

  const prices = await getTokenPrices(ctx.settings.apiUrl, holdings.map((holding) => holding.mint).slice(0, 60))
  const priced = holdings
    .filter((holding) => prices[holding.mint])
    .map((holding) => ({ ...holding, price: prices[holding.mint], value: holding.amount * prices[holding.mint] }))
    .sort((a, b) => b.value - a.value)
  const total = priced.reduce((sum, item) => sum + item.value, 0)

  const baseline = record<number>(bot.memory, 'prices')
  const firstRun = Object.keys(baseline).length === 0
  const reports: ReportDraft[] = []

  if (firstRun || ctx.force) {
    const top = priced.slice(0, 5)
    reports.push({
      actions: [{ label: 'Explorer', type: 'open', url: `https://solscan.io/account/${wallet}` }],
      body: speak(
        bot.persona,
        'info',
        `Guarding ${priced.length} priced position${priced.length === 1 ? '' : 's'} worth ${fmtUsd(total)} in ${short(wallet)}. I will flag any that move ${threshold}% or more between checks.`,
        wallet,
      ),
      facts: top.map((item) => ({ label: short(item.mint), value: fmtUsd(item.value) })),
      severity: 'info',
      title: `Portfolio ${fmtUsd(total)}`,
    })
  }

  const nextBaseline: Record<string, number> = { ...baseline }
  for (const item of priced) {
    const before = baseline[item.mint]
    if (!before) {
      nextBaseline[item.mint] = item.price
      continue
    }
    const change = ((item.price - before) / before) * 100
    if (Math.abs(change) < threshold) {
      continue
    }
    // Reset the baseline on alert so the same move is not reported every run.
    nextBaseline[item.mint] = item.price
    // Dust does not deserve a notification.
    if (item.value < 1) {
      continue
    }
    const severity: Severity = change <= -threshold * 2 ? 'critical' : 'alert'
    reports.push({
      actions: [
        { mint: item.mint, symbol: short(item.mint), type: 'roast' },
        { mint: item.mint, symbol: short(item.mint), type: 'swap' },
      ],
      body: speak(
        bot.persona,
        severity,
        `Your ${short(item.mint)} position is ${change > 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% since I last flagged it, now worth ${fmtUsd(item.value)}.`,
        `${item.mint}:${item.price}`,
      ),
      facts: [
        { label: 'Move', value: fmtPct(change) },
        { label: 'Price', value: fmtUsd(item.price) },
        { label: 'Position', value: fmtUsd(item.value) },
        { label: 'Share of book', value: `${((item.value / total) * 100).toFixed(1)}%` },
      ],
      severity,
      title: `${short(item.mint)} ${fmtPct(change)}`,
    })
  }

  return {
    memory: { ...bot.memory, prices: nextBaseline },
    note: `${priced.length} positions · ${fmtUsd(total)} · ${holdings.length - priced.length} unpriced`,
    reports,
  }
}

// ---------------------------------------------------------------------------------------------------------
// Basis Hunter
// ---------------------------------------------------------------------------------------------------------

async function runBasis(bot: Bot, ctx: RunContext): Promise<RunResult> {
  const key = ctx.settings.apiUrl
  const threshold = bot.config.threshold ?? 1.5
  const lastGap = ctx.force ? {} : record<number>(bot.memory, 'gaps')
  let ids = bot.config.targets.map((id) => id.toLowerCase())
  if (!ids.length) {
    ids = list(bot.memory, 'ids')
    if (!ids.length) {
      ids = await getTopStockRwaIds(key, 5)
    }
  }

  const reports: ReportDraft[] = []
  let wrappersChecked = 0

  for (const id of ids.slice(0, 5)) {
    const rwa = await getRwa(key, id)
    if (!rwa.wrappers.length || !rwa.tokenizedPriceUsd) {
      continue
    }
    const prices = await getTokenPrices(
      key,
      rwa.wrappers.map((wrapper) => wrapper.solanaMint),
    )

    for (const wrapper of rwa.wrappers) {
      const price = prices[wrapper.solanaMint]
      if (!price) {
        continue
      }
      wrappersChecked++
      const gap = ((price - rwa.tokenizedPriceUsd) / rwa.tokenizedPriceUsd) * 100
      const previous = lastGap[wrapper.solanaMint]
      // Report on crossing the threshold, then again only if the gap moves another full point.
      const isNews = previous === undefined ? Math.abs(gap) >= threshold : Math.abs(gap - previous) >= 1
      if (Math.abs(gap) < threshold) {
        delete lastGap[wrapper.solanaMint]
        continue
      }
      if (!isNews) {
        continue
      }
      lastGap[wrapper.solanaMint] = gap

      const severity: Severity = Math.abs(gap) >= threshold * 3 ? 'critical' : 'alert'
      reports.push({
        actions: [
          { mint: wrapper.solanaMint, symbol: wrapper.symbol, type: 'swap' },
          { label: 'Chart', type: 'open', url: `https://www.geckoterminal.com/solana/tokens/${wrapper.solanaMint}` },
        ],
        body: speak(
          bot.persona,
          severity,
          `${wrapper.symbol} (${wrapper.issuer}) trades at ${fmtUsd(price)} on Solana, a ${Math.abs(gap).toFixed(2)}% ${gap > 0 ? 'premium' : 'discount'} to the ${fmtUsd(rwa.tokenizedPriceUsd)} aggregate tokenized price of ${rwa.name}.`,
          `${wrapper.solanaMint}:${gap.toFixed(1)}`,
        ),
        facts: [
          { label: 'Gap', value: fmtPct(gap, 2) },
          { label: 'Wrapper', value: fmtUsd(price) },
          { label: 'Aggregate', value: fmtUsd(rwa.tokenizedPriceUsd) },
          { label: 'Issuer', value: wrapper.issuer },
        ],
        severity,
        title: `${wrapper.symbol} ${gap > 0 ? 'premium' : 'discount'} ${Math.abs(gap).toFixed(2)}%`,
      })
    }
  }

  return {
    memory: { ...bot.memory, gaps: lastGap, ids },
    note: `Checked ${wrappersChecked} Solana wrappers across ${Math.min(ids.length, 5)} stocks · ${reports.length} gaps ≥ ${threshold}%`,
    reports,
  }
}

// ---------------------------------------------------------------------------------------------------------

export function runBot(bot: Bot, ctx: RunContext): Promise<RunResult> {
  switch (bot.kind) {
    case 'basis':
      return runBasis(bot, ctx)
    case 'custom':
    case 'scout':
      return runPoolWatcher(bot, ctx)
    case 'guardian':
      return runGuardian(bot, ctx)
    case 'roaster':
      return runRoaster(bot, ctx)
    case 'stalker':
      return runStalker(bot, ctx)
    case 'unassigned':
      return Promise.resolve({ memory: bot.memory, note: 'Waiting for a job', reports: [] })
  }
}
