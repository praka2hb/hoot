import type { Transaction } from '@solana/kit'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from 'heroui-native/button'
import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'

import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'
import { Text } from '@/features/shell/ui/text'
import { fmtAmount, short } from '@/features/swarm/data-access/format'
import {
  cancelOrder,
  hasOrderSession,
  listOpenOrders,
  type OpenOrder,
  restoreOrderSession,
  signInToOrders,
} from '@/features/swarm/data-access/jupiter-orders'
import { ORDER_INPUTS } from '@/features/swarm/data-access/swarm-types'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { formatError } from '@/features/wallet/util/format-error'

const INPUT_BY_MINT = Object.fromEntries(Object.entries(ORDER_INPUTS).map(([symbol, input]) => [input.mint, { symbol, ...input }]))

function summary(order: OpenOrder) {
  const input = INPUT_BY_MINT[order.inputMint]
  const left = input ? `${fmtAmount(Number(order.remaining) / 10 ** input.decimals)} ${input.symbol}` : 'funds'
  const target = short(order.outputMint, 4)
  if (order.kind === 'dca') {
    return {
      detail: `${order.roundsFilled ?? 0} of ${order.rounds} buys done · ${left} left`,
      title: `DCA into ${target}`,
    }
  }
  return {
    detail: `${left} waiting · expires ${order.expiresAt ? new Date(order.expiresAt).toLocaleDateString() : 'later'}`,
    title: `Buy ${target} ${order.triggerCondition} $${order.triggerPriceUsd}`,
  }
}

export function SwarmFeatureOrders() {
  const { account, connect, signMessages, signTransactions } = useHootWallet()
  const queryClient = useQueryClient()
  const wallet = account?.address
  const [token, setToken] = useState<string | null>(null)
  // A sign-in from earlier (kept in secure storage) means no wallet prompt to see your orders.
  useEffect(() => {
    if (wallet) void restoreOrderSession(wallet).then((saved) => saved && setToken(saved))
  }, [wallet])
  const signTransaction = async (transaction: Transaction) =>
    (await signTransactions(transaction as Parameters<typeof signTransactions>[0])) as unknown as Transaction

  const signIn = useMutation({
    mutationFn: () => signInToOrders(wallet!, async (message) => (await signMessages(message)) as Uint8Array),
    onSuccess: setToken,
  })
  const active = token && wallet && hasOrderSession(wallet) ? token : null

  const orders = useQuery({
    enabled: !!active,
    queryFn: () => listOpenOrders(active!),
    queryKey: ['jup-orders', wallet],
    refetchInterval: 30_000,
  })

  const cancel = useMutation({
    mutationFn: (order: OpenOrder) => cancelOrder({ order, signTransaction, token: active! }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['jup-orders', wallet] }),
  })

  if (!account) {
    return (
      <View className="flex-1 gap-4 bg-background p-5">
        <Text className="text-base leading-6 text-muted">Connect your wallet to see the orders your bots set up.</Text>
        <WalletUiConnectButton connect={connect} size="lg">
          Connect wallet
        </WalletUiConnectButton>
      </View>
    )
  }

  if (!active) {
    return (
      <View className="flex-1 gap-4 bg-background p-5">
        <Text className="text-base leading-6 text-muted">
          Your orders live with Jupiter. Sign in once with your wallet to see and cancel them; signing in moves no
          funds.
        </Text>
        {signIn.error ? (
          <Text className="text-sm text-red-600 dark:text-red-400">{formatError(signIn.error)}</Text>
        ) : null}
        <Button isDisabled={signIn.isPending} onPress={() => signIn.mutate()} size="lg">
          {signIn.isPending ? 'Waiting for your wallet…' : 'Sign in to Jupiter'}
        </Button>
      </View>
    )
  }

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-3 p-5 pb-10">
      {orders.isPending ? <Text className="text-sm text-muted">Loading your orders…</Text> : null}
      {orders.error ? (
        <Text className="text-sm text-red-600 dark:text-red-400">{formatError(orders.error)}</Text>
      ) : null}
      {orders.data?.length === 0 ? (
        <Text className="text-base leading-6 text-muted">
          No open orders. Ask a bot to DCA into a token or buy a dip, and it will prepare one for you to sign.
        </Text>
      ) : null}
      {orders.data?.map((order) => {
        const { detail, title } = summary(order)
        const busy = cancel.isPending && cancel.variables?.id === order.id
        const waitingWithdraw = order.state === 'pending_withdraw'
        return (
          <View className="gap-2 rounded-2xl border border-border bg-surface p-4" key={order.id}>
            <Text className="text-base font-semibold text-foreground">{title}</Text>
            <Text className="text-sm text-muted">{detail}</Text>
            {order.kind === 'dca' && order.nextFillAt ? (
              <Text className="text-xs text-muted">Next buy {new Date(order.nextFillAt).toLocaleString()}</Text>
            ) : null}
            <Button
              isDisabled={busy || order.state === 'executing'}
              onPress={() => cancel.mutate(order)}
              size="sm"
              variant="outline"
            >
              {busy ? 'Waiting for your wallet…' : waitingWithdraw ? 'Withdraw funds' : 'Cancel and withdraw'}
            </Button>
          </View>
        )
      })}
      {cancel.error ? (
        <Text className="text-sm text-red-600 dark:text-red-400">{formatError(cancel.error)}</Text>
      ) : null}
      {cancel.data ? (
        <Text className="text-sm text-muted">Cancelled. The unfilled funds are on their way back to your wallet.</Text>
      ) : null}
      <Text className="pt-2 text-center text-xs leading-5 text-muted">
        Orders by Jupiter. Hoot never holds your funds.
      </Text>
    </ScrollView>
  )
}
