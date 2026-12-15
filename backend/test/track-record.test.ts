import { describe, expect, it } from "vite-plus/test";

import {
	edgeProbability,
	expectedMaxNormal,
	normalCdf,
	normalQuantile,
	trackRecordConfidence,
} from "../src/track-record.ts";

describe("normal distribution helpers", () => {
	it("match known values", () => {
		expect(normalCdf(0)).toBeCloseTo(0.5, 6);
		expect(normalCdf(1.959964)).toBeCloseTo(0.975, 5);
		expect(normalCdf(-1.644854)).toBeCloseTo(0.05, 5);
		expect(normalQuantile(0.975)).toBeCloseTo(1.959964, 5);
		expect(normalQuantile(0.001)).toBeCloseTo(-3.090232, 5);
		expect(normalQuantile(normalCdf(0.7))).toBeCloseTo(0.7, 5);
	});

	it("expect the best of many random draws to be well above zero", () => {
		expect(expectedMaxNormal(1)).toBe(0);
		// Known value for 100 draws is about 2.5.
		expect(expectedMaxNormal(100)).toBeGreaterThan(2.4);
		expect(expectedMaxNormal(100)).toBeLessThan(2.6);
		expect(expectedMaxNormal(1000)).toBeGreaterThan(expectedMaxNormal(100));
	});
});

describe("track record confidence", () => {
	it("calls the top of a 138-trader list with 7 trades luck (live example from Centaur)", () => {
		const confidence = trackRecordConfidence(1.2, 7, 138);
		expect(confidence?.level).toBe("low");
		expect(confidence?.edgeProbabilityPct).toBeLessThan(75);
		expect(confidence?.basis).toContain("best-of-138");
	});

	it("trusts the same Sharpe when the trader was not picked from a list", () => {
		expect(trackRecordConfidence(1.2, 7)?.level).toBe("high");
	});

	it("trusts a modest Sharpe over many positions more than a big one over few", () => {
		const many = edgeProbability(0.5, 60, 138)!;
		const few = edgeProbability(1.2, 7, 138)!;
		expect(many).toBeGreaterThan(few);
		expect(trackRecordConfidence(0.5, 60, 138)?.level).toBe("medium");
		expect(trackRecordConfidence(0.5, 150, 138)?.level).toBe("high");
	});

	it("gives low confidence to a losing record", () => {
		expect(trackRecordConfidence(-0.1, 20)?.level).toBe("low");
	});

	it("says nothing when there is too little or missing data", () => {
		expect(trackRecordConfidence(2, 4)).toBeNull();
		expect(trackRecordConfidence(undefined, 30)).toBeNull();
		expect(trackRecordConfidence(null, 30)).toBeNull();
		expect(trackRecordConfidence(1, undefined)).toBeNull();
	});
});
