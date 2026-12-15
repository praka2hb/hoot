// Hands a task to the Hoot backend's agent: it picks data tools (CoinGecko, Jupiter, Helius, Centaur), reads
// the results and answers. It can hand a question to another of the user's bots. The answer can carry a prepared
// swap or SOL send, which only opens the app's review screen; nothing is signed without the user.

import { getBackendHealth, getTokenCardsForMints } from './coingecko'
import {
  type Bot,
  type BotAction,
  type BotAvatar,
  type BotCard,
  type BotRoutine,
  parseBotAction,
  parseBotCards,
  type PersonaId,
  type SkillId,
} from './swarm-types'

const TIMEOUT_MS = 90_000
/**
 * Sent ahead of the bot's own role, which the agent follows in every answer. The thread shows tool results as
 * cards, so the words only need to carry the verdict. Kept short: the backend reads 800 characters of role.
 */
const REPLY_STYLE =
  'Reply style (strict): ONE sentence, 20 words at most: the verdict and the one key risk. Cards show the data, so never list items, repeat their numbers or offer follow-ups. With no cards: 2 short sentences at most.'

export interface AgentAnswer {
  reply: string
  actions: BotAction[]
  /** Structured visual token/audit cards built from live tool results. */
  cards: BotCard[]
  sources: string[]
  /** Notes the bot chose to keep or drop about its user. */
  memory: { add: string[]; remove: string[] }
  /** Routines the bot set up or stopped. `propose` waits for the user to turn it on. */
  routines: { create: BotRoutine[]; propose: BotRoutine[]; cancel: string[] }
  /** A clarifying question, with answers the user can tap. The reply is the question itself. */
  question: { text: string; options: string[] } | null
  /** Tokens it looked up, to send back with the next message. */
  context: string
  /** Questions the bot handed to other bots, with their answers. */
  handoffs: { botId: string; name: string; question: string; answer: string }[]
}

export interface BotDesign {
  name: string
  label: string
  persona: PersonaId
  avatar: BotAvatar
  role: string
  skills: SkillId[]
  starters: string[]
  /** A background job to set up in chat, when the description asked for monitoring. */
  watch: string | null
}

/** Asks the backend to design a bot from a plain description. */
export async function designBot(apiUrl: string, description: string): Promise<BotDesign | { error: string }> {
  try {
    const response = await fetch(`${apiUrl}/agent/design`, {
      body: JSON.stringify({ description }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      signal: AbortSignal.timeout(20_000),
    })
    const body = (await response.json().catch(() => null)) as { design?: BotDesign; error?: string } | null
    if (!response.ok || !body?.design) {
      return { error: body?.error ?? `Could not design that bot (${response.status}).` }
    }
    return body.design
  } catch {
    return { error: 'The designer did not answer. Check your connection and try again.' }
  }
}

export interface AgentTurn {
  from: 'user' | 'bot'
  text: string
  /** What an earlier answer returned as `context`. */
  context?: string
}

/** Returns the bot's answer, or an error message to show in the thread. Null when the backend has no agent. */
export async function askAgent(
  apiUrl: string,
  bot: Bot,
  message: string,
  history: AgentTurn[],
  wallet?: string,
  teammates: Bot[] = [],
): Promise<AgentAnswer | { error: string } | null> {
  const health = await getBackendHealth(apiUrl)
  // Only skip when the backend answered cleanly that no agent is configured. On transient /health blips, try anyway.
  if (health.reachable && health.agent !== 'on') {
    return null
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetch(`${apiUrl}/agent/run`, {
      body: JSON.stringify({
        bot: {
          // The job's targets (wallets, tokens) let the bot answer "what has the wallet done?" without asking.
          mission:
            bot.kind === 'unassigned'
              ? ''
              : [
                  bot.mission,
                  bot.config.targets.length ? `Watching: ${bot.config.targets.slice(0, 10).join(', ')}` : '',
                ]
                  .filter(Boolean)
                  .join(' '),
          name: bot.name,
          notes: bot.notes ?? [],
          persona: bot.persona,
          role: [REPLY_STYLE, bot.role ?? ''].filter(Boolean).join('\n'),
          skills: bot.skills ?? [],
        },
        history,
        message,
        routines: (bot.routines ?? []).map((routine) => ({ id: routine.id, title: routine.title })),
        teammates: teammates.slice(0, 8).map((mate) => ({
          id: mate.id,
          name: mate.name,
          notes: mate.notes ?? [],
          persona: mate.persona,
          role: mate.role || mate.label || '',
          skills: mate.skills ?? [],
        })),
        // ask: the bot may ask a question with tappable answers. confirm: routines wait for a tap to turn on.
        // context: the bot says which tokens it found, and we send that back with the next message.
        // cards: the backend attaches structured token/audit cards so chat renders rich widgets instead of text walls.
        features: ['ask', 'confirm', 'context', 'watch', 'orders', 'cards'],
        tzOffsetMin: -new Date().getTimezoneOffset(),
        wallet,
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      signal: controller.signal,
    })
    const body = (await response.json().catch(() => null)) as
      | (Partial<Omit<AgentAnswer, 'memory'>> & {
          memory?: { add?: unknown; remove?: unknown }
          routines?: { create?: unknown; propose?: unknown; cancel?: unknown }
          question?: { text?: unknown; options?: unknown } | null
          context?: unknown
          handoffs?: unknown
          error?: string
          actions?: unknown[]
          cards?: unknown
        })
      | null
    if (!response.ok || !body?.reply) {
      return { error: body?.error ?? `The bot could not finish that (${response.status}).` }
    }
    const actions = (body.actions ?? []).map(parseBotAction).filter((action): action is BotAction => Boolean(action))
    const handoffs = (Array.isArray(body.handoffs) ? body.handoffs : []).filter(
      (item): item is AgentAnswer['handoffs'][number] =>
        typeof item?.botId === 'string' &&
        typeof item?.name === 'string' &&
        typeof item?.question === 'string' &&
        typeof item?.answer === 'string' &&
        item.answer.length > 0,
    )
    const strings = (value: unknown) =>
      Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
    // The backend built and checked these; keep only well-formed ones.
    const routineList = (value: unknown) =>
      (Array.isArray(value) ? value : []).filter(
        (item): item is BotRoutine =>
          typeof item?.id === 'string' && typeof item?.title === 'string' && typeof item?.spec?.type === 'string',
      )
    const options = strings(body.question?.options).slice(0, 4)
    const context = typeof body.context === 'string' ? body.context.slice(0, 400) : ''
    let cards = parseBotCards(body.cards)
    // Backwards-compatible fallback: if a deployed backend has not added `cards` yet, hydrate visual token cards
    // directly from the mints the bot looked up in one cached batch call.
    if (body.cards === undefined && context) {
      const mints = context.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g) ?? []
      if (mints.length) {
        const items = await getTokenCardsForMints(apiUrl, mints).catch(() => [])
        cards = parseBotCards(items.length ? [{ items, title: items.length === 1 ? items[0].symbol : 'Tokens Found', type: 'tokens' }] : [])
      }
    }
    return {
      cards,
      context,
      question:
        typeof body.question?.text === 'string' && options.length >= 2 ? { options, text: body.question.text } : null,
      actions,
      handoffs,
      memory: { add: strings(body.memory?.add), remove: strings(body.memory?.remove) },
      routines: {
        cancel: strings(body.routines?.cancel),
        create: routineList(body.routines?.create),
        propose: routineList(body.routines?.propose),
      },
      reply: body.reply,
      sources: body.sources ?? [],
    }
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
    return {
      error: timedOut
        ? 'The bot took too long to answer. Try a narrower question.'
        : 'Could not reach the Hoot backend. Check your connection and try again.',
    }
  } finally {
    clearTimeout(timer)
  }
}
