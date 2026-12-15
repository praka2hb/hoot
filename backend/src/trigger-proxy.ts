// A narrow pass-through to Jupiter's Trigger API (limit orders and DCA), so the app never holds the Jupiter
// API key. Only the calls the app's order flow makes are allowed, the user's own Jupiter sign-in token passes
// through untouched, and nothing is stored here.
//
// Custody: order funds sit in the user's Jupiter vault (Privy) until an order fills or is cancelled. Every
// deposit and every withdrawal is a transaction the user's wallet signs; this backend cannot move funds.

import { secrets, USER_AGENT } from "./upstream.ts";

const BASE = "https://api.jup.ag/trigger/v2";
const SWAP_BASE = "https://api.jup.ag/swap/v1";
const ID = "[A-Za-z0-9-]{8,64}";

/** Method and path pattern (after /jup/trigger) the app may call. */
const ALLOWED: [string, RegExp][] = [
	["POST", /^\/auth\/(challenge|verify|refresh|logout)$/],
	["GET", /^\/vault(\/register)?$/],
	["POST", /^\/deposit\/craft$/],
	["POST", /^\/orders\/(price|dca)$/],
	["GET", /^\/orders\/history(\/dca)?$/],
	["POST", new RegExp(`^/orders/(price|dca)/(cancel|confirm-cancel)/${ID}$`)],
];

/** Query parameters history calls may pass on. */
const QUERY = new Set(["state", "offset", "limit", "sort", "dir", "mint"]);
const SWAP_QUERY = new Set([
	"inputMint",
	"outputMint",
	"amount",
	"slippageBps",
	"restrictIntermediateTokens",
]);

export function isTriggerPath(pathname: string) {
	return pathname.startsWith("/jup/trigger/");
}

export function isSwapPath(pathname: string) {
	return pathname.startsWith("/jup/swap/v1/");
}

/** Narrow pass-through to Jupiter Swap v1 (quote + unsigned swap tx), so the API key stays on the backend. */
export async function proxySwap(request: Request, url: URL): Promise<Response> {
	const path = url.pathname.slice("/jup/swap/v1".length);
	const allowed =
		(request.method === "GET" && path === "/quote") ||
		(request.method === "POST" && path === "/swap");
	if (!allowed) return Response.json({ error: "Not allowed." }, { status: 404 });

	const env = secrets();
	if (!env.JUP_API_KEY) return Response.json({ error: "Swaps are not configured." }, { status: 501 });
	const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
	if ((await env.RPC_PER_CALLER?.limit({ key: `jupswap:${caller}` }))?.success === false) {
		return Response.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
	}

	const search = new URLSearchParams();
	for (const [key, value] of url.searchParams) {
		if (SWAP_QUERY.has(key)) search.set(key, value.slice(0, 80));
	}
	const headers: Record<string, string> = {
		accept: "application/json",
		"user-agent": USER_AGENT,
		"x-api-key": env.JUP_API_KEY,
	};
	let body: string | undefined;
	if (request.method === "POST") {
		body = (await request.text()) || undefined;
		if ((body?.length ?? 0) > 64_000) return Response.json({ error: "Too large." }, { status: 413 });
		if (body) headers["content-type"] = "application/json";
	}

	const upstream = await fetch(`${SWAP_BASE}${path}${search.size ? `?${search}` : ""}`, {
		body,
		headers,
		method: request.method,
		signal: AbortSignal.timeout(20_000),
	});
	return new Response(upstream.body, {
		headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
		status: upstream.status,
	});
}

export async function proxyTrigger(request: Request, url: URL): Promise<Response> {
	const path = url.pathname.slice("/jup/trigger".length);
	if (!ALLOWED.some(([method, pattern]) => method === request.method && pattern.test(path))) {
		return Response.json({ error: "Not allowed." }, { status: 404 });
	}
	const env = secrets();
	if (!env.JUP_API_KEY) return Response.json({ error: "Orders are not configured." }, { status: 501 });
	const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
	if ((await env.RPC_PER_CALLER?.limit({ key: `jup:${caller}` }))?.success === false) {
		return Response.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
	}

	const search = new URLSearchParams();
	for (const [key, value] of url.searchParams) if (QUERY.has(key)) search.set(key, value.slice(0, 60));
	const headers: Record<string, string> = {
		accept: "application/json",
		"user-agent": USER_AGENT,
		"x-api-key": env.JUP_API_KEY,
	};
	const auth = request.headers.get("authorization");
	if (auth && /^Bearer [\w.-]{10,4096}$/.test(auth)) headers.authorization = auth;
	let body: string | undefined;
	if (request.method === "POST") {
		body = (await request.text()) || undefined;
		if ((body?.length ?? 0) > 64_000) return Response.json({ error: "Too large." }, { status: 413 });
		if (body) headers["content-type"] = "application/json";
	}

	const upstream = await fetch(`${BASE}${path}${search.size ? `?${search}` : ""}`, {
		body,
		headers,
		method: request.method,
		signal: AbortSignal.timeout(30_000),
	});
	return new Response(upstream.body, {
		headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
		status: upstream.status,
	});
}
