import { useStore } from '@nanostores/react'
import {
  address as toAddress,
  getAddressEncoder,
  getBase64Decoder,
  type Address,
  type SignatureBytes,
  type Transaction,
  type TransactionSendingSigner,
} from '@solana/kit'
import { type Account, useMobileWallet } from '@wallet-ui/react-native-kit'
import { useMemo } from 'react'

import {
  $seekerAccount,
  $seekerAvailable,
  connectSeeker,
  disconnectSeeker,
  seekerSignAndSend,
  seekerSignMessage,
  seekerSignTransaction,
} from '@/features/wallet/data-access/seeker-wallet'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { useWalletSession } from '@/features/wallet/util/use-wallet-session'

type MobileWallet = ReturnType<typeof useMobileWallet>

/**
 * The wallet for the whole app. On a certified Seeker it goes through Seeker Connect (the device's own wallet);
 * everywhere else through Mobile Wallet Adapter. Same shape as useMobileWallet, plus `openWallet` for several
 * signatures in a row and `via` to say which path is in use.
 */
export function useHootWallet() {
  const mwa = useMobileWallet()
  const openMwa = useWalletSession()
  const seekerAvailable = useStore($seekerAvailable)
  const seekerAddress = useStore($seekerAccount)

  return useMemo(() => {
    if (!seekerAvailable) return { ...mwa, openWallet: openMwa, via: 'mwa' as const }
    const account: Account | undefined = seekerAddress
      ? {
          address: toAddress(seekerAddress),
          addressBase64: getBase64Decoder().decode(getAddressEncoder().encode(toAddress(seekerAddress))) as Account['addressBase64'],
          label: ellipsify(seekerAddress, 8),
        }
      : undefined
    const signMessages = (async (message: Uint8Array | Uint8Array[]) =>
      Array.isArray(message)
        ? Promise.all(message.map((item) => seekerSignMessage(item)))
        : seekerSignMessage(message)) as unknown as MobileWallet['signMessages']
    const signTransactions = (async (transaction: Transaction | Transaction[]) =>
      Array.isArray(transaction)
        ? Promise.all(transaction.map((item) => seekerSignTransaction(item)))
        : seekerSignTransaction(transaction)) as unknown as MobileWallet['signTransactions']
    const getTransactionSigner = (signerAddress: Address, minContextSlot: bigint): TransactionSendingSigner => ({
      address: signerAddress,
      signAndSendTransactions: async (transactions) =>
        (await seekerSignAndSend(transactions as readonly Transaction[], minContextSlot)) as SignatureBytes[],
    })
    return {
      ...mwa,
      account,
      accounts: account ? [account] : [],
      connect: connectSeeker as unknown as MobileWallet['connect'],
      disconnect: disconnectSeeker,
      getTransactionSigner: getTransactionSigner as MobileWallet['getTransactionSigner'],
      // Seeker Connect opens the wallet once per request; each is approved in the device's own wallet sheet.
      openWallet: (async (work) =>
        work({
          address: seekerAddress ?? '',
          signMessage: seekerSignMessage,
          signTransaction: seekerSignTransaction,
        })) as typeof openMwa,
      signMessages,
      signTransactions,
      via: 'seeker' as const,
    }
  }, [mwa, openMwa, seekerAvailable, seekerAddress])
}
