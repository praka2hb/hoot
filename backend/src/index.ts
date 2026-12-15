import { runAgent } from "./agent.ts";
import { designBot } from "./design.ts";
import { PUSH_TOKEN, sendPush } from "./push.ts";
import { handleDeviceRoute, registerDevice, runDueRoutines } from "./routines.ts";
import { getSharedBot, shareBot } from "./share.ts";
import { interpret } from "./interpret.ts";
import { isSwapPath, isTriggerPath, proxySwap, proxyTrigger } from "./trigger-proxy.ts";
import { mode, rpcUrl, secrets, upstreamFor, USER_AGENT } from "./upstream.ts";

// Hoot backend: the only place the CoinGecko API key lives.
//
// The mobile app never talks to CoinGecko directly. It calls this Worker, which checks the request against a
// short allowlist, adds the key, caches the answer at the edge and returns it. Nothing secret ships in the APK.
//
//   GET  /health                 -> which upstream mode is active
//   GET  /cg/onchain/<path>      -> CoinGecko onchain (GeckoTerminal) endpoints
//   GET  /cg/<path>              -> CoinGecko core endpoints
//   POST /rpc                    -> read-only Solana JSON-RPC (Helius when HELIUS_API_KEY is set, else SOLANA_RPC_URL)
//   POST /agent/design           -> design a bot (name, role, skills, starters) from a plain description
//   POST /agent/run              -> give a bot a task; it calls data tools and answers (only with OPENROUTER_API_KEY)
//   POST /ai/interpret           -> read a chat message the app's own rules could not (only with OPENROUTER_API_KEY)
//   POST /device/register        -> a device id and key for routines (the key is shown once)
//   POST /device/push            -> attach or clear the device's Expo push token (device key)
//   PUT  /routines               -> replace the device's routines; GET lists them with last status (device key)
//   GET  /inbox, POST /inbox/ack -> routine results waiting for the app, and acknowledging them (device key)
//   POST /bots/share             -> a share code for a bot's setup (never its memory or chat)
//   GET  /bots/shared/<code>     -> a shared bot's setup, to preview and add
//   cron, every minute           -> runs due routines and pushes what they find
//   POST /push/register          -> remember a device's Expo push token
//   POST /push/test              -> send one fixed test alert to a registered device

const ADDR = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const ADDR_LIST = `${ADDR}(?:,${ADDR}){0,99}`;

interface Route {
	pattern: RegExp;
	/** Seconds the edge may reuse a successful answer. */
	ttl: number;
}

// Only what the bots use. Anything else is refused, so the key cannot be spent on arbitrary endpoints.
const ONCHAIN_ROUTES: Route[] = [
	{ pattern: /^\/networks\/solana\/new_pools$/, ttl: 30 },
	{ pattern: /^\/networks\/solana\/trending_pools$/, ttl: 60 },
	{ pattern: /^\/pools\/megafilter$/, ttl: 30 },
	{ pattern: new RegExp(`^/networks/solana/tokens/${ADDR}$`), ttl: 30 },
	{ pattern: new RegExp(`^/networks/solana/tokens/${ADDR}/info$`), ttl: 300 },
	{ pattern: new RegExp(`^/networks/solana/tokens/${ADDR}/pools$`), ttl: 60 },
	{ pattern: new RegExp(`^/networks/solana/tokens/${ADDR}/top_holders$`), ttl: 300 },
	{ pattern: new RegExp(`^/networks/solana/tokens/multi/${ADDR_LIST}$`), ttl: 30 },
	{ pattern: new RegExp(`^/networks/solana/pools/${ADDR}$`), ttl: 30 },
	{ pattern: new RegExp(`^/networks/solana/pools/${ADDR}/trades$`), ttl: 20 },
	{ pattern: new RegExp(`^/networks/solana/pools/${ADDR}/ohlcv/(minute|hour|day)$`), ttl: 60 },
	{ pattern: new RegExp(`^/simple/networks/solana/token_price/${ADDR_LIST}$`), ttl: 20 },
];

const CORE_ROUTES: Route[] = [
	{ pattern: /^\/rwas\/markets$/, ttl: 120 },
	{ pattern: /^\/rwas\/[a-z0-9-]{1,64}$/, ttl: 60 },
	{ pattern: /^\/simple\/price$/, ttl: 20 },
];

// Read-only methods the wallet bots need, with how long an answer may be reused. No sendTransaction: this proxy
// never moves anything. Every call costs a Helius credit, so identical reads share one edge-cached answer. A
// confirmed transaction never changes, so it is kept for a day; balances and signature lists for seconds.
const RPC_METHODS: Record<string, number> = {
	getAccountInfo: 10,
	getBalance: 10,
	getLatestBlockhash: 2,
	getSignaturesForAddress: 5,
	getSlot: 2,
	getTokenAccountsByOwner: 10,
	getTokenSupply: 300,
	getTransaction: 86_400,
};

const CORS = {
	"access-control-allow-headers": "authorization, content-type",
	"access-control-allow-methods": "GET, POST, PUT, OPTIONS",
	"access-control-allow-origin": "*",
};

/** A device that has not opened the app for this long is forgotten. */
const PUSH_TOKEN_TTL = 60 * 60 * 24 * 90;
const PUSH_TEST_GAP_MS = 30_000;

interface PushDevice {
	registeredAt: number;
	testedAt?: number;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
	return new Response(JSON.stringify(body), {
		headers: { "content-type": "application/json; charset=utf-8", ...CORS, ...headers },
		status,
	});
}

/** Drops any key a caller tries to smuggle in and sorts the rest, so equal requests share one cache entry. */
function cleanSearch(params: URLSearchParams) {
	const kept = [...params]
		.filter(([name]) => !/^x[-_]cg[-_]/i.test(name))
		.sort(([a], [b]) => a.localeCompare(b));
	const search = new URLSearchParams(kept).toString();
	return search ? `?${search}` : "";
}

async function proxyCoinGecko(request: Request, url: URL, ctx: ExecutionContext) {
	const rest = url.pathname.slice("/cg".length);
	const onchain = rest.startsWith("/onchain/");
	const path = onchain ? rest.slice("/onchain".length) : rest;
	const route = (onchain ? ONCHAIN_ROUTES : CORE_ROUTES).find((item) => item.pattern.test(path));
	if (!route) {
		return json({ error: "This endpoint is not available through the Hoot backend." }, 404);
	}

	const search = cleanSearch(url.searchParams);
	const cacheKey = new Request(`${url.origin}${url.pathname}${search}`, { method: "GET" });
	const cache = caches.default;
	const cached = await cache.match(cacheKey);
	if (cached) {
		const hit = new Response(cached.body, cached);
		hit.headers.set("x-swarm-cache", "hit");
		return hit;
	}

	const upstream = upstreamFor(onchain ? "onchain" : "core", path, search);
	const response = await fetch(upstream.url, { headers: upstream.headers });
	const body = await response.text();

	if (!response.ok) {
		// Pass the status through so the app can tell a rate limit from a missing token. Never cached.
		const retryAfter = response.headers.get("retry-after");
		return json(
			{ error: `CoinGecko returned ${response.status}`, mode: mode() },
			response.status,
			retryAfter ? { "retry-after": retryAfter } : {},
		);
	}

	const fresh = new Response(body, {
		headers: {
			"cache-control": `public, max-age=${route.ttl}`,
			"content-type": "application/json; charset=utf-8",
			"x-swarm-cache": "miss",
			"x-swarm-source": "CoinGecko",
			...CORS,
		},
	});
	ctx.waitUntil(cache.put(cacheKey, fresh.clone()));
	return fresh;
}

async function proxyRpc(request: Request, ctx: ExecutionContext) {
	let payload: { id?: unknown; jsonrpc?: string; method?: string; params?: unknown };
	try {
		payload = await request.json();
	} catch {
		return json({ error: "Body must be a single JSON-RPC request." }, 400);
	}
	if (
		Array.isArray(payload) ||
		typeof payload.method !== "string" ||
		!Object.hasOwn(RPC_METHODS, payload.method)
	) {
		return json(
			{
				error: { code: -32601, message: "Method not allowed by this proxy" },
				id: payload?.id ?? null,
				jsonrpc: "2.0",
			},
			403,
		);
	}

	// The public Solana RPC refuses requests from Workers, so there is nothing useful to fall back to.
	// Without a private RPC configured the app reads the chain directly instead.
	const upstream = rpcUrl();
	if (!upstream) {
		return json({ error: "No Solana RPC is configured on this backend." }, 501);
	}

	const id = payload.id ?? 1;
	const params = JSON.stringify(payload.params ?? []);
	const reply = (body: unknown, status: number, cache: "hit" | "miss") =>
		json({ ...(body as object), id }, status, { "x-swarm-cache": cache });
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(`${payload.method}|${params}`),
	);
	const hash = [...new Uint8Array(digest)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
	const cacheKey = new Request(`https://rpc-cache.hoot/${hash}`);
	const hit = await caches.default.match(cacheKey);
	if (hit) return reply(await hit.json(), 200, "hit");

	// Stay under the Helius plan's request rate: per caller, and across everyone.
	const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
	const env = secrets();
	if (
		(await env.RPC_PER_CALLER?.limit({ key: caller }))?.success === false ||
		(await env.RPC_GLOBAL?.limit({ key: "all" }))?.success === false
	) {
		return json(
			{
				error: { code: 429, message: "Too many requests. Try again shortly." },
				id,
				jsonrpc: "2.0",
			},
			429,
			{
				"retry-after": "10",
			},
		);
	}

	const response = await fetch(upstream, {
		body: `{"jsonrpc":"2.0","id":1,"method":${JSON.stringify(payload.method)},"params":${params}}`,
		headers: { "content-type": "application/json", "user-agent": USER_AGENT },
		method: "POST",
	});
	const body = (await response.json().catch(() => null)) as {
		result?: unknown;
		error?: unknown;
	} | null;
	if (!body) {
		return json(
			{
				error: { code: -32603, message: "The RPC returned an unreadable answer." },
				id,
				jsonrpc: "2.0",
			},
			502,
		);
	}
	// Only clean answers are reused: never an error, and never a transaction that is not found yet.
	if (response.ok && !body.error && body.result != null) {
		const ttl = RPC_METHODS[payload.method];
		ctx.waitUntil(
			caches.default.put(
				cacheKey,
				new Response(JSON.stringify(body), {
					headers: { "cache-control": `public, max-age=${ttl}` },
				}),
			),
		);
	}
	return reply(body, response.status, "miss");
}

async function handlePush(request: Request, url: URL) {
	const store = secrets().PUSH_TOKENS;
	if (!store) {
		return json({ error: "Alerts are not configured on this backend." }, 501);
	}
	const payload = (await request.json().catch(() => null)) as { token?: unknown } | null;
	const token = typeof payload?.token === "string" ? payload.token : "";
	if (!PUSH_TOKEN.test(token)) {
		return json({ error: "Body must carry a valid Expo push token." }, 400);
	}
	const device = await store.get<PushDevice>(token, "json");

	if (url.pathname === "/push/register") {
		// One write per device per day is enough to keep it from expiring.
		if (!device || Date.now() - device.registeredAt > 86_400_000) {
			await store.put(
				token,
				JSON.stringify({ ...device, registeredAt: Date.now() } satisfies PushDevice),
				{
					expirationTtl: PUSH_TOKEN_TTL,
				},
			);
		}
		return json({ ok: true });
	}

	if (url.pathname === "/push/test") {
		if (!device) {
			return json({ error: "This device is not registered for alerts." }, 404);
		}
		if (device.testedAt && Date.now() - device.testedAt < PUSH_TEST_GAP_MS) {
			return json({ error: "A test alert was just sent. Try again in a moment." }, 429);
		}
		await store.put(
			token,
			JSON.stringify({ ...device, testedAt: Date.now() } satisfies PushDevice),
			{
				expirationTtl: PUSH_TOKEN_TTL,
			},
		);
		const [result] = await sendPush([token], {
			body: "Alerts are working on this device.",
			title: "Hoot",
		});
		if (result?.status !== "ok") {
			// Expo says the token is dead (app uninstalled): stop keeping it.
			if (result?.details?.error === "DeviceNotRegistered") await store.delete(token);
			return json({ error: result?.message ?? "Expo could not deliver the alert." }, 502);
		}
		return json({ ok: true });
	}

	return json({ error: "Not found" }, 404);
}

export default {
	async fetch(request, _env, ctx) {
		const url = new URL(request.url);

		if (request.method === "OPTIONS") {
			return new Response(null, { headers: CORS, status: 204 });
		}
		if (url.pathname === "/" || url.pathname === "/health") {
			return json({
				agent: secrets().OPENROUTER_API_KEY ? "on" : "off",
				ai: secrets().OPENROUTER_API_KEY ? "on" : "off",
				coingecko: mode(),
				ok: true,
				push: secrets().PUSH_TOKENS ? "on" : "off",
				routines: secrets().DB ? "on" : "off",
				rpc: rpcUrl() ? "proxied" : "direct",
				service: "seeker-swarm-backend",
			});
		}
		if (url.pathname === "/rpc") {
			return request.method === "POST" ? proxyRpc(request, ctx) : json({ error: "Use POST." }, 405);
		}
		if (url.pathname === "/bots/share" || url.pathname.startsWith("/bots/shared/")) {
			if (!secrets().DB) return json({ error: "Sharing is not configured on this backend." }, 501);
			if (url.pathname === "/bots/share") {
				if (request.method !== "POST") return json({ error: "Use POST." }, 405);
				const result = await shareBot(request);
				return json(result.body, result.status);
			}
			if (request.method !== "GET") return json({ error: "Use GET." }, 405);
			const result = await getSharedBot(url.pathname.slice("/bots/shared/".length).toUpperCase());
			return json(result.body, result.status);
		}
		if (url.pathname === "/device/register") {
			if (request.method !== "POST") return json({ error: "Use POST." }, 405);
			const result = await registerDevice(request);
			return json(result.body, result.status);
		}
		if (
			url.pathname === "/routines/tick" &&
			secrets().ROUTINE_TEST_TICK === "on" &&
			request.method === "POST"
		) {
			// ?ahead=<hours> pretends it is later, so a scheduled briefing can be tried without waiting.
			const ahead = Math.min(48, Math.max(0, Number(url.searchParams.get("ahead")) || 0));
			return json(await runDueRoutines(ctx, Date.now() + ahead * 3_600_000));
		}
		if (["/device/push", "/routines", "/inbox", "/inbox/ack"].includes(url.pathname)) {
			if (!secrets().DB)
				return json({ error: "Routines are not configured on this backend." }, 501);
			const result = await handleDeviceRoute(request, url);
			return json(result.body, result.status);
		}
		if (url.pathname === "/agent/design") {
			if (request.method !== "POST") return json({ error: "Use POST." }, 405);
			const result = await designBot(request, ctx);
			return json(result.body, result.status);
		}
		if (url.pathname === "/agent/run") {
			if (request.method !== "POST") return json({ error: "Use POST." }, 405);
			const result = await runAgent(request, ctx);
			return json(result.body, result.status);
		}
		if (url.pathname === "/ai/interpret") {
			if (request.method !== "POST") return json({ error: "Use POST." }, 405);
			const result = await interpret(request, secrets(), ctx);
			return json(result.body, result.status);
		}
		if (url.pathname.startsWith("/push/")) {
			return request.method === "POST"
				? handlePush(request, url)
				: json({ error: "Use POST." }, 405);
		}
		if (isTriggerPath(url.pathname)) {
			const response = await proxyTrigger(request, url);
			for (const [key, value] of Object.entries(CORS)) response.headers.set(key, value);
			return response;
		}
		if (isSwapPath(url.pathname)) {
			const response = await proxySwap(request, url);
			for (const [key, value] of Object.entries(CORS)) response.headers.set(key, value);
			return response;
		}
		if (url.pathname.startsWith("/cg/")) {
			return request.method === "GET"
				? proxyCoinGecko(request, url, ctx)
				: json({ error: "Use GET." }, 405);
		}
		return json({ error: "Not found" }, 404);
	},
	async scheduled(_controller, _env, ctx) {
		await runDueRoutines(ctx);
	},
} satisfies ExportedHandler;
