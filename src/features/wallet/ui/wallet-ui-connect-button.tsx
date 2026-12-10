import { useStore } from '@nanostores/react'
import { SeekerConnectButton } from '@solana-mobile/seeker-connect-react-native'
import { useToast } from 'heroui-native/toast'
import type { PropsWithChildren } from 'react'
import { useColorScheme } from 'react-native'

import { Text } from '@/features/shell/ui/text'
import { ShellUiPress } from '@/features/shell/ui/shell-ui-press'

import { formatError } from '@/features/wallet/util/format-error'
import { $seekerAvailable } from '@/features/wallet/data-access/seeker-wallet'

const WALLET_CONNECT_TOAST_ID = 'wallet-connect-error'

function getErrorCode(error: unknown) {
  if (error !== null && typeof error === 'object' && 'code' in error) {
    return String(error.code)
  }

  return ''
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }

  if (error !== null && typeof error === 'object' && 'message' in error) {
    return String(error.message)
  }

  return typeof error === 'string' ? error : ''
}

function isWalletConnectionCanceled(error: unknown) {
  const code = getErrorCode(error)
  const message = getErrorMessage(error)

  return (
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    code === 'Session not established: Local association cancelled by user' ||
    message.includes('CancellationException') ||
    message.includes('Local association cancelled by user')
  )
}

export function WalletUiConnectButton({
  children = 'Connect Wallet',
  connect,
  size,
  secondary = false,
}: PropsWithChildren<{ connect: () => Promise<unknown>; secondary?: boolean; size?: 'lg' | 'md' | 'sm' }>) {
  const { toast } = useToast()

  async function handleConnect() {
    try {
      toast.hide(WALLET_CONNECT_TOAST_ID)
      await connect()
    } catch (error) {
      const isCanceled = isWalletConnectionCanceled(error)

      toast.show({
        actionLabel: 'Try again',
        description: isCanceled
          ? 'The wallet connection request was dismissed before authorization completed.'
          : formatError(error),
        duration: 'persistent',
        id: WALLET_CONNECT_TOAST_ID,
        label: isCanceled ? 'Wallet connection canceled' : 'Could not connect wallet',
        onActionPress: ({ hide }) => {
          hide(WALLET_CONNECT_TOAST_ID)
          void handleConnect()
        },
        placement: 'bottom',
        variant: isCanceled ? 'warning' : 'danger',
      })
    }
  }

  const seeker = useStore($seekerAvailable)
  const scheme = useColorScheme()
  if (seeker && !secondary) {
    // On a Seeker, the device's own "Connect with Seeker" button, drawn natively.
    return (
      <SeekerConnectButton
        onPress={() => void handleConnect()}
        style={{ alignSelf: 'stretch', height: 56 }}
        theme={scheme === 'dark' ? 'dark' : 'light'}
      />
    )
  }

  return (
    <ShellUiPress
      accessibilityRole="button"
      className={
        secondary
          ? 'items-center justify-center rounded-full border border-foreground px-4 py-2.5'
          : size === 'sm'
            ? 'rounded-full bg-accent px-5 py-2.5'
            : size === 'lg'
              ? 'items-center rounded-full bg-accent px-8 py-4'
              : 'rounded-full bg-accent px-8 py-4'
      }
      onPress={() => void handleConnect()}
    >
      <Text
        className={
          secondary ? 'text-sm font-semibold text-foreground' : 'text-base font-semibold text-accent-foreground'
        }
      >
        {children}
      </Text>
    </ShellUiPress>
  )
}
