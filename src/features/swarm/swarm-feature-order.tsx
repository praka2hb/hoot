import { router } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Linking, ScrollView, View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { fmtAmount } from '@/features/swarm/data-access/format'
import type { OrderDraft } from '@/features/swarm/data-access/swarm-types'
import { describeOrder, every, usePlaceOrder } from '@/features/swarm/data-access/use-place-order'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { formatError } from '@/features/wallet/util/format-error'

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

export function SwarmFeatureOrder({ botId, order }: { botId?: string; order: OrderDraft }) {
  const { account, connect, onMainnet, place, switchToMainnet } = usePlaceOrder(botId)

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
        <Button onPress={switchToMainnet} size="lg">
          Switch to Mainnet
        </Button>
      ) : !account ? (
        <WalletUiConnectButton connect={connect} size="lg">
          Connect wallet
        </WalletUiConnectButton>
      ) : (
        <Button isDisabled={place.isPending} onPress={() => place.mutate(order)} size="lg">
          {place.isPending ? 'Waiting for your wallet…' : 'Sign and place order'}
        </Button>
      )}

      <Text className="text-center text-xs leading-5 text-muted">
        Orders by Jupiter. Your wallet opens once: approve the Jupiter sign-in (first time only) and the deposit. Not
        financial advice.
      </Text>
    </ScrollView>
  )
}
