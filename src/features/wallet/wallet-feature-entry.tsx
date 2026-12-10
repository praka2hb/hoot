import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ShellUiBlurScreen } from '@/features/shell/ui/shell-ui-blur-screen'
import { ClusterUiSelect } from '@/features/cluster/ui/cluster-ui-select'
import { ShellUiHeading } from '@/features/shell/ui/shell-ui-heading'
import { SwarmUiAvatar } from '@/features/swarm/ui/swarm-ui-avatar'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { WalletFeatureConnected } from '@/features/wallet/wallet-feature-connected'

const WALLET_COLORS = ['#8B5CF6', '#3B82F6']

export function WalletFeatureEntry() {
  const wallet = useHootWallet()
  const { account, connect } = wallet
  const insets = useSafeAreaInsets()

  return (
    <ShellUiBlurScreen>
      <View className="flex-row items-center justify-between px-5 pb-3" style={{ paddingTop: insets.top + 14 }}>
        <ShellUiHeading page>Wallet</ShellUiHeading>
        <ClusterUiSelect contentWidth={280} triggerClassName="min-w-32 rounded-full px-4 py-2.5" />
      </View>
      {account ? (
        <ScrollView
          contentContainerClassName="gap-6 px-4 pt-2"
          contentContainerStyle={{ paddingBottom: insets.bottom + 64 }}
          showsVerticalScrollIndicator={false}
        >
          <WalletFeatureConnected account={account} wallet={wallet} />
        </ScrollView>
      ) : (
        <View className="flex-1 items-center justify-center gap-7 px-8 pb-28">
          <SwarmUiAvatar avatar={{ color: WALLET_COLORS[0], shape: 'diamond' }} float size={132} />
          <ShellUiHeading className="text-center">Connect Your Wallet</ShellUiHeading>
          <WalletUiConnectButton connect={connect} />
        </View>
      )}
    </ShellUiBlurScreen>
  )
}
