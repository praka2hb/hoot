import Ionicons from '@expo/vector-icons/Ionicons'
import { ScrollView, View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { BOT_KINDS, JOB_AVATARS, type BotKind } from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'

type Job = Exclude<BotKind, 'unassigned'>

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
        const kind = meta.kind as Job
        return (
          <ShellUiPress
            accessibilityLabel={`New ${meta.label}`}
            accessibilityRole="button"
            className="items-center gap-2"
            key={meta.kind}
            onPress={() => onPick(meta.kind as Job)}
          >
            <SwarmUiAvatar avatar={JOB_AVATARS[kind]} size={SIZE} still />
            <Text className="text-xs font-medium text-muted">{kind[0].toUpperCase() + kind.slice(1)}</Text>
          </ShellUiPress>
        )
      })}
    </ScrollView>
  )
}
