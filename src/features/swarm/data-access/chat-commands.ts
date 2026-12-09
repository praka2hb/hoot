// Turns what the user types to a bot into changes to that bot. Keyword rules come first. When they cannot
// read a message, the engine may pass in a `hint` from the backend's language model (see chat-intent.ts) and
// run the same rules again with it. Either way the reply states exactly what was understood, so a misread is
// visible instead of silent.

import { describeFilters, parseMission } from './bot-runners'
import { fmtAge, short } from './format'
import type { ChatIntent } from './chat-intent'
import { PERSONAS } from './persona'
import { isTokenMint } from './solana-rpc'
import { getKindMeta, type Bot, type BotKind, type PersonaId } from './swarm-types'

export interface ChatContext {
  rpcUrl: string
  connectedWallet?: string
}

export interface ChatOutcome {
  patch: Partial<Bot>
  reply: string
  /** Run the bot right after applying the patch. */
  run: boolean
  /** Token mints this bot cannot handle itself and passes to a Rug Roaster. */
  roastMints: string[]
  /** False when the rules found nothing to act on. */
  understood: boolean
}

const ADDRESS = /[1-9A-HJ-NP-Za-km-z]{32,44}/g

const PERSONA_WORDS: [PersonaId, RegExp][] = [
  ['ruthless', /\b(ruthless|brutal|savage|harsh|blunt)\b/],
  ['witty', /\b(witty|funny|sarcastic|dry|snarky)\b/],
  ['analytical', /\b(analytical|serious|formal|professional|quant)\b/],
  ['memelord', /\b(meme|memelord|meme-lord|degen|shitpost)/],
]

function detectKind(text: string, hasWallet: boolean, hasMint: boolean): BotKind | null {
  if (/\b(basis|premium|discount|wrapper|xstock|tokeni[sz]ed stock)/.test(text)) return 'basis'
  if (/\b(guard|guardian|my holdings|my portfolio|my positions|my bags|what i hold)/.test(text)) return 'guardian'
  if (/\b(roast|rug|honeypot|audit|safe to buy|is (this|it) safe)/.test(text)) return 'roaster'
  if (/\b(stalk|follow|track|watch)\b.*\bwallet/.test(text) || /\bwallets?\b.*\b(stalk|follow|track|watch)/.test(text))
    return 'stalker'
  if (hasMint) return 'roaster'
  if (hasWallet) return 'stalker'
  if (/\b(scout|new pools?|new tokens?|new launches|long.?tail|fresh pools?)/.test(text)) return 'scout'
  return null
}

function understoodFilters(message: string) {
  return Object.entries(parseMission(message)).some(([key, value]) => key !== 'targets' && value !== undefined)
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

const HELP =
  'Give me a job in plain words, for example: “scout new pools with real volume”, “roast <token address>”, ' +
  '“watch wallet <address>”, “guard my holdings”, or “watch tokenized stock premiums”. ' +
  'You can also say “pause”, “resume”, “run now”, “every 5 minutes”, “alert at 3%”, or “be ruthless”.'

/** Pool filters the model read out of the message, in the shape the runners use. */
function hintFilters(hint?: ChatIntent): Partial<Bot['config']> {
  if (!hint) return {}
  const filters: Partial<Bot['config']> = {}
  if (hint.minLiquidityUsd) filters.minLiquidityUsd = hint.minLiquidityUsd
  if (hint.minVolumeUsd) filters.minVolumeUsd = hint.minVolumeUsd
  if (hint.maxAgeMin) filters.maxAgeMin = hint.maxAgeMin
  if (hint.keyword) filters.keyword = hint.keyword
  if (hint.requireCleanHolders) filters.requireCleanHolders = true
  return filters
}

export async function interpretMessage(
  bot: Bot,
  message: string,
  ctx: ChatContext,
  hint?: ChatIntent,
): Promise<ChatOutcome> {
  const text = message.toLowerCase().trim()
  const patch: Partial<Bot> = {}
  const notes: string[] = []
  const roastMints: string[] = []
  let run = false

  // --- addresses: work out which are token mints and which are wallets
  const addresses = [...new Set(message.match(ADDRESS) ?? [])]
  const mints: string[] = []
  const wallets: string[] = []
  for (const address of addresses.slice(0, 5)) {
    let mint = /\b(token|mint|coin|roast|rug)\b/.test(text) && !/\bwallet\b/.test(text)
    try {
      mint = await isTokenMint(ctx.rpcUrl, address)
    } catch {
      // RPC unavailable: fall back to the wording of the message.
    }
    ;(mint ? mints : wallets).push(address)
  }

  // --- tone, cadence and thresholds apply to any bot
  const toneClause = /\b(be|sound|talk|act|tone|voice|personality|mode)\b[^.!?]{0,24}/.exec(text)?.[0] ?? ''
  const persona = hint?.persona ?? PERSONA_WORDS.find(([, pattern]) => pattern.test(toneClause))?.[0]
  if (persona && persona !== bot.persona) {
    patch.persona = persona
    notes.push(`Tone set to ${PERSONAS.find((item) => item.id === persona)?.label}.`)
  }

  const cadence = /every\s+(\d+)?\s*(sec|second|min|minute|hour|hr|h\b|m\b)/.exec(text)
  if (cadence || hint?.intervalMin) {
    const count = cadence?.[1] ? Number.parseInt(cadence[1], 10) : 1
    const unit = !cadence ? 0 : cadence[2].startsWith('s') ? 1 : cadence[2].startsWith('h') ? 3600 : 60
    patch.intervalSec = Math.max(60, cadence ? count * unit : Math.round((hint?.intervalMin ?? 1) * 60))
    notes.push(`I will check every ${fmtAge(patch.intervalSec / 60)}.`)
  }

  const thresholdMatch =
    /(?:alert|flag|warn|tell me|ping me|threshold)[^\d]{0,24}(\d+(?:\.\d+)?)\s*(%|percent|sol)?/.exec(text)
  const threshold = thresholdMatch ? Number.parseFloat(thresholdMatch[1]) : (hint?.threshold ?? undefined)

  // --- controls
  if (hint?.action === 'pause' || /^(pause|stop|sleep|shut up|quiet)\b/.test(text)) {
    return {
      patch: { ...patch, enabled: false },
      reply: 'Paused. Say “resume” when you want me back.',
      roastMints,
      run: false,
      understood: true,
    }
  }
  if (hint?.action === 'resume' || /^(resume|start|wake|unpause|continue)\b/.test(text)) {
    return {
      patch: { ...patch, enabled: true },
      reply: 'Back on it.',
      roastMints,
      run: bot.kind !== 'unassigned',
      understood: true,
    }
  }
  if (
    hint?.action === 'status' ||
    /^(status|what are you doing|what is your job|what's your job|what do you remember)/.test(text)
  ) {
    return { patch, reply: describeBot({ ...bot, ...patch }), roastMints, run: false, understood: true }
  }
  if (hint?.action === 'help' || /^(help|\?|what can you do)/.test(text)) {
    return { patch, reply: HELP, roastMints, run: false, understood: true }
  }
  const runNow =
    hint?.action === 'run' ||
    /\b(run now|check now|refresh|go now|report now)\b/.test(text) ||
    /^(run|go|check|report)$/.test(text)

  // --- job
  const pending = typeof bot.memory.pendingKind === 'string' ? (bot.memory.pendingKind as BotKind) : null
  const hinted = hint?.action === 'set_job' ? hint.kind : null
  const detected = hinted ?? detectKind(text, wallets.length > 0, mints.length > 0)
  const restated = Boolean(hinted) || /\b(from now on|your job|new job|instead|switch to|become)\b/.test(text)
  const filters = hintFilters(hint)
  let kind: BotKind = bot.kind

  if (bot.kind === 'unassigned') {
    kind =
      detected ??
      (pending && addresses.length ? pending : null) ??
      (text.length >= 12 && !runNow && (!notes.length || understoodFilters(message)) ? 'custom' : 'unassigned')
  } else if (restated && detected && detected !== bot.kind) {
    kind = detected
  }

  if (kind !== bot.kind) {
    const meta = getKindMeta(kind)
    let targets: string[] = []
    if (kind === 'roaster') targets = mints
    if (kind === 'stalker') targets = wallets
    if (kind === 'guardian')
      targets = wallets.slice(0, 1).concat(wallets.length ? [] : ctx.connectedWallet ? [ctx.connectedWallet] : [])

    if (meta.targetRequired && !targets.length) {
      const ask =
        kind === 'guardian'
          ? 'Which wallet should I guard? Paste an address, or connect your wallet in the Wallet tab and tell me again.'
          : kind === 'stalker'
            ? 'Which wallet should I watch? Paste one or more addresses.'
            : 'Which token should I roast? Paste its mint address.'
      return {
        patch: { ...patch, memory: { ...bot.memory, pendingKind: kind } },
        reply: ask,
        roastMints,
        run: false,
        understood: true,
      }
    }

    const config =
      kind === 'custom'
        ? { ...parseMission(message), ...filters, targets }
        : { ...meta.defaultConfig, ...(kind === 'scout' ? filters : {}), targets }
    if (threshold && meta.thresholdLabel) {
      config.threshold = threshold
    }
    Object.assign(patch, {
      config,
      enabled: true,
      intervalSec: patch.intervalSec ?? meta.defaultIntervalSec,
      kind,
      label: bot.label && bot.kind !== 'unassigned' ? bot.label : meta.label,
      lastError: undefined,
      lastNote: undefined,
      memory: {},
      mission: message.trim(),
    } satisfies Partial<Bot>)
    run = true
    notes.unshift(jobLine(kind, config, targets))
  } else if (bot.kind !== 'unassigned') {
    // --- already has a job: addresses and new wording adjust it
    const config = { ...bot.config }
    let changed = false

    if (bot.kind === 'roaster' && addresses.length) {
      if (mints.length) {
        config.targets = [...new Set([...config.targets, ...mints])]
        const roasted = Array.isArray(bot.memory.roasted) ? (bot.memory.roasted as string[]) : []
        patch.memory = { ...bot.memory, roasted: roasted.filter((mint) => !mints.includes(mint)) }
        notes.push(`Roasting ${mints.map((mint) => short(mint)).join(', ')}.`)
        changed = run = true
      }
      if (wallets.length) {
        notes.push(
          `${wallets.map((wallet) => short(wallet)).join(', ')} ${wallets.length === 1 ? 'is a wallet' : 'are wallets'}, not a token. I only roast tokens.`,
        )
      }
    } else if (bot.kind === 'stalker' && wallets.length) {
      const remove = /\b(remove|drop|forget|stop watching|unwatch)\b/.test(text)
      config.targets = remove
        ? config.targets.filter((wallet) => !wallets.includes(wallet))
        : [...new Set([...config.targets, ...wallets])]
      notes.push(
        `${remove ? 'Dropped' : 'Added'} ${wallets.map((wallet) => short(wallet)).join(', ')}. Now watching ${plural(config.targets.length, 'wallet')}.`,
      )
      changed = true
      run = !remove
    } else if (bot.kind === 'guardian' && wallets.length) {
      config.targets = [wallets[0]]
      patch.memory = {}
      notes.push(`Now guarding ${short(wallets[0])}.`)
      changed = run = true
    } else if (mints.length) {
      roastMints.push(...mints)
      notes.push(
        `That is a token, not my department. I passed ${mints.map((mint) => short(mint)).join(', ')} to a Rug Roaster.`,
      )
    } else if (wallets.length) {
      notes.push('I do not track wallets. Create a bot and tell it “watch wallet <address>”.')
    }

    if (
      (bot.kind === 'scout' || bot.kind === 'custom') &&
      !addresses.length &&
      !runNow &&
      !notes.length &&
      text.length >= 12
    ) {
      const parsed = { ...parseMission(message), ...filters }
      const understood = Object.entries(parsed).some(([key, value]) => key !== 'targets' && value !== undefined)
      if (understood) {
        Object.assign(config, parsed, { targets: config.targets })
        patch.mission = message.trim()
        patch.memory = {}
        notes.push(`New filters: ${describeFilters(config)}.`)
        changed = run = true
      }
    }

    if (threshold && getKindMeta(bot.kind).thresholdLabel) {
      config.threshold = threshold
      notes.push(`Threshold set to ${config.threshold}${bot.kind === 'stalker' ? ' SOL' : '%'}.`)
      changed = true
    }
    if (changed) {
      patch.config = config
    }
  }

  if (runNow && (patch.kind ?? bot.kind) !== 'unassigned') {
    run = true
    if (!notes.length) notes.push('On it.')
  }

  if (!notes.length) {
    return {
      patch,
      reply:
        bot.kind === 'unassigned'
          ? `I do not have a job yet. ${HELP}`
          : `I did not find anything to act on in that. ${HELP}`,
      roastMints,
      run: false,
      understood: false,
    }
  }

  return { patch, reply: notes.join(' '), roastMints, run, understood: true }
}

function jobLine(kind: BotKind, config: Bot['config'], targets: string[]) {
  switch (kind) {
    case 'basis':
      return `Got it. I will compare Solana tokenized-stock wrappers to the aggregate tokenized price and flag gaps of ${config.threshold}% or more.`
    case 'custom':
      return `Got it. I read that as: ${describeFilters(config)}. I will watch new Solana pools for it.`
    case 'guardian':
      return `Got it. I am guarding ${short(targets[0])} and will flag any position that moves ${config.threshold}% or more.`
    case 'roaster':
      return `Got it. Roasting ${targets.map((mint) => short(mint)).join(', ')}. Send me any token address and I will do the same.`
    case 'scout':
      return `Got it. I will scan new Solana pools and only speak up for: ${describeFilters(config)}.`
    case 'stalker':
      return `Got it. Watching ${targets.map((wallet) => short(wallet)).join(', ')} for moves of ${config.threshold} SOL or more and every token change.`
    case 'unassigned':
      return ''
  }
}

export function describeBot(bot: Bot) {
  if (bot.kind === 'unassigned') {
    return `I do not have a job yet. ${HELP}`
  }
  const meta = getKindMeta(bot.kind)
  const parts = [
    `I am a ${meta.label}${bot.enabled ? '' : ' (paused)'}, checking every ${fmtAge(bot.intervalSec / 60)}.`,
  ]
  if (bot.kind === 'scout' || bot.kind === 'custom') parts.push(`Filters: ${describeFilters(bot.config)}.`)
  if (bot.config.targets.length) parts.push(`Targets: ${bot.config.targets.map((target) => short(target)).join(', ')}.`)
  if (bot.config.threshold !== undefined)
    parts.push(`Threshold: ${bot.config.threshold}${bot.kind === 'stalker' ? ' SOL' : '%'}.`)
  if (bot.lastNote) parts.push(`Last run: ${bot.lastNote}.`)
  if (bot.lastError) parts.push(`Last error: ${bot.lastError}`)
  return parts.join(' ')
}
