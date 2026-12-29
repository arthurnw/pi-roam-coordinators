// Unit tests for bulk thread selection, eligibility, and batched actions (resolve/reopen, mark read, archive).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ChordError, type Context, epochOf, invalid, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	allThreadsOf,
	answeredAtOf,
	archiveThreads,
	canQuickResolveGroup,
	isUnreadThread,
	markThreadsRead,
	resolveThreads,
	summarizeSelection,
	toggleGroupSelection,
	visibleThreadsOf,
} from "../bulk-actions.ts";
import { GROUPS, type Group, type Thread } from "../groups.ts";

const CTX = {} as Context;

function makeThread(name: string, over: Partial<Thread> & { readonly answeredAt?: number } = {}): Thread {
	const { answeredAt = 100, ...rest } = over;
	return {
		session: sessionOf(ids.workspace(name)),
		name,
		private: false,
		touchedAt: epochOf(1_000),
		status: {
			attention: "none",
			summary: answeredAt === undefined ? {} : { answeredAt },
			marks: {},
		},
		mark: "idle",
		line: "",
		resolved: false,
		asking: false,
		requests: [],
		...rest,
	};
}

describe("bulk thread actions", () => {
	it("identifies unread threads with an answer timestamp", () => {
		const unread = makeThread("a", { mark: "unread", answeredAt: 42 });
		const unreadNoAnswer = makeThread("b", { mark: "unread", answeredAt: 0 });
		const idle = makeThread("c", { mark: "idle", answeredAt: 42 });

		assert.equal(answeredAtOf(unread), 42);
		assert.equal(isUnreadThread(unread), true);
		assert.equal(answeredAtOf(unreadNoAnswer), undefined);
		assert.equal(isUnreadThread(unreadNoAnswer), false);
		assert.equal(isUnreadThread(idle), false);
	});

	it("allows 1-click Resolve all only on unresolved non-working groups", () => {
		assert.equal(canQuickResolveGroup("waiting"), true);
		assert.equal(canQuickResolveGroup("unread"), true);
		assert.equal(canQuickResolveGroup("idle"), true);
		assert.equal(canQuickResolveGroup("working"), false);
		assert.equal(canQuickResolveGroup("resolved"), false);
	});

	it("excludes folded resolved threads from visibleThreadsOf until opened", () => {
		const working = makeThread("w", { mark: "working" });
		const idle = makeThread("i");
		const resolved = makeThread("r", { resolved: true });
		const groups = new Map<Group, readonly Thread[]>(GROUPS.map((g) => [g, []]));
		groups.set("working", [working]);
		groups.set("idle", [idle]);
		groups.set("resolved", [resolved]);

		assert.deepEqual(
			allThreadsOf(groups).map((t) => t.name),
			["w", "i", "r"],
		);
		assert.deepEqual(
			visibleThreadsOf(groups, false).map((t) => t.name),
			["w", "i"],
		);
		assert.deepEqual(
			visibleThreadsOf(groups, true).map((t) => t.name),
			["w", "i", "r"],
		);
	});

	it("summarizes selection and prunes stale session IDs", () => {
		const unreadOpen = makeThread("u1", { mark: "unread", resolved: false, answeredAt: 10 });
		const unreadResolved = makeThread("r1", { mark: "unread", resolved: true, answeredAt: 20 });
		const idleOpen = makeThread("i1", { mark: "idle", resolved: false, answeredAt: 30 });
		const stale = sessionOf(ids.workspace("gone"));

		const summary = summarizeSelection(
			[unreadOpen, unreadResolved, idleOpen],
			new Set([unreadOpen.session, unreadResolved.session, stale]),
		);

		assert.deepEqual(
			summary.selected.map((t) => t.name),
			["u1", "r1"],
		);
		assert.deepEqual(
			summary.resolvable.map((t) => t.name),
			["u1"],
		);
		assert.deepEqual(
			summary.reopenable.map((t) => t.name),
			["r1"],
		);
		assert.deepEqual(
			summary.readable.map((t) => t.name),
			["u1", "r1"],
		);
	});

	it("toggles an entire group cleanly without affecting other groups", () => {
		const a = makeThread("a");
		const b = makeThread("b");
		const other = makeThread("other");

		// None selected -> selects whole group, keeps other
		const step1 = toggleGroupSelection(new Set([other.session]), [a, b]);
		assert.deepEqual([...step1], [other.session, a.session, b.session]);

		// Partially selected -> selects whole group
		const step2 = toggleGroupSelection(new Set([other.session, a.session]), [a, b]);
		assert.deepEqual([...step2], [other.session, a.session, b.session]);

		// All selected -> clears group, keeps other
		const step3 = toggleGroupSelection(step2, [a, b]);
		assert.deepEqual([...step3], [other.session]);
	});

	it("resolves and reopens threads in batch", async () => {
		const calls: Array<{ thread: SessionId; resolved: boolean }> = [];
		const resolve = {
			setResolved: async (args: { thread: SessionId; resolved: boolean }) => {
				calls.push(args);
				return null;
			},
		};
		const a = makeThread("a");
		const b = makeThread("b");

		await resolveThreads(resolve, [a.session, b.session], true, CTX);
		assert.deepEqual(calls, [
			{ thread: a.session, resolved: true },
			{ thread: b.session, resolved: true },
		]);
	});

	it("marks threads read and ignores markBelow and unavailable errors", async () => {
		const written: Array<{ workspace: string; mark: string; value: unknown }> = [];
		const a = makeThread("a", { mark: "unread", answeredAt: 50 });
		const b = makeThread("b", { mark: "unread", answeredAt: 60 });
		const c = makeThread("c", { mark: "unread", answeredAt: 70 });
		const noAnswer = makeThread("d", { mark: "unread", answeredAt: 0 });

		const marks = {
			set: async (args: { workspace: string; row: string; mark: string; value: unknown }) => {
				if (args.workspace === b.session) {
					throw invalid("args", "below", { message: { namespace: "pi.things", key: "markBelow", params: [] } });
				}
				if (args.workspace === c.session) {
					throw new ChordError({ code: "unavailable", message: "offline" });
				}
				written.push({ workspace: args.workspace, mark: args.mark, value: args.value });
				return null;
			},
		};

		await markThreadsRead(marks, [a, b, c, noAnswer], CTX);
		assert.deepEqual(written, [{ workspace: a.session, mark: ReadAt.name, value: 50 }]);
	});

	it("archives threads in batch", async () => {
		const calls: Array<{ workspace: string; archived: boolean }> = [];
		const move = {
			archiveWorkspace: async (args: { workspace: string; archived: boolean }) => {
				calls.push(args);
				return { archived: args.archived };
			},
		};
		const a = makeThread("a");
		const b = makeThread("b");

		await archiveThreads(move, [a.session, b.session], CTX);
		assert.deepEqual(calls, [
			{ workspace: a.session, archived: true },
			{ workspace: b.session, archived: true },
		]);
	});
});
