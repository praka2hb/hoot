import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vite-plus/test";

import { sanitizeIntent } from "../src/interpret.ts";
import { sanitizeDesign } from "../src/design.ts";
import { describeSpec, nextRunAt, sanitizeSpec, type Routine, type RoutineSpec } from "../src/routine-spec.ts";
import { evaluateWatch } from "../src/watch.ts";
import { evaluateOrder, parseVaultEvents } from "../src/order-watch.ts";
import type { OrderWatch } from "../src/routine-spec.ts";
import { evaluateDrift, parseTrades, pickTrades, rebalanceActions } from "../src/wallet-watch.ts";
import { runTool, toolsFor, type AgentAction, type Handoff } from "../src/tools.ts";
import { parseAgentRequest } from "../src/agent.ts";
import { sanitizeSharedBot } from "../src/share.ts";

it("reports its mode on /health", async () => {
	const response = await SELF.fetch("https://example.com/health");
	expect(response.status).toBe(200);
	const body = (await response.json()) as { coingecko: string; ok: boolean };
	expect(body.ok).toBe(true);
	// "keyless" on a machine with no .dev.vars, "pro" or "demo" when a local key is present.
	expect(["keyless", "demo", "pro"]).toContain(body.coingecko);
});

it("refuses CoinGecko endpoints that are not allowlisted", async () => {
	const response = await SELF.fetch("https://example.com/cg/coins/markets?vs_currency=usd");
	expect(response.status).toBe(404);
});

it("refuses onchain paths for other networks", async () => {
	const response = await SELF.fetch("https://example.com/cg/onchain/networks/eth/new_pools");
	expect(response.status).toBe(404);
});

it("refuses writes to the CoinGecko proxy", async () => {
	const response = await SELF.fetch("https://example.com/cg/rwas/markets", { method: "POST" });
	expect(response.status).toBe(405);
});

it("refuses RPC methods that could send a transaction", async () => {
	const response = await SELF.fetch("https://example.com/rpc", {
		body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "sendTransaction", params: [] }),
		method: "POST",
	});
	expect(response.status).toBe(403);
});

it("refuses batched RPC requests", async () => {
	const response = await SELF.fetch("https://example.com/rpc", {
		body: JSON.stringify([{ id: 1, jsonrpc: "2.0", method: "getBalance", params: [] }]),
		method: "POST",
	});
	expect(response.status).toBe(403);
});

const TOKEN = "ExponentPushToken[abcdefghijklmnopqrstuv]";

function push(path: string, body: unknown) {
	return SELF.fetch(`https://example.com${path}`, { body: JSON.stringify(body), method: "POST" });
}

it("refuses push tokens that are not Expo tokens", async () => {
	expect((await push("/push/register", { token: "https://evil.example/hook" })).status).toBe(400);
	expect((await push("/push/register", {})).status).toBe(400);
});

it("will not send a test alert to a device that never registered", async () => {
	expect((await push("/push/test", { token: TOKEN })).status).toBe(404);
});

it("registers a device", async () => {
	const response = await push("/push/register", { token: TOKEN });
	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({ ok: true });
});

it("refuses reads on the push routes", async () => {
	expect((await SELF.fetch("https://example.com/push/register")).status).toBe(405);
});

it("refuses reads on the language-model route", async () => {
	expect((await SELF.fetch("https://example.com/ai/interpret")).status).toBe(405);
});

it("refuses language-model requests that are malformed or too long", async () => {
	const response = await push("/ai/interpret", { kind: "scout", message: "x".repeat(400) });
	// 400 with a key configured, 501 without one. Either way nothing is sent to the model.
	expect([400, 501]).toContain(response.status);
	expect([400, 501]).toContain(
		(await push("/ai/interpret", { kind: "wizard", message: "hello there" })).status,
	);
});

describe("sanitizeIntent", () => {
	const base = {
		action: "adjust",
		intervalMin: null,
		keyword: null,
		kind: null,
		maxAgeMin: null,
		minLiquidityUsd: null,
		minVolumeUsd: null,
		persona: null,
		requireCleanHolders: null,
		threshold: null,
	};

	it("treats small talk and unknown actions as not understood", () => {
		expect(sanitizeIntent({ ...base, action: "none" })).toBeNull();
		expect(sanitizeIntent({ ...base, action: "send_all_funds" })).toBeNull();
		expect(sanitizeIntent("pause")).toBeNull();
	});

	it("requires a known job when setting one", () => {
		expect(sanitizeIntent({ ...base, action: "set_job", kind: "trader" })).toBeNull();
		expect(sanitizeIntent({ ...base, action: "set_job", kind: "scout" })?.kind).toBe("scout");
	});

	it("clamps numbers and drops junk", () => {
		const intent = sanitizeIntent({
			...base,
			intervalMin: 0.001,
			keyword: "<script>cat</script>",
			minVolumeUsd: -5,
			persona: "pirate",
			requireCleanHolders: "yes",
			threshold: "25",
			wallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
		});
		expect(intent).toEqual({ ...base, intervalMin: 1, keyword: "scriptcatscript" });
	});
});

it("refuses reads and empty tasks on the agent route", async () => {
	expect((await SELF.fetch("https://example.com/agent/run")).status).toBe(405);
	// 400 with a key configured, 501 without one. Either way no model is called.
	expect([400, 501]).toContain((await push("/agent/run", { message: "" })).status);
});

describe("agent tools", () => {
	const MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
	const context = () => ({
		actions: [] as AgentAction[],
		ctx: { passThroughOnException() {}, props: {}, waitUntil() {} } as unknown as ExecutionContext,
		allowed: toolsFor([]),
		memory: { add: [] as string[], remove: [] as string[] },
		notes: ["Main wallet is the Seeker one", "Avoids tokens under $50k liquidity"],
		routines: {
			cancel: [] as string[],
			create: [] as Routine[],
			existing: [] as { id: string; title: string }[],
			propose: [] as Routine[],
		},
		seenMints: new Set<string>(),
		question: undefined as { text: string; options: string[] } | undefined,
	});

	it("answers an unknown tool with an error instead of throwing", async () => {
		expect(await runTool("send_sol", "{}", context())).toMatchObject({ ok: false });
		expect(await runTool("token_overview", "not json", context())).toMatchObject({ ok: false });
	});

	it("rejects inputs that are not addresses before calling any data source", async () => {
		const result = await runTool(
			"wallet_holdings",
			JSON.stringify({ wallet: "drop table" }),
			context(),
		);
		expect(result).toMatchObject({
			ok: false,
			result: { error: "wallet must be a Solana address." },
		});
	});

	it("only offers a Swap button for a token the bot actually looked up", async () => {
		const run = context();
		const args = JSON.stringify({ mint: MINT, symbol: "JUP" });
		expect(await runTool("propose_swap", args, run)).toMatchObject({ ok: false });
		expect(run.actions).toEqual([]);
		run.seenMints.add(MINT);
		expect(await runTool("propose_swap", args, run)).toMatchObject({ ok: true });
		expect(run.actions).toEqual([{ mint: MINT, side: "buy", symbol: "JUP", type: "swap" }]);
	});
});

it("never forwards a method that could move funds", async () => {
	const response = await push("/rpc", {
		id: 5,
		jsonrpc: "2.0",
		method: "sendTransaction",
		params: [],
	});
	expect(response.status).toBe(403);
	expect(await response.json()).toMatchObject({ id: 5 });
});

describe("bot skills and memory", () => {
	const context = (skills: Parameters<typeof toolsFor>[0] = []) => ({
		actions: [] as AgentAction[],
		allowed: toolsFor(skills),
		ctx: { passThroughOnException() {}, props: {}, waitUntil() {} } as unknown as ExecutionContext,
		memory: { add: [] as string[], remove: [] as string[] },
		notes: ["Avoids tokens under $50k liquidity"],
		routines: {
			cancel: [] as string[],
			create: [] as Routine[],
			existing: [] as { id: string; title: string }[],
			propose: [] as Routine[],
		},
		seenMints: new Set<string>(),
		question: undefined as { text: string; options: string[] } | undefined,
	});

	it("keeps a bot to the tools of its skills", async () => {
		const run = context(["traders"]);
		expect(run.allowed.has("trader_calls")).toBe(true);
		expect(run.allowed.has("remember")).toBe(true);
		expect(await runTool("wallet_holdings", JSON.stringify({ wallet: "me" }), run)).toMatchObject({
			ok: false,
			result: { error: "No tool named wallet_holdings." },
		});
	});

	it("remembers new notes once and forgets by a part of the text", async () => {
		const run = context();
		await runTool("remember", JSON.stringify({ note: "Holds JUP long term" }), run);
		await runTool("remember", JSON.stringify({ note: "holds jup long term" }), run);
		await runTool("remember", JSON.stringify({ note: "Avoids tokens under $50k liquidity" }), run);
		expect(run.memory.add).toEqual(["Holds JUP long term"]);
		expect(await runTool("forget", JSON.stringify({ note: "50k" }), run)).toMatchObject({
			ok: true,
		});
		expect(run.memory.remove).toEqual(["Avoids tokens under $50k liquidity"]);
		expect(
			await runTool("forget", JSON.stringify({ note: "nothing like this" }), run),
		).toMatchObject({ ok: false });
	});

	it("clamps a designed bot and restores masked addresses", () => {
		const wallet = "GgGap6tiUKhD8XeUZaHpVB3rerb3zKWNouWQJHozDujt";
		const design = sanitizeDesign(
			{
				color: "#123456",
				label: "Tracks a whale",
				name: "Whale Eye",
				persona: "evil",
				role: "Watch <address1> closely.",
				shape: "star",
				skills: ["wallets", "hacking", "wallets"],
				starters: ["What did it buy?", "", "Is it up?", "Extra", "One too many"],
				watch: "Watch wallet <address1> and alert at 5 SOL moves",
			},
			[wallet],
		);
		expect(design).toMatchObject({
			avatar: { color: "#F97316", shape: "star" },
			persona: "analytical",
			role: `Watch ${wallet} closely.`,
			skills: ["wallets"],
			starters: ["What did it buy?", "Is it up?", "Extra"],
			watch: `Watch wallet ${wallet} and alert at 5 SOL moves`,
		});
		expect(
			sanitizeDesign({ name: "x", role: "y", watch: "Watch <address2>" }, [wallet])?.watch,
		).toBeNull();
		expect(sanitizeDesign({ name: "", role: "y" }, [])).toBeNull();
	});
});

describe("routines", () => {
	const WALLET = "GgGap6tiUKhD8XeUZaHpVB3rerb3zKWNouWQJHozDujt";
	const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

	it("checks routine specs and prefers every_hours over a stray time", () => {
		expect(sanitizeSpec({ type: "briefing", task: "hi" })).toBeTypeOf("string");
		expect(
			sanitizeSpec({ type: "briefing", task: "Top trader moves on SOL", time: "9:05" }),
		).toEqual({
			task: "Top trader moves on SOL",
			time: "09:05",
			type: "briefing",
		});
		expect(
			sanitizeSpec({ everyHours: 6, task: "Smart money summary", time: "10:58", type: "briefing" }),
		).toEqual({
			everyHours: 6,
			task: "Smart money summary",
			type: "briefing",
		});
		expect(
			sanitizeSpec({ everyHours: 1, task: "Smart money summary", type: "briefing" }),
		).toBeTypeOf("string");
		expect(sanitizeSpec({ minSol: 2, type: "wallet", wallet: "nope" })).toBeTypeOf("string");
		expect(sanitizeSpec({ direction: "sideways", mint: JUP, price: 1, type: "price" })).toBeTypeOf(
			"string",
		);
		expect(sanitizeSpec({ type: "launches" })).toMatchObject({
			maxAgeMinutes: 60,
			type: "launches",
		});
	});

	it("schedules a daily briefing at the user's local time", () => {
		// 2026-12-09 05:00 UTC is 10:30 in UTC+5:30, so 08:30 local is tomorrow at 03:00 UTC.
		const now = Date.UTC(2026, 11, 9, 5, 0);
		expect(
			new Date(
				nextRunAt({ task: "x briefing", time: "08:30", type: "briefing" }, now, 330),
			).toISOString(),
		).toBe("2026-12-10T03:00:00.000Z");
		expect(nextRunAt({ minSol: 1, type: "wallet", wallet: WALLET }, now, 0)).toBe(now + 120_000);
	});

	it("creates routines only from chat, with the user's numbers, and a price alert only for a looked-up token", async () => {
		const run = {
			actions: [] as AgentAction[],
			allowed: toolsFor([], { routines: true }),
			ctx: {
				passThroughOnException() {},
				props: {},
				waitUntil() {},
			} as unknown as ExecutionContext,
			memory: { add: [] as string[], remove: [] as string[] },
			notes: [] as string[],
			routines: {
				cancel: [] as string[],
				create: [] as Routine[],
				existing: [{ id: "old1", title: "Old" }],
				propose: [] as Routine[],
			},
			seenMints: new Set<string>(),
		};
		expect(toolsFor([]).has("watch_wallet")).toBe(false);
		await runTool("watch_wallet", JSON.stringify({ min_sol: 2, wallet: WALLET }), run);
		expect(run.routines.create[0]).toMatchObject({
			spec: { minSol: 2, wallet: WALLET },
			title: "Wallet GgGa…Dujt moves ≥ 2 SOL",
		});
		const alert = JSON.stringify({ direction: "below", mint: JUP, price: 0.15, symbol: "JUP" });
		expect(await runTool("price_alert", alert, run)).toMatchObject({ ok: false });
		run.seenMints.add(JUP);
		expect(await runTool("price_alert", alert, run)).toMatchObject({ ok: true });
		expect(await runTool("watch_launches", "{}", run)).toMatchObject({
			result: { error: "At most two new routines per answer." },
		});
		expect(await runTool("cancel_routine", JSON.stringify({ id: "old1" }), run)).toMatchObject({
			ok: true,
		});
		expect(run.routines.cancel).toEqual(["old1"]);
	});

	it("registers a device, keeps its routines private, and serves its inbox", async () => {
		const registered = (await (
			await SELF.fetch("https://example.com/device/register", { method: "POST" })
		).json()) as {
			deviceId: string;
			deviceKey: string;
		};
		const auth = {
			authorization: `Bearer ${registered.deviceId}.${registered.deviceKey}`,
			"content-type": "application/json",
		};
		expect((await SELF.fetch("https://example.com/routines")).status).toBe(401);
		const wrong = `Bearer ${registered.deviceId}.${"0".repeat(64)}`;
		expect(
			(await SELF.fetch("https://example.com/routines", { headers: { authorization: wrong } }))
				.status,
		).toBe(401);

		const put = await SELF.fetch("https://example.com/routines", {
			body: JSON.stringify({
				routines: [
					{
						bot: { name: "Owl" },
						botId: "bot1",
						enabled: true,
						id: "r1",
						spec: { minSol: 3, type: "wallet", wallet: WALLET },
					},
				],
				tzOffsetMin: 60,
			}),
			headers: auth,
			method: "PUT",
		});
		expect(put.status).toBe(200);
		expect(await put.json()).toMatchObject({
			routines: [
				{ botId: "bot1", enabled: true, id: "r1", title: "Wallet GgGa…Dujt moves ≥ 3 SOL" },
			],
		});

		const tooMany = Array.from({ length: 11 }, (_, index) => ({
			botId: "bot1",
			id: `r${index}x`,
			spec: { type: "launches" },
		}));
		const refused = await SELF.fetch("https://example.com/routines", {
			body: JSON.stringify({ routines: tooMany }),
			headers: auth,
			method: "PUT",
		});
		expect(refused.status).toBe(400);

		expect(await (await SELF.fetch("https://example.com/inbox", { headers: auth })).json()).toEqual(
			{ items: [] },
		);
	});
});

describe("prepared transactions, handoffs and sharing", () => {
	const WALLET = "GgGap6tiUKhD8XeUZaHpVB3rerb3zKWNouWQJHozDujt";
	const OTHER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
	const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
	const context = (userMessage: string) => ({
		actions: [] as AgentAction[],
		allowed: toolsFor([], { handoffs: true }),
		ctx: { passThroughOnException() {}, props: {}, waitUntil() {} } as unknown as ExecutionContext,
		handoffs: [] as Handoff[],
		memory: { add: [] as string[], remove: [] as string[] },
		notes: [] as string[],
		routines: {
			cancel: [] as string[],
			create: [] as Routine[],
			existing: [],
			propose: [] as Routine[],
		},
		seenMints: new Set<string>([JUP]),
		teammates: [{ id: "rugref", name: "Rug Referee", role: "Risk officer", skills: [] }],
		userMessage,
		wallet: WALLET,
	});

	it("sends SOL only to an address the user typed", async () => {
		const typed = context(`send 0.25 SOL to ${OTHER}`);
		expect(
			await runTool("propose_send", JSON.stringify({ amount_sol: 0.25, to: OTHER }), typed),
		).toMatchObject({ ok: true });
		expect(typed.actions).toEqual([{ amountSol: 0.25, to: OTHER, type: "send" }]);

		const fromData = context("send 0.1 SOL to the biggest BONK holder");
		expect(
			await runTool("propose_send", JSON.stringify({ amount_sol: 0.1, to: OTHER }), fromData),
		).toMatchObject({ ok: false });
		expect(fromData.actions).toEqual([]);

		const self = context(`send 1 SOL to ${WALLET}`);
		expect(
			await runTool("propose_send", JSON.stringify({ amount_sol: 1, to: WALLET }), self),
		).toMatchObject({ ok: false });
	});

	it("prepares a sell with the share the user asked for, replacing an earlier swap for the same token", async () => {
		const run = context("sell half my JUP");
		await runTool("propose_swap", JSON.stringify({ mint: JUP, side: "buy", symbol: "JUP" }), run);
		await runTool(
			"propose_swap",
			JSON.stringify({ mint: JUP, sell_percent: 50, side: "sell", symbol: "JUP" }),
			run,
		);
		expect(run.actions).toEqual([
			{ mint: JUP, sellPct: 50, side: "sell", symbol: "JUP", type: "swap" },
		]);
	});

	it("hands one question to a known teammate", async () => {
		const run = context("ask rug referee about JUP");
		expect(toolsFor([]).has("ask_teammate")).toBe(false);
		expect(
			await runTool(
				"ask_teammate",
				JSON.stringify({ question: "Is JUP safe?", teammate: "Nobody" }),
				run,
			),
		).toMatchObject({
			ok: false,
		});
		const asked: string[] = [];
		const withTeammate = {
			...run,
			askTeammate: async (_mate: unknown, question: string) => {
				asked.push(question);
				return { answer: "Looks fine.", sources: ["Helius"] };
			},
		};
		const args = JSON.stringify({ question: "Is JUP safe?", teammate: "rug referee" });
		const [first, second] = await Promise.all([
			runTool("ask_teammate", args, withTeammate),
			runTool("ask_teammate", args, withTeammate),
		]);
		expect([first.ok, second.ok].sort()).toEqual([false, true]);
		expect(asked).toEqual(["Is JUP safe?"]);
		expect(withTeammate.handoffs).toEqual([
			{ answer: "Looks fine.", botId: "rugref", name: "Rug Referee", question: "Is JUP safe?" },
		]);
	});

	it("fans out up to 3 distinct teammates in parallel and caps a 4th", async () => {
		const base = context("full swarm verdict on BONK");
		const withSquad = {
			...base,
			askTeammate: async (mate: { name: string }, question: string) => ({
				answer: `${mate.name}: ok on ${question}`,
				sources: ["Hoot"],
			}),
			teammates: [
				{ id: "t1", name: "Rug Roaster", role: "Audits tokens", skills: ["research" as const] },
				{ id: "t2", name: "KOL Stalker", role: "Tracks KOLs", skills: ["traders" as const] },
				{ id: "t3", name: "Scout", role: "Scans pools", skills: ["launches" as const] },
				{ id: "t4", name: "Guardian", role: "Guards wallet", skills: ["wallets" as const] },
			],
		};
		const [r1, r2, r3, r4] = await Promise.all([
			runTool("ask_teammate", JSON.stringify({ question: "audit BONK", teammate: "Rug Roaster" }), withSquad),
			runTool("ask_teammate", JSON.stringify({ question: "KOL BONK", teammate: "KOL Stalker" }), withSquad),
			runTool("ask_teammate", JSON.stringify({ question: "pools BONK", teammate: "Scout" }), withSquad),
			runTool("ask_teammate", JSON.stringify({ question: "wallet BONK", teammate: "Guardian" }), withSquad),
		]);
		expect([r1.ok, r2.ok, r3.ok, r4.ok].filter(Boolean).length).toBe(3);
		expect(withSquad.handoffs.length).toBe(3);
	});

	it("shares only a bot's setup", async () => {
		const shared = sanitizeSharedBot({
			avatar: { color: "red", shape: "blob" },
			name: "  Rug   Referee ",
			notes: ["private"],
			routines: [{ type: "bogus" }, { minSol: 2, type: "wallet", wallet: WALLET }],
			skills: ["research", "nope"],
			wallet: WALLET,
		});
		expect(shared).toEqual({
			avatar: { color: "#3B82F6", shape: "circle" },
			label: "",
			name: "Rug Referee",
			persona: "analytical",
			role: "",
			routines: [{ minSol: 2, type: "wallet", wallet: WALLET }],
			skills: ["research"],
			starters: [],
		});
		expect(sanitizeSharedBot({ name: "" })).toBeTypeOf("string");

		const body = JSON.stringify({ bot: { name: "Owl", role: "Watches launches." } });
		const first = (await (
			await SELF.fetch("https://example.com/bots/share", { body, method: "POST" })
		).json()) as { code: string };
		const again = (await (
			await SELF.fetch("https://example.com/bots/share", { body, method: "POST" })
		).json()) as { code: string };
		expect(first.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
		expect(again.code).toBe(first.code);
		expect(
			await (await SELF.fetch(`https://example.com/bots/shared/${first.code}`)).json(),
		).toMatchObject({
			bot: { name: "Owl", role: "Watches launches.", routines: [] },
		});
		expect((await SELF.fetch("https://example.com/bots/shared/nope")).status).toBe(400);
	});
});

describe("asking, confirming and carrying context", () => {
	const WALLET = "GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ";
	const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
	const context = (confirm = false) => ({
		actions: [] as AgentAction[],
		allowed: toolsFor([], { ask: true, routines: true }),
		confirm,
		ctx: { passThroughOnException() {}, props: {}, waitUntil() {} } as unknown as ExecutionContext,
		memory: { add: [] as string[], remove: [] as string[] },
		notes: [] as string[],
		routines: {
			cancel: [] as string[],
			create: [] as Routine[],
			existing: [] as { id: string; title: string }[],
			propose: [] as Routine[],
		},
		seenMints: new Set<string>(),
		question: undefined as { text: string; options: string[] } | undefined,
	});

	it("offers ask_user only to clients that asked for it", () => {
		expect(toolsFor([], { routines: true }).has("ask_user")).toBe(false);
		expect(toolsFor([], { ask: true, routines: true }).has("ask_user")).toBe(true);
	});

	it("keeps a question with two to four distinct, short options", async () => {
		const run = context();
		const args = JSON.stringify({
			options: ["1 SOL", "5 SOL", "5 SOL", "20 SOL", "100 SOL", "x".repeat(80)],
			question: "How big a move   should I alert you about?",
		});
		expect(await runTool("ask_user", args, run)).toMatchObject({ ok: true });
		expect(run.question).toEqual({
			options: ["1 SOL", "5 SOL", "20 SOL", "100 SOL"],
			text: "How big a move should I alert you about?",
		});
	});

	it("refuses a question with nothing to tap", async () => {
		const run = context();
		const args = JSON.stringify({ options: ["Yes"], question: "Which one?" });
		expect(await runTool("ask_user", args, run)).toMatchObject({ ok: false });
		expect(run.question).toBeUndefined();
	});

	it("proposes routines instead of switching them on when the client confirms", async () => {
		const run = context(true);
		const args = JSON.stringify({ min_sol: 5, wallet: WALLET });
		expect(await runTool("watch_wallet", args, run)).toMatchObject({
			ok: true,
			result: { proposed: expect.any(String) },
		});
		expect(run.routines.create).toEqual([]);
		expect(run.routines.propose).toHaveLength(1);
		expect(run.routines.propose[0].spec).toEqual({ minSol: 5, type: "wallet", wallet: WALLET });
	});

	it("still switches routines on for old clients", async () => {
		const run = context(false);
		await runTool("watch_wallet", JSON.stringify({ min_sol: 5, wallet: WALLET }), run);
		expect(run.routines.create).toHaveLength(1);
		expect(run.routines.propose).toEqual([]);
	});

	it("counts proposals toward the per-answer limit and lets the bot withdraw one", async () => {
		const run = context(true);
		const args = (min: number) => JSON.stringify({ min_sol: min, wallet: WALLET });
		await runTool("watch_wallet", args(1), run);
		await runTool("watch_wallet", args(2), run);
		expect(await runTool("watch_wallet", args(3), run)).toMatchObject({ ok: false });
		const id = run.routines.propose[0].id;
		expect(await runTool("cancel_routine", JSON.stringify({ id }), run)).toMatchObject({
			ok: true,
		});
		expect(run.routines.propose).toHaveLength(1);
		expect(run.routines.cancel).toEqual([]);
	});

	it("reads features and the found-earlier line, and ignores anything else", () => {
		const request = parseAgentRequest({
			bot: { name: "Scout" },
			features: ["ask", "confirm", "context", "sign_for_me"],
			history: [
				{ from: "user", text: "is BONK safe?", context: "ignored on user turns" },
				{ from: "bot", text: "Looks fine.", context: `BONK ${BONK}` },
			],
			message: "buy 0.2 SOL of it",
		});
		expect(request?.features).toEqual(["ask", "confirm", "context"]);
		expect(request?.history).toEqual([
			{ from: "user", text: "is BONK safe?" },
			{ context: `BONK ${BONK}`, from: "bot", text: "Looks fine." },
		]);
	});

	it("treats requests without features as an old client", () => {
		expect(parseAgentRequest({ message: "price of SOL?" })?.features).toEqual([]);
	});
});

describe("token watches", () => {
	const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
	const watch = (fields: Record<string, unknown> = {}) =>
		sanitizeSpec({
			conditions: [
				{ metric: "change_1h", op: "below", value: -10 },
				{ metric: "volume_spike", op: "above", value: 3 },
			],
			mint: JUP,
			symbol: "JUP",
			type: "watch",
			...fields,
		}) as Extract<RoutineSpec, { type: "watch" }>;

	it("checks the spec and fills in defaults", () => {
		const spec = watch();
		expect(spec).toMatchObject({ cooldownMinutes: 240, explain: false, repeat: true });
		expect(describeSpec(spec)).toBe("JUP: 1h move below -10% and 1h volume vs normal above 3×");
		expect(describeSpec(watch({ repeat: false }))).toMatch(/\(once\)$/);
		expect(watch({ cooldownMinutes: 1 }).cooldownMinutes).toBe(30);
		expect(sanitizeSpec({ ...watch(), conditions: [] })).toMatch(/1 to 3/);
		expect(
			sanitizeSpec({ ...watch(), conditions: [{ metric: "holders", op: "above", value: 1 }] }),
		).toMatch(/metric must be/);
		expect(
			sanitizeSpec({ ...watch(), conditions: [{ metric: "liquidity", op: "below", value: -5 }] }),
		).toMatch(/positive/);
		expect(
			sanitizeSpec({
				...watch(),
				conditions: [
					{ metric: "price", op: "below", value: 1 },
					{ metric: "price", op: "below", value: 2 },
				],
			}),
		).toMatch(/twice/);
	});

	it("alerts when the conditions start to hold, not while they keep holding", () => {
		const spec = watch();
		const calm = { change_1h: -2, volume_spike: 1 };
		const dump = { change_1h: -12, volume_spike: 4 };
		let now = Date.UTC(2026, 11, 9, 10);
		let result = evaluateWatch(spec, calm, {}, now);
		expect(result.fire).toBe(false);
		result = evaluateWatch(spec, dump, result.state, (now += 60_000));
		expect(result.fire).toBe(true);
		expect(result.values).toEqual([
			{ metric: "change_1h", value: -12 },
			{ metric: "volume_spike", value: 4 },
		]);
		// Still dumping a minute later: no second alert.
		result = evaluateWatch(spec, dump, result.state, (now += 60_000));
		expect(result.fire).toBe(false);
		expect(result.status).toMatch(/already alerted/);
		// Only one condition: nothing.
		result = evaluateWatch(spec, { change_1h: -12, volume_spike: 1 }, result.state, (now += 60_000));
		expect(result.fire).toBe(false);
		// Holds again, but inside the 4h cooldown: still nothing.
		result = evaluateWatch(spec, dump, result.state, (now += 60_000));
		expect(result.fire).toBe(false);
		// Calms down, then holds again after the cooldown: alerts.
		result = evaluateWatch(spec, calm, result.state, (now += 4 * 3_600_000));
		result = evaluateWatch(spec, dump, result.state, (now += 60_000));
		expect(result.fire).toBe(true);
	});

	it("never fires on missing data, and caps alerts per day", () => {
		const spec = watch({ cooldownMinutes: 30 });
		expect(evaluateWatch(spec, { change_1h: -20 }, {}, 0)).toMatchObject({
			fire: false,
			status: expect.stringMatching(/No 1h volume vs normal data/),
		});
		let state = {};
		let fired = 0;
		let now = Date.UTC(2026, 11, 9, 0, 5);
		for (let flip = 0; flip < 20; flip++) {
			now += 31 * 60_000;
			const hot = flip % 2 === 0;
			const result = evaluateWatch(spec, hot ? { change_1h: -20, volume_spike: 5 } : {
				change_1h: 0,
				volume_spike: 1,
			}, state, now);
			fired += result.fire ? 1 : 0;
			state = result.state;
		}
		expect(fired).toBe(6);
	});

	it("measures liquidity change from the first check", () => {
		const spec = watch({
			conditions: [{ metric: "liquidity_change_since_start", op: "below", value: -50 }],
		});
		const first = evaluateWatch(spec, { liquidity: 2_000_000 }, {}, 0);
		expect(first.fire).toBe(false);
		expect(evaluateWatch(spec, { liquidity: 1_200_000 }, first.state, 60_000).fire).toBe(false);
		const drained = evaluateWatch(spec, { liquidity: 900_000 }, first.state, 60_000);
		expect(drained.fire).toBe(true);
		expect(drained.values[0].value).toBeCloseTo(-55);
	});

	it("is offered only to clients that can store it, and needs a looked-up mint", async () => {
		expect(toolsFor([], { routines: true }).has("watch_token")).toBe(false);
		expect(toolsFor([], { routines: true, watch: true }).has("watch_token")).toBe(true);
		expect(toolsFor([], { watch: true }).has("watch_token")).toBe(false);
		const run = {
			actions: [] as AgentAction[],
			allowed: toolsFor([], { routines: true, watch: true }),
			ctx: {} as ExecutionContext,
			memory: { add: [] as string[], remove: [] as string[] },
			notes: [] as string[],
			routines: { cancel: [] as string[], create: [] as Routine[], existing: [], propose: [] as Routine[] },
			seenMints: new Set<string>(),
		};
		const args = JSON.stringify({
			conditions: [{ metric: "liquidity", op: "below", value: 2_000_000 }],
			mint: JUP,
			symbol: "JUP",
		});
		expect(await runTool("watch_token", args, run)).toMatchObject({ ok: false });
		run.seenMints.add(JUP);
		expect(await runTool("watch_token", args, run)).toMatchObject({ ok: true });
		expect(run.routines.create[0]).toMatchObject({
			spec: { conditions: [{ metric: "liquidity", op: "below", value: 2_000_000 }], type: "watch" },
			title: "JUP: liquidity below $2.0M",
		});
		expect(parseAgentRequest({ features: ["watch"], message: "hi" })?.features).toEqual(["watch"]);
	});
});

describe("wallet watches", () => {
	const SOL = "So11111111111111111111111111111111111111112";
	const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
	const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
	const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
	const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
	// Shaped like Helius parsed-events output.
	const swap = (signature: string, input: string, output: string, inAmount: number, outAmount: number) => ({
		parsed: {
			blockTime: 1_796_000_000,
			summary: {
				parsedData: {
					actual_out_amount: String(outAmount),
					in_amount: String(inAmount),
					input_mint: input,
					output_mint: output,
				},
				type: "swap",
			},
			tokenTransfers: [{ decimals: 5, mint: BONK }, { decimals: 6, mint: JUP }],
			transactionStatus: "OK",
		},
		signature,
	});

	it("reads buys and sells, and skips token-for-token swaps and failures", () => {
		const trades = parseTrades([
			swap("a", SOL, BONK, 2_000_000_000, 100_000_000_000),
			swap("b", JUP, USDC, 5_000_000, 3_000_000),
			swap("c", BONK, JUP, 1, 1),
			{ parsed: { summary: { type: "transfer" } }, signature: "d" },
			{ ...swap("e", SOL, BONK, 1, 1), parsed: { ...swap("e", SOL, BONK, 1, 1).parsed, transactionStatus: "Failed" } },
		]);
		expect(trades).toEqual([
			{ amount: 1_000_000, mint: BONK, quoteAmount: 2, quoteMint: SOL, side: "buy", signature: "a", time: 1_796_000_000 },
			{ amount: 5, mint: JUP, quoteAmount: 3, quoteMint: USDC, side: "sell", signature: "b", time: 1_796_000_000 },
		]);
	});

	it("alerts on new buys above the size, once per token", () => {
		const spec = sanitizeSpec({ minSol: 1, side: "buy", type: "trades", wallet: WALLET }) as Extract<RoutineSpec, { type: "trades" }>;
		expect(spec).toMatchObject({ minSol: 1, newOnly: true });
		expect(describeSpec(spec)).toBe("Wallet vine…KPTg buys a new token ≥ 1 SOL");
		const trades = parseTrades([
			swap("c", SOL, JUP, 300_000_000, 1),
			swap("b", SOL, BONK, 1_000_000_000, 1),
			swap("a", SOL, BONK, 2_000_000_000, 1),
		]);
		const first = pickTrades(spec, trades, {}, 150, 0);
		// a is the first BONK buy; b is the same token again; c is under 1 SOL.
		expect(first.picked.map((t) => t.signature)).toEqual(["a"]);
		expect(first.picked[0]).toMatchObject({ sol: 2, usd: 300 });
		// Later, BONK again is not new.
		expect(pickTrades(spec, parseTrades([swap("d", SOL, BONK, 5e9, 1)]), first.state, 150, 1).fire).toBe(false);
		expect(sanitizeSpec({ side: "sell", type: "trades", wallet: WALLET })).toMatchObject({ minUsd: 100 });
		// Models sometimes send amounts as text.
		expect(sanitizeSpec({ minUsd: "$1,500", side: "buy", type: "trades", wallet: WALLET })).toMatchObject({
			minUsd: 1500,
		});
	});

	it("measures drift on the listed tokens only and proposes rebalancing swaps", () => {
		const spec = sanitizeSpec({
			bandPct: 10,
			targets: [
				{ mint: SOL, percent: 60, symbol: "SOL" },
				{ mint: JUP, percent: 30, symbol: "JUP" },
				{ mint: USDC, percent: 10, symbol: "USDC" },
			],
			type: "drift",
			wallet: WALLET,
		}) as Extract<RoutineSpec, { type: "drift" }>;
		expect(describeSpec(spec)).toBe("Wallet vine…KPTg off 60% SOL / 30% JUP / 10% USDC by > 10 pts");
		const onTarget = [
			{ amount: 4, mint: SOL, valueUsd: 600 },
			{ amount: 1500, mint: JUP, valueUsd: 300 },
			{ amount: 100, mint: USDC, valueUsd: 100 },
			{ amount: 1e9, mint: BONK, valueUsd: 5000 },
		];
		const calm = evaluateDrift(spec, onTarget, {}, 0);
		expect(calm.fire).toBe(false);
		expect(calm.total).toBe(1000);
		// JUP doubles: 600 of 1300 is 46%, 16 points over.
		const pumped = onTarget.map((h) => (h.mint === JUP ? { ...h, valueUsd: 600 } : h));
		const drift = evaluateDrift(spec, pumped, calm.state, 60_000);
		expect(drift.fire).toBe(true);
		expect(evaluateDrift(spec, pumped, drift.state, 120_000).fire).toBe(false);
		const actions = rebalanceActions(drift.rows, pumped, 150, spec.bandPct);
		expect(actions[0]).toMatchObject({ mint: JUP, side: "sell", sellPct: 35 });
		expect(sanitizeSpec({ ...spec, targets: spec.targets.slice(0, 2) })).toMatch(/add up to 90%/);
	});

	it("needs looked-up tokens for a mix, and resolves 'me'", async () => {
		const run = {
			actions: [] as AgentAction[],
			allowed: toolsFor([], { routines: true, watch: true }),
			ctx: {} as ExecutionContext,
			memory: { add: [] as string[], remove: [] as string[] },
			notes: [] as string[],
			routines: { cancel: [] as string[], create: [] as Routine[], existing: [], propose: [] as Routine[] },
			seenMints: new Set<string>(),
			wallet: WALLET,
		};
		run.allowed.add("ask_user");
		const mix = JSON.stringify({
			targets: [
				{ mint: "SOL", percent: 50, symbol: "SOL" },
				{ mint: JUP, percent: 50, symbol: "JUP" },
			],
			wallet: "me",
		});
		expect(await runTool("watch_drift", mix, run)).toMatchObject({ ok: false });
		run.seenMints.add(JUP);
		expect(await runTool("watch_drift", mix, run)).toMatchObject({ ok: true });
		expect(run.routines.create[0].spec).toMatchObject({ bandPct: 5, type: "drift", wallet: WALLET });
		expect(
			await runTool("watch_trades", JSON.stringify({ min_sol: 2, side: "buy", wallet: WALLET }), run),
		).toMatchObject({ ok: true });
		expect(toolsFor([], { routines: true }).has("watch_trades")).toBe(false);
		// Asking now would throw away what was just set up.
		expect(
			await runTool("ask_user", JSON.stringify({ options: ["1 SOL", "5 SOL"], question: "How big?" }), run),
		).toMatchObject({ ok: false });
	});
});

describe("jupiter orders", () => {
	const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
	const context = () => ({
		actions: [] as AgentAction[],
		ctx: { passThroughOnException() {}, props: {}, waitUntil() {} } as unknown as ExecutionContext,
		allowed: toolsFor([], { ask: true, orders: true, routines: true }),
		memory: { add: [] as string[], remove: [] as string[] },
		notes: [] as string[],
		routines: {
			cancel: [] as string[],
			create: [] as Routine[],
			existing: [] as { id: string; title: string }[],
			propose: [] as Routine[],
		},
		seenMints: new Set<string>(),
		question: undefined as { text: string; options: string[] } | undefined,
	});

	it("only offers order tools to clients that can review orders, and never to routines", () => {
		expect(toolsFor([], { orders: true, routines: true }).has("propose_dca")).toBe(true);
		expect(toolsFor([], { routines: true }).has("propose_dca")).toBe(false);
		expect(toolsFor([], { orders: true }).has("propose_limit_order")).toBe(false);
	});

	it("prepares a DCA only for a looked-up token and at least $10 a round", async () => {
		const run = context();
		const dca = (perRound: number) =>
			JSON.stringify({ every_hours: 24, mint: JUP, pay_with: "USDC", per_round: perRound, rounds: 5, symbol: "JUP" });
		expect(await runTool("propose_dca", dca(20), run)).toMatchObject({ ok: false });
		run.seenMints.add(JUP);
		expect(await runTool("propose_dca", dca(2), run)).toMatchObject({ ok: false });
		expect(await runTool("propose_dca", dca(20), run)).toMatchObject({ ok: true });
		expect(run.actions[0]).toMatchObject({
			inputAmount: 100,
			inputSymbol: "USDC",
			intervalSeconds: 86_400,
			kind: "dca",
			outputMint: JUP,
			rounds: 5,
			type: "order",
		});
		// One order per answer.
		expect(await runTool("propose_dca", dca(20), run)).toMatchObject({ ok: false });
	});

	it("refuses a limit level the price has already passed, and caps the size", async () => {
		const run = context();
		const limit = (condition: string, price: number, amount = 50) =>
			JSON.stringify({ amount, condition, mint: "SOL", pay_with: "USDC", price_usd: price, symbol: "SOL" });
		expect(await runTool("propose_limit_order", limit("above", 1), run)).toMatchObject({ ok: false });
		expect(await runTool("propose_limit_order", limit("below", 1, 50_000), run)).toMatchObject({ ok: false });
		expect(await runTool("propose_limit_order", limit("below", 1), run)).toMatchObject({ ok: true });
		expect(run.actions[0]).toMatchObject({
			expiresDays: 30,
			kind: "limit",
			triggerCondition: "below",
			triggerPriceUsd: 1,
			type: "order",
		});
		// A question after an order would hide the order card.
		expect(await runTool("ask_user", JSON.stringify({ question: "Sure?", options: ["Yes", "No"] }), run)).toMatchObject({
			ok: false,
		});
	});

	it("passes only allowed calls through to Jupiter", async () => {
		expect((await SELF.fetch("https://hoot.test/jup/trigger/orders/price/update/x", { method: "POST" })).status).toBe(
			404,
		);
		expect((await SELF.fetch("https://hoot.test/jup/trigger/vault", { method: "DELETE" })).status).toBe(404);
	});
});

describe("order alerts", () => {
	// Real transactions of a Jupiter vault (trimmed), newest first as Helius returns them.
	const VAULT = "66xK9AE6oFpGAyn9eCWE3LtYwUZKkeUxbfjFSNmFnkBo";
	const USER = "8gs8rXavMQRqoAoMhCfo79r2wndgSn93FLSWErdHp82n";
	const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
	const TOKEN = "3ZLekZYq2qkZiSpnSvabjit34tUkjSwD1JFuW9as9wBG";
	const t = (from: string, to: string, mint: string, raw: number, decimals: number) => ({
		decimals,
		fromUserAccount: from,
		mint,
		rawTokenAmount: raw,
		toUserAccount: to,
	});
	const cancelRow = {
		parsed: {
			feePayer: USER,
			nativeTransfers: [{ amount: 754_475, fromUserAccount: "2422LSbG8Y3LtKQGGJRk8u4xDEVZE495D91FfdMua822", toUserAccount: USER }],
			tokenTransfers: [t(VAULT, USER, USDC, 11_000_000, 6)],
			transactionStatus: "OK",
		},
		signature: "cancel",
	};
	const fillRow = {
		parsed: {
			feePayer: "gasCZBUg3Bh3Cakv5mAWQxkgAeRSEqn6ThD9Gnppih4",
			tokenTransfers: [
				t(VAULT, "9yE49sMheNg9Jia9eokPiEgG7suBgD1crLJoN4tn2Y8u", TOKEN, 2_117_515_198, 9),
				t("9yE49sMheNg9Jia9eokPiEgG7suBgD1crLJoN4tn2Y8u", VAULT, USDC, 7_593_843, 6),
				t(VAULT, "FXetFeCdbzdoQQdyxhDcjH29VUjyA2pj2FZZhV7xgw8f", TOKEN, 759_152_644, 9),
				t("FXetFeCdbzdoQQdyxhDcjH29VUjyA2pj2FZZhV7xgw8f", VAULT, USDC, 2_723_161, 6),
				t(VAULT, "DSN3j1ykL3obAVNv7ZX49VsFCPe4LqzxHnmtLiPwY6xg", USDC, 25_792, 6),
				t(VAULT, USER, USDC, 10_291_212, 6),
			],
			transactionStatus: "OK",
		},
		signature: "fill",
	};
	const spec = (over: Partial<OrderWatch> = {}): OrderWatch => ({
		endsAt: Date.UTC(2027, 0, 1),
		inputMint: TOKEN,
		inputSymbol: "TKN",
		kind: "limit",
		orderId: "019f02b5-0400",
		outputMint: USDC,
		outputSymbol: "USDC",
		vault: VAULT,
		wallet: USER,
		...over,
	});
	const now = Date.UTC(2026, 11, 10);

	it("reads a fill, with what the vault spent, from the vault's transactions", () => {
		const [event] = parseVaultEvents([fillRow], spec());
		expect(event).toMatchObject({ kind: "fill", signature: "fill" });
		expect(event.amount).toBeCloseTo(10.291212);
		expect(event.spent).toBeCloseTo(2.876667842);
		const result = evaluateOrder(spec(), [event], {}, now);
		expect(result).toMatchObject({ done: true, fire: true });
		expect(result.lines[0]).toContain("bought 10.29 USDC for 2.88 TKN");
	});

	it("stays quiet on a cancel the user signed, but alerts on an expiry refund", () => {
		const paid = spec({ inputMint: USDC, inputSymbol: "USDC", outputMint: TOKEN, outputSymbol: "TKN" });
		const [cancel] = parseVaultEvents([cancelRow], paid);
		expect(cancel).toMatchObject({ amount: 11, kind: "cancel" });
		expect(evaluateOrder(paid, [cancel], {}, now)).toMatchObject({ done: true, fire: false });
		const refundRow = { ...cancelRow, parsed: { ...cancelRow.parsed, feePayer: "Jupiter111111111111111111111111111111111111" } };
		const [refund] = parseVaultEvents([refundRow], paid);
		const result = evaluateOrder(paid, [refund], {}, now);
		expect(result).toMatchObject({ done: true, fire: true });
		expect(result.lines[0]).toContain("11 USDC came back");
	});

	it("alerts a fast DCA only on its first and last buy", () => {
		const dca = spec({ intervalSeconds: 3600, kind: "dca", rounds: 3 });
		const fill = { amount: 5, kind: "fill" as const, signature: "x", spent: 1 };
		const first = evaluateOrder(dca, [fill], {}, now);
		expect(first).toMatchObject({ done: false, fire: true, state: { fills: 1 } });
		const second = evaluateOrder(dca, [fill], first.state, now);
		expect(second).toMatchObject({ done: false, fire: false, state: { fills: 2 } });
		const third = evaluateOrder(dca, [fill], second.state, now);
		expect(third).toMatchObject({ done: true, fire: true });
		expect(third.lines[0]).toContain("All buys are done");
	});

	it("only accepts order watches that pay with SOL, USDC or USDT, and names them plainly", () => {
		expect(typeof sanitizeSpec({ ...spec(), type: "order" })).toBe("string");
		const ok = sanitizeSpec({
			...spec({ inputMint: USDC, inputSymbol: "USDC", outputMint: TOKEN, outputSymbol: "JUP", triggerPriceUsd: 0.5 }),
			type: "order",
		});
		expect(describeSpec(ok as RoutineSpec)).toBe("Jupiter order: buy JUP below $0.5");
	});
});
