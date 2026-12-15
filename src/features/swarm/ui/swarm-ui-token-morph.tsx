// In a chat thread a token never opens another screen. Its card unfolds, where it sits, into the token page
// (chart, order flow, audit, holders, trades), and folds back when tapped again. One card is open at a time.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import * as Linking from 'expo-linking'
import { atom } from 'nanostores'
import { type ComponentRef, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { type LayoutChangeEvent, Pressable, View } from 'react-native'
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { fmtAmount, fmtUsd } from '@/features/swarm/data-access/format'
import { SwarmUiAlertPicker } from '@/features/swarm/ui/swarm-ui-alert-picker'
import { SwarmUiDcaTicket } from '@/features/swarm/ui/swarm-ui-dca-ticket'
import { SwarmUiLimitTicket } from '@/features/swarm/ui/swarm-ui-limit-ticket'
import type { BuyMode } from '@/features/swarm/ui/swarm-ui-picker-parts'
import { type SwapIntent, SwarmUiSwapTicket } from '@/features/swarm/ui/swarm-ui-swap-ticket'
import { SwarmUiTokenDetail, TOKEN_HAIRLINE, useTokenPage } from '@/features/swarm/ui/swarm-ui-token-detail'

export interface MorphToken {
  mint: string
  symbol: string
  pool?: string
  /** The price the card shows, so a tool opened from it has a number on its first frame. */
  priceUsd?: number
}

/** The task-specific control an open card can hold: a swap, limit-buy or DCA ticket, or a price-alert picker. */
type Tool = { type: 'swap'; intent: SwapIntent } | { type: 'limit' } | { type: 'dca' } | { type: 'alert' }
interface OpenView {
  /** Whether the token page (chart, audit, holders) is showing. */
  page: boolean
  tool: Tool | null
}

export type ViewRef = ComponentRef<typeof View>

/** Told when a card starts unfolding, with the card's own view so the thread can bring it to the top. */
export type TokenOpenHandler = (token: MorphToken, anchor: ViewRef | null) => void

/** The card that is unfolded right now, if any. The thread reads it to know when no token page is open. */
export const $openKey = atom<string | null>(null)
/** What the open card shows: the token page, a tool by itself, or the page with a tool under it. */
const $openView = atom<OpenView>({ page: true, tool: null })
/** A mint whose card should arrive already unfolded: the "Chart" shortcut for a pasted address. */
export const $autoOpenMint = atom<string | null>(null)
/** True while a finger drags across a chart in the thread, so the thread stops scrolling under it. */
export const $chartScrubbing = atom(false)

/** For a picker to call while a finger drags its line. */
export function setScrubbing(active: boolean) {
  $chartScrubbing.set(active)
}

const MORPH_MS = 340
const MORPH_EASING = Easing.bezier(0.2, 0.8, 0.2, 1)

/** Open state for one token card. `anchor` is a ref the card puts on its own outer view. */
export function useTokenMorph(token: MorphToken, onOpen: TokenOpenHandler, anchor: RefObject<ViewRef | null>) {
  const key = useId()
  const justMounted = useRef(true)
  const open = useStore($openKey) === key

  useEffect(() => {
    // Only a card that has just appeared may claim the "arrive unfolded" request, never an older one for the same mint.
    if (!justMounted.current) return
    justMounted.current = false
    if ($autoOpenMint.get() !== token.mint) return
    $autoOpenMint.set(null)
    $openView.set({ page: true, tool: null })
    $openKey.set(key)
    onOpen(token, anchor.current)
  }, [anchor, key, onOpen, token])

  useEffect(
    () => () => {
      if ($openKey.get() === key) $openKey.set(null)
    },
    [key],
  )

  function close() {
    haptic()
    $openKey.set(null)
  }

  function show(view: OpenView) {
    haptic()
    $openView.set(view)
    $openKey.set(key)
    onOpen(token, anchor.current)
  }

  function toggle() {
    if (open) {
      close()
      return
    }
    show({ page: true, tool: null })
  }

  /** Opens a tool in the card: by itself from a folded card, under the token page from an open one. */
  function openTool(tool: Tool) {
    if (!open) {
      show({ page: false, tool })
      return
    }
    haptic()
    $openView.set({ page: $openView.get().page, tool })
  }

  return {
    /** The price-alert picker: a line to drag on the chart, a slider and presets. */
    alert: () => openTool({ type: 'alert' }),
    close,
    /** The limit-buy ticket: a line to drag to the price it should buy at. */
    limit: () => openTool({ type: 'limit' }),
    open,
    /** The swap ticket. */
    swap: (intent: SwapIntent) => openTool({ intent, type: 'swap' }),
    toggle,
  }
}

/** Animates its own height to whatever its content needs, so swapping the content reads as one card changing shape. */
export function MorphHeight({ children, onWidth }: { children: ReactNode; onWidth?: (width: number) => void }) {
  const height = useSharedValue(-1)
  const target = useRef(-1)
  const style = useAnimatedStyle(() => (height.get() < 0 ? {} : { height: height.get() }))

  function onLayout(event: LayoutChangeEvent) {
    onWidth?.(Math.round(event.nativeEvent.layout.width))
    const next = event.nativeEvent.layout.height
    if (Math.abs(next - target.current) < 0.5) return
    const first = target.current < 0
    target.current = next
    height.set(first ? next : withTiming(next, { duration: MORPH_MS, easing: MORPH_EASING }))
  }

  return (
    <Animated.View style={[{ overflow: 'hidden' }, style]}>
      {/* The inner view keeps its natural height while the outer one animates towards it. */}
      <View onLayout={onLayout}>{children}</View>
    </Animated.View>
  )
}

/** The small round control at the right of a card header: points down to unfold, up to fold. */
export function MorphChevron({ open }: { open: boolean }) {
  const { foregroundColor, mutedColor } = useTheme()
  return (
    <View
      className="items-center justify-center rounded-full bg-surface"
      style={{ height: open ? 30 : 22, width: open ? 30 : 22 }}
    >
      <Ionicons
        color={open ? foregroundColor : mutedColor}
        name={open ? 'chevron-up' : 'chevron-down'}
        size={open ? 16 : 13}
      />
    </View>
  )
}

/** The token page itself, plus the wallet's position in the token when there is one. */
function TokenPageBody({
  onSell,
  onSymbol,
  token,
  width,
}: {
  onSell: () => void
  /** Reports the token's real symbol once the page has loaded it; some cards only know the mint. */
  onSymbol: (symbol: string) => void
  token: MorphToken
  /** The card's inner width, measured while it was still folded, so the page is full height from its first frame. */
  width: number
}) {
  const page = useTokenPage(token)
  const { positionAmount, positionUsd, scrubbing, symbol } = page

  useEffect(() => {
    $chartScrubbing.set(scrubbing)
    return () => $chartScrubbing.set(false)
  }, [scrubbing])

  useEffect(() => {
    onSymbol(symbol)
  }, [onSymbol, symbol])

  return (
    <>
      {width > 0 ? <SwarmUiTokenDetail inline mint={token.mint} page={page} width={width} /> : null}

      {positionAmount > 0 ? (
        <View className="px-4 pt-4">
          <View
            className="flex-row items-center justify-between rounded-2xl px-3.5 py-2.5"
            style={{ borderColor: TOKEN_HAIRLINE, borderWidth: 1 }}
          >
            <View>
              <Text className="text-[11px] text-muted">Your position</Text>
              <Text className="font-mono text-sm font-bold text-foreground">
                {fmtAmount(positionAmount)} {symbol}
                {positionUsd > 0 ? ` · ${fmtUsd(positionUsd)}` : ''}
              </Text>
            </View>
            <Pressable accessibilityRole="button" className="rounded-full bg-surface px-4 py-2" onPress={onSell}>
              <Text className="text-xs font-bold text-foreground">Sell</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </>
  )
}

/** What an open card holds: the token page, a tool (a ticket or the alert picker), or both, the tool at the foot. */
function InlineToken({
  onClose,
  token,
  view,
  width,
}: {
  onClose: () => void
  token: MorphToken
  view: OpenView
  width: number
}) {
  const { foregroundColor, mutedColor } = useTheme()
  const [symbol, setSymbol] = useState(token.symbol)
  const iconButton = 'h-11 w-11 items-center justify-center rounded-full bg-surface'
  const { tool } = view

  function setTool(next: Tool | null) {
    haptic()
    $openView.set({ page: view.page, tool: next })
  }

  /** The pills in a buy ticket's header: the same token, bought another way. */
  function switchBuy(mode: BuyMode) {
    setTool(mode === 'market' ? { intent: { side: 'buy' }, type: 'swap' } : { type: mode })
  }

  // Closing a tool goes back to the token page if it is open, and folds the card if the tool was all it showed.
  const closeTool = view.page ? () => $openView.set({ page: true, tool: null }) : onClose

  return (
    <Animated.View entering={FadeIn.duration(240)}>
      {view.page ? (
        <TokenPageBody
          onSell={() => setTool({ intent: { side: 'sell' }, type: 'swap' })}
          onSymbol={setSymbol}
          token={token}
          width={width}
        />
      ) : null}

      {tool ? (
        <View className="pt-4">
          {tool.type === 'swap' ? (
            // Keyed by side only, so an amount typed here survives opening the chart above it.
            <SwarmUiSwapTicket
              intent={tool.intent}
              key={`swap-${tool.intent.side}`}
              mint={token.mint}
              onClose={closeTool}
              onSwitch={switchBuy}
              symbol={symbol}
            />
          ) : tool.type === 'limit' ? (
            <SwarmUiLimitTicket
              key="limit"
              mint={token.mint}
              onClose={closeTool}
              onDragChange={setScrubbing}
              onSwitch={switchBuy}
              pool={token.pool}
              priceUsd={token.priceUsd}
              symbol={symbol}
            />
          ) : tool.type === 'dca' ? (
            <SwarmUiDcaTicket
              key="dca"
              mint={token.mint}
              onClose={closeTool}
              onDragChange={setScrubbing}
              onSwitch={switchBuy}
              symbol={symbol}
            />
          ) : (
            <SwarmUiAlertPicker
              key="alert"
              mint={token.mint}
              onClose={closeTool}
              onDragChange={setScrubbing}
              pool={token.pool}
              priceUsd={token.priceUsd}
              symbol={symbol}
            />
          )}
          {view.page ? null : (
            <Pressable
              accessibilityRole="button"
              className="-mt-1 flex-row items-center justify-center gap-1 pb-3.5"
              hitSlop={6}
              onPress={() => {
                haptic()
                $openView.set({ page: true, tool })
              }}
            >
              <Text className="text-[11px] font-semibold text-muted">See chart & audit</Text>
              <Ionicons color={mutedColor} name="chevron-up" size={11} />
            </Pressable>
          )}
        </View>
      ) : (
        <View className="flex-row items-center gap-2 px-4 pb-4 pt-4">
          <Pressable
            accessibilityLabel={`Buy ${symbol}`}
            accessibilityRole="button"
            className="h-11 flex-1 items-center justify-center rounded-full bg-accent"
            onPress={() => setTool({ intent: { side: 'buy' }, type: 'swap' })}
          >
            <Text className="text-sm font-bold text-accent-foreground">Buy {symbol}</Text>
          </Pressable>
          <Pressable
            accessibilityLabel={`Set alert for ${symbol}`}
            accessibilityRole="button"
            className={iconButton}
            onPress={() => setTool({ type: 'alert' })}
          >
            <Ionicons color={foregroundColor} name="notifications-outline" size={18} />
          </Pressable>
          <Pressable
            accessibilityLabel="Open on Solscan"
            accessibilityRole="button"
            className={iconButton}
            onPress={() => void Linking.openURL(`https://solscan.io/token/${token.mint}`)}
          >
            <Ionicons color={foregroundColor} name="open-outline" size={17} />
          </Pressable>
          <Pressable
            accessibilityLabel="Fold token page"
            accessibilityRole="button"
            className={iconButton}
            onPress={onClose}
          >
            <Ionicons color={foregroundColor} name="chevron-up" size={19} />
          </Pressable>
        </View>
      )}
    </Animated.View>
  )
}

/**
 * The part of a token card that changes shape: `collapsed` while folded; the token page, a ticket or the alert
 * picker while open. The card keeps its own header above this, so the token's avatar and name stay put while the
 * rest unfolds beneath them.
 */
export function SwarmUiTokenMorph({
  collapsed,
  onClose,
  open,
  token,
}: {
  collapsed: ReactNode
  onClose: () => void
  open: boolean
  token: MorphToken
}) {
  const [width, setWidth] = useState(0)
  const view = useStore($openView)

  return (
    <MorphHeight onWidth={setWidth}>
      {open ? <InlineToken onClose={onClose} token={token} view={view} width={width} /> : collapsed}
    </MorphHeight>
  )
}
