// The pieces every in-chat picker is built from: the frame, a header with a close button, a row of preset chips
// and the track of a slider. Each picker brings its own graph and its own gestures.

import Ionicons from '@expo/vector-icons/Ionicons'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { TOKEN_HAIRLINE } from '@/features/swarm/ui/swarm-ui-token-detail'

export const UP = '#22C55E'
export const UP_BG = 'rgba(34, 197, 94, 0.14)'
export const DOWN = '#F45B5B'
export const DOWN_BG = 'rgba(244, 91, 91, 0.14)'
export const BLUE = '#3B82F6'
export const BLUE_BG = 'rgba(59, 130, 246, 0.14)'
/** A quiet fill for chips that reads as tappable on a glass card, where the surface colour disappears. */
export const FILL = 'rgba(128, 128, 128, 0.16)'
export const THUMB = 26
export const TRACK = 6

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

/**
 * The outer spacing of a picker. `flush` drops the side padding and top rule, for a picker placed inside a card
 * body that already has its own.
 */
export function pickerFrame(flush: boolean) {
  return {
    className: flush ? 'gap-3 pt-1' : 'gap-3 px-4 pb-4 pt-3.5',
    style: flush ? undefined : { borderTopColor: TOKEN_HAIRLINE, borderTopWidth: 1 },
  }
}

export function PickerHeader({
  closeLabel,
  icon,
  onClose,
  right,
  tint,
  tintBg,
  title,
}: {
  closeLabel: string
  icon: keyof typeof Ionicons.glyphMap
  onClose: () => void
  /** Sits between the title and the close button: a way to switch to a sibling control. */
  right?: ReactNode
  tint: string
  tintBg: string
  title: string
}) {
  const { foregroundColor } = useTheme()
  return (
    <View className="flex-row items-center justify-between gap-2">
      <View className="flex-1 flex-row items-center gap-2">
        <View className="h-7 w-7 items-center justify-center rounded-full" style={{ backgroundColor: tintBg }}>
          <Ionicons color={tint} name={icon} size={14} />
        </View>
        <Text className="flex-shrink text-[15px] font-extrabold text-foreground" numberOfLines={1}>
          {title}
        </Text>
      </View>
      {right}
      <Pressable
        accessibilityLabel={closeLabel}
        accessibilityRole="button"
        className="h-7 w-7 items-center justify-center rounded-full bg-surface"
        hitSlop={8}
        onPress={() => {
          haptic()
          onClose()
        }}
      >
        <Ionicons color={foregroundColor} name="close" size={15} />
      </Pressable>
    </View>
  )
}

/** A small pill in a picker's header that swaps it for a sibling: "Limit" on a swap, "Market" on a limit order. */
function PickerSwitch({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      className="rounded-full px-3 py-1"
      hitSlop={6}
      onPress={() => {
        haptic()
        onPress()
      }}
      style={{ backgroundColor: FILL }}
    >
      <Text className="text-[11px] font-bold text-foreground">{label}</Text>
    </Pressable>
  )
}

/** The three ways to buy a token from a card: now, at a price, or a little at a time. */
export type BuyMode = 'dca' | 'limit' | 'market'
const BUY_MODES: { id: BuyMode; label: string }[] = [
  { id: 'market', label: 'Market' },
  { id: 'limit', label: 'Limit' },
  { id: 'dca', label: 'DCA' },
]

/** In a buy ticket's header: the other two ways to buy, each one tap away. */
export function BuySwitches({ current, onSwitch }: { current: BuyMode; onSwitch: (mode: BuyMode) => void }) {
  return (
    <View className="flex-row gap-1.5">
      {BUY_MODES.filter((mode) => mode.id !== current).map((mode) => (
        <PickerSwitch key={mode.id} label={mode.label} onPress={() => onSwitch(mode.id)} />
      ))}
    </View>
  )
}

export interface PickerChip {
  active: boolean
  label: string
  onPress: () => void
}

/** Presets in one row, equal widths. The chosen one fills with the accent colour. */
export function PickerChips({ chips }: { chips: PickerChip[] }) {
  return (
    <View className="flex-row gap-1.5">
      {chips.map((chip) => (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: chip.active }}
          className={
            chip.active ? 'flex-1 items-center rounded-full bg-accent py-2' : 'flex-1 items-center rounded-full py-2'
          }
          key={chip.label}
          onPress={() => {
            haptic()
            chip.onPress()
          }}
          style={chip.active ? undefined : { backgroundColor: FILL }}
        >
          <Text
            className={
              chip.active
                ? 'font-mono text-[11px] font-bold text-accent-foreground'
                : 'font-mono text-[11px] font-semibold text-foreground'
            }
            numberOfLines={1}
          >
            {chip.label}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}

/**
 * What a slider looks like: the track, the filled stretch from `origin` to the thumb, and the thumb. The picker
 * that uses it wraps it in its own gesture and tells it where the thumb is, from 0 to 1.
 */
export function SliderTrack({
  origin = 0,
  t,
  tone,
  width,
}: {
  /** Where the fill starts, 0 to 1: the left end, or the middle for a slider that goes both ways. */
  origin?: number
  t: number
  tone: string
  width: number
}) {
  const { foregroundColor, mutedColor } = useTheme()
  return (
    <>
      <View className="rounded-full" style={{ backgroundColor: 'rgba(128, 128, 128, 0.28)', height: TRACK }} />
      <View
        className="absolute rounded-full"
        style={{
          backgroundColor: tone,
          height: TRACK,
          left: Math.min(origin, t) * width,
          width: Math.abs(t - origin) * width,
        }}
      />
      {origin > 0 ? (
        <View
          className="absolute rounded-full"
          style={{ backgroundColor: mutedColor, height: 12, left: width * origin - 1, width: 2 }}
        />
      ) : null}
      <View
        className="absolute items-center justify-center rounded-full"
        style={{
          backgroundColor: foregroundColor,
          borderColor: tone,
          borderWidth: 3,
          height: THUMB,
          left: clamp(t * width - THUMB / 2, 0, Math.max(0, width - THUMB)),
          width: THUMB,
        }}
      />
    </>
  )
}

/** The three small labels under a slider: its two ends and what sits between them. */
export function SliderLabels({ labels }: { labels: [string, string, string] }) {
  return (
    <View className="flex-row justify-between" style={{ marginTop: -8 }}>
      {labels.map((label, index) => (
        <Text className="font-mono text-[10px] text-muted" key={`${index}-${label}`}>
          {label}
        </Text>
      ))}
    </View>
  )
}
