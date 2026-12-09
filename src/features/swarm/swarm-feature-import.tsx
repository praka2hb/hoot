import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiAura } from '@/features/shell/ui/shell-ui-aura'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { Text } from '@/features/shell/ui/text'
import { PERSONAS } from '@/features/swarm/data-access/persona'
import { addSharedBot, fetchSharedBot, SHARE_CODE } from '@/features/swarm/data-access/share'
import { SKILLS } from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'

/**
 * Preview of a bot someone shared. Everything that will steer the bot is shown in full before it is added:
 * its role becomes its standing instructions, so the user should read it.
 */
export function SwarmFeatureImport({ code }: { code: string }) {
  const router = useRouter()
  const { mutedColor } = useTheme()
  const valid = SHARE_CODE.test(code)
  const shared = useQuery({
    enabled: valid,
    queryFn: () => fetchSharedBot(code),
    queryKey: ['shared-bot', code],
    staleTime: Infinity,
  })

  if (!valid || (shared.data && 'error' in shared.data)) {
    return (
      <View className="flex-1 gap-3 bg-background p-6">
        <Text className="text-2xl font-semibold text-foreground">Bot not found</Text>
        <Text className="text-base leading-6 text-muted">
          {!valid
            ? `“${code}” is not a share code. Codes are 8 letters and numbers.`
            : (shared.data as { error: string }).error}
        </Text>
      </View>
    )
  }
  if (!shared.data) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator color={mutedColor} />
      </View>
    )
  }

  const bot = shared.data
  return (
    <View className="flex-1 bg-background">
      <ShellUiAura colors={[bot.avatar.color]} height={360} />
      <ScrollView contentContainerClassName="gap-5 px-6 py-6">
        <View className="items-center gap-3 py-2">
          <SwarmUiAvatar avatar={bot.avatar} float size={140} />
          <Text className="text-2xl font-semibold text-foreground">{bot.name}</Text>
          {bot.label ? <Text className="text-center text-base text-muted">{bot.label}</Text> : null}
          <Text className="text-sm text-muted">Shared with code {code}</Text>
        </View>

        <View className="gap-2 rounded-[26px] border border-border bg-surface p-4">
          <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Role</Text>
          <Text className="text-base leading-6 text-foreground">{bot.role || 'No role set.'}</Text>
          <Text className="text-sm text-muted">
            {PERSONAS.find((persona) => persona.id === bot.persona)?.label ?? bot.persona} voice. The role is the bot’s
            standing instructions; you can edit it later in its profile.
          </Text>
        </View>

        <View className="gap-2">
          <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Skills</Text>
          <View className="flex-row flex-wrap gap-2">
            {(bot.skills.length ? SKILLS.filter((skill) => bot.skills.includes(skill.id)) : SKILLS).map((skill) => (
              <View className="rounded-full border border-border px-3.5 py-2" key={skill.id}>
                <Text className="text-sm text-foreground">{skill.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {bot.routines.length ? (
          <View className="gap-2 rounded-[26px] border border-border bg-surface p-4">
            <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Routines</Text>
            {bot.routines.map((routine) => (
              <Text className="text-base leading-6 text-foreground" key={routine.title}>
                {routine.title}
              </Text>
            ))}
            <Text className="text-sm text-muted">These arrive switched off. Turn them on in the bot’s profile.</Text>
          </View>
        ) : null}

        {bot.starters.length ? (
          <View className="gap-2">
            <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Ask it</Text>
            {bot.starters.map((starter) => (
              <Text className="text-base text-foreground" key={starter}>
                “{starter}”
              </Text>
            ))}
          </View>
        ) : null}

        <Text className="text-sm leading-5 text-muted">
          Only the bot’s setup is shared. It starts with no memory and no chat, and it can never move funds without you
          signing in your wallet.
        </Text>

        <ShellUiPress
          accessibilityRole="button"
          className="items-center rounded-full bg-accent py-4"
          onPress={() => {
            haptic()
            const created = addSharedBot(bot)
            router.replace({ params: { id: created.id }, pathname: '/bot/[id]' })
          }}
        >
          <Text className="text-base font-semibold text-accent-foreground">Add {bot.name}</Text>
        </ShellUiPress>
        <Pressable accessibilityRole="button" className="items-center py-2" onPress={() => router.back()}>
          <Text className="text-sm text-muted">Not now</Text>
        </Pressable>
      </ScrollView>
    </View>
  )
}
