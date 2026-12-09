import { BlurTargetView } from 'expo-blur'
import { useFocusEffect } from 'expo-router'
import { atom } from 'nanostores'
import { useCallback, useRef, type ComponentRef, type PropsWithChildren, type RefObject } from 'react'
import type { View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'

type ViewRef = ComponentRef<typeof View>

/** The screen currently behind the tab bar, which the bar blurs as its backdrop. */
export const $blurTarget = atom<RefObject<ViewRef | null> | null>(null)

/**
 * Root view for a tab screen. Android can only blur a view it has been pointed at, so each tab
 * screen wraps itself in this and hands itself to the tab bar while it is the one on show.
 */
export function ShellUiBlurScreen({ children }: PropsWithChildren) {
  const ref = useRef<ViewRef | null>(null)
  const { backgroundColor } = useTheme()

  useFocusEffect(
    useCallback(() => {
      $blurTarget.set(ref)
    }, []),
  )

  return (
    <BlurTargetView ref={ref} style={{ backgroundColor, flex: 1 }}>
      {children}
    </BlurTargetView>
  )
}
