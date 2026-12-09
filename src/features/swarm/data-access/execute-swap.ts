import {
  type Address,
  getBase58Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  type TransactionSendingSigner,
} from '@solana/kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'

import { getSwapTransaction, LAMPORTS_PER_SOL, SOL_MINT, type SwapQuote } from './jupiter'

/** Kept back for network fees and the rent of a new token account. */
export const SOL_RESERVE_LAMPORTS = BigInt(0.004 * LAMPORTS_PER_SOL)

/**
 * Builds the swap for a quote and hands it to the wallet through Mobile Wallet Adapter.
 * The wallet shows the transaction, the user approves or rejects it there, and the wallet submits it.
 */
export async function executeSwap({
  address,
  client,
  getTransactionSigner,
  quote,
}: {
  address: Address
  client: SolanaClient
  getTransactionSigner: (address: Address, minContextSlot: bigint) => TransactionSendingSigner
  quote: SwapQuote
}) {
  const [{ value: balance }, slot] = await Promise.all([
    client.rpc.getBalance(address, { commitment: 'confirmed' }).send(),
    client.rpc.getSlot({ commitment: 'confirmed' }).send(),
  ])
  // Spending SOL needs the amount plus fees; selling a token needs only the fees.
  const needed = (quote.inputMint === SOL_MINT ? quote.inAmount : 0n) + SOL_RESERVE_LAMPORTS
  if (balance < needed) {
    throw new Error(
      quote.inputMint === SOL_MINT
        ? 'Not enough SOL for this amount plus network fees.'
        : 'Not enough SOL left for network fees.',
    )
  }

  const encoded = await getSwapTransaction({ quote, userPublicKey: address })
  const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(encoded))
  const signer = getTransactionSigner(address, slot)
  const [signatureBytes] = await signer.signAndSendTransactions([
    transaction as Parameters<TransactionSendingSigner['signAndSendTransactions']>[0][number],
  ])
  if (!signatureBytes) {
    throw new Error('The wallet did not return a signature.')
  }
  return getBase58Decoder().decode(signatureBytes)
}
