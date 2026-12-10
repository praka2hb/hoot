// Routines: bot work that runs on the server and reaches the user by push, even when the app is closed.
//
// A phone registers once and gets a device key; only its hash is stored. The app is the source of truth for
// which routines exist: it sends the whole list for its bots, and the server keeps their schedules and state.
// A cron runs every minute, picks the routines that are due, and runs them. Results go to the device's inbox
// (the app pulls them into each bot's thread when it opens) and out as a push.
//
// Cost: price alerts share one Jupiter call per run, launch scouts share one cached pool list, wallet watches
// cost one Helius credit per check plus ten only when something moved, token watches share one batched market
// call per run, and only briefings and watch explanations call a model, capped per device per day.

import { parseAgentRequest, runAgentTask } from "./agent.ts";
import { sendPush, PUSH_TOKEN } from "./push.ts";
import {
	describeConditions,
	describeSpec,
	formatMetric,
	LIMITS,
	WATCH_METRICS,
	nextRunAt,
	sanitizeSpec,
	type Routine,
	type RoutineSpec,
} from "./routine-spec.ts";
import { rpcUrl, secrets, upstreamFor, USER_AGENT } from "./upstream.ts";
import { evaluateOrder, type OrderState, parseVaultEvents } from "./order-watch.ts";
import { evaluateWatch, loadTokenMetrics, type TokenMetrics, type WatchState } from "./watch.ts";
import {
	evaluateDrift,
	parseTrades,
	pickTrades,
	rebalanceActions,
	type Holding,
	type TradesState,
} from "./wallet-watch.ts";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const ID = /^[A-Za-z0-9_-]{2,40}$/;
/** Routines handled per cron run. A run is due again next minute if more were waiting. */
const BATCH = 40;
const BRIEFINGS_PER_RUN = 3;
/** Fired watches that get an AI read in one run. Any beyond this alert without one. */
const EXPLAINS_PER_RUN = 3;
const INBOX_DAYS = 7;
const MAX_FAILS = 10;

interface Json {
	status: number;
	body: unknown;
}

interface RoutineRow {
	id: string;
	device_id: string;
	bot_id: string;
	bot: string;
	spec: string;
	title: string;
	enabled: number;
	next_run_at: number;
	last_run_at: number | null;
	last_status: string | null;
	state: string;
	fails: number;
	push_token: string | null;
	tz_offset: number;
}

interface Delivery {
	title: string;
	body: string;
	facts?: { label: string; value: string }[];
	actions?: unknown[];
}

interface Outcome {
	status: string;
	state: Record<string, unknown>;
	delivery?: Delivery;
	/** A one-shot routine (a price alert) turns itself off once it fires. */
	done?: boolean;
}

// ---------------------------------------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------------------------------------

let schema: Promise<unknown> | null = null;

export function db() {
	const database = secrets().DB;
	if (!database) throw new Error("Routines are not configured on this backend.");
	// Tables are created on first use, so a fresh database needs no migration step.
	schema ??= database
		.batch([
			database.prepare(
				"CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, key_hash TEXT NOT NULL, push_token TEXT, tz_offset INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL)",
			),
			database.prepare(
				"CREATE TABLE IF NOT EXISTS routines (id TEXT NOT NULL, device_id TEXT NOT NULL, bot_id TEXT NOT NULL, bot TEXT NOT NULL, spec TEXT NOT NULL, title TEXT NOT NULL, enabled INTEGER NOT NULL, next_run_at INTEGER NOT NULL, last_run_at INTEGER, last_status TEXT, state TEXT NOT NULL DEFAULT '{}', fails INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (device_id, id))",
			),
			database.prepare(
				"CREATE INDEX IF NOT EXISTS routines_due ON routines (enabled, next_run_at)",
			),
			database.prepare(
				"CREATE TABLE IF NOT EXISTS inbox (id TEXT PRIMARY KEY, device_id TEXT NOT NULL, bot_id TEXT NOT NULL, routine_id TEXT NOT NULL, at INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, facts TEXT NOT NULL, actions TEXT NOT NULL)",
			),
			database.prepare("CREATE INDEX IF NOT EXISTS inbox_device ON inbox (device_id, at)"),
			database.prepare(
				"CREATE TABLE IF NOT EXISTS shared_bots (code TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, bot TEXT NOT NULL, created_at INTEGER NOT NULL, opens INTEGER NOT NULL DEFAULT 0)",
			),
			database.prepare(
				"CREATE TABLE IF NOT EXISTS briefing_usage (device_id TEXT NOT NULL, day TEXT NOT NULL, runs INTEGER NOT NULL, PRIMARY KEY (device_id, day))",
			),
		])
		.catch((error) => {
			schema = null;
			throw error;
		});
	return { database, ready: schema };
}

export async function sha256(text: string) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomId(bytes: number) {
	const values = crypto.getRandomValues(new Uint8Array(bytes));
	return [...values].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Reads "Bearer <deviceId>.<deviceKey>" and checks the key against the stored hash. */
async function authenticate(request: Request) {
	const header = request.headers.get("authorization") ?? "";
	const match = /^Bearer ([a-f0-9]{24})\.([a-f0-9]{64})$/.exec(header);
	if (!match) return null;
	const { database, ready } = db();
	await ready;
	const row = await database
		.prepare("SELECT key_hash, tz_offset FROM devices WHERE id = ?")
		.bind(match[1])
		.first<{ key_hash: string; tz_offset: number }>();
	if (!row || row.key_hash !== (await sha256(match[2]))) return null;
	return { id: match[1], tzOffset: row.tz_offset };
}

// ---------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------

/** POST /device/register: a new device id and key. The key is shown once and only its hash is kept. */
export async function registerDevice(request: Request): Promise<Json> {
	const env = secrets();
	const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
	if ((await env.AGENT_PER_CALLER?.limit({ key: `device:${caller}` }))?.success === false) {
		return { body: { error: "Too many registrations. Try again in a minute." }, status: 429 };
	}
	const { database, ready } = db();
	await ready;
	const id = randomId(12);
	const key = randomId(32);
	const now = Date.now();
	await database
		.prepare("INSERT INTO devices (id, key_hash, created_at, seen_at) VALUES (?, ?, ?, ?)")
		.bind(id, await sha256(key), now, now)
		.run();
	return { body: { deviceId: id, deviceKey: key }, status: 200 };
}

/** Everything else under /device, /routines and /inbox needs the device key. */
export async function handleDeviceRoute(request: Request, url: URL): Promise<Json> {
	const device = await authenticate(request);
	if (!device) return { body: { error: "Unknown device. Register again." }, status: 401 };
	const { database } = db();

	if (url.pathname === "/device/push" && request.method === "POST") {
		const payload = (await request.json().catch(() => null)) as { token?: unknown } | null;
		const token =
			typeof payload?.token === "string" && PUSH_TOKEN.test(payload.token) ? payload.token : null;
		await database
			.prepare("UPDATE devices SET push_token = ?, seen_at = ? WHERE id = ?")
			.bind(token, Date.now(), device.id)
			.run();
		return { body: { ok: true, push: Boolean(token) }, status: 200 };
	}

	if (url.pathname === "/routines" && request.method === "PUT") {
		return syncRoutines(request, device.id);
	}

	if (url.pathname === "/routines" && request.method === "GET") {
		return { body: { routines: await listRoutines(device.id) }, status: 200 };
	}

	if (url.pathname === "/inbox" && request.method === "GET") {
		const { results } = await database
			.prepare(
				"SELECT id, bot_id, routine_id, at, title, body, facts, actions FROM inbox WHERE device_id = ? ORDER BY at ASC LIMIT 50",
			)
			.bind(device.id)
			.all<Record<string, string | number>>();
		return {
			body: {
				items: results.map((row) => ({
					actions: JSON.parse(String(row.actions)),
					at: row.at,
					body: row.body,
					botId: row.bot_id,
					facts: JSON.parse(String(row.facts)),
					id: row.id,
					routineId: row.routine_id,
					title: row.title,
				})),
			},
			status: 200,
		};
	}

	if (url.pathname === "/inbox/ack" && request.method === "POST") {
		const payload = (await request.json().catch(() => null)) as { ids?: unknown } | null;
		const ids = (Array.isArray(payload?.ids) ? payload.ids : [])
			.filter((id): id is string => typeof id === "string" && ID.test(id))
			.slice(0, 50);
		if (ids.length) {
			await database
				.prepare(
					`DELETE FROM inbox WHERE device_id = ? AND id IN (${ids.map(() => "?").join(",")})`,
				)
				.bind(device.id, ...ids)
				.run();
		}
		return { body: { ok: true, removed: ids.length }, status: 200 };
	}

	return { body: { error: "Not found." }, status: 404 };
}

async function listRoutines(deviceId: string) {
	const { database } = db();
	const { results } = await database
		.prepare(
			"SELECT id, bot_id, title, enabled, next_run_at, last_run_at, last_status FROM routines WHERE device_id = ? ORDER BY bot_id, id",
		)
		.bind(deviceId)
		.all<Record<string, string | number | null>>();
	return results.map((row) => ({
		botId: row.bot_id,
		enabled: row.enabled === 1,
		id: row.id,
		lastRunAt: row.last_run_at,
		lastStatus: row.last_status,
		nextRunAt: row.next_run_at,
		title: row.title,
	}));
}

/**
 * PUT /routines: the app sends every routine it has, with each one's bot context. New routines are added,
 * missing ones removed, and existing ones keep their state unless their spec changed.
 */
async function syncRoutines(request: Request, deviceId: string): Promise<Json> {
	const payload = (await request.json().catch(() => null)) as {
		tzOffsetMin?: unknown;
		routines?: unknown;
	} | null;
	const tzOffset = Math.max(-720, Math.min(840, Math.round(Number(payload?.tzOffsetMin) || 0)));
	const incoming = Array.isArray(payload?.routines) ? payload.routines : [];
	if (incoming.length > LIMITS.routinesPerDevice) {
		return {
			body: { error: `A phone can have at most ${LIMITS.routinesPerDevice} routines.` },
			status: 400,
		};
	}

	const routines: (Routine & { botId: string; bot: string; resumedAt: number })[] = [];
	for (const item of incoming as Record<string, any>[]) {
		const spec = sanitizeSpec(item?.spec);
		if (typeof spec === "string") return { body: { error: spec }, status: 400 };
		if (
			typeof item.id !== "string" ||
			!ID.test(item.id) ||
			typeof item.botId !== "string" ||
			!ID.test(item.botId)
		) {
			return { body: { error: "Each routine needs an id and a botId." }, status: 400 };
		}
		// The bot context a briefing runs with: name, voice, role, notes, skills and the user's wallet.
		const context = parseAgentRequest({
			bot: item.bot ?? {},
			message: "context",
			wallet: item.wallet,
		});
		routines.push({
			bot: JSON.stringify({ bot: context?.bot, wallet: context?.wallet }),
			botId: item.botId,
			enabled: item.enabled !== false,
			id: item.id,
			resumedAt: Number(item.resumedAt) || 0,
			spec,
			title: describeSpec(spec),
		});
	}

	const { database } = db();
	const { results: existing } = await database
		.prepare("SELECT id, spec, next_run_at, enabled, last_run_at FROM routines WHERE device_id = ?")
		.bind(deviceId)
		.all<{
			id: string;
			spec: string;
			next_run_at: number;
			enabled: number;
			last_run_at: number | null;
		}>();
	const previous = new Map(existing.map((row) => [row.id, row]));
	const now = Date.now();
	const statements = [
		database
			.prepare("UPDATE devices SET tz_offset = ?, seen_at = ? WHERE id = ?")
			.bind(tzOffset, now, deviceId),
	];
	for (const routine of routines) {
		const spec = JSON.stringify(routine.spec);
		const before = previous.get(routine.id);
		const changed = !before || before.spec !== spec;
		// The server turns a routine off when it fires once or keeps failing. The app may still say "on" because it
		// has not heard yet, so a routine only comes back on if the user switched it on after it last ran.
		const resumed = Boolean(
			before &&
			before.enabled === 0 &&
			routine.enabled &&
			routine.resumedAt > (before.last_run_at ?? 0),
		);
		const enabled = changed ? routine.enabled : before.enabled === 1 ? routine.enabled : resumed;
		// A routine turned back on, or changed, gets a fresh schedule.
		const reschedule = changed || resumed;
		statements.push(
			changed
				? database
						.prepare(
							"INSERT INTO routines (id, device_id, bot_id, bot, spec, title, enabled, next_run_at, state, fails) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', 0) ON CONFLICT (device_id, id) DO UPDATE SET bot_id = excluded.bot_id, bot = excluded.bot, spec = excluded.spec, title = excluded.title, enabled = excluded.enabled, next_run_at = excluded.next_run_at, state = '{}', fails = 0, last_status = NULL",
						)
						.bind(
							routine.id,
							deviceId,
							routine.botId,
							routine.bot,
							spec,
							routine.title,
							routine.enabled ? 1 : 0,
							// Watches start right away to record a baseline; briefings wait for their time.
							routine.spec.type === "briefing" ? nextRunAt(routine.spec, now, tzOffset) : now,
						)
				: database
						.prepare(
							"UPDATE routines SET bot = ?, enabled = ?, next_run_at = ?, fails = CASE WHEN ? THEN 0 ELSE fails END WHERE device_id = ? AND id = ?",
						)
						.bind(
							routine.bot,
							enabled ? 1 : 0,
							reschedule
								? routine.spec.type === "briefing"
									? nextRunAt(routine.spec, now, tzOffset)
									: now
								: before.next_run_at,
							reschedule ? 1 : 0,
							deviceId,
							routine.id,
						),
		);
		previous.delete(routine.id);
	}
	for (const id of previous.keys()) {
		statements.push(
			database.prepare("DELETE FROM routines WHERE device_id = ? AND id = ?").bind(deviceId, id),
		);
	}
	await database.batch(statements);
	return { body: { routines: await listRoutines(deviceId) }, status: 200 };
}

// ---------------------------------------------------------------------------------------------------------
// The cron runner
// ---------------------------------------------------------------------------------------------------------

async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
	const response = await fetch(url, {
		...init,
		headers: { accept: "application/json", "user-agent": USER_AGENT, ...init.headers },
		signal: AbortSignal.timeout(15_000),
	});
	if (!response.ok) throw new Error(`${new URL(url).hostname} returned ${response.status}`);
	return (await response.json()) as T;
}

function usd(value: number) {
	if (value >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
	return `$${Number(value.toPrecision(4))}`;
}

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** Shared, per-run data: one price lookup and one pool list for every routine that needs them. */
interface Shared {
	prices?: Promise<Record<string, { usdPrice?: number } | undefined>>;
	pools?: Promise<Pool[]>;
	tokens?: Promise<Map<string, TokenMetrics>>;
	explainsLeft: number;
}

interface Pool {
	address: string;
	name: string;
	mint: string;
	symbol: string;
	ageMinutes: number;
	liquidityUsd: number;
	volume1hUsd: number;
	priceChange1hPct: number | null;
}

async function loadPools(): Promise<Pool[]> {
	const pages = await Promise.all(
		[1, 2].map((page) => {
			const upstream = upstreamFor(
				"onchain",
				"/networks/solana/new_pools",
				`?include=base_token&page=${page}`,
			);
			return fetchJson<{ data: any[]; included?: any[] }>(upstream.url, {
				headers: upstream.headers,
			});
		}),
	);
	return pages.flatMap((page) => {
		const tokens = new Map((page.included ?? []).map((item) => [item.id, item.attributes]));
		return page.data.map(({ attributes: a, relationships: r }) => {
			const base = tokens.get(r.base_token?.data?.id) ?? {};
			return {
				address: a.address,
				ageMinutes: Math.round((Date.now() - Date.parse(a.pool_created_at)) / 60_000),
				liquidityUsd: Number(a.reserve_in_usd) || 0,
				mint: base.address ?? String(r.base_token?.data?.id ?? "").replace("solana_", ""),
				name: String(a.name ?? ""),
				priceChange1hPct: Number.isFinite(Number(a.price_change_percentage?.h1))
					? Number(a.price_change_percentage.h1)
					: null,
				symbol: base.symbol ?? "",
				volume1hUsd: Number(a.volume_usd?.h1) || 0,
			};
		});
	});
}

async function checkPrice(
	spec: Extract<RoutineSpec, { type: "price" }>,
	shared: Shared,
): Promise<Outcome> {
	const prices = await shared.prices!;
	const price = prices[spec.mint]?.usdPrice;
	if (!price) return { state: {}, status: "No price right now" };
	const hit = spec.direction === "above" ? price >= spec.price : price <= spec.price;
	if (!hit) return { state: {}, status: `${spec.symbol} at ${usd(price)}` };
	return {
		delivery: {
			actions: [{ mint: spec.mint, symbol: spec.symbol, type: "swap" }],
			body: `${spec.symbol} is at ${usd(price)}, ${spec.direction} your ${usd(spec.price)} alert. This alert is now off.`,
			facts: [
				{ label: "Price", value: usd(price) },
				{ label: "Alert", value: `${spec.direction} ${usd(spec.price)}` },
			],
			title: `${spec.symbol} ${spec.direction === "above" ? "crossed above" : "dropped below"} ${usd(spec.price)}`,
		},
		done: true,
		state: {},
		status: `Fired at ${usd(price)}`,
	};
}

async function checkLaunches(
	spec: Extract<RoutineSpec, { type: "launches" }>,
	state: Record<string, unknown>,
	shared: Shared,
): Promise<Outcome> {
	const pools = await shared.pools!;
	const matches = pools.filter(
		(pool) =>
			pool.liquidityUsd >= spec.minLiquidityUsd &&
			pool.volume1hUsd >= spec.minVolume1hUsd &&
			pool.ageMinutes <= spec.maxAgeMinutes &&
			(!spec.keyword || pool.name.toLowerCase().includes(spec.keyword)),
	);
	const seen = new Set(Array.isArray(state.seen) ? (state.seen as string[]) : []);
	const first = !Array.isArray(state.seen);
	const fresh = matches.filter((pool) => !seen.has(pool.address));
	for (const pool of matches) seen.add(pool.address);
	const next = { seen: [...seen].slice(-300) };
	// The first run only records what already exists, so turning a scout on does not flood the user.
	if (first || !fresh.length) {
		return {
			state: next,
			status: `${matches.length} matching pool${matches.length === 1 ? "" : "s"}, nothing new`,
		};
	}
	const top = fresh.slice(0, 3);
	return {
		delivery: {
			actions: top.map((pool) => ({
				mint: pool.mint,
				symbol: pool.symbol || "token",
				type: "roast",
			})),
			body: top
				.map(
					(pool) =>
						`${pool.name}: ${usd(pool.liquidityUsd)} liquidity, ${usd(pool.volume1hUsd)} 1h volume, ${pool.ageMinutes}m old${pool.priceChange1hPct === null ? "" : `, ${pool.priceChange1hPct > 0 ? "+" : ""}${pool.priceChange1hPct.toFixed(0)}% 1h`}`,
				)
				.join("\n"),
			title:
				fresh.length === 1
					? `New pool: ${top[0].name}`
					: `${fresh.length} new pools match your filters`,
		},
		state: next,
		status: `${fresh.length} new`,
	};
}

/**
 * A wallet's transactions since the last check: one Helius credit to list signatures, then ten to parse up to
 * ten of them, only when there is something new. The first check only records where to start.
 */
async function readNewTransactions(wallet: string, state: Record<string, unknown>) {
	const rpc = rpcUrl();
	const key = secrets().HELIUS_API_KEY;
	if (!rpc || !key) throw new Error("Wallet data is not configured on this backend.");
	const body = await fetchJson<{ result?: { signature: string; err: unknown }[] }>(rpc, {
		body: JSON.stringify({
			id: 1,
			jsonrpc: "2.0",
			method: "getSignaturesForAddress",
			params: [wallet, { commitment: "confirmed", limit: 20 }],
		}),
		headers: { "content-type": "application/json" },
		method: "POST",
	});
	const signatures = body.result ?? [];
	const last = typeof state.last === "string" ? state.last : null;
	const next = { last: signatures[0]?.signature ?? last };
	if (!last) return { first: true, next, rows: [] as any[] };
	const index = signatures.findIndex((item) => item.signature === last);
	const fresh = (index === -1 ? signatures : signatures.slice(0, index))
		.filter((item) => !item.err)
		.slice(0, 10);
	if (!fresh.length) return { first: false, next, rows: [] as any[] };
	const parsed = await fetchJson<{ signature: string; parsed?: any }[] | { data?: any[] }>(
		`https://mainnet.helius-rpc.com/v1/parsed-events/transactions?api-key=${key}`,
		{
			body: JSON.stringify({
				rawTransaction: "none",
				transactions: fresh.map((item) => item.signature),
			}),
			headers: { "content-type": "application/json" },
			method: "POST",
		},
	);
	const rows = Array.isArray(parsed) ? parsed : (parsed.data ?? []);
	return { first: false, next, rows };
}

async function checkWallet(
	spec: Extract<RoutineSpec, { type: "wallet" }>,
	state: Record<string, unknown>,
): Promise<Outcome> {
	const { first, next, rows } = await readNewTransactions(spec.wallet, state);
	if (first) return { state: next, status: "Watching from now" };
	if (!rows.length) return { state: next, status: "No new activity" };
	const moves = rows
		.map((row: any) => {
			const tx = row.parsed ?? row;
			let lamports = 0;
			for (const transfer of tx?.nativeTransfers ?? []) {
				if (transfer.toUserAccount === spec.wallet) lamports += Number(transfer.amount) || 0;
				if (transfer.fromUserAccount === spec.wallet) lamports -= Number(transfer.amount) || 0;
			}
			for (const transfer of tx?.tokenTransfers ?? []) {
				if (transfer.mint !== SOL_MINT) continue;
				const amount =
					Number(transfer.rawTokenAmount ?? 0) || Number(transfer.tokenAmount ?? 0) * 1e9;
				if (transfer.toUserAccount === spec.wallet) lamports += amount;
				if (transfer.fromUserAccount === spec.wallet) lamports -= amount;
			}
			const description = String(tx?.summary?.description ?? tx?.description ?? "")
				.replaceAll(spec.wallet, "The wallet")
				.slice(0, 180);
			return { description, sol: lamports / 1e9, time: tx?.blockTime };
		})
		.filter((move) => Math.abs(move.sol) >= spec.minSol);
	if (!moves.length)
		return {
			state: next,
			status: `${rows.length} small transaction${rows.length === 1 ? "" : "s"}`,
		};
	const biggest = moves.reduce((a, b) => (Math.abs(b.sol) > Math.abs(a.sol) ? b : a));
	return {
		delivery: {
			actions: [
				{
					label: "Open in Solscan",
					type: "open",
					url: `https://solscan.io/account/${spec.wallet}`,
				},
			],
			body: moves
				.slice(0, 4)
				.map((move) =>
					`${move.sol > 0 ? "+" : ""}${move.sol.toFixed(2)} SOL. ${move.description}`.trim(),
				)
				.join("\n"),
			facts: [{ label: "Wallet", value: short(spec.wallet) }],
			title: `${short(spec.wallet)} ${biggest.sol > 0 ? "received" : "moved"} ${Math.abs(biggest.sol).toFixed(2)} SOL`,
		},
		state: next,
		status: `${moves.length} move${moves.length === 1 ? "" : "s"} over ${spec.minSol} SOL`,
	};
}

/** Counts one model run against the device's daily budget, and says whether it is still within it. */
async function takeModelRun(row: RoutineRow) {
	const { database } = db();
	const day = new Date(Date.now() + row.tz_offset * 60_000).toISOString().slice(0, 10);
	const usage = await database
		.prepare(
			"INSERT INTO briefing_usage (device_id, day, runs) VALUES (?, ?, 1) ON CONFLICT (device_id, day) DO UPDATE SET runs = runs + 1 RETURNING runs",
		)
		.bind(row.device_id, day)
		.first<{ runs: number }>();
	return (usage?.runs ?? 0) <= LIMITS.briefingsPerDay;
}

async function runBriefing(
	row: RoutineRow,
	spec: Extract<RoutineSpec, { type: "briefing" }>,
	ctx: ExecutionContext,
): Promise<Outcome> {
	if (!(await takeModelRun(row))) {
		return { state: {}, status: `Skipped: ${LIMITS.briefingsPerDay} briefings a day is the limit` };
	}
	const stored = JSON.parse(row.bot) as { bot?: Record<string, unknown>; wallet?: string };
	const input = parseAgentRequest({
		bot: stored.bot ?? {},
		message: `Scheduled briefing. ${spec.task}`,
		tzOffsetMin: row.tz_offset,
		wallet: stored.wallet,
	});
	if (!input) throw new Error("The briefing could not be read.");
	const result = await runAgentTask(input, ctx, { routines: false });
	if (result.status !== 200)
		throw new Error(String(result.body.error ?? `The agent returned ${result.status}`));
	const reply = String(result.body.reply ?? "");
	const sources = (result.body.sources as string[] | undefined) ?? [];
	return {
		delivery: {
			actions: (result.body.actions as unknown[] | undefined) ?? [],
			body: reply,
			facts: sources.length ? [{ label: "Live data", value: sources.join(" · ") }] : [],
			title: spec.task.length > 60 ? `${spec.task.slice(0, 57)}…` : spec.task,
		},
		state: {},
		status: "Delivered",
	};
}

async function checkWatch(
	row: RoutineRow,
	spec: Extract<RoutineSpec, { type: "watch" }>,
	state: Record<string, unknown>,
	shared: Shared,
	ctx: ExecutionContext,
): Promise<Outcome> {
	const metrics = (await shared.tokens!).get(spec.mint);
	if (!metrics) return { state, status: "No market data for this token right now" };
	const result = evaluateWatch(spec, metrics, state as WatchState, Date.now());
	if (!result.fire) return { state: { ...result.state }, status: result.status };

	const facts = result.values.map(({ metric, value }) => ({
		label: WATCH_METRICS[metric].label.replace(/^./, (c) => c.toUpperCase()),
		value: formatMetric(metric, value),
	}));
	if (metrics.price !== undefined && !result.values.some((v) => v.metric === "price"))
		facts.unshift({ label: "Price", value: usd(metrics.price) });
	let take = "";
	if (spec.explain && shared.explainsLeft > 0 && (await takeModelRun(row))) {
		shared.explainsLeft--;
		take = await explainWatch(row, spec, facts, ctx).catch(() => "");
	}
	const after = spec.repeat
		? "I'll alert again only after this stops holding and comes back."
		: "This watch is now off.";
	return {
		delivery: {
			actions: [{ mint: spec.mint, symbol: spec.symbol, type: "swap" }],
			body: take ? `${take}\n\n${after}` : `Your conditions all hold now. ${after}`,
			facts,
			title: `${spec.symbol}: ${describeConditions(spec.conditions)}`,
		},
		done: !spec.repeat,
		state: { ...result.state },
		status: result.status,
	};
}

/** A short read of why a watch fired, from the bot that owns it, using live data. */
async function explainWatch(
	row: RoutineRow,
	spec: Extract<RoutineSpec, { type: "watch" }>,
	facts: { label: string; value: string }[],
	ctx: ExecutionContext,
) {
	const stored = JSON.parse(row.bot) as { bot?: Record<string, unknown>; wallet?: string };
	const input = parseAgentRequest({
		bot: stored.bot ?? {},
		message: `Your watch on ${spec.symbol} (mint ${spec.mint}) just fired: ${facts.map((f) => `${f.label} ${f.value}`).join(", ")}. In two or three sentences, using live data, say whether this looks like it matters and the likely cause. Set nothing up.`,
		tzOffsetMin: row.tz_offset,
		wallet: stored.wallet,
	});
	if (!input) return "";
	const answer = await runAgentTask(input, ctx, { budgetMs: 25_000, routines: false });
	return answer.status === 200 ? String(answer.body.reply ?? "").trim() : "";
}

function compact(value: number) {
	if (value >= 1e9) return `${Number((value / 1e9).toPrecision(3))}B`;
	if (value >= 1e6) return `${Number((value / 1e6).toPrecision(3))}M`;
	if (value >= 1e3) return `${Number((value / 1e3).toPrecision(3))}k`;
	return `${Number(value.toPrecision(3))}`;
}

/** Short dollar amounts for alerts: $0.12, $412, $2.16M. */
function money(value: number) {
	return value >= 1000 ? `$${compact(value)}` : usd(value);
}

/** SOL amounts that stay readable when tiny: 2.5, 0.0021. */
function sol(value: number) {
	return value >= 0.01 ? `${Number(value.toFixed(2))}` : `${Number(value.toPrecision(2))}`;
}

async function solPrice(shared: Shared) {
	return (await shared.prices)?.[SOL_MINT]?.usdPrice;
}

async function checkTrades(
	spec: Extract<RoutineSpec, { type: "trades" }>,
	state: Record<string, unknown>,
	shared: Shared,
): Promise<Outcome> {
	const { first, next, rows } = await readNewTransactions(spec.wallet, state);
	if (first) return { state: { ...next, traded: [] }, status: "Watching from now" };
	const trades = parseTrades(rows);
	const result = pickTrades(spec, trades, state as TradesState, await solPrice(shared), Date.now());
	const kept = { ...result.state, ...next };
	if (!result.fire) {
		return {
			state: kept,
			status: rows.length
				? `${trades.length} trade${trades.length === 1 ? "" : "s"}, none to alert on`
				: "No new activity",
		};
	}
	// One extra market call, only when there is something to report: names and how risky each token looks.
	const info = await loadTokenMetrics([...new Set(result.picked.map((t) => t.mint))], fetchJson).catch(
		() => new Map<string, TokenMetrics>(),
	);
	const name = (mint: string) => info.get(mint)?.symbol || short(mint);
	const top = result.picked.slice(-3).reverse();
	const lines = top.map((trade) => {
		const market = info.get(trade.mint);
		const size =
			trade.quoteMint === SOL_MINT
				? `${sol(trade.quoteAmount)} SOL${trade.usd ? ` (${money(trade.usd)})` : ""}`
				: money(trade.quoteAmount);
		const context = [
			market?.liquidity !== undefined ? `liquidity ${money(market.liquidity)}` : "",
			market?.market_cap !== undefined ? `market cap ${money(market.market_cap)}` : "",
		]
			.filter(Boolean)
			.join(", ");
		return `${trade.side === "buy" ? "Bought" : "Sold"} ${trade.amount ? `${compact(trade.amount)} ` : ""}${name(trade.mint)} for ${size}.${context ? ` ${context[0].toUpperCase()}${context.slice(1)}.` : ""}`;
	});
	const first3 = top[0];
	return {
		delivery: {
			actions: [
				...top
					.filter((trade, index, all) => all.findIndex((t) => t.mint === trade.mint) === index)
					.map((trade) => ({ mint: trade.mint, symbol: name(trade.mint), type: "swap" })),
				{ label: "Open in Solscan", type: "open", url: `https://solscan.io/account/${spec.wallet}` },
			],
			body: lines.join("\n"),
			facts: [{ label: "Wallet", value: short(spec.wallet) }],
			title:
				top.length === 1
					? `${short(spec.wallet)} ${first3.side === "buy" ? "bought" : "sold"} ${name(first3.mint)}`
					: `${short(spec.wallet)} made ${result.picked.length} trades`,
		},
		state: kept,
		status: `${result.picked.length} trade${result.picked.length === 1 ? "" : "s"} alerted`,
	};
}

/** A wallet's holdings by mint, in USD, with SOL under its wrapped mint. */
async function loadHoldings(wallet: string) {
	const rpc = rpcUrl();
	if (!rpc) throw new Error("Wallet data is not configured on this backend.");
	const body = await fetchJson<{ result?: { items: any[]; nativeBalance?: any }; error?: unknown }>(
		rpc,
		{
			body: JSON.stringify({
				id: 1,
				jsonrpc: "2.0",
				method: "getAssetsByOwner",
				params: {
					displayOptions: { showFungible: true, showNativeBalance: true },
					limit: 100,
					ownerAddress: wallet,
					page: 1,
				},
			}),
			headers: { "content-type": "application/json" },
			method: "POST",
		},
	);
	if (!body.result) throw new Error("Holdings are unavailable right now.");
	const holdings: (Holding & { priced: boolean })[] = body.result.items
		.filter((item) => item.token_info?.balance > 0)
		.map((item) => ({
			amount: item.token_info.balance / 10 ** (item.token_info.decimals ?? 0),
			mint: item.id,
			priced: Number.isFinite(item.token_info.price_info?.total_price),
			valueUsd: Number(item.token_info.price_info?.total_price) || 0,
		}));
	const native = body.result.nativeBalance;
	if (native) {
		holdings.push({
			amount: (native.lamports ?? 0) / 1e9,
			mint: SOL_MINT,
			priced: Number.isFinite(native.total_price),
			valueUsd: Number(native.total_price) || 0,
		});
	}
	return { holdings, solUsd: Number(native?.price_per_sol) || undefined };
}

async function checkDrift(
	spec: Extract<RoutineSpec, { type: "drift" }>,
	state: Record<string, unknown>,
	shared: Shared,
): Promise<Outcome> {
	const { holdings, solUsd: nativeSol } = await loadHoldings(spec.wallet);
	// Helius prices only some tokens. Held targets without a price get one from the market data instead.
	const unpriced = spec.targets
		.map((t) => holdings.find((h) => h.mint === t.mint))
		.filter((h): h is (typeof holdings)[number] => Boolean(h && !h.priced && h.amount > 0));
	if (unpriced.length) {
		const info = await loadTokenMetrics(unpriced.map((h) => h.mint), fetchJson).catch(
			() => new Map<string, TokenMetrics>(),
		);
		for (const holding of unpriced) {
			const price = info.get(holding.mint)?.price;
			if (price === undefined) throw new Error(`No price for ${short(holding.mint)} right now.`);
			holding.valueUsd = holding.amount * price;
		}
	}
	const result = evaluateDrift(spec, holdings, state, Date.now());
	if (!result.fire) return { state: { ...result.state }, status: result.status };
	const solUsd = nativeSol ?? (await solPrice(shared));
	const off = [...result.rows].sort((a, b) => Math.abs(b.offPct) - Math.abs(a.offPct));
	return {
		delivery: {
			actions: rebalanceActions(result.rows, holdings, solUsd, spec.bandPct),
			body: [
				...off.map(
					(row) =>
						`${row.symbol}: ${Math.round(row.currentPct)}% (target ${row.targetPct}%). ${row.moveUsd >= 0 ? "Buy" : "Sell"} about ${money(Math.abs(row.moveUsd))}.`,
				),
				"The buttons below rebalance against SOL; you review and sign each one.",
			].join("\n"),
			facts: [
				{ label: "Tracked value", value: money(result.total) },
				{ label: "Band", value: `± ${spec.bandPct} pts` },
			],
			title: `Portfolio drifted: ${off[0].symbol} at ${Math.round(off[0].currentPct)}% vs ${off[0].targetPct}%`,
		},
		state: { ...result.state },
		status: result.status,
	};
}

async function runOne(row: RoutineRow, shared: Shared, ctx: ExecutionContext): Promise<Outcome> {
	const spec = JSON.parse(row.spec) as RoutineSpec;
	const state = JSON.parse(row.state || "{}") as Record<string, unknown>;
	switch (spec.type) {
		case "price":
			return checkPrice(spec, shared);
		case "launches":
			return checkLaunches(spec, state, shared);
		case "wallet":
			return checkWallet(spec, state);
		case "briefing":
			return runBriefing(row, spec, ctx);
		case "watch":
			return checkWatch(row, spec, state, shared, ctx);
		case "trades":
			return checkTrades(spec, state, shared);
		case "drift":
			return checkDrift(spec, state, shared);
		case "order":
			return checkOrder(spec, state);
	}
}

async function checkOrder(
	spec: Extract<RoutineSpec, { type: "order" }>,
	state: Record<string, unknown>,
): Promise<Outcome> {
	// The vault, not the wallet: a token sent into an existing account never lists the wallet itself.
	const { first, next, rows } = await readNewTransactions(spec.vault, state);
	const result = evaluateOrder(spec, first ? [] : parseVaultEvents(rows, spec), state as OrderState, Date.now());
	const kept = { ...result.state, ...next };
	if (!result.fire) return { done: result.done, state: kept, status: first ? "Watching your order" : result.status };
	return {
		delivery: {
			actions: [
				{ label: "Open in Solscan", type: "open", url: `https://solscan.io/account/${spec.wallet}` },
			],
			body: result.lines.join("\n"),
			facts: [
				{ label: "Order", value: describeSpec(spec) },
				...(spec.kind === "dca" ? [{ label: "Buys done", value: `${result.state.fills} of ${spec.rounds}` }] : []),
			],
			title: result.lines.length === 1 ? result.lines[0].split(":")[0] : `${spec.outputSymbol} order update`,
		},
		done: result.done,
		state: kept,
		status: result.status,
	};
}

/** The bot's name, for the push title. */
function botName(row: RoutineRow) {
	try {
		return String((JSON.parse(row.bot) as { bot?: { name?: string } }).bot?.name ?? "Hoot");
	} catch {
		return "Hoot";
	}
}

/** Runs every due routine. Called by the cron trigger once a minute. */
export async function runDueRoutines(ctx: ExecutionContext, now = Date.now()) {
	if (!secrets().DB) return { ran: 0 };
	const { database, ready } = db();
	await ready;
	const { results: due } = await database
		.prepare(
			"SELECT r.*, d.push_token, d.tz_offset FROM routines r JOIN devices d ON d.id = r.device_id WHERE r.enabled = 1 AND r.next_run_at <= ? ORDER BY r.next_run_at LIMIT ?",
		)
		.bind(now, BATCH)
		.all<RoutineRow>();

	const specs = due.map((row) => JSON.parse(row.spec) as RoutineSpec);
	const mints = [
		...new Set(
			specs.flatMap((spec) =>
				spec.type === "price"
					? [spec.mint]
					: // Trades paid in SOL, and rebalancing, need SOL's USD price.
						spec.type === "trades" || spec.type === "drift"
						? [SOL_MINT]
						: [],
			),
		),
	];
	const shared: Shared = { explainsLeft: EXPLAINS_PER_RUN };
	const watched = [...new Set(specs.flatMap((spec) => (spec.type === "watch" ? [spec.mint] : [])))];
	if (watched.length) shared.tokens = loadTokenMetrics(watched, fetchJson);
	if (mints.length) {
		const key = secrets().JUP_API_KEY;
		shared.prices = fetchJson<Record<string, { usdPrice?: number }>>(
			`https://api.jup.ag/price/v3?ids=${mints.slice(0, 50).join(",")}`,
			{ headers: key ? { "x-api-key": key } : {} },
		);
	}
	if (specs.some((spec) => spec.type === "launches")) shared.pools = loadPools();
	// Briefings beyond this run's share wait a minute rather than stretching the run.
	let briefings = 0;
	const runnable = due.filter(
		(row, index) => specs[index].type !== "briefing" || ++briefings <= BRIEFINGS_PER_RUN,
	);

	const settled = await Promise.allSettled(runnable.map((row) => runOne(row, shared, ctx)));
	const statements: D1PreparedStatement[] = [];
	const pushes: { token: string; title: string; body: string; data: Record<string, unknown> }[] =
		[];
	settled.forEach((result, index) => {
		const row = runnable[index];
		const spec = JSON.parse(row.spec) as RoutineSpec;
		if (result.status === "rejected") {
			const fails = row.fails + 1;
			// Back off on repeated failures, and turn the routine off after too many.
			const delay = Math.min(60, 2 ** Math.min(fails, 6)) * 60_000;
			const message = result.reason instanceof Error ? result.reason.message : "Failed";
			statements.push(
				database
					.prepare(
						"UPDATE routines SET fails = ?, last_run_at = ?, last_status = ?, next_run_at = ?, enabled = ? WHERE device_id = ? AND id = ?",
					)
					.bind(
						fails,
						now,
						`Error: ${message}`.slice(0, 200),
						now + delay,
						fails >= MAX_FAILS ? 0 : 1,
						row.device_id,
						row.id,
					),
			);
			return;
		}
		const outcome = result.value;
		statements.push(
			database
				.prepare(
					"UPDATE routines SET fails = 0, last_run_at = ?, last_status = ?, state = ?, next_run_at = ?, enabled = ? WHERE device_id = ? AND id = ?",
				)
				.bind(
					now,
					outcome.status.slice(0, 200),
					JSON.stringify(outcome.state),
					nextRunAt(spec, now, row.tz_offset),
					outcome.done ? 0 : 1,
					row.device_id,
					row.id,
				),
		);
		if (outcome.delivery) {
			const id = randomId(12);
			const { body, title } = outcome.delivery;
			statements.push(
				database
					.prepare(
						"INSERT INTO inbox (id, device_id, bot_id, routine_id, at, title, body, facts, actions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
					)
					.bind(
						id,
						row.device_id,
						row.bot_id,
						row.id,
						now,
						title,
						body,
						JSON.stringify(outcome.delivery.facts ?? []),
						JSON.stringify(outcome.delivery.actions ?? []),
					),
			);
			if (row.push_token) {
				pushes.push({
					body: body.length > 180 ? `${body.slice(0, 177)}…` : body,
					data: { botId: row.bot_id, inboxId: id },
					title: `${botName(row)}: ${title}`.slice(0, 90),
					token: row.push_token,
				});
			}
		}
	});

	// Old, never-collected results are dropped.
	statements.push(
		database.prepare("DELETE FROM inbox WHERE at < ?").bind(now - INBOX_DAYS * 86_400_000),
	);
	if (statements.length) await database.batch(statements);

	if (pushes.length) {
		try {
			const receipts = await sendPush(
				pushes.map((push) => push.token),
				pushes.map(({ body, data, title }) => ({ body, data, title })),
			);
			// A token Expo no longer knows is removed, so the device stops being pushed to.
			const dead = receipts
				.map((receipt, index) =>
					receipt.details?.error === "DeviceNotRegistered" ? pushes[index].token : null,
				)
				.filter((token): token is string => Boolean(token));
			if (dead.length) {
				await database.batch(
					[...new Set(dead)].map((token) =>
						database
							.prepare("UPDATE devices SET push_token = NULL WHERE push_token = ?")
							.bind(token),
					),
				);
			}
		} catch {
			// The results are in the inbox either way; the app collects them when it opens.
		}
	}
	return { delivered: pushes.length, ran: runnable.length };
}
