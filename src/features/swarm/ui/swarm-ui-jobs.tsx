import Ionicons from '@expo/vector-icons/Ionicons'
import { ScrollView, View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { BOT_KINDS, type BotAvatar, type BotKind } from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'

type Job = Exclude<BotKind, 'unassigned'>

const LOOKS: Record<Job, { avatar: BotAvatar; name: string }> = {
  basis: { avatar: { color: '#3B82F6', shape: 'squircle' }, name: 'Basis' },
  custom: { avatar: { color: '#EC4899', shape: 'triangle' }, name: 'Custom' },
  guardian: { avatar: { color: '#14B8A6', shape: 'diamond' }, name: 'Guardian' },
  roaster: { avatar: { color: '#F97316', shape: 'star' }, name: 'Roaster' },
  scout: { avatar: { color: '#22C55E', shape: 'circle' }, name: 'Scout' },
  stalker: { avatar: { color: '#8B5CF6', shape: 'hexagon' }, name: 'Stalker' },
}

/** Diameter of each bot in the row. */
const SIZE = 64

/** Story-style row of bots to add: a blank one first, then one per job the swarm lacks. */
export function SwarmUiJobs({
  onNew,
  onPick,
  taken,
}: {
  onNew: () => void
  onPick: (kind: Job) => void
  taken: BotKind[]
}) {
  const { foregroundColor, glass } = useTheme()
  const jobs = BOT_KINDS.filter((meta) => !taken.includes(meta.kind))

  return (
    <ScrollView contentContainerClassName="gap-4 px-5" horizontal showsHorizontalScrollIndicator={false}>
      <ShellUiPress
        accessibilityLabel="New bot"
        accessibilityRole="button"
        className="items-center gap-2"
        onPress={onNew}
      >
        <View className="items-center justify-center rounded-full" style={[glass, { height: SIZE, width: SIZE }]}>
          <Ionicons color={foregroundColor} name="add" size={24} />
        </View>
        <Text className="text-xs font-medium text-foreground">New</Text>
      </ShellUiPress>

      {jobs.map((meta) => {
        const look = LOOKS[meta.kind as Job]
        return (
          <ShellUiPress
            accessibilityLabel={`New ${meta.label}`}
            accessibilityRole="button"
            className="items-center gap-2"
            key={meta.kind}
            onPress={() => onPick(meta.kind as Job)}
          >
            <SwarmUiAvatar avatar={look.avatar} size={SIZE} still />
            <Text className="text-xs font-medium text-muted">{look.name}</Text>
          </ShellUiPress>
        )
      })}
    </ScrollView>
  )
}
