# Hoot

A native Android app for Solana Seeker where you deploy a squad of bots that watch the long tail of Solana for you.
Each bot has a name, a personality and one job. You talk to it in a chat thread, it reports back with what it found,
and anything that moves money still goes through your wallet for approval.

Built for the Long Tail hackathon (CoinGecko × Superteam × Solana Mobile), Seeker Mobile Apps track, starting from the
official [Solana Mobile Expo template](https://templates.solanamobile.com/templates).

Data provided by [CoinGecko](https://www.coingecko.com) · On-chain data by [GeckoTerminal](https://www.geckoterminal.com)

## The bots

| Bot               | What it does                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| Long-Tail Scout   | Watches brand-new Solana pools and reports the ones that pass your liquidity, volume and age filters |
| Rug Roaster       | Scores a token 0–100 for risk: mint and freeze authority, holder concentration, liquidity, age       |
| Wallet Stalker    | Follows a wallet and reports its swaps and transfers                                                 |
| Position Guardian | Watches the tokens in your connected wallet and alerts on moves past your threshold                  |
| Basis Hunter      | Compares tokenized stock wrappers on Solana with their reference price and flags the gap             |
| Custom Task Bot   | Any pool filter you describe in plain words ("cat coins under 30 minutes old with $50k volume")      |

Ask any bot a question or give it a task in its chat ("is BONK safe?", "what is this wallet doing?", "who are the
best traders lately and what are they in?"). The backend's agent picks from a catalog of read-only data tools
(CoinGecko, Jupiter, Helius, Centaur), reads the results and answers; it can add a Swap button, which you review and
sign in your wallet. See `backend/src/tools.ts` for the catalog and `backend/src/agent.ts` for the limits.

Create a bot by describing it ("a risk officer that checks any token I send for rug signs"). The backend designs it in
one small model call: a name and look, a role (standing instructions you can edit), the skills it needs (token
research, new launches, wallets, traders & sentiment, trading, tokenized stocks), starter questions and, when the
description asks for monitoring, a background job to send as its first message. Each bot keeps a memory of what you
tell it ("remember I never buy with mint authority on"), shown on its profile where any note can be deleted. A bot only
sees the tools of its skills, which keeps it focused and its model calls cheaper.

Bots can also keep working while the app is closed. Ask in chat ("every morning at 9 tell me what top traders are
doing", "ping me if JUP drops below $0.15", "watch this wallet for moves over 2 SOL", "tell me about new cat coins with
$20k liquidity") and the bot sets up a routine on the backend: a scheduled briefing, a wallet watch, a one-time price
alert or a launch scout. A cron runs due routines every minute and sends the result as a push and into the bot's
thread. Routines are listed on the bot's profile, where each can be paused or deleted. Limits keep costs flat: 5
routines per bot, 10 per phone, briefings at most every 4 hours and 6 a day; only briefings call a model. The phone
gets a private device key the first time it has a routine; no account is needed. See `backend/src/routines.ts`.

Bots work as a team. A bot can hand a question to another of your bots ("ask Rug Referee if this is safe"); the
teammate answers with its own role and skills, and its answer also lands in its own thread. Bots can prepare
transactions but never sign them: a buy or sell with the amount you asked for ("sell half my JUP"), or a SOL send to
an address you typed yourself (never one from data a tool returned). Each opens a review screen, and your wallet shows
it again before you sign. Share any bot with a code or a `hoot://import/<code>` link: only its setup travels (name,
look, role, skills, starters and routine settings, which arrive switched off), never its memory, chats or your wallet.

Bots can also prepare Jupiter orders ("DCA $50 into JUP over 5 days", "buy BONK if it dips 10%"). The bot checks
the live price and Jupiter's limits, then opens a review screen; the order is placed only after you approve it in your
wallet. Hoot then watches the order and alerts you when it fills, buys a DCA round or is refunded. "Your orders" (the
repeat icon on the home screen) lists open orders and cancels them.

Numbers in reports come from live data. The built-in jobs are template-driven, and the chat agent answers from the
results of its data tools; it is told never to invent a price, address or figure, and anything that moves money is
built by code from tool data and shown to you for review.

## How CoinGecko API is used

CoinGecko is the main data source: market data, on-chain pool and token data, and tokenized stock prices all come from
it. The app never holds an API key. It calls the Hoot backend (`/backend`, a Cloudflare Worker), which allowlists the
endpoints below, adds the key and caches answers at the edge (`backend/src/index.ts`). Attribution ("Data provided by
CoinGecko · On-chain data by GeckoTerminal") is shown on the home screen, in every bot thread and in Settings.

| Endpoint                                                      | Used for                                                    |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| `GET /onchain/networks/solana/new_pools`                      | Long-Tail Scout, Custom bots and launch-scout routines      |
| `GET /onchain/networks/solana/trending_pools`                 | "What's trending" answers                                   |
| `GET /onchain/networks/solana/tokens/{address}` and `/info`   | Rug Roaster: liquidity, FDV, authorities, GT score, socials |
| `GET /onchain/networks/solana/tokens/{address}/top_holders`   | Rug Roaster: holder concentration                           |
| `GET /onchain/networks/solana/pools/{address}/trades`         | Recent buys and sells for a token                           |
| `GET /onchain/networks/solana/tokens/multi/{addresses}`       | Token watches and price alerts in background routines       |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | Wallet balance on the home screen, Position Guardian        |
| `GET /rwas/markets`                                           | Basis Hunter: tokenized stocks and their per-chain wrappers |

Background routines (price alerts, token watches, launch scouts) run on the backend every minute and read the same
endpoints, so alerts arrive while the app is closed. Until a key is configured the backend reports
`coingecko: "keyless"` on `/health` and uses the public endpoints. No key is ever bundled in the APK or committed.

## How Solana Mobile is used

- **Mobile Wallet Adapter** (`@wallet-ui/react-native-kit`): connect, sign in, sign messages and sign-and-send. Every
  transaction a bot prepares (swap, send, Jupiter order, order cancel) is signed in the user's wallet; Hoot never
  holds a key.
- **Seeker Connect** (`@solana-mobile/seeker-connect-react-native`): on a Seeker, Hoot detects the certified device
  wallet and shows the native "Connect with Seeker" button, connecting straight to it. Other Android phones keep the
  standard Mobile Wallet Adapter wallet picker (`src/features/wallet/data-access/seeker-wallet.ts`).
- **One approval per order**: placing a Jupiter order signs the Jupiter sign-in and the deposit in a single wallet
  session. The Jupiter sign-in is kept in the Android Keystore (`expo-secure-store`) for its 24 hours.
- **Seeker identity**: the connected account shows its `.skr` domain and a Seeker Genesis Token badge.
- **Native Android app** built with Expo (`expo-dev-client`), with push alerts for background routines.

## Built during the hackathon

The whole repository was built after December 1, 2026, starting from the Solana Mobile Expo template (first commit
December 7). See `git log` for the full history:

- Bots with roles, skills, memory and starters, designed from a plain description
- The chat agent and its catalog of data tools (CoinGecko, Jupiter, Helius, Centaur)
- Background routines with push alerts: briefings, price alerts, token watches, wallet watches, launch scouts
- In-app swaps, SOL sends and Jupiter DCA and limit orders, each reviewed and signed in the wallet
- Order alerts when an order fills, buys a DCA round or is refunded
- Seeker Connect, bot sharing by code or link, and a native iPhone app (SwiftUI)

## Trying it

Install the APK from the GitHub release on an Android phone with a Mobile Wallet Adapter wallet (Phantom, Solflare,
or Solana Mobile's Fake Wallet for testing). Choose **Look around first** to try bots without a wallet. With an empty
wallet everything except trading works: bots, chats, routines, alerts, connecting and signing in to "Your orders".
Swaps and orders need SOL or USDC on mainnet (Jupiter's minimum order is $10).

## Setup

Requirements: Node 22+, pnpm, Android SDK, a device or emulator with a Mobile Wallet Adapter wallet installed.

```bash
pnpm install
cp .env.example .env
pnpm exec expo run:android
```

`EXPO_PUBLIC_API_URL` in `.env` points at the backend. It is a public URL, not a secret.

### Native iPhone app

Open [Hoot.xcodeproj](apple/Hoot.xcodeproj) in Xcode 26 or later, select the **Hoot** scheme and an iPhone running iOS 26 or later, then press Run. Xcode resolves the pinned Swift-Sodium dependency for Phantom's encrypted wallet connection. The UI is written in SwiftUI, including the tab and navigation bars, owl avatars, bot editor, chat and transaction review screens.

Choose **Look around first** to create bots without a wallet. On a physical iPhone, select a signing team in Xcode and install Phantom for wallet approval. Bots use the existing Hoot backend. The native client retrieves routine reports while active, including when reopened. Closed-app push delivery requires a native push integration.

### Backend

```bash
cd backend
pnpm install
cp .dev.vars.example .dev.vars   # put your CoinGecko key here for local dev only
pnpm exec cf dev
pnpm exec cf deploy
```

Set the production key as a Worker secret (never in a file that is committed), from `backend/`:

```bash
pnpm exec cf workers secrets update COINGECKO_API_KEY
```

Optional secrets: `OPENROUTER_API_KEY` (turns on the chat interpreter and the agent; `HELIUS_API_KEY`, `JUP_API_KEY`
and `CENTAUR_API_KEY` give the agent wallet, Jupiter and trader data; the models are set in
`backend/cloudflare.config.ts`), `COINGECKO_PLAN` (`pro`, the default, or `demo`) and `SOLANA_RPC_URL` (any mainnet RPC, used only without a Helius
key).

The backend is sized for the Helius Developer plan (10M credits a month, 50 RPC requests a second, 10 a second for
DAS and Parsed Events). With `HELIUS_API_KEY` set, Helius is also the Solana RPC, so rotating that one key updates
everything. The app's read-only RPC calls go through `/rpc`, which caches answers at the edge (a confirmed
transaction for a day, balances for seconds) and rate-limits below the plan's ceiling. Wallet activity uses Parsed
Events at 10 credits a request rather than Enhanced Transactions at 100.

## Project layout

- `src/app` – expo-router screens (`(swarm)` bots, `wallet`, `settings`)
- `src/features/swarm` – bots, chat, CoinGecko client, swaps, Jupiter orders, store and UI
- `src/features/wallet` – Mobile Wallet Adapter and Seeker Connect
- `backend` – Cloudflare Worker: CoinGecko, RPC and Jupiter proxies, the bot agent and background routines
- `apple` – native iPhone app (SwiftUI)

## Screenshots

_To be added before submission._

## License

MIT
