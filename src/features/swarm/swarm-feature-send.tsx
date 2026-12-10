import {
  AccountRole,
  type Address,
  address,
  appendTransactionMessageInstruction,
  assertIsTransactionMessageWithSingleSendingSigner,
  createTransactionMessage,
  getBase58Decoder,
  getU32Encoder,
  getU64Encoder,
  type Instruction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  type TransactionSendingSigner,
} from '@solana/kit'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { Button } from 'heroui-native/button'
import { useState } from 'react'
import { Linking, ScrollView, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useHootWallet } from '@/features/wallet/util/use-hoot-wallet'
import { Text, TextInput } from '@/features/shell/ui/text'
import { SOL_RESERVE_LAMPORTS } from '@/features/swarm/data-access/execute-swap'
import { fmtAmount, short } from '@/features/swarm/data-access/format'
import { LAMPORTS_PER_SOL, parseSol } from '@/features/swarm/data-access/jupiter'
import { addMessage } from '@/features/swarm/data-access/swarm-store'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { formatError } from '@/features/wallet/util/format-error'

const MAINNET = 'solana:mainnet' as SolanaClusterId
const SYSTEM_PROGRAM = address('11111111111111111111111111111111')
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

/** The System Program's transfer instruction: index 2, then the amount in lamports. */
function transferInstruction(from: TransactionSendingSigner, to: Address, lamports: bigint): Instruction {
  const data = new Uint8Array(12)
  data.set(getU32Encoder().encode(2), 0)
  data.set(getU64Encoder().encode(lamports), 4)
  return {
    accounts: [
      { address: from.address, role: AccountRole.WRITABLE_SIGNER, signer: from },
      { address: to, role: AccountRole.WRITABLE },
    ],
    data,
    programAddress: SYSTEM_PROGRAM,
  } as Instruction
}

async function sendSol({
  client,
  from,
  getTransactionSigner,
  lamports,
  to,
}: {
  client: SolanaClient
  from: Address
  getTransactionSigner: (address: Address, minContextSlot: bigint) => TransactionSendingSigner
  lamports: bigint
  to: Address
}) {
  const [{ value: balance }, { context, value: blockhash }] = await Promise.all([
    client.rpc.getBalance(from, { commitment: 'confirmed' }).send(),
    client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
  ])
  if (balance < lamports + SOL_RESERVE_LAMPORTS) {
    throw new Error('Not enough SOL for this amount plus network fees.')
  }
  const signer = getTransactionSigner(from, context.slot)
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (draft) => setTransactionMessageFeePayerSigner(signer, draft),
    (draft) => setTransactionMessageLifetimeUsingBlockhash(blockhash, draft),
    (draft) => appendTransactionMessageInstruction(transferInstruction(signer, to, lamports), draft),
  )
  assertIsTransactionMessageWithSingleSendingSigner(message)
  const signature = getBase58Decoder().decode(await signAndSendTransactionMessageWithSigners(message))
  if (!signature) {
    throw new Error('The wallet did not return a signature.')
  }
  return signature
}

/**
 * Review screen for a SOL transfer a bot prepared. The recipient is always one the user typed in chat; it is
 * shown in full here, the amount can be changed, and the wallet shows the transfer again before signing.
 */
export function SwarmFeatureSend({ botId, initialAmount, to }: { botId?: string; initialAmount: string; to: string }) {
  const { account, connect, getTransactionSigner } = useHootWallet()
  const { client, cluster, setCluster } = useAppCluster()
  const { mutedColor } = useTheme()
  const [amount, setAmount] = useState(parseSol(initialAmount) ? initialAmount : '')

  const onMainnet = cluster.id === MAINNET
  const lamports = parseSol(amount)
  const validRecipient = ADDRESS.test(to)
  const toSelf = account?.address === to

  const balance = useQuery({
    enabled: onMainnet && !!account,
    queryFn: async () =>
      (await client.rpc.getBalance(address(account!.address), { commitment: 'confirmed' }).send()).value,
    queryKey: ['send-balance', account?.address],
  })

  const send = useMutation({
    mutationFn: async () => {
      if (!account || lamports === null || !validRecipient) {
        throw new Error('Connect a wallet and enter an amount first.')
      }
      return sendSol({
        client,
        from: address(account.address),
        getTransactionSigner,
        lamports,
        to: address(to),
      })
    },
    onSuccess: (signature) => {
      void balance.refetch()
      if (botId) {
        addMessage(
          botId,
          `You sent ${amount} SOL to ${short(to, 4)}. Transaction ${short(signature, 6)} was sent from your wallet.`,
          'bot',
        )
      }
    },
  })

  if (send.data) {
    return (
      <View className="flex-1 gap-4 bg-background p-5">
        <Text className="text-2xl font-bold text-foreground">Transfer sent</Text>
        <Text className="text-base leading-6 text-muted">
          Your wallet signed and submitted {amount} SOL to {short(to, 6)}. It can take a few seconds to confirm.
        </Text>
        <Text className="font-mono text-xs text-muted" selectable>
          {send.data}
        </Text>
        <Button onPress={() => void Linking.openURL(`https://solscan.io/tx/${send.data}`)} variant="outline">
          View on Solscan
        </Button>
      </View>
    )
  }

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-5 p-5 pb-10"
      keyboardShouldPersistTaps="handled"
    >
      <View className="gap-2">
        <Text className="text-2xl font-bold text-foreground">Send SOL</Text>
        <Text className="text-sm font-medium text-foreground">To</Text>
        <View className="rounded-2xl border border-border bg-surface px-4 py-3">
          <Text className="font-mono text-sm leading-6 text-foreground" selectable>
            {to}
          </Text>
        </View>
        <Text className="text-sm leading-5 text-muted">
          This is the address you typed in chat. Check every character: a transfer cannot be undone.
        </Text>
      </View>

      <View className="gap-2">
        <Text className="text-sm font-medium text-foreground">Amount (SOL)</Text>
        <TextInput
          accessibilityLabel="Amount of SOL to send"
          className="rounded-2xl border border-border bg-surface px-4 py-3 text-2xl font-semibold text-foreground"
          keyboardType="decimal-pad"
          onChangeText={setAmount}
          placeholder="0.0"
          placeholderTextColor={mutedColor}
          value={amount}
        />
        {balance.data !== undefined ? (
          <Text className="text-xs text-muted">
            Wallet balance: {fmtAmount(Number(balance.data) / LAMPORTS_PER_SOL)} SOL
          </Text>
        ) : null}
      </View>

      {!validRecipient ? (
        <Text className="text-sm text-red-600 dark:text-red-400">That is not a Solana address.</Text>
      ) : toSelf ? (
        <Text className="text-sm text-red-600 dark:text-red-400">That is your own wallet.</Text>
      ) : null}
      {send.error ? (
        <Text className="text-sm leading-5 text-red-600 dark:text-red-400">{formatError(send.error)}</Text>
      ) : null}

      {!onMainnet ? (
        <View className="gap-2">
          <Text className="text-sm leading-5 text-muted">
            The app is on {cluster.label}. This transfer is on Mainnet; switching may ask you to reconnect your wallet.
          </Text>
          <Button onPress={() => setCluster(MAINNET)} size="lg">
            Switch to Mainnet
          </Button>
        </View>
      ) : !account ? (
        <WalletUiConnectButton connect={connect} size="lg">
          Connect wallet to send
        </WalletUiConnectButton>
      ) : (
        <Button
          isDisabled={lamports === null || !validRecipient || toSelf || send.isPending}
          onPress={() => send.mutate()}
          size="lg"
        >
          {send.isPending ? 'Waiting for your wallet…' : 'Review in wallet'}
        </Button>
      )}

      <Text className="text-center text-xs leading-5 text-muted">
        Nothing is sent until you approve the transfer in your wallet.
      </Text>
    </ScrollView>
  )
}
