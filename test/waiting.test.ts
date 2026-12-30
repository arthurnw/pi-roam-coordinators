import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RequestView, SessionId } from "@earendil-works/pi-roam/v1";
import { fetchWaitingShared } from "../waiting.ts";

function fakeView(session: string, raisedAt: number): RequestView {
	return {
		request: `req-${session}-${raisedAt}` as RequestView["request"],
		raisedAt,
		conversation: { session: session as SessionId },
	} as unknown as RequestView;
}

describe("fetchWaitingShared", () => {
	it("deduplicates concurrent and repeated calls for the same (plain, revision) and refetches on new revision", async () => {
		let calls = 0;
		const plain = {
			actionablePage: async () => {
				calls += 1;
				return { rows: [fakeView("s1", calls)] };
			},
		};
		const overlap = (async (fn: (ctx: unknown) => Promise<unknown>) => ({
			kind: "done" as const,
			value: await fn({}),
		})) as never;

		const [a, b, c] = await Promise.all([
			fetchWaitingShared(plain, 1, overlap),
			fetchWaitingShared(plain, 1, overlap),
			fetchWaitingShared(plain, 1, overlap),
		]);
		assert.equal(calls, 1);
		assert.equal(a, b);
		assert.equal(b, c);
		assert.equal(a.get("s1" as SessionId)?.length, 1);

		// A subsequent caller on the same revision reuses the cached result.
		const d = await fetchWaitingShared(plain, 1, overlap);
		assert.equal(calls, 1);
		assert.equal(d, a);

		// A new revision triggers exactly one new RPC.
		const e = await fetchWaitingShared(plain, 2, overlap);
		assert.equal(calls, 2);
		assert.notEqual(e, a);
	});
});
