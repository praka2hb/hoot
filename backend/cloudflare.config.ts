import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// Secrets are declared so local development reads them from .dev.vars. In production they are Worker secrets.
// The Worker still runs when a value is missing: CoinGecko falls back to keyless public endpoints, and the
// language-model route answers 501. See README.md.
export default defineConfig(({ mode }) => ({
	worker: {
		name: "seeker-swarm-backend",
		compatibilityDate: "2026-11-27",
		entrypoint,
		// Keep the existing <name>.<subdomain>.workers.dev URL the app talks to.
		workersDev: true,
		// Runs due routines once a minute.
		triggers: [triggers.scheduled({ schedule: "* * * * *" })],
		env: {
			COINGECKO_API_KEY: bindings.secret(),
			// Optional. A declared secret must exist before a deploy, so these two are declared for local runs
			// only. In production the Worker still reads them if they have been set as Worker secrets.
			...(mode === "production"
				? {}
				: { COINGECKO_PLAN: bindings.secret(), SOLANA_RPC_URL: bindings.secret() }),
			OPENROUTER_API_KEY: bindings.secret(),
			HELIUS_API_KEY: bindings.secret(),
			JUP_API_KEY: bindings.secret(),
			CENTAUR_API_KEY: bindings.secret(),
			// Which models read chat messages: the first one, then the second if it is unavailable.
			OPENROUTER_MODEL: bindings.text("deepseek/deepseek-v4.1-flash"),
			OPENROUTER_FALLBACK: bindings.text("qwen/qwen4-35b-a3b"),
			// Models for the agent loop, which plans and calls tools.
			AGENT_MODEL: bindings.text("deepseek/deepseek-v4.1-flash"),
			AGENT_FALLBACK: bindings.text("qwen/qwen4-35b-a3b"),
			// Expo push tokens of devices that turned alerts on. Holds no secrets.
			PUSH_TOKENS: bindings.kv(),
			// Devices, their routines and results waiting to be collected. Created on first deploy.
			DB: bindings.d1({ name: "hoot-routines" }),
			// Local development only: lets POST /routines/tick run the cron by hand.
			...(mode === "production" ? {} : { ROUTINE_TEST_TICK: bindings.text("on") }),
			// Limits on uncached language-model calls: per caller, and for everyone together.
			AI_PER_CALLER: bindings.rateLimit({ namespace: "1001", simple: { limit: 8, period: 60 } }),
			AI_GLOBAL: bindings.rateLimit({ namespace: "1002", simple: { limit: 60, period: 60 } }),
			// Limits on agent tasks, which cost several model calls each.
			AGENT_PER_CALLER: bindings.rateLimit({ namespace: "1003", simple: { limit: 6, period: 60 } }),
			AGENT_GLOBAL: bindings.rateLimit({ namespace: "1004", simple: { limit: 40, period: 60 } }),
			// Helius Developer plan: 50 RPC requests a second. Only cache misses count; cached reads cost nothing.
			RPC_PER_CALLER: bindings.rateLimit({ namespace: "1005", simple: { limit: 60, period: 10 } }),
			RPC_GLOBAL: bindings.rateLimit({ namespace: "1006", simple: { limit: 400, period: 10 } }),
		},
	},
}));
