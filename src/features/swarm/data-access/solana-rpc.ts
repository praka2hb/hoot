// Minimal JSON-RPC reads for the wallet bots. Plain fetch so the runners stay runnable in Node.

const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']

async function rpc<T>(rpcUrl: string, method: string, params: unknown[]): Promise<T> {
  const response = await fetch(rpcUrl, {
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })
  if (response.status === 429) {
    throw new Error('Solana RPC rate limit hit. Add your own RPC URL in Settings for steadier wallet bots.')
  }
  if (!response.ok) {
    throw new Error(`Solana RPC ${method} failed (${response.status})`)
  }
  const json = (await response.json()) as { error?: { message: string }; result: T }
  if (json.error) {
    throw new Error(`Solana RPC ${method}: ${json.error.message}`)
  }
  return json.result
}

export interface SignatureInfo {
  signature: string
  blockTime: number | null
  err: unknown
}

export function getSignatures(rpcUrl: string, address: string, limit: number) {
  return rpc<SignatureInfo[]>(rpcUrl, 'getSignaturesForAddress', [address, { commitment: 'confirmed', limit }])
}

export interface WalletMove {
  signature: string
  blockTime: number | null
  solDelta: number
  tokenDeltas: { mint: string; delta: number }[]
}

/** What one transaction did to `wallet`: its SOL change and each token balance change. */
export async function getWalletMove(rpcUrl: string, wallet: string, signature: string): Promise<WalletMove | null> {
  const tx = await rpc<Record<string, any> | null>(rpcUrl, 'getTransaction', [
    signature,
    { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
  ])
  if (!tx?.meta) {
    return null
  }

  const keys: string[] = (tx.transaction?.message?.accountKeys ?? []).map((key: any) =>
    typeof key === 'string' ? key : key.pubkey,
  )
  const index = keys.indexOf(wallet)
  const solDelta = index >= 0 ? (tx.meta.postBalances[index] - tx.meta.preBalances[index]) / 1e9 : 0

  const balances = new Map<string, number>()
  for (const [list, sign] of [
    [tx.meta.preTokenBalances, -1],
    [tx.meta.postTokenBalances, 1],
  ] as const) {
    for (const entry of list ?? []) {
      if (entry.owner === wallet) {
        const amount = Number(entry.uiTokenAmount?.uiAmountString ?? 0)
        balances.set(entry.mint, (balances.get(entry.mint) ?? 0) + sign * amount)
      }
    }
  }

  return {
    blockTime: tx.blockTime ?? null,
    signature,
    solDelta,
    tokenDeltas: [...balances].filter(([, delta]) => delta !== 0).map(([mint, delta]) => ({ delta, mint })),
  }
}

/** SOL held by a wallet, in whole SOL. */
export async function getSolBalance(rpcUrl: string, wallet: string): Promise<number> {
  const result = await rpc<{ value: number }>(rpcUrl, 'getBalance', [wallet, { commitment: 'confirmed' }])
  return result.value / 1e9
}

export interface Holding {
  mint: string
  amount: number
}

export async function getHoldings(rpcUrl: string, wallet: string): Promise<Holding[]> {
  const totals = new Map<string, number>()
  for (const programId of TOKEN_PROGRAMS) {
    const result = await rpc<{ value: { account: { data: { parsed: { info: any } } } }[] }>(
      rpcUrl,
      'getTokenAccountsByOwner',
      [wallet, { programId }, { encoding: 'jsonParsed' }],
    )
    for (const item of result.value) {
      const info = item.account.data.parsed.info
      const amount = Number(info.tokenAmount?.uiAmountString ?? 0)
      if (amount > 0) {
        totals.set(info.mint, (totals.get(info.mint) ?? 0) + amount)
      }
    }
  }
  return [...totals].map(([mint, amount]) => ({ amount, mint }))
}

/** True when the address is an SPL token mint (owned by a token program with mint-sized data). */
export async function isTokenMint(rpcUrl: string, address: string): Promise<boolean> {
  const result = await rpc<{ value: { owner: string; data: { parsed?: { type?: string } } } | null }>(
    rpcUrl,
    'getAccountInfo',
    [address, { encoding: 'jsonParsed' }],
  )
  return Boolean(
    result.value && TOKEN_PROGRAMS.includes(result.value.owner) && result.value.data?.parsed?.type === 'mint',
  )
}
