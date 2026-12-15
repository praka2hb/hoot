import { Stack } from 'expo-router/stack'
import { useTheme } from '@/features/shell/data-access/use-theme'

export default function SwarmLayout() {
  const { navigationHeaderOptions } = useTheme()

  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen name="index" options={{ headerShown: false, title: 'Bots' }} />
      <Stack.Screen name="activity" options={{ title: 'Activity' }} />
      <Stack.Screen name="new" options={{ presentation: 'modal', title: 'New bot' }} />
      <Stack.Screen name="swap" options={{ presentation: 'modal', title: 'Swap' }} />
      <Stack.Screen name="send" options={{ presentation: 'modal', title: 'Send SOL' }} />
      <Stack.Screen name="order" options={{ presentation: 'modal', title: 'Order' }} />
      <Stack.Screen name="orders" options={{ title: 'Your orders' }} />
      <Stack.Screen name="import/[code]" options={{ presentation: 'modal', title: 'Add a shared bot' }} />
      <Stack.Screen name="bot/[id]" options={{ headerShown: false, title: '' }} />
      <Stack.Screen name="token/[mint]" options={{ headerShown: false, title: '' }} />
      <Stack.Screen name="profile/[id]" options={{ title: 'Profile' }} />
    </Stack>
  )
}
