import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { atom } from 'nanostores'
import { Platform } from 'react-native'

import { linkPushToken } from '@/features/swarm/data-access/routines'
import { API_URL } from '@/features/swarm/data-access/swarm-store'

/**
 * Push alerts. The device asks Expo for a push token and hands it to the Hoot backend, which is the
 * only thing that ever sends to it. Nothing here needs a secret: the Firebase key lives with Expo.
 */

export type PushStatus = 'off' | 'registering' | 'on' | 'denied' | 'unavailable'

export const $pushStatus = atom<PushStatus>('off')
export const $pushError = atom('')

const CHANNEL = 'alerts'
let token = ''

// Show alerts even while the app is open, so a bot report is not silent just because Hoot is in front.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

async function post(path: string, body: unknown) {
  const response = await fetch(`${API_URL}${path}`, {
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(detail?.error ?? `Backend returned ${response.status}`)
  }
}

async function register() {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined
  if (!projectId) {
    throw new Error('This build has no Expo project id.')
  }
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      importance: AndroidImportance.HIGH,
      name: 'Bot alerts',
    })
  }
  token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
  await post('/push/register', { token })
  // Routine results are pushed to the same token.
  await linkPushToken(token)
}

async function run(ask: boolean) {
  if (Platform.OS === 'web') {
    $pushStatus.set('unavailable')
    return
  }
  $pushError.set('')
  try {
    let permission = await Notifications.getPermissionsAsync()
    if (!permission.granted && ask && permission.canAskAgain) {
      permission = await Notifications.requestPermissionsAsync()
    }
    if (!permission.granted) {
      // Only call it "denied" once the user has actually been asked.
      $pushStatus.set(ask || !permission.canAskAgain ? 'denied' : 'off')
      return
    }
    $pushStatus.set('registering')
    await register()
    $pushStatus.set('on')
  } catch (error) {
    $pushStatus.set('off')
    $pushError.set(error instanceof Error ? error.message : 'Could not set up alerts.')
  }
}

/** On launch: refresh the registration if the user already allowed alerts. Never prompts. */
export function restorePush() {
  return run(false)
}

/** From Settings: ask for permission if needed, then register. */
export function enablePush() {
  return run(true)
}

/** Asks the backend to push a test alert to this device. */
export async function sendTestPush() {
  $pushError.set('')
  try {
    if (!token) {
      throw new Error('Turn alerts on first.')
    }
    await post('/push/test', { token })
  } catch (error) {
    $pushError.set(error instanceof Error ? error.message : 'Could not send the test alert.')
  }
}
