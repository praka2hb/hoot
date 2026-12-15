// How far to trust a trader's track record. A high Sharpe ratio or win rate over a handful of positions is
// usually luck, and the best of a ranked list looks good by chance alone: among 138 traders with no skill at all,
// the luckiest one still shows a strong record. This turns a per-position Sharpe ratio and a position count into
// the probability that the trader's edge is real.
//
// Method: the deflated Sharpe ratio (Bailey and López de Prado, 2014), assuming roughly normal returns. The
// Sharpe ratio is compared with the best one expected by luck among the traders it was picked from (one when the
// trader was not picked from a list), and its standard error shrinks with the number of positions.

const EULER_GAMMA = 0.5772156649;
/** Below this many positions nothing can be said. */
export const MIN_POSITIONS = 5;

export type Confidence = {
	/** high: the edge is very likely real. medium: probably real. low: could easily be luck. */
	level: "high" | "medium" | "low";
	/** Probability, in percent, that the trader's true Sharpe ratio is above zero after allowing for luck. */
	edgeProbabilityPct: number;
	/** What the number is based on, for the agent to cite. */
	basis: string;
};

/** Standard normal cumulative distribution (Abramowitz and Stegun 7.1.26, error under 1.5e-7). */
export function normalCdf(x: number) {
	const t = 1 / (1 + 0.3275911 * (Math.abs(x) / Math.SQRT2));
	const poly =
		t *
		(0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
	const erf = 1 - poly * Math.exp(-(x * x) / 2);
	return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** Inverse of normalCdf (Acklam's rational approximation, relative error under 1.2e-9). */
export function normalQuantile(p: number): number {
	if (!(p > 0 && p < 1)) throw new RangeError("p must be between 0 and 1");
	const a = [
		-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
		2.506628277459239,
	];
	const b = [
		-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972,
		-13.28068155288572,
	];
	const c = [
		-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734,
		4.374664141464968, 2.938163982698783,
	];
	const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
	const low = 0.02425;
	if (p < low) {
		const q = Math.sqrt(-2 * Math.log(p));
		return (
			(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
			((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
		);
	}
	if (p > 1 - low) return -normalQuantile(1 - p);
	const q = p - 0.5;
	const r = q * q;
	return (
		((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
		(((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
	);
}

/** Expected largest of `trials` independent standard normal draws. */
export function expectedMaxNormal(trials: number) {
	if (trials <= 1) return 0;
	return (
		(1 - EULER_GAMMA) * normalQuantile(1 - 1 / trials) +
		EULER_GAMMA * normalQuantile(1 - 1 / (trials * Math.E))
	);
}

/**
 * Probability that a per-position Sharpe ratio measured over `positions` reflects a real edge, given that the
 * trader was the pick of `candidates` traders. Null when the inputs are missing or too few to judge.
 */
export function edgeProbability(sharpe: unknown, positions: unknown, candidates = 1) {
	const sr = Number(sharpe);
	const n = Math.floor(Number(positions));
	if (sharpe == null || !Number.isFinite(sr) || !Number.isFinite(n) || n < MIN_POSITIONS)
		return null;
	const trials = Math.max(1, Math.floor(Number(candidates)) || 1);
	const luck = expectedMaxNormal(trials) / Math.sqrt(n - 1);
	const z = ((sr - luck) * Math.sqrt(n - 1)) / Math.sqrt(1 + (sr * sr) / 2);
	return normalCdf(z);
}

/** The confidence label for a trader's record, or null when there is too little to judge. */
export function trackRecordConfidence(
	sharpe: unknown,
	positions: unknown,
	candidates = 1,
): Confidence | null {
	const probability = edgeProbability(sharpe, positions, candidates);
	if (probability == null) return null;
	const n = Math.floor(Number(positions));
	const trials = Math.max(1, Math.floor(Number(candidates)) || 1);
	return {
		basis:
			trials > 1
				? `Sharpe ${Number(sharpe)} over ${n} positions, best-of-${trials} luck removed`
				: `Sharpe ${Number(sharpe)} over ${n} positions`,
		edgeProbabilityPct: Math.round(probability * 100),
		level: probability >= 0.95 ? "high" : probability >= 0.75 ? "medium" : "low",
	};
}
