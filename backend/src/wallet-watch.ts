// Wallet watches: what a wallet trades (smart money follow) and how far it is from a target mix (drift).
//
// Both are pure functions over data the cron runner fetches: parsed transactions from Helius for trades, and
// holdings for drift. That keeps the rules that decide whether to alert testable without any network.

import {
	LIMITS,
	SOL_MINT,
	USDC_MINT,
	USDT_MINT,
	type RoutineSpec,
} from "./routine-spec.ts";
import { gate, type AlertState } from "./watch.ts";

type Trades = Extract<RoutineSpec, { type: "trades" }>;
type Drift = Extract<RoutineSpec, { type: "drift" }>;

/** Tokens a trade is priced in. A swap between two of these is not a buy or sell of anything. */
const QUOTES: Record<string, { decimals: number; usd?: number }> = {
	[SOL_MINT]: { decimals: 9 },
	[USDC_MINT]: { decimals: 6, usd: 1 },
	[USDT_MINT]: { decimals: 6, usd: 1 },
};

export interface Trade {
	signature: string;
	side: "buy" | "sell";
	mint: string;
	/** Whole tokens, when the transaction said how many decimals the token has. */
	amount?: number;
	quoteMint: string;
	/** Whole units of the quote token: SOL, USDC or USDT. */
	quoteAmount: number;
	time?: number;
}

/**
 * Buys and sells in parsed transactions. A buy pays SOL or a stablecoin for a token; a sell is the reverse.
 * Token-for-token swaps are skipped: they have no size we can price without another lookup.
 */
export function parseTrades(rows: { signature?: string; parsed?: any }[]): Trade[] {
	const trades: Trade[] = [];
	for (const row of rows) {
		const tx = row.parsed ?? row;
		if (tx?.transactionStatus && tx.transactionStatus !== "OK") continue;
		const swap = tx?.summary?.parsedData;
		if (tx?.summary?.type !== "swap" || !swap) continue;
		const input = String(swap.input_mint ?? "");
		const output = String(swap.output_mint ?? "");
		const inQuote = QUOTES[input];
		const outQuote = QUOTES[output];
		if (Boolean(inQuote) === Boolean(outQuote)) continue;
		const side = inQuote ? "buy" : "sell";
		const mint = side === "buy" ? output : input;
		const quoteMint = side === "buy" ? input : output;
		const quoteRaw = Number(side === "buy" ? swap.in_amount : (swap.actual_out_amount ?? swap.out_amount));
		const tokenRaw = Number(side === "buy" ? (swap.actual_out_amount ?? swap.out_amount) : swap.in_amount);
		if (!Number.isFinite(quoteRaw) || quoteRaw <= 0) continue;
		const decimals = (tx.tokenTransfers ?? []).find((t: any) => t.mint === mint)?.decimals;
		trades.push({
			amount:
				Number.isFinite(tokenRaw) && typeof decimals === "number"
					? tokenRaw / 10 ** decimals
					: undefined,
			mint,
			quoteAmount: quoteRaw / 10 ** QUOTES[quoteMint].decimals,
			quoteMint,
			side,
			signature: String(row.signature ?? tx.signature ?? ""),
			time: typeof tx.blockTime === "number" ? tx.blockTime : undefined,
		});
	}
	return trades;
}

export interface TradesState {
	/** Tokens this watch has already seen the wallet trade, for newOnly. */
	traded?: string[];
	day?: string;
	firedToday?: number;
}

/** The trades worth an alert, and the state to keep. solUsd prices trades paid in SOL. */
export function pickTrades(
	spec: Trades,
	trades: Trade[],
	previous: TradesState,
	solUsd: number | undefined,
	now: number,
) {
	const traded = new Set(previous.traded ?? []);
	const day = new Date(now).toISOString().slice(0, 10);
	const firedToday = previous.day === day ? (previous.firedToday ?? 0) : 0;
	const picked: (Trade & { usd?: number; sol?: number })[] = [];
	// Oldest first, so a buy then a sell of the same token in one window reads in order.
	for (const trade of [...trades].reverse()) {
		const fresh = !traded.has(trade.mint);
		traded.add(trade.mint);
		if (spec.side !== "both" && trade.side !== spec.side) continue;
		if (spec.newOnly && !fresh) continue;
		const usd = QUOTES[trade.quoteMint].usd !== undefined
			? trade.quoteAmount
			: solUsd !== undefined
				? trade.quoteAmount * solUsd
				: undefined;
		const sol = trade.quoteMint === SOL_MINT
			? trade.quoteAmount
			: usd !== undefined && solUsd
				? usd / solUsd
				: undefined;
		const big = spec.minSol !== undefined
			? sol !== undefined && sol >= spec.minSol
			: usd !== undefined && usd >= (spec.minUsd ?? 0);
		if (big) picked.push({ ...trade, sol, usd });
	}
	const fire = picked.length > 0 && firedToday < LIMITS.tradeAlertsPerDay;
	return {
		fire,
		picked,
		state: {
			day,
			firedToday: firedToday + (fire ? 1 : 0),
			traded: [...traded].slice(-300),
		} satisfies TradesState,
	};
}

export interface Holding {
	mint: string;
	valueUsd: number;
	/** Whole tokens held. */
	amount: number;
}

export interface DriftRow {
	mint: string;
	symbol: string;
	targetPct: number;
	currentPct: number;
	/** Current minus target, in percentage points. */
	offPct: number;
	/** USD to buy (positive) or sell (negative) to get back on target. */
	moveUsd: number;
}

/** Where each target token stands, and whether any is outside the band. */
export function evaluateDrift(
	spec: Drift,
	holdings: Holding[],
	previous: AlertState,
	now: number,
) {
	const value = (mint: string) => holdings.find((h) => h.mint === mint)?.valueUsd ?? 0;
	const total = spec.targets.reduce((sum, target) => sum + value(target.mint), 0);
	if (total <= 0) {
		return {
			fire: false,
			rows: [] as DriftRow[],
			state: previous,
			status: "None of the target tokens are held",
			total,
		};
	}
	const rows: DriftRow[] = spec.targets.map((target) => {
		const currentPct = (value(target.mint) / total) * 100;
		return {
			currentPct,
			mint: target.mint,
			moveUsd: ((target.percent - currentPct) / 100) * total,
			offPct: currentPct - target.percent,
			symbol: target.symbol,
			targetPct: target.percent,
		};
	});
	const worst = rows.reduce((a, b) => (Math.abs(b.offPct) > Math.abs(a.offPct) ? b : a));
	const holds = Math.abs(worst.offPct) > spec.bandPct;
	const gated = gate(previous, holds, spec.cooldownMinutes, LIMITS.watchAlertsPerDay, now);
	const mix = rows.map((row) => `${row.symbol} ${Math.round(row.currentPct)}%`).join(", ");
	return {
		fire: gated.fire,
		rows,
		state: gated.state,
		status: gated.fire ? `Fired: ${mix}` : holds ? `Off target, already alerted: ${mix}` : `On target: ${mix}`,
		total,
	};
}

/**
 * Swap buttons that move the mix back: sell part of what is over, buy what is under with SOL. SOL is the
 * other side of every swap, so it needs no button of its own. The largest moves come first.
 */
export function rebalanceActions(
	rows: DriftRow[],
	holdings: Holding[],
	solUsd: number | undefined,
	bandPct: number,
) {
	const actions: { type: "swap"; mint: string; symbol: string; side: "buy" | "sell"; amountSol?: number; sellPct?: number }[] = [];
	for (const row of [...rows].sort((a, b) => Math.abs(b.moveUsd) - Math.abs(a.moveUsd))) {
		if (row.mint === SOL_MINT || Math.abs(row.offPct) <= bandPct / 2) continue;
		const held = holdings.find((h) => h.mint === row.mint)?.valueUsd ?? 0;
		if (row.moveUsd < 0 && held > 0) {
			actions.push({
				mint: row.mint,
				sellPct: Math.min(100, Math.max(1, Math.round((-row.moveUsd / held) * 100))),
				side: "sell",
				symbol: row.symbol,
				type: "swap",
			});
		} else if (row.moveUsd > 0 && solUsd) {
			actions.push({
				amountSol: Number((row.moveUsd / solUsd).toFixed(4)),
				mint: row.mint,
				side: "buy",
				symbol: row.symbol,
				type: "swap",
			});
		}
		if (actions.length === 3) break;
	}
	return actions;
}
