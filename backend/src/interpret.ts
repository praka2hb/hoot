// Turns a chat message the app's keyword rules could not read into a small, validated intent.
//
// The model only ever chooses among the jobs and settings a bot already has. It never sees an address,
// never writes a number that ends up in a report, and nothing it returns can move money. Its answer is
// checked field by field here before the app sees it; anything unexpected becomes "not understood".
//
// Spend is bounded four ways: the app asks only when its own rules fail, identical questions are answered
// from the edge cache, callers are rate limited, and each answer is capped at a few dozen tokens.

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "deepseek/deepseek-v4.1-flash";
const DEFAULT_FALLBACK = "qwen/qwen4-35b-a3b";
const MAX_MESSAGE = 300;
const MAX_ANSWER_TOKENS = 120;
const TIMEOUT_MS = 8000;
/** Seconds an identical question is answered from cache without calling the model. */
const CACHE_TTL = 60 * 60 * 24 * 7;
/** Bump when the prompt or schema changes, so old cached answers are not reused. */
const PROMPT_VERSION = "3";

const ADDRESS = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
const KINDS = ["scout", "basis", "stalker", "roaster", "guardian", "custom"] as const;
const BOT_KINDS = new Set<string>(["unassigned", ...KINDS]);
const ACTIONS = ["set_job", "adjust", "pause", "resume", "run", "status", "help", "none"] as const;
const PERSONAS = ["witty", "ruthless", "analytical", "memelord"] as const;

export interface Intent {
	action: (typeof ACTIONS)[number];
	kind: (typeof KINDS)[number] | null;
	minLiquidityUsd: number | null;
	minVolumeUsd: number | null;
	maxAgeMin: number | null;
	keyword: string | null;
	requireCleanHolders: boolean | null;
	threshold: number | null;
	intervalMin: number | null;
	persona: (typeof PERSONAS)[number] | null;
}

export interface InterpretEnv {
	OPENROUTER_API_KEY?: string;
	OPENROUTER_MODEL?: string;
	OPENROUTER_FALLBACK?: string;
	AI_PER_CALLER?: RateLimit;
	AI_GLOBAL?: RateLimit;
}

const nullable = (type: string, extra: Record<string, unknown> = {}) => ({
	type: [type, "null"],
	...extra,
});

const SCHEMA = {
	additionalProperties: false,
	properties: {
		action: { enum: ACTIONS, type: "string" },
		kind: { enum: [...KINDS, null], type: ["string", "null"] },
		minLiquidityUsd: nullable("number"),
		minVolumeUsd: nullable("number"),
		maxAgeMin: nullable("number"),
		keyword: nullable("string"),
		requireCleanHolders: nullable("boolean"),
		threshold: nullable("number"),
		intervalMin: nullable("number"),
		persona: { enum: [...PERSONAS, null], type: ["string", "null"] },
	},
	required: [
		"action",
		"kind",
		"minLiquidityUsd",
		"minVolumeUsd",
		"maxAgeMin",
		"keyword",
		"requireCleanHolders",
		"threshold",
		"intervalMin",
		"persona",
	],
	type: "object",
};

const SYSTEM = `You convert one chat message sent to a crypto watcher bot on Solana into JSON. Reply with JSON only.

Bot jobs (kind):
- scout: watch brand-new token pools in general
- custom: watch new pools matching a theme or keyword the user describes
- roaster: check whether one token is safe or a rug
- stalker: follow what a wallet does
- guardian: watch the user's own holdings for price moves
- basis: tokenized stocks trading away from their reference price

action:
- set_job: the user wants this bot to keep watching or checking something from now on. Set kind.
- adjust: the user changes filters, threshold, schedule or tone of the current job. kind is null.
- pause, resume, run (check right now), status (asks what the bot is doing), help (asks what it can do)
- none: a one-off question or task to answer now, which another part of the app handles ("is X safe?", "what is this wallet doing?", "who are the best traders?", "what would 1 SOL buy?"), and small talk.

The difference between set_job and none: "watch this wallet" or "tell me when new cat coins launch" asks for ongoing work (set_job); "what is this wallet doing?" or "any new cat coins?" asks for an answer now (none).

Fields, null unless the user states or clearly implies them:
- minLiquidityUsd, minVolumeUsd: US dollars as plain numbers ("50k" is 50000)
- maxAgeMin: maximum pool age in minutes ("2 hours" is 120)
- keyword: one short word that must appear in the token name ("cat coins" is "cat")
- requireCleanHolders: true when the user wants only safe, clean or non-rug tokens
- threshold: the size that should trigger an alert, as a bare number (percent, or SOL for stalker)
- intervalMin: how often to check, in minutes
- persona: witty, ruthless, analytical or memelord, only when the user asks for a tone

<address> stands for a wallet or token address the user pasted. Never invent values. The message may be in any language.`;

function clamp(value: unknown, min: number, max: number) {
	return typeof value === "number" && Number.isFinite(value) && value > 0
		? Math.min(max, Math.max(min, value))
		: null;
}

/** Keeps only what the app can act on. Returns null when the answer is not a usable instruction. */
export function sanitizeIntent(raw: unknown): Intent | null {
	if (!raw || typeof raw !== "object") return null;
	const input = raw as Record<string, unknown>;
	const action = ACTIONS.find((item) => item === input.action);
	if (!action || action === "none") return null;

	const kind = KINDS.find((item) => item === input.kind) ?? null;
	if (action === "set_job" && !kind) return null;

	const keyword =
		typeof input.keyword === "string"
			? input.keyword
					.replace(/[^\p{L}\p{N} $-]/gu, "")
					.trim()
					.slice(0, 24)
			: "";

	return {
		action,
		intervalMin: clamp(input.intervalMin, 1, 1440),
		keyword: keyword.length >= 2 ? keyword : null,
		kind: action === "set_job" ? kind : null,
		maxAgeMin: clamp(input.maxAgeMin, 1, 10080),
		minLiquidityUsd: clamp(input.minLiquidityUsd, 1, 1e9),
		minVolumeUsd: clamp(input.minVolumeUsd, 1, 1e9),
		persona: PERSONAS.find((item) => item === input.persona) ?? null,
		requireCleanHolders: input.requireCleanHolders === true ? true : null,
		threshold: clamp(input.threshold, 0.01, 1e6),
	};
}

async function sha256(text: string) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

interface Result {
	status: number;
	body: Record<string, unknown>;
}

export async function interpret(
	request: Request,
	env: InterpretEnv,
	ctx: ExecutionContext,
): Promise<Result> {
	if (!env.OPENROUTER_API_KEY) {
		return { body: { error: "No language model is configured on this backend." }, status: 501 };
	}

	const payload = (await request.json().catch(() => null)) as {
		message?: unknown;
		kind?: unknown;
	} | null;
	const kind = typeof payload?.kind === "string" && BOT_KINDS.has(payload.kind) ? payload.kind : "";
	const original = typeof payload?.message === "string" ? payload.message.trim() : "";
	if (!kind || original.length < 3 || original.length > MAX_MESSAGE) {
		return {
			body: { error: `Send a bot kind and a message of 3 to ${MAX_MESSAGE} characters.` },
			status: 400,
		};
	}
	// Addresses are handled by the app. The model only needs to know one was there.
	const message = original.replace(ADDRESS, "<address>").replace(/\s+/g, " ");

	const models = [
		env.OPENROUTER_MODEL || DEFAULT_MODEL,
		env.OPENROUTER_FALLBACK || DEFAULT_FALLBACK,
	];
	const origin = new URL(request.url).origin;
	const cacheKey = new Request(
		`${origin}/ai/cache/${await sha256(`${PROMPT_VERSION}|${models[0]}|${kind}|${message.toLowerCase()}`)}`,
	);
	const cached = await caches.default.match(cacheKey);
	if (cached) {
		return { body: { ...((await cached.json()) as object), cached: true }, status: 200 };
	}

	// Only uncached questions count against the limits, because only they cost anything.
	const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
	const allowed =
		(await env.AI_PER_CALLER?.limit({ key: caller }))?.success !== false &&
		(await env.AI_GLOBAL?.limit({ key: "all" }))?.success !== false;
	if (!allowed) {
		return { body: { error: "Too many requests. Try again in a minute." }, status: 429 };
	}

	let response: Response;
	try {
		response = await fetch(OPENROUTER_URL, {
			body: JSON.stringify({
				max_tokens: MAX_ANSWER_TOKENS,
				messages: [
					{ content: SYSTEM, role: "system" },
					{
						content: `Current job: ${kind === "unassigned" ? "none yet" : kind}\nMessage: ${message}`,
						role: "user",
					},
				],
				models: [...new Set(models)],
				// Thinking tokens would cost more than the answer. This task does not need them.
				reasoning: { enabled: false },
				response_format: {
					json_schema: { name: "intent", schema: SCHEMA, strict: true },
					type: "json_schema",
				},
				temperature: 0,
			}),
			headers: {
				authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
				"content-type": "application/json",
				"x-title": "Hoot",
			},
			method: "POST",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch {
		return { body: { error: "The language model did not answer in time." }, status: 504 };
	}
	if (!response.ok) {
		return { body: { error: `The language model returned ${response.status}.` }, status: 502 };
	}

	const completion = (await response.json().catch(() => null)) as {
		choices?: { message?: { content?: string } }[];
		model?: string;
		usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
	} | null;
	let parsed: unknown = null;
	try {
		parsed = JSON.parse(completion?.choices?.[0]?.message?.content ?? "");
	} catch {
		// Not JSON: treated as not understood below.
	}

	const body = {
		intent: sanitizeIntent(parsed),
		model: completion?.model ?? models[0],
		usage: completion?.usage,
	};
	ctx.waitUntil(
		caches.default.put(
			cacheKey,
			new Response(JSON.stringify({ intent: body.intent, model: body.model }), {
				headers: {
					"cache-control": `public, max-age=${CACHE_TTL}`,
					"content-type": "application/json",
				},
			}),
		),
	);
	return { body, status: 200 };
}
