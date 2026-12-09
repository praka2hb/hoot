import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { Linking, View } from 'react-native'

import { $pushError, $pushStatus, enablePush, sendTestPush, type PushStatus } from '@/features/push/data-access/push'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { Text } from '@/features/shell/ui/text'

const STATUS: Record<PushStatus, { action: string; hint: string }> = {
  denied: { action: 'Open settings', hint: 'Blocked in Android settings' },
  off: { action: 'Turn on', hint: 'Get bot alerts when Hoot is closed' },
  on: { action: 'Send test', hint: 'On for this device' },
  registering: { action: '', hint: 'Setting up' },
  unavailable: { action: '', hint: 'Not available on this device' },
}

/** Lets the user turn push alerts on and check that one actually arrives. */
export function SettingsFeaturePush() {
  const status = useStore($pushStatus)
  const error = useStore($pushError)
  const { foregroundColor, glass } = useTheme()
  const { action, hint } = STATUS[status]

  function onPress() {
    if (status === 'on') return sendTestPush()
    if (status === 'denied') return Linking.openSettings()
    return enablePush()
  }

  return (
    <View className="flex-row items-center gap-3 rounded-[28px] p-4" style={glass}>
      <View className="h-10 w-10 items-center justify-center rounded-full bg-default">
        <Ionicons color={foregroundColor} name="notifications-outline" size={18} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-semibold text-foreground">Alerts</Text>
        <Text className="text-xs text-muted">{error || hint}</Text>
      </View>
      {action ? (
        <ShellUiPress accessibilityRole="button" className="rounded-full bg-default px-4 py-2" onPress={onPress}>
          <Text className="text-sm font-semibold text-foreground">{action}</Text>
        </ShellUiPress>
      ) : null}
    </View>
  )
}
