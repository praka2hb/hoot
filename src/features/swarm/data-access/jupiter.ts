// Jupiter swap client: quotes and unsigned swap transactions. No React Native imports.
// Nothing here can move funds: it only asks Jupiter for a route and for a transaction the user's wallet must sign.

import { API_URL } from './swarm-store'

const BACKEND_JUPITER = `${API_URL}/jup/swap/v1`
const FALLBACK_JUPITER = 'https://lite-api.jup.ag/swap/v1'

async function fetchSwap(path: string, init: RequestInit) {
  const response = await fetch(`${BACKEND_JUPITER}${path}`, init)
  // Fall back only if an older backend deployment does not expose /jup/swap/v1 yet.
  if (response.status === 404 || response.status === 501) {
    return fetch(`${FALLBACK_JUPITER}${path}`, init)
  }
  return response
}

export const SOL_MINT = 'So11111111111111111111111111111111111111112'
export const LAMPORTS_PER_SOL = 1_000_000_000

export interface SwapQuote {
  inputMint: string
  inAmount: bigint
  /** Worst case the user can receive at the chosen slippage, in the output token's base units. */
  minOutAmount: bigint
  outAmount: bigint
  priceImpactPct: number
  /** Names of the venues on the route, in order. */
  route: string[]
  slippageBps: number
  /** The untouched quote, which Jupiter needs back to build the transaction. */
  raw: unknown
}

interface RawQuote {
  error?: string
  inAmount: string
  otherAmountThreshold: string
  outAmount: string
  priceImpactPct: string
  routePlan?: { swapInfo?: { label?: string } }[]
  slippageBps: number
}

async function readJson<T>(response: Response, what: string): Promise<T> {
  const text = await response.text()
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    body = undefined
  }
  if (!response.ok) {
    const reason = (body as { error?: string } | undefined)?.error
    throw new Error(reason ? `${what}: ${reason}` : `${what} failed (${response.status})`)
  }
  return body as T
}

/** Quote for spending `amount` base units of `inputMint` (SOL by default) on `outputMint`. */
export async function getSwapQuote({
  amount,
  inputMint = SOL_MINT,
  outputMint,
  slippageBps,
}: {
  amount: bigint
  inputMint?: string
  outputMint: string
  slippageBps: number
}): Promise<SwapQuote> {
  const query = `inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=${slippageBps}&restrictIntermediateTokens=true`
  const raw = await readJson<RawQuote>(
    await fetchSwap(`/quote?${query}`, { headers: { accept: 'application/json' } }),
    'No route for this swap',
  )
  return {
    inAmount: BigInt(raw.inAmount),
    inputMint,
    minOutAmount: BigInt(raw.otherAmountThreshold),
    outAmount: BigInt(raw.outAmount),
    priceImpactPct: Number(raw.priceImpactPct) * 100,
    raw,
    route: [...new Set((raw.routePlan ?? []).map((step) => step.swapInfo?.label).filter(Boolean) as string[])],
    slippageBps: raw.slippageBps,
  }
}

/** Unsigned, base64-encoded versioned transaction for a quote. The wallet named here is the only possible signer. */
export async function getSwapTransaction({ quote, userPublicKey }: { quote: SwapQuote; userPublicKey: string }) {
  const body = await readJson<{ swapTransaction?: string }>(
    await fetchSwap('/swap', {
      body: JSON.stringify({
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: 'high' } },
        quoteResponse: quote.raw,
        userPublicKey,
        wrapAndUnwrapSol: true,
      }),
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      method: 'POST',
    }),
    'Could not build the swap',
  )
  if (!body.swapTransaction) {
    throw new Error('Jupiter did not return a transaction for this swap.')
  }
  return body.swapTransaction
}

/** Turns "0.05" into lamports without floating point drift. Returns null for anything that is not a positive amount. */
export function parseSol(input: string): bigint | null {
  const value = input.trim().replace(',', '.')
  if (!/^\d*\.?\d{0,9}$/.test(value) || !/\d/.test(value)) {
    return null
  }
  const [whole = '', fraction = ''] = value.split('.')
  const lamports = BigInt(whole || '0') * BigInt(LAMPORTS_PER_SOL) + BigInt(fraction.padEnd(9, '0'))
  return lamports > 0n ? lamports : null
}

/** Formats base units as a decimal number for display. */
export function fromBaseUnits(amount: bigint, decimals: number) {
  return Number(amount) / 10 ** decimals
}
