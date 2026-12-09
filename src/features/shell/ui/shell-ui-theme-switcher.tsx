import Ionicons from '@expo/vector-icons/Ionicons'
import type { ComponentProps } from 'react'
import { Pressable, View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import type { Theme } from '@/features/shell/data-access/use-theme'
import { setTheme, useTheme } from '@/features/shell/data-access/use-theme'

type ThemeIcon = ComponentProps<typeof Ionicons>['name']

const themeIcons: Record<Theme, ThemeIcon> = {
  dark: 'moon-outline',
  light: 'sunny-outline',
  system: 'phone-portrait-outline',
}

/** Segmented control for the app theme: the chosen segment is a solid pill inside a glass track. */
export function ShellUiThemeSwitcher() {
  const { activeTheme, backgroundColor, glass, mutedColor, themes } = useTheme()

  return (
    <View className="flex-row rounded-full p-1" style={glass}>
      {themes.map((theme) => {
        const isSelected = activeTheme === theme.name
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            className={
              isSelected
                ? 'flex-1 flex-row items-center justify-center gap-2 rounded-full bg-accent py-3'
                : 'flex-1 flex-row items-center justify-center gap-2 rounded-full py-3'
            }
            key={theme.name}
            onPress={() => setTheme(theme.name)}
          >
            <Ionicons color={isSelected ? backgroundColor : mutedColor} name={themeIcons[theme.name]} size={16} />
            <Text
              className={isSelected ? 'text-sm font-semibold text-accent-foreground' : 'text-sm font-medium text-muted'}
            >
              {theme.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
