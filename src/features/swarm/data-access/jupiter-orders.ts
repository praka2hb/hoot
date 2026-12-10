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

/** The Jupiter sign-in, kept in memory only: never written to storage or logs. */
let session: { expiresAt: number; token: string; wallet: string } | null = null

export function forgetOrderSession() {
  session = null
}

export function hasOrderSession(wallet: string) {
  return session?.wallet === wallet && session.expiresAt > Date.now()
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
    if (response.status === 401) session = null
    const message = body?.error || body?.message || `Jupiter answered ${response.status}.`
    throw Object.assign(new Error(friendly(message)), { status: response.status })
  }
  return body
}

function friendly(message: string) {
  if (/at least 10 USD/i.test(message)) return 'Jupiter needs at least $10 per order or per DCA round.'
  if (/Maximum of 10 active/i.test(message)) return 'Jupiter allows 10 open DCA orders per wallet. Cancel one first.'
  if (/insufficient|not enough/i.test(message)) return 'Not enough balance in your wallet for this deposit and fees.'
  return message
}

/** Signs Jupiter's sign-in challenge with the wallet; one wallet prompt, then good for about a day. */
export async function signInToOrders(wallet: string, signMessage: SignMessage) {
  if (hasOrderSession(wallet)) return session!.token
  const { challenge } = await call<{ challenge: string }>('/auth/challenge', {
    body: { type: 'message', walletPubkey: wallet },
  })
  const message = new TextEncoder().encode(challenge)
  const signed = await signMessage(message)
  // Wallets return the bare signature or the message with the signature appended.
  const signature = signed.length === SIGNATURE_BYTES ? signed : signed.slice(-SIGNATURE_BYTES)
  const verified = await call<{ accessToken?: string; token?: string }>('/auth/verify', {
    body: { signature: getBase58Decoder().decode(signature), type: 'message', walletPubkey: wallet },
  })
  const token = verified.token ?? verified.accessToken
  if (!token) throw new Error('Jupiter did not sign you in. Try again.')
  // The token lasts 24h; refresh well before that.
  session = { expiresAt: Date.now() + 20 * 3_600_000, token, wallet }
  return token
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
 * Places the order: sign in (if needed), make sure the vault exists, craft the deposit, have the wallet sign it,
 * and hand the signed deposit to Jupiter, which lands it and opens the order in one step.
 */
export async function placeOrder({
  order,
  signMessage,
  signTransaction,
  wallet,
}: {
  order: OrderDraft
  signMessage: SignMessage
  signTransaction: SignTransaction
  wallet: string
}) {
  const input = ORDER_INPUTS[order.inputSymbol]
  if (!input || input.mint !== order.inputMint) throw new Error('This order pays with a token Hoot does not allow.')
  const token = await signInToOrders(wallet, signMessage)
  const vault = await ensureVault(token)
  const inputAmount = toBaseUnits(order.inputAmount, input.decimals)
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
  const depositSignedTx = await signBase64(deposit.transaction, signTransaction)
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
