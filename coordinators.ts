// The coordinated workspaces the reader sees anywhere in Pi, and whether they may make one: what the app at home lists
// and what decides its tile. From the reader's own places (`RolePlaces`), which a person who has only one shared
// workspace may hold too: a Selection over Pi takes only people who are in Pi itself.

import {
	idOf,
	mayMake,
	PI_WORKSPACE,
	type RolePlaceRow,
	RolePlaces,
	sessionOf,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useHeldEach, useThings, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { CoordinatedWorkspace, type CoordinatorId, CoordinatorKind } from "./contract.ts";
import { useWaiting, type Waiting } from "./waiting.ts";

const LIST = ["list"] as const;
const INFO = ["info"] as const;
const SESSIONS = ["children", "activity"] as const;
const OWN_COORDINATOR = { kind: CoordinatorKind, from: "here" } as const;

/** How many rows, the last active ones, hold their sessions to count the working ones. */
export const COUNTED_COORDINATORS = 20;

const EVERYWHERE = {
	under: PI_WORKSPACE,
	kind: CoordinatedWorkspace.name,
	containers: false,
	makes: "",
	activity: true,
} as const;

/** How the reader's coordinated workspaces stand: loading, failed with its words, or there. */
export type Coordinators =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly rows: readonly RolePlaceRow[] };

/** The coordinated workspaces the reader sees, wherever they are. */
export function useCoordinators(): Coordinators {
	const hold = useHeld(RolePlaces, EVERYWHERE, LIST);
	return useMemo(() => {
		switch (hold.kind) {
			case "loading":
			case "failed":
				return hold;
			// Nowhere in this Pi: nothing to list.
			case "unavailable":
				return { kind: "ready", rows: [] };
			case "ready":
				return { kind: "ready", rows: hold.held.data.list.rows };
		}
	}, [hold]);
}

/** The last active first. */
export function lastActive(a: RolePlaceRow, b: RolePlaceRow): number {
	return (b.activity?.touchedAt ?? 0) - (a.activity?.touchedAt ?? 0);
}

/** `rows` with those that have something waiting first, then the last active. */
export function sortCoordinators(
	rows: readonly RolePlaceRow[],
	waiting: ReadonlyMap<WorkspaceId, number>,
): readonly RolePlaceRow[] {
	const waits = ({ workspace }: RolePlaceRow) => (waiting.has(workspace) ? 1 : 0);
	return [...rows].sort((a, b) => waits(b) - waits(a) || lastActive(a, b));
}

/** How many threads wait for the reader in each place: the parents of the sessions that ask them something. */
export function useWaitingByPlace(waiting: Waiting): ReadonlyMap<WorkspaceId, number> {
	const sessions = useMemo(() => [...waiting.keys()].map((session) => ({ workspace: session })), [waiting]);
	const places = useHeldEach(Workspace, sessions, INFO);
	return useMemo(() => {
		const counts = new Map<WorkspaceId, number>();
		for (const place of places) {
			const parent = place.kind === "ready" ? place.held.data.info.parent : null;
			if (parent !== null) counts.set(parent, (counts.get(parent) ?? 0) + 1);
		}
		return counts;
	}, [places]);
}

/** Sorted list of the reader's coordinated workspaces, their waiting counts, and the top active set for live counts. */
export function useCoordinatorList() {
	const list = useCoordinators();
	const requests = useWaiting();
	const waiting = useWaitingByPlace(requests);
	const rows = useMemo(() => (list.kind === "ready" ? sortCoordinators(list.rows, waiting) : []), [list, waiting]);
	const counted = useMemo(
		() =>
			new Set(
				[...rows]
					.sort(lastActive)
					.slice(0, COUNTED_COORDINATORS)
					.map(({ workspace }) => workspace),
			),
		[rows],
	);
	return { list, requests, waiting, rows, counted };
}

/** How many of a coordinated workspace's non-own child threads are currently working (`0` while loading or none). */
export function useWorkingThreadCount(workspace: WorkspaceId): number {
	const hold = useWorkspace(workspace, SESSIONS);
	if (hold.kind !== "ready") return 0;
	const { children, activity } = hold.held.data;
	// The coordinator's own session, which its summary names, is no thread.
	const own = activity.summary?.session;
	return children.rows.filter(
		(row) =>
			row.kind === SessionWorkspace.name &&
			row.presence.kind === "present" &&
			row.presence.attention === "working" &&
			sessionOf(row.workspace) !== own,
	).length;
}

/** Extracts the Coordinator thing id from a workspace's `CoordinatorKind` thing rows. */
export function coordinatorIdOf(rows: readonly Parameters<typeof idOf>[1][]): CoordinatorId | undefined {
	return rows.map((row) => idOf(CoordinatorKind, row)).find((id) => id !== undefined);
}

/** Finds the Coordinator thing id directly under `workspace`, or `undefined` while loading / absent. */
export function useWorkspaceCoordinator(workspace: WorkspaceId): CoordinatorId | undefined {
	const things = useThings(workspace, OWN_COORDINATOR);
	return things.kind === "ready" ? coordinatorIdOf(things.rows) : undefined;
}

/**
 * Pi's own id where the reader may make a coordinated workspace right below it; `undefined` where they may not, and
 * until known. Its id, never `PI_WORKSPACE`: a make form asks for the machines there by it.
 */
export function usePiToMakeIn(): WorkspaceId | undefined {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const makes = useWatch(pi.kind === "ready" ? pi.held.can.present?.makes : undefined);
	if (pi.kind !== "ready" || makes === undefined || !mayMake(makes, CoordinatedWorkspace)) return undefined;
	return pi.held.data.info.workspace;
}
