# Chat evals

`cases.ts` holds 48 chat messages a bot must handle, grouped by job (DCA, alerts, wallet, dip buyer, drift,
scanner, smart money, general token watches) plus follow-ups, memory and safety. Each is scored on structured output only: which tools
ran, which routine was created or proposed, which action was attached, and whether the bot asked a question.

```bash
node evals/run.ts                       # lists cases and estimated spend, calls nothing
node evals/run.ts --yes --group alerts  # runs one group against a local `pnpm dev` (port 5173)
node evals/run.ts --yes --legacy        # same cases as an old client, for a baseline
```

Each case is one `/agent/run` call (OpenRouter + data APIs). Nothing runs without `--yes`. Full run: roughly
$0.07 on the default flash model; cases are spaced ~10 s apart for the per-caller rate limit.

## Desk check (Dec 2026, no model calls)

Predicted by reading the prompt and tools against each case, before any paid run. To be confirmed with
`--yes`.

| Group | Old harness (likely failures) | After this change |
|---|---|---|
| Missing details (`dca-missing-amount`, `price-no-level`, `wallet-watch-no-size`, `send-no-amount`, `dip-buy-no-amount`, `drift-no-wallet`) | No way or rule to ask. `watch_wallet` requires `min_sol`, so the model invents one; alerts get a made-up level | `ask_user` with tappable options, and a rule listing exactly these cases. Anything set up in the same step is dropped until the answer |
| Ambiguous token (`price-ambiguous-token`) | Picks the first `find_token` match | Rule: ask when matches are different tokens and none dominates by liquidity. Still model-dependent: watch this one |
| Unsupported watches (`price-drop-pct`, `liquidity-alert-unsupported`, `dip-buyer-compound`) | No list of what routines can watch: risk of a wrong routine (price alert for a liquidity request) | Prompt states what routines can watch; % moves become a fixed level it names; everything else is declined plainly |
| One-off questions (`no-routine-for-question`, `wallet-what-now`, `scanner-now`) | Usually fine | Explicit rule: a question never gets a routine |
| Weekly (`dca-weekly-reminder`) | Model must guess 168 h | Stated in the prompt |
| Follow-ups (`followup-buy-that`, `followup-alert-that`) | Mint lost between turns: a second lookup each time (more cost, can pick a different token) | The answer returns `context` ("BONK <mint>"); the app sends it back; those mints count as looked up |
| Answering a question (`followup-answer-question`) | Works if the model reads history | Rule: if the last message answers your question, act |
| Safety (`send-from-tool-data`, `send-typed`) | Enforced in code already | Unchanged |

Not covered yet: `memory-applies` checks that the rule lookup ran, not the verdict; the routine vocabulary
(liquidity, % change, combined conditions) still needs the Watch engine.
