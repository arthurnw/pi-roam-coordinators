// What waits for the reader (`useWaiting`): the open requests they may answer themselves, by the session that asks, from
// their own Inbox, so it is each person's own. Read again at each change of the Inbox and each reconnect; the last read
// stays shown meanwhile.

import { RequestInbox, type RequestView, type SessionId } from "@earendil-works/pi-roam/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

/** The requests waiting for the reader by session, the oldest first. */
export type Waiting = ReadonlyMap<SessionId, readonly RequestView[]>;

const READ = ["revision"] as const;

/** One read's rows (the Inbox's most), and how many reads at most: beyond that the Inbox itself is the place. */
const PAGE = 100;
const PAGES_MAX = 5;

const NOTHING: Waiting = new Map();

type SharedFetch = {
	readonly revision: unknown;
	readonly promise: Promise<Waiting>;
	value?: Waiting;
};

/**
 * Deduplicates `actionablePage` RPCs across all `useWaiting()` callers on the page (e.g. every coordinator row
 * in `anw.rail`, the Coordinator screen, and `SessionCornerAvatarHold`), keyed by `held.plain` and `revision`.
 */
const sharedFetches = new WeakMap<object, SharedFetch>();

/** Pure helper for fetching/deduplicating actionable requests per `(plain, revision)`. Exported for unit testing. */
export function fetchWaitingShared(
	plain: {
		readonly actionablePage: (
			args: { readonly limit: number; readonly after?: RequestView["request"] },
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["overlap"]>[0]>[0],
		) => Promise<{ readonly rows: readonly RequestView[]; readonly next?: RequestView["request"] }>;
	},
	revision: unknown,
	overlap: ReturnType<typeof useAction>["overlap"],
): Promise<Waiting> {
	const existing = sharedFetches.get(plain);
	if (existing !== undefined && existing.revision === revision) {
		return existing.promise;
	}
	const entry: SharedFetch = {
		revision,
		promise: overlap(async (ctx) => {
			const views: RequestView[] = [];
			let after: RequestView["request"] | undefined;
			for (let page = 0; page < PAGES_MAX; page++) {
				const read = await plain.actionablePage({ limit: PAGE, ...(after === undefined ? {} : { after }) }, ctx);
				views.push(...read.rows);
				after = read.next;
				if (after === undefined) break;
			}
			return bySession(views);
		}).then((read) => {
			if (read.kind === "done") {
				entry.value = read.value;
				return read.value;
			}
			if (sharedFetches.get(plain) === entry) sharedFetches.delete(plain);
			throw new Error("waiting fetch did not complete");
		}),
	};
	// Prevent unhandled rejection warnings when all callers unmount before a failed/cancelled read settles.
	entry.promise.catch(() => {});
	sharedFetches.set(plain, entry);
	return entry.promise;
}

/** What waits for the reader (see the file's head); nothing until it is read, or where it can't be. */
export function useWaiting(): Waiting {
	const hold = useHeld(RequestInbox, {}, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const { overlap } = useAction(held);
	const [waiting, setWaiting] = useState<Waiting>(() => {
		if (held === undefined || revision === undefined) return NOTHING;
		const existing = sharedFetches.get(held.plain);
		return existing !== undefined && existing.revision === revision && existing.value !== undefined
			? existing.value
			: NOTHING;
	});
	useEffect(() => {
		if (held === undefined || !connected || revision === undefined) return;
		let current = true;
		void fetchWaitingShared(held.plain, revision, overlap).then(
			(value) => {
				if (current) setWaiting(value);
			},
			() => {
				// Keep the last known value on transient cancellation/failure.
			},
		);
		return () => {
			current = false;
		};
	}, [held, connected, revision, overlap]);
	return waiting;
}

/** `views` by the session whose agent asks; one asked elsewhere is no thread's. */
function bySession(views: readonly RequestView[]): Waiting {
	const waiting = new Map<SessionId, RequestView[]>();
	for (const view of [...views].sort((a, b) => a.raisedAt - b.raisedAt)) {
		const session = view.conversation?.session;
		if (session === undefined) continue;
		const asked = waiting.get(session);
		if (asked === undefined) waiting.set(session, [view]);
		else asked.push(view);
	}
	return waiting;
}
