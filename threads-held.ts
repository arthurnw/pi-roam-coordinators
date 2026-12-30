// The threads of a coordinated workspace as the reader sees them (`useThreads`): the sessions right below it but the
// coordinator's own, by group (`groups.ts`), from the workspace's children, the Coordinator's notes and the reader's own
// Inbox.

import type { RequestView, Workspace } from "@earendil-works/pi-roam/v1";
import { NO_TIME, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Access, type Held, useThing, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { markOf, type RowStatus } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo } from "react";
import { type AvatarState, avatarStateFromCounts } from "./avatars/state.ts";
import { type CoordinatorId, CoordinatorKind, type ThreadNote } from "./contract.ts";
import { type Group, groupThreads, type Thread, type ThreadRow } from "./groups.ts";
import type { NotReady } from "./hold-state.tsx";
import { useWaiting, type Waiting } from "./waiting.ts";

/** What the app reads of the Coordinator. */
export const COORDINATOR_READ = ["goal", "session", "threads"] as const;

/** The Coordinator as the app holds it. */
export type CoordinatorHeld = Held<typeof CoordinatorKind.contract, typeof COORDINATOR_READ>;

/** The threads by group once there, else how their list stands. */
export type ThreadsHeld =
	| NotReady
	| {
			readonly kind: "ready";
			readonly groups: ReadonlyMap<Group, readonly Thread<RequestView>[]>;
			readonly count: number;
			/** Nothing was said here yet: no thread, and no answer of the coordinator's. */
			readonly fresh: boolean;
			/** What a reader who may archive child threads does it with. */
			readonly move: Access<typeof Workspace, "move"> | undefined;
	  };

const CHILDREN = ["children"] as const;
const COORDINATOR_THREADS_READ = ["session", "threads"] as const;

type WorkspaceChildRow = Held<typeof Workspace, typeof CHILDREN>["data"]["children"]["rows"][number];

function groupWorkspaceThreads(
	children: readonly WorkspaceChildRow[],
	own: SessionId | null,
	notes: readonly ThreadNote[],
	requests: Waiting,
) {
	const rows = children.flatMap((row): ThreadRow[] => {
		const session = sessionOf(row.workspace);
		if (row.kind !== SessionWorkspace.name || row.presence.kind !== "present" || session === own) return [];
		const { access, touchedAt } = row.presence;
		return [{ session, name: row.name, private: access.private, touchedAt, status: row.presence }];
	});
	const groups = groupThreads(rows, {
		notes: new Map(notes.map((note): [SessionId, ThreadNote] => [note.session, note])),
		requests,
		markOf,
		readAt,
		now: Date.now(),
	});
	return { rows, groups };
}

/** The threads of `workspace`, whose Coordinator is `held`. */
export function useThreads(workspace: WorkspaceId, held: CoordinatorHeld): ThreadsHeld {
	const hold = useWorkspace(workspace, CHILDREN);
	const requests = useWaiting();
	const { session: own, threads: notes } = held.data;
	return useMemo(() => {
		if (hold.kind !== "ready") return hold;
		const { rows, groups } = groupWorkspaceThreads(hold.held.data.children.rows, own, notes.rows, requests);
		const chat = hold.held.data.children.rows.find((row) => sessionOf(row.workspace) === own)?.presence;
		const quiet =
			chat?.kind === "present" && chat.attention === "none" && (chat.summary?.answeredAt ?? NO_TIME) === NO_TIME;
		return { kind: "ready", groups, count: rows.length, fresh: rows.length === 0 && quiet, move: hold.held.can.move };
	}, [hold, notes, own, requests]);
}

/** Combined avatar animation state derived from `threads` (`waiting` → `working` → `unread` → `idle`). */
export function avatarStateOf(threads: ThreadsHeld): AvatarState {
	if (threads.kind !== "ready") return "idle";
	return avatarStateFromCounts(
		threads.groups.get("waiting")?.length ?? 0,
		threads.groups.get("working")?.length ?? 0,
		threads.groups.get("unread")?.length ?? 0,
	);
}

/**
 * Lightweight live `AvatarState` for a coordinated workspace using a caller-supplied `Waiting` map.
 * Uses only server-side workspace children and coordinator thread notes (never wakes idle session workers).
 */
export function useThreadsAvatarState(
	workspace: WorkspaceId,
	coordinator: CoordinatorId | undefined,
	requests: Waiting,
): AvatarState {
	const coordHold = useThing(CoordinatorKind, workspace, coordinator, COORDINATOR_THREADS_READ);
	const wsHold = useWorkspace(workspace, CHILDREN);
	return useMemo(() => {
		if (coordHold.kind !== "ready" || wsHold.kind !== "ready") return "idle";
		const { session: own, threads: notes } = coordHold.held.data;
		const { groups } = groupWorkspaceThreads(wsHold.held.data.children.rows, own, notes.rows, requests);
		return avatarStateFromCounts(
			groups.get("waiting")?.length ?? 0,
			groups.get("working")?.length ?? 0,
			groups.get("unread")?.length ?? 0,
		);
	}, [coordHold, wsHold, requests]);
}

/** Lightweight live `AvatarState` for a coordinated workspace (reads `useWaiting` itself). */
export function useWorkspaceAvatarState(workspace: WorkspaceId, coordinator: CoordinatorId | undefined): AvatarState {
	const requests = useWaiting();
	return useThreadsAvatarState(workspace, coordinator, requests);
}

/** The reader's read mark on a session's row; `undefined`: none stored, never opened. */
function readAt({ marks }: RowStatus): number | undefined {
	// The marks are an open map: the value's type is told by `typeof`.
	const read = marks[ReadAt.name];
	return typeof read === "number" && read > NO_TIME ? read : undefined;
}
