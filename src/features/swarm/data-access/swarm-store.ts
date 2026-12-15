import { atom, computed } from 'nanostores'

import { openStorage } from '@/features/core/data-access/open-storage'
import {
  AVATAR_COLORS,
  AVATAR_SHAPES,
  getKindMeta,
  JOB_AVATARS,
  type Bot,
  type BotAvatar,
  type BotRoutine,
  MAX_NOTES,
  type PersonaId,
  type Report,
  type ReportDraft,
  type SkillId,
} from './swarm-types'

// The app was called Seeker Swarm before it became Hoot; bots saved back then are carried over.
const storage = openStorage('hoot-bots', 'seeker-swarm-bots')
const BOTS_KEY = 'bots'
const REPORTS_KEY = 'reports'
const SETTINGS_KEY = 'settings'
const MAX_REPORTS = 300

export const DEFAULT_RPC_URL = 'https://api.mainnet-beta.solana.com'
/** Deployed Hoot backend. Override at build time with EXPO_PUBLIC_API_URL. It is a URL, not a secret. */
export const API_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'https://seeker-swarm-backend.paddybhatt-29.workers.dev'
).replace(/\/+$/, '')

function load<T>(key: string, fallback: T): T {
  try {
    const raw = storage.getString(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function save(key: string, value: unknown) {
  storage.set(key, JSON.stringify(value))
}

function migrate(bot: Bot, index: number): Bot {
  return {
    ...bot,
    avatar: bot.avatar ?? {
      color: AVATAR_COLORS[index % AVATAR_COLORS.length],
      shape: AVATAR_SHAPES[index % AVATAR_SHAPES.length],
    },
    label: bot.label ?? getKindMeta(bot.kind).label,
    pinned: bot.pinned ?? false,
  }
}

export const $bots = atom<Bot[]>(load<Bot[]>(BOTS_KEY, []).map(migrate))
export const $firstAgentSeen = atom(load('firstAgentSeen', false) || $bots.get().length > 0)
$firstAgentSeen.listen((seen) => save('firstAgentSeen', seen))
export const $reports = atom<Report[]>(load<Report[]>(REPORTS_KEY, []))
/** User overrides only. Empty means "use the default". */
export const $settings = atom<{ rpcUrl: string }>({
  rpcUrl: load<{ rpcUrl?: string }>(SETTINGS_KEY, {}).rpcUrl ?? '',
})
/** Ids of bots that are mid-run. Not persisted. */
export const $running = atom<string[]>([])

export const $unreadByBot = computed($reports, (reports) => {
  const counts: Record<string, number> = {}
  for (const report of reports) {
    if (!report.read) {
      counts[report.botId] = (counts[report.botId] ?? 0) + 1
    }
  }
  return counts
})

$bots.listen((bots) => {
  save(BOTS_KEY, bots)
  if (bots.length) $firstAgentSeen.set(true)
})
$reports.listen((reports) => save(REPORTS_KEY, reports))
$settings.listen((settings) => save(SETTINGS_KEY, settings))

function uid() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export function randomAvatar(): BotAvatar {
  return {
    color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    shape: AVATAR_SHAPES[Math.floor(Math.random() * AVATAR_SHAPES.length)],
  }
}

/** Creates a bot with an identity but no job. It gets its job from the first chat message. */
export function createBot(input: {
  name: string
  avatar?: BotAvatar
  persona?: PersonaId
  label?: string
  role?: string
  skills?: SkillId[]
  starters?: string[]
  routines?: BotRoutine[]
}): Bot {
  const bot: Bot = {
    avatar: input.avatar ?? randomAvatar(),
    config: { targets: [] },
    createdAt: Date.now(),
    enabled: false,
    id: uid(),
    intervalSec: 120,
    kind: 'unassigned',
    label: input.label ?? '',
    memory: {},
    mission: '',
    name: input.name.trim() || 'New Bot',
    notes: [],
    persona: input.persona ?? 'witty',
    pinned: false,
    role: input.role ?? '',
    skills: input.skills ?? [],
    starters: input.starters ?? [],
    routines: input.routines ?? [],
  }
  $bots.set([bot, ...$bots.get()])
  return bot
}

export function updateBot(id: string, patch: Partial<Bot>) {
  $bots.set($bots.get().map((bot) => (bot.id === id ? { ...bot, ...patch } : bot)))
}

/** Applies the notes a bot chose to keep or drop while answering. Returns what actually changed. */
export function applyNotes(id: string, add: string[], remove: string[]) {
  const bot = $bots.get().find((item) => item.id === id)
  if (!bot) {
    return { added: [], removed: [] }
  }
  const current = bot.notes ?? []
  const removed = current.filter((note) => remove.includes(note))
  const kept = current.filter((note) => !remove.includes(note))
  const added = add.filter((note) => !kept.some((item) => item.toLowerCase() === note.toLowerCase()))
  if (added.length || removed.length) {
    // Newest last; the oldest notes go first when the list is full.
    updateBot(id, { notes: [...kept, ...added].slice(-MAX_NOTES) })
  }
  return { added, removed }
}

export function removeBot(id: string) {
  $bots.set($bots.get().filter((bot) => bot.id !== id))
  $reports.set($reports.get().filter((report) => report.botId !== id))
}

export function addReports(botId: string, drafts: ReportDraft[]) {
  if (!drafts.length) {
    return
  }
  const now = Date.now()
  const created: Report[] = drafts.map((draft, index) => ({
    ...draft,
    // Keep the runner's order when sorting newest-first.
    at: now - index,
    botId,
    id: uid(),
    read: false,
  }))
  $reports.set([...created, ...$reports.get()].slice(0, MAX_REPORTS))
}

/** Adds a plain chat line to a bot's thread: something the user typed, or the bot's direct reply to it. */
export function addMessage(
  botId: string,
  body: string,
  from: 'user' | 'bot',
  extra: Pick<Partial<Report>, 'actions' | 'cards' | 'handoffs' | 'facts' | 'context' | 'thoughtMs'> = {},
) {
  const message: Report = {
    actions: extra.actions ?? [],
    ...(extra.cards?.length ? { cards: extra.cards } : {}),
    ...(extra.handoffs?.length ? { handoffs: extra.handoffs } : {}),
    ...(extra.context ? { context: extra.context } : {}),
    ...(extra.thoughtMs ? { thoughtMs: extra.thoughtMs } : {}),
    at: Date.now(),
    body,
    botId,
    facts: extra.facts ?? [],
    id: uid(),
    read: true,
    severity: 'info',
    title: '',
    ...(from === 'user' ? { from: 'user' as const } : {}),
  }
  $reports.set([message, ...$reports.get()].slice(0, MAX_REPORTS))
}

export const $unreadTotal = computed($reports, (reports) => reports.filter((report) => !report.read).length)

export function markAllRead() {
  const reports = $reports.get()
  if (reports.some((report) => !report.read)) {
    $reports.set(reports.map((report) => (report.read ? report : { ...report, read: true })))
  }
}

export function markBotRead(botId: string) {
  const reports = $reports.get()
  if (reports.some((report) => report.botId === botId && !report.read)) {
    $reports.set(reports.map((report) => (report.botId === botId ? { ...report, read: true } : report)))
  }
}

/** Queues a token on the first Rug Roaster, spawning one if the swarm has none. Returns the roaster. */
export function sendToRoaster(mint: string, persona: PersonaId): Bot {
  const existing = $bots.get().find((bot) => bot.kind === 'roaster')
  if (existing) {
    const targets = existing.config.targets.includes(mint)
      ? existing.config.targets
      : [...existing.config.targets, mint]
    // Drop it from the roasted list so a repeat request produces a fresh roast.
    const roasted = Array.isArray(existing.memory.roasted)
      ? (existing.memory.roasted as string[]).filter((item) => item !== mint)
      : []
    const next = {
      ...existing,
      config: { ...existing.config, targets },
      enabled: true,
      memory: { ...existing.memory, roasted },
    }
    updateBot(existing.id, next)
    return next
  }
  const meta = getKindMeta('roaster')
  const created = createBot({ avatar: JOB_AVATARS.roaster, name: meta.label, persona })
  const assigned: Partial<Bot> = {
    config: { ...meta.defaultConfig, targets: [mint] },
    enabled: true,
    intervalSec: meta.defaultIntervalSec,
    kind: 'roaster',
    label: meta.label,
    mission: meta.defaultMission,
  }
  updateBot(created.id, assigned)
  return { ...created, ...assigned }
}

export function updateSettings(patch: { rpcUrl: string }) {
  $settings.set({ ...$settings.get(), ...patch })
}
