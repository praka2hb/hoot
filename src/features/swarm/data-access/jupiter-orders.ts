import {
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  getTransactionEncoder,
  type Transaction,
} from '@solana/kit'

import { API_URL } from './swarm-store'
import { ORDER_INPUTS, type OrderDraft } from './swarm-types'

// Jupiter Trigger V2 (limit orders and DCA), through Hoot's backend so the Jupiter API key stays there.
// Custody: the deposit moves funds from the user's wallet into their own Jupiter vault, where Jupiter's keeper
// fills the order. Hoot never holds keys or funds; every deposit and withdrawal is signed in the user's wallet.

const BASE = `${API_URL}/jup/trigger`
const SIGNATURE_BYTES = 64

export type SignMessage = (message: Uint8Array) => Promise<Uint8Array>
export type SignTransaction = (transaction: Transaction) => Promise<Transaction>

/** One open wallet session: every request in it is approved in the wallet without switching back to Hoot. */
export interface WalletSession {
  address: string
  signMessage: SignMessage
  signTransaction: SignTransaction
}
export type OpenWallet = <T>(work: (session: WalletSession) => Promise<T>) => Promise<T>

interface SignIn {
  expiresAt: number
  token: string
  wallet: string
}

// The Jupiter sign-in lasts 24h. It is kept in memory and in the phone's secure storage (Android Keystore), never
// in plain storage or logs. It can view, edit and cancel orders, but it cannot withdraw funds: that always takes
// a transaction the wallet signs.
const STORE_KEY = 'hoot.jupiter.signin'
let signIn: SignIn | null = null
let restored = false

async function secureStore() {
  try {
    return await import('expo-secure-store')
  } catch {
    // A build without the native module keeps the sign-in in memory only.
    return null
  }
}

function save(next: SignIn | null) {
  signIn = next
  void secureStore().then((store) =>
    next
      ? store?.setItemAsync(STORE_KEY, JSON.stringify(next)).catch(() => undefined)
      : store?.deleteItemAsync(STORE_KEY).catch(() => undefined),
  )
}

export function forgetOrderSession() {
  save(null)
}

export function hasOrderSession(wallet: string) {
  return signIn?.wallet === wallet && signIn.expiresAt > Date.now()
}

/** The sign-in for this wallet, from memory or secure storage, when one is still valid. */
export async function restoreOrderSession(wallet: string) {
  if (!restored) {
    restored = true
    const raw = await (await secureStore())?.getItemAsync(STORE_KEY).catch(() => null)
    try {
      const stored = raw ? (JSON.parse(raw) as SignIn) : null
      if (stored?.token && !signIn) signIn = stored
    } catch {
      // A damaged entry is ignored and replaced at the next sign-in.
    }
  }
  return hasOrderSession(wallet) ? signIn!.token : null
}

async function call<T>(path: string, init: { body?: unknown; method?: 'GET' | 'POST'; token?: string } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    headers: {
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
  })
  const body = (await response.json().catch(() => null)) as (T & { error?: string; message?: string }) | null
  if (!response.ok || !body) {
    if (response.status === 401) save(null)
    const message = body?.error || body?.message || `Jupiter answered ${response.status}.`
    throw Object.assign(new Error(friendly(message)), { status: response.status })
  }
  return body
}

function friendly(message: string) {
  if (/at least 10 USD/i.test(message)) return 'Jupiter needs at least $10 per order or per DCA round.'
  if (/Maximum of 10 active/i.test(message)) return 'Jupiter allows 10 open DCA orders per wallet. Cancel one first.'
  if (/insufficient|not enough|0x1\b/i.test(message)) return 'Not enough balance in your wallet for this deposit and fees.'
  return message
}

function challengeFor(wallet: string) {
  return call<{ challenge: string }>('/auth/challenge', { body: { type: 'message', walletPubkey: wallet } }).then(
    (body) => body.challenge,
  )
}

async function verify(wallet: string, challenge: string, signMessage: SignMessage) {
  const signed = await signMessage(new TextEncoder().encode(challenge))
  // Wallets return the bare signature or the message with the signature appended.
  const signature = signed.length === SIGNATURE_BYTES ? signed : signed.slice(-SIGNATURE_BYTES)
  const verified = await call<{ accessToken?: string; token?: string }>('/auth/verify', {
    body: { signature: getBase58Decoder().decode(signature), type: 'message', walletPubkey: wallet },
  })
  const token = verified.token ?? verified.accessToken
  if (!token) throw new Error('Jupiter did not sign you in. Try again.')
  // The token lasts 24h; sign in again a little before that.
  save({ expiresAt: Date.now() + 20 * 3_600_000, token, wallet })
  return token
}

/** Signs Jupiter's sign-in challenge with the wallet. Signing in moves no funds. */
export async function signInToOrders(wallet: string, signMessage: SignMessage) {
  return (await restoreOrderSession(wallet)) ?? verify(wallet, await challengeFor(wallet), signMessage)
}

/** The user's Jupiter vault address, registering one on first use. */
async function ensureVault(token: string) {
  try {
    return (await call<{ vaultPubkey: string }>('/vault', { token })).vaultPubkey
  } catch (error) {
    if ((error as { status?: number }).status !== 404) throw error
    return (await call<{ vaultPubkey: string }>('/vault/register', { token })).vaultPubkey
  }
}

async function signBase64(transaction: string, signTransaction: SignTransaction) {
  const decoded = getTransactionDecoder().decode(getBase64Encoder().encode(transaction))
  const signed = await signTransaction(decoded)
  return getBase64Decoder().decode(getTransactionEncoder().encode(signed))
}

export function toBaseUnits(amount: number, decimals: number) {
  const [whole, fraction = ''] = amount.toFixed(decimals).split('.')
  return (BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0')).toString()
}

/**
 * Places the order in one trip to the wallet: inside a single wallet session it signs in to Jupiter (when needed),
 * makes sure the vault exists, crafts the deposit and has the wallet sign it. Back in Hoot, the signed deposit
 * goes to Jupiter, which lands it and opens the order in one step.
 */
export async function placeOrder({ openWallet, order, wallet }: { openWallet: OpenWallet; order: OrderDraft; wallet: string }) {
  const input = ORDER_INPUTS[order.inputSymbol]
  if (!input || input.mint !== order.inputMint) throw new Error('This order pays with a token Hoot does not allow.')
  const inputAmount = toBaseUnits(order.inputAmount, input.decimals)
  // Fetched before the wallet opens, so the wallet waits as little as possible.
  const saved = await restoreOrderSession(wallet)
  const challenge = saved ? null : await challengeFor(wallet)
  const { deposit, depositSignedTx, token, vault } = await openWallet(async (session) => {
    if (session.address !== wallet) throw new Error('The wallet that opened is not the one connected in Hoot.')
    const token = saved ?? (await verify(wallet, challenge!, session.signMessage))
    const vault = await ensureVault(token)
    const deposit = await call<{ requestId: string; transaction: string }>('/deposit/craft', {
      body: {
        amount: inputAmount,
        inputMint: order.inputMint,
        orderType: order.kind === 'dca' ? 'dca' : 'price',
        outputMint: order.outputMint,
        userAddress: wallet,
        ...(order.kind === 'limit' ? { orderSubType: 'single' } : {}),
      },
      token,
    })
    return { deposit, depositSignedTx: await signBase64(deposit.transaction, session.signTransaction), token, vault }
  })
  const common = {
    depositRequestId: deposit.requestId,
    depositSignedTx,
    inputAmount,
    inputMint: order.inputMint,
    outputMint: order.outputMint,
    userPubkey: wallet,
  }
  if (order.kind === 'dca') {
    const placed = await call<{ id: string; txSignature: string }>('/orders/dca', {
      body: {
        ...common,
        intervalSeconds: order.intervalSeconds,
        orderCount: order.rounds,
        orderType: 'time_based',
      },
      token,
    })
    return { ...placed, endsAt: Date.now() + (order.rounds ?? 2) * (order.intervalSeconds ?? 0) * 1000, vault }
  }
  const expiresAt = Date.now() + (order.expiresDays ?? 30) * 86_400_000
  const placed = await call<{ id: string; txSignature: string }>('/orders/price', {
    body: {
      ...common,
      expiresAt,
      orderType: 'single',
      triggerCondition: order.triggerCondition,
      triggerMint: order.outputMint,
      triggerPriceUsd: order.triggerPriceUsd,
      // Buying a dip uses Jupiter's automatic slippage; a breakout buy would default to 20%, so cap it at 3%.
      ...(order.triggerCondition === 'above' ? { slippageBps: 300 } : {}),
    },
    token,
  })
  return { ...placed, endsAt: expiresAt, vault }
}

export interface OpenOrder {
  id: string
  kind: 'dca' | 'limit'
  inputMint: string
  outputMint: string
  /** Base units still in the vault. */
  remaining: string
  /** Human state: open, pending, executing, pending_withdraw. */
  state: string
  triggerCondition?: 'above' | 'below'
  triggerPriceUsd?: number
  roundsFilled?: number
  rounds?: number
  nextFillAt?: string
  expiresAt?: number
}

/** Orders that still hold funds in the vault: open, filling, or waiting for a signed withdrawal. */
export async function listOpenOrders(token: string): Promise<OpenOrder[]> {
  type Price = {
    id: string
    orderState: string
    inputMint: string
    outputMint: string
    remainingInputAmount: string
    triggerCondition?: 'above' | 'below'
    triggerPriceUsd?: number
    expiresAt?: number
  }
  type Dca = {
    id: string
    displayState: string
    inputMint: string
    outputMint: string
    inputAmountRemaining: string
    roundsFilled: number
    numberOfRounds: number
    nextFillAt?: string
  }
  const [price, dca] = await Promise.all([
    call<{ orders: Price[] }>('/orders/history?state=active&limit=50', { token }),
    call<{ orders: Dca[] }>('/orders/history/dca?state=active&limit=50', { token }),
  ])
  return [
    ...dca.orders.map(
      (order): OpenOrder => ({
        id: order.id,
        inputMint: order.inputMint,
        kind: 'dca',
        nextFillAt: order.nextFillAt,
        outputMint: order.outputMint,
        remaining: order.inputAmountRemaining,
        rounds: order.numberOfRounds,
        roundsFilled: order.roundsFilled,
        state: order.displayState,
      }),
    ),
    ...price.orders.map(
      (order): OpenOrder => ({
        expiresAt: order.expiresAt,
        id: order.id,
        inputMint: order.inputMint,
        kind: 'limit',
        outputMint: order.outputMint,
        remaining: order.remainingInputAmount,
        state: order.orderState,
        triggerCondition: order.triggerCondition,
        triggerPriceUsd: order.triggerPriceUsd,
      }),
    ),
  ]
}

/** Cancels an order and returns the unfilled funds to the wallet: Jupiter crafts the withdrawal, the wallet signs it. */
export async function cancelOrder({
  order,
  signTransaction,
  token,
}: {
  order: Pick<OpenOrder, 'id' | 'kind'>
  signTransaction: SignTransaction
  token: string
}) {
  const path = order.kind === 'dca' ? 'dca' : 'price'
  const id = encodeURIComponent(order.id)
  const started = await call<{ requestId: string; transaction: string }>(`/orders/${path}/cancel/${id}`, {
    method: 'POST',
    token,
  })
  const signedTransaction = await signBase64(started.transaction, signTransaction)
  return call<{ id: string; txSignature: string }>(`/orders/${path}/confirm-cancel/${id}`, {
    body: { cancelRequestId: started.requestId, signedTransaction },
    token,
  })
}
