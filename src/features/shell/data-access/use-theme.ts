import * as NavigationBar from 'expo-navigation-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { Platform } from 'react-native'
import { Uniwind, useUniwind } from 'uniwind'

export type Theme = 'dark' | 'light' | 'system'
export type ThemeOption = { label: string; name: Theme }

const BG_DARK = '#070707'
const BG_LIGHT = '#F6F6F3'
const FG_DARK = '#FAFAFA'
const FG_LIGHT = '#0A0A0A'
const MUTED_DARK = '#A3A3A3'
const MUTED_LIGHT = '#6B7280'

const themes: ThemeOption[] = [
  { label: 'Dark', name: 'dark' },
  { label: 'Light', name: 'light' },
  { label: 'System', name: 'system' },
]

export interface UseThemeResult {
  activeTheme: Theme
  backgroundColor: string
  foregroundColor: string
  /** Translucent card surface that lets the colour aura behind it show through. */
  glass: { backgroundColor: string; borderColor: string; borderWidth: number }
  iconColor: { default: string; selected: string }
  indicatorColor: string
  isDark: boolean
  isLight: boolean
  mutedColor: string
  navigationHeaderOptions: {
    headerShadowVisible: false
    headerStyle: { backgroundColor: string }
    headerTitleAlign: 'left'
    headerTintColor: string
    headerTitleStyle: { color: string; fontFamily: string; fontWeight: '600' }
  }
  theme: 'dark' | 'light'
  themes: ThemeOption[]
  tintColor: string
}

export function setTheme(theme: Theme) {
  Uniwind.setTheme(theme)
}

export function useTheme(): UseThemeResult {
  const { hasAdaptiveThemes, theme } = useUniwind()
  const isDark = theme === 'dark'
  const isLight = theme === 'light'
  const backgroundColor = isLight ? BG_LIGHT : BG_DARK
  const foregroundColor = isLight ? FG_LIGHT : FG_DARK
  const mutedColor = isLight ? MUTED_LIGHT : MUTED_DARK

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(backgroundColor).catch(() => undefined)
    // Android's own back/home buttons follow the app theme, not the phone's. The style names the
    // colour of the buttons themselves: light buttons on a dark app, dark buttons on a light one.
    if (Platform.OS === 'android') {
      NavigationBar.setStyle(isDark ? 'light' : 'dark')
    }
  }, [backgroundColor, isDark])

  return {
    activeTheme: hasAdaptiveThemes ? 'system' : theme,
    backgroundColor,
    foregroundColor,
    glass: isLight
      ? { backgroundColor: '#FFFFFF', borderColor: 'rgba(0,0,0,0.05)', borderWidth: 1 }
      : { backgroundColor: 'rgba(255,255,255,0.055)', borderColor: 'rgba(255,255,255,0.09)', borderWidth: 1 },
    iconColor: { default: mutedColor, selected: foregroundColor },
    indicatorColor: isLight ? '#ECECE8' : '#1F1F1F',
    isDark,
    isLight,
    mutedColor,
    navigationHeaderOptions: {
      headerShadowVisible: false,
      headerStyle: { backgroundColor },
      headerTitleAlign: 'left',
      headerTintColor: foregroundColor,
      headerTitleStyle: { color: foregroundColor, fontFamily: 'Urbanist', fontWeight: '600' },
    },
    theme,
    themes,
    tintColor: foregroundColor,
  }
}
