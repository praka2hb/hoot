import { useEffect } from 'react'
import { AppState } from 'react-native'

import { runBot } from './bot-runners'
import { askAgent, type AgentTurn } from './chat-agent'
import { interpretMessage } from './chat-commands'
import { applyRoutineChanges, rememberWallet } from './routines'
import { askChatIntent } from './chat-intent'
import { getBackendHealth } from './coingecko'
import {
  $bots,
  $reports,
  $running,
  $settings,
  API_URL,
  addMessage,
  addReports,
  applyNotes,
  DEFAULT_RPC_URL,
  sendToRoaster,
  updateBot,
} from './swarm-store'
import type { BotRoutine, SwarmSettings } from './swarm-types'

const TICK_MS = 5000

/** Where this run reads from: our backend for CoinGecko, and for Solana either the user's RPC, the backend's, or the public one. */
export async function settings(): Promise<SwarmSettings> {
  const override = $settings.get().rpcUrl.trim()
  if (override) {
    return { apiUrl: API_URL, rpcUrl: override }
  }
  const health = await getBackendHealth(API_URL)
  return { apiUrl: API_URL, rpcUrl: health.rpc === 'proxied' ? `${API_URL}/rpc` : DEFAULT_RPC_URL }
}

/** Runs one bot now. Safe to call while it is already running: the second call is ignored. */
export async function runBotNow(id: string, force = false) {
  const bot = $bots.get().find((item) => item.id === id)
  if (!bot || $running.get().includes(id)) {
    return
  }

  $running.set([...$running.get(), id])
  try {
    const result = await runBot(bot, { force, settings: await settings() })
    // The user may have deleted the bot while it was out fetching.
    if ($bots.get().some((item) => item.id === id)) {
      updateBot(id, { lastError: undefined, lastNote: result.note, lastRunAt: Date.now(), memory: result.memory })
      addReports(id, result.reports)
    }
  } catch (error) {
    updateBot(id, {
      lastError: error instanceof Error ? error.message : String(error),
      lastRunAt: Date.now(),
    })
  } finally {
    $running.set($running.get().filter((item) => item !== id))
  }
}

/** Handles a chat message to a bot: records it, applies what it means, replies, and runs the bot if needed. */
export async function sendChatMessage(id: string, text: string, connectedWallet?: string) {
  const bot = $bots.get().find((item) => item.id === id)
  const message = text.trim()
  if (!bot || !message) {
    return
  }

  const history = recentTurns(id)
  addMessage(id, message, 'user')
  rememberWallet(connectedWallet)
  const lower = message.toLowerCase()
  if (
    /^(what do you (remember|know)( about me)?|show (me )?(your )?(memory|notes))\b/.test(lower) &&
    bot.notes?.length
  ) {
    addMessage(id, `What I remember about you:\n${bot.notes.map((note) => `• ${note}`).join('\n')}`, 'bot')
    return
  }
  const { apiUrl, rpcUrl } = await settings()
  const ctx = { connectedWallet, rpcUrl }
  let outcome = await interpretMessage(bot, message, ctx)
  // Telling a bot to remember or forget something is for its memory, not its job, even when it holds an address.
  let isTask =
    /^(please )?(remember|note that|keep in mind|don't forget|forget (that|about|my|i)|you can forget)\b/.test(lower)
  // The keyword rules come first and cost nothing. The backend's model is asked in two cases only: the rules
  // gave up, or they are about to give a new bot its job, which happens once per bot and is worth a second read.
  if (!isTask && (!outcome.understood || (bot.kind === 'unassigned' && outcome.patch.kind))) {
    const hint = await askChatIntent(apiUrl, message, bot.kind)
    if (hint === 'none') {
      // Not a setting or a job change: a question or a task. The agent answers it with live data.
      isTask = true
    } else if (hint) {
      outcome = await interpretMessage(bot, message, ctx, hint)
    }
  }
  if (isTask) {
    const teammates = $bots.get().filter((item) => item.id !== id)
    const started = Date.now()
    const answer = await askAgent(apiUrl, bot, message, history, connectedWallet, teammates)
    if (answer) {
      if (!$bots.get().some((item) => item.id === id)) return
      if ('error' in answer) {
        addMessage(id, answer.error, 'bot')
      } else {
        const { added, removed } = applyNotes(id, answer.memory.add, answer.memory.remove)
        const stopped = (bot.routines ?? []).filter((routine) => answer.routines.cancel.includes(routine.id))
        applyRoutineChanges(id, answer.routines.create, answer.routines.cancel)
        // A teammate's answer also goes into its own thread, so the user can follow up with it there.
        for (const handoff of answer.handoffs) {
          if ($bots.get().some((item) => item.id === handoff.botId)) {
            addMessage(handoff.botId, handoff.answer, 'bot', {
              facts: [
                { label: 'Asked by', value: bot.name },
                { label: 'Question', value: handoff.question },
              ],
            })
          }
        }
        addMessage(id, answer.reply, 'bot', {
          actions: [
            ...answer.actions,
            ...answer.routines.propose.map((routine) => ({ routine, type: 'routine' as const })),
            ...(answer.question?.options ?? []).map((text) => ({ text, type: 'reply' as const })),
          ],
          ...(answer.context ? { context: answer.context } : {}),
          thoughtMs: Date.now() - started,
          facts: [
            ...(answer.sources.length ? [{ label: 'Live data', value: answer.sources.join(' · ') }] : []),
            ...added.map((note) => ({ label: 'Remembered', value: note })),
            ...removed.map((note) => ({ label: 'Forgot', value: note })),
            ...answer.routines.create.map((routine) => ({ label: 'Routine on', value: routine.title })),
            ...stopped.map((routine) => ({ label: 'Routine off', value: routine.title })),
            ...answer.handoffs.map((handoff) => ({ label: 'Asked', value: handoff.name })),
          ],
        })
      }
      return
    }
    // No agent on this backend: fall through to what the rules made of it.
  }
  if (!$bots.get().some((item) => item.id === id)) {
    return
  }
  updateBot(id, outcome.patch)
  addMessage(id, outcome.reply, 'bot')

  for (const mint of outcome.roastMints) {
    const roaster = sendToRoaster(mint, bot.persona)
    void runBotNow(roaster.id)
  }
  if (outcome.run) {
    void runBotNow(id)
  }
}

/** Turns on a routine the bot proposed, once. Returns false when it was already on. */
export function turnOnRoutine(botId: string, routine: BotRoutine) {
  const bot = $bots.get().find((item) => item.id === botId)
  if (!bot || (bot.routines ?? []).some((item) => item.id === routine.id)) {
    return false
  }
  applyRoutineChanges(botId, [{ ...routine, enabled: true }], [])
  addMessage(botId, `Turned on: ${routine.title}`, 'bot')
  return true
}

/** The last few turns of a bot's thread, oldest first, so a follow-up question has its context. */
function recentTurns(botId: string): AgentTurn[] {
  return $reports
    .get()
    .filter((report) => report.botId === botId)
    .slice(0, 6)
    .reverse()
    .map((report) => ({
      from: report.from === 'user' ? ('user' as const) : ('bot' as const),
      text: [report.title, report.body].filter(Boolean).join('\n').slice(0, 600),
      ...(report.context ? { context: report.context } : {}),
    }))
    .filter((turn) => turn.text)
}

async function tick() {
  // One bot at a time: they share the same rate-limited APIs.
  if ($running.get().length) {
    return
  }
  const now = Date.now()
  const due = $bots
    .get()
    .filter((bot) => bot.enabled && bot.kind !== 'unassigned' && now - (bot.lastRunAt ?? 0) >= bot.intervalSec * 1000)
    .sort((a, b) => (a.lastRunAt ?? 0) - (b.lastRunAt ?? 0))[0]
  if (due) {
    await runBotNow(due.id)
  }
}

/**
 * Drives the swarm while the app is in the foreground. Bots do not run when the app is backgrounded or
 * closed: that needs a background task or a server, which this build does not have yet.
 */
export function useSwarmEngine() {
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined

    function start() {
      if (!timer) {
        void tick()
        timer = setInterval(() => void tick(), TICK_MS)
      }
    }

    function stop() {
      if (timer) {
        clearInterval(timer)
        timer = undefined
      }
    }

    if (AppState.currentState === 'active') {
      start()
    }
    const subscription = AppState.addEventListener('change', (state) => (state === 'active' ? start() : stop()))

    return () => {
      stop()
      subscription.remove()
    }
  }, [])
}
