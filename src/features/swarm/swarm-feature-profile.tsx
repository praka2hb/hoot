import { useStore } from '@nanostores/react'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, ScrollView, Share, Switch, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text, TextInput } from '@/features/shell/ui/text'
import { describeBot } from '@/features/swarm/data-access/chat-commands'
import { PERSONAS } from '@/features/swarm/data-access/persona'
import { runBotNow } from '@/features/swarm/data-access/swarm-engine'
import { $pushStatus } from '@/features/push/data-access/push'
import { $routineError, $routineStatus } from '@/features/swarm/data-access/routines'
import { shareBot, shareLink } from '@/features/swarm/data-access/share'
import { $bots, $running, removeBot, updateBot } from '@/features/swarm/data-access/swarm-store'
import { SKILLS, type SkillId } from '@/features/swarm/data-access/swarm-types'
import { SwarmUiIdentityForm } from '@/features/swarm/ui/swarm-ui-identity-form'

export function SwarmFeatureProfile({ id }: { id: string }) {
  const router = useRouter()
  const bot = useStore($bots).find((item) => item.id === id)
  const isRunning = useStore($running).includes(id)
  const { mutedColor } = useTheme()
  const statuses = useStore($routineStatus)
  const routineError = useStore($routineError)
  const pushStatus = useStore($pushStatus)
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState('')
  const [role, setRole] = useState(bot?.role ?? '')

  if (!bot) {
    return <View className="flex-1 bg-background" />
  }

  const hasJob = bot.kind !== 'unassigned'
  const botId = bot.id
  const notes = bot.notes ?? []
  // No skills saved means every skill is on.
  const skills: SkillId[] = bot.skills?.length ? bot.skills : SKILLS.map((skill) => skill.id)

  const routines = bot.routines ?? []
  const current = bot

  async function share() {
    setSharing(true)
    setShareError('')
    const result = await shareBot(current)
    setSharing(false)
    if ('error' in result) {
      setShareError(result.error)
      return
    }
    await Share.share({
      message: `Add my Hoot bot ${current.name}: ${shareLink(result.code)}\nOr in Hoot, tap New bot and enter code ${result.code}.`,
    })
  }

  function setRoutineEnabled(id: string, enabled: boolean) {
    updateBot(botId, {
      routines: routines.map((routine) =>
        routine.id === id ? { ...routine, enabled, ...(enabled ? { resumedAt: Date.now() } : {}) } : routine,
      ),
    })
  }

  function deleteRoutine(id: string) {
    updateBot(botId, { routines: routines.filter((routine) => routine.id !== id) })
  }

  function toggleSkill(skill: SkillId) {
    const next = skills.includes(skill) ? skills.filter((item) => item !== skill) : [...skills, skill]
    // Keep at least one; all of them is stored as "all", so new skills reach this bot too.
    if (next.length) {
      updateBot(botId, { skills: next.length === SKILLS.length ? [] : next })
    }
  }

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-8 px-6 py-6"
      keyboardShouldPersistTaps="handled"
    >
      <SwarmUiIdentityForm
        avatar={bot.avatar}
        label={bot.label}
        name={bot.name}
        onAvatar={(avatar) => updateBot(bot.id, { avatar })}
        onLabel={(label) => updateBot(bot.id, { label })}
        onName={(name) => updateBot(bot.id, { name })}
      />

      <View className="gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Personality</Text>
        <View className="flex-row flex-wrap gap-2">
          {PERSONAS.map((persona) => {
            const selected = persona.id === bot.persona
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                className={selected ? 'rounded-full bg-accent px-4 py-2.5' : 'rounded-full bg-surface px-4 py-2.5'}
                key={persona.id}
                onPress={() => updateBot(bot.id, { persona: persona.id })}
              >
                <Text className={selected ? 'text-sm font-semibold text-accent-foreground' : 'text-sm text-foreground'}>
                  {persona.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>

      <View className="gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Role</Text>
        <TextInput
          accessibilityLabel="Role"
          className="min-h-28 rounded-[22px] border border-border bg-surface px-4 py-3.5 text-base leading-6 text-foreground"
          maxLength={800}
          multiline
          onBlur={() => updateBot(botId, { role: role.trim() })}
          onChangeText={setRole}
          placeholder="What it focuses on, what it checks first, how it answers"
          placeholderTextColor={mutedColor}
          textAlignVertical="top"
          value={role}
        />
      </View>

      <View className="gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Skills</Text>
        <View className="rounded-[26px] border border-border bg-surface px-4">
          {SKILLS.map((skill, index) => (
            <View
              className={
                index < SKILLS.length - 1
                  ? 'flex-row items-center justify-between gap-4 border-b border-border py-3'
                  : 'flex-row items-center justify-between gap-4 py-3'
              }
              key={skill.id}
            >
              <View className="flex-1">
                <Text className="text-base text-foreground">{skill.label}</Text>
                <Text className="text-sm text-muted">{skill.blurb}</Text>
              </View>
              <Switch onValueChange={() => toggleSkill(skill.id)} value={skills.includes(skill.id)} />
            </View>
          ))}
        </View>
      </View>

      <View className="gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Routines</Text>
        <View className="rounded-[26px] border border-border bg-surface px-4">
          {routines.length ? (
            routines.map((routine, index) => {
              const status = statuses[routine.id]
              return (
                <View
                  className={
                    index < routines.length - 1
                      ? 'flex-row items-center gap-3 border-b border-border py-3'
                      : 'flex-row items-center gap-3 py-3'
                  }
                  key={routine.id}
                >
                  <View className="flex-1 gap-0.5">
                    <Text className="text-base leading-6 text-foreground">{routine.title}</Text>
                    <Text className="text-sm text-muted">
                      {status?.lastStatus ?? (routine.enabled ? 'Waiting for its first run' : 'Off')}
                    </Text>
                    <Pressable
                      accessibilityLabel={`Delete routine: ${routine.title}`}
                      accessibilityRole="button"
                      className="self-start pt-1"
                      hitSlop={8}
                      onPress={() =>
                        Alert.alert('Delete this routine?', routine.title, [
                          { style: 'cancel', text: 'Cancel' },
                          { onPress: () => deleteRoutine(routine.id), style: 'destructive', text: 'Delete' },
                        ])
                      }
                    >
                      <Text className="text-sm font-medium text-red-600 dark:text-red-400">Delete</Text>
                    </Pressable>
                  </View>
                  <Switch onValueChange={(enabled) => setRoutineEnabled(routine.id, enabled)} value={routine.enabled} />
                </View>
              )
            })
          ) : (
            <Text className="py-4 text-sm leading-5 text-muted">
              None yet. Ask in chat, e.g. “every morning at 9 tell me what top traders are doing” or “ping me if JUP
              drops below $0.15”. Routines keep running when the app is closed.
            </Text>
          )}
        </View>
        {routines.length && pushStatus !== 'on' ? (
          <Text className="text-sm leading-5 text-muted">
            Turn on alerts in Settings to be notified while the app is closed. Results also appear here when you open
            the app.
          </Text>
        ) : null}
        {routineError ? <Text className="text-sm text-red-600 dark:text-red-400">{routineError}</Text> : null}
      </View>

      <View className="gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Memory</Text>
        <View className="rounded-[26px] border border-border bg-surface px-4">
          {notes.length ? (
            notes.map((note, index) => (
              <View
                className={
                  index < notes.length - 1
                    ? 'flex-row items-center gap-3 border-b border-border py-3'
                    : 'flex-row items-center gap-3 py-3'
                }
                key={note}
              >
                <Text className="flex-1 text-base leading-6 text-foreground">{note}</Text>
                <Pressable
                  accessibilityLabel={`Forget: ${note}`}
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => updateBot(botId, { notes: notes.filter((item) => item !== note) })}
                >
                  <Text className="text-sm font-medium text-muted">Forget</Text>
                </Pressable>
              </View>
            ))
          ) : (
            <Text className="py-4 text-sm leading-5 text-muted">
              Nothing yet. Tell it about your wallets, limits or preferences, or say “remember …”.
            </Text>
          )}
        </View>
      </View>

      <View className="gap-2 rounded-[26px] border border-border bg-surface p-4">
        <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Job</Text>
        <Text className="text-base leading-6 text-foreground">{describeBot(bot)}</Text>
        {bot.mission ? <Text className="text-sm leading-5 text-muted">“{bot.mission}”</Text> : null}
      </View>

      {hasJob ? (
        <View className="rounded-[26px] border border-border bg-surface px-4">
          <View className="flex-row items-center justify-between border-b border-border py-3">
            <Text className="text-base text-foreground">Active</Text>
            <Switch onValueChange={(enabled) => updateBot(bot.id, { enabled })} value={bot.enabled} />
          </View>
          <Pressable
            accessibilityRole="button"
            className="py-4"
            disabled={isRunning}
            onPress={() => void runBotNow(bot.id, true)}
          >
            <Text className={isRunning ? 'text-base text-muted' : 'text-base text-foreground'}>
              {isRunning ? 'Working…' : 'Run now'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View className="gap-2">
        <Pressable
          accessibilityRole="button"
          className="items-center rounded-full border border-border py-3.5"
          disabled={sharing}
          onPress={() => void share()}
        >
          <Text className="text-base font-medium text-foreground">{sharing ? 'Sharing…' : `Share ${bot.name}`}</Text>
        </Pressable>
        <Text className="text-center text-sm leading-5 text-muted">
          Shares its setup, role, skills and routines. Its memory of you and your chats stay on this phone.
        </Text>
        {shareError ? <Text className="text-center text-sm text-red-600 dark:text-red-400">{shareError}</Text> : null}
      </View>

      <Pressable
        accessibilityRole="button"
        className="items-center rounded-full border border-border py-3.5"
        onPress={() =>
          Alert.alert(`Delete ${bot.name}?`, 'The bot and its whole conversation are removed from this phone.', [
            { style: 'cancel', text: 'Cancel' },
            {
              onPress: () => {
                router.dismissTo('/')
                removeBot(bot.id)
              },
              style: 'destructive',
              text: 'Delete',
            },
          ])
        }
      >
        <Text className="text-base font-medium text-red-600 dark:text-red-400">Delete bot</Text>
      </Pressable>
    </ScrollView>
  )
}
