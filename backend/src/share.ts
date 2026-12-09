// Sharing a bot: the app sends a copy of a bot's setup and gets a short code back; anyone with the code or link
// can add the same bot to their own app. What is shared is the bot's design only: name, look, voice, role, skills,
// starter questions and routine settings. Its memory of the user, its chat and the user's wallet never leave the
// phone. A shared bot's role becomes instructions to the recipient's agent, so the recipient sees it in full
// before adding the bot, and nothing a bot can do moves funds without the user signing in their wallet.

import { db, sha256 } from "./routines.ts";
import { describeSpec, sanitizeSpec, type RoutineSpec } from "./routine-spec.ts";
import { SKILL_IDS, type SkillId } from "./tools.ts";
import { secrets } from "./upstream.ts";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const SHARE_CODE = /^[A-HJ-NP-Z2-9]{8}$/;
const SHAPES = ["circle", "squircle", "diamond", "hexagon", "triangle", "star"];
const PERSONAS = ["witty", "ruthless", "analytical", "memelord"];
const MAX_ROUTINES = 5;

export interface SharedBot {
	name: string;
	label: string;
	persona: string;
	avatar: { color: string; shape: string };
	role: string;
	skills: SkillId[];
	starters: string[];
	routines: RoutineSpec[];
}

interface Json {
	status: number;
	body: unknown;
}

const clean = (value: unknown, max: number) =>
	typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Keeps only the parts of a bot that may be shared, in a fixed shape. Returns an error message when unusable. */
export function sanitizeSharedBot(raw: unknown): SharedBot | string {
	if (!raw || typeof raw !== "object") return "Send the bot to share.";
	const input = raw as Record<string, any>;
	const name = clean(input.name, 32);
	if (!name) return "The bot needs a name.";
	const routines: RoutineSpec[] = [];
	for (const spec of (Array.isArray(input.routines) ? input.routines : []).slice(0, MAX_ROUTINES)) {
		const checked = sanitizeSpec(spec);
		if (typeof checked !== "string") routines.push(checked);
	}
	return {
		avatar: {
			color:
				typeof input.avatar?.color === "string" && /^#[0-9a-fA-F]{6}$/.test(input.avatar.color)
					? input.avatar.color.toUpperCase()
					: "#3B82F6",
			shape: SHAPES.includes(input.avatar?.shape) ? input.avatar.shape : "circle",
		},
		label: clean(input.label, 60),
		name,
		persona: PERSONAS.includes(input.persona) ? input.persona : "analytical",
		// The role keeps its line breaks; it is the bot's standing instructions.
		role: typeof input.role === "string" ? input.role.trim().slice(0, 800) : "",
		routines,
		skills: (Array.isArray(input.skills) ? input.skills : []).filter(
			(skill: unknown): skill is SkillId => SKILL_IDS.includes(skill as SkillId),
		),
		starters: (Array.isArray(input.starters) ? input.starters : [])
			.map((starter: unknown) => clean(starter, 90))
			.filter(Boolean)
			.slice(0, 3),
	};
}

function newCode() {
	const bytes = crypto.getRandomValues(new Uint8Array(8));
	return [...bytes].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

/** POST /bots/share: stores a bot's shareable setup and returns its code. */
export async function shareBot(request: Request): Promise<Json> {
	const env = secrets();
	const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
	if ((await env.AGENT_PER_CALLER?.limit({ key: `share:${caller}` }))?.success === false) {
		return { body: { error: "Too many shares at once. Try again in a minute." }, status: 429 };
	}
	const payload = (await request.json().catch(() => null)) as { bot?: unknown } | null;
	const bot = sanitizeSharedBot(payload?.bot);
	if (typeof bot === "string") return { body: { error: bot }, status: 400 };

	const { database, ready } = db();
	await ready;
	const body = JSON.stringify(bot);
	const hash = await sha256(body);
	const existing = await database
		.prepare("SELECT code FROM shared_bots WHERE hash = ?")
		.bind(hash)
		.first<{ code: string }>();
	if (existing) return { body: { code: existing.code }, status: 200 };
	for (let attempt = 0; attempt < 3; attempt++) {
		const code = newCode();
		const inserted = await database
			.prepare(
				"INSERT INTO shared_bots (code, hash, bot, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
			)
			.bind(code, hash, body, Date.now())
			.run();
		if (inserted.meta.changes) return { body: { code }, status: 200 };
	}
	return { body: { error: "Could not create a share code. Try again." }, status: 503 };
}

/** GET /bots/shared/<code>: the shared setup, for the app to preview and add. */
export async function getSharedBot(code: string): Promise<Json> {
	if (!SHARE_CODE.test(code)) return { body: { error: "That is not a share code." }, status: 400 };
	const { database, ready } = db();
	await ready;
	const row = await database
		.prepare("UPDATE shared_bots SET opens = opens + 1 WHERE code = ? RETURNING bot")
		.bind(code)
		.first<{ bot: string }>();
	if (!row) return { body: { error: "No bot has this code." }, status: 404 };
	const bot = JSON.parse(row.bot) as SharedBot;
	// Titles are added on the way out so the app can list routines without knowing how to describe them.
	return {
		body: {
			bot: { ...bot, routines: bot.routines.map((spec) => ({ spec, title: describeSpec(spec) })) },
		},
		status: 200,
	};
}
