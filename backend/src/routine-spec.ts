// What a routine is, the limits on it, and when it runs next. Shared by the agent's routine tools, the sync
// route and the cron runner, so a routine is checked the same way wherever it comes from.

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** A briefing runs the bot's agent on a task and sends the answer. The other three need no language model. */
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
	  };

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
};

/** How often each kind is checked. Briefings follow their own schedule. */
export const INTERVAL_SEC = { launches: 180, price: 60, wallet: 120 } as const;

function num(value: unknown) {
	const parsed = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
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
		default:
			return "type must be briefing, wallet, price or launches.";
	}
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
