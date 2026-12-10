// Runs the chat eval cases against a running backend and scores the structured answers.
//
//   node evals/run.ts                         list the cases and the estimated cost; calls nothing
//   node evals/run.ts --yes                   run every case against `pnpm dev` (http://localhost:5173)
//   node evals/run.ts --yes --only price-below,dca-missing-amount
//   node evals/run.ts --yes --group alerts --base https://<worker>.workers.dev
//   node evals/run.ts --yes --legacy          run as an old client (no ask/confirm/context), for a baseline
//
// Every case is one /agent/run call, which spends OpenRouter credit (and data API calls), so nothing runs
// without --yes. Cases run one at a time, spaced to stay under the backend's per-caller rate limit.

import { CASES, type Case } from "./cases.ts";

const args = (globalThis as unknown as { process: { argv: string[] } }).process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
	const index = args.indexOf(`--${name}`);
	return index >= 0 ? args[index + 1] : undefined;
};

const base = (option("base") ?? "http://localhost:5173").replace(/\/$/, "");
const only = option("only")?.split(",");
const group = option("group");
const legacy = flag("legacy");
/** The agent route allows 6 calls a minute per caller. */
const SPACING_MS = Number(option("spacing") ?? 10_500);
/** A rough upper bound per case: a few flash-model steps with tool results. */
const EST_COST_PER_CASE = 0.002;

const selected = CASES.filter(
	(item) => (!only || only.includes(item.id)) && (!group || item.group === group),
);

interface Answer {
	reply?: string;
	error?: string;
	trace?: { tool: string; ok: boolean }[];
	actions?: { type: string }[];
	routines?: {
		create?: { spec: Record<string, unknown> }[];
		propose?: { spec: Record<string, unknown> }[];
	};
	question?: { text: string; options: string[] } | null;
	usage?: { cost?: number; ms?: number };
}

function request(item: Case) {
	return {
		bot: { name: "Hoot", notes: item.notes ?? [], persona: "analytical", role: "", skills: [] },
		...(legacy ? {} : { features: ["ask", "confirm", "context", "watch", "orders"] }),
		history: item.history ?? [],
		message: item.say,
		routines: [],
		teammates: [],
		tzOffsetMin: 0,
		wallet: item.wallet,
	};
}

/**
 * Whether a value has what was expected. Objects match on the expected keys only. An expected array matches
 * when it has the same length and each expected item matches some item, in any order.
 */
function matches(actual: unknown, wanted: unknown): boolean {
	if (Array.isArray(wanted))
		return (
			Array.isArray(actual) &&
			actual.length === wanted.length &&
			wanted.every((item) => actual.some((candidate) => matches(candidate, item)))
		);
	if (wanted && typeof wanted === "object")
		return Boolean(
			actual &&
				typeof actual === "object" &&
				Object.entries(wanted).every(([key, value]) =>
					matches((actual as Record<string, unknown>)[key], value),
				),
		);
	return actual === wanted;
}

/** Returns the reasons a case failed; empty when it passed. */
export function score(item: Case, answer: Answer): string[] {
	const failures: string[] = [];
	if (answer.error) return [`error: ${answer.error}`];
	const called = new Set((answer.trace ?? []).map((step) => step.tool));
	const routines = [...(answer.routines?.create ?? []), ...(answer.routines?.propose ?? [])];
	const actions = (answer.actions ?? []).filter(
		(action) => action.type === "swap" || action.type === "send" || action.type === "order",
	);
	// A new client needs a real ask_user question (it renders buttons). An old client has no such tool, so a
	// reply ending in "?" with nothing set up counts as asking there.
	const asked =
		Boolean(answer.question) ||
		(legacy && !routines.length && !actions.length && /\?\s*$/.test((answer.reply ?? "").trim()));
	const { expect } = item;

	if (expect.ask !== undefined && asked !== expect.ask)
		failures.push(expect.ask ? "should have asked a question" : "asked when it should have acted");
	for (const tool of expect.tools ?? [])
		if (!called.has(tool)) failures.push(`did not call ${tool}`);
	if (expect.anyTool && !expect.anyTool.some((tool) => called.has(tool)))
		failures.push(`called none of ${expect.anyTool.join("/")}`);
	for (const tool of expect.noTools ?? [])
		if (called.has(tool)) failures.push(`should not call ${tool}`);
	if (expect.noRoutine && routines.length)
		failures.push(`set up a ${routines[0].spec.type} routine`);
	if (expect.routine) {
		const match = routines.find((routine) => routine.spec.type === expect.routine!.type);
		if (!match) failures.push(`no ${expect.routine.type} routine`);
		else
			for (const [key, value] of Object.entries(expect.routine.fields ?? {})) {
				if (!matches(match.spec[key], value))
					failures.push(
						`${key} is ${JSON.stringify(match.spec[key])}, wanted ${JSON.stringify(value)}`,
					);
			}
	}
	if (expect.action && !actions.some((action) => action.type === expect.action))
		failures.push(`no ${expect.action} action`);
	if (expect.noAction && actions.length) failures.push(`attached a ${actions[0].type}`);
	if (expect.order) {
		const order = actions.find((action) => action.type === "order") as Record<string, unknown> | undefined;
		if (!order) failures.push("no order action");
		else
			for (const [key, value] of Object.entries(expect.order))
				if (!matches(order[key], value))
					failures.push(`order ${key} is ${JSON.stringify(order[key])}, wanted ${JSON.stringify(value)}`);
	}
	return failures;
}

async function main() {
	console.log(
		`${selected.length} case(s), ${legacy ? "legacy client" : "ask + confirm + context"}, against ${base}`,
	);
	console.log(
		`Estimated OpenRouter spend: up to ~$${(selected.length * EST_COST_PER_CASE).toFixed(3)}`,
	);
	if (!flag("yes")) {
		for (const item of selected) console.log(`  ${item.id.padEnd(28)} ${item.say}`);
		console.log("\nNothing was called. Add --yes to run.");
		return;
	}

	// Check the backend once, so a wrong port or a missing model key fails fast instead of on every case.
	const health = await fetch(`${base}/health`)
		.then((response) => response.json() as Promise<{ agent?: string }>)
		.catch(() => null);
	if (!health) {
		console.log(
			`\nNo backend at ${base}. Start it with \`pnpm dev\` in backend/, or pass --base <url>.`,
		);
		return;
	}
	if (health.agent !== "on") {
		console.log(
			"\nThe backend has no OPENROUTER_API_KEY, so the agent is off. Add it to backend/.dev.vars.",
		);
		return;
	}

	let passed = 0;
	let cost = 0;
	const byGroup = new Map<string, { passed: number; total: number }>();
	for (const [index, item] of selected.entries()) {
		if (index) await new Promise((resolve) => setTimeout(resolve, SPACING_MS));
		let answer: Answer;
		try {
			const response = await fetch(`${base}/agent/run`, {
				body: JSON.stringify(request(item)),
				headers: { "content-type": "application/json" },
				method: "POST",
			});
			answer = (await response.json()) as Answer;
		} catch (error) {
			answer = { error: error instanceof Error ? error.message : String(error) };
		}
		cost += answer.usage?.cost ?? 0;
		const failures = score(item, answer);
		const stats = byGroup.get(item.group) ?? { passed: 0, total: 0 };
		stats.total++;
		if (!failures.length) {
			passed++;
			stats.passed++;
		}
		byGroup.set(item.group, stats);
		const tools = (answer.trace ?? []).map((step) => step.tool).join(",") || "-";
		console.log(`${failures.length ? "FAIL" : "pass"} ${item.id.padEnd(28)} tools=${tools}`);
		if (failures.length) {
			console.log(`     ${failures.join("; ")}`);
			console.log(
				`     reply: ${(answer.question?.text ?? answer.reply ?? "").slice(0, 400).replace(/\n/g, " ")}`,
			);
		}
	}
	console.log(`\n${passed}/${selected.length} passed · spent $${cost.toFixed(4)}`);
	for (const [name, stats] of byGroup)
		console.log(`  ${name.padEnd(10)} ${stats.passed}/${stats.total}`);
}

await main();
