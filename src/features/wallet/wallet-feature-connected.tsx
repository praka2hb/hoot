import Ionicons from '@expo/vector-icons/Ionicons'
import { type Account, getExplorerUrl, type useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { useToast } from 'heroui-native/toast'
import type { ComponentProps } from 'react'
import { Alert, Share, View } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { haptic } from '@/features/shell/data-access/haptic'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeading } from '@/features/shell/ui/shell-ui-heading'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'
import { timeAgo } from '@/features/swarm/data-access/format'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useGetTransactionSignatures } from '@/features/wallet/data-access/use-get-transaction-signatures'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'

const RECENT = 5

function formatSol(lamports: bigint) {
  return (Number(lamports) / 1e9).toLocaleString(undefined, { maximumFractionDigits: 4 })
}

function Action({
  icon,
  label,
  onPress,
}: {
  icon: ComponentProps<typeof Ionicons>['name']
  label: string
  onPress(): void
}) {
  const { foregroundColor, glass } = useTheme()
  return (
    <ShellUiPress
      accessibilityLabel={label}
      accessibilityRole="button"
      className="items-center gap-2"
      onPress={onPress}
    >
      <View className="h-14 w-14 items-center justify-center rounded-full" style={glass}>
        <Ionicons color={foregroundColor} name={icon} size={21} />
      </View>
      <Text className="text-xs font-medium text-muted">{label}</Text>
    </ShellUiPress>
  )
}

export function WalletFeatureConnected({
  account,
  wallet,
}: {
  account: Account
  wallet: ReturnType<typeof useMobileWallet>
}) {
  const { glass, mutedColor } = useTheme()
  const { cluster } = useAppCluster()
  const router = useRouter()
  const { toast } = useToast()
  const balance = useGetBalance(account.address)
  const activity = useGetTransactionSignatures(account.address)
  const { data: skrDomain } = useGetPrimarySkrDomain(account.address)
  const { data: isSeekerVerified } = useHasSeekerGenesisToken(account.address)
  const value = balance.data?.value
  // A failed refetch keeps the last value, so say so rather than passing it off as current.
  const isStale = value !== undefined && balance.isError
  const recent = (activity.data ?? []).slice(0, RECENT)

  function disconnect() {
    Alert.alert('Disconnect wallet?', undefined, [
      { style: 'cancel', text: 'Cancel' },
      {
        onPress: () =>
          void wallet.disconnect().catch((error: unknown) =>
            toast.show({
              description: formatError(error),
              label: 'Could not disconnect wallet',
              placement: 'bottom',
              variant: 'danger',
            }),
          ),
        style: 'destructive',
        text: 'Disconnect',
      },
    ])
  }

  return (
    <>
      <View className="items-center gap-4 rounded-[32px] px-6 py-7" style={glass}>
        <SwarmUiAvatar avatar={{ color: '#8B5CF6', shape: 'diamond' }} float size={76} />
        <View className="items-center gap-2">
          <Text className="text-base font-semibold text-foreground">
            {skrDomain ?? account.label ?? 'Mobile wallet'}
          </Text>
          <View className="flex-row items-center gap-2">
            <ShellUiPress
              accessibilityHint="Shares the address"
              accessibilityRole="button"
              className="flex-row items-center gap-1.5 rounded-full bg-default px-3 py-1.5"
              onPress={() => {
                haptic()
                void Share.share({ message: account.address })
              }}
            >
              <Text className="font-mono text-xs text-muted">{ellipsify(account.address)}</Text>
              <Ionicons color={mutedColor} name="share-outline" size={12} />
            </ShellUiPress>
            {isSeekerVerified ? (
              <View className="rounded-full bg-green-500/15 px-3 py-1.5">
                <Text className="text-xs font-semibold text-green-700 dark:text-green-400">Seeker verified</Text>
              </View>
            ) : null}
          </View>
        </View>
        <View className="items-center">
          <View className="flex-row items-end gap-2">
            <Text className="text-[44px] font-bold tracking-tight text-foreground">
              {value !== undefined ? formatSol(value) : balance.isError ? '—' : '···'}
            </Text>
            <Text className="pb-2.5 text-lg font-semibold text-muted">SOL</Text>
          </View>
          {isStale ? <Text className="text-xs text-muted">Last known value · refresh failed</Text> : null}
          {balance.isError && !isStale ? (
            <Text className="text-center text-xs text-red-600 dark:text-red-400">{formatError(balance.error)}</Text>
          ) : null}
        </View>
      </View>

      <View className="flex-row justify-center gap-8">
        <Action
          icon={balance.isFetching ? 'sync-outline' : 'refresh-outline'}
          label="Refresh"
          onPress={() => {
            haptic()
            void balance.refetch()
            void activity.refetch()
          }}
        />
        <Action icon="time-outline" label="Activity" onPress={() => router.push('/wallet/activity')} />
        <Action icon="power-outline" label="Disconnect" onPress={disconnect} />
      </View>

      {recent.length ? (
        <View className="gap-3">
          <ShellUiHeading className="px-1">Recent</ShellUiHeading>
          <View className="rounded-[30px] px-2 py-1.5" style={glass}>
            {recent.map((transaction) => (
              <ShellUiPress
                accessibilityHint="Opens this transaction in the explorer"
                accessibilityRole="link"
                className="flex-row items-center gap-3 rounded-3xl px-2 py-3"
                key={transaction.signature}
                onPress={() =>
                  void Linking.openURL(
                    getExplorerUrl({
                      network: { id: cluster.id, url: cluster.url },
                      path: `/tx/${transaction.signature}`,
                      provider: 'solana',
                    }),
                  )
                }
              >
                <View
                  className={
                    transaction.err
                      ? 'h-10 w-10 items-center justify-center rounded-full bg-red-500/15'
                      : 'h-10 w-10 items-center justify-center rounded-full bg-green-500/15'
                  }
                >
                  <Ionicons
                    color={transaction.err ? '#DC2626' : '#16A34A'}
                    name={transaction.err ? 'close' : 'checkmark'}
                    size={18}
                  />
                </View>
                <View className="flex-1 gap-0.5">
                  <Text className="font-mono text-sm font-semibold text-foreground">
                    {ellipsify(transaction.signature)}
                  </Text>
                  <Text className="text-xs text-muted">
                    {transaction.blockTime === null
                      ? 'Time unavailable'
                      : timeAgo(Number(transaction.blockTime) * 1000)}
                  </Text>
                </View>
                <Ionicons color={mutedColor} name="open-outline" size={16} />
              </ShellUiPress>
            ))}
          </View>
        </View>
      ) : null}
    </>
  )
}
