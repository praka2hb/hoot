// What a routine is, the limits on it, and when it runs next. Shared by the agent's routine tools, the sync
// route and the cron runner, so a routine is checked the same way wherever it comes from.

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * What a token watch can test. One batched market-data call per cron run covers every watched token, so adding a
 * metric costs nothing per check. Units: usd, pct (a percent, -10 is down 10%) or x (a multiple).
 */
export const WATCH_METRICS = {
	price: { label: "price", unit: "usd" },
	change_5m: { label: "5m move", unit: "pct" },
	change_1h: { label: "1h move", unit: "pct" },
	change_6h: { label: "6h move", unit: "pct" },
	change_24h: { label: "24h move", unit: "pct" },
	volume_1h: { label: "1h volume", unit: "usd" },
	volume_24h: { label: "24h volume", unit: "usd" },
	/** The last hour's volume over the 24h hourly average, in its top pool. */
	volume_spike: { label: "1h volume vs normal", unit: "x" },
	liquidity: { label: "liquidity", unit: "usd" },
	/** Against the liquidity recorded on the watch's first check. */
	liquidity_change_since_start: { label: "liquidity change since the watch began", unit: "pct" },
	market_cap: { label: "market cap", unit: "usd" },
	/** Buys as a share of the last hour's trades in its top pool. */
	buy_share_1h: { label: "buys share of 1h trades", unit: "pct" },
} as const;

export type WatchMetric = keyof typeof WATCH_METRICS;
export interface WatchCondition {
	metric: WatchMetric;
	op: "above" | "below";
	value: number;
}

/** A briefing runs the bot's agent on a task and sends the answer. The others need no language model. */
export type RoutineSpec =
	| { type: "briefing"; task: string; time?: string; everyHours?: number }
	| { type: "wallet"; wallet: string; minSol: number }
	| { type: "price"; mint: string; symbol: string; direction: "above" | "below"; price: number }
	| {
			type: "launches";
			keyword?: string;
			minLiquidityUsd: number;
			minVolume1hUsd: number;
			maxAgeMinutes: number;
	  }
	/**
	 * A general token watch: alerts when every condition holds at once. It alerts when they start to hold, not
	 * again until they stop and come back, and never more often than the cooldown. `repeat: false` turns it off
	 * after the first alert. `explain` adds a short AI read of why it fired, from the daily briefing budget.
	 */
	| {
			type: "watch";
			mint: string;
			symbol: string;
			conditions: WatchCondition[];
			repeat: boolean;
			cooldownMinutes: number;
			explain: boolean;
	  }
	/**
	 * A wallet's swaps: alerts when it buys or sells a token for at least a size, in USD or SOL. newOnly skips
	 * tokens it already traded since the watch began, so a wallet that scales into one position alerts once.
	 */
	| {
			type: "trades";
			wallet: string;
			side: "buy" | "sell" | "both";
			minUsd?: number;
			minSol?: number;
			newOnly: boolean;
	  }
	/**
	 * A target mix for a wallet. Only the listed tokens count toward the total, so dust and other positions do
	 * not move it. Alerts when any token is more than bandPct percentage points off its target.
	 */
	| {
			type: "drift";
			wallet: string;
			targets: DriftTarget[];
			bandPct: number;
			cooldownMinutes: number;
	  }
	/**
	 * One Jupiter order the user placed. Watches the order's vault for the tokens Jupiter delivers to the wallet,
	 * and turns itself off when the order is done, cancelled or refunded. Created by the app, never by a bot.
	 */
	| ({ type: "order" } & OrderWatch);

export interface OrderWatch {
	wallet: string;
	/** The user's Jupiter vault: every fill and refund is signed by it. */
	vault: string;
	orderId: string;
	kind: "dca" | "limit";
	inputMint: string;
	inputSymbol: string;
	outputMint: string;
	outputSymbol: string;
	rounds?: number;
	intervalSeconds?: number;
	triggerCondition?: "above" | "below";
	triggerPriceUsd?: number;
	/** When the order should be over (expiry, or the last DCA round), in ms. Checked a day past it, then off. */
	endsAt: number;
}

export interface DriftTarget {
	mint: string;
	symbol: string;
	percent: number;
}

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

export interface Routine {
	id: string;
	title: string;
	spec: RoutineSpec;
	enabled: boolean;
}

export const LIMITS = {
	/** Briefings cost model calls, so a device gets this many runs a day across all its bots. */
	briefingsPerDay: 6,
	minBriefingHours: 4,
	routinesPerDevice: 10,
	/** A watch alerts at most this many times a day, whatever its cooldown. */
	watchAlertsPerDay: 6,
	watchConditions: 3,
	/** Trade alerts a wallet watch sends a day. Each lists up to three trades. */
	tradeAlertsPerDay: 10,
	driftTargets: 8,
};

/** How often each kind is checked. Briefings follow their own schedule. */
export const INTERVAL_SEC = {
	drift: 900,
	launches: 180,
	order: 120,
	price: 60,
	trades: 120,
	wallet: 120,
	watch: 60,
} as const;

/** A number from a model's tool call, which sometimes arrives as "$500" or "1,000". */
function num(value: unknown) {
	const parsed =
		typeof value === "number"
			? value
			: Number.parseFloat(String(value ?? "").replace(/[$,\s_]/g, ""));
	return Number.isFinite(parsed) ? parsed : undefined;
}

function str(value: unknown, max: number) {
	return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Turns untrusted input into a valid routine spec, or explains what is wrong with it. */
export function sanitizeSpec(raw: unknown): RoutineSpec | string {
	if (!raw || typeof raw !== "object") return "A routine needs a type.";
	const input = raw as Record<string, unknown>;
	switch (input.type) {
		case "briefing": {
			const task = str(input.task, 300);
			if (task.length < 8) return "Say what the briefing should cover.";
			// "Every 6 hours" wins over a time, which a model sometimes adds as well.
			const time = num(input.everyHours) ? "" : str(input.time, 5);
			if (time) {
				const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time);
				if (!match) return "time must be HH:MM in 24-hour format.";
				return { task, time: `${match[1].padStart(2, "0")}:${match[2]}`, type: "briefing" };
			}
			const everyHours = Math.round(num(input.everyHours) ?? 0);
			if (everyHours < LIMITS.minBriefingHours || everyHours > 168) {
				return `A briefing runs daily at a time, or every ${LIMITS.minBriefingHours} to 168 hours.`;
			}
			return { everyHours, task, type: "briefing" };
		}
		case "wallet": {
			const wallet = str(input.wallet, 44);
			if (!ADDRESS.test(wallet)) return "wallet must be a Solana address.";
			const minSol = num(input.minSol) ?? 1;
			if (minSol < 0.1 || minSol > 1_000_000) return "minSol must be between 0.1 and 1,000,000.";
			return { minSol, type: "wallet", wallet };
		}
		case "price": {
			const mint = str(input.mint, 44);
			if (!ADDRESS.test(mint)) return "mint must be a token mint address.";
			const price = num(input.price);
			if (!price || price <= 0) return "price must be a positive number in USD.";
			if (input.direction !== "above" && input.direction !== "below")
				return "direction must be above or below.";
			const symbol = str(input.symbol, 16).replace(/[^\p{L}\p{N}$._-]/gu, "") || "token";
			return { direction: input.direction, mint, price, symbol, type: "price" };
		}
		case "launches": {
			const keyword = str(input.keyword, 24).toLowerCase() || undefined;
			return {
				keyword,
				maxAgeMinutes: Math.min(1440, Math.max(5, Math.round(num(input.maxAgeMinutes) ?? 60))),
				minLiquidityUsd: Math.max(0, num(input.minLiquidityUsd) ?? 10_000),
				minVolume1hUsd: Math.max(0, num(input.minVolume1hUsd) ?? 5_000),
				type: "launches",
			};
		}
		case "watch": {
			const mint = str(input.mint, 44);
			if (!ADDRESS.test(mint)) return "mint must be a token mint address.";
			const symbol = str(input.symbol, 16).replace(/[^\p{L}\p{N}$._-]/gu, "") || "token";
			const raw = Array.isArray(input.conditions) ? input.conditions : [];
			if (!raw.length || raw.length > LIMITS.watchConditions)
				return `A watch needs 1 to ${LIMITS.watchConditions} conditions.`;
			const conditions: WatchCondition[] = [];
			for (const item of raw as Record<string, unknown>[]) {
				const condition = sanitizeCondition(item);
				if (typeof condition === "string") return condition;
				if (conditions.some((c) => c.metric === condition.metric && c.op === condition.op))
					return `${condition.metric} is given twice.`;
				conditions.push(condition);
			}
			return {
				conditions,
				cooldownMinutes: Math.min(1440, Math.max(30, Math.round(num(input.cooldownMinutes) ?? 240))),
				explain: input.explain === true,
				mint,
				repeat: input.repeat !== false,
				symbol,
				type: "watch",
			};
		}
		case "order": {
			const wallet = str(input.wallet, 44);
			const vault = str(input.vault, 44);
			const inputMint = str(input.inputMint, 44);
			const outputMint = str(input.outputMint, 44);
			if (![wallet, vault, inputMint, outputMint].every((value) => ADDRESS.test(value)))
				return "An order watch needs wallet, vault and mint addresses.";
			if (![SOL_MINT, USDC_MINT, USDT_MINT].includes(inputMint)) return "Orders pay with SOL, USDC or USDT.";
			const orderId = str(input.orderId, 64);
			if (!/^[A-Za-z0-9-]{8,64}$/.test(orderId)) return "orderId is not valid.";
			const endsAt = num(input.endsAt);
			if (endsAt === undefined || endsAt < 1.7e12 || endsAt > Date.now() + 2 * 365 * 86_400_000)
				return "endsAt is out of range.";
			const kind: "dca" | "limit" = input.kind === "dca" ? "dca" : "limit";
			const symbol = (value: unknown) => str(value, 16).replace(/[^\p{L}\p{N}$._-]/gu, "") || "token";
			const base = {
				endsAt,
				inputMint,
				inputSymbol: symbol(input.inputSymbol),
				kind,
				orderId,
				outputMint,
				outputSymbol: symbol(input.outputSymbol),
				type: "order" as const,
				vault,
				wallet,
			};
			if (kind === "dca") {
				const rounds = num(input.rounds);
				const intervalSeconds = num(input.intervalSeconds);
				if (!rounds || rounds < 2 || rounds > 1000 || !intervalSeconds || intervalSeconds < 60)
					return "A DCA watch needs rounds and intervalSeconds.";
				return { ...base, intervalSeconds: Math.round(intervalSeconds), rounds: Math.round(rounds) };
			}
			const price = num(input.triggerPriceUsd);
			return {
				...base,
				triggerCondition: input.triggerCondition === "above" ? "above" : "below",
				...(price && price > 0 ? { triggerPriceUsd: price } : {}),
			};
		}
		case "trades": {
			const wallet = str(input.wallet, 44);
			if (!ADDRESS.test(wallet)) return "wallet must be a Solana address.";
			const side = input.side === "sell" || input.side === "both" ? input.side : "buy";
			const minUsd = num(input.minUsd);
			const minSol = num(input.minSol);
			if (minUsd !== undefined && (minUsd < 0 || minUsd > 100_000_000)) return "minUsd is out of range.";
			if (minSol !== undefined && (minSol < 0 || minSol > 1_000_000)) return "minSol is out of range.";
			return {
				// No size given means trades worth at least $100, so dust and spam do not alert.
				...(minSol !== undefined ? { minSol } : { minUsd: minUsd ?? 100 }),
				newOnly: input.newOnly !== false,
				side,
				type: "trades",
				wallet,
			};
		}
		case "drift": {
			const wallet = str(input.wallet, 44);
			if (!ADDRESS.test(wallet)) return "wallet must be a Solana address.";
			const raw = Array.isArray(input.targets) ? input.targets : [];
			if (raw.length < 2 || raw.length > LIMITS.driftTargets)
				return `A target mix needs 2 to ${LIMITS.driftTargets} tokens.`;
			const targets: DriftTarget[] = [];
			for (const item of raw as Record<string, unknown>[]) {
				const mint = str(item?.mint, 44);
				if (!ADDRESS.test(mint)) return "Each target needs a token mint.";
				if (targets.some((t) => t.mint === mint)) return "A token is listed twice.";
				const percent = num(item.percent);
				if (!percent || percent <= 0 || percent > 100) return "Each target percent is 0 to 100.";
				const symbol = str(item.symbol, 16).replace(/[^\p{L}\p{N}$._-]/gu, "") || "token";
				targets.push({ mint, percent, symbol });
			}
			const total = targets.reduce((sum, t) => sum + t.percent, 0);
			if (Math.abs(total - 100) > 1) return `The targets add up to ${total}%, not 100%.`;
			const bandPct = num(input.bandPct) ?? 5;
			if (bandPct < 1 || bandPct > 50) return "bandPct is 1 to 50 percentage points.";
			return {
				bandPct,
				cooldownMinutes: Math.min(10_080, Math.max(60, Math.round(num(input.cooldownMinutes) ?? 720))),
				targets,
				type: "drift",
				wallet,
			};
		}
		default:
			return "type must be briefing, wallet, price, launches, watch, trades or drift.";
	}
}

function sanitizeCondition(input: Record<string, unknown> | null): WatchCondition | string {
	const metric = input?.metric as WatchMetric;
	if (!metric || !(metric in WATCH_METRICS))
		return `metric must be one of: ${Object.keys(WATCH_METRICS).join(", ")}.`;
	if (input?.op !== "above" && input?.op !== "below") return "op must be above or below.";
	const value = num(input.value);
	if (value === undefined) return `${metric} needs a number.`;
	const { unit } = WATCH_METRICS[metric];
	if (unit === "usd" && value <= 0) return `${metric} is in USD and must be positive.`;
	if (unit === "x" && (value <= 0 || value > 1000)) return `${metric} is a multiple, like 3.`;
	if (metric === "buy_share_1h" && (value < 0 || value > 100)) return "buy_share_1h is 0 to 100.";
	if (unit === "pct" && (value < -100 || value > 100_000)) return `${metric} is a percent.`;
	if (unit === "pct" && value <= -100 && input.op === "below") return `${metric} cannot fall below -100%.`;
	return { metric, op: input.op, value };
}

/** A metric's value as people read it: $1.2M, -10%, 3×. */
export function formatMetric(metric: WatchMetric, value: number) {
	const { unit } = WATCH_METRICS[metric];
	if (unit === "usd") return usd(value);
	if (unit === "x") return `${Number(value.toFixed(1))}×`;
	const rounded = Math.abs(value) >= 10 ? Math.round(value) : Number(value.toFixed(1));
	return metric === "buy_share_1h" ? `${rounded}%` : `${rounded > 0 ? "+" : ""}${rounded}%`;
}

/** "1h move below -10% and 1h volume vs normal above 3×". */
export function describeConditions(conditions: WatchCondition[]) {
	return conditions
		.map((c) => `${WATCH_METRICS[c.metric].label} ${c.op} ${formatMetric(c.metric, c.value)}`)
		.join(" and ");
}

function usd(value: number) {
	if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
	if (value >= 1_000) return `$${Math.round(value / 1_000)}k`;
	return `$${value < 1 ? Number(value.toPrecision(3)) : Number(value.toFixed(2))}`;
}

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** A one-line description, shown in the app and to the agent. */
export function describeSpec(spec: RoutineSpec) {
	switch (spec.type) {
		case "briefing":
			const task = spec.task.length > 70 ? `${spec.task.slice(0, 67).trimEnd()}…` : spec.task;
			return `${spec.time ? `Daily at ${spec.time}` : `Every ${spec.everyHours}h`}: ${task}`;
		case "wallet":
			return `Wallet ${short(spec.wallet)} moves ≥ ${spec.minSol} SOL`;
		case "price":
			return `${spec.symbol} ${spec.direction} ${usd(spec.price)}`;
		case "launches":
			return [
				"New pools",
				spec.keyword ? `named “${spec.keyword}”` : "",
				`≥ ${usd(spec.minLiquidityUsd)} liquidity`,
				`≥ ${usd(spec.minVolume1hUsd)} 1h volume`,
				`≤ ${spec.maxAgeMinutes}m old`,
			]
				.filter(Boolean)
				.join(", ");
		case "watch":
			return `${spec.symbol}: ${describeConditions(spec.conditions)}${spec.repeat ? "" : " (once)"}`;
		case "trades": {
			const verb = spec.side === "both" ? "buys or sells" : `${spec.side}s`;
			const size = spec.minSol !== undefined ? `${spec.minSol} SOL` : usd(spec.minUsd ?? 0);
			return `Wallet ${short(spec.wallet)} ${verb}${spec.newOnly ? " a new token" : ""} ≥ ${size}`;
		}
		case "order":
			return spec.kind === "dca"
				? `Jupiter DCA into ${spec.outputSymbol}: ${spec.rounds} buys`
				: `Jupiter order: buy ${spec.outputSymbol} ${spec.triggerCondition ?? "below"}${spec.triggerPriceUsd ? ` $${spec.triggerPriceUsd}` : ""}`;
		case "drift":
			return `Wallet ${short(spec.wallet)} off ${spec.targets.map((t) => `${t.percent}% ${t.symbol}`).join(" / ")} by > ${spec.bandPct} pts`;
	}
}

/**
 * When a routine runs next. tzOffsetMin is the device's local time minus UTC, in minutes, so a daily briefing
 * at 09:00 means 09:00 where the user is.
 */
export function nextRunAt(spec: RoutineSpec, now: number, tzOffsetMin: number) {
	if (spec.type !== "briefing") return now + INTERVAL_SEC[spec.type] * 1000;
	if (!spec.time) return now + (spec.everyHours ?? 24) * 3_600_000;
	const [hour, minute] = spec.time.split(":").map(Number);
	const local = new Date(now + tzOffsetMin * 60_000);
	let target = Date.UTC(
		local.getUTCFullYear(),
		local.getUTCMonth(),
		local.getUTCDate(),
		hour,
		minute,
	);
	if (target <= local.getTime()) target += 86_400_000;
	return target - tzOffsetMin * 60_000;
}
