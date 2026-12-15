// Designs a bot from a plain description: "a bot that watches what top traders do on SOL and roasts every
// memecoin I send it". One small model call returns its identity, role, skills, starter questions and, when
// the description asks for background monitoring, one instruction for the app's job system.
//
// The answer is cached by description, so the same idea costs nothing twice. Addresses in the description are
// masked before the model sees them and put back afterwards.

import { SKILLS, SKILL_IDS, type SkillId } from "./tools.ts";
import { secrets } from "./upstream.ts";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "deepseek/deepseek-v4.1-flash";
const PROMPT_VERSION = "4";
const MAX_DESCRIPTION = 500;
const TIMEOUT_MS = 15_000;
const ADDRESS = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
const PERSONAS = ["witty", "ruthless", "analytical", "memelord"] as const;
const COLORS = [
	"#F97316",
	"#EAB308",
	"#22C55E",
	"#14B8A6",
	"#3B82F6",
	"#8B5CF6",
	"#EC4899",
	"#EF4444",
	"#737373",
];
const SHAPES = ["circle", "squircle", "diamond", "hexagon", "triangle", "star"] as const;

const SYSTEM = `You design bots for Hoot, a Solana mobile app where each bot is a persistent AI teammate. From the user's description, write the bot's setup.

Skills (pick only what the bot needs; fewer is better):
${SKILL_IDS.map((id) => `- ${id}: ${SKILLS[id].label} (${SKILLS[id].tools.join(", ")})`).join("\n")}
Every bot also has memory.

Background monitoring the backend can run on a schedule and push while the app is closed:
- scout new Solana pools by liquidity, 1h volume, age and name keyword
- watch a token for price levels, % moves, volume spikes, liquidity drops or market cap
- watch a wallet for token buys/sells (copy/follow) or SOL moves above a size
- watch a wallet's target portfolio mix for drift
- scheduled briefings (daily at a time or every N hours) on traders, tokens, wallets or stocks
If the description asks for ongoing monitoring or a recurring schedule, set watch_kind to the closest category (scout, stalker, guardian, roaster, basis) and watch to one plain instruction the user can send as its first message, e.g. "Follow <address1> and tell me when it buys something over 1 SOL", "Ping me when a new cat coin under 30 minutes old has $50k volume", or "Every morning at 9 tell me what top traders are doing on SOL". If nothing needs ongoing monitoring, set watch_kind to "none" and watch to null; the bot answers when asked.

name: 1 to 3 words, catchy, not generic. label: what it does, at most 6 words.
role: standing instructions in the second person, 2 to 5 sentences: what to focus on, what to check first, how to report, what to avoid. Concrete and specific to the description. Describe checks in plain words; never write tool names. Keep any address the user gave in the role, written as its <addressN> token, so the bot knows exactly what to look at.
starters: three short questions the user could ask it right away, at most 60 characters each. Say "the wallet" or "this token" instead of repeating an address.
persona: witty, ruthless (blunt), analytical, or memelord.
<addressN> stands for an address the user pasted; copy those tokens exactly where needed. Never invent addresses, numbers the user did not give, or abilities the skills do not have. Write in the user's language.`;

const SCHEMA = {
	additionalProperties: false,
	properties: {
		color: { enum: COLORS, type: "string" },
		label: { type: "string" },
		name: { type: "string" },
		persona: { enum: PERSONAS, type: "string" },
		role: { type: "string" },
		shape: { enum: SHAPES, type: "string" },
		skills: { items: { enum: SKILL_IDS, type: "string" }, type: "array" },
		starters: { items: { type: "string" }, type: "array" },
		watch: { type: ["string", "null"] },
		watch_kind: {
			enum: ["scout", "stalker", "guardian", "roaster", "basis", "none"],
			type: "string",
		},
	},
	required: [
		"name",
		"label",
		"persona",
		"color",
		"shape",
		"role",
		"skills",
		"starters",
		"watch_kind",
		"watch",
	],
	type: "object",
};

export interface BotDesign {
	name: string;
	label: string;
	persona: (typeof PERSONAS)[number];
	avatar: { color: string; shape: (typeof SHAPES)[number] };
	role: string;
	skills: SkillId[];
	starters: string[];
	watch: string | null;
}

/** Clamps whatever the model returned into a design the app can trust, and puts masked addresses back. */
export function sanitizeDesign(raw: unknown, addresses: string[]): BotDesign | null {
	if (!raw || typeof raw !== "object") return null;
	const input = raw as Record<string, unknown>;
	const unmask = (value: string) =>
		value.replace(/<address(\d+)>/g, (match, index) => addresses[Number(index) - 1] ?? match);
	const clean = (value: unknown, max: number) =>
		typeof value === "string" ? unmask(value.replace(/\s+/g, " ").trim()).slice(0, max) : "";
	const name = clean(input.name, 32);
	const role = clean(input.role, 800);
	if (!name || !role) return null;
	const watch = clean(input.watch, 300);
	return {
		avatar: {
			color: COLORS.includes(input.color as string) ? (input.color as string) : COLORS[0],
			shape: SHAPES.includes(input.shape as never)
				? (input.shape as BotDesign["avatar"]["shape"])
				: "circle",
		},
		label: clean(input.label, 48),
		name,
		persona: PERSONAS.includes(input.persona as never)
			? (input.persona as BotDesign["persona"])
			: "analytical",
		role,
		skills: [
			...new Set(
				(Array.isArray(input.skills) ? input.skills : []).filter((skill) =>
					SKILL_IDS.includes(skill),
				),
			),
		],
		starters: (Array.isArray(input.starters) ? input.starters : [])
			.map((starter) => clean(starter, 90))
			.filter(Boolean)
			.slice(0, 3),
		// Only the app's background jobs can watch, and a watch that still holds a placeholder points at nothing.
		watch: watch && input.watch_kind !== "none" && !/<address\d*>/.test(watch) ? watch : null,
	};
}

async function sha256(text: string) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function designBot(request: Request, ctx: ExecutionContext) {
	const env = secrets();
	if (!env.OPENROUTER_API_KEY)
		return { body: { error: "No language model is configured on this backend." }, status: 501 };
	const payload = (await request.json().catch(() => null)) as { description?: unknown } | null;
	const description =
		typeof payload?.description === "string" ? payload.description.trim().replace(/\s+/g, " ") : "";
	if (description.length < 8 || description.length > MAX_DESCRIPTION) {
		return {
			body: { error: `Describe the bot in 8 to ${MAX_DESCRIPTION} characters.` },
			status: 400,
		};
	}

	const addresses = [...new Set(description.match(ADDRESS) ?? [])].slice(0, 9);
	let masked = description;
	addresses.forEach((address, index) => {
		masked = masked.replaceAll(address, `<address${index + 1}>`);
	});
	const model = env.AGENT_MODEL || DEFAULT_MODEL;
	const cacheKey = new Request(
		`https://design-cache.hoot/${await sha256(`${PROMPT_VERSION}|${model}|${masked.toLowerCase()}`)}`,
	);
	const hit = await caches.default.match(cacheKey);
	if (hit) {
		const design = sanitizeDesign(await hit.json(), addresses);
		if (design) return { body: { cached: true, design }, status: 200 };
	}

	const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
	if (
		(await env.AGENT_PER_CALLER?.limit({ key: caller }))?.success === false ||
		(await env.AGENT_GLOBAL?.limit({ key: "all" }))?.success === false
	) {
		return { body: { error: "Too many requests at once. Try again in a minute." }, status: 429 };
	}

	let response: Response;
	try {
		response = await fetch(OPENROUTER_URL, {
			body: JSON.stringify({
				max_tokens: 500,
				messages: [
					{ content: SYSTEM, role: "system" },
					{ content: masked, role: "user" },
				],
				models: [...new Set([model, env.AGENT_FALLBACK || model])],
				reasoning: { enabled: false },
				response_format: {
					json_schema: { name: "bot", schema: SCHEMA, strict: true },
					type: "json_schema",
				},
				temperature: 0.6,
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
		return { body: { error: "The designer took too long. Try again." }, status: 504 };
	}
	if (!response.ok)
		return { body: { error: `The language model returned ${response.status}.` }, status: 502 };
	const completion = (await response.json().catch(() => null)) as {
		choices?: { message?: { content?: string } }[];
		model?: string;
		usage?: { cost?: number };
	} | null;
	let parsed: unknown = null;
	try {
		parsed = JSON.parse(completion?.choices?.[0]?.message?.content ?? "");
	} catch {
		// Handled below.
	}
	const design = sanitizeDesign(parsed, addresses);
	if (!design)
		return {
			body: { error: "Could not design that bot. Try describing it differently." },
			status: 422,
		};
	// The masked answer is cached, so a cached design never carries someone else's addresses.
	ctx.waitUntil(
		caches.default.put(
			cacheKey,
			new Response(JSON.stringify(parsed), {
				headers: { "cache-control": "public, max-age=604800" },
			}),
		),
	);
	return {
		body: { design, model: completion?.model, usage: { cost: completion?.usage?.cost ?? 0 } },
		status: 200,
	};
}
