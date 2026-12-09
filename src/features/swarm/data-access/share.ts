import { API_URL, createBot } from './swarm-store'
import {
  AVATAR_SHAPES,
  type Bot,
  type BotAvatar,
  type BotRoutine,
  type PersonaId,
  type RoutineSpec,
  SKILLS,
  type SkillId,
} from './swarm-types'

/**
 * Sharing a bot sends only its design: name, look, voice, role, skills, starter questions and routine settings.
 * Its memory of the user, its chat and the user's wallet stay on this phone.
 */

export const SHARE_CODE = /^[A-HJ-NP-Z2-9]{8}$/

export interface SharedBot {
  name: string
  label: string
  persona: PersonaId
  avatar: BotAvatar
  role: string
  skills: SkillId[]
  starters: string[]
  routines: { spec: RoutineSpec; title: string }[]
}

/** The link a share code opens: the app's own scheme, so it goes straight to the import screen. */
export function shareLink(code: string) {
  return `hoot://import/${code}`
}

/** Pulls a share code out of a pasted code or link. */
export function readShareCode(input: string) {
  const match = /([A-HJ-NP-Z2-9]{8})\s*$/i.exec(input.trim())
  const code = match?.[1].toUpperCase()
  return code && SHARE_CODE.test(code) ? code : null
}

export async function shareBot(bot: Bot): Promise<{ code: string } | { error: string }> {
  try {
    const response = await fetch(`${API_URL}/bots/share`, {
      body: JSON.stringify({
        bot: {
          avatar: bot.avatar,
          label: bot.label,
          name: bot.name,
          persona: bot.persona,
          role: bot.role ?? '',
          routines: (bot.routines ?? []).map((routine) => routine.spec),
          skills: bot.skills ?? [],
          starters: bot.starters ?? [],
        },
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
    })
    const body = (await response.json().catch(() => null)) as { code?: string; error?: string } | null
    if (!response.ok || !body?.code) {
      return { error: body?.error ?? `Could not share this bot (${response.status}).` }
    }
    return { code: body.code }
  } catch {
    return { error: 'Could not reach the backend. Check your connection.' }
  }
}

export async function fetchSharedBot(code: string): Promise<SharedBot | { error: string }> {
  try {
    const response = await fetch(`${API_URL}/bots/shared/${code}`, { signal: AbortSignal.timeout(15_000) })
    const body = (await response.json().catch(() => null)) as { bot?: SharedBot; error?: string } | null
    if (!response.ok || !body?.bot) {
      return { error: body?.error ?? `Could not open this bot (${response.status}).` }
    }
    const bot = body.bot
    return {
      ...bot,
      avatar: {
        color: /^#[0-9A-Fa-f]{6}$/.test(bot.avatar?.color) ? bot.avatar.color : '#3B82F6',
        shape: AVATAR_SHAPES.includes(bot.avatar?.shape) ? bot.avatar.shape : 'circle',
      },
      routines: Array.isArray(bot.routines) ? bot.routines : [],
      skills: (bot.skills ?? []).filter((skill) => SKILLS.some((item) => item.id === skill)),
      starters: bot.starters ?? [],
    }
  } catch {
    return { error: 'Could not reach the backend. Check your connection.' }
  }
}

let counter = 0

/** Adds a shared bot to this phone. Its routines arrive switched off, so nothing runs until the user says so. */
export function addSharedBot(shared: SharedBot) {
  const routines: BotRoutine[] = shared.routines.map((routine) => ({
    enabled: false,
    id: `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    spec: routine.spec,
    title: routine.title,
  }))
  return createBot({
    avatar: shared.avatar,
    label: shared.label,
    name: shared.name,
    persona: shared.persona,
    role: shared.role,
    routines,
    skills: shared.skills,
    starters: shared.starters,
  })
}
