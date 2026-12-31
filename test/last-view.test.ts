// Last-open-view memory per coordinated workspace: bounded LRU storage, save/restore, explicit switch back to
// Chat/Threads, and graceful fallback when a saved tab or child thread is no longer available.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sessionOf } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	createLastViewStore,
	LAST_VIEW_STORAGE_KEY,
	type RestoreAvailability,
	resolveRestoredView,
	type SavedView,
	type StorageLike,
	savedViewOf,
	stepLastView,
} from "../last-view.ts";

const ws1 = ids.workspace("coord-1");
const ws2 = ids.workspace("coord-2");
const ws3 = ids.workspace("coord-3");
const ws4 = ids.workspace("coord-4");
const threadA = sessionOf(ids.workspace("thread-a"));
const threadB = sessionOf(ids.workspace("thread-b"));

function memoryStorage() {
	const data = new Map<string, string>();
	let writes = 0;
	const storage: StorageLike = {
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => {
			writes += 1;
			data.set(key, value);
		},
	};
	return { storage, data, writes: () => writes };
}

function allAvailable(activeThreads: readonly ReturnType<typeof sessionOf>[] = []): RestoreAvailability {
	const set = new Set(activeThreads);
	return {
		partsReady: true,
		hasScratchpad: true,
		hasFiles: true,
		threadsReady: true,
		hasThread: (session) => set.has(session),
	};
}

describe("last-view LRU store", () => {
	it("persists and reloads saved tabs and child threads per workspace", () => {
		const mem = memoryStorage();
		const store1 = createLastViewStore(mem.storage);
		store1.set(ws1, { kind: "scratchpad" });
		store1.set(ws2, { kind: "thread", session: threadA });
		store1.set(ws3, { kind: "files" });

		// Simulate a fresh page reload reading from the same storage.
		const store2 = createLastViewStore(mem.storage);
		assert.deepEqual(store2.get(ws1), { kind: "scratchpad" });
		assert.deepEqual(store2.get(ws2), { kind: "thread", session: threadA });
		assert.deepEqual(store2.get(ws3), { kind: "files" });
		assert.equal(store2.get(ws4), undefined);
	});

	it("skips redundant writes when the MRU workspace already has the same view", () => {
		const mem = memoryStorage();
		const store = createLastViewStore(mem.storage);
		store.set(ws1, { kind: "scratchpad" });
		const afterFirst = mem.writes();
		store.set(ws1, { kind: "scratchpad" });
		assert.equal(mem.writes(), afterFirst);

		store.set(ws1, { kind: "thread", session: threadA });
		const afterThread = mem.writes();
		store.set(ws1, { kind: "thread", session: threadA });
		assert.equal(mem.writes(), afterThread);
	});

	it("evicts the least-recently-used workspace beyond maxEntries and promotes updated entries", () => {
		const mem = memoryStorage();
		const store = createLastViewStore(mem.storage, 3);
		store.set(ws1, { kind: "scratchpad" });
		store.set(ws2, { kind: "context" });
		store.set(ws3, { kind: "files" });
		assert.equal(store.size(), 3);

		// Touch ws1 so ws2 becomes the oldest entry.
		store.set(ws1, { kind: "threads" });
		store.set(ws4, { kind: "thread", session: threadB });

		assert.equal(store.size(), 3);
		assert.equal(store.get(ws2), undefined);
		assert.deepEqual(store.get(ws1), { kind: "threads" });
		assert.deepEqual(store.get(ws3), { kind: "files" });
		assert.deepEqual(store.get(ws4), { kind: "thread", session: threadB });

		// Reloaded store reflects the same bounded LRU set.
		const reloaded = createLastViewStore(mem.storage, 3);
		assert.equal(reloaded.size(), 3);
		assert.equal(reloaded.get(ws2), undefined);
		assert.deepEqual(reloaded.get(ws4), { kind: "thread", session: threadB });
	});

	it("tolerates corrupt storage data, invalid entries, and throwing storage", () => {
		const mem = memoryStorage();
		mem.data.set(LAST_VIEW_STORAGE_KEY, "{not valid json");
		assert.equal(createLastViewStore(mem.storage).size(), 0);

		mem.data.set(
			LAST_VIEW_STORAGE_KEY,
			JSON.stringify([
				[ws1, { kind: "scratchpad" }],
				["", { kind: "files" }],
				[ws2, { kind: "unknown" }],
				[ws3, { kind: "thread", session: "" }],
				[ws4, { kind: "thread", session: threadA }],
			]),
		);
		const parsed = createLastViewStore(mem.storage);
		assert.equal(parsed.size(), 2);
		assert.deepEqual(parsed.get(ws1), { kind: "scratchpad" });
		assert.deepEqual(parsed.get(ws4), { kind: "thread", session: threadA });

		const throwing: StorageLike = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => {
				throw new Error("quota");
			},
		};
		const fallback = createLastViewStore(throwing);
		fallback.set(ws1, { kind: "context" });
		assert.deepEqual(fallback.get(ws1), { kind: "context" });
		fallback.delete(ws1);
		assert.equal(fallback.get(ws1), undefined);
	});
});

describe("savedViewOf and resolveRestoredView", () => {
	it("maps tabs and threads to SavedView and ignores transient new/target views", () => {
		assert.deepEqual(savedViewOf({ kind: "chat" }), { kind: "chat" });
		assert.deepEqual(savedViewOf({ kind: "scratchpad" }), { kind: "scratchpad" });
		assert.deepEqual(savedViewOf({ kind: "thread", session: threadA }), { kind: "thread", session: threadA });
		assert.equal(savedViewOf({ kind: "new" }), null);
		assert.equal(savedViewOf({ kind: "target", target: { kind: "workspace", workspace: ws2 } }), null);
	});

	it("waits when availability is still loading and falls back when a tab or thread is unavailable", () => {
		const loadingParts: RestoreAvailability = {
			partsReady: false,
			hasScratchpad: false,
			hasFiles: false,
			threadsReady: true,
			hasThread: () => false,
		};
		assert.deepEqual(resolveRestoredView({ kind: "scratchpad" }, loadingParts), { kind: "wait" });
		assert.deepEqual(resolveRestoredView({ kind: "files" }, loadingParts), { kind: "wait" });
		assert.deepEqual(resolveRestoredView({ kind: "context" }, loadingParts), {
			kind: "tab",
			route: { kind: "context" },
		});

		const disabledParts: RestoreAvailability = { ...loadingParts, partsReady: true };
		assert.deepEqual(resolveRestoredView({ kind: "scratchpad" }, disabledParts), { kind: "unavailable" });
		assert.deepEqual(resolveRestoredView({ kind: "files" }, disabledParts), { kind: "unavailable" });

		const loadingThreads: RestoreAvailability = {
			partsReady: true,
			hasScratchpad: true,
			hasFiles: true,
			threadsReady: false,
			hasThread: () => false,
		};
		assert.deepEqual(resolveRestoredView({ kind: "thread", session: threadA }, loadingThreads), { kind: "wait" });

		assert.deepEqual(resolveRestoredView({ kind: "thread", session: threadA }, allAvailable([threadA])), {
			kind: "thread",
			session: threadA,
		});
		assert.deepEqual(resolveRestoredView({ kind: "thread", session: threadA }, allAvailable([threadB])), {
			kind: "unavailable",
		});
		assert.deepEqual(resolveRestoredView({ kind: "chat" }, allAvailable()), { kind: "none" });
		assert.deepEqual(resolveRestoredView(undefined, allAvailable()), { kind: "none" });
	});
});

describe("stepLastView arrival and explicit tab switch lifecycle", () => {
	it("restores saved Scratchpad on bare arrival, survives StrictMode re-run, and allows explicit switch back to Chat", () => {
		const store = createLastViewStore(null);
		store.set(ws1, { kind: "scratchpad" });

		// 1. Arrive at bare default URL -> restores scratchpad via replace.
		const arrive = stepLastView({
			status: "pending",
			workspace: ws1,
			isBareDefault: true,
			shown: { kind: "chat" },
			availability: allAvailable(),
			store,
		});
		assert.equal(arrive.nextStatus, "redirecting");
		assert.deepEqual(arrive.navigate, { kind: "tab", route: { kind: "scratchpad" } });

		// 2. React StrictMode double-effect before route commits -> must NOT overwrite saved view with chat.
		const strictRerun = stepLastView({
			status: arrive.nextStatus,
			workspace: ws1,
			isBareDefault: true,
			shown: { kind: "chat" },
			availability: allAvailable(),
			store,
		});
		assert.equal(strictRerun.nextStatus, "redirecting");
		assert.equal(strictRerun.navigate, undefined);
		assert.deepEqual(store.get(ws1), { kind: "scratchpad" });

		// 3. Route commits to ~scratchpad -> settles.
		const committed = stepLastView({
			status: strictRerun.nextStatus,
			workspace: ws1,
			isBareDefault: false,
			shown: { kind: "scratchpad" },
			availability: allAvailable(),
			store,
		});
		assert.equal(committed.nextStatus, "settled");
		assert.equal(committed.navigate, undefined);
		assert.deepEqual(store.get(ws1), { kind: "scratchpad" });

		// 4. User explicitly clicks Chat tab on mobile -> bare URL, must save chat and NOT redirect back.
		const toChat = stepLastView({
			status: committed.nextStatus,
			workspace: ws1,
			isBareDefault: true,
			shown: { kind: "chat" },
			availability: allAvailable(),
			store,
		});
		assert.equal(toChat.nextStatus, "settled");
		assert.equal(toChat.navigate, undefined);
		assert.deepEqual(store.get(ws1), { kind: "chat" });

		// 5. Navigating away and back now stays on Chat.
		const returnBare = stepLastView({
			status: "pending",
			workspace: ws1,
			isBareDefault: true,
			shown: { kind: "chat" },
			availability: allAvailable(),
			store,
		});
		assert.equal(returnBare.nextStatus, "settled");
		assert.equal(returnBare.navigate, undefined);
	});

	it("handles explicit switch from Scratchpad to Threads on desktop and restores Threads on return", () => {
		const store = createLastViewStore(null);
		store.set(ws1, { kind: "scratchpad" });

		// Settled in Scratchpad, then user clicks Threads.
		const toThreads = stepLastView({
			status: "settled",
			workspace: ws1,
			isBareDefault: false,
			shown: { kind: "threads" },
			availability: allAvailable(),
			store,
		});
		assert.equal(toThreads.nextStatus, "settled");
		assert.equal(toThreads.navigate, undefined);
		assert.deepEqual(store.get(ws1), { kind: "threads" });

		// Navigating away and back to bare URL restores Threads.
		const returned = stepLastView({
			status: "pending",
			workspace: ws1,
			isBareDefault: true,
			shown: { kind: "chat" },
			availability: allAvailable(),
			store,
		});
		assert.equal(returned.nextStatus, "redirecting");
		assert.deepEqual(returned.navigate, { kind: "tab", route: { kind: "threads" } });
	});

	it("restores an active child thread once threads load, and clears stale entry if archived/deleted", () => {
		const store = createLastViewStore(null);
		store.set(ws1, { kind: "thread", session: threadA });

		// Still loading threads -> wait without overwriting saved thread.
		const waiting = stepLastView({
			status: "pending",
			workspace: ws1,
			isBareDefault: true,
			shown: { kind: "chat" },
			availability: { ...allAvailable(), threadsReady: false },
			store,
		});
		assert.equal(waiting.nextStatus, "pending");
		assert.equal(waiting.navigate, undefined);
		assert.deepEqual(store.get(ws1), { kind: "thread", session: threadA });

		// Thread is active -> restores it.
		const restored = stepLastView({
			status: waiting.nextStatus,
			workspace: ws1,
			isBareDefault: true,
			shown: { kind: "chat" },
			availability: allAvailable([threadA]),
			store,
		});
		assert.equal(restored.nextStatus, "redirecting");
		assert.deepEqual(restored.navigate, { kind: "thread", session: threadA });

		// Now simulate threadA being archived/deleted before next return.
		const archived = stepLastView({
			status: "pending",
			workspace: ws1,
			isBareDefault: true,
			shown: { kind: "chat" },
			availability: allAvailable([threadB]),
			store,
		});
		assert.equal(archived.nextStatus, "settled");
		assert.equal(archived.navigate, undefined);
		assert.equal(store.get(ws1), undefined);
	});

	it("does not hijack direct deep-link arrivals and preserves saved view across transient new/target views", () => {
		const store = createLastViewStore(null);
		const saved: SavedView = { kind: "scratchpad" };
		store.set(ws1, saved);

		// Arriving directly at Context deep link settles immediately and records Context.
		const deepLink = stepLastView({
			status: "pending",
			workspace: ws1,
			isBareDefault: false,
			shown: { kind: "context" },
			availability: allAvailable(),
			store,
		});
		assert.equal(deepLink.nextStatus, "settled");
		assert.equal(deepLink.navigate, undefined);
		assert.deepEqual(store.get(ws1), { kind: "context" });

		// Opening a document target or New thread preserves Context as the last saved view.
		stepLastView({
			status: "settled",
			workspace: ws1,
			isBareDefault: false,
			shown: { kind: "new" },
			availability: allAvailable(),
			store,
		});
		assert.deepEqual(store.get(ws1), { kind: "context" });
	});
});
