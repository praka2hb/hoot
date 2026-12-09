import { env } from "cloudflare:workers";

import type { InterpretEnv } from "./interpret.ts";

// Upstream hosts and the secrets the Worker reads. Shared by the CoinGecko proxy and the agent's tools.

const PRO_HOST = "https://pro-api.coingecko.com/api/v3";
const DEMO_HOST = "https://api.coingecko.com/api/v3";
const KEYLESS_ONCHAIN_HOST = "https://api.geckoterminal.com/api/v2";
// Some upstreams reject requests that carry no User-Agent, which is what a Worker sends by default.
export const USER_AGENT = "seeker-swarm-backend/1.0";

export interface Secrets extends InterpretEnv {
	COINGECKO_API_KEY?: string;
	/** "pro" for paid plans including Analyst (default), "demo" for a free Demo key. */
	COINGECKO_PLAN?: string;
	/** Any mainnet RPC. Only used when there is no HELIUS_API_KEY. */
	SOLANA_RPC_URL?: string;
	PUSH_TOKENS?: KVNamespace;
	HELIUS_API_KEY?: string;
	JUP_API_KEY?: string;
	CENTAUR_API_KEY?: string;
	/** Models for the agent loop: the first, then the fallback. */
	AGENT_MODEL?: string;
	AGENT_FALLBACK?: string;
	AGENT_PER_CALLER?: RateLimit;
	AGENT_GLOBAL?: RateLimit;
	RPC_PER_CALLER?: RateLimit;
	RPC_GLOBAL?: RateLimit;
	/** Devices, routines and the results waiting for each device. */
	DB?: D1Database;
	/** Set only in local development: allows POST /routines/tick to run the cron by hand. */
	ROUTINE_TEST_TICK?: string;
}

export function secrets(): Secrets {
	return env as unknown as Secrets;
}

/**
 * The Solana RPC the Worker reads from. With a Helius key this is Helius mainnet, so rotating that one key
 * updates the RPC, the wallet tools and the transaction parser together.
 */
export function rpcUrl() {
	const { HELIUS_API_KEY, SOLANA_RPC_URL } = secrets();
	if (HELIUS_API_KEY) return `https://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}`;
	return SOLANA_RPC_URL || undefined;
}

export type Mode = "pro" | "demo" | "keyless";

export function mode(): Mode {
	const { COINGECKO_API_KEY, COINGECKO_PLAN } = secrets();
	if (!COINGECKO_API_KEY) return "keyless";
	return COINGECKO_PLAN === "demo" ? "demo" : "pro";
}

export function upstreamFor(kind: "onchain" | "core", path: string, search: string) {
	const active = mode();
	const headers: Record<string, string> = { accept: "application/json", "user-agent": USER_AGENT };
	const key = secrets().COINGECKO_API_KEY;

	if (active === "pro" && key) {
		headers["x-cg-pro-api-key"] = key;
		return { headers, url: `${PRO_HOST}${kind === "onchain" ? "/onchain" : ""}${path}${search}` };
	}
	if (active === "demo" && key) {
		headers["x-cg-demo-api-key"] = key;
		return { headers, url: `${DEMO_HOST}${kind === "onchain" ? "/onchain" : ""}${path}${search}` };
	}
	// No key configured: public endpoints, which are tightly rate limited per IP.
	return {
		headers,
		url:
			kind === "onchain"
				? `${KEYLESS_ONCHAIN_HOST}${path}${search}`
				: `${DEMO_HOST}${path}${search}`,
	};
}
