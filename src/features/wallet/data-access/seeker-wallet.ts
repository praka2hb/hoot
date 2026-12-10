import { getTransactionDecoder, getTransactionEncoder, type Transaction } from '@solana/kit'
import { atom } from 'nanostores'
import { Platform } from 'react-native'

import { API_URL } from '@/features/swarm/data-access/swarm-store'

// Seeker Connect: on a Solana Mobile certified device (Seeker) Hoot connects straight to the device's own wallet,
// with the "Connect with Seeker" button, instead of the generic wallet chooser. It is built on Mobile Wallet
// Adapter, so keys stay in the device's wallet and every signature is approved there. Other phones keep the
// standard Mobile Wallet Adapter flow.

type SeekerModule = typeof import('@solana-mobile/seeker-connect-react-native')

let loaded: Promise<SeekerModule | null> | null = null

/** The native module, or null on a build without it (iOS, Expo Go, or an older dev client). */
export function seekerModule() {
  loaded ??= Platform.OS === 'android' ? import('@solana-mobile/seeker-connect-react-native').catch(() => null) : Promise.resolve(null)
  return loaded
}

/** True on a certified Seeker, once checked at launch. Everything below only runs when it is. */
export const $seekerAvailable = atom(false)
/** The address connected through Seeker Connect, or null. */
export const $seekerAccount = atom<string | null>(null)

/** Checks the device once at launch and restores an earlier connection without opening the wallet. */
export async function initSeekerWallet() {
  const module = await seekerModule()
  if (!module) return
  try {
    // The wallet shows this host when it asks for consent; it must be https.
    await module.SeekerConnect.configure({ identity: { name: 'Hoot', uri: API_URL } })
    if ((await module.SeekerConnect.walletAvailability()) !== 'certified') return
    $seekerAvailable.set(true)
    const restored = await module.SeekerConnect.restore()
    $seekerAccount.set(restored?.accounts[0]?.address ?? null)
  } catch {
    // Seeker Connect is an upgrade; if it fails the app keeps the standard wallet flow.
    $seekerAvailable.set(false)
  }
}

async function client() {
  const module = await seekerModule()
  if (!module) throw new Error('Seeker Connect is not available in this build.')
  return module.SeekerConnect
}

export async function connectSeeker() {
  const authorization = await (await client()).connect()
  const address = authorization.accounts[0]?.address
  if (!address) throw new Error('The wallet returned no account.')
  $seekerAccount.set(address)
  return authorization
}

export async function disconnectSeeker() {
  await (await client()).disconnect()
  $seekerAccount.set(null)
}

function connectedAddress() {
  const address = $seekerAccount.get()
  if (!address) throw new Error('Connect your Seeker wallet first.')
  return address
}

export async function seekerSignMessage(message: Uint8Array) {
  const [signed] = await (await client()).signMessages([connectedAddress()], [message])
  if (!signed) throw new Error('The wallet did not sign the message.')
  return signed
}

export async function seekerSignTransaction(transaction: Transaction): Promise<Transaction> {
  const bytes = new Uint8Array(getTransactionEncoder().encode(transaction))
  const [signed] = await (await client()).signTransactions([bytes])
  if (!signed) throw new Error('The wallet did not sign the transaction.')
  return getTransactionDecoder().decode(signed)
}

/** Signs and submits in the wallet; returns each transaction's signature bytes. */
export async function seekerSignAndSend(transactions: readonly Transaction[], minContextSlot?: bigint) {
  const encoder = getTransactionEncoder()
  return (await client()).signAndSendTransactions(
    transactions.map((transaction) => new Uint8Array(encoder.encode(transaction))),
    minContextSlot === undefined ? undefined : { minContextSlot: Number(minContextSlot) },
  )
}
