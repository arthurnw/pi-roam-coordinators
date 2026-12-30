// Pure spend rollup across a coordinator's own session and its child thread sessions.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sessionOf } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { Spend } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type Costs, NO_COSTS, rollupSpend, type SpendSession, sumSessionSpend } from "../spend-rollup.ts";

const MAIN = "main" as ConversationKey;
const SUB = "sub-1" as ConversationKey;

function makeSpend(entries: readonly { readonly key?: typeof MAIN; readonly costs: Costs }[]): Spend {
	return {
		main: MAIN,
		conversations: entries.map((entry, index) => ({
			conversation: entry.key ?? (index === 0 ? MAIN : SUB),
			name: index === 0 ? "Main" : `Subagent ${index}`,
			costs: entry.costs,
			last: null,
		})),
	};
}

describe("sumSessionSpend", () => {
	it("sums main and subagent conversations in a session", () => {
		const spend = makeSpend([
			{ costs: { input: 0.1, output: 0.2, cacheRead: 0.05, cacheWrite: 0.02, total: 0.37 } },
			{ costs: { input: 0.05, output: 0.1, cacheRead: 0.01, cacheWrite: 0.03, total: 0.19 } },
		]);
		const summed = sumSessionSpend(spend);
		assert.ok(Math.abs(summed.input - 0.15) < 1e-9);
		assert.ok(Math.abs(summed.output - 0.3) < 1e-9);
		assert.ok(Math.abs(summed.cacheRead - 0.06) < 1e-9);
		assert.ok(Math.abs(summed.cacheWrite - 0.05) < 1e-9);
		assert.ok(Math.abs(summed.total - 0.56) < 1e-9);
	});
});

describe("rollupSpend", () => {
	const own = sessionOf(ids.workspace("coordinator"));
	const threadA = sessionOf(ids.workspace("thread-a"));
	const threadB = sessionOf(ids.workspace("thread-b"));
	const threadResolved = sessionOf(ids.workspace("thread-resolved"));

	const sessions: readonly SpendSession[] = [
		{ session: own, name: "Coordinator chat", isCoordinator: true, resolved: false },
		{ session: threadA, name: "Build API", isCoordinator: false, resolved: false },
		{ session: threadB, name: "Fix CSS", isCoordinator: false, resolved: false },
		{ session: threadResolved, name: "Old task", isCoordinator: false, resolved: true },
	];

	it("totals coordinator + active and resolved threads and sorts highest first", () => {
		const summary = rollupSpend(sessions, [
			{
				kind: "ready",
				spend: makeSpend([{ costs: { input: 0.1, output: 0.2, cacheRead: 0.05, cacheWrite: 0.01, total: 0.36 } }]),
			},
			{
				kind: "ready",
				spend: makeSpend([
					{ costs: { input: 0.5, output: 0.8, cacheRead: 0.1, cacheWrite: 0.04, total: 1.44 } },
					{ costs: { input: 0.1, output: 0.1, cacheRead: 0.0, cacheWrite: 0.0, total: 0.2 } },
				]),
			},
			{
				kind: "ready",
				spend: makeSpend([{ costs: NO_COSTS }]),
			},
			{
				kind: "ready",
				spend: makeSpend([{ costs: { input: 0.2, output: 0.3, cacheRead: 0.02, cacheWrite: 0.03, total: 0.55 } }]),
			},
		]);

		assert.equal(summary.readyCount, 4);
		assert.equal(summary.loadingCount, 0);
		assert.equal(summary.unavailableCount, 0);
		assert.ok(Math.abs(summary.costs.input - 0.9) < 1e-9);
		assert.ok(Math.abs(summary.costs.output - 1.4) < 1e-9);
		assert.ok(Math.abs(summary.costs.cacheRead - 0.17) < 1e-9);
		assert.ok(Math.abs(summary.costs.cacheWrite - 0.08) < 1e-9);
		assert.ok(Math.abs(summary.costs.total - 2.55) < 1e-9);

		assert.deepEqual(
			summary.rows.map((r) => r.session),
			[threadA, threadResolved, own, threadB],
		);
	});

	it("handles partial loading, null spend, and unavailable/failed holds", () => {
		const summary = rollupSpend(sessions, [
			{ kind: "ready", spend: null },
			{
				kind: "ready",
				spend: makeSpend([{ costs: { input: 0.25, output: 0.5, cacheRead: 0.0, cacheWrite: 0.0, total: 0.75 } }]),
			},
			{ kind: "loading" },
			{ kind: "unavailable" },
		]);

		assert.equal(summary.readyCount, 1);
		assert.equal(summary.loadingCount, 2);
		assert.equal(summary.unavailableCount, 1);
		assert.ok(Math.abs(summary.costs.total - 0.75) < 1e-9);
		assert.deepEqual(
			summary.rows.map((r) => ({ session: r.session, state: r.state })),
			[
				{ session: threadA, state: "ready" },
				{ session: own, state: "loading" },
				{ session: threadB, state: "loading" },
				{ session: threadResolved, state: "unavailable" },
			],
		);
	});

	it("puts coordinator first when costs tie", () => {
		const summary = rollupSpend(sessions.slice(0, 2), [
			{ kind: "ready", spend: makeSpend([{ costs: NO_COSTS }]) },
			{ kind: "ready", spend: makeSpend([{ costs: NO_COSTS }]) },
		]);
		assert.deepEqual(
			summary.rows.map((r) => r.session),
			[own, threadA],
		);
		assert.equal(summary.archived, null);
	});

	it("adds archived child-thread spend into totals and exposes a single archived bucket", () => {
		const summary = rollupSpend(
			sessions.slice(0, 2),
			[
				{
					kind: "ready",
					spend: makeSpend([
						{ costs: { input: 0.1, output: 0.2, cacheRead: 0.05, cacheWrite: 0.01, total: 0.36 } },
					]),
				},
				{
					kind: "ready",
					spend: makeSpend([
						{ costs: { input: 0.4, output: 0.6, cacheRead: 0.1, cacheWrite: 0.02, total: 1.12 } },
					]),
				},
			],
			{
				kind: "ready",
				archived: {
					count: 3,
					costs: { input: 1.5, output: 2.0, cacheRead: 0.5, cacheWrite: 0.07, total: 4.07 },
				},
			},
		);

		assert.equal(summary.rows.length, 2);
		assert.deepEqual(summary.archived, {
			count: 3,
			costs: { input: 1.5, output: 2.0, cacheRead: 0.5, cacheWrite: 0.07, total: 4.07 },
		});
		assert.ok(Math.abs(summary.costs.input - 2.0) < 1e-9);
		assert.ok(Math.abs(summary.costs.output - 2.8) < 1e-9);
		assert.ok(Math.abs(summary.costs.cacheRead - 0.65) < 1e-9);
		assert.ok(Math.abs(summary.costs.cacheWrite - 0.1) < 1e-9);
		assert.ok(Math.abs(summary.costs.total - 5.55) < 1e-9);
	});

	it("omits archived bucket when count is zero or hold is not ready", () => {
		const liveHolds = [
			{
				kind: "ready" as const,
				spend: makeSpend([{ costs: { input: 0.1, output: 0.1, cacheRead: 0, cacheWrite: 0, total: 0.2 } }]),
			},
		];

		const zero = rollupSpend(sessions.slice(0, 1), liveHolds, {
			kind: "ready",
			archived: { count: 0, costs: NO_COSTS },
		});
		assert.equal(zero.archived, null);
		assert.ok(Math.abs(zero.costs.total - 0.2) < 1e-9);

		for (const state of [
			{ kind: "loading" as const },
			{ kind: "unavailable" as const },
			{ kind: "failed" as const },
		]) {
			const res = rollupSpend(sessions.slice(0, 1), liveHolds, state);
			assert.equal(res.archived, null);
			assert.ok(Math.abs(res.costs.total - 0.2) < 1e-9);
		}
	});

	it("accepts pre-summed readyCosts holds from server-side disk reads alongside live SessionSpend holds", () => {
		const summary = rollupSpend(sessions.slice(0, 2), [
			{
				kind: "ready",
				spend: makeSpend([{ costs: { input: 0.1, output: 0.2, cacheRead: 0.05, cacheWrite: 0.01, total: 0.36 } }]),
			},
			{
				kind: "readyCosts",
				costs: { input: 0.4, output: 0.6, cacheRead: 0.1, cacheWrite: 0.02, total: 1.12 },
			},
		]);

		assert.equal(summary.readyCount, 2);
		assert.equal(summary.loadingCount, 0);
		assert.equal(summary.rows[0]?.session, sessions[1]?.session);
		assert.equal(summary.rows[1]?.session, sessions[0]?.session);
		assert.ok(Math.abs(summary.costs.total - 1.48) < 1e-9);
	});
});
