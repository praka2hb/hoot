import { ScrollView, View } from 'react-native'
import type { PropsWithChildren } from 'react'
import { cn } from 'heroui-native/utils'

import { ShellUiAura } from '@/features/shell/ui/shell-ui-aura'

type ShellUiPageProps = PropsWithChildren<{
  centered?: boolean
  contentClassName?: string
  contentContainerClassName?: string
}>

export function ShellUiPage({ centered, contentClassName, contentContainerClassName, children }: ShellUiPageProps) {
  return (
    <View className="flex-1 bg-background">
      <ShellUiAura height={340} />
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ flexGrow: 1 }}
        contentContainerClassName={cn(
          'gap-6 px-4 pb-10 pt-3',
          {
            'flex-grow justify-center ': centered,
          },
          contentContainerClassName,
        )}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        <View className={cn('gap-4', contentClassName)}>{children}</View>
      </ScrollView>
    </View>
  )
}
