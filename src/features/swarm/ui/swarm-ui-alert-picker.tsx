// Setting a price alert by hand, not by conversation: drag the line on the chart, pull the slider, or tap a preset,
// then one button turns the alert on. The bot is not asked "which level?" and nothing has to be typed.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useContext, useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { fmtPrice } from '@/features/swarm/data-access/format'
import { turnOnRoutine } from '@/features/swarm/data-access/swarm-engine'
import type { BotRoutine } from '@/features/swarm/data-access/swarm-types'
import { BLUE, BLUE_BG, PickerHeader, pickerFrame, UP } from '@/features/swarm/ui/swarm-ui-picker-parts'
import { PriceLevelControl, usePriceLevel } from '@/features/swarm/ui/swarm-ui-price-level'
import { revealInThread, ThreadBot, type ThreadView } from '@/features/swarm/ui/swarm-ui-thread'

export function SwarmUiAlertPicker({
  flush = false,
  level: proposed,
  mint,
  onClose,
  onDragChange,
  onSet,
  pool,
  priceUsd,
  startBelow = false,
  suggestions,
  symbol,
}: {
  /** Drops the side padding and top rule, for a picker placed inside a card body that already has its own. */
  flush?: boolean
  /** The level to start on, when the bot already proposed one. */
  level?: number
  mint: string
  onClose: () => void
  /** Told while a finger drags the line on the chart, so the thread can stop scrolling under it. */
  onDragChange?: (dragging: boolean) => void
  /** Told once the alert is on, with its title ("JUP above $0.20"). */
  onSet?: (title: string) => void
  pool?: string
  /** The price the card already shows, so the picker has a level on its first frame. */
  priceUsd?: number
  /** Start under the current price, for "alert me if it drops". */
  startBelow?: boolean
  /** Levels the bot offered when it asked which one to use. */
  suggestions?: number[]
  symbol: string
}) {
  const botId = useContext(ThreadBot)
  const { isDark } = useTheme()
  const box = useRef<ThreadView>(null)
  const [done, setDone] = useState<string | null>(null)
  const control = usePriceLevel({ level: proposed, mint, pool, priceUsd, startBelow, suggestions, symbol })
  const { above, level, name, now } = control
  const frame = pickerFrame(flush)

  useEffect(() => {
    revealInThread(box.current)
  }, [])

  function setAlert() {
    if (!botId || !now || !level) return
    haptic()
    const direction = above ? 'above' : 'below'
    const routine: BotRoutine = {
      enabled: true,
      id: `price-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      spec: { direction, mint, price: level, symbol: name.slice(0, 16), type: 'price' },
      title: `${name} ${direction} ${fmtPrice(level)}`,
    }
    if (turnOnRoutine(botId, routine)) {
      setDone(routine.title)
      onSet?.(routine.title)
    }
  }

  if (done) {
    return (
      <View className={frame.className} ref={box} style={frame.style}>
        <View className="flex-row items-center gap-2">
          <Ionicons color={UP} name="checkmark-circle" size={20} />
          <Text className="text-[15px] font-extrabold text-foreground">Alert on</Text>
        </View>
        <Text className="text-xs leading-4 text-muted">
          You get a push when {done}. It keeps watching while the app is closed, and you can turn it off from this
          bot&apos;s profile.
        </Text>
        <Pressable
          accessibilityRole="button"
          className="h-11 items-center justify-center rounded-full bg-surface"
          onPress={onClose}
        >
          <Text className="text-sm font-bold text-foreground">Done</Text>
        </Pressable>
      </View>
    )
  }

  return (
    <View className={frame.className} ref={box} style={frame.style}>
      <PickerHeader
        closeLabel="Close alert"
        icon="notifications"
        onClose={onClose}
        tint={BLUE}
        tintBg={BLUE_BG}
        title={`Alert for ${name}`}
      />

      <PriceLevelControl
        caption={`Tell me when it goes ${above ? 'above' : 'below'}`}
        control={control}
        noun="alert"
        onDragChange={onDragChange}
      />

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !now || !botId }}
        className="h-11 flex-row items-center justify-center gap-1.5 rounded-full bg-accent"
        disabled={!now || !botId}
        onPress={setAlert}
        style={{ opacity: !now || !botId ? 0.5 : 1 }}
      >
        <Ionicons color={isDark ? '#000' : '#fff'} name="notifications" size={14} />
        <Text className="text-sm font-bold text-accent-foreground">
          {now ? `Alert me ${above ? 'above' : 'below'} ${fmtPrice(level)}` : 'Loading price…'}
        </Text>
      </Pressable>
    </View>
  )
}
