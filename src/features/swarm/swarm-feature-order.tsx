import type { Transaction } from '@solana/kit'
import { useMutation } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { router } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Linking, ScrollView, View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { fmtAmount, short } from '@/features/swarm/data-access/format'
import { placeOrder } from '@/features/swarm/data-access/jupiter-orders'
import { $routineStatus, applyRoutineChanges } from '@/features/swarm/data-access/routines'
import { $bots, addMessage } from '@/features/swarm/data-access/swarm-store'
import type { OrderDraft } from '@/features/swarm/data-access/swarm-types'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { formatError } from '@/features/wallet/util/format-error'

const MAINNET = 'solana:mainnet' as SolanaClusterId

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-4 py-1.5">
      <Text className="text-sm text-muted">{label}</Text>
      <Text className="flex-1 text-right text-sm font-medium text-foreground" numberOfLines={2}>
        {value}
      </Text>
    </View>
  )
}

export function every(seconds: number) {
  const hours = seconds / 3600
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
  return `Buy ${order.outputSymbol} with ${fmtAmount(order.inputAmount)} ${order.inputSymbol} when it goes ${order.triggerCondition} $${order.triggerPriceUsd}`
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

export function SwarmFeatureOrder({ botId, order }: { botId?: string; order: OrderDraft }) {
  const { account, connect, signMessages, signTransactions } = useMobileWallet()
  const { cluster, setCluster } = useAppCluster()
  const onMainnet = cluster.id === MAINNET

  const place = useMutation({
    mutationFn: async () => {
      if (!account) throw new Error('Connect a wallet first.')
      return placeOrder({
        order,
        signMessage: async (message) => (await signMessages(message)) as Uint8Array,
        signTransaction: async (transaction) =>
          (await signTransactions(transaction as Parameters<typeof signTransactions>[0])) as unknown as Transaction,
        wallet: account.address,
      })
    },
    onSuccess: (result) => {
      if (!botId || !account) return
      const alerts = watchOrder(botId, order, { ...result, wallet: account.address })
      addMessage(
        botId,
        `Order placed: ${describeOrder(order)}. Your ${order.inputSymbol} is in your Jupiter vault until it fills; cancel any time from Your orders. ${alerts ? "I'll tell you when it fills." : 'This phone already has 10 routines, so I will not alert on this one; turn one off to make room.'} Deposit ${short(result.txSignature, 6)}.`,
        'bot',
      )
    },
  })

  if (place.data) {
    return (
      <View className="flex-1 gap-4 bg-background p-5">
        <Text className="text-2xl font-bold text-foreground">Order placed</Text>
        <Text className="text-base leading-6 text-muted">
          {describeOrder(order)}. Jupiter fills it from your vault, even while the app is closed, and sends the{' '}
          {order.outputSymbol} to your wallet.
        </Text>
        <Button onPress={() => router.replace('/orders')} size="lg">
          See your orders
        </Button>
        <Button onPress={() => void Linking.openURL(`https://solscan.io/tx/${place.data.txSignature}`)} variant="outline">
          View deposit on Solscan
        </Button>
      </View>
    )
  }

  const expires = order.expiresDays ? `${order.expiresDays} days, then unfilled funds return` : undefined

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-5 p-5 pb-10">
      <View className="gap-1">
        <Text className="text-2xl font-bold text-foreground">
          {order.kind === 'dca' ? `DCA into ${order.outputSymbol}` : `Limit buy ${order.outputSymbol}`}
        </Text>
        <Text className="font-mono text-xs text-muted" selectable>
          {order.outputMint}
        </Text>
      </View>

      <View className="rounded-2xl border border-border bg-surface px-4 py-2">
        <Row label="You deposit" value={`${fmtAmount(order.inputAmount)} ${order.inputSymbol} (~$${order.usdValue})`} />
        {order.kind === 'dca' ? (
          <>
            <Row
              label="Each buy"
              value={`${fmtAmount(order.inputAmount / (order.rounds ?? 1))} ${order.inputSymbol}`}
            />
            <Row label="Schedule" value={`Every ${every(order.intervalSeconds ?? 0)}, ${order.rounds} buys`} />
            <Row label="Slippage" value="Set by Jupiter each round" />
          </>
        ) : (
          <>
            <Row
              label="Buys when"
              value={`${order.outputSymbol} ${order.triggerCondition === 'below' ? 'drops below' : 'rises above'} $${order.triggerPriceUsd}`}
            />
            <Row label="Expires after" value={expires ?? '30 days'} />
            <Row label="Slippage" value={order.triggerCondition === 'above' ? 'Up to 3%' : 'Automatic'} />
          </>
        )}
      </View>

      <Text className="text-sm leading-5 text-muted">
        Your wallet signs one deposit into your own Jupiter vault. Jupiter runs the order from there and sends what it
        buys to your wallet. Hoot never holds your funds. You can cancel any time and get the unfilled part back. The
        price you get is not guaranteed.
      </Text>

      {place.error ? (
        <Text className="text-sm leading-5 text-red-600 dark:text-red-400">{formatError(place.error)}</Text>
      ) : null}

      {!onMainnet ? (
        <Button onPress={() => setCluster(MAINNET)} size="lg">
          Switch to Mainnet
        </Button>
      ) : !account ? (
        <WalletUiConnectButton connect={connect} size="lg">
          Connect wallet
        </WalletUiConnectButton>
      ) : (
        <Button isDisabled={place.isPending} onPress={() => place.mutate()} size="lg">
          {place.isPending ? 'Waiting for your wallet…' : 'Sign and place order'}
        </Button>
      )}

      <Text className="text-center text-xs leading-5 text-muted">
        Orders by Jupiter. The first order asks your wallet to sign in to Jupiter, then to approve the deposit. Not
        financial advice.
      </Text>
    </ScrollView>
  )
}
