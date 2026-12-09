import Ionicons from '@expo/vector-icons/Ionicons'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Text } from '@/features/shell/ui/text'
import { ShellUiBlurScreen } from '@/features/shell/ui/shell-ui-blur-screen'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { SettingsFeaturePush } from '@/features/settings/settings-feature-push'
import { SettingsFeatureSwarm } from '@/features/settings/settings-feature-swarm'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeading } from '@/features/shell/ui/shell-ui-heading'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { ShellUiThemeSwitcher } from '@/features/shell/ui/shell-ui-theme-switcher'
import { SwarmUiAttribution } from '@/features/swarm/ui/swarm-ui-attribution'
import packageJson from '../../../package.json'

export function SettingsFeatureEntry() {
  const { foregroundColor, glass, mutedColor } = useTheme()
  const { cluster } = useAppCluster()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const appName = Constants.expoConfig?.name ?? 'Hoot'

  return (
    <ShellUiBlurScreen>
      <View className="px-5 pb-3" style={{ paddingTop: insets.top + 14 }}>
        <ShellUiHeading page>Settings</ShellUiHeading>
      </View>
      <ScrollView
        contentContainerClassName="gap-7 px-4 pt-2"
        contentContainerStyle={{ paddingBottom: insets.bottom + 64 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="gap-3">
          <ShellUiHeading className="px-1">Appearance</ShellUiHeading>
          <ShellUiThemeSwitcher />
        </View>

        <View className="gap-3">
          <ShellUiHeading className="px-1">Notifications</ShellUiHeading>
          <SettingsFeaturePush />
        </View>

        <View className="gap-3">
          <ShellUiHeading className="px-1">Network</ShellUiHeading>
          <ShellUiPress
            accessibilityRole="button"
            className="flex-row items-center gap-3 rounded-[28px] p-4"
            onPress={() => router.push('/settings/cluster')}
            style={glass}
          >
            <View className="h-10 w-10 items-center justify-center rounded-full bg-default">
              <Ionicons color={foregroundColor} name="server-outline" size={18} />
            </View>
            <Text className="flex-1 text-base font-semibold text-foreground">Cluster</Text>
            <Text className="text-sm text-muted">{cluster.label}</Text>
            <Ionicons color={mutedColor} name="chevron-forward" size={16} />
          </ShellUiPress>
        </View>

        <View className="gap-3">
          <ShellUiHeading className="px-1">Market Data</ShellUiHeading>
          <SettingsFeatureSwarm />
        </View>

        <View className="items-center gap-2 pt-1">
          <SwarmUiAttribution className="text-center" />
          <Text className="text-xs text-muted">{`${appName} v${packageJson.version}`}</Text>
        </View>
      </ScrollView>
    </ShellUiBlurScreen>
  )
}
