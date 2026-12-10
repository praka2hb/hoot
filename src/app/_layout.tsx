import '../global.css'

import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { Tabs } from 'expo-router/js-tabs'
import { useEffect } from 'react'
import { AppState } from 'react-native'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { LandingFeature } from '@/features/landing/landing-feature'
import { restorePush } from '@/features/push/data-access/push'
import { pullInbox, scheduleSync } from '@/features/swarm/data-access/routines'
import { useSwarmEngine } from '@/features/swarm/data-access/swarm-engine'
import { $bots } from '@/features/swarm/data-access/swarm-store'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiTabBar } from '@/features/shell/ui/shell-ui-tab-bar'
import { initSeekerWallet } from '@/features/wallet/data-access/seeker-wallet'

export default function Layout() {
  return (
    <AppProviders>
      <AppTabs />
    </AppProviders>
  )
}

function AppTabs() {
  useSwarmEngine()
  useRoutines()
  useEffect(() => {
    void restorePush()
  }, [])
  const { backgroundColor } = useTheme()

  return (
    <>
      <AppTabNavigator backgroundColor={backgroundColor} />
      <LandingFeature />
    </>
  )
}

/**
 * Keeps server-side routines in step with the bots on this phone, collects their results when the app opens
 * or an alert arrives, and opens the right bot when an alert is tapped.
 */
function useRoutines() {
  const router = useRouter()
  const response = Notifications.useLastNotificationResponse()

  useEffect(() => {
    // On a Seeker, connect through the device's own wallet (Seeker Connect).
    void initSeekerWallet()
    void pullInbox()
    scheduleSync()
    const bots = $bots.listen(() => scheduleSync())
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'active') void pullInbox()
    })
    const received = Notifications.addNotificationReceivedListener(() => void pullInbox())
    return () => {
      bots()
      state.remove()
      received.remove()
    }
  }, [])

  useEffect(() => {
    const botId = response?.notification.request.content.data?.botId
    if (typeof botId === 'string' && $bots.get().some((bot) => bot.id === botId)) {
      void pullInbox()
      router.push({ params: { id: botId }, pathname: '/bot/[id]' })
    }
  }, [response, router])
}

function AppTabNavigator({ backgroundColor }: { backgroundColor: string }) {
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor } }}
      tabBar={(props) => <ShellUiTabBar navigateToTab={props.navigateToTab} state={props.state} />}
    >
      <Tabs.Screen
        name="(swarm)"
        options={{
          title: 'Bots',
        }}
      />
      <Tabs.Screen
        name="wallet"
        options={{
          title: 'Wallet',
        }}
      />
      <Tabs.Screen name="tools" options={{ href: null }} />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
        }}
      />
    </Tabs>
  )
}
