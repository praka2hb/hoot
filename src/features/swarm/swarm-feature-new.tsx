import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text, TextInput } from '@/features/shell/ui/text'
import { ShellUiAura } from '@/features/shell/ui/shell-ui-aura'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'

import { designBot, type BotDesign } from '@/features/swarm/data-access/chat-agent'
import { PERSONAS } from '@/features/swarm/data-access/persona'
import { readShareCode } from '@/features/swarm/data-access/share'
import { API_URL, createBot, randomAvatar } from '@/features/swarm/data-access/swarm-store'
import {
  JOB_AVATARS,
  getKindMeta,
  SKILLS,
  type BotAvatar,
  type BotKind,
  type SkillId,
} from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'
import { SwarmUiAppearancePicker, SwarmUiIdentityForm } from '@/features/swarm/ui/swarm-ui-identity-form'

/** Preset role and focused skills so job shortcuts use the live AI agent cleanly across Solana. */
const PRESET_SETUP: Record<Exclude<BotKind, 'unassigned'>, { role: string; skills: SkillId[] }> = {
  basis: {
    role: 'Track tokenized stocks on Solana. Compare on-chain prices, 24h moves, liquidity and volume, and flag meaningful gaps.',
    skills: ['stocks', 'research', 'trading'],
  },
  custom: {
    role: 'Answer Solana research questions with live data and propose background routines whenever the user asks for ongoing monitoring.',
    skills: [],
  },
  guardian: {
    role: 'Guard the user’s Solana holdings. Check balances, concentration, KOL positioning and recent moves, and offer drift or token watches when asked to monitor.',
    skills: ['wallets', 'research', 'traders', 'trading'],
  },
  roaster: {
    role: 'Audit and roast Solana tokens for rug risk. Always check mint authority, freeze authority, honeypot status, top-10 holder share, whale wallets, dev holding and liquidity, then give a clear risk verdict.',
    skills: ['research', 'wallets', 'trading'],
  },
  scout: {
    role: 'Scout new and trending Solana pools with real liquidity and volume. If strict filters return nothing, widen and report the best live candidates right now, noting holder/authority risks and KOL sentiment, and offer a launch-watch routine for ongoing alerts.',
    skills: ['launches', 'research', 'traders', 'trading'],
  },
  stalker: {
    role: 'Follow Solana whale wallets and top KOL traders. Inspect live swaps, transfers, holdings, top KOL open positions and X calls, and propose a wallet trade or SOL move watch when the user wants ongoing alerts.',
    skills: ['wallets', 'traders', 'research', 'trading'],
  },
}

/** The first message suggested for a bot created from a job shortcut. */
export const STARTERS: Record<Exclude<BotKind, 'unassigned'>, string> = {
  basis: 'Watch tokenized stock wrappers on Solana and alert at a 1.5% premium or discount',
  custom: 'Watch every new stock-paired meme and tell me only the ones with real volume in the first hour',
  guardian: 'Guard my holdings and alert at a 10% move',
  roaster: 'Roast ',
  scout: 'Scout new pools with real liquidity, real volume and clean holders',
  stalker: 'Watch wallet ',
}

const EXAMPLES = [
  'A risk officer that checks any token I send for rug signs before I buy',
  'Tracks what the best traders are long and short on SOL and BTC, and why',
  'Finds new cat-themed coins with real volume and tells me which look clean',
]

export function SwarmFeatureNew() {
  const { kind } = useLocalSearchParams<{ kind?: Exclude<BotKind, 'unassigned'> }>()
  const router = useRouter()
  const { glass, mutedColor } = useTheme()
  // A job shortcut from the home screen goes straight to the manual setup.
  const [manual, setManual] = useState(Boolean(kind))
  const [shareInput, setShareInput] = useState('')

  function openShared() {
    const code = readShareCode(shareInput)
    if (code) {
      router.push({ params: { code }, pathname: '/import/[code]' })
    }
  }
  const [name, setName] = useState(kind ? getKindMeta(kind).label : '')
  const [avatar, setAvatar] = useState<BotAvatar>(() => (kind && JOB_AVATARS[kind]) || randomAvatar())
  const [description, setDescription] = useState('')
  const [design, setDesign] = useState<BotDesign | null>(null)
  const [designing, setDesigning] = useState(false)
  const [error, setError] = useState('')

  function createManual() {
    const preset = kind ? PRESET_SETUP[kind] : undefined
    const bot = createBot({
      avatar,
      label: kind ? getKindMeta(kind).label : '',
      name,
      role: preset?.role,
      skills: preset?.skills,
    })
    router.replace({ params: { draft: kind ? STARTERS[kind] : undefined, id: bot.id }, pathname: '/bot/[id]' })
  }

  async function runDesign() {
    if (description.trim().length < 8 || designing) {
      return
    }
    haptic()
    setDesigning(true)
    setError('')
    const result = await designBot(API_URL, description.trim())
    setDesigning(false)
    if ('error' in result) {
      setError(result.error)
    } else {
      setDesign(result)
    }
  }

  function createDesigned(chosen: BotDesign) {
    haptic()
    const bot = createBot({
      avatar: chosen.avatar,
      label: chosen.label,
      name: chosen.name,
      persona: chosen.persona,
      role: chosen.role,
      skills: chosen.skills,
      starters: chosen.starters,
    })
    // A background job is offered as the first message, so the user sees and sends it.
    router.replace({ params: { draft: chosen.watch ?? undefined, id: bot.id }, pathname: '/bot/[id]' })
  }

  if (manual) {
    return (
      <KeyboardAvoidingView behavior="padding" className="flex-1 bg-background">
        <ShellUiAura colors={[avatar.color]} height={360} />
        <ScrollView contentContainerClassName="gap-8 px-6 py-6" keyboardShouldPersistTaps="handled">
          <SwarmUiIdentityForm avatar={avatar} name={name} onAvatar={setAvatar} onName={setName} />
          <ShellUiPress
            accessibilityRole="button"
            className="items-center rounded-full bg-accent py-4"
            onPress={createManual}
          >
            <Text className="text-base font-semibold text-accent-foreground">Create bot</Text>
          </ShellUiPress>
          {kind ? null : (
            <Pressable accessibilityRole="button" className="items-center py-2" onPress={() => setManual(false)}>
              <Text className="text-sm text-muted">Describe it instead</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    )
  }

  const canDesign = description.trim().length >= 8 && !designing

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-background">
      <ShellUiAura colors={[design?.avatar.color ?? avatar.color]} height={360} />
      <ScrollView contentContainerClassName="gap-6 px-6 py-6" keyboardShouldPersistTaps="handled">
        {design ? (
          <View className="gap-5">
            <View className="items-center gap-3 py-2">
              <SwarmUiAvatar avatar={design.avatar} float size={140} />
              <Text className="text-2xl font-semibold text-foreground">{design.name}</Text>
              {design.label ? <Text className="text-center text-base text-muted">{design.label}</Text> : null}
            </View>

            <SwarmUiAppearancePicker avatar={design.avatar} onAvatar={(avatar) => setDesign({ ...design, avatar })} />

            <View className="gap-2 rounded-[26px] border border-border bg-surface p-4">
              <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Role</Text>
              <Text className="text-base leading-6 text-foreground">{design.role}</Text>
              <Text className="text-sm text-muted">
                {PERSONAS.find((persona) => persona.id === design.persona)?.label ?? design.persona} voice
              </Text>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Skills</Text>
              <View className="flex-row flex-wrap gap-2">
                {(design.skills.length ? SKILLS.filter((skill) => design.skills.includes(skill.id)) : SKILLS).map(
                  (skill) => (
                    <View className="rounded-full px-3.5 py-2" key={skill.id} style={glass}>
                      <Text className="text-sm text-foreground">{skill.label}</Text>
                    </View>
                  ),
                )}
              </View>
            </View>

            {design.watch ? (
              <View className="gap-1 rounded-[26px] border border-border bg-surface p-4">
                <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Background job</Text>
                <Text className="text-base leading-6 text-foreground">{design.watch}</Text>
                <Text className="text-sm text-muted">Ready to send as its first message.</Text>
              </View>
            ) : null}

            {design.starters.length ? (
              <View className="gap-2">
                <Text className="text-xs font-semibold uppercase tracking-wider text-muted">Ask it</Text>
                {design.starters.map((starter) => (
                  <Text className="text-base text-foreground" key={starter}>
                    “{starter}”
                  </Text>
                ))}
              </View>
            ) : null}

            <ShellUiPress
              accessibilityRole="button"
              className="items-center rounded-full bg-accent py-4"
              onPress={() => createDesigned(design)}
            >
              <Text className="text-base font-semibold text-accent-foreground">Create {design.name}</Text>
            </ShellUiPress>
            <Pressable accessibilityRole="button" className="items-center py-2" onPress={() => setDesign(null)}>
              <Text className="text-sm text-muted">Change the description</Text>
            </Pressable>
          </View>
        ) : (
          <View className="gap-5">
            <View className="gap-1 pt-2">
              <Text className="text-2xl font-semibold text-foreground">What should it do?</Text>
              <Text className="text-base leading-6 text-muted">
                Describe the bot in your own words. Hoot gives it a role, the right data and a memory.
              </Text>
            </View>
            <TextInput
              accessibilityLabel="Describe your bot"
              autoFocus
              className="min-h-32 rounded-[22px] border border-border bg-surface px-4 py-3.5 text-base leading-6 text-foreground"
              maxLength={500}
              multiline
              onChangeText={setDescription}
              placeholder="A bot that…"
              placeholderTextColor={mutedColor}
              textAlignVertical="top"
              value={description}
            />
            <View className="gap-2">
              {EXAMPLES.map((example) => (
                <ShellUiPress
                  accessibilityRole="button"
                  className="rounded-[18px] px-4 py-3"
                  key={example}
                  onPress={() => setDescription(example)}
                  style={glass}
                >
                  <Text className="text-sm leading-5 text-foreground">{example}</Text>
                </ShellUiPress>
              ))}
            </View>
            {error ? <Text className="text-sm text-red-600 dark:text-red-400">{error}</Text> : null}
            <ShellUiPress
              accessibilityRole="button"
              accessibilityState={{ busy: designing, disabled: !canDesign }}
              className={
                canDesign
                  ? 'flex-row items-center justify-center gap-2 rounded-full bg-accent py-4'
                  : 'flex-row items-center justify-center gap-2 rounded-full bg-default py-4'
              }
              disabled={!canDesign}
              onPress={() => void runDesign()}
            >
              {designing ? <ActivityIndicator color={mutedColor} size="small" /> : null}
              <Text
                className={
                  canDesign ? 'text-base font-semibold text-accent-foreground' : 'text-base font-semibold text-muted'
                }
              >
                {designing ? 'Designing' : 'Design my bot'}
              </Text>
            </ShellUiPress>
            <Pressable accessibilityRole="button" className="items-center py-2" onPress={() => setManual(true)}>
              <Text className="text-sm text-muted">Or set it up yourself</Text>
            </Pressable>
            <View className="flex-row items-center gap-2 rounded-full border border-border px-4">
              <TextInput
                accessibilityLabel="Share code"
                autoCapitalize="characters"
                autoCorrect={false}
                className="flex-1 py-3 text-base text-foreground"
                onChangeText={setShareInput}
                onSubmitEditing={openShared}
                placeholder="Have a share code?"
                placeholderTextColor={mutedColor}
                returnKeyType="go"
                value={shareInput}
              />
              {readShareCode(shareInput) ? (
                <Pressable accessibilityRole="button" hitSlop={8} onPress={openShared}>
                  <Text className="text-base font-semibold text-foreground">Open</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
