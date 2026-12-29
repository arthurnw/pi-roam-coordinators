// Bulk actions over threads in the overview: eligibility, selection summary, and batched RPC calls
// (resolve/reopen, mark read, archive). Pure helpers so selection and batch behavior stay easy to test.

import {
	type Context,
	type EpochMs,
	isChordError,
	type MyMarks,
	NO_TIME,
	type SessionId,
	type Workspace,
} from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { type Access, messageOf, type PlainAccess } from "@earendil-works/pi-roam/v1/web";
import type { CoordinatorKind } from "./contract.ts";
import { GROUPS, type Group, type Thread } from "./groups.ts";

/** The Coordinator as someone who marks threads resolved holds it. */
export type Resolve = Access<typeof CoordinatorKind.contract, "mark">;

/** The Workspace as someone who archives its child threads holds it. */
export type MoveThreads = Access<typeof Workspace, "move">;

/** The reader's marks access, used to mark threads read (`ReadAt`). */
export type ReadMarks = Pick<PlainAccess<typeof MyMarks>, "set">;

/** A thread's newest answer timestamp if it has one, else `undefined`. */
export function answeredAtOf(thread: Thread): EpochMs | undefined {
	const answered = thread.status.summary?.answeredAt;
	return typeof answered === "number" && answered > NO_TIME ? (answered as EpochMs) : undefined;
}

/** Whether `thread` is unread and carries an answer timestamp we can mark read up to. */
export function isUnreadThread(thread: Thread): boolean {
	return thread.mark === "unread" && answeredAtOf(thread) !== undefined;
}

/** Whether a group supports the 1-click "Resolve all" quick action (unresolved, non-working groups). */
export function canQuickResolveGroup(group: Group): boolean {
	return group === "waiting" || group === "unread" || group === "idle";
}

/** All threads across all groups, in display order. */
export function allThreadsOf<R>(groups: ReadonlyMap<Group, readonly Thread<R>[]>): readonly Thread<R>[] {
	const out: Thread<R>[] = [];
	for (const group of GROUPS) {
		const rows = groups.get(group);
		if (rows !== undefined) out.push(...rows);
	}
	return out;
}

/** Threads currently visible in the overview (excludes folded `resolved` threads when `resolvedOpen` is false). */
export function visibleThreadsOf<R>(
	groups: ReadonlyMap<Group, readonly Thread<R>[]>,
	resolvedOpen: boolean,
): readonly Thread<R>[] {
	const out: Thread<R>[] = [];
	for (const group of GROUPS) {
		if (group === "resolved" && !resolvedOpen) continue;
		const rows = groups.get(group);
		if (rows !== undefined) out.push(...rows);
	}
	return out;
}

/** Breakdown of the currently selected threads (automatically excludes stale IDs no longer in `allThreads`). */
export type SelectionSummary<R = unknown> = {
	readonly selected: readonly Thread<R>[];
	readonly resolvable: readonly Thread<R>[];
	readonly reopenable: readonly Thread<R>[];
	readonly readable: readonly Thread<R>[];
};

/** Computes what bulk actions apply to `selectedIds` among `allThreads`. */
export function summarizeSelection<R>(
	allThreads: readonly Thread<R>[],
	selectedIds: ReadonlySet<SessionId>,
): SelectionSummary<R> {
	const selected = allThreads.filter((thread) => selectedIds.has(thread.session));
	return {
		selected,
		resolvable: selected.filter((thread) => !thread.resolved),
		reopenable: selected.filter((thread) => thread.resolved),
		readable: selected.filter((thread) => isUnreadThread(thread)),
	};
}

/** Toggles all sessions of `groupThreads` in `selected`: selects all if any are unselected, else clears them. */
export function toggleGroupSelection(
	selected: ReadonlySet<SessionId>,
	groupThreads: readonly Thread[],
): ReadonlySet<SessionId> {
	const next = new Set(selected);
	const allSelected = groupThreads.length > 0 && groupThreads.every((t) => selected.has(t.session));
	for (const thread of groupThreads) {
		if (allSelected) next.delete(thread.session);
		else next.add(thread.session);
	}
	return next;
}

/** Marks all `sessions` resolved (or reopened) in parallel. */
export async function resolveThreads(
	resolve: Pick<Resolve, "setResolved">,
	sessions: readonly SessionId[],
	resolved: boolean,
	ctx: Context,
): Promise<void> {
	await Promise.all(sessions.map((thread) => resolve.setResolved({ thread, resolved }, ctx)));
}

/**
 * Marks all unread `threads` read up to each thread's `answeredAt`.
 * Mirrors `pi.transcript/mark-read.ts`: `markBelow` (another device already read further) and `unavailable`
 * (transient link drop) are treated as done rather than errors.
 */
export async function markThreadsRead(marks: ReadMarks, threads: readonly Thread[], ctx: Context): Promise<void> {
	await Promise.all(
		threads.map(async (thread) => {
			const answeredAt = answeredAtOf(thread);
			if (answeredAt === undefined) return;
			try {
				await marks.set(
					{ workspace: thread.session, row: thread.session, mark: ReadAt.name, value: answeredAt },
					ctx,
				);
			} catch (failure: unknown) {
				if (isChordError(failure, "unavailable")) return;
				if (!(isChordError(failure, "invalid") && messageOf(failure)?.key === "markBelow")) throw failure;
			}
		}),
	);
}

/** Archives all `sessions` in parallel. */
export async function archiveThreads(
	move: Pick<MoveThreads, "archiveWorkspace">,
	sessions: readonly SessionId[],
	ctx: Context,
): Promise<void> {
	await Promise.all(sessions.map((workspace) => move.archiveWorkspace({ workspace, archived: true }, ctx)));
}
