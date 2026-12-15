import { atom } from 'nanostores'

import { openStorage } from '@/features/core/data-access/open-storage'
import { $bots, addReports, API_URL, updateBot } from './swarm-store'
import { type Bot, type BotAction, type BotRoutine, type Fact, parseBotAction } from './swarm-types'

/**
 * Routines run on the Hoot backend, so they keep working while the app is closed and reach the user by push.
 * This phone gets a device id and key from the backend the first time it has a routine; the key stays here and
 * is the only way to read or change this phone's routines and results. Bots and their routines still live on
 * the phone: the backend gets a copy of each routine with the bot context it needs, and sends back results.
 */

const storage = openStorage('hoot-device')
const DEVICE_KEY = 'device'
const PUSH_KEY = 'push-token'
const WALLET_KEY = 'wallet'
const SYNCED_KEY = 'synced'

interface Device {
  deviceId: string
  deviceKey: string
}

export interface RoutineStatus {
  enabled: boolean
  lastStatus: string | null
  lastRunAt: number | null
  nextRunAt: number
}

/** What the backend last said about each routine, by routine id. */
export const $routineStatus = atom<Record<string, RoutineStatus>>({})
export const $routineError = atom('')

function readDevice(): Device | null {
  try {
    const raw = storage.getString(DEVICE_KEY)
    return raw ? (JSON.parse(raw) as Device) : null
  } catch {
    return null
  }
}

async function registerDevice(): Promise<Device> {
  const response = await fetch(`${API_URL}/device/register`, { method: 'POST' })
  const body = (await response.json().catch(() => null)) as (Device & { error?: string }) | null
  if (!response.ok || !body?.deviceId) {
    throw new Error(body?.error ?? `Could not register this phone (${response.status}).`)
  }
  const device = { deviceId: body.deviceId, deviceKey: body.deviceKey }
  storage.set(DEVICE_KEY, JSON.stringify(device))
  const token = storage.getString(PUSH_KEY)
  if (token) {
    await call(device, '/device/push', { body: { token }, method: 'POST' }).catch(() => undefined)
  }
  return device
}

async function call(device: Device, path: string, init: { method: string; body?: unknown }) {
  return fetch(`${API_URL}${path}`, {
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    headers: {
      authorization: `Bearer ${device.deviceId}.${device.deviceKey}`,
      'content-type': 'application/json',
    },
    method: init.method,
    signal: AbortSignal.timeout(20_000),
  })
}

/** Calls the backend as this device, registering first if needed and once more if the backend forgot it. */
async function deviceFetch(path: string, init: { method: string; body?: unknown }, register: boolean) {
  let device = readDevice()
  if (!device) {
    if (!register) return null
    device = await registerDevice()
  }
  let response = await call(device, path, init)
  if (response.status === 401 && register) {
    storage.remove(DEVICE_KEY)
    response = await call(await registerDevice(), path, init)
  }
  return response
}

/** Called by the push module with this phone's Expo token, so routine results can be pushed to it. */
export async function linkPushToken(token: string) {
  storage.set(PUSH_KEY, token)
  await deviceFetch('/device/push', { body: { token }, method: 'POST' }, false).catch(() => undefined)
}

/** The connected wallet, remembered so a briefing can answer "what do I hold" while the app is closed. */
export function rememberWallet(wallet?: string) {
  if (wallet && storage.getString(WALLET_KEY) !== wallet) {
    storage.set(WALLET_KEY, wallet)
    scheduleSync()
  }
}

function payload(bots: Bot[]) {
  const wallet = storage.getString(WALLET_KEY)
  return bots.flatMap((bot) =>
    (bot.routines ?? []).map((routine) => ({
      bot: {
        name: bot.name,
        notes: bot.notes ?? [],
        persona: bot.persona,
        role: bot.role ?? '',
        skills: bot.skills ?? [],
      },
      botId: bot.id,
      enabled: routine.enabled,
      id: routine.id,
      resumedAt: routine.resumedAt ?? 0,
      spec: routine.spec,
      wallet,
    })),
  )
}

function storeStatus(list: (RoutineStatus & { id: string })[]) {
  $routineStatus.set(Object.fromEntries(list.map(({ id, ...status }) => [id, status])))
}

let lastSent = ''
let timer: ReturnType<typeof setTimeout> | undefined
let retryCount = 0
const MAX_SYNC_RETRIES = 3

/** Sends every routine to the backend. Nothing is sent until this phone has had a routine. */
export async function syncRoutines() {
  const routines = payload($bots.get())
  const body = JSON.stringify({ routines, tzOffsetMin: -new Date().getTimezoneOffset() })
  if (body === lastSent || (!routines.length && !storage.getBoolean(SYNCED_KEY))) {
    return
  }
  try {
    const response = await deviceFetch('/routines', { body: JSON.parse(body), method: 'PUT' }, true)
    const result = (await response?.json().catch(() => null)) as {
      routines?: (RoutineStatus & { id: string })[]
      error?: string
    } | null
    if (!response?.ok || !result?.routines) {
      throw new Error(result?.error ?? `Could not save routines (${response?.status}).`)
    }
    lastSent = body
    retryCount = 0
    storage.set(SYNCED_KEY, true)
    storeStatus(result.routines)
    $routineError.set('')
  } catch (error) {
    $routineError.set(error instanceof Error ? error.message : 'Could not save routines.')
    if (retryCount < MAX_SYNC_RETRIES) {
      const delay = 10_000 * 2 ** retryCount++
      clearTimeout(timer)
      timer = setTimeout(() => void syncRoutines(), delay)
    }
  }
}

/** Debounced sync: several bot edits in a row become one request. */
export function scheduleSync() {
  retryCount = 0
  clearTimeout(timer)
  timer = setTimeout(() => void syncRoutines(), 1200)
}

/**
 * The backend turns a routine off when it has fired once (a price alert) or keeps failing. Mirror that here,
 * unless the user switched it back on after it last ran.
 */
function reconcile(list: (RoutineStatus & { id: string })[]) {
  const byId = new Map(list.map((item) => [item.id, item]))
  for (const bot of $bots.get()) {
    const routines = bot.routines ?? []
    let changed = false
    const next = routines.map((routine) => {
      const status = byId.get(routine.id)
      if (status && !status.enabled && routine.enabled && (status.lastRunAt ?? 0) > (routine.resumedAt ?? 0)) {
        changed = true
        return { ...routine, enabled: false }
      }
      return routine
    })
    if (changed) {
      updateBot(bot.id, { routines: next })
    }
  }
}

let pulling = false

/** Collects routine results the backend is holding, adds them to each bot's thread, and refreshes status. */
export async function pullInbox() {
  // Retry any routine changes that failed to sync while offline.
  void syncRoutines()
  if (pulling || !readDevice()) {
    return
  }
  pulling = true
  try {
    const response = await deviceFetch('/inbox', { method: 'GET' }, false)
    const result = (await response?.json().catch(() => null)) as {
      items?: { id: string; botId: string; title: string; body: string; facts: Fact[]; actions: unknown[] }[]
    } | null
    const items = result?.items ?? []
    const bots = new Set($bots.get().map((bot) => bot.id))
    for (const item of items) {
      // Results for a bot deleted on this phone are dropped.
      if (bots.has(item.botId)) {
        addReports(item.botId, [
          {
            actions: item.actions.map(parseBotAction).filter((action): action is BotAction => Boolean(action)),
            body: item.body,
            facts: item.facts.filter((fact) => typeof fact?.label === 'string' && typeof fact?.value === 'string'),
            severity: 'alert',
            title: item.title,
          },
        ])
      }
    }
    if (items.length) {
      await deviceFetch('/inbox/ack', { body: { ids: items.map((item) => item.id) }, method: 'POST' }, false)
    }
    const listed = await deviceFetch('/routines', { method: 'GET' }, false)
    const statuses = (await listed?.json().catch(() => null)) as {
      routines?: (RoutineStatus & { id: string })[]
    } | null
    if (statuses?.routines) {
      storeStatus(statuses.routines)
      reconcile(statuses.routines)
    }
  } catch {
    // Offline or the backend is down: the results wait on the server for up to a week.
  } finally {
    pulling = false
  }
}

/** Adds and removes routines on a bot, as its agent decided in chat. */
export function applyRoutineChanges(botId: string, create: BotRoutine[], cancel: string[]) {
  const bot = $bots.get().find((item) => item.id === botId)
  if (!bot || (!create.length && !cancel.length)) {
    return
  }
  const kept = (bot.routines ?? []).filter((routine) => !cancel.includes(routine.id))
  updateBot(botId, { routines: [...kept, ...create] })
}
