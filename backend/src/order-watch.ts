// Alerts for a Jupiter order the user placed. Jupiter's keeper signs every fill and refund with the user's vault,
// so the vault's transactions tell the whole story: tokens it sends to the wallet are either what the order
// bought (a fill) or the unspent input coming back (an expiry refund, or a cancel the user signed themself).

import type { OrderWatch } from "./routine-spec.ts";
import { SOL_MINT, USDC_MINT, USDT_MINT } from "./routine-spec.ts";

export interface VaultEvent {
	kind: "fill" | "refund" | "cancel";
	signature: string;
	/** Whole units sent to the wallet. */
	amount: number;
	/** Whole units of the input the vault spent on a fill. */
	spent?: number;
}

export interface OrderState {
	fills?: number;
	day?: string;
	firedToday?: number;
}

/** At most this many order alerts a day, per order. */
export const ORDER_ALERTS_PER_DAY = 8;
/** Native SOL under this is rent coming back from a closed account, not a fill. */
const RENT_LAMPORTS = 3_000_000;
const STABLES = new Set([USDC_MINT, USDT_MINT]);

function units(transfer: any) {
	if (typeof transfer?.rawTokenAmount === "number" && typeof transfer.decimals === "number")
		return transfer.rawTokenAmount / 10 ** transfer.decimals;
	if (transfer?.rawTokenAmount?.tokenAmount !== undefined)
		return Number(transfer.rawTokenAmount.tokenAmount) / 10 ** Number(transfer.rawTokenAmount.decimals ?? 0);
	return Number(transfer?.tokenAmount) || 0;
}

/** Reads the vault's new transactions, oldest first, into what happened to this order. */
export function parseVaultEvents(rows: { signature?: string; parsed?: any }[], spec: OrderWatch): VaultEvent[] {
	const events: VaultEvent[] = [];
	for (const row of [...rows].reverse()) {
		const tx = row.parsed ?? row;
		if (!tx || (tx.transactionStatus && tx.transactionStatus !== "OK")) continue;
		const transfers: any[] = tx.tokenTransfers ?? [];
		const received = (mint: string) => {
			let total = transfers
				.filter((t) => t.mint === mint && t.fromUserAccount === spec.vault && t.toUserAccount === spec.wallet)
				.reduce((sum, t) => sum + units(t), 0);
			if (mint === SOL_MINT) {
				total += (tx.nativeTransfers ?? [])
					.filter(
						(t: any) =>
							t.fromUserAccount === spec.vault && t.toUserAccount === spec.wallet && t.amount >= RENT_LAMPORTS,
					)
					.reduce((sum: number, t: any) => sum + t.amount / 1e9, 0);
			}
			return total;
		};
		const signature = String(row.signature ?? tx.signature ?? "");
		const bought = received(spec.outputMint);
		if (bought > 0) {
			const spent = transfers
				.filter((t) => t.mint === spec.inputMint && t.fromUserAccount === spec.vault && t.toUserAccount !== spec.wallet)
				.reduce((sum, t) => sum + units(t), 0);
			events.push({ amount: bought, kind: "fill", signature, ...(spent > 0 ? { spent } : {}) });
			continue;
		}
		const returned = received(spec.inputMint);
		if (returned > 0) {
			// The user signs (and pays for) their own cancel; Jupiter signs an expiry refund.
			events.push({ amount: returned, kind: tx.feePayer === spec.wallet ? "cancel" : "refund", signature });
		}
	}
	return events;
}

export function amount(value: number) {
	if (value >= 1000) return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
	if (value >= 1) return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
	return value.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

/**
 * Decides what to tell the user. A limit fill always alerts. A DCA alerts on its first and last round, and on
 * every round only when rounds are a day or more apart, so an hourly DCA does not ping all day. An expiry
 * refund alerts; a cancel the user signed does not. The watch ends when the order is done.
 */
export function evaluateOrder(spec: OrderWatch, events: VaultEvent[], previous: OrderState, now: number) {
	const day = new Date(now).toISOString().slice(0, 10);
	const state: OrderState = {
		day,
		fills: previous.fills ?? 0,
		firedToday: previous.day === day ? (previous.firedToday ?? 0) : 0,
	};
	const lines: string[] = [];
	let done = false;
	for (const event of events) {
		if (event.kind === "cancel") {
			done = true;
			continue;
		}
		if (event.kind === "refund") {
			lines.push(
				`Your ${spec.outputSymbol} order ended: ${amount(event.amount)} ${spec.inputSymbol} came back to your wallet.`,
			);
			done = true;
			continue;
		}
		state.fills = (state.fills ?? 0) + 1;
		const paid = event.spent ? ` for ${amount(event.spent)} ${spec.inputSymbol}` : "";
		const price =
			event.spent && STABLES.has(spec.inputMint) ? `, about $${amount(event.spent / event.amount)} each` : "";
		if (spec.kind === "limit") {
			lines.push(`Your ${spec.outputSymbol} order filled: bought ${amount(event.amount)} ${spec.outputSymbol}${paid}${price}.`);
			done = true;
			continue;
		}
		const rounds = spec.rounds ?? 0;
		const last = rounds > 0 && state.fills >= rounds;
		if (state.fills === 1 || last || (spec.intervalSeconds ?? 0) >= 86_400) {
			lines.push(
				`DCA into ${spec.outputSymbol}, buy ${state.fills} of ${rounds}: ${amount(event.amount)} ${spec.outputSymbol}${paid}${price}.${last ? " All buys are done." : ""}`,
			);
		}
		if (last) done = true;
	}
	// A day past the order's end, nothing more can arrive.
	const over = now > spec.endsAt + 86_400_000;
	const fire = lines.length > 0 && (state.firedToday ?? 0) < ORDER_ALERTS_PER_DAY;
	if (fire) state.firedToday = (state.firedToday ?? 0) + 1;
	const status = done
		? "Order finished"
		: over
			? "Order period over"
			: spec.kind === "dca"
				? `${state.fills} of ${spec.rounds} buys done`
				: "Waiting to fill";
	return { done: done || over, fire, lines, state, status };
}
