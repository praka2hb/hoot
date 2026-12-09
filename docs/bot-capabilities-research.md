# What a Hoot bot can do on Solana (research, Dec 2026)

Goal: find the markets on Solana where a bot can **watch** something for the user and **do work** (prepare or
place an order), driven by what the user says in chat. Sources are linked per section.

## The one big unlock: orders that run while the user is away

Today every Hoot action needs the user to sign at that moment. **Jupiter Trigger V2** changes that:

- The user signs once (a deposit into a vault). Jupiter then executes the order when the condition hits, with the
  phone off.
- Order types: limit, stop-loss, **trailing stop**, **OCO** (take-profit + stop-loss pair, one cancels the other),
  **OTOCO** (buy at a price, then auto-attach TP/SL), and **DCA** (time-based or within a price band).
- Minimum $10 per order (DCA: $10 per round, 2+ rounds). Orders can be edited in place (price, slippage).
- Orders are private (off-chain), which avoids front-running of visible orders.
- Auth: API key plus a JWT from a wallet-signed challenge. Open orders keep running after the JWT expires.
- **Caveat to show users:** the vault is a custodial account run by Privy, not the user's wallet.

So in chat: *"Sell half my JUP if it drops 15%, take profit at 2x"* → bot builds an OCO → user signs once → done.
That is real "bot does work", without Hoot ever holding keys.

Source: https://developers.jup.ag/docs/trigger

## 1. Memecoins (Hoot already covers the basics)

What exists: new pools, token risk, holders, wallet watch, launch scout (CoinGecko/GeckoTerminal, Helius, Jupiter).

What a bot could add:
- **Pump.fun lifecycle**: token created → bonding-curve trades → **graduation** → migration to PumpSwap. The
  minutes around graduation are the most volatile. Helius can stream the Pump.fun program in real time
  (`parsedTransactionSubscribe`); Bitquery and others sell the same feed.
- **Dev wallet alerts** on tokens you hold: dev sells, liquidity removed, authority changed → push with Sell.
- **Auto-exit on entry**: every buy from a bot suggests an OCO (TP/SL) via Trigger.

Sources: https://www.helius.dev/parsed-data/pump-fun/program, https://bitquery.io/blog/best-pump-fun-api

## 2. Tokenized stocks

| Issuer | On Solana | Notes |
|---|---|---|
| **Ondo Global Markets** | 200+ US stocks & ETFs (470+ assets across chains) | Largest issuer (~70% of tokenized equities by mid-2026); traded through Jupiter; non-US users; 24h, 5 days a week |
| **xStocks** (Backed, with Kraken) | 50+ stocks/ETFs, e.g. AAPLx, NVDAx | $25B lifetime volume by Feb 2026; 24/7 on-chain; non-US users |
| **Securitize Stocks** | 12 equities (Apple, Nvidia, Tesla…) | Launched Oct 2026, 1:1-backed |

Bot jobs:
- **Basis watch** (Hoot has it): token price vs the real stock; flag gaps, especially on weekends/after hours when
  the token trades and the exchange is closed.
- **Earnings / news alert** on stocks you hold as tokens.
- **Stock DCA**: "buy $20 of NVDAx every Monday" via Trigger DCA (needs a check that the mint is supported).
- **Price feeds**: Chainlink publishes Ondo GM feeds (price = stock price × multiplier for dividends).

Limits: not for US persons; Ondo pauses around corporate actions; liquidity is thinner than the real stock.

Sources: https://solana.com/news/ondo-global-markets-tokenized-stocks-etfs-solana,
https://metamask.com/news/what-is-ondo-stocks, https://docs.chain.link/data-feeds/tokenized-equity-feeds/ondo,
https://news.bitcoin.com/kraken%E2%80%91backed-tokenized-stocks-surpasses-25-billion-in-volume/,
https://solanacompass.com/projects/ondo

## 3. Prediction markets

Two ways in from a Solana app:

| | **Jupiter Prediction API** (beta) | **DFlow** (Kalshi) |
|---|---|---|
| Markets | Mostly **Polymarket**, plus Jupiter Forecast short BTC up/down rounds. Kalshi buys disabled | **Kalshi** (CFTC-regulated): sports, politics, economics, culture |
| API | `api.jup.ag/prediction/v1`: events, search, orders, positions, close, claim. Returns unsigned tx | Metadata API (discover, prices, settlement) + Trade API (buy, redeem). Yes/No are real SPL tokens |
| Access | Jupiter API key | **KYC required** (DFlow Proof ties identity to wallet); unverified wallets can't buy |
| Payout | $1 per winning contract, no payout fee | $1 per winning contract |

Bot jobs:
- **"Odds watcher"**: "tell me if the odds on X move more than 10 points" / "when BTC-above-$150k goes under 30¢".
- **Position manager**: track your Yes/No positions, alert before resolution, **auto-remind to claim** winnings.
- **Cross-check**: compare Polymarket vs Kalshi odds on the same event and flag a gap.
- **Thesis link**: "you hold SOL; the market gives 62% to an ETF approval this month" — context inside the
  briefing.

Limits: Polymarket and Kalshi both restrict some countries (check before launch); DFlow needs KYC flow in-app;
Jupiter's API is beta.

Sources: https://developers.jup.ag/docs/guides/how-to-build-a-prediction-market-app-on-solana,
https://www.quicknode.com/guides/solana-development/3rd-party-integrations/kalshi-prediction-markets-with-dflow,
https://solana.com/news/dflow-prediction-markets-api,
https://solanacompass.com/news/jupiter-launches-forecast-solanas-first-native-prediction-market-with-multi-market-maker-quoting

## 4. Lending, yield and perps (watch-only first)

- **Lending**: Kamino and Jupiter Lend are the two biggest (Jupiter Lend passed Kamino in deposits, ~$2.6B each).
  Bot job: **liquidation guard** ("my health factor is below 1.2, repay or add collateral?") and **best-rate
  watch** ("USDC yield moved from 6% to 9% on X").
- **Yield**: DefiLlama yield pools API gives APY/TVL per pool for a "where should my idle USDC go" briefing.
- **Perps**: Jupiter Perps; funding rates from Hyperliquid as a reference. Bot job: funding/liquidation alerts.

Not verified in depth: exact position-reading APIs per protocol (Helius parsed data covers Kamino).

Sources: https://www.kucoin.com/news/flash/jupiter-surpasses-kamino-in-solana-defi-lending-deposits,
https://www.helius.dev/parsed-data/kamino, https://jumpbit.io/en/resources/best/lending-yield

## 5. Social buzz (optional data source: Monid free social API)

Monid offers free Reddit, TikTok and YouTube endpoints (search, posts, comments, profiles, video transcripts) behind
one key. Limits: 50 calls/hour, 200/day for social (300/day across free tools), reset 00:00 UTC; paid beyond that.

- **Good for:** a "social buzz" line in briefings and in the token check: "BONK: 14 Reddit posts this week, mostly
  r/solana, 3 YouTube videos >100K views". Also TikTok/YouTube transcripts to spot a coin being shilled.
- **Not good for:** real-time alerts. 200 calls/day is one key shared by every Hoot user through the backend, so
  only cached, on-demand or once-a-day use fits.
- **Gap:** no X (Twitter), which is where most Solana memecoin talk happens.
- It's a reseller (aggregator of 112 providers); check its terms before shipping.

Source: https://monid.ai/lp/free-social-api

## 6. solana.ai (Solana's AI hub): toolbox and distribution, not a rival app

solana.ai is infrastructure for builders, not a consumer bot app. What's on it (from the homepage, Dec 2026):

- **Confidential chat**: AI chat answered in confidential hardware (GPT-OSS 120B); the server keeps no prompts.
- **Milo**: an autonomous trading agent that trades on its own, around the clock.
- **pay.sh / x402**: an agent with a Solana wallet pays per API call in USDC; no accounts or API keys.
- **Payment Channels**: authorize once, stream many tiny payments, settle once.
- **Developer Platform**: APIs to create wallets, send payments, **set spending policies (e.g. daily limit)**,
  screen addresses, issue tokens.
- **AI Toolkit**: Solana MCP, Solana Agent Kit (60+ on-chain actions), **Agent Registry**, agent skills.
- **Ecosystem** with direct relevance to Hoot: **Circuit** (describe a strategy, it writes, backtests and runs the
  agent), **Elfa** (real-time intelligence/data for finance agents), **PayBox by MoonPay** (a wallet AI apps can
  operate, key only the user controls).

What it means for Hoot:
- **Real competitors here are Milo and Circuit** (fully autonomous trading). Hoot's lane stays different: user in
  the loop, on the phone, watching many markets, one-tap approve. Say "Hoot watches, you decide."
- **Spending policies / PayBox** are a second route to "bot acts while you sleep", with limits the user sets, instead
  of Jupiter's custodial vault. Worth comparing before building automatic orders.
- **x402 / pay.sh** could pay for data per call (social, X data via Elfa) instead of fixed free tiers.
- **Agent Registry, hackathons, bounties** are distribution: list Hoot's bots there.

Not verified: how Milo, Circuit, Elfa and PayBox work in detail (only their one-line descriptions).

Source: https://solana.ai/

## What the competition does (trading terminals)

Axiom, Photon, Telegram bots: launchpad feeds, wallet tracking, sniping, limit/TP/SL, copy trading. They hold your
keys (or a hot wallet) and charge ~1% per trade. They are built for full-time degens.

**Hoot's lane:** your own wallet, signed on your phone; you describe the job in words; one bot per job, across
memecoins, stocks, prediction markets and lending in one place; alerts that matter, not a firehose.

## Where Hoot stands today vs. the gap

| Area | Hoot backend today (`backend/src/tools.ts`, `routines.ts`) | Missing |
|---|---|---|
| Memecoins | new/trending pools, token overview, holders, trades, launch scout | Pump.fun graduation feed, dev-sell alerts |
| Wallets | holdings, activity, wallet watch | — |
| Traders | top traders, trader calls, signals | — |
| Trading | swap quote, propose swap/send | **Trigger orders (limit, TP/SL, trailing, DCA)** |
| Stocks | tokenized stocks list + basis | stock DCA, after-hours gap alerts |
| Prediction markets | none | events/search, odds alerts, positions, claim reminder |
| Lending / perps | none | health-factor and rate alerts |

## Recommended order to build

1. **Trigger orders** (TP/SL, trailing stop, DCA) as bot actions. Biggest jump: the bot works while you're away,
   for every asset type above. Fits the current "bot proposes, you sign" model.
2. **Prediction market bot** via Jupiter Prediction API (no KYC): browse, odds alerts, positions, claim reminders.
   New category no Solana chat AI covers well.
3. **Stocks bot upgrade**: after-hours gap alerts + weekly stock DCA.
4. **Pump.fun graduation + dev-sell alerts** for the memecoin bots.
5. **Lending guard** (watch-only).
