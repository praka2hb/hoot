import type { Transaction } from '@solana/kit'
import { MobileWalletProviderContext, useAuthorization, useMobileWallet } from '@wallet-ui/react-native-kit'
import { useCallback, useContext } from 'react'

import type { OpenWallet, WalletSession } from '@/features/swarm/data-access/jupiter-orders'

interface MwaWallet {
  signMessages(request: { addresses: string[]; payloads: Uint8Array[] }): Promise<Uint8Array[]>
  signTransactions(request: { transactions: Transaction[] }): Promise<Transaction[]>
}

/**
 * Opens one Mobile Wallet Adapter session and runs `work` inside it. Every signing request in it is approved in
 * the wallet in a row, so the user switches to the wallet once instead of once per request.
 */
export function useWalletSession(): OpenWallet {
  const ctx = useContext(MobileWalletProviderContext)
  const { authorizeSession } = useAuthorization(ctx)
  // connectAnd returns whatever the callback returns; its published type is narrower than that.
  const connectAnd = useMobileWallet().connectAnd as unknown as <T>(work: (wallet: unknown) => Promise<T>) => Promise<T>
  return useCallback(
    <T>(work: (session: WalletSession) => Promise<T>) =>
      connectAnd(async (raw: unknown) => {
        const wallet = raw as MwaWallet
        const account = await authorizeSession(raw as Parameters<typeof authorizeSession>[0])
        return work({
          address: String(account.address),
          signMessage: async (message) => {
            const [signed] = await wallet.signMessages({ addresses: [account.addressBase64], payloads: [message] })
            if (!signed) throw new Error('The wallet did not sign the message.')
            return signed
          },
          signTransaction: async (transaction) => {
            const [signed] = await wallet.signTransactions({ transactions: [transaction] })
            if (!signed) throw new Error('The wallet did not sign the transaction.')
            return signed
          },
        })
      }),
    [authorizeSession, connectAnd],
  ) as OpenWallet
}
