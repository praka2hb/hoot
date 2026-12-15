import { Pressable, View } from 'react-native'

import { Text, TextInput } from '@/features/shell/ui/text'
import { useTheme } from '@/features/shell/data-access/use-theme'
import {
  AVATAR_COLORS,
  AVATAR_COLOR_NAMES,
  AVATAR_SHAPES,
  type BotAvatar,
} from '@/features/swarm/data-access/swarm-types'
import { EXPRESSIONS } from '@/features/swarm/ui/avatar-faces'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'

/** Picture, name and (optionally) title editor shared by the create and profile screens. */
export function SwarmUiIdentityForm({
  avatar,
  label,
  name,
  onAvatar,
  onLabel,
  onName,
}: {
  avatar: BotAvatar
  label?: string
  name: string
  onAvatar(avatar: BotAvatar): void
  onLabel?(label: string): void
  onName(name: string): void
}) {
  const { mutedColor } = useTheme()

  return (
    <View className="gap-6">
      <View className="items-center py-2">
        <SwarmUiAvatar avatar={avatar} float size={176} />
      </View>

      <View className="gap-3">
        <TextInput
          accessibilityLabel="Bot name"
          className="rounded-2xl border border-border bg-surface px-4 py-3.5 text-lg text-foreground"
          maxLength={32}
          onChangeText={onName}
          placeholder="Name"
          placeholderTextColor={mutedColor}
          value={name}
        />
        {onLabel ? (
          <TextInput
            accessibilityLabel="Bot title"
            className="rounded-2xl border border-border bg-surface px-4 py-3.5 text-base text-foreground"
            maxLength={40}
            onChangeText={onLabel}
            placeholder="Title (optional)"
            placeholderTextColor={mutedColor}
            value={label}
          />
        ) : null}
      </View>

      <SwarmUiAppearancePicker avatar={avatar} onAvatar={onAvatar} />
    </View>
  )
}

export function SwarmUiAppearancePicker({
  avatar,
  onAvatar,
}: {
  avatar: BotAvatar
  onAvatar(avatar: BotAvatar): void
}) {
  const selected = avatar.color.toUpperCase()
  const colors = AVATAR_COLORS.includes(selected) ? AVATAR_COLORS : [selected, ...AVATAR_COLORS]
  return (
    <View className="gap-5">
      <View className="gap-2">
        <Text className="text-sm font-semibold text-foreground">Expression</Text>
        <View className="flex-row flex-wrap gap-1">
          {AVATAR_SHAPES.map((shape) => (
            <Pressable
              accessibilityLabel={EXPRESSIONS[shape].label}
              accessibilityRole="button"
              accessibilityState={{ selected: shape === avatar.shape }}
              className={shape === avatar.shape ? 'rounded-2xl bg-default p-1' : 'rounded-2xl p-1'}
              key={shape}
              onPress={() => onAvatar({ ...avatar, shape })}
            >
              <SwarmUiAvatar avatar={{ color: avatar.color, shape }} size={40} still />
            </Pressable>
          ))}
        </View>
      </View>
      <View className="gap-1">
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-semibold text-foreground">Avatar color</Text>
          <Text className="text-sm text-muted">{AVATAR_COLOR_NAMES[selected] ?? selected}</Text>
        </View>
        <View className="flex-row flex-wrap">
          {colors.map((color) => (
            <Pressable
              accessibilityLabel={AVATAR_COLOR_NAMES[color] ?? color}
              accessibilityRole="button"
              accessibilityState={{ selected: color === selected }}
              className="items-center justify-center"
              style={{ height: 48, minWidth: 48, width: '19.8%' }}
              key={color}
              onPress={() => onAvatar({ ...avatar, color })}
            >
              <View
                className={
                  color === selected
                    ? 'rounded-full border-2 border-foreground p-0.5'
                    : 'rounded-full border-2 border-transparent p-0.5'
                }
              >
                <View className="h-7 w-7 rounded-full" style={{ backgroundColor: color }} />
              </View>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  )
}
