// Token watches: the general alert engine behind price, liquidity, volume and momentum alerts.
//
// Every watched token is read in one batched market-data call per cron run (CoinGecko onchain, 30 tokens a
// call), and each watch is a pure check on those numbers. No language model runs unless a watch fires and asked
// for an explanation.
//
// Noise rules, so an alert means something:
// - Alert when the conditions start to hold, not on every check while they keep holding. A watch re-arms only
//   once they stop holding.
// - Never more often than the watch's cooldown, and never more than LIMITS.watchAlertsPerDay a day.
// - Missing data never fires and never re-arms.

import {
	formatMetric,
	LIMITS,
	WATCH_METRICS,
	type RoutineSpec,
	type WatchMetric,
} from "./routine-spec.ts";
import { upstreamFor } from "./upstream.ts";

type Watch = Extract<RoutineSpec, { type: "watch" }>;

/** What the market data gave for one token. A metric is missing when the source had no value for it. */
export type TokenMetrics = Partial<Record<Exclude<WatchMetric, "liquidity_change_since_start">, number>> & {
	symbol?: string;
};

/** What the noise rules remember between checks. */
export interface AlertState {
	/** The condition held at the last check. */
	active?: boolean;
	lastFiredAt?: number;
	day?: string;
	firedToday?: number;
}

export interface WatchState extends AlertState {
	/** Recorded on the first check, for metrics measured since the watch began. */
	baseline?: { liquidity?: number; at: number };
}

/**
 * The noise rules for a condition that holds or not: fire when it starts to hold, after the cooldown, within
 * the daily cap. Holding counts as active even when the cooldown blocked an alert, so a level that keeps
 * flickering across the line does not alert the moment the cooldown ends.
 */
export function gate<T extends AlertState>(
	state: T,
	holds: boolean,
	cooldownMinutes: number,
	perDay: number,
	now: number,
) {
	const day = new Date(now).toISOString().slice(0, 10);
	const firedToday = state.day === day ? (state.firedToday ?? 0) : 0;
	const cooled = !state.lastFiredAt || now - state.lastFiredAt >= cooldownMinutes * 60_000;
	const fire = holds && !state.active && cooled && firedToday < perDay;
	return {
		fire,
		state: {
			...state,
			active: holds,
			day,
			firedToday: firedToday + (fire ? 1 : 0),
			lastFiredAt: fire ? now : state.lastFiredAt,
		},
	};
}

export interface WatchResult {
	fire: boolean;
	state: WatchState;
	status: string;
	/** Current value of each condition's metric, in the order of the conditions. */
	values: { metric: WatchMetric; value: number }[];
}

/** Checks one watch against fresh numbers. Pure, so the noise rules are tested without any network. */
export function evaluateWatch(
	spec: Watch,
	metrics: TokenMetrics,
	previous: WatchState,
	now: number,
): WatchResult {
	const baseline = previous.baseline ?? { at: now, liquidity: metrics.liquidity };
	const state: WatchState = { ...previous, baseline };
	const read = (metric: WatchMetric) => {
		if (metric !== "liquidity_change_since_start") return metrics[metric];
		if (!baseline.liquidity || metrics.liquidity === undefined) return undefined;
		return ((metrics.liquidity - baseline.liquidity) / baseline.liquidity) * 100;
	};

	const values: WatchResult["values"] = [];
	for (const condition of spec.conditions) {
		const value = read(condition.metric);
		if (value === undefined || !Number.isFinite(value)) {
			return {
				fire: false,
				state,
				status: `No ${WATCH_METRICS[condition.metric].label} data right now`,
				values,
			};
		}
		values.push({ metric: condition.metric, value });
	}

	const holds = spec.conditions.every((condition, index) =>
		condition.op === "above"
			? values[index].value >= condition.value
			: values[index].value <= condition.value,
	);
	const gated = gate(state, holds, spec.cooldownMinutes, LIMITS.watchAlertsPerDay, now);
	const { fire } = gated;
	const reading = values.map(({ metric, value }) => `${WATCH_METRICS[metric].label} ${formatMetric(metric, value)}`).join(", ");

	return {
		fire,
		state: gated.state,
		status: fire
			? `Fired: ${reading}`
			: holds
				? `Holding, already alerted: ${reading}`
				: reading,
		values,
	};
}

const num = (value: unknown) => {
	const parsed = Number.parseFloat(String(value ?? ""));
	return Number.isFinite(parsed) ? parsed : undefined;
};

/** Market numbers for each mint, keyed by mint. Tokens the source does not know are left out. */
export async function loadTokenMetrics(
	mints: string[],
	fetchJson: <T>(url: string, init?: RequestInit) => Promise<T>,
): Promise<Map<string, TokenMetrics>> {
	const chunks: string[][] = [];
	for (let index = 0; index < mints.length; index += 30) chunks.push(mints.slice(index, index + 30));
	const pages = await Promise.all(
		chunks.map((chunk) => {
			const upstream = upstreamFor(
				"onchain",
				`/networks/solana/tokens/multi/${chunk.join(",")}`,
				"?include=top_pools",
			);
			return fetchJson<{ data?: any[]; included?: any[] }>(upstream.url, {
				headers: upstream.headers,
			});
		}),
	);
	const result = new Map<string, TokenMetrics>();
	for (const page of pages) {
		const pools = new Map((page.included ?? []).map((pool) => [pool.id, pool.attributes]));
		for (const token of page.data ?? []) {
			const a = token.attributes ?? {};
			const pool = pools.get(token.relationships?.top_pools?.data?.[0]?.id) ?? {};
			const change = pool.price_change_percentage ?? {};
			const volume1h = num(pool.volume_usd?.h1);
			const poolVolume24h = num(pool.volume_usd?.h24);
			const trades = pool.transactions?.h1 ?? {};
			const buys = num(trades.buys) ?? 0;
			const sells = num(trades.sells) ?? 0;
			result.set(String(a.address), {
				symbol: typeof a.symbol === "string" ? a.symbol.slice(0, 16) : undefined,
				buy_share_1h: buys + sells >= 10 ? (buys / (buys + sells)) * 100 : undefined,
				change_1h: num(change.h1),
				change_24h: num(change.h24),
				change_5m: num(change.m5),
				change_6h: num(change.h6),
				liquidity: num(a.total_reserve_in_usd),
				market_cap: num(a.market_cap_usd) ?? num(a.fdv_usd),
				price: num(a.price_usd),
				volume_1h: volume1h,
				volume_24h: num(a.volume_usd?.h24),
				// Against the pool's own hourly average, so one pool's numbers are compared with each other.
				volume_spike:
					volume1h !== undefined && poolVolume24h ? volume1h / (poolVolume24h / 24) : undefined,
			});
		}
	}
	return result;
}
