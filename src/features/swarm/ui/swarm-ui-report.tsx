import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, Share, View } from 'react-native'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'

import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { Text } from '@/features/shell/ui/text'
import { fmtPrice } from '@/features/swarm/data-access/format'
import { $bots } from '@/features/swarm/data-access/swarm-store'
import type {
  BotAction,
  BotAvatar,
  BotHandoff,
  Report,
  Severity,
} from '@/features/swarm/data-access/swarm-types'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'
import { SwarmUiCards } from '@/features/swarm/ui/swarm-ui-cards'
import { every } from '@/features/swarm/data-access/use-place-order'
import { SwarmUiAlertPicker } from '@/features/swarm/ui/swarm-ui-alert-picker'
import { SwarmUiDcaTicket } from '@/features/swarm/ui/swarm-ui-dca-ticket'
import { SwarmUiLimitTicket } from '@/features/swarm/ui/swarm-ui-limit-ticket'
import { SwarmUiSwapTicket } from '@/features/swarm/ui/swarm-ui-swap-ticket'
import { MorphHeight, setScrubbing, type TokenOpenHandler } from '@/features/swarm/ui/swarm-ui-token-morph'
import { SwarmUiWatchPicker, type WatchUnit } from '@/features/swarm/ui/swarm-ui-watch-picker'
import { WIDGET_COLORS, WidgetHeader } from '@/features/swarm/ui/swarm-ui-widgets'

const SEVERITY: Record<Severity, { dot: string }> = {
  alert: { dot: 'bg-amber-500' },
  critical: { dot: 'bg-red-500' },
  info: { dot: 'bg-neutral-400' },
}

function actionLabel(action: BotAction) {
  switch (action.type) {
    case 'open':
      return action.label
    case 'roast':
      return 'Roast it'
    case 'swap':
      return action.side === 'sell'
        ? `Sell ${action.sellPct ? `${action.sellPct}% of ` : ''}${action.symbol}`
        : `Buy ${action.amountSol ? `${action.amountSol} SOL of ` : ''}${action.symbol}`
    case 'send':
      return `Send ${action.amountSol} SOL`
    case 'reply':
      return action.text
    case 'order':
      return action.kind === 'dca' ? `Review DCA into ${action.outputSymbol}` : `Review ${action.outputSymbol} order`
    case 'routine':
      return `Turn on: ${action.routine.title.length > 34 ? `${action.routine.title.slice(0, 33)}…` : action.routine.title}`
  }
}

/** "6s", or "1m 12s" for a long one. */
function thoughtLabel(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

const isPrimary = (action: BotAction) => action.type === 'swap' || action.type === 'send' || action.type === 'order'

/** Renders bot prose cleanly like modern AI apps: crisp paragraphs, bullet items, and subtle risk callouts. */
function RichBotText({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  return (
    <View className="gap-2">
      {lines.map((line, index) => {
        const isBullet = /^[-•*]\s+/.test(line)
        const clean = isBullet ? line.replace(/^[-•*]\s+/, '') : line
        const isCaveat = !isBullet && index > 0 && /^(caveat|main caveat|risk|warning|note)\b/i.test(clean)
        if (isCaveat) {
          return (
            <View
              className="flex-row items-start gap-2 rounded-2xl px-3 py-2.5"
              key={index}
              style={{ backgroundColor: 'rgba(245, 158, 11, 0.12)' }}
            >
              <Ionicons color="#D97706" name="alert-circle-outline" size={16} style={{ marginTop: 2 }} />
              <Text className="flex-1 text-[14px] leading-[20px] text-foreground">{clean}</Text>
            </View>
          )
        }
        if (isBullet) {
          return (
            <View className="flex-row items-start gap-2 pl-0.5" key={index}>
              <View
                style={{
                  backgroundColor: '#3B82F6',
                  borderRadius: 999,
                  height: 6,
                  marginTop: 8,
                  width: 6,
                }}
              />
              <Text className="flex-1 text-[15px] leading-[21px] text-foreground">{clean}</Text>
            </View>
          )
        }
        return (
          <Text
            className={
              index === 0
                ? 'text-[16px] font-medium leading-[23px] text-foreground'
                : 'text-[15px] leading-[21px] text-foreground/90'
            }
            key={index}
          >
            {clean}
          </Text>
        )
      })}
    </View>
  )
}

/**
 * Splits an answer into the line worth reading and whatever else the model wrote. With cards attached the data is
 * already on screen, so only the first sentence shows; a plain answer keeps two. The rest waits behind "More".
 */
function splitReply(text: string, rich: boolean): { head: string; rest: string } {
  const clean = text.trim()
  const lines = clean.split('\n').filter((line) => line.trim())
  if (clean.length <= (rich ? 110 : 220) && lines.length <= (rich ? 1 : 3)) {
    return { head: clean, rest: '' }
  }
  const first = lines[0] ?? ''
  const sentenceLimit = rich ? 1 : 2
  const max = rich ? 140 : 220
  let end = 0
  let count = 0
  for (let i = 0; i < first.length && count < sentenceLimit; i++) {
    // A sentence ends at . ! or ? followed by a space, so "$0.183" and "8.4%" do not end one.
    if ('.!?'.includes(first[i]) && (i === first.length - 1 || /\s/.test(first[i + 1]))) {
      if (count > 0 && i + 1 > max) break
      end = i + 1
      count++
    }
  }
  if (!end) end = first.length
  if (end > max) {
    const space = first.lastIndexOf(' ', max)
    const at = space > 40 ? space : max
    return { head: `${first.slice(0, at).replace(/[,;:]$/, '')}…`, rest: clean.slice(at).trim() }
  }
  return { head: first.slice(0, end).trim(), rest: clean.slice(end).trim() }
}

/** A price in a tappable answer: "$0.00000003", "0.19", "$1,250". */
function parsePrice(text: string) {
  const match = /^\$?\s*([\d,]*\.?\d+(?:e-?\d+)?)$/i.exec(text.trim())
  if (!match) return null
  const value = Number(match[1].replace(/,/g, ''))
  return Number.isFinite(value) && value > 0 ? value : null
}

/** A trade size in a tappable answer: "5 SOL", "0.5 sol", "$500", "$1k". */
function parseSize(text: string): { unit: WatchUnit; value: number } | null {
  const match = /^(?:[≥>]=?\s*)?(\$)?\s*([\d,]*\.?\d+)\s*(k)?\s*(sol|usd)?$/i.exec(text.trim())
  if (!match) return null
  const unit = match[4]?.toLowerCase() === 'sol' ? 'SOL' : match[1] || match[4] ? 'USD' : null
  const value = Number(match[2].replace(/,/g, '')) * (match[3] ? 1000 : 1)
  return unit && Number.isFinite(value) && value > 0 ? { unit, value } : null
}

const SPAN: Record<string, number> = { day: 86_400, hour: 3600, month: 2_592_000, week: 604_800 }
const PACED: Record<string, number> = { daily: SPAN.day, hourly: SPAN.hour, monthly: SPAN.month, weekly: SPAN.week }

/**
 * What a tappable answer says about a DCA: "$10 daily", "Weekly", "7 buys", "$25 a week for 4 weeks". Null when
 * it says anything else, so an answer that is not a DCA setting keeps its button.
 */
function parseDcaReply(text: string) {
  let rest = ` ${text.toLowerCase()} `
  const take = (pattern: RegExp) => {
    const match = pattern.exec(rest)
    if (match) rest = rest.replace(match[0], ' ')
    return match
  }
  const money = take(/\$\s*([\d,]*\.?\d+)\s*(k\b)?/)
  const paced = take(/\b(hourly|daily|weekly|monthly)\b/)
  const each = take(/\b(?:every|each|per|an?)\s+(\d+\s*)?(hour|day|week|month)s?\b/)
  const count = take(/\b(\d+)\s*(?:x|buys?|rounds?|times|orders?)\b/)
  const lasting = take(/\b(\d+|an?)\s*(hour|day|week|month)s?\b/)
  if (/[a-z0-9]/.test(rest.replace(/\b(?:for|over|of|at|in|total|buy|worth|usd|usdc)\b/g, ''))) return null
  if (!money && !paced && !each && !count && !lasting) return null
  const usd = money ? Number(money[1].replace(/,/g, '')) * (money[2] ? 1000 : 1) : undefined
  return {
    intervalSeconds: paced ? PACED[paced[1]] : each ? (Number(each[1]) || 1) * SPAN[each[2]] : undefined,
    lastsSeconds: lasting ? (Number(lasting[1]) || 1) * SPAN[lasting[2]] : undefined,
    rounds: count ? Number(count[1]) : undefined,
    usd: usd && Number.isFinite(usd) ? usd : undefined,
  }
}

type PickerQuestion =
  | { kind: 'alert' | 'limit'; levels: number[]; mint: string; pool?: string; priceUsd?: number; symbol: string }
  | { kind: 'dca'; mint: string; start: { intervalSeconds?: number; rounds?: number; usd?: number }; symbol: string }
  | { kind: 'watch'; sizes: number[]; unit: WatchUnit; wallet: string }

const ADDRESS = /[1-9A-HJ-NP-Za-km-z]{32,44}/g

/** "Above how much?" about a wallet, with sizes to tap. The wallet is the one the answer shows or names. */
function watchQuestion(report: Report, replies: string[]): PickerQuestion | null {
  if (!/\bwallet|\btrades?\b|\bmoves?\b|\bbuys?\b|\bsells?\b/i.test(report.body)) return null
  if (!/\bwatch|\btrack|\bfollow|\balert|\bnotif|\bping\b/i.test(report.body)) return null
  const sizes = replies.map(parseSize)
  const unit = sizes[0]?.unit
  if (!unit || sizes.some((size) => size?.unit !== unit)) return null
  const shown = (report.cards ?? []).flatMap((card) =>
    card.type === 'wallet' || card.type === 'activity' ? [card.wallet] : [],
  )
  // Without a wallet card, an address in the answer's own words is the wallet, unless it is a token it looked up.
  const tokens: string[] = report.context?.match(ADDRESS) ?? []
  const named = (report.body.match(ADDRESS) ?? []).filter((address) => !tokens.includes(address))
  const wallets = [...new Set(shown.length ? shown : named)]
  if (wallets.length !== 1) return null
  return { kind: 'watch', sizes: sizes.map((size) => size!.value), unit, wallet: wallets[0] }
}

/** The one token an answer is about: the card it shows, or else the single token its context names. */
function questionToken(report: Report) {
  const cards = report.cards ?? []
  const audits = cards.filter((card) => card.type === 'audit')
  const listed = cards.flatMap((card) => (card.type === 'tokens' ? card.items : []))
  const token = audits.length === 1 ? audits[0] : listed.length === 1 ? listed[0] : null
  if (token) return { mint: token.mint, pool: token.pool, priceUsd: token.priceUsd, symbol: token.symbol }
  // No card: the answer's context names the tokens it looked up, as "SYMBOL mint".
  const named = [...(report.context ?? '').matchAll(/(\S+)\s+([1-9A-HJ-NP-Za-km-z]{32,44})/g)]
  return named.length === 1 ? { mint: named[0][2], symbol: named[0][1] } : null
}

/** "How much, how often, for how long?" about a DCA, with settings to tap. */
function dcaQuestion(report: Report, replies: string[]): PickerQuestion | null {
  if (!/\bdca\b|dollar[- ]cost|\brecurring\b|\bauto[- ]?buy/i.test(report.body)) return null
  const offered = replies.map(parseDcaReply)
  const first = offered[0]
  if (!first || offered.some((offer) => !offer)) return null
  const token = questionToken(report)
  if (!token) return null
  // The question itself may give the pace ("how long should the weekly DCA run?").
  const asked = parseDcaReply(/\b(hourly|daily|weekly|monthly)\b/i.exec(report.body)?.[0] ?? '')
  const intervalSeconds = first.intervalSeconds ?? asked?.intervalSeconds
  const rounds =
    first.rounds ?? (first.lastsSeconds ? Math.round(first.lastsSeconds / (intervalSeconds ?? SPAN.day)) : undefined)
  // An amount offered as the whole budget is split over the buys.
  const whole = first.usd && /\btotal\b|\bbudget\b|\bin all\b|\baltogether\b/i.test(report.body)
  const usd = first.usd && whole ? Math.max(10, first.usd / (rounds ?? 7)) : first.usd
  return { kind: 'dca', mint: token.mint, start: { intervalSeconds, rounds, usd }, symbol: token.symbol }
}

/**
 * The bot asking for a number, with numbers to tap, is a job for a slider and a line on a graph, not for buttons
 * with numbers on them. This finds what the question is about (a price alert, a limit buy, a DCA, or how big a
 * wallet's move has to be) and the values it offered, so the right picker can stand in for the buttons.
 */
function pickerQuestion(report: Report): PickerQuestion | null {
  const replies = report.actions.flatMap((action) => (action.type === 'reply' ? [action.text] : []))
  if (replies.length < 2) return null
  const watch = watchQuestion(report, replies) ?? dcaQuestion(report, replies)
  if (watch) return watch

  const kind = /\balert|\bnotif|\bping\b/i.test(report.body)
    ? 'alert'
    : /\blimit\b|\bbuy\b|\border\b|\bdip\b/i.test(report.body)
      ? 'limit'
      : /\btrigger/i.test(report.body)
        ? 'alert'
        : null
  if (!kind) return null
  const levels: number[] = []
  for (const text of replies) {
    const level = parsePrice(text)
    if (level === null) return null
    levels.push(level)
  }
  const token = questionToken(report)
  return token ? { kind, levels, ...token } : null
}

/**
 * Something the bot proposed that has a number in it: a price alert, a wallet watch, an order. It arrives as
 * the picker, set to the bot's number, so the number can be dragged to where it should be first; closed, it is a
 * one-line ticket that takes the bot's version as is.
 */
function AdjustableTicket({
  accept,
  adjustLabel,
  doneLabel,
  icon,
  label,
  picker,
  startOpen,
  tint,
  tintBg,
  title,
}: {
  /** The button that takes the bot's version without opening the picker. Left out, the ticket only opens. */
  accept?: { label: string; onPress: () => void }
  adjustLabel: string
  doneLabel: string
  icon: keyof typeof Ionicons.glyphMap
  label: string
  /** The picker, given how to fold itself and how to say what was set. */
  picker: (close: () => void, set: (title: string) => void) => ReactNode
  startOpen: boolean
  tint: string
  tintBg: string
  title: string
}) {
  const { foregroundColor, glass } = useTheme()
  const [open, setOpen] = useState(startOpen)
  // What was set from here, so the ticket stops offering it.
  const [done, setDone] = useState<string | null>(null)

  return (
    <View className="overflow-hidden rounded-[22px]" style={glass}>
      <MorphHeight>
        {open ? (
          <View className="px-4 pb-4 pt-3">{picker(() => setOpen(false), setDone)}</View>
        ) : (
          <View className="flex-row items-center gap-3 px-4 py-3">
            <View className="h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: tintBg }}>
              <Ionicons color={tint} name={icon} size={18} />
            </View>
            <View className="flex-1">
              <Text className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                {done ? doneLabel : label}
              </Text>
              <Text className="text-sm font-semibold text-foreground" numberOfLines={2}>
                {done ?? title}
              </Text>
            </View>
            {done ? (
              <Ionicons color="#22C55E" name="checkmark-circle" size={22} />
            ) : accept ? (
              <>
                <Pressable
                  accessibilityLabel={adjustLabel}
                  accessibilityRole="button"
                  className="h-9 w-9 items-center justify-center rounded-full bg-surface"
                  onPress={() => {
                    haptic()
                    setOpen(true)
                  }}
                >
                  <Ionicons color={foregroundColor} name="options-outline" size={16} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  className="rounded-full bg-accent px-4 py-2"
                  onPress={() => {
                    haptic()
                    accept.onPress()
                    setDone(title)
                  }}
                >
                  <Text className="text-xs font-bold text-accent-foreground">{accept.label}</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                accessibilityLabel={adjustLabel}
                accessibilityRole="button"
                className="rounded-full bg-accent px-4 py-2"
                onPress={() => {
                  haptic()
                  setOpen(true)
                }}
              >
                <Text className="text-xs font-bold text-accent-foreground">Review</Text>
              </Pressable>
            )}
          </View>
        )}
      </MorphHeight>
    </View>
  )
}

const BLUE = '#3B82F6'
const BLUE_BG = 'rgba(59, 130, 246, 0.14)'

/** A routine the bot proposed whose number can be set by hand: a price alert or a wallet watch. */
function adjustableRoutine(
  action: Extract<BotAction, { type: 'routine' }>,
  onAction: (action: BotAction) => void,
  startOpen: boolean,
  key: string,
) {
  const { spec } = action.routine
  const accept = { label: 'Turn on', onPress: () => onAction(action) }
  if (spec.type === 'price') {
    return (
      <AdjustableTicket
        accept={accept}
        adjustLabel="Adjust the alert level"
        doneLabel="Alert on"
        icon="notifications-outline"
        key={key}
        label="Price alert"
        picker={(close, set) => (
          <SwarmUiAlertPicker
            flush
            level={spec.price}
            mint={spec.mint}
            onClose={close}
            onDragChange={setScrubbing}
            onSet={set}
            symbol={spec.symbol}
          />
        )}
        startOpen={startOpen}
        tint={BLUE}
        tintBg={BLUE_BG}
        title={action.routine.title}
      />
    )
  }
  if (spec.type === 'wallet' || spec.type === 'trades') {
    // A trade watch the bot sized in dollars keeps dollars; everything else is in SOL.
    const inUsd = spec.type === 'trades' && spec.minSol === undefined
    return (
      <AdjustableTicket
        accept={accept}
        adjustLabel="Adjust the size worth an alert"
        doneLabel="Watch on"
        icon="eye-outline"
        key={key}
        label="Wallet watch"
        picker={(close, set) => (
          <SwarmUiWatchPicker
            flush
            min={spec.type === 'wallet' ? spec.minSol : (spec.minSol ?? spec.minUsd)}
            mode={spec.type === 'wallet' ? 'all' : spec.side}
            newOnly={spec.type === 'trades' && spec.newOnly}
            onClose={close}
            onDragChange={setScrubbing}
            onSet={set}
            unit={inUsd ? 'USD' : 'SOL'}
            wallet={spec.wallet}
          />
        )}
        startOpen={startOpen}
        tint={BLUE}
        tintBg={BLUE_BG}
        title={action.routine.title}
      />
    )
  }
  return null
}

/** Rich ticket cards for proposed server routines and Jupiter orders, plus compact pills for swaps/replies. */
function Actions({
  actions,
  animate,
  onAction,
}: {
  actions: BotAction[]
  animate: boolean
  onAction(action: BotAction): void
}) {
  const { glass } = useTheme()
  const tickets = actions.filter((action) => action.type === 'routine' || action.type === 'order')
  const pills = actions.filter((action) => action.type !== 'routine' && action.type !== 'order')
  // A buy or sell the bot proposed opens as a ticket under its button, in the thread.
  const [swap, setSwap] = useState<Extract<BotAction, { type: 'swap' }> | null>(null)

  return (
    <Animated.View className="w-full gap-2" entering={animate ? FadeInDown.duration(260) : undefined}>
      {tickets.map((action, index) => {
        const adjustable =
          action.type === 'routine'
            ? adjustableRoutine(action, onAction, animate, `routine-${action.routine.id}-${index}`)
            : null
        if (adjustable) return adjustable
        if (action.type === 'order' && action.kind === 'limit') {
          // A limit buy is reviewed, adjusted and signed here; the line on its chart is the price it buys at.
          const { type: _type, ...order } = action
          return (
            <AdjustableTicket
              adjustLabel={`Review the ${order.outputSymbol} order`}
              doneLabel="Order placed"
              icon="pricetag-outline"
              key={`order-${index}`}
              label="Jupiter limit order"
              picker={(close, set) => (
                <SwarmUiLimitTicket
                  flush
                  mint={order.outputMint}
                  onClose={close}
                  onDragChange={setScrubbing}
                  onPlaced={set}
                  order={order}
                  symbol={order.outputSymbol}
                />
              )}
              startOpen={animate}
              tint="#22C55E"
              tintBg="rgba(34, 197, 94, 0.14)"
              title={`${Number(order.inputAmount.toPrecision(4))} ${order.inputSymbol} → ${order.outputSymbol} ${order.triggerCondition} ${fmtPrice(order.triggerPriceUsd ?? 0)}`}
            />
          )
        }
        if (action.type === 'order') {
          // A DCA is reviewed, adjusted and signed here too; its schedule is the thing to drag.
          const { type: _type, ...order } = action
          const rounds = order.rounds ?? 1
          return (
            <AdjustableTicket
              adjustLabel={`Review the ${order.outputSymbol} DCA`}
              doneLabel="DCA started"
              icon="repeat-outline"
              key={`order-${index}`}
              label="Jupiter DCA order"
              picker={(close, set) => (
                <SwarmUiDcaTicket
                  flush
                  mint={order.outputMint}
                  onClose={close}
                  onDragChange={setScrubbing}
                  onPlaced={set}
                  order={order}
                  symbol={order.outputSymbol}
                />
              )}
              startOpen={animate}
              tint="#22C55E"
              tintBg="rgba(34, 197, 94, 0.14)"
              title={`${Number((order.inputAmount / rounds).toPrecision(4))} ${order.inputSymbol} → ${order.outputSymbol} every ${every(order.intervalSeconds ?? 0)}, ${rounds} times`}
            />
          )
        }
        if (action.type === 'routine') {
          return (
            <View
              className="flex-row items-center gap-3 rounded-[22px] px-4 py-3"
              key={`routine-${action.routine.id}-${index}`}
              style={glass}
            >
              <View
                className="h-9 w-9 items-center justify-center rounded-full"
                style={{ backgroundColor: 'rgba(59, 130, 246, 0.14)' }}
              >
                <Ionicons color="#3B82F6" name="notifications-outline" size={18} />
              </View>
              <View className="flex-1">
                <Text className="text-[11px] font-semibold uppercase tracking-wider text-muted">Background Watch</Text>
                <Text className="text-sm font-semibold text-foreground" numberOfLines={2}>
                  {action.routine.title}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                className="rounded-full bg-accent px-4 py-2"
                onPress={() => {
                  haptic()
                  onAction(action)
                }}
              >
                <Text className="text-xs font-bold text-accent-foreground">Turn on</Text>
              </Pressable>
            </View>
          )
        }
        return null
      })}

      {pills.length ? (
        <View className="flex-row flex-wrap gap-2">
          {pills.map((action, index) => (
            <Pressable
              accessibilityRole="button"
              className={
                isPrimary(action)
                  ? 'rounded-full bg-accent px-4 py-2.5'
                  : action.type === 'reply'
                    ? 'rounded-full border border-border px-4 py-2.5'
                    : 'rounded-full bg-surface px-4 py-2.5'
              }
              key={`${action.type}-${index}`}
              onPress={() => {
                haptic()
                if (action.type === 'swap') {
                  setSwap(swap === action ? null : action)
                  return
                }
                onAction(action)
              }}
            >
              <Text
                className={
                  isPrimary(action)
                    ? 'text-sm font-semibold text-accent-foreground'
                    : 'text-sm font-medium text-foreground'
                }
              >
                {actionLabel(action)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <MorphHeight>
        {swap ? (
          <View className="mt-1 overflow-hidden rounded-[22px] px-4 pb-4 pt-3" style={glass}>
            <SwarmUiSwapTicket
              flush
              intent={{ amountSol: swap.amountSol, sellPct: swap.sellPct, side: swap.side ?? 'buy' }}
              key={`${swap.mint}-${swap.side ?? 'buy'}`}
              mint={swap.mint}
              onClose={() => setSwap(null)}
              symbol={swap.symbol}
            />
          </View>
        ) : null}
      </MorphHeight>
    </Animated.View>
  )
}

/** Reveals text smoothly, faster when cards are attached so interactive widgets appear immediately. */
function useStreamed(text: string, enabled: boolean, fast = false) {
  const [shown, setShown] = useState(enabled ? 0 : text.length)

  useEffect(() => {
    if (shown >= text.length) {
      return
    }
    const step = Math.max(fast ? 6 : 2, Math.ceil(text.length / (fast ? 35 : 90)))
    const timer = setTimeout(
      () =>
        setShown((count) => {
          const next = Math.min(text.length, count + step)
          const space = text.indexOf(' ', next)
          return space === -1 ? text.length : space
        }),
      fast ? 16 : 24,
    )
    return () => clearTimeout(timer)
  }, [fast, shown, text])

  return { done: shown >= text.length, text: shown >= text.length ? text : text.slice(0, shown) }
}

function shareText(report: Report) {
  const facts = report.facts.map((fact) => `${fact.label}: ${fact.value}`).join('\n')
  return [report.title, report.body, facts].filter(Boolean).join('\n\n')
}

function SwarmCrewCard({
  animate,
  handoffs,
  onOpenBot,
}: {
  animate: boolean
  handoffs: BotHandoff[]
  onOpenBot?: (botId: string) => void
}) {
  const { glass, isDark, mutedColor } = useTheme()
  const bots = useStore($bots)
  if (!handoffs.length) return null

  return (
    <Animated.View
      className="w-full overflow-hidden rounded-[24px]"
      entering={animate ? FadeInDown.duration(260) : undefined}
      style={[
        glass,
        { borderColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.07)', borderWidth: 1 },
      ]}
    >
      <WidgetHeader
        accent={WIDGET_COLORS.purple}
        accentBg={WIDGET_COLORS.purpleBg}
        icon="people-outline"
        right={`${handoffs.length} ${handoffs.length === 1 ? 'specialist' : 'specialists'}`}
        title="Swarm Crew Consensus"
      />
      {handoffs.map((item, index) => {
        const mate = bots.find((b) => b.id === item.botId)
        return (
          <Pressable
            className="flex-row items-start gap-3 px-4 py-3"
            key={`${item.botId}-${index}`}
            onPress={() => {
              if (!mate || !onOpenBot) return
              haptic()
              onOpenBot(mate.id)
            }}
            style={
              index < handoffs.length - 1
                ? { borderBottomColor: WIDGET_COLORS.hairline, borderBottomWidth: 1 }
                : undefined
            }
          >
            {mate ? (
              <SwarmUiAvatar avatar={mate.avatar} size={34} />
            ) : (
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: WIDGET_COLORS.purpleBg,
                  borderRadius: 999,
                  height: 34,
                  justifyContent: 'center',
                  width: 34,
                }}
              >
                <Text style={{ color: WIDGET_COLORS.purple, fontSize: 12, fontWeight: '800' }}>
                  {item.name.slice(0, 2).toUpperCase()}
                </Text>
              </View>
            )}
            <View className="flex-1 gap-0.5">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-xs font-extrabold text-foreground" numberOfLines={1}>
                  {item.name}
                </Text>
                {mate && onOpenBot ? <Ionicons color={mutedColor} name="chevron-forward" size={13} /> : null}
              </View>
              <Text className="text-[13px] leading-[18px] text-foreground/85" numberOfLines={3}>
                {item.answer}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </Animated.View>
  )
}

/**
 * One entry in a bot's thread: a crisp user bubble, an editorial AI message with inline interactive widgets,
 * or a background alert report card.
 */
export function SwarmUiMessage({
  botAvatar,
  botName,
  fresh = false,
  isDark: isDarkProp,
  onAction,
  onOpenBot,
  onOpenToken,
  report,
}: {
  botAvatar?: BotAvatar
  botName?: string
  fresh?: boolean
  isDark?: boolean
  onAction(action: BotAction): void
  onOpenBot?(botId: string): void
  /** Told when a token card unfolds into its token page, in place. Without it, cards are not shown. */
  onOpenToken?: TokenOpenHandler
  report: Report
}) {
  const { glass, isDark: themeIsDark, mutedColor } = useTheme()
  const isDark = isDarkProp ?? themeIsDark
  const fromUser = report.from === 'user'
  const cards = report.cards ?? []
  const handoffs = report.handoffs ?? []
  const hasRichUi =
    cards.length > 0 || handoffs.length > 0 || report.actions.some((a) => a.type === 'routine' || a.type === 'order')
  // A chat answer shows one line and lets its cards do the talking. Alerts and the user's own messages stay whole.
  const reply = fromUser || report.title ? { head: report.body, rest: '' } : splitReply(report.body, hasRichUi)
  const [expanded, setExpanded] = useState(false)
  const body = useStreamed(reply.head, fresh && !fromUser, hasRichUi)
  // "Which level?" and "above how much?" get a picker; closing it falls back to the bot's own tappable answers.
  const question = fromUser || report.title ? null : pickerQuestion(report)
  const [typing, setTyping] = useState(false)
  const [answered, setAnswered] = useState(false)
  const picking = question !== null && !typing
  // The picker stands in for the number buttons only; anything else the bot attached still shows. Once it has
  // been used, the question is answered and its buttons stay away.
  const replyActions =
    picking || answered ? report.actions.filter((action) => action.type !== 'reply') : report.actions
  const entering = fresh ? FadeInDown.duration(260) : undefined

  function share() {
    haptic(12)
    void Share.share({ message: shareText(report) })
  }

  if (fromUser) {
    return (
      <Animated.View
        className="max-w-[84%] self-end bg-accent px-4 py-2.5"
        entering={entering}
        style={{
          borderBottomLeftRadius: 22,
          borderBottomRightRadius: 7,
          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,
        }}
      >
        <Text className="text-[15px] font-medium leading-[22px] text-accent-foreground">{report.body}</Text>
      </Animated.View>
    )
  }

  if (!report.title) {
    // Open editorial AI layout (Claude / Perplexity style) for all bot answers, with inline interactive widgets.
    return (
      <Animated.View className="w-full gap-3 self-start py-1" entering={fresh ? FadeIn.duration(220) : undefined}>
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            {botAvatar ? <SwarmUiAvatar avatar={botAvatar} size={22} still /> : null}
            {botName ? <Text className="text-xs font-bold text-foreground/80">{botName}</Text> : null}
            {report.thoughtMs ? (
              <View className="flex-row items-center gap-1 rounded-full bg-surface px-2 py-0.5">
                <Ionicons color={mutedColor} name="sparkles-outline" size={10} />
                <Text className="font-mono text-[10px] font-medium text-muted">{thoughtLabel(report.thoughtMs)}</Text>
              </View>
            ) : null}
          </View>
          {body.done ? (
            <Pressable
              accessibilityLabel="Share answer"
              accessibilityRole="button"
              hitSlop={8}
              onPress={share}
              style={{ opacity: 0.7, padding: 2 }}
            >
              <Ionicons color={mutedColor} name="share-outline" size={15} />
            </Pressable>
          ) : null}
        </View>

        <Pressable accessibilityHint="Long press to share" className="px-0.5" onLongPress={share}>
          <RichBotText text={expanded ? report.body : body.text} />
        </Pressable>

        {reply.rest && body.done ? (
          <Pressable
            accessibilityLabel={expanded ? 'Show less of this answer' : 'Show the full answer'}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            className="-mt-1 flex-row items-center gap-1 self-start rounded-full bg-surface px-2.5 py-1"
            hitSlop={6}
            onPress={() => {
              haptic()
              setExpanded(!expanded)
            }}
          >
            <Text className="text-[11px] font-semibold text-muted">{expanded ? 'Less' : 'More'}</Text>
            <Ionicons color={mutedColor} name={expanded ? 'chevron-up' : 'chevron-down'} size={11} />
          </Pressable>
        ) : null}

        {handoffs.length ? <SwarmCrewCard animate={fresh} handoffs={handoffs} onOpenBot={onOpenBot} /> : null}

        {cards.length && onOpenToken ? (
          <SwarmUiCards animate={fresh} cards={cards} onAction={onAction} onOpenToken={onOpenToken} />
        ) : null}

        {body.done && report.facts.length ? (
          <View className="flex-row flex-wrap gap-1.5">
            {report.facts.map((fact, idx) => (
              <View className="rounded-full bg-surface px-3 py-1" key={`${fact.label}-${idx}`}>
                <Text className="text-[11px] font-medium text-muted">
                  {fact.label}: {fact.value}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {body.done && picking ? (
          <Animated.View
            className="w-full overflow-hidden rounded-[24px] px-4 pb-4 pt-3"
            entering={fresh ? FadeInDown.duration(260) : undefined}
            style={glass}
          >
            {question.kind === 'watch' ? (
              <SwarmUiWatchPicker
                flush
                mode={/\btrades?\b|\bbuys?\b|\bsells?\b/i.test(report.body) ? 'both' : 'all'}
                onClose={() => setTyping(true)}
                onDragChange={setScrubbing}
                onSet={() => setAnswered(true)}
                suggestions={question.sizes}
                unit={question.unit}
                wallet={question.wallet}
              />
            ) : question.kind === 'dca' ? (
              <SwarmUiDcaTicket
                flush
                mint={question.mint}
                onClose={() => setTyping(true)}
                onDragChange={setScrubbing}
                onPlaced={() => setAnswered(true)}
                start={question.start}
                symbol={question.symbol}
              />
            ) : question.kind === 'limit' ? (
              <SwarmUiLimitTicket
                flush
                mint={question.mint}
                onClose={() => setTyping(true)}
                onDragChange={setScrubbing}
                onPlaced={() => setAnswered(true)}
                pool={question.pool}
                priceUsd={question.priceUsd}
                suggestions={question.levels}
                symbol={question.symbol}
              />
            ) : (
              <SwarmUiAlertPicker
                flush
                mint={question.mint}
                onClose={() => setTyping(true)}
                onDragChange={setScrubbing}
                onSet={() => setAnswered(true)}
                pool={question.pool}
                priceUsd={question.priceUsd}
                suggestions={question.levels}
                symbol={question.symbol}
              />
            )}
          </Animated.View>
        ) : null}

        {body.done && replyActions.length ? (
          <Actions actions={replyActions} animate={fresh} onAction={onAction} />
        ) : null}
      </Animated.View>
    )
  }

  const severity = SEVERITY[report.severity]

  return (
    <Animated.View className="w-full self-start" entering={entering}>
      <Pressable
        accessibilityHint="Long press to share"
        className="gap-3 rounded-[24px] p-4"
        style={[
          glass,
          { borderColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.07)', borderWidth: 1 },
        ]}
        onLongPress={share}
      >
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-1 flex-row items-center gap-2">
            <View className={`h-2.5 w-2.5 rounded-full ${severity.dot}`} />
            <Text className="flex-shrink text-base font-bold leading-5 text-foreground">{report.title}</Text>
          </View>
          <Ionicons color={mutedColor} name="share-outline" size={15} />
        </View>
        <RichBotText text={body.text} />
        {cards.length && onOpenToken ? (
          <SwarmUiCards animate={fresh} cards={cards} onAction={onAction} onOpenToken={onOpenToken} />
        ) : null}
        {body.done && report.facts.length ? (
          <View className="flex-row flex-wrap gap-1.5">
            {report.facts.map((fact) => (
              <View className="rounded-xl bg-surface px-3 py-1.5" key={fact.label}>
                <Text className="text-[10px] text-muted">{fact.label}</Text>
                <Text className="font-mono text-xs font-bold text-foreground">{fact.value}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {body.done && report.actions.length ? (
          <Actions actions={report.actions} animate={fresh} onAction={onAction} />
        ) : null}
      </Pressable>
    </Animated.View>
  )
}
