// Placing a Jupiter order: the wallet hand-off, the alert that follows the order, and the line it leaves in the
// bot's thread. The full-screen review and the ticket inside the chat both place orders through here.

import { useMutation } from '@tanstack/react-query'
import type { SolanaClusterId } from '@wallet-ui/react-native-kit'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { fmtAmount, fmtPrice, short } from '@/features/swarm/data-access/format'
import { placeOrder } from '@/features/swarm/data-access/jupiter-orders'
import { $routineStatus, applyRoutineChanges } from '@/features/swarm/data-access/routines'
import { $bots, addMessage } from '@/features/swarm/data-access/swarm-store'
import type { OrderDraft } from '@/features/swarm/data-access/swarm-types'
import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'

const MAINNET = 'solana:mainnet' as SolanaClusterId

export function every(seconds: number) {
  const hours = seconds / 3600
  if (hours === 1) return 'hour'
  if (hours === 24) return 'day'
  if (hours === 168) return 'week'
  if (hours >= 24 && hours % 24 === 0) return `${hours / 24} days`
  if (hours >= 1) return `${Number(hours.toFixed(2))} hours`
  return `${Math.round(seconds / 60)} minutes`
}

export function describeOrder(order: OrderDraft) {
  if (order.kind === 'dca') {
    const each = order.inputAmount / (order.rounds ?? 1)
    return `Buy ${order.outputSymbol} with ${fmtAmount(each)} ${order.inputSymbol} every ${every(order.intervalSeconds ?? 0)}, ${order.rounds} times`
  }
  return `Buy ${order.outputSymbol} with ${fmtAmount(order.inputAmount)} ${order.inputSymbol} when it goes ${order.triggerCondition} ${fmtPrice(order.triggerPriceUsd ?? 0)}`
}

/** A phone can have this many routines in all; the backend refuses more. */
const ROUTINES_PER_PHONE = 10

/** Turns on alerts for a placed order on the bot that prepared it. False when the phone has no room. */
function watchOrder(
  botId: string,
  order: OrderDraft,
  placed: { id: string; endsAt: number; vault: string; wallet: string },
) {
  // Order watches the backend has finished, or whose order is long over, make room first.
  const status = $routineStatus.get()
  for (const bot of $bots.get()) {
    const finished = (bot.routines ?? [])
      .filter(
        (routine) =>
          routine.spec.type === 'order' &&
          (status[routine.id]?.enabled === false || routine.spec.endsAt + 86_400_000 < Date.now()),
      )
      .map((routine) => routine.id)
    if (finished.length) applyRoutineChanges(bot.id, [], finished)
  }
  const total = $bots.get().reduce((sum, bot) => sum + (bot.routines?.length ?? 0), 0)
  if (total >= ROUTINES_PER_PHONE || !placed.vault) return false
  applyRoutineChanges(
    botId,
    [
      {
        enabled: true,
        id: `o-${placed.id}`.slice(0, 40),
        spec: {
          endsAt: placed.endsAt,
          inputMint: order.inputMint,
          inputSymbol: order.inputSymbol,
          kind: order.kind,
          orderId: placed.id,
          outputMint: order.outputMint,
          outputSymbol: order.outputSymbol,
          type: 'order',
          vault: placed.vault,
          wallet: placed.wallet,
          ...(order.kind === 'dca'
            ? { intervalSeconds: order.intervalSeconds, rounds: order.rounds }
            : { triggerCondition: order.triggerCondition, triggerPriceUsd: order.triggerPriceUsd }),
        },
        title: order.kind === 'dca' ? `Jupiter DCA into ${order.outputSymbol}` : `Jupiter order: ${order.outputSymbol}`,
      },
    ],
    [],
  )
  return true
}

/**
 * The wallet and the "place" step for an order form. Nothing is sent until `place.mutate(order)` is called and
 * the user approves the deposit in their wallet.
 */
export function usePlaceOrder(botId?: string) {
  const { account, connect, openWallet } = useHootWallet()
  const { cluster, setCluster } = useAppCluster()

  const place = useMutation({
    mutationFn: async (order: OrderDraft) => {
      if (!account) throw new Error('Connect a wallet first.')
      return placeOrder({ openWallet, order, wallet: account.address })
    },
    onSuccess: (result, order) => {
      if (!botId || !account) return
      const alerts = watchOrder(botId, order, { ...result, wallet: account.address })
      addMessage(
        botId,
        `Order placed: ${describeOrder(order)}. Your ${order.inputSymbol} is in your Jupiter vault until it fills; cancel any time from Your orders. ${alerts ? "I'll tell you when it fills." : 'This phone already has 10 routines, so I will not alert on this one; turn one off to make room.'} Deposit ${short(result.txSignature, 6)}.`,
        'bot',
      )
    },
  })

  return {
    account,
    cluster,
    connect,
    onMainnet: cluster.id === MAINNET,
    place,
    switchToMainnet: () => setCluster(MAINNET),
  }
}
