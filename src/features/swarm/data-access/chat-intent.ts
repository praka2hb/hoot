// Asks the Hoot backend to read a chat message the keyword rules could not.
//
// The backend runs a small language model and returns a checked "intent": which job, which filters, which
// setting. It only ever picks among things a bot can already do, and it never sees addresses or produces any
// number shown in a report. It answers 'none' when the message is not an instruction to the bot (a question,
// a task), and null when the backend has no model or did not answer, in which case the rule-based answer stands.

import { getBackendHealth } from './coingecko'
import type { BotKind, PersonaId } from './swarm-types'

export interface ChatIntent {
  action: 'set_job' | 'adjust' | 'pause' | 'resume' | 'run' | 'status' | 'help'
  kind: Exclude<BotKind, 'unassigned'> | null
  minLiquidityUsd: number | null
  minVolumeUsd: number | null
  maxAgeMin: number | null
  keyword: string | null
  requireCleanHolders: boolean | null
  threshold: number | null
  intervalMin: number | null
  persona: PersonaId | null
}

const TIMEOUT_MS = 9000
const MAX_MESSAGE = 300

export async function askChatIntent(
  apiUrl: string,
  message: string,
  kind: BotKind,
): Promise<ChatIntent | 'none' | null> {
  // Not worth a request: too short to be an instruction, or longer than the backend accepts.
  if (message.length < 8 || message.length > MAX_MESSAGE) {
    return null
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    if ((await getBackendHealth(apiUrl)).ai !== 'on') {
      return null
    }
    const response = await fetch(`${apiUrl}/ai/interpret`, {
      body: JSON.stringify({ kind, message }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      signal: controller.signal,
    })
    if (!response.ok) {
      return null
    }
    return ((await response.json()) as { intent?: ChatIntent | null }).intent ?? 'none'
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
